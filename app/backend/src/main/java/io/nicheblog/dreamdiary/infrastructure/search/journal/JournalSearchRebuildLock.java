package io.nicheblog.dreamdiary.infrastructure.search.journal;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.SQLException;

/** MariaDB 세션 소유 named lock으로 같은 DB의 전수 재색인 명령을 직렬화한다. */
public final class JournalSearchRebuildLock implements AutoCloseable {
    private final Connection connection;
    private final String name;

    private JournalSearchRebuildLock(Connection connection,String name) {
        this.connection=connection;
        this.name=name;
    }

    /** 기존 명령이 실행 중이면 대기하거나 준비 상태를 바꾸지 않고 거절한다. */
    public static JournalSearchRebuildLock acquire(DataSource dataSource) throws SQLException {
        Connection connection=dataSource.getConnection();
        try {
            String name=connection.getCatalog()+".dreamdiary-journal-search-rebuild";
            try (var statement=connection.prepareStatement("SELECT GET_LOCK(?,0)")) {
                statement.setQueryTimeout(5);
                statement.setString(1,name);
                try (var result=statement.executeQuery()) {
                    if (!result.next() || result.getInt(1)!=1 || result.wasNull()) {
                        throw new IllegalStateException("Journal search rebuild is already running or its lock is unavailable");
                    }
                }
            }
            return new JournalSearchRebuildLock(connection,name);
        } catch (SQLException | RuntimeException error) {
            connection.close();
            throw error;
        }
    }

    /** 풀 반환 전에 같은 세션에서 명시 해제한다. 프로세스 종료 시에도 DB가 세션 lock을 회수한다. */
    @Override
    public void close() throws SQLException {
        try (var statement=connection.prepareStatement("SELECT RELEASE_LOCK(?)")) {
            statement.setQueryTimeout(5);
            statement.setString(1,name);
            try (var result=statement.executeQuery()) {
                if (!result.next() || result.getInt(1)!=1 || result.wasNull()) throw new SQLException("Journal search rebuild lock was not released");
            }
        } finally {
            connection.close();
        }
    }
}
