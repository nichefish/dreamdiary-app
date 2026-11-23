package io.nicheblog.dreamdiary.feature.journal.search;

import io.nicheblog.dreamdiary.feature.attachable._shared.type.ContentType;
import io.nicheblog.dreamdiary.feature.journal._shared.helper.JournalCategoryMapSaveHelper;
import io.nicheblog.dreamdiary.feature.journal.entry.controller.JournalEntryRestController;
import io.nicheblog.dreamdiary.feature.journal.entry.service.JournalEntryService;
import io.nicheblog.dreamdiary.feature.journal.entry.service.my.JournalEntryMyViewService;
import io.nicheblog.dreamdiary.feature.journal.entry.service.policy.JournalEntryTypeResolver;
import io.nicheblog.dreamdiary.global.exception.ErrorCode;
import io.nicheblog.dreamdiary.global.exception.ServiceUnavailableException;
import io.nicheblog.dreamdiary.global.handler.ApplicationEventPublisherWrapper;
import io.nicheblog.dreamdiary.global.util.MessageUtils;
import io.nicheblog.dreamdiary.infrastructure.log.filter.TraceFilter;
import io.nicheblog.dreamdiary.infrastructure.web.handler.BaseExceptionHandler;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** 실제 목록 컨트롤러·추적 필터·예외 처리기로 검색 실패가 503과 고유 코드로 전달되는지 검증한다. */
class JournalSearchHttpContractTest {
    private static final String FIXTURE_TRACE_ID="11111111-2222-4333-8444-555555555555";
    private static final String FIXTURE_SAFE_MESSAGE="FIXTURE_SEARCH_UNAVAILABLE";

    @ParameterizedTest
    @EnumSource(value=ErrorCode.class,names={"JOURNAL_SEARCH_NOT_READY","JOURNAL_SEARCH_UNAVAILABLE"})
    void unavailableSearchKeepsCodeStatusAndTrace(ErrorCode code) throws Exception {
        var views=mock(JournalEntryMyViewService.class);
        var resolver=mock(JournalEntryTypeResolver.class);
        when(resolver.resolveByRawTypeOrFallback(eq("DIARY"),any())).thenReturn(ContentType.JOURNAL_DIARY);
        var error=new ServiceUnavailableException(code,"journal.search.unavailable");
        when(views.getMyList(any(),eq(ContentType.JOURNAL_DIARY))).thenThrow(error);
        var mvc=MockMvcBuilders.standaloneSetup(new JournalEntryRestController(mock(JournalEntryService.class),
                        views,resolver,mock(JournalCategoryMapSaveHelper.class)))
                .setControllerAdvice(new BaseExceptionHandler(mock(ApplicationEventPublisherWrapper.class)))
                .addFilters(new TraceFilter()).build();
        try (var messages=mockStatic(MessageUtils.class)) {
            messages.when(() -> MessageUtils.getExceptionMsg(error)).thenReturn(FIXTURE_SAFE_MESSAGE);
            mvc.perform(get("/api/journal/entries").param("type","DIARY")
                            .param("searchKeywords",JournalSearchTestDatabase.FIXTURE_BODY_KEYWORD)
                            .header(TraceFilter.TRACE_HEADER,FIXTURE_TRACE_ID).accept(MediaType.APPLICATION_JSON))
                    .andExpect(status().isServiceUnavailable())
                    .andExpect(jsonPath("$.rslt").value(false))
                    .andExpect(jsonPath("$.status").value(503))
                    .andExpect(jsonPath("$.errorCode").value(code.name()))
                    .andExpect(jsonPath("$.message").value(FIXTURE_SAFE_MESSAGE))
                    .andExpect(jsonPath("$.traceId").value(FIXTURE_TRACE_ID))
                    .andExpect(header().string(TraceFilter.TRACE_HEADER,FIXTURE_TRACE_ID));
        }
    }
}
