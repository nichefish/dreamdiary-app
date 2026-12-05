package io.nicheblog.dreamdiary.global.intrfc.entity;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.nicheblog.dreamdiary.auth.permission.entity.RolePermissionEntity;
import io.nicheblog.dreamdiary.feature.attachable.tag.entity.TagEntity;
import io.nicheblog.dreamdiary.feature.attachable.tag.entity.TagSmpEntity;
import io.nicheblog.dreamdiary.feature.board.post.entity.BoardPostEntity;
import io.nicheblog.dreamdiary.feature.board.post.entity.BoardPostSmpEntity;
import io.nicheblog.dreamdiary.feature.journal.chapter.entity.JournalChapterTagEntity;
import io.nicheblog.dreamdiary.feature.journal.day.entity.JournalDayTagEntity;
import io.nicheblog.dreamdiary.feature.journal.entry.entity.JournalEntryTagEntity;
import io.nicheblog.dreamdiary.feature.journal.thread.entity.JournalThreadEntryEntity;
import io.nicheblog.dreamdiary.feature.user.account.entity.UserRoleEntity;
import io.nicheblog.dreamdiary.feature.user.group.entity.GroupPermissionEntity;
import org.apache.logging.log4j.Level;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.core.LogEvent;
import org.apache.logging.log4j.core.appender.AbstractAppender;
import org.apache.logging.log4j.core.config.Property;
import org.hibernate.Hibernate;
import org.hibernate.annotations.Fetch;
import org.hibernate.annotations.FetchMode;
import org.hibernate.Session;
import org.hibernate.SessionFactory;
import org.hibernate.boot.MetadataSources;
import org.hibernate.boot.registry.StandardServiceRegistry;
import org.hibernate.boot.registry.StandardServiceRegistryBuilder;
import org.hibernate.resource.jdbc.spi.StatementInspector;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import javax.persistence.Entity;
import javax.persistence.Embedded;
import javax.persistence.Embeddable;
import javax.persistence.FetchType;
import javax.persistence.ManyToOne;
import javax.persistence.Transient;
import java.lang.reflect.Modifier;
import java.lang.reflect.ParameterizedType;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.HashSet;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.*;

/**
 * 실제 매핑과 격리된 H2로 NotFound 연관관계의 SQL·즉시 초기화·누락 참조 처리를 검증한다.
 * 조회별 SQL과 결과를 build/reports/notfound-fetch.json에 남겨 변경 전후를 비교한다.
 */
class NotFoundFetchPersistenceTest {
    private static final int FIXTURE_OWNER_ID = 101;
    private static final int FIXTURE_TARGET_ID = 201;
    private static final int FIXTURE_DELETED_ID = 202;
    private static final int FIXTURE_MISSING_ID = 999;
    private static final String FIXTURE_NAME = "FIXTURE_REFERENCE";
    private static final String FIXTURE_BOARD_KEY = "FIXTURE_BOARD";
    private static final String FIXTURE_DELETED_BOARD_KEY = "FIXTURE_DELETED_BOARD";
    private static final String FIXTURE_MISSING_BOARD_KEY = "FIXTURE_MISSING_BOARD";
    private static final Path REPORT = Path.of("build", "reports", "notfound-fetch.json");
    private static final List<String> SQL = new ArrayList<>();
    private static final List<String> WARNINGS = new ArrayList<>();
    private static final org.apache.logging.log4j.core.Logger BINDER_LOG =
            (org.apache.logging.log4j.core.Logger) LogManager.getLogger("org.hibernate.cfg.AnnotationBinder");
    private static final Level PREVIOUS_LEVEL = BINDER_LOG.getLevel();
    private static final AbstractAppender WARNING_APPENDER = new AbstractAppender(
            "notfound-fetch-test", null, null, true, Property.EMPTY_ARRAY) {
        @Override public void append(LogEvent event) {
            final String message = event.getMessage().getFormattedMessage();
            if (message.contains("HHH000491")) WARNINGS.add(message);
        }
    };
    private static final Map<String, Object> RESULTS = new TreeMap<>();
    private static StandardServiceRegistry registry;
    private static SessionFactory factory;

    /** 연관관계마다 테이블·참조 컬럼을 지정하고 실제 운영 엔티티를 조회한다. */
    private record Association(Class<?> owner, String property, String table, String column, boolean naturalKey) {
        Object value(Object entity) throws ReflectiveOperationException {
            return owner.getMethod("get" + Character.toUpperCase(property.charAt(0)) + property.substring(1)).invoke(entity);
        }
    }

    private enum Reference { PRESENT, MISSING, NULL, SOFT_DELETED }
    private enum Lookup { FIND, JPQL, JPQL_LIST, FETCH_JOIN, ENTITY_GRAPH, EMPTY_ENTITY_GRAPH }

