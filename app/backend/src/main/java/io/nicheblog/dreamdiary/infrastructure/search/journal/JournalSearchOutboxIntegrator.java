package io.nicheblog.dreamdiary.infrastructure.search.journal;

import org.hibernate.boot.Metadata;
import org.hibernate.engine.spi.SessionFactoryImplementor;
import org.hibernate.event.service.spi.EventListenerRegistry;
import org.hibernate.event.spi.*;
import org.hibernate.integrator.spi.Integrator;
import org.hibernate.persister.entity.AbstractEntityPersister;
import org.hibernate.persister.entity.EntityPersister;
import org.hibernate.service.spi.SessionFactoryServiceRegistry;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.TreeSet;
import java.util.Set;

/**
 * 원본 Hibernate flush의 동일 JDBC 트랜잭션에 검색 요청을 기록한다.
 * 엔티티의 full/small 표현과 cascade 경로에 관계없이 같은 원본 테이블을 관측한다.
 * bulk/native DML은 이 이벤트를 거치지 않으므로 호출자가 명시적으로 enqueue한다.
 */
public final class JournalSearchOutboxIntegrator implements Integrator, PostInsertEventListener,
        PostUpdateEventListener, PostDeleteEventListener {
    private static final Set<String> ENTRY_FIELDS = Set.of("title", "content", "createdBy", "contentType", "journalChapterId");
    private static final Set<String> REFLECTION_FIELDS = Set.of("content", "createdBy", "refId", "refContentType");

    /** 기존 Hibernate 리스너를 보존하며 post-write 이벤트에 이 관측자를 추가한다. */
    @Override
    public void integrate(Metadata metadata, SessionFactoryImplementor factory, SessionFactoryServiceRegistry services) {
        var registry = services.getService(EventListenerRegistry.class);
        registry.appendListeners(EventType.POST_INSERT, this);
        registry.appendListeners(EventType.POST_UPDATE, this);
        registry.appendListeners(EventType.POST_DELETE, this);
    }

    /** 이 관측자는 별도 스레드·연결 자원을 소유하지 않는다. */
    @Override
    public void disintegrate(SessionFactoryImplementor factory, SessionFactoryServiceRegistry services) { }

    /** insert 직후, commit 전에 Primary 또는 직접 Reflection 대상을 기록한다. */
    @Override
    public void onPostInsert(PostInsertEvent event) {
        project(event.getSession(), event.getPersister(), event.getId(), event.getState(), null, false);
    }

    /** 색인 필드·대상 변경만 기록하고 정렬·상태 전용 갱신은 제외한다. */
    @Override
    public void onPostUpdate(PostUpdateEvent event) {
        String table = table(event.getPersister());
        Set<String> fields = switch (table) {
            case "journal_entry" -> ENTRY_FIELDS;
            case "journal_reflection" -> REFLECTION_FIELDS;
            case "journal_chapter" -> Set.of("journalDayId");
            default -> Set.of();
        };
        if (fields.isEmpty() || !changed(event, fields)) return;
        if ("journal_reflection".equals(table) && event.getOldState() == null
                && changed(event, Set.of("refId", "refContentType"))) {
            throw new IllegalStateException("Reflection retargeting requires its previous persistent state");
        }
        project(event.getSession(), event.getPersister(), event.getId(), event.getState(), event.getOldState(), false);
    }

    /** SQL soft delete와 cascade delete도 commit 전에 같은 투영 요청으로 기록한다. */
    @Override
    public void onPostDelete(PostDeleteEvent event) {
        project(event.getSession(), event.getPersister(), event.getId(), event.getDeletedState(), null, true);
    }

    /** commit 후 호출이 아니라 원본 SQL과 같은 트랜잭션의 post-write 이벤트를 사용한다. */
    @Override
    public boolean requiresPostCommitHanding(EntityPersister persister) { return false; }

    private void project(EventSource session, EntityPersister persister, Object id, Object[] state,
                         Object[] oldState, boolean deleting) {
        String table = table(persister);
        if (!Set.of("journal_entry", "journal_reflection", "journal_chapter", "journal_day").contains(table)) return;
        if ("journal_day".equals(table) && !deleting) return;
        if ("journal_chapter".equals(table) && !deleting && state == null) return;
        session.doWork(connection -> {
            switch (table) {
                case "journal_entry" -> JournalSearchOutboxSql.enqueue(connection, ((Number) id).intValue());
                case "journal_reflection" -> {
                    Set<Integer> targets = new TreeSet<>();
                    target(persister, state, targets);
                    target(persister, oldState, targets);
                    for (int entryId : targets) JournalSearchOutboxSql.enqueue(connection, entryId);
                }
                case "journal_chapter" -> enqueueChildren(connection,
                        "SELECT id FROM journal_entry WHERE journal_chapter_id=?", ((Number) id).intValue());
                case "journal_day" -> enqueueChildren(connection,
                        "SELECT e.id FROM journal_entry e JOIN journal_chapter c ON c.id=e.journal_chapter_id WHERE c.journal_day_id=?",
                        ((Number) id).intValue());
                default -> throw new IllegalStateException("Unexpected journal search source table");
            }
        });
    }

    private static boolean changed(PostUpdateEvent event, Set<String> fields) {
        if (event.getDirtyProperties() == null) return true;
        String[] names = event.getPersister().getPropertyNames();
        for (int property : event.getDirtyProperties()) if (fields.contains(names[property])) return true;
        return false;
    }

    private static void target(EntityPersister persister, Object[] state, Set<Integer> targets) {
        Object type = property(persister, state, "refContentType");
        String key = type instanceof Enum<?> value ? value.name() : String.valueOf(type);
        if (!"JOURNAL_DIARY".equals(key) && !"JOURNAL_DREAM".equals(key)) return;
        Object refId = property(persister, state, "refId");
        if (!(refId instanceof Number number)) throw new IllegalStateException("Primary reflection target ID is required");
        targets.add(number.intValue());
    }

    private static Object property(EntityPersister persister, Object[] state, String name) {
        if (state == null) return null;
        String[] names = persister.getPropertyNames();
        for (int i = 0; i < names.length; i++) if (name.equals(names[i])) return state[i];
        return null;
    }

    private static String table(EntityPersister persister) {
        return persister instanceof AbstractEntityPersister mapped ? mapped.getTableName() : "";
    }

    private static void enqueueChildren(Connection connection, String sql, int parentId) throws SQLException {
        Set<Integer> ids = new TreeSet<>();
        try (var statement = connection.prepareStatement(sql)) {
            statement.setInt(1, parentId);
            try (var rows = statement.executeQuery()) {
                while (rows.next()) ids.add(rows.getInt(1));
            }
        }
        for (int entryId : ids) JournalSearchOutboxSql.enqueue(connection, entryId);
    }
}
