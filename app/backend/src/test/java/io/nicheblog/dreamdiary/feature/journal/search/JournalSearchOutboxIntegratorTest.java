package io.nicheblog.dreamdiary.feature.journal.search;

import io.nicheblog.dreamdiary.infrastructure.search.journal.JournalSearchOutboxRepository;
import io.nicheblog.dreamdiary.infrastructure.search.journal.JournalSearchOutboxIntegrator;
import org.hibernate.Session;
import org.hibernate.SessionFactory;
import org.hibernate.annotations.SQLDelete;
import org.hibernate.boot.MetadataSources;
import org.hibernate.boot.registry.BootstrapServiceRegistryBuilder;
import org.hibernate.boot.registry.StandardServiceRegistry;
import org.hibernate.boot.registry.StandardServiceRegistryBuilder;
import org.hibernate.cfg.AvailableSettings;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import javax.persistence.*;
import java.time.Duration;
import java.util.List;
import java.util.function.Consumer;

import static io.nicheblog.dreamdiary.feature.journal.search.JournalSearchTestDatabase.*;
import static org.junit.jupiter.api.Assertions.*;

/** 실제 Hibernate flush·rollback·연쇄 삭제를 개인 데이터 없는 축소 영속 모델로 검증한다. */
class JournalSearchOutboxIntegratorTest {
    private static final String FIXTURE_NEW_BODY = "우주 기차를 바라보았다.";
    private JournalSearchTestDatabase db;
    private JournalSearchOutboxRepository outbox;
    private StandardServiceRegistry registry;
    private SessionFactory factory;

    @BeforeEach
    void setUp() {
        db = new JournalSearchTestDatabase();
        db.insertEntry();
        outbox = new JournalSearchOutboxRepository(db.dataSource);
        var bootstrap = new BootstrapServiceRegistryBuilder().applyIntegrator(new JournalSearchOutboxIntegrator()).build();
        registry = new StandardServiceRegistryBuilder(bootstrap)
                .applySetting(AvailableSettings.DATASOURCE, db.dataSource)
                .applySetting(AvailableSettings.DIALECT, "org.hibernate.dialect.H2Dialect")
                .applySetting(AvailableSettings.HBM2DDL_AUTO, "none").build();
        factory = new MetadataSources(registry).addAnnotatedClass(FixtureEntry.class)
                .addAnnotatedClass(FixtureReflection.class).addAnnotatedClass(FixtureChapter.class)
                .addAnnotatedClass(FixtureDay.class).buildMetadata().buildSessionFactory();
    }

    @AfterEach
    void tearDown() {
        if (factory != null) factory.close();
        if (registry != null) StandardServiceRegistryBuilder.destroy(registry);
    }

    @Test
    void contentChangeEnqueuesWithinTheOriginalTransactionAndSortOnlyChangeDoesNot() {
        transact(session -> session.find(FixtureEntry.class, FIXTURE_ENTRY_ID).sortOrder = 2);
        assertEquals(0, outbox.pendingCount());
        transact(session -> session.find(FixtureEntry.class, FIXTURE_ENTRY_ID).content = FIXTURE_NEW_BODY);
        assertEquals(1, outbox.pendingCount());
    }

    @Test
    void consumerUsesJdbcAfterTheApplicationStyleJpaTransactionCommits() {
        var manager = new org.springframework.orm.jpa.JpaTransactionManager(factory);
        manager.setJpaDialect(new org.springframework.orm.jpa.vendor.HibernateJpaDialect());
        manager.setDataSource(db.dataSource);
        new org.springframework.transaction.support.TransactionTemplate(manager).executeWithoutResult(status -> {
            var entityManager = org.springframework.orm.jpa.EntityManagerFactoryUtils.getTransactionalEntityManager(factory);
            entityManager.find(FixtureEntry.class, FIXTURE_ENTRY_ID).content = FIXTURE_NEW_BODY;
        });
        var repository = new JournalSearchOutboxRepository(db.dataSource);
        var source = new io.nicheblog.dreamdiary.infrastructure.search.journal.JournalSearchJdbcDocumentSource(db.dataSource);
        assertEquals(JournalSearchOutboxRepository.Outcome.SYNCED,
                repository.processNext((id, version) -> assertEquals(FIXTURE_NEW_BODY, source.load(id).content()), Duration.ofSeconds(30)));
        assertEquals(0, repository.pendingCount());
    }