    private static final List<Association> ASSOCIATIONS = List.of(
            new Association(TagEntity.class, "tagCategory", "tag", "tag_category_id", false),
            new Association(TagSmpEntity.class, "tagCategory", "tag", "tag_category_id", false),
            new Association(JournalEntryTagEntity.class, "tagCategory", "tag", "tag_category_id", false),
            new Association(JournalDayTagEntity.class, "tagCategory", "tag", "tag_category_id", false),
            new Association(JournalChapterTagEntity.class, "tagCategory", "tag", "tag_category_id", false),
            new Association(BoardPostEntity.class, "boardInfo", "board_post", "content_type", true),
            new Association(BoardPostSmpEntity.class, "boardInfo", "board_post", "content_type", true),
            new Association(UserRoleEntity.class, "roleInfo", "user_role", "role_id", false),
            new Association(RolePermissionEntity.class, "permission", "role_permission", "permission_id", false),
            new Association(GroupPermissionEntity.class, "permission", "group_permission", "permission_id", false),
            new Association(JournalThreadEntryEntity.class, "journalThread", "journal_thread_entry", "thread_id", false),
            new Association(JournalThreadEntryEntity.class, "journalEntry", "journal_thread_entry", "entry_id", false));

    /** 서비스·실제 설정·실제 DB를 사용하지 않고 매핑만 부트스트랩한다. */
    @BeforeAll
    static void openDatabase() throws Exception {
        WARNING_APPENDER.start();
        BINDER_LOG.addAppender(WARNING_APPENDER);
        BINDER_LOG.setLevel(Level.WARN);
        registry = new StandardServiceRegistryBuilder()
                .applySetting("hibernate.connection.driver_class", "org.h2.Driver")
                .applySetting("hibernate.connection.url", "jdbc:h2:mem:notfound-" + UUID.randomUUID()
                        + ";MODE=MySQL;NON_KEYWORDS=USER,VALUE,KEY,YEAR")
                .applySetting("hibernate.dialect", "org.hibernate.dialect.H2Dialect")
                .applySetting("hibernate.hbm2ddl.auto", "create-drop")
                .applySetting("hibernate.hbm2ddl.halt_on_error", "true")
                .applySetting("hibernate.cache.use_second_level_cache", "false")
                .applySetting("hibernate.default_batch_fetch_size", "1000")
                .applySetting("hibernate.session_factory.statement_inspector", (StatementInspector) sql -> {
                    SQL.add(sql);
                    return sql;
                }).build();
        final var sources = new MetadataSources(registry);
        final Set<Class<?>> visited = new HashSet<>();
        for (Association association : ASSOCIATIONS) addMappings(sources, association.owner, visited);
        final var metadata = sources.buildMetadata();
        final Map<String, Object> mappingDetails = new TreeMap<>();
        for (Association association : ASSOCIATIONS) {
            final var binding = metadata.getEntityBinding(association.owner.getName());
            final var properties = binding.getPropertyClosureIterator();
            final Map<String, Object> components = new TreeMap<>();
            while (properties.hasNext()) {
                final var property = (org.hibernate.mapping.Property) properties.next();
                if (property.getValue() instanceof org.hibernate.mapping.Component component) {
                    final var members = component.getPropertyIterator();
                    final List<String> names = new ArrayList<>();
                    while (members.hasNext()) names.add(((org.hibernate.mapping.Property) members.next()).getName());
                    components.put(property.getName(), names);
                }
            }
            mappingDetails.put(association.owner.getSimpleName(), components);
        }
        Files.createDirectories(REPORT.getParent());
        new ObjectMapper().writerWithDefaultPrettyPrinter().writeValue(
                REPORT.resolveSibling("notfound-fetch-metadata.json").toFile(), mappingDetails);
        factory = metadata.buildSessionFactory();
        try (Session session = factory.openSession()) {
            session.doWork(connection -> {
                /** 간소화 엔티티의 @Where는 삭제 컬럼을 사용하지만 해당 컬럼 자체를 매핑하지 않는다. */
                for (String table : List.of("journal_entry", "journal_chapter", "journal_day")) {
                    execute(connection, "alter table " + table + " add column if not exists deleted_at timestamp");
                }
            });
        }
    }

    /** 대상 매핑이 실제로 참조하는 엔티티·임베디드·상속 필드만 등록한다. */
    private static void addMappings(MetadataSources sources, Class<?> type, Set<Class<?>> visited) {
        if (type == null || type == Object.class || !visited.add(type)) return;
        if (type.isAnnotationPresent(Entity.class)) sources.addAnnotatedClass(type);
        addMappings(sources, type.getSuperclass(), visited);
        for (var field : type.getDeclaredFields()) {
            if (Modifier.isStatic(field.getModifiers()) || field.isAnnotationPresent(Transient.class)) continue;
            Class<?> target = field.getType();
            if (field.getGenericType() instanceof ParameterizedType parameterized
                    && parameterized.getActualTypeArguments()[0] instanceof Class<?>) {
                target = (Class<?>) parameterized.getActualTypeArguments()[0];
            }
            if (target.isAnnotationPresent(Entity.class) || target.isAnnotationPresent(Embeddable.class)
                    || field.isAnnotationPresent(Embedded.class)) addMappings(sources, target, visited);
        }
    }

