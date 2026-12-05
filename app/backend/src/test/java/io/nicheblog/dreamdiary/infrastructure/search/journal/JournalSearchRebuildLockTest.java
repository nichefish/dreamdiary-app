package io.nicheblog.dreamdiary.infrastructure.search.journal;

import org.junit.jupiter.api.Test;
import javax.sql.DataSource;
import java.sql.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** 재색인 중복 거절과 연결 풀 반환 전 named lock 해제 순서를 검증한다. */
class JournalSearchRebuildLockTest {
    @Test void holdsSessionUntilExplicitReleaseBeforeReturningConnection() throws Exception {
        var source=mock(DataSource.class);
        var connection=mock(Connection.class);
        var acquire=mock(PreparedStatement.class);
        var release=mock(PreparedStatement.class);
        var granted=mock(ResultSet.class);
        var released=mock(ResultSet.class);
        when(source.getConnection()).thenReturn(connection);
        when(connection.getCatalog()).thenReturn("FIXTURE_DATABASE");
        when(connection.prepareStatement("SELECT GET_LOCK(?,0)")).thenReturn(acquire);
        when(connection.prepareStatement("SELECT RELEASE_LOCK(?)")).thenReturn(release);
        when(acquire.executeQuery()).thenReturn(granted);
        when(release.executeQuery()).thenReturn(released);
        when(granted.next()).thenReturn(true); when(granted.getInt(1)).thenReturn(1);
        when(released.next()).thenReturn(true); when(released.getInt(1)).thenReturn(1);
        try (var lease=JournalSearchRebuildLock.acquire(source)) {
            verify(connection,never()).close();
            verify(acquire).setString(1,"FIXTURE_DATABASE.dreamdiary-journal-search-rebuild");
        }
        var order=inOrder(release,connection);
        order.verify(release).executeQuery(); order.verify(connection).close();
    }
    @Test void occupiedLockClosesItsConnectionWithoutRunningRebuild() throws Exception {
        var source=mock(DataSource.class);
        var connection=mock(Connection.class);
        var statement=mock(PreparedStatement.class);
        var result=mock(ResultSet.class);
        when(source.getConnection()).thenReturn(connection);
        when(connection.getCatalog()).thenReturn("FIXTURE_DATABASE");
        when(connection.prepareStatement("SELECT GET_LOCK(?,0)")).thenReturn(statement);
        when(statement.executeQuery()).thenReturn(result);
        when(result.next()).thenReturn(true); when(result.getInt(1)).thenReturn(0);
        assertThrows(IllegalStateException.class,() -> JournalSearchRebuildLock.acquire(source));
        verify(connection).close();
        verify(connection,never()).prepareStatement("SELECT RELEASE_LOCK(?)");
    }
}