    @Test
    void rollbackAfterFlushAlsoRollsBackTheOutboxWrite() {
        try (var session = factory.openSession()) {
            var transaction = session.beginTransaction();
            session.find(FixtureEntry.class, FIXTURE_ENTRY_ID).content = FIXTURE_NEW_BODY;
            session.flush();
            transaction.rollback();
        }
        assertEquals(0, outbox.pendingCount());
        assertEquals(FIXTURE_BODY, db.jdbc.queryForObject("SELECT content FROM journal_entry", String.class));
    }

    @Test
    void missingOutboxSchemaFailsTheOriginalWriteInsteadOfDroppingItsEvent() {
        db.jdbc.execute("DROP TABLE journal_search_outbox");
        assertThrows(RuntimeException.class, () -> transact(session ->
                session.find(FixtureEntry.class, FIXTURE_ENTRY_ID).content = FIXTURE_NEW_BODY));
        assertEquals(FIXTURE_BODY, db.jdbc.queryForObject("SELECT content FROM journal_entry", String.class));
    }

    @Test
    void insertAndSoftDeleteBothRequestTheSamePrimaryDocument() {
        transact(session -> {
            var entry = new FixtureEntry();
            entry.id = FIXTURE_ENTRY_ID + 1;
            entry.createdBy = FIXTURE_OWNER;
            entry.contentType = "JOURNAL_DIARY";
            entry.journalChapterId = 11;
            entry.content = FIXTURE_NEW_BODY;
            session.persist(entry);
        });
        assertEquals(1, outbox.pendingCount());
        transact(session -> session.remove(session.find(FixtureEntry.class, FIXTURE_ENTRY_ID + 1)));
        assertEquals(2L, db.jdbc.queryForObject("SELECT requested_version FROM journal_search_outbox", Long.class));
        assertTrue(new io.nicheblog.dreamdiary.infrastructure.search.journal.JournalSearchJdbcDocumentSource(db.dataSource)
                .load(FIXTURE_ENTRY_ID + 1).deleted());
    }

    @Test
    void reflectionRetargetingRequeuesBothOldAndNewPrimaryAndNestedReflectionIsIgnored() {
        db.jdbc.update("INSERT INTO journal_entry(id,created_by,content_type,journal_chapter_id,content) VALUES(?,?,?,?,?)",
                FIXTURE_ENTRY_ID + 1, FIXTURE_OWNER, "JOURNAL_DIARY", 11, FIXTURE_BODY);
        transact(session -> session.persist(reflection(501, "JOURNAL_DIARY")));
        outbox.processNext((id, version) -> { }, Duration.ofSeconds(30));
        transact(session -> session.find(FixtureReflection.class, 501).refId = FIXTURE_ENTRY_ID + 1);
        assertEquals(2, outbox.pendingCount());
        assertEquals(List.of(FIXTURE_ENTRY_ID, FIXTURE_ENTRY_ID + 1), db.jdbc.queryForList(
                "SELECT journal_entry_id FROM journal_search_outbox WHERE job_status='PENDING' ORDER BY journal_entry_id", Integer.class));
        transact(session -> session.persist(reflection(502, "JOURNAL_REFLECTION")));
        assertEquals(2, db.jdbc.queryForObject("SELECT COUNT(*) FROM journal_search_outbox", Integer.class));
        transact(session -> session.remove(session.find(FixtureReflection.class, 501)));
        assertEquals(2L, db.jdbc.queryForObject(
                "SELECT requested_version FROM journal_search_outbox WHERE journal_entry_id=?", Long.class, FIXTURE_ENTRY_ID + 1));
    }

