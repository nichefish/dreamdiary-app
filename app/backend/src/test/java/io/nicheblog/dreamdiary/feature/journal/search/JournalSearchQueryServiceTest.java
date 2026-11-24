package io.nicheblog.dreamdiary.feature.journal.search;

import io.nicheblog.dreamdiary.feature.journal.search.config.JournalSearchProperties;
import io.nicheblog.dreamdiary.feature.journal.search.port.JournalSearchLookup;
import io.nicheblog.dreamdiary.feature.journal.search.port.JournalSearchOutbox;
import io.nicheblog.dreamdiary.feature.journal.search.service.JournalSearchQueryService;
import io.nicheblog.dreamdiary.global.exception.ServiceUnavailableException;
import org.junit.jupiter.api.Test;
import java.time.Duration;
import java.util.List;
import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchHit;
import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchMatch;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static io.nicheblog.dreamdiary.feature.journal.search.JournalSearchTestDatabase.*;

/** 저장 후 미반영 결과·장애를 정상 빈 결과로 반환하지 않는 계약을 검증한다. */
class JournalSearchQueryServiceTest {
    @Test void observedWriteDuringLookupWaitsAndQueriesAgain() throws Exception {
        var outbox=mock(JournalSearchOutbox.class);
        var lookup=mock(JournalSearchLookup.class);
        when(outbox.pendingCount(FIXTURE_OWNER)).thenReturn(0L,1L,0L,0L);
        when(lookup.findMatches(anyString(),anyString(),anyList(),eq(false))).thenReturn(List.of(),List.of(new JournalSearchHit(FIXTURE_ENTRY_ID,null)));
        assertEquals(List.of(FIXTURE_ENTRY_ID),new JournalSearchQueryService(outbox,lookup,new JournalSearchProperties())
                .findEntryIds(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_TITLE)));
        verify(lookup,times(2)).findMatches(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_TITLE),false);
    }
    @Test void waitsForOwnedPendingWorkAndNormalizesKeywords() throws Exception {
        var outbox = mock(JournalSearchOutbox.class);
        var lookup = mock(JournalSearchLookup.class);
        when(outbox.pendingCount(FIXTURE_OWNER)).thenReturn(1L, 0L, 0L);
        when(lookup.findMatches(FIXTURE_OWNER, "JOURNAL_DIARY", List.of(FIXTURE_TITLE),false)).thenReturn(List.of(new JournalSearchHit(FIXTURE_ENTRY_ID,null)));
        var service = new JournalSearchQueryService(outbox, lookup, new JournalSearchProperties());
        assertEquals(List.of(FIXTURE_ENTRY_ID), service.findEntryIds(FIXTURE_OWNER, "JOURNAL_DIARY", List.of(" "+FIXTURE_TITLE+" ", FIXTURE_TITLE)));
    }
    @Test void pendingTimeoutDoesNotQueryTheStaleIndex() {
        var outbox=mock(JournalSearchOutbox.class);
        var lookup=mock(JournalSearchLookup.class);
        when(outbox.pendingCount(FIXTURE_OWNER)).thenReturn(1L);
        var properties=new JournalSearchProperties(); properties.setSearchWaitTimeout(Duration.ofMillis(1));
        assertThrows(ServiceUnavailableException.class, () -> new JournalSearchQueryService(outbox,lookup,properties)
                .findEntryIds(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_TITLE)));
        verifyNoInteractions(lookup);
    }
    @Test void indexFailurePropagatesAsServiceUnavailable() throws Exception {
        var outbox=mock(JournalSearchOutbox.class);
        var lookup=mock(JournalSearchLookup.class);
        when(lookup.findMatches(anyString(),anyString(),anyList(),anyBoolean())).thenThrow(new java.io.IOException());
        assertThrows(ServiceUnavailableException.class, () -> new JournalSearchQueryService(outbox,lookup,new JournalSearchProperties())
                .findEntryIds(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_TITLE)));
    }

    @Test void observedWriteReplacesPresentationWithTheRetriedResponse() throws Exception {
        var outbox=mock(JournalSearchOutbox.class);
        var lookup=mock(JournalSearchLookup.class);
        var fresh=new JournalSearchMatch(List.of(new JournalSearchMatch.Keyword(FIXTURE_TITLE,List.of(JournalSearchMatch.Field.TITLE))),List.of());
        when(outbox.pendingCount(FIXTURE_OWNER)).thenReturn(0L,1L,0L,0L);
        when(lookup.findMatches(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_TITLE),true))
                .thenReturn(List.of(),List.of(new JournalSearchHit(FIXTURE_ENTRY_ID,fresh)));
        var actual=new JournalSearchQueryService(outbox,lookup,new JournalSearchProperties())
                .findMatches(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(" "+FIXTURE_TITLE+" ",FIXTURE_TITLE),true);
        assertEquals(List.of(new JournalSearchHit(FIXTURE_ENTRY_ID,fresh)),actual);
        verify(lookup,times(2)).findMatches(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_TITLE),true);
    }
}
