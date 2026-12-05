package io.nicheblog.dreamdiary.infrastructure.search.journal;

import java.sql.Connection;
import java.sql.SQLException;

/** 원본 ORM 연결과 명시적 JDBC 쓰기가 공유하는 outbox enqueue SQL. */
public final class JournalSearchOutboxSql {
    private static final String ENQUEUE = "INSERT INTO journal_search_outbox(journal_entry_id) VALUES (?) "
            + "ON DUPLICATE KEY UPDATE requested_version=requested_version+1, job_status='PENDING', "
            + "available_at=CURRENT_TIMESTAMP(6), attempt_count=0, last_error_code=NULL, updated_at=CURRENT_TIMESTAMP(6)";

    private JournalSearchOutboxSql() { }

    /** 원본 트랜잭션의 동일 연결에만 ID·버전을 기록한다. 새 트랜잭션을 열거나 커밋하지 않는다. */
    public static void enqueue(Connection connection, int entryId) throws SQLException {
        if (entryId <= 0) throw new IllegalArgumentException("Journal search entry ID must be positive");
        if (connection.getAutoCommit()) throw new IllegalStateException("Journal search enqueue requires the source transaction");
        try (var statement = connection.prepareStatement(ENQUEUE)) {
            statement.setInt(1, entryId);
            statement.executeUpdate();
        }
    }
}