    @Test
    void reflectionBodyRestorationAndChapterMembershipChangeRequeueThePrimary() {
        transact(session -> session.persist(reflection(501, "JOURNAL_DIARY")));
        outbox.processNext((id, version) -> { }, Duration.ofSeconds(30));
        transact(session -> session.find(FixtureReflection.class, 501).content = FIXTURE_NEW_BODY);
        var source = new io.nicheblog.dreamdiary.infrastructure.search.journal.JournalSearchJdbcDocumentSource(db.dataSource);
        outbox.processNext((id, version) -> assertEquals(List.of(FIXTURE_NEW_BODY), source.load(id).reflectionContents()), Duration.ofSeconds(30));
        db.jdbc.update("UPDATE journal_chapter SET journal_day_id=NULL WHERE id=11");
        transact(session -> session.find(FixtureChapter.class, 11).journalDayId = 1);
        assertEquals(1, outbox.pendingCount());
    }

    @Test
    void chapterCascadeAndDayDeletionReachTheirEntries() {
        transact(session -> session.remove(session.find(FixtureChapter.class, 11)));
        assertEquals(1, outbox.pendingCount());
        assertNotNull(db.jdbc.queryForObject("SELECT deleted_at FROM journal_entry", java.sql.Timestamp.class));
        outbox.processNext((id, version) -> { }, Duration.ofSeconds(30));
        transact(session -> session.remove(session.find(FixtureDay.class, 1)));
        assertEquals(1, outbox.pendingCount());
    }

    private FixtureReflection reflection(int id, String type) {
        var reflection = new FixtureReflection();
        reflection.id = id;
        reflection.createdBy = FIXTURE_OWNER;
        reflection.refId = FIXTURE_ENTRY_ID;
        reflection.refContentType = type;
        reflection.content = FIXTURE_REFLECTION_BODY;
        return reflection;
    }

    private void transact(Consumer<Session> work) {
        try (var session = factory.openSession()) {
            var transaction = session.beginTransaction();
            try {
                work.accept(session);
                transaction.commit();
            } catch (RuntimeException error) {
                if (transaction.isActive()) transaction.rollback();
                throw error;
            }
        }
    }

    /** 가상 Primary 영속 모델. 본문/제목/챕터 변경과 정렬 전용 변경을 구분한다. */
    @Entity(name = "FixtureSearchEntry")
    @Table(name = "journal_entry")
    @SQLDelete(sql = "UPDATE journal_entry SET deleted_at=CURRENT_TIMESTAMP WHERE id=?")
    public static class FixtureEntry {
        @Id public Integer id;
        @Column(name = "created_by") public String createdBy;
        @Column(name = "content_type") public String contentType;
        @Column(name = "journal_chapter_id") public Integer journalChapterId;
        public String title;
        public String content;
        @Column(name = "sort_order") public Integer sortOrder = 1;
    }

    /** 가상 Reflection은 대상 유형과 ID를 명시한다. */
    @Entity(name = "FixtureSearchReflection")
    @Table(name = "journal_reflection")
    @SQLDelete(sql = "UPDATE journal_reflection SET deleted_at=CURRENT_TIMESTAMP WHERE id=?")
    public static class FixtureReflection {
        @Id public Integer id;
        @Column(name = "created_by") public String createdBy;
        @Column(name = "ref_id") public Integer refId;
        @Column(name = "ref_content_type") public String refContentType;
        public String content;
    }

    /** 실제 챕터와 같은 엔트리 cascade remove 경계를 갖는 가상 모델. */
    @Entity(name = "FixtureSearchChapter")
    @Table(name = "journal_chapter")
    @SQLDelete(sql = "UPDATE journal_chapter SET deleted_at=CURRENT_TIMESTAMP WHERE id=?")
    public static class FixtureChapter {
        @Id public Integer id;
        @Column(name = "journal_day_id") public Integer journalDayId;
        @OneToMany(cascade = CascadeType.ALL)
        @JoinColumn(name = "journal_chapter_id", insertable = false, updatable = false)
        public List<FixtureEntry> entries;
    }

    /** 실제 일자와 같이 자식 엔트리를 직접 삭제하지 않는 가상 모델. */
    @Entity(name = "FixtureSearchDay")
    @Table(name = "journal_day")
    @SQLDelete(sql = "UPDATE journal_day SET deleted_at=CURRENT_TIMESTAMP WHERE id=?")
    public static class FixtureDay {
        @Id public Integer id;
    }
}
