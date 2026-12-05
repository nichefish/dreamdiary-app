package io.nicheblog.dreamdiary.feature.journal.search;

import io.nicheblog.dreamdiary.infrastructure.search.journal.JournalSearchOutboxRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static io.nicheblog.dreamdiary.feature.journal.search.JournalSearchTestDatabase.*;
import static org.junit.jupiter.api.Assertions.*;

/** 실제 DB와 분리해 원본과 outbox의 원자성·재처리·동시 변경을 검증한다. */
class JournalSearchOutboxRepositoryTest {
    private JournalSearchTestDatabase db;
    private JournalSearchOutboxRepository repository;

    @BeforeEach
    void setUp() {
        db = new JournalSearchTestDatabase();
        repository = new JournalSearchOutboxRepository(db.dataSource);
    }

    @Test
    void enqueueRequiresTheSourceTransaction() {
        assertThrows(IllegalStateException.class, () -> repository.enqueue(FIXTURE_ENTRY_ID));
        assertEquals(0, repository.pendingCount());
    }

    @Test
    void consumptionCannotAcknowledgeAnUncommittedSourceTransaction() {
        db.transaction.executeWithoutResult(status -> {
            repository.enqueue(FIXTURE_ENTRY_ID);
            assertThrows(IllegalStateException.class, () -> repository.processNext(
                    (id, version) -> fail("Source transaction is still open"), Duration.ofSeconds(30)));
        });
        assertEquals(1, repository.pendingCount());
    }

    @Test
    void rollbackRemovesBothSourceChangeAndOutboxRequest() {
        db.transaction.executeWithoutResult(status -> {
            db.insertEntry();
            repository.enqueue(FIXTURE_ENTRY_ID);
            status.setRollbackOnly();
        });
        assertEquals(0, db.jdbc.queryForObject("SELECT COUNT(*) FROM journal_entry", Integer.class));
        assertEquals(0, repository.pendingCount());
    }

    @Test
    void coalescesRequestsAndPreservesVersionsAfterAcknowledgement() {
        enqueue();
        enqueue();
        List<Long> versions = new ArrayList<>();
        assertEquals(JournalSearchOutboxRepository.Outcome.SYNCED,
                repository.processNext((id, version) -> versions.add(version), Duration.ofSeconds(30)));
        assertEquals(List.of(2L), versions);
        assertEquals(0, repository.pendingCount());
        enqueue();
        repository.processNext((id, version) -> versions.add(version), Duration.ofSeconds(30));
        assertEquals(List.of(2L, 3L), versions);
        assertEquals(1, db.jdbc.queryForObject("SELECT COUNT(*) FROM journal_search_outbox", Integer.class));
    }

    @Test
    void failedWriteSurvivesRepositoryRestartAndKeepsPrivateErrorTextOutOfQueue() {
        enqueue();
        assertEquals(JournalSearchOutboxRepository.Outcome.FAILED,
                repository.processNext((id, version) -> { throw new IOException(FIXTURE_BODY); }, Duration.ofSeconds(30)));
        assertEquals(1, repository.pendingCount());
        assertEquals(1, db.jdbc.queryForObject("SELECT attempt_count FROM journal_search_outbox", Integer.class));
        assertEquals("INDEX_SYNC_FAILED", db.jdbc.queryForObject("SELECT last_error_code FROM journal_search_outbox", String.class));
        assertEquals(JournalSearchOutboxRepository.Outcome.EMPTY,
                repository.processNext((id, version) -> fail("Retry delay must be respected"), Duration.ofSeconds(30)));
        db.jdbc.update("UPDATE journal_search_outbox SET available_at=TIMESTAMP '2000-01-01 00:00:00'");
        var restarted = new JournalSearchOutboxRepository(db.dataSource);
        assertEquals(JournalSearchOutboxRepository.Outcome.SYNCED,
                restarted.processNext((id, version) -> assertEquals(1L, version), Duration.ofSeconds(30)));
        assertEquals(0, restarted.pendingCount());
    }

