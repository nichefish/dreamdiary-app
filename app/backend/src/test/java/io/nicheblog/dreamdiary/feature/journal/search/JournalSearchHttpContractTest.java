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
import org.junit.jupiter.api.Test;
import io.nicheblog.dreamdiary.feature.journal.entry.model.JournalEntryDto;
import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchMatch;
import java.util.List;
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
    private static final String FIXTURE_TXT_BODY="FIXTURE_TXT_BODY";
    private static final String FIXTURE_SEGMENT_TEXT="<code>FIXTURE_TEXT</code>";

    @Test void txtExportAlwaysDisablesPresentationAndPreservesTextAttachment() throws Exception {
        var views=mock(JournalEntryMyViewService.class); var resolver=mock(JournalEntryTypeResolver.class);
        var exporter=mock(io.nicheblog.dreamdiary.feature.journal.entry.service.JournalEntryExportService.class);
        when(resolver.resolveByRawTypeOrFallback(eq("DIARY"),any())).thenReturn(ContentType.JOURNAL_DIARY);
        when(views.getMyList(any(),eq(ContentType.JOURNAL_DIARY))).thenAnswer(invocation -> {
            io.nicheblog.dreamdiary.feature.journal.entry.model.JournalEntrySearchParam param=invocation.getArgument(0);
            org.junit.jupiter.api.Assertions.assertFalse(param.isIncludeSearchMatches());
            return List.of();
        });
        when(exporter.buildTxt(anyList(),any(),eq(true))).thenReturn(FIXTURE_TXT_BODY);
        var mvc=MockMvcBuilders.standaloneSetup(new io.nicheblog.dreamdiary.feature.journal.entry.controller.JournalEntryExportController(views,exporter,resolver)).build();
        mvc.perform(get("/api/journal/entries/export").param("type","DIARY").param("searchKeywords",JournalSearchTestDatabase.FIXTURE_BODY_KEYWORD).param("includeSearchMatches","true"))
                .andExpect(status().isOk()).andExpect(content().string(FIXTURE_TXT_BODY))
                .andExpect(header().string("Content-Disposition",org.hamcrest.Matchers.startsWith("attachment;")));
    }

    @Test void bindsPresentationOptionAndSerializesOnlyTypedTextAndFieldValues() throws Exception {
        var views=mock(JournalEntryMyViewService.class); var resolver=mock(JournalEntryTypeResolver.class);
        when(resolver.resolveByRawTypeOrFallback(eq("DIARY"),any())).thenReturn(ContentType.JOURNAL_DIARY);
        var match=new JournalSearchMatch(List.of(new JournalSearchMatch.Keyword(JournalSearchTestDatabase.FIXTURE_BODY_KEYWORD,List.of(JournalSearchMatch.Field.CONTENT))),
                List.of(new JournalSearchMatch.FieldSnippets(JournalSearchMatch.Field.CONTENT,List.of(new JournalSearchMatch.Snippet(List.of(new JournalSearchMatch.Segment(FIXTURE_SEGMENT_TEXT,true)))))));
        when(views.getMyList(any(),eq(ContentType.JOURNAL_DIARY))).thenAnswer(invocation -> {
            io.nicheblog.dreamdiary.feature.journal.entry.model.JournalEntrySearchParam param=invocation.getArgument(0);
            return List.of(JournalEntryDto.builder().id(JournalSearchTestDatabase.FIXTURE_ENTRY_ID).searchMatch(param.isIncludeSearchMatches() ? match : null).build());
        });
        var mvc=MockMvcBuilders.standaloneSetup(new JournalEntryRestController(mock(JournalEntryService.class),views,resolver,mock(JournalCategoryMapSaveHelper.class))).build();
        try(var messages=mockStatic(MessageUtils.class)) {
            mvc.perform(get("/api/journal/entries").param("type","DIARY").param("searchKeywords",JournalSearchTestDatabase.FIXTURE_BODY_KEYWORD).param("includeSearchMatches","true"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.rsltList[0].searchMatch.keywords[0].fields[0]").value("CONTENT"))
                    .andExpect(jsonPath("$.rsltList[0].searchMatch.snippets[0].snippets[0].segments[0].text").value(FIXTURE_SEGMENT_TEXT))
                    .andExpect(jsonPath("$.rsltList[0].searchMatch.snippets[0].snippets[0].segments[0].matched").value(true));
            mvc.perform(get("/api/journal/entries").param("type","DIARY").param("searchKeywords",JournalSearchTestDatabase.FIXTURE_BODY_KEYWORD))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.rsltList[0].searchMatch").doesNotExist());
        }
    }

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