    @AfterAll
    static void closeDatabase() throws Exception {
        try {
            Files.createDirectories(REPORT.getParent());
            new ObjectMapper().writerWithDefaultPrettyPrinter().writeValue(REPORT.toFile(), RESULTS);
            new ObjectMapper().writerWithDefaultPrettyPrinter().writeValue(
                    REPORT.resolveSibling("notfound-fetch-warnings.json").toFile(), WARNINGS);
        } finally {
            if (factory != null) factory.close();
            if (registry != null) StandardServiceRegistryBuilder.destroy(registry);
            BINDER_LOG.removeAppender(WARNING_APPENDER);
            BINDER_LOG.setLevel(PREVIOUS_LEVEL);
            WARNING_APPENDER.stop();
        }
    }

    static Stream<Arguments> lookups() {
        return ASSOCIATIONS.stream().flatMap(association -> Stream.of(Reference.values())
                .filter(reference -> reference != Reference.NULL || association.owner != JournalThreadEntryEntity.class)
                .flatMap(reference -> Stream.of(Lookup.values()).map(lookup -> Arguments.of(association, reference, lookup))));
    }

    /** null FK와 유실 참조에서도 원본 행을 유지하며, 세션 종료 후 추가 SQL 없이 참조를 읽는다. */
    @ParameterizedTest(name = "{0} / {1} / {2}")
    @MethodSource("lookups")
    void keepsLookupBehavior(Association association, Reference reference, Lookup lookup) throws Exception {
        try (Session session = factory.openSession()) {
            final var transaction = session.beginTransaction();
            session.doWork(connection -> seed(connection, association, reference));
            transaction.commit();
        }
        SQL.clear();
        final Object entity;
        final boolean initialized;
        final List<?> rows;
        try (Session session = factory.openSession()) {
            if (lookup == Lookup.FIND) {
                entity = session.get(association.owner, FIXTURE_OWNER_ID);
                rows = List.of(entity);
            } else {
                final String join = lookup == Lookup.FETCH_JOIN ? " left join fetch e." + association.property : "";
                final var query = session.createQuery("select e from " + association.owner.getSimpleName()
                        + " e" + join + (lookup == Lookup.JPQL_LIST ? " where e.id >= :id order by e.id" : " where e.id = :id"),
                        association.owner).setParameter("id", FIXTURE_OWNER_ID);
                if (lookup == Lookup.ENTITY_GRAPH || lookup == Lookup.EMPTY_ENTITY_GRAPH) {
                    final var graph = session.createEntityGraph(association.owner);
                    if (lookup == Lookup.ENTITY_GRAPH) graph.addAttributeNodes(association.property);
                    query.setHint("javax.persistence.fetchgraph", graph);
                }
                rows = query.getResultList();
                assertEquals(lookup == Lookup.JPQL_LIST ? 3 : 1, rows.size());
                entity = rows.get(0);
            }
            assertNotNull(entity, "누락된 참조로 원본 행이 사라지면 안 된다");
            initialized = Hibernate.isInitialized(association.value(entity));
        }
        assertTrue(initialized, "NotFound 참조는 조회가 반환되기 전에 초기화되어야 한다");
        final int sqlCount = SQL.size();
        final Object target = association.value(entity);
        final var result = new LinkedHashMap<String, Object>();
        result.put("rowCount", rows.size());
        for (Object row : rows) {
            final Object rowTarget = association.value(row);
            assertTrue(Hibernate.isInitialized(rowTarget));
            assertEquals(target != null, rowTarget != null);
        }
        result.put("targetPresent", target != null);
        if (reference == Reference.PRESENT) {
            assertNotNull(target);
            assertEquals(FIXTURE_TARGET_ID, target.getClass().getMethod("getId").invoke(target));
        } else if (reference != Reference.SOFT_DELETED) {
            assertNull(target, "null FK와 물리적으로 없는 참조는 null이어야 한다");
        } else {
            /** Hibernate 5.6의 기존 @Where 적용 차이도 보존한다. PK fetch join은 삭제 참조를 읽을 수 있다. */
            final Fetch fetch = association.owner.getDeclaredField(association.property).getAnnotation(Fetch.class);
            final boolean expectedPresent = !association.naturalKey && (lookup == Lookup.FETCH_JOIN
                    || lookup == Lookup.ENTITY_GRAPH || (lookup == Lookup.FIND && fetch != null && fetch.value() == FetchMode.JOIN));
            assertEquals(expectedPresent, target != null, "기존 소프트 삭제 참조 처리 보존");
        }
        if (association.property.equals("tagCategory")) {
            final var category = association.owner.getMethod("getCtgr").invoke(entity);
            assertEquals(target != null ? FIXTURE_NAME : "", category);
            result.put("category", category);
        }
        if (entity instanceof UserRoleEntity role) {
            assertEquals(target != null ? FIXTURE_NAME + (reference == Reference.SOFT_DELETED
                    ? FIXTURE_DELETED_ID : FIXTURE_TARGET_ID) : null, role.getRoleKey());
            result.put("roleKey", role.getRoleKey());
            result.put("roleName", role.getRoleName());
        }
        assertEquals(sqlCount, SQL.size(), "세션 종료 후 표시 값 접근으로 SQL이 추가되면 안 된다");
        result.put("sql", List.copyOf(SQL));
        RESULTS.put(association.owner.getSimpleName() + "." + association.property + "/" + reference + "/" + lookup, result);
    }

