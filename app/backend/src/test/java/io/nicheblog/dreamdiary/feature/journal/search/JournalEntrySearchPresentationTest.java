package io.nicheblog.dreamdiary.feature.journal.search;

import io.nicheblog.dreamdiary.feature.attachable._shared.type.ContentType;
import io.nicheblog.dreamdiary.feature.journal.entry.model.*;
import io.nicheblog.dreamdiary.feature.journal.entry.service.JournalEntryService;
import io.nicheblog.dreamdiary.feature.journal.entry.service.JournalEntryKeywordReadService;
import io.nicheblog.dreamdiary.feature.journal.entry.service.policy.*;
import io.nicheblog.dreamdiary.feature.journal.search.model.*;
import io.nicheblog.dreamdiary.feature.journal.search.service.JournalSearchQueryService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.*;
import org.mockito.junit.jupiter.MockitoExtension;
import java.util.*;
import static io.nicheblog.dreamdiary.feature.journal.search.JournalSearchTestDatabase.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** DB가 확정한 결과·순서에만 표시 자료를 결합하고 요청 표시 옵션을 DB 조건에서 제거한다. */
@ExtendWith(MockitoExtension.class)
class JournalEntrySearchPresentationTest {
    private static final int FIXTURE_FILTERED_ID=102, FIXTURE_LAST_ID=103, FIXTURE_REFLECTION_ID=201;
    private static final String FIXTURE_DATE="2026-01-05";
    @Mock JournalEntryPolicyResolver policyResolver;
    @Mock JournalSearchQueryService query;
    @Mock JournalEntryKeywordReadService keywordRead;
    @Spy @InjectMocks JournalEntryService service;

