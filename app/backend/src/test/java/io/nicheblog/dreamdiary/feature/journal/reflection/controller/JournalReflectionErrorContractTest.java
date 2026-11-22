package io.nicheblog.dreamdiary.feature.journal.reflection.controller;

import io.nicheblog.dreamdiary.feature.attachable._shared.type.ContentType;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.service.LifecycleService;
import io.nicheblog.dreamdiary.feature.journal.entry.service.helper.JournalEntryReflectionEnricher;
import io.nicheblog.dreamdiary.feature.journal.reflection.model.JournalReflectionPostDto;
import io.nicheblog.dreamdiary.feature.journal.reflection.service.JournalReflectionService;
import io.nicheblog.dreamdiary.global.exception.CodedBusinessException;
import io.nicheblog.dreamdiary.global.exception.ErrorCode;
import io.nicheblog.dreamdiary.global.handler.ApplicationEventPublisherWrapper;
import io.nicheblog.dreamdiary.global.model.ServiceResponse;
import io.nicheblog.dreamdiary.global.util.MessageUtils;
import io.nicheblog.dreamdiary.infrastructure.log.filter.TraceFilter;
import io.nicheblog.dreamdiary.infrastructure.web.handler.BaseExceptionHandler;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.MockedStatic;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.multipart.MultipartHttpServletRequest;

import java.util.Map;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** 실제 필터·컨트롤러·예외 처리기를 연결하고, 서비스 IO는 가상 결과로 격리한다. 실제 DB에는 연결하지 않는다. */
class JournalReflectionErrorContractTest {
    private static final int FIXTURE_ID = 201;
    private static final int FIXTURE_TARGET_ID = 101;
    private static final String FIXTURE_TRACE_ID = "11111111-2222-4333-8444-555555555555";
    private static final String FIXTURE_SAFE_MESSAGE = "FIXTURE_SAFE_MESSAGE";
    private static final String FIXTURE_PRIVATE_DETAIL = "FIXTURE_PRIVATE_SERVER_DETAIL";
    private static final String FIXTURE_INVALID_TYPE = "FIXTURE_INVALID_TYPE";
    private JournalReflectionService service;
    private MockMvc mvc;
    private MockedStatic<MessageUtils> messages;

    @BeforeEach
    void setUp() throws Exception {
        service = mock(JournalReflectionService.class);
        final var enricher = mock(JournalEntryReflectionEnricher.class);
        when(enricher.getReflectionMapByTargetIds(anyList())).thenReturn(Map.of());
        mvc = MockMvcBuilders.standaloneSetup(new JournalReflectionRestController(service, enricher, mock(LifecycleService.class)))
                .setControllerAdvice(new BaseExceptionHandler(mock(ApplicationEventPublisherWrapper.class)))
                .addFilters(new TraceFilter()).build();
        messages = mockStatic(MessageUtils.class);
        messages.when(() -> MessageUtils.getMessage(anyString())).thenReturn(FIXTURE_SAFE_MESSAGE);
        messages.when(() -> MessageUtils.getExceptionMsg(any(Throwable.class))).thenReturn(FIXTURE_PRIVATE_DETAIL);
    }
    @AfterEach void tearDown() { messages.close(); }

    /** 등록·수정 모두 200/rslt=false 응답에 저장 실패 코드와 동일 요청 ID를 실어 보낸다. */
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void softFailureHasCodeAndTraceWithoutChangingHttpStatus(boolean modify) throws Exception {
        final var failure = ServiceResponse.builder().rslt(false).build();
        when(service.regist(any(JournalReflectionPostDto.class), any(MultipartHttpServletRequest.class))).thenReturn(failure);
        when(service.modify(any(JournalReflectionPostDto.class), any(MultipartHttpServletRequest.class))).thenReturn(failure);
        mvc.perform(multipart(path(modify)).header(TraceFilter.TRACE_HEADER, FIXTURE_TRACE_ID).accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isOk()).andExpect(jsonPath("$.rslt").value(false))
                .andExpect(jsonPath("$.status").value(200))
                .andExpect(jsonPath("$.errorCode").value("REFLECTION_SAVE_FAILED"))
                .andExpect(header().string(TraceFilter.TRACE_HEADER, FIXTURE_TRACE_ID))
                .andExpect(jsonPath("$.traceId").value(FIXTURE_TRACE_ID));
    }

