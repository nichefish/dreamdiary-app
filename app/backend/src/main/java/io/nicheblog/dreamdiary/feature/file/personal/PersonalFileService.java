package io.nicheblog.dreamdiary.feature.file.personal;

import io.nicheblog.dreamdiary.auth.security.model.AuthInfo;
import io.nicheblog.dreamdiary.auth.security.util.AuthUtils;
import lombok.RequiredArgsConstructor;
import lombok.extern.log4j.Log4j2;
import org.springframework.boot.autoconfigure.web.servlet.MultipartProperties;
import org.springframework.core.io.InputStreamResource;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.channels.Channels;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/**
 * 인증 사용자의 영속 ID로만 디스크 보관함을 선택한다. DB 등록 없이 직접 복사한 파일도 같은 경로에서 읽는다.
 * 업로드는 숨긴 임시 파일에 완료한 뒤 이름 충돌 검사와 게시를 짧은 잠금 아래 수행한다.
 */
@Service
@RequiredArgsConstructor
@Log4j2
public class PersonalFileService {
    private final PersonalFileProperties properties;
    private final MultipartProperties multipart;
    private final Object publicationLock = new Object();

    public record FileInfo(String name, long size, String modifiedAt) { }
    public record Listing(String folder, long maxRequestBytes, List<FileInfo> files) { }
    public record Download(InputStreamResource resource, long size) { }

    /** 현재 사용자의 일반 파일을 수정 시각 역순으로 조회한다. 숨김·하위 폴더·링크는 제외한다. */
    public Listing list() {
        final Path folder = ownFolder();
        try (var entries = Files.newDirectoryStream(folder)) {
            final List<FileInfo> files = new ArrayList<>();
            for (Path path : entries) {
                if (!validName(path.getFileName().toString()) || Files.isHidden(path)) continue;
                try {
                    final BasicFileAttributes attrs = Files.readAttributes(path, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);
                    if (attrs.isRegularFile()) files.add(info(path, attrs));
                } catch (NoSuchFileException ignored) { /* 외부에서 이동한 파일은 다음 조회에서 확인한다. */ }
            }
            files.sort(Comparator.comparing((FileInfo f) -> java.time.Instant.parse(f.modifiedAt())).reversed().thenComparing(FileInfo::name));
            return new Listing(folder.getFileName().toString(), multipart.getMaxRequestSize().toBytes(), files);
        } catch (IOException e) { throw ioFailure("list", e); }
    }

    /** 기존 파일을 보존하며 한 파일을 게시한다. 실패한 전송은 임시 파일만 정리한다. */
    public FileInfo upload(final MultipartFile file) {
        final Path folder = ownFolder();
        if (file == null) throw new PersonalFileException(400, "personal-files.name.invalid");
        final String name = file.getOriginalFilename();
        requireName(name);
        final long limit = multipart.getMaxFileSize().toBytes();
        if (limit >= 0 && file.getSize() > limit) throw new PersonalFileException(413, "personal-files.size.exceeded");
        final Path target = folder.resolve(name);
        Path temporary = null;
        try {
            if (Files.exists(target, LinkOption.NOFOLLOW_LINKS)) throw conflict();
            temporary = Files.createTempFile(folder, ".upload-", ".part");
            try (var input = file.getInputStream(); var output = Files.newOutputStream(temporary)) {
                final byte[] buffer = new byte[64 * 1024];
                long total = 0;
                int count;
                while ((count = input.read(buffer)) != -1) {
                    total += count;
                    if (limit >= 0 && total > limit) throw new PersonalFileException(413, "personal-files.size.exceeded");
                    output.write(buffer, 0, count);
                }
            }
            synchronized (publicationLock) {
                if (Files.exists(target, LinkOption.NOFOLLOW_LINKS)) throw conflict();
                // REPLACE_EXISTING·ATOMIC_MOVE를 사용하지 않아 기존 목적지의 덮어쓰기를 허용하지 않는다.
                Files.move(temporary, target);
            }
            return info(target, Files.readAttributes(target, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS));
        } catch (FileAlreadyExistsException e) { throw conflict(); }
        catch (IOException e) { throw ioFailure("upload", e); }
        finally {
            if (temporary != null) try { Files.deleteIfExists(temporary); }
            catch (IOException e) { log.warn("Personal file temporary cleanup failed. errorType={}", e.getClass().getSimpleName()); }
        }
    }

    /** 마지막 경로 요소도 링크를 따르지 않고 열며, 응답 스트림의 닫기는 Spring 리소스 변환기가 소유한다. */
    public Download download(final String name) {
        requireName(name);
        final Path target = ownFolder().resolve(name);
        try {
            if (!Files.isRegularFile(target, LinkOption.NOFOLLOW_LINKS) || Files.isHidden(target)) throw notFound();
            final var channel = Files.newByteChannel(target, StandardOpenOption.READ, LinkOption.NOFOLLOW_LINKS);
            try { return new Download(new InputStreamResource(Channels.newInputStream(channel)), channel.size()); }
            catch (IOException | RuntimeException e) { channel.close(); throw e; }
        } catch (NoSuchFileException e) { throw notFound(); }
        catch (IOException e) { throw ioFailure("download", e); }
    }

    /** 사용자 ID는 경로·query·파일명에서 받지 않는다. 폴더 자체가 링크인 경우 접근을 거부한다. */
    private Path ownFolder() {
        final AuthInfo auth = AuthUtils.getAuthenticatedUser();
        if (auth == null || auth.getUserId() == null || auth.getUserId() <= 0) throw new AccessDeniedException("personal-files.access.denied");
        try {
            final Path root = Path.of(properties.getRootDir()).toAbsolutePath().normalize();
            Files.createDirectories(root);
            if (Files.isSymbolicLink(root)) throw new PersonalFileException(403, "personal-files.access.denied");
            final Path folder = root.toRealPath().resolve(auth.getUserId().toString());
            Files.createDirectories(folder);
            if (!Files.isDirectory(folder, LinkOption.NOFOLLOW_LINKS) || !folder.toRealPath().equals(folder)) {
                throw new PersonalFileException(403, "personal-files.access.denied");
            }
            return folder;
        } catch (IOException e) { throw ioFailure("folder", e); }
    }

    private FileInfo info(final Path path, final BasicFileAttributes attrs) {
        return new FileInfo(path.getFileName().toString(), attrs.size(), attrs.lastModifiedTime().toInstant().toString());
    }
    /** 단일 파일명만 허용하며 Windows 경로·장치명·대체 데이터 스트림도 거부한다. */
    private boolean validName(final String name) {
        if (name == null || name.isBlank() || name.startsWith(".") || name.endsWith(".") || name.endsWith(" ")
                || name.getBytes(StandardCharsets.UTF_8).length > 240
                || name.chars().anyMatch(c -> c < 32 || c == 127 || "\\/:*?\"<>|".indexOf(c) >= 0)) return false;
        final String stem = name.split("\\.", 2)[0].stripTrailing().toUpperCase(Locale.ROOT);
        return !stem.matches("CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9]");
    }
    private void requireName(final String name) {
        if (!validName(name)) throw new PersonalFileException(400, "personal-files.name.invalid");
    }
    private PersonalFileException notFound() { return new PersonalFileException(404, "personal-files.not-found"); }
    private PersonalFileException conflict() { return new PersonalFileException(409, "personal-files.name.conflict"); }
    private PersonalFileException ioFailure(final String operation, final IOException e) {
        log.error("Personal file operation failed. operation={} errorType={}", operation, e.getClass().getSimpleName());
        return new PersonalFileException(500, "personal-files.operation.failure");
    }
}
