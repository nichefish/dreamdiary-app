package io.nicheblog.dreamdiary.feature.journal.search.service;

import io.nicheblog.dreamdiary.feature.journal.search.port.*;
import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchWrite;
import lombok.RequiredArgsConstructor;
import lombok.extern.log4j.Log4j2;
import org.springframework.stereotype.Service;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicBoolean;

/** 초기/전수 색인을 명시 실행하고 완전 반영 전에는 검색을 준비 미완료로 유지한다. */
@Service
@RequiredArgsConstructor
@Log4j2
public class JournalSearchReindexService {
    private final JournalSearchOutbox outbox;
    private final JournalSearchDocumentSource source;
    private final JournalSearchIndexMaintenance index;
    private final AtomicBoolean running = new AtomicBoolean(false);

    /** 모든 원본을 재요청하고 전체 반영이 검색에서 보인 뒤에만 초기화를 완료한다. */
    public long rebuild() throws Exception {
        if (!running.compareAndSet(false,true)) throw new IllegalStateException("Journal search rebuild is already running");
        try {
            index.beginRebuild();
            long total = outbox.enqueueAll();
            long processed = 0;
            while (outbox.pendingCount() > 0) {
                var result = outbox.processBatch(200, requests -> index.writeBatch(requests.stream()
                        .map(request -> new JournalSearchWrite(source.load(request.entryId()), request.version())).toList()), Duration.ofSeconds(30));
                if (result.failed() > 0) throw new IllegalStateException("Journal search rebuild retains failed requests");
                if (result.synced() == 0) {
                    // 일반 워커가 마지막 대기 행을 먼저 ack한 경합도 전체 완료로 확인한다.
                    if (outbox.pendingCount() == 0) break;
                    throw new IllegalStateException("Journal search rebuild retains pending requests");
                }
                processed += result.synced();
                log.info("Journal search rebuild progress. processed={}, requested={}", processed, total);
            }
            index.completeRebuild();
            return total;
        } finally {
            running.set(false);
        }
    }
}
