package io.nicheblog.dreamdiary.feature.file.personal;

import io.nicheblog.dreamdiary.global.Url;
import io.nicheblog.dreamdiary.global.exception.ErrorCode;
import io.nicheblog.dreamdiary.global.util.MessageUtils;
import io.nicheblog.dreamdiary.infrastructure.log.filter.TraceFilter;
import io.nicheblog.dreamdiary.infrastructure.web.model.AjaxResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.Resource;
import org.springframework.http.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import javax.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;

/** 개인 보관함 API. 다운로드 URL에 사용자 식별자나 인증 토큰을 포함하지 않는다. */
@RestController
@RequiredArgsConstructor
@PreAuthorize("isAuthenticated()")
public class PersonalFileRestController {
    private final PersonalFileService service;

    @GetMapping(Url.USER_MY_FILES)
    public ResponseEntity<AjaxResponse> list() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(AjaxResponse.withAjaxResult(true, null).withObj(service.list()));
    }

    @PostMapping(value = Url.USER_MY_FILES, consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<AjaxResponse> upload(@RequestParam("file") final MultipartFile file, final HttpServletRequest request) {
        // 쿠키 인증 업로드를 외부 사이트의 단순 form POST로 실행하지 못하게 한다.
        if (!"XMLHttpRequest".equals(request.getHeader("X-Requested-With"))) {
            throw new PersonalFileException(403, "personal-files.access.denied");
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(AjaxResponse.withAjaxResult(true, MessageUtils.getMessage("personal-files.upload.success")).withObj(service.upload(file)));
    }

    @GetMapping(Url.USER_MY_FILES_DOWNLOAD)
    public ResponseEntity<Resource> download(@RequestParam("name") final String name) {
        final PersonalFileService.Download download = service.download(name);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .contentType(MediaType.APPLICATION_OCTET_STREAM).contentLength(download.size())
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name, StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff").body(download.resource());
    }

    /** 브라우저의 직접 다운로드 요청에도 파일명·경로를 포함하지 않는 오류만 반환한다. */
    @ExceptionHandler(PersonalFileException.class)
    public ResponseEntity<AjaxResponse> failure(final PersonalFileException error, final HttpServletRequest request) {
        final AjaxResponse response = new AjaxResponse(false, MessageUtils.getMessage(error.getMessage()));
        response.setStatus(error.getStatus());
        response.withError(ErrorCode.fromHttpStatus(error.getStatus()), (String) request.getAttribute(TraceFilter.TRACE_ID));
        return ResponseEntity.status(error.getStatus()).cacheControl(CacheControl.noStore()).body(response);
    }
}
