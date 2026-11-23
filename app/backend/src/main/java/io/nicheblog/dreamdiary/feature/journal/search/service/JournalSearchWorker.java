package io.nicheblog.dreamdiary.feature.journal.search.service;

import io.nicheblog.dreamdiary.feature.journal.search.config.JournalSearchProperties;
import io.nicheblog.dreamdiary.feature.journal.search.port.JournalSearchDocumentSource;
import io.nicheblog.dreamdiary.feature.journal.search.port.JournalSearchIndex;
import io.nicheblog.dreamdiary.feature.journal.search.port.JournalSearchOutbox;
import lombok.extern.log4j.Log4j2;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicBoolean;

/** 영속 outbox를 제한된 배치로 소비하며 검색 투영을 최신 원본에 수렴시킨다. */
@Service
@Log4j2
public class JournalSearchWorker {
    private final JournalSearchOutbox outbox;
    private final JournalSearchDocumentSource source;
    private final JournalSearchIndex index;
    private final JournalSearchProperties properties;
    private final Executor executor;
    private final AtomicBoolean scheduled = new AtomicBoolean(false);

    /** 기존 공용 실행기를 사용하며 배치 대기 중에도 중복 작업을 제출하지 않는다. */
    public JournalSearchWorker(JournalSearchOutbox outbox, JournalSearchDocumentSource source,
                               JournalSearchIndex index, JournalSearchProperties properties,
                               @Qualifier("taskExecutor") Executor executor) {
        this.outbox = outbox;
        this.source = source;
        this.index = index;
        this.properties = properties;
        this.executor = executor;
    }

    /** 공용 스케줄러는 제출만 수행하고 원본 조회·외부 I/O는 실행기에서 처리한다. */
    @Scheduled(fixedDelayString = "${app.journal.search.fixed-delay-ms:1000}",
            initialDelayString = "${app.journal.search.initial-delay-ms:15000}")
    public void scheduleBatch() {
        if (!scheduled.compareAndSet(false, true)) return;
        try {
            executor.execute(() -> {
                try {
                    processBatch();
                } finally {
                    scheduled.set(false);
                }
            });
        } catch (RejectedExecutionException error) {
            scheduled.set(false);
            log.warn("Journal search outbox executor rejected the batch; requests remain pending.");
        }
    }

    /** 처리 가능한 행을 각기 별도 트랜잭션으로 반영한다. 실패 요청은 outbox가 보존한다. */
    public void processBatch() {
        int synced = 0;
        int failed = 0;
        try {
            for (int i = 0; i < properties.getBatchSize(); i++) {
                var outcome = outbox.processNext((entryId, version) -> index.write(source.load(entryId), version),
                        properties.getRetryDelay());
                if (outcome == JournalSearchOutbox.Outcome.EMPTY) break;
                if (outcome == JournalSearchOutbox.Outcome.SYNCED) synced++;
                if (outcome == JournalSearchOutbox.Outcome.FAILED) failed++;
            }
        } catch (RuntimeException error) {
            // SQL 예외 원문은 JDBC 진단에 개인 문자열을 포함할 수 있으므로 유형만 기록한다.
            log.error("Journal search outbox batch interrupted. synced={}, failed={}, errorType={}",
                    synced, failed, error.getClass().getSimpleName());
            return;
        }
        if (synced > 0 || failed > 0) log.info("Journal search outbox batch completed. synced={}, failed={}", synced, failed);
    }
}
