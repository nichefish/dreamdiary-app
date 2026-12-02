package io.nicheblog.dreamdiary.feature.file.personal;

import io.nicheblog.dreamdiary.auth.security.model.AuthInfo;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.ArrayList;

import static org.assertj.core.api.Assertions.*;

/** 실제 임시 디스크와 가상 계정으로 개인 파일의 소유권·게시·실패 보존을 검증한다. */
class PersonalFileServiceTest {
    private static final int FIXTURE_USER = 101;
    private static final int FIXTURE_OTHER = 202;
    private static final String FIXTURE_NAME = "가상 파일 + #.apk";
    private static final byte[] FIXTURE_BYTES = "FIXTURE_FILE_BYTES".getBytes(java.nio.charset.StandardCharsets.UTF_8);
    @TempDir Path root;
    private PersonalFileService service;

    @BeforeEach void setUp() {
        final PersonalFileProperties properties = new PersonalFileProperties();
        properties.setRootDir(root.toString());
        final var limits = new org.springframework.boot.autoconfigure.web.servlet.MultipartProperties();
        limits.setMaxFileSize(org.springframework.util.unit.DataSize.ofMegabytes(500));
        limits.setMaxRequestSize(org.springframework.util.unit.DataSize.ofMegabytes(500));
        service = new PersonalFileService(properties, limits);
        login(FIXTURE_USER);
    }
    @AfterEach void clear() { SecurityContextHolder.clearContext(); }

