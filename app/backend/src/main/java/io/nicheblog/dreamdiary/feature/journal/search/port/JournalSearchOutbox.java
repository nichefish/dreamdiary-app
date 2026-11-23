package io.nicheblog.dreamdiary.feature.journal.search.port;

import java.time.Duration;
import java.util.List;

/** 원본 트랜잭션의 요청 기록과 별도 워커의 잠금·재시도·ack를 제공하는 영속 큐 포트. */
public interface JournalSearchOutbox {
    /** 한 요청 처리의 관측 가능한 결과. */
    enum Outcome { EMPTY, SYNCED, FAILED }

    /** 잠금 중 최신 원본을 읽어 지정 버전을 검색에서 보이게 만드는 작업. */
    @FunctionalInterface
    interface Processor {
        /** 지정 엔트리·버전의 투영을 수행한다. 실패는 outbox에 남는다. */
        void process(int entryId, long version) throws Exception;
    }

    /** native/bulk 쓰기가 원본 트랜잭션 안에서 명시적으로 요청을 기록한다. */
    void enqueue(int entryId);

    /** 재시도 지연 중인 행도 포함해 미반영 Primary 수를 센다. */
    long pendingCount();

    /** soft 삭제 원본도 포함해 특정 사용자 소유의 미반영 요청 수를 센다. */
    long pendingCount(String owner);

    /** 초기/전수 색인용으로 모든 원본 ID와 보존된 버전 행을 같은 트랜잭션에서 재요청한다. */
    long enqueueAll();

    /** 원본 ID와 해당 투영 요청 버전. */
    record Request(int entryId, long version) { }

    /** 대량 처리의 전체 성공 또는 전체 재시도 결과. */
    record BatchResult(int synced, int failed) { }

    /** 잠금된 배치 전체를 검색 가시성까지 반영하는 작업. */
    @FunctionalInterface
    interface BatchProcessor {
        /** 일부 외부 항목 실패도 예외로 알리며 배치 ack는 수행하지 않는다. */
        void process(List<Request> requests) throws Exception;
    }

    /** 지정한 상한까지 잠그고 배치 전체 성공 뒤 반영 버전을 기록한다. */
    BatchResult processBatch(int size, BatchProcessor processor, Duration retryDelay);

    /** 원본 쓰기 트랜잭션 밖에서 한 행을 잠그고 색인 성공 뒤 ack한다. */
    Outcome processNext(Processor processor, Duration retryDelay);
}