    /** 외부에서 추적 헤더를 보내지 않은 일반 요청도 서버가 생성한 같은 ID로 응답한다. */
    @Test
    void generatedTraceMatchesResponseHeader() throws Exception {
        when(service.regist(any(JournalReflectionPostDto.class), any(MultipartHttpServletRequest.class)))
                .thenReturn(ServiceResponse.builder().rslt(false).build());
        final var response = mvc.perform(multipart(path(false)).accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isOk()).andReturn().getResponse();
        final String traceId = response.getHeader(TraceFilter.TRACE_HEADER);
        assertThat(traceId).isNotBlank();
        assertThat(new ObjectMapper().readTree(response.getContentAsString()).get("traceId").asText()).isEqualTo(traceId);
    }

    /** 예상하지 못한 저장 오류의 원문은 응답에 포함하지 않고 안전한 안내와 추적 정보만 보낸다. */
    @Test
    void unexpectedSaveFailureIsSafeAndTraceable() throws Exception {
        when(service.regist(any(JournalReflectionPostDto.class), any(MultipartHttpServletRequest.class)))
                .thenThrow(new IllegalStateException(FIXTURE_PRIVATE_DETAIL));
        mvc.perform(multipart(path(false)).header(TraceFilter.TRACE_HEADER, FIXTURE_TRACE_ID).accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isInternalServerError()).andExpect(jsonPath("$.errorCode").value("INTERNAL_ERROR"))
                .andExpect(jsonPath("$.message").value(FIXTURE_SAFE_MESSAGE))
                .andExpect(jsonPath("$.traceId").value(FIXTURE_TRACE_ID))
                .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString(FIXTURE_PRIVATE_DETAIL))));
    }

    @Test
    void codedTargetFailureReachesResponse() throws Exception {
        when(service.regist(any(JournalReflectionPostDto.class), any(MultipartHttpServletRequest.class)))
                .thenThrow(new CodedBusinessException(ErrorCode.REFLECTION_TARGET_REQUIRED, "journal.reflection.target-required"));
        mvc.perform(multipart(path(false)).header(TraceFilter.TRACE_HEADER, FIXTURE_TRACE_ID).accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errorCode").value("REFLECTION_TARGET_REQUIRED"))
                .andExpect(jsonPath("$.traceId").value(FIXTURE_TRACE_ID));
    }

    @Test
    void bindingFailureUsesValidationCodeBeforeService() throws Exception {
        mvc.perform(multipart(path(false)).param("refContentType", FIXTURE_INVALID_TYPE)
                        .header(TraceFilter.TRACE_HEADER, FIXTURE_TRACE_ID).accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errorCode").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.rsltList[0].field").value("refContentType"));
        verifyNoInteractions(service);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void successHasNoErrorDiagnostics(boolean modify) throws Exception {
        final var success = ServiceResponse.builder().rslt(true).build();
        when(service.regist(any(JournalReflectionPostDto.class), any(MultipartHttpServletRequest.class))).thenReturn(success);
        when(service.modify(any(JournalReflectionPostDto.class), any(MultipartHttpServletRequest.class))).thenReturn(success);
        mvc.perform(multipart(path(modify)).param("refId", String.valueOf(FIXTURE_TARGET_ID)).param("refContentType", "JOURNAL_DIARY")
                        .header(TraceFilter.TRACE_HEADER, FIXTURE_TRACE_ID).accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isOk()).andExpect(jsonPath("$.rslt").value(true))
                .andExpect(jsonPath("$.errorCode").doesNotExist()).andExpect(jsonPath("$.traceId").doesNotExist());
    }

    /** 서비스의 실제 대상 필수 검증이 메시지와 독립적인 코드를 지정한다. */
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void serviceMarksMissingTarget(boolean missingType) {
        final var actual = new JournalReflectionService(null, null, null, null, null, null, null, null);
        final var dto = JournalReflectionPostDto.builder().refId(missingType ? FIXTURE_TARGET_ID : null)
                .refContentType(missingType ? null : ContentType.JOURNAL_DIARY).build();
        assertThatThrownBy(() -> actual.preRegist(dto)).isInstanceOfSatisfying(CodedBusinessException.class,
                ex -> assertThat(ex.getErrorCode()).isEqualTo(ErrorCode.REFLECTION_TARGET_REQUIRED));
    }

    private String path(boolean modify) { return modify ? "/api/journal/reflection/" + FIXTURE_ID : "/api/journal/reflections"; }
}