    @Test void diskCopyAppearsWithoutRegistrationAndDownloadPreservesBytes() throws Exception {
        service.list();
        Files.write(root.resolve("101").resolve(FIXTURE_NAME), FIXTURE_BYTES);
        assertThat(service.list().files()).extracting(PersonalFileService.FileInfo::name).containsExactly(FIXTURE_NAME);
        try (var stream = service.download(FIXTURE_NAME).resource().getInputStream()) {
            assertThat(stream.readAllBytes()).isEqualTo(FIXTURE_BYTES);
        }
    }
    @Test void authenticatedOwnerAloneDeterminesTheFolder() throws Exception {
        service.upload(new MockMultipartFile("file", FIXTURE_NAME, "application/octet-stream", FIXTURE_BYTES));
        login(FIXTURE_OTHER);
        assertThat(service.list().files()).isEmpty();
        assertThatThrownBy(() -> service.download(FIXTURE_NAME)).isInstanceOf(PersonalFileException.class);
        service.upload(new MockMultipartFile("file", FIXTURE_NAME, "application/octet-stream", new byte[]{42}));
        assertThat(Files.readAllBytes(root.resolve("101").resolve(FIXTURE_NAME))).isEqualTo(FIXTURE_BYTES);
        assertThat(Files.readAllBytes(root.resolve("202").resolve(FIXTURE_NAME))).containsExactly((byte)42);
    }
    @Test void anonymousAndPrincipalsWithoutPersistentIdCannotTouchDisk() {
        SecurityContextHolder.clearContext();
        assertThatThrownBy(() -> service.list()).isInstanceOf(org.springframework.security.access.AccessDeniedException.class);
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                AuthInfo.builder().username("FIXTURE_NO_PERSISTENT_ID").build(), null, List.of()));
        assertThatThrownBy(() -> service.list()).isInstanceOf(org.springframework.security.access.AccessDeniedException.class);
        assertThat(root.toFile().list()).isEmpty();
    }
    @Test void traversalAndPlatformSpecificFileNamesAreRejected() {
        for (String name : List.of("../202/fixture.txt", "..\\202\\fixture.txt", "/fixture.txt", "C:fixture.txt", ".", "..", ".upload-fixture", "fixture.txt.", "fixture.txt ", "NUL.txt", "fixture\n.txt")) {
            assertThatThrownBy(() -> service.download(name)).isInstanceOf(PersonalFileException.class);
            assertThatThrownBy(() -> service.upload(new MockMultipartFile("file", name, "text/plain", FIXTURE_BYTES))).isInstanceOf(PersonalFileException.class);
        }
    }
    @Test void duplicateUploadPreservesTheOriginalAndRemovesTemporaryFiles() throws Exception {
        final MockMultipartFile file = new MockMultipartFile("file", FIXTURE_NAME, "application/octet-stream", FIXTURE_BYTES);
        service.upload(file);
        assertThatThrownBy(() -> service.upload(file)).isInstanceOf(PersonalFileException.class)
                .extracting("status").isEqualTo(409);
        assertThat(Files.readAllBytes(root.resolve("101").resolve(FIXTURE_NAME))).isEqualTo(FIXTURE_BYTES);
        assertThat(root.resolve("101").toFile().list()).containsExactly(FIXTURE_NAME);
    }
    @Test void failedStreamPublishesNothingAndPreservesExistingFiles() throws Exception {
        service.list();
        final MockMultipartFile file = new MockMultipartFile("file", FIXTURE_NAME, "text/plain", FIXTURE_BYTES) {
            @Override public java.io.InputStream getInputStream() throws IOException { throw new IOException("FIXTURE_READ_FAILURE"); }
        };
        assertThatThrownBy(() -> service.upload(file)).isInstanceOf(PersonalFileException.class);
        assertThat(service.list().files()).isEmpty();
        assertThat(root.resolve("101").toFile().list()).isEmpty();
    }
    @Test void linksAndSubdirectoriesAreNeverDownloadableOrListed() throws Exception {
        service.list();
        Files.createDirectory(root.resolve("101/subfolder"));
        Files.writeString(root.resolve("101/.upload-fixture.part"), "FIXTURE_PARTIAL");
        assertThat(service.list().files()).isEmpty();
        assertThatThrownBy(() -> service.download("subfolder")).isInstanceOf(PersonalFileException.class);
    }
    @Test void symbolicFilesAndUserDirectoriesCannotEscapeTheOwnerFolder() throws Exception {
        service.list();
        Files.createDirectory(root.resolve("202"));
        Files.write(root.resolve("202/fixture.txt"), FIXTURE_BYTES);
        try { Files.createSymbolicLink(root.resolve("101/link.txt"), root.resolve("202/fixture.txt")); }
        catch (UnsupportedOperationException | java.nio.file.FileSystemException e) {
            org.junit.jupiter.api.Assumptions.assumeTrue(false, "Symbolic link privilege unavailable");
        }
        assertThat(service.list().files()).isEmpty();
        assertThatThrownBy(() -> service.download("link.txt")).isInstanceOf(PersonalFileException.class);
        Files.delete(root.resolve("101/link.txt"));
        Files.delete(root.resolve("101"));
        Files.createSymbolicLink(root.resolve("101"), root.resolve("202"));
        assertThatThrownBy(() -> service.list()).isInstanceOf(PersonalFileException.class);
    }
    @Test void oversizeStreamNeverPublishesEvenWhenTheReportedSizeIsSmaller() {
        final var limits = new org.springframework.boot.autoconfigure.web.servlet.MultipartProperties();
        limits.setMaxFileSize(org.springframework.util.unit.DataSize.ofBytes(4));
        final PersonalFileProperties properties = new PersonalFileProperties();
        properties.setRootDir(root.toString());
        service = new PersonalFileService(properties, limits);
        final var file = new MockMultipartFile("file", FIXTURE_NAME, "application/octet-stream", FIXTURE_BYTES) {
            @Override public long getSize() { return 1; }
        };
        assertThatThrownBy(() -> service.upload(file)).isInstanceOf(PersonalFileException.class).extracting("status").isEqualTo(413);
        assertThat(service.list().files()).isEmpty();
        assertThat(root.resolve("101").toFile().list()).isEmpty();
    }
    @Test void concurrentUploadsPublishOneFileWithoutOverwriting() throws Exception {
        final var start = new java.util.concurrent.CountDownLatch(1);
        final var tasks = new ArrayList<java.util.concurrent.CompletableFuture<Integer>>();
        for (int i = 0; i < 2; i++) tasks.add(java.util.concurrent.CompletableFuture.supplyAsync(() -> {
            login(FIXTURE_USER);
            try {
                start.await();
                service.upload(new MockMultipartFile("file", FIXTURE_NAME, "application/octet-stream", FIXTURE_BYTES));
                return 200;
            } catch (PersonalFileException e) { return e.getStatus(); }
            catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new RuntimeException(e); }
            finally { SecurityContextHolder.clearContext(); }
        }));
        start.countDown();
        assertThat(List.of(tasks.get(0).get(), tasks.get(1).get())).containsExactlyInAnyOrder(200, 409);
        assertThat(root.resolve("101").toFile().list()).containsExactly(FIXTURE_NAME);
    }
    private void login(int id) {
        final AuthInfo user = AuthInfo.builder().userId(id).username("FIXTURE_USER_" + id).build();
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(user, null, List.of()));
    }
}