    /** 경고 조건을 제거하고 명시한 fetch가 Hibernate의 실제 즉시 조회 계약과 일치하는지 확인한다. */
    @Test
    void declaresEagerForNotFoundToOneAssociations() throws Exception {
        for (Association association : ASSOCIATIONS) {
            assertEquals(FetchType.EAGER, association.owner.getDeclaredField(association.property)
                    .getAnnotation(ManyToOne.class).fetch(), association.toString());
        }
    }

    /** 부트스트랩에서 실제로 수집한 경고를 검사한다. */
    @Test
    void bootstrapDoesNotWarnAboutNotFoundLazy() {
        assertTrue(WARNINGS.isEmpty(), () -> String.join("\n", WARNINGS));
    }

    /** 가상 데이터만 JDBC로 넣어 참조가 유실된 레거시 상태도 재현한다. */
    private static void seed(Connection connection, Association association, Reference reference) throws SQLException {
        for (String table : List.of("journal_thread_entry", "group_permission", "role_permission", "user_role",
                "board_post", "tag", "tag_category", "board", "role", "permission", "journal_thread", "journal_entry")) {
            execute(connection, "delete from " + table);
        }
        for (int id : List.of(FIXTURE_TARGET_ID, FIXTURE_DELETED_ID)) {
            final String deleted = id == FIXTURE_DELETED_ID ? "CURRENT_TIMESTAMP" : "NULL";
            execute(connection, "insert into tag_category(id,name,deleted_at) values(?,?," + deleted + ")", id, FIXTURE_NAME);
            execute(connection, "insert into board(id,board_key,board_name,deleted_at) values(?,?,?," + deleted + ")",
                    id, id == FIXTURE_TARGET_ID ? FIXTURE_BOARD_KEY : FIXTURE_DELETED_BOARD_KEY, FIXTURE_NAME);
            execute(connection, "insert into role(id,role_key,role_name,deleted_at) values(?,?,?," + deleted + ")", id, FIXTURE_NAME + id, FIXTURE_NAME);
            execute(connection, "insert into permission(id,perm_key,deleted_at) values(?,?," + deleted + ")", id, FIXTURE_NAME + id);
            execute(connection, "insert into journal_thread(id,title,deleted_at) values(?,?," + deleted + ")", id, FIXTURE_NAME);
            execute(connection, "insert into journal_entry(id,content_type,deleted_at) values(?,?," + deleted + ")", id, "JOURNAL_DIARY");
        }
        final Object key = reference == Reference.NULL ? null : association.naturalKey
                ? (reference == Reference.PRESENT ? FIXTURE_BOARD_KEY : reference == Reference.SOFT_DELETED
                        ? FIXTURE_DELETED_BOARD_KEY : FIXTURE_MISSING_BOARD_KEY)
                : (reference == Reference.PRESENT ? FIXTURE_TARGET_ID : reference == Reference.SOFT_DELETED
                        ? FIXTURE_DELETED_ID : FIXTURE_MISSING_ID);
        for (int ownerId = FIXTURE_OWNER_ID; ownerId < FIXTURE_OWNER_ID + 3; ownerId++) {
            if (association.owner == JournalThreadEntryEntity.class) {
                execute(connection, "insert into journal_thread_entry(id,thread_id,entry_id) values(?,?,?)", ownerId, key, key);
            } else {
                execute(connection, "insert into " + association.table + "(id," + association.column + ") values(?,?)", ownerId, key);
            }
        }
    }

    private static void execute(Connection connection, String sql, Object... values) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < values.length; index++) statement.setObject(index + 1, values[index]);
            statement.executeUpdate();
        }
    }
}