    @Test void joinsByIdAfterDatabaseFiltersAndKeepsDatabaseOrderAndOriginalHtml() throws Exception {
        when(policyResolver.resolve(ContentType.JOURNAL_DIARY)).thenReturn(JournalEntryTypePolicy.from(ContentType.JOURNAL_DIARY));
        var first=match(JournalSearchMatch.Field.TITLE); var last=match(JournalSearchMatch.Field.REFLECTION);
        when(query.findMatches(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_BODY_KEYWORD),true))
                .thenReturn(List.of(new JournalSearchHit(FIXTURE_ENTRY_ID,first),new JournalSearchHit(FIXTURE_FILTERED_ID,first),new JournalSearchHit(FIXTURE_LAST_ID,last)));
        var one=JournalEntryDto.builder().id(FIXTURE_ENTRY_ID).content(FIXTURE_HTML_BODY).markdownContent(FIXTURE_HTML_BODY).build();
        var three=JournalEntryDto.builder().id(FIXTURE_LAST_ID).content(FIXTURE_HTML_REFLECTION).markdownContent(FIXTURE_HTML_REFLECTION).build();
        when(keywordRead.getListDto(anyMap())).thenReturn(List.of(three,one));
        var param=JournalEntrySearchParam.builder().createdBy(FIXTURE_OTHER_OWNER).searchKeywords(List.of(FIXTURE_BODY_KEYWORD)).includeSearchMatches(true).build();
        var entries=service.getListDtoByUser(FIXTURE_OWNER,param,ContentType.JOURNAL_DIARY);
        assertEquals(List.of(FIXTURE_LAST_ID,FIXTURE_ENTRY_ID),entries.stream().map(JournalEntryDto::getId).toList());
        assertEquals(last,three.getSearchMatch()); assertEquals(first,one.getSearchMatch());
        assertEquals(FIXTURE_HTML_BODY,one.getContent()); assertEquals(FIXTURE_HTML_BODY,one.getMarkdownContent());
        verify(keywordRead).getListDto(ArgumentMatchers.<Map<String,Object>>argThat(values -> !values.containsKey("includeSearchMatches")
                && !values.containsKey("searchKeywords") && FIXTURE_OWNER.equals(values.get("createdBy"))
                && List.of(FIXTURE_ENTRY_ID,FIXTURE_FILTERED_ID,FIXTURE_LAST_ID).equals(values.get("entryIds"))));
        var order=inOrder(query,keywordRead);
        order.verify(query).findMatches(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_BODY_KEYWORD),true);
        order.verify(keywordRead).getListDto(anyMap());
    }

    @Test void titleOnlySearchDoesNotCallEsOrPassPresentationOptionToDatabase() throws Exception {
        when(policyResolver.resolve(ContentType.JOURNAL_DIARY)).thenReturn(JournalEntryTypePolicy.from(ContentType.JOURNAL_DIARY));
        doReturn(List.of()).when(service).getListDto(ArgumentMatchers.<String,Object>anyMap());
        var param=JournalEntrySearchParam.builder().title(FIXTURE_TITLE).includeSearchMatches(true).build();
        assertTrue(service.getListDtoByUser(FIXTURE_OWNER,param,ContentType.JOURNAL_DIARY).isEmpty());
        verifyNoInteractions(query,keywordRead);
        verify(service).getListDto(ArgumentMatchers.<Map<String,Object>>argThat(values -> !values.containsKey("includeSearchMatches") && FIXTURE_TITLE.equals(values.get("title"))));
    }

    @Test void failedEsLookupNeverStartsTheDatabaseRead() throws Exception {
        when(policyResolver.resolve(ContentType.JOURNAL_DIARY)).thenReturn(JournalEntryTypePolicy.from(ContentType.JOURNAL_DIARY));
        when(query.findMatches(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_BODY_KEYWORD),false)).thenThrow(new IllegalStateException());
        assertThrows(IllegalStateException.class,()->service.getListDtoByUser(FIXTURE_OWNER,JournalEntrySearchParam.builder().searchKeywords(List.of(FIXTURE_BODY_KEYWORD)).build(),ContentType.JOURNAL_DIARY));
        verifyNoInteractions(keywordRead);
    }

    @Test void defaultKeywordSearchKeepsPresentationAbsent() throws Exception {
        when(policyResolver.resolve(ContentType.JOURNAL_DIARY)).thenReturn(JournalEntryTypePolicy.from(ContentType.JOURNAL_DIARY));
        when(query.findMatches(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_BODY_KEYWORD),false)).thenReturn(List.of(new JournalSearchHit(FIXTURE_ENTRY_ID,null)));
        var dto=JournalEntryDto.builder().id(FIXTURE_ENTRY_ID).build();
        when(keywordRead.getListDto(anyMap())).thenReturn(List.of(dto));
        assertNull(service.getListDtoByUser(FIXTURE_OWNER,JournalEntrySearchParam.builder().searchKeywords(List.of(FIXTURE_BODY_KEYWORD)).build(),ContentType.JOURNAL_DIARY).get(0).getSearchMatch());
    }

    private static JournalSearchMatch match(JournalSearchMatch.Field field) {
        return new JournalSearchMatch(List.of(new JournalSearchMatch.Keyword(FIXTURE_BODY_KEYWORD,List.of(field))),List.of(new JournalSearchMatch.FieldSnippets(field,List.of())));
    }

    @Test void annualSearchAlwaysUsesIdOnlyProjection() throws Exception {
        when(policyResolver.resolve(ContentType.JOURNAL_DIARY)).thenReturn(JournalEntryTypePolicy.from(ContentType.JOURNAL_DIARY));
        when(query.findMatches(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_BODY_KEYWORD),false)).thenReturn(List.of());
        var param=JournalEntrySearchParam.builder().searchKeywords(List.of(FIXTURE_BODY_KEYWORD)).includeSearchMatches(true).build();
        assertTrue(service.getAnnualListDtoByUser(FIXTURE_OWNER,param,ContentType.JOURNAL_DIARY).isEmpty());
        assertFalse(param.isIncludeSearchMatches());
    }

    @Test void txtFormatterUsesOriginalContentAndReflectionsRegardlessOfPresentation() {
        var tags=mock(io.nicheblog.dreamdiary.feature.attachable.tag.service.TagService.class);
        when(tags.getTagListByIds(any())).thenReturn(List.of());
        var exporter=new io.nicheblog.dreamdiary.feature.journal.entry.service.JournalEntryExportService(tags);
        var entry=JournalEntryDto.builder().id(FIXTURE_ENTRY_ID).stdrdDt(FIXTURE_DATE).sortOrder(1).content(FIXTURE_HTML_BODY)
                .reflectionList(List.of(JournalEntryDto.builder().id(FIXTURE_REFLECTION_ID).content(FIXTURE_HTML_REFLECTION).build())).build();
        var param=JournalEntrySearchParam.builder().build();
        String original=exporter.buildTxt(List.of(entry),param,true);
        entry.setSearchMatch(match(JournalSearchMatch.Field.CONTENT));
        assertEquals(original,exporter.buildTxt(List.of(entry),param,true));
        assertTrue(original.contains("<code>"));
    }
}
