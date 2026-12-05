package io.nicheblog.dreamdiary.feature.journal.search;

import io.nicheblog.dreamdiary.feature.journal.search.config.JournalSearchProperties;
import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchDocument;
import io.nicheblog.dreamdiary.infrastructure.search.journal.JournalSearchOutboxRepository;
import io.nicheblog.dreamdiary.feature.journal.search.service.JournalSearchWorker;
import io.nicheblog.dreamdiary.infrastructure.search.journal.JournalSearchJdbcDocumentSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.util.HashMap;
import java.util.Map;

import static io.nicheblog.dreamdiary.feature.journal.search.JournalSearchTestDatabase.*;
import static org.junit.jupiter.api.Assertions.*;

/** 실제 outbox·원본 조회·워커 결합을 가상 색인 포트로 검증한다. */
class JournalSearchWorkerTest {
    private JournalSearchTestDatabase db;
    private JournalSearchOutboxRepository outbox;
    private JournalSearchJdbcDocumentSource source;
    private final Map<Integer, JournalSearchDocument> indexed = new HashMap<>();
    private final Map<Integer, Long> versions = new HashMap<>();

    @BeforeEach
    void setUp() {
        db = new JournalSearchTestDatabase();
        db.insertEntry();
        outbox = new JournalSearchOutboxRepository(db.dataSource);
        source = new JournalSearchJdbcDocumentSource(db.dataSource);
    }

    @Test
    void newerSourceAndDeletionReplaceTheSameDocumentWithIncreasingVersions() {
        request();
        var worker = new JournalSearchWorker(outbox, source, (document, version) -> {
            indexed.put(document.entryId(), document);
            versions.put(document.entryId(), version);
        }, new JournalSearchProperties(), Runnable::run);
        worker.processBatch();
        assertEquals(FIXTURE_BODY, indexed.get(FIXTURE_ENTRY_ID).content());
        assertEquals(1L, versions.get(FIXTURE_ENTRY_ID));
        db.transaction.executeWithoutResult(status -> {
            db.jdbc.update("UPDATE journal_entry SET content=? WHERE id=?", FIXTURE_REFLECTION_BODY, FIXTURE_ENTRY_ID);
            outbox.enqueue(FIXTURE_ENTRY_ID);
        });
        worker.processBatch();
        assertEquals(FIXTURE_REFLECTION_BODY, indexed.get(FIXTURE_ENTRY_ID).content());
        db.transaction.executeWithoutResult(status -> {
            db.jdbc.update("UPDATE journal_entry SET deleted_at=CURRENT_TIMESTAMP WHERE id=?", FIXTURE_ENTRY_ID);
            outbox.enqueue(FIXTURE_ENTRY_ID);
        });
        worker.processBatch();
        assertTrue(indexed.get(FIXTURE_ENTRY_ID).deleted());
        assertNull(indexed.get(FIXTURE_ENTRY_ID).owner());
        assertEquals(3L, versions.get(FIXTURE_ENTRY_ID));
        assertEquals(0, outbox.pendingCount());
    }

    @Test
    void connectionFailureDoesNotAcknowledgeTheRequestOrChangeTheSource() {
        request();
        var worker = new JournalSearchWorker(outbox, source,
                (document, version) -> { throw new IOException(FIXTURE_BODY); }, new JournalSearchProperties(), Runnable::run);
        worker.processBatch();
        assertEquals(1, outbox.pendingCount());
        assertEquals(0L, db.jdbc.queryForObject("SELECT indexed_version FROM journal_search_outbox", Long.class));
        assertEquals(FIXTURE_BODY, db.jdbc.queryForObject("SELECT content FROM journal_entry", String.class));
    }

    @Test
    void schedulerSubmitsOnlyOneBatchWhileTheExecutorHasNotStartedIt() {
        request();
        var queued = new java.util.ArrayList<Runnable>();
        var worker = new JournalSearchWorker(outbox, source, (document, version) -> { }, new JournalSearchProperties(), queued::add);
        worker.scheduleBatch();
        worker.scheduleBatch();
        assertEquals(1, queued.size());
        assertEquals(1, outbox.pendingCount());
        queued.remove(0).run();
        assertEquals(0, outbox.pendingCount());
        worker.scheduleBatch();
        assertEquals(1, queued.size());
    }

    @Test
    void executorRejectionPreservesTheRequestAndAllowsTheNextTick() {
        request();
        var submissions = new java.util.concurrent.atomic.AtomicInteger();
        var worker = new JournalSearchWorker(outbox, source, (document, version) -> { }, new JournalSearchProperties(), work -> {
            if (submissions.getAndIncrement() == 0) throw new java.util.concurrent.RejectedExecutionException();
            work.run();
        });
        worker.scheduleBatch();
        assertEquals(1, outbox.pendingCount());
        worker.scheduleBatch();
        assertEquals(0, outbox.pendingCount());
    }

    private void request() {
        db.transaction.executeWithoutResult(status -> outbox.enqueue(FIXTURE_ENTRY_ID));
    }
}