    @Test
    void aNewRequestCannotBeLostWhileThePreviousVersionIsBeingIndexed() throws Exception {
        enqueue();
        var pool = Executors.newFixedThreadPool(2);
        var indexing = new CountDownLatch(1);
        var releaseIndexing = new CountDownLatch(1);
        var producerStarted = new CountDownLatch(1);
        try {
            var consumer = pool.submit(() -> repository.processNext((id, version) -> {
                indexing.countDown();
                assertTrue(releaseIndexing.await(5, TimeUnit.SECONDS));
            }, Duration.ofSeconds(30)));
            assertTrue(indexing.await(5, TimeUnit.SECONDS));
            var producer = pool.submit(() -> {
                producerStarted.countDown();
                enqueue();
            });
            assertTrue(producerStarted.await(5, TimeUnit.SECONDS));
            releaseIndexing.countDown();
            assertEquals(JournalSearchOutboxRepository.Outcome.SYNCED, consumer.get(10, TimeUnit.SECONDS));
            producer.get(10, TimeUnit.SECONDS);
            assertEquals(1, repository.pendingCount());
            repository.processNext((id, version) -> assertEquals(2L, version), Duration.ofSeconds(30));
            assertEquals(0, repository.pendingCount());
        } finally {
            releaseIndexing.countDown();
            pool.shutdownNow();
        }
    }

    private void enqueue() {
        db.transaction.executeWithoutResult(status -> repository.enqueue(FIXTURE_ENTRY_ID));
    }

    @Test
    void fullEnqueuePreservesExistingVersionsAndAddsMissingSources() {
        db.insertEntry();
        enqueue();
        repository.processNext((id,version) -> {},Duration.ofSeconds(30));
        db.jdbc.update("INSERT INTO journal_entry(id,created_by,content_type,journal_chapter_id) VALUES(?,?,?,?)",
                FIXTURE_ENTRY_ID+1,FIXTURE_OTHER_OWNER,"JOURNAL_DREAM",11);
        assertEquals(2,repository.enqueueAll());
        assertEquals(2,repository.pendingCount());
        assertEquals(2L,db.jdbc.queryForObject("SELECT requested_version FROM journal_search_outbox WHERE journal_entry_id=?",Long.class,FIXTURE_ENTRY_ID));
        assertEquals(1L,db.jdbc.queryForObject("SELECT indexed_version FROM journal_search_outbox WHERE journal_entry_id=?",Long.class,FIXTURE_ENTRY_ID));
        assertEquals(1L,db.jdbc.queryForObject("SELECT requested_version FROM journal_search_outbox WHERE journal_entry_id=?",Long.class,FIXTURE_ENTRY_ID+1));
    }

    @Test
    void bulkFailureAcknowledgesNoneAndOwnedPendingIncludesSoftDeletedSources() {
        db.insertEntry();
        db.jdbc.update("INSERT INTO journal_entry(id,created_by,content_type,journal_chapter_id) VALUES(?,?,?,?)",
                FIXTURE_ENTRY_ID+1, FIXTURE_OTHER_OWNER,"JOURNAL_DIARY",11);
        db.transaction.executeWithoutResult(status -> {
            repository.enqueue(FIXTURE_ENTRY_ID);
            repository.enqueue(FIXTURE_ENTRY_ID+1);
        });
        assertEquals(1, repository.pendingCount(FIXTURE_OWNER));
        db.jdbc.update("UPDATE journal_entry SET deleted_at=CURRENT_TIMESTAMP WHERE id=?", FIXTURE_ENTRY_ID);
        assertEquals(1, repository.pendingCount(FIXTURE_OWNER));
        var result=repository.processBatch(200, requests -> { throw new IOException(); }, Duration.ofSeconds(30));
        assertEquals(2,result.failed());
        assertEquals(2,repository.pendingCount());
        assertEquals(0L,db.jdbc.queryForObject("SELECT SUM(indexed_version) FROM journal_search_outbox",Long.class));
    }
}
