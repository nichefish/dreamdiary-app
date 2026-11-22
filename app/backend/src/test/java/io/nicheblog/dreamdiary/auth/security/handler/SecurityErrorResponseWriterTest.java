package io.nicheblog.dreamdiary.auth.security.handler;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.nicheblog.dreamdiary.infrastructure.log.filter.TraceFilter;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.assertj.core.api.Assertions.assertThat;

/** 보안 경계의 오류 JSON도 HTTP 상태·코드·추적 ID 계약을 유지한다. */
class SecurityErrorResponseWriterTest {
    private static final String FIXTURE_TRACE_ID = "11111111-2222-4333-8444-555555555555";
    private static final String FIXTURE_MESSAGE = "FIXTURE_SAFE_MESSAGE";

    @ParameterizedTest
    @CsvSource({"401,AUTH_REQUIRED", "403,ACCESS_DENIED", "500,INTERNAL_ERROR"})
    void writesStatusCodeAndSameTraceId(int status, String errorCode) throws Exception {
        final var mapper = new ObjectMapper();
        final var response = new MockHttpServletResponse();
        response.setHeader(TraceFilter.TRACE_HEADER, FIXTURE_TRACE_ID);
        new SecurityErrorResponseWriter(mapper).write(response, status, FIXTURE_MESSAGE);
        final var body = mapper.readTree(response.getContentAsString());
        assertThat(response.getStatus()).isEqualTo(status);
        assertThat(body.get("status").asInt()).isEqualTo(status);
        assertThat(body.get("errorCode").asText()).isEqualTo(errorCode);
        assertThat(body.get("traceId").asText()).isEqualTo(response.getHeader(TraceFilter.TRACE_HEADER));
        assertThat(body.get("message").asText()).isEqualTo(FIXTURE_MESSAGE);
    }
}
