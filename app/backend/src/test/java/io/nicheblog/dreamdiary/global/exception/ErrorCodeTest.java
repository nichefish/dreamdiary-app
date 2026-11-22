package io.nicheblog.dreamdiary.global.exception;

import org.junit.jupiter.api.Test;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import static org.assertj.core.api.Assertions.assertThat;

/** 서버에 추가한 오류 식별자가 사용자·운영 대응 코드표에서 누락되지 않도록 검증한다. */
class ErrorCodeTest {
    @Test
    void allServerErrorCodesHaveCatalogEntries() throws Exception {
        final String catalog = Files.readString(Path.of("docs/spec/ERROR_CODES.md"), StandardCharsets.UTF_8);
        for (final ErrorCode code : ErrorCode.values()) {
            assertThat(catalog).as(code.name()).contains("| `" + code.name() + "` |");
        }
    }
}
