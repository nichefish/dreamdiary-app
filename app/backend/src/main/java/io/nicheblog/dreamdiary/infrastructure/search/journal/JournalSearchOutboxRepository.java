package io.nicheblog.dreamdiary.infrastructure.search.journal;

import io.nicheblog.dreamdiary.feature.journal.search.port.JournalSearchOutbox;
import lombok.extern.log4j.Log4j2;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import javax.sql.DataSource;
import java.time.Duration;

/** 엔트리별 요청·반영 버전을 보존하고 한 행 잠금 안에서 색인과 ack를 직렬화한다. */
@Repository
@Log4j2
public class JournalSearchOutboxRepository implements JournalSearchOutbox {
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transaction;

    /** 원본과 같은 데이터 소스에 워커 전용 JDBC 트랜잭션을 구성한다. */
    public JournalSearchOutboxRepository(@Qualifier("primaryDataSource") DataSource dataSource) {
        jdbc = new JdbcTemplate(dataSource);
        transaction = new TransactionTemplate(new DataSourceTransactionManager(dataSource));
        transaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        transaction.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
        transaction.setTimeout(30);
    }

    /** native/bulk 쓰기가 원본 트랜잭션 안에서 명시적으로 투영 요청을 기록할 때 사용한다. */
    public void enqueue(int entryId) {
        jdbc.execute((ConnectionCallback<Void>) connection -> {
            JournalSearchOutboxSql.enqueue(connection, entryId);
            return null;
        });
    }

    /** 재시도 지연 중인 행도 포함해 아직 반영되지 않은 Primary 수를 센다. */
    public long pendingCount() {
        Long count = jdbc.queryForObject("SELECT COUNT(*) FROM journal_search_outbox WHERE job_status='PENDING'", Long.class);
        return count == null ? 0 : count;
    }

    /** 원본 soft 삭제 후에도 소유자별 미반영 작업을 추적한다. */
    @Override
    public long pendingCount(String owner) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM journal_search_outbox o JOIN journal_entry e ON e.id=o.journal_entry_id "
                + "WHERE o.job_status='PENDING' AND e.created_by=?", Long.class, owner);
    }

    /** 기존 버전을 보존하며 전체 원본 및 삭제 표식을 재요청한다. */
    @Override
    public long enqueueAll() {
        return transaction.execute(status -> {
            jdbc.update("UPDATE journal_search_outbox SET requested_version=requested_version+1,job_status='PENDING',"
                    + "available_at=CURRENT_TIMESTAMP(6),attempt_count=0,last_error_code=NULL,updated_at=CURRENT_TIMESTAMP(6)");
            jdbc.update("INSERT INTO journal_search_outbox(journal_entry_id) SELECT e.id FROM journal_entry e "
                    + "LEFT JOIN journal_search_outbox o ON o.journal_entry_id=e.id WHERE o.journal_entry_id IS NULL "
                    + "ON DUPLICATE KEY UPDATE requested_version=journal_search_outbox.requested_version");
            return jdbc.queryForObject("SELECT COUNT(*) FROM journal_search_outbox", Long.class);
        });
    }

    /** 한 행만 잠그고 색인 성공 뒤 ack한다. 같은 버전 재시도와 다음 enqueue가 서로 유실되지 않는다. */
    public Outcome processNext(Processor processor, Duration retryDelay) {
        BatchResult result = processBatch(1, requests -> {
            Request request = requests.get(0);
            processor.process(request.entryId(), request.version());
        }, retryDelay);
        return result.failed() > 0 ? Outcome.FAILED : result.synced() > 0 ? Outcome.SYNCED : Outcome.EMPTY;
    }

    /** 일부 ES 성공 후 오류가 있어도 전체 요청을 남겨 같은 버전으로 재처리한다. */
    @Override
    public BatchResult processBatch(int size, BatchProcessor processor, Duration retryDelay) {
        if (size < 1 || size > 500) throw new IllegalArgumentException("Journal search batch size must be 1..500");
        if (TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException("Journal search consumption must run outside the source transaction");
        }
        if (retryDelay == null || retryDelay.isNegative() || retryDelay.isZero()) {
            throw new IllegalArgumentException("Journal search retry delay must be positive");
        }
        return transaction.execute(status -> {
            var pending = jdbc.query("SELECT journal_entry_id, requested_version FROM journal_search_outbox "
                            + "WHERE job_status='PENDING' AND available_at<=CURRENT_TIMESTAMP(6) "
                            + "ORDER BY available_at, journal_entry_id LIMIT ? FOR UPDATE",
                    (row, index) -> new Request(row.getInt("journal_entry_id"), row.getLong("requested_version")), size);
            if (pending.isEmpty()) return new BatchResult(0,0);
            try {
                processor.process(pending);
            } catch (Exception error) {
                for (Request request : pending) {
                jdbc.update("UPDATE journal_search_outbox SET attempt_count=LEAST(attempt_count+1,2147483647), "
                                + "last_error_code='INDEX_SYNC_FAILED', available_at=TIMESTAMPADD(SECOND,?,CURRENT_TIMESTAMP(6)), "
                                + "updated_at=CURRENT_TIMESTAMP(6) WHERE journal_entry_id=?",
                        Math.max(1, retryDelay.toSeconds()), request.entryId());
                }
                log.warn("Journal search projection failed. requestCount={}, errorType={}", pending.size(), error.getClass().getSimpleName());
                return new BatchResult(0,pending.size());
            }
            for (Request request : pending) {
            int acknowledged = jdbc.update("UPDATE journal_search_outbox SET indexed_version=?, job_status='SYNCED', "
                            + "attempt_count=0, last_error_code=NULL, updated_at=CURRENT_TIMESTAMP(6) "
                            + "WHERE journal_entry_id=? AND requested_version=?",
                    request.version(), request.entryId(), request.version());
            if (acknowledged != 1) throw new IllegalStateException("Journal search acknowledgement lost its locked request");
            }
            return new BatchResult(pending.size(),0);
        });
    }
}
