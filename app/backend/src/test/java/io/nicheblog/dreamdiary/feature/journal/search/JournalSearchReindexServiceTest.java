package io.nicheblog.dreamdiary.feature.journal.search;

import io.nicheblog.dreamdiary.feature.journal.search.port.*;
import io.nicheblog.dreamdiary.feature.journal.search.service.JournalSearchReindexService;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** 초기 색인의 전체 ack와 검색 준비 완료 상태 사이의 순서를 검증한다. */
class JournalSearchReindexServiceTest {
    @Test void concurrentWorkerFinishingLastRequestStillCompletesRebuild() throws Exception {
        var outbox=mock(JournalSearchOutbox.class);
        var index=mock(JournalSearchIndexMaintenance.class);
        when(outbox.pendingCount()).thenReturn(1L,0L);
        when(outbox.processBatch(eq(200),any(),any())).thenReturn(new JournalSearchOutbox.BatchResult(0,0));
        new JournalSearchReindexService(outbox,mock(JournalSearchDocumentSource.class),index).rebuild();
        verify(index).completeRebuild();
    }
    @Test void marksReadyOnlyAfterEveryPendingBatchIsAcknowledged() throws Exception {
        var outbox=mock(JournalSearchOutbox.class);
        var source=mock(JournalSearchDocumentSource.class);
        var index=mock(JournalSearchIndexMaintenance.class);
        when(outbox.enqueueAll()).thenReturn(1L);
        when(outbox.pendingCount()).thenReturn(1L,0L);
        when(outbox.processBatch(eq(200),any(),any())).thenReturn(new JournalSearchOutbox.BatchResult(1,0));
        assertEquals(1,new JournalSearchReindexService(outbox,source,index).rebuild());
        var order=inOrder(index,outbox);
        order.verify(index).beginRebuild(); order.verify(outbox).enqueueAll();
        order.verify(outbox).pendingCount(); order.verify(outbox).processBatch(eq(200),any(),any());
        order.verify(outbox).pendingCount(); order.verify(index).completeRebuild();
    }
    @Test void failedBatchKeepsSearchUninitialized() throws Exception {
        var outbox=mock(JournalSearchOutbox.class);
        var index=mock(JournalSearchIndexMaintenance.class);
        when(outbox.pendingCount()).thenReturn(1L);
        when(outbox.processBatch(eq(200),any(),any())).thenReturn(new JournalSearchOutbox.BatchResult(0,1));
        assertThrows(IllegalStateException.class, () -> new JournalSearchReindexService(outbox,mock(JournalSearchDocumentSource.class),index).rebuild());
        verify(index,never()).completeRebuild();
    }
}
