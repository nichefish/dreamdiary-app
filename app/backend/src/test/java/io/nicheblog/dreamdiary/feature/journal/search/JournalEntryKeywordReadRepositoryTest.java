package io.nicheblog.dreamdiary.feature.journal.search;

import io.nicheblog.dreamdiary.feature.journal.entry.entity.JournalEntryEntity;
import io.nicheblog.dreamdiary.feature.journal.entry.repository.JournalEntryKeywordReadRepository;
import io.nicheblog.dreamdiary.feature.journal.entry.spec.JournalEntrySpec;
import org.hibernate.SessionFactory;
import org.hibernate.boot.MetadataSources;
import org.hibernate.boot.registry.StandardServiceRegistry;
import org.hibernate.boot.registry.StandardServiceRegistryBuilder;
import org.hibernate.cfg.AvailableSettings;
import org.hibernate.resource.jdbc.spi.StatementInspector;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.util.ReflectionTestUtils;
import javax.persistence.EntityManager;
import java.time.LocalDate;
import java.util.*;
import static io.nicheblog.dreamdiary.feature.journal.search.JournalSearchTestDatabase.*;
import static org.junit.jupiter.api.Assertions.*;

/** 개인 DB 없이 실제 영속 모델·Criteria SQL로 두 단계 조회의 결과·정렬·본문 투영 경계를 검증한다. */
class JournalEntryKeywordReadRepositoryTest {
    private static final String FIXTURE_TITLE_A="Alpha", FIXTURE_TITLE_B="Beta", FIXTURE_EMPTY="";
    private static final String FIXTURE_STATE_A="NHTMR", FIXTURE_STATE_B="HALLUC", FIXTURE_REVISED_BODY="가상 수정 기록";
    private static final String FIXTURE_MAPPING_ERROR="FIXTURE_MAPPING_ERROR";
    private static final String FIXTURE_URL="jdbc:h2:mem:keyword_read_";
    private static final LocalDate FIXTURE_EARLY=LocalDate.of(2026,1,5), FIXTURE_LATE=LocalDate.of(2026,2,6);
    private static final int FIXTURE_FIRST=101, FIXTURE_SECOND=102, FIXTURE_EMPTY_TITLE=103, FIXTURE_NULL_TITLE=104;
    private static final int FIXTURE_OTHER_ENTRY=105, FIXTURE_DREAM_ENTRY=106, FIXTURE_DELETED_ENTRY=107;
    private static final int FIXTURE_TIED_ENTRY=108;
    private static final int FIXTURE_EARLY_DAY=1, FIXTURE_LATE_DAY=2, FIXTURE_EARLY_CHAPTER=11, FIXTURE_LATE_CHAPTER=12;
    private static final int FIXTURE_TAG_A=11, FIXTURE_TAG_B=12, FIXTURE_TAG_LINK_START=1, FIXTURE_STATE_LINK_START=1;
    private static final int FIXTURE_LARGE_START=200, FIXTURE_LARGE_COUNT=511;
    private static final java.sql.Timestamp FIXTURE_DELETED_AT=java.sql.Timestamp.valueOf("2026-01-01 00:00:00");
    private static SessionFactory factory;
    private static StandardServiceRegistry registry;
    private static JdbcTemplate jdbc;
    private static DriverManagerDataSource dataSource;
    private static final List<String> SQL=new ArrayList<>();
    private EntityManager entityManager;
    private JournalEntryKeywordReadRepository repository;

    @BeforeAll static void database() throws Exception {
        var ds=new DriverManagerDataSource(FIXTURE_URL+UUID.randomUUID()+";MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1","sa","");
        jdbc=new JdbcTemplate(ds);dataSource=ds;
        registry=new StandardServiceRegistryBuilder().applySetting(AvailableSettings.DATASOURCE,ds)
                .applySetting(AvailableSettings.DIALECT,"org.hibernate.dialect.H2Dialect")
                .applySetting(AvailableSettings.HBM2DDL_AUTO,"create-drop")
                .applySetting(AvailableSettings.CONNECTION_HANDLING,"DELAYED_ACQUISITION_AND_HOLD")
                .applySetting(AvailableSettings.PHYSICAL_NAMING_STRATEGY,"org.springframework.boot.orm.jpa.hibernate.SpringPhysicalNamingStrategy")
                .applySetting(AvailableSettings.STATEMENT_INSPECTOR,(StatementInspector)statement->{SQL.add(statement);return statement;}).build();
        var sources=new MetadataSources(registry);
        addModel(sources,JournalEntryEntity.class,new HashSet<>());
        factory=sources.buildMetadata().buildSessionFactory();
        // 축약 연관 엔티티의 @Where가 참조하는 실제 스키마 열은 필드 매핑에 없다.
        jdbc.execute("ALTER TABLE journal_chapter ADD deleted_at TIMESTAMP NULL");
        jdbc.execute("ALTER TABLE journal_day ADD deleted_at TIMESTAMP NULL");
    }
    /** 실제 검색 모델이 참조하는 Entity/Embeddable만 등록한다. */
    private static void addModel(MetadataSources sources,Class<?> type,Set<Class<?>> seen) {
        if(type==null || !seen.add(type))return;
        if(type.isAnnotationPresent(javax.persistence.Entity.class))sources.addAnnotatedClass(type);
        for(var field:type.getDeclaredFields()) {
            if(field.isAnnotationPresent(javax.persistence.Transient.class) || java.lang.reflect.Modifier.isStatic(field.getModifiers()))continue;
            Class<?> target=field.getType();
            if(target.isAnnotationPresent(javax.persistence.Entity.class) || target.isAnnotationPresent(javax.persistence.Embeddable.class))addModel(sources,target,seen);
            if(field.getGenericType() instanceof java.lang.reflect.ParameterizedType generic)for(var argument:generic.getActualTypeArguments()) {
                if(argument instanceof Class<?> child && (child.isAnnotationPresent(javax.persistence.Entity.class) || child.isAnnotationPresent(javax.persistence.Embeddable.class)))addModel(sources,child,seen);
            }
        }
        addModel(sources,type.getSuperclass(),seen);
    }
    @AfterAll static void closeDatabase() {if(factory!=null)factory.close();if(registry!=null)StandardServiceRegistryBuilder.destroy(registry);}
    @BeforeEach void begin() {
        jdbc.update("DELETE FROM tag_content");jdbc.update("DELETE FROM state");
        jdbc.update("DELETE FROM journal_entry");jdbc.update("DELETE FROM journal_chapter");jdbc.update("DELETE FROM journal_day");
        day(FIXTURE_EARLY_DAY,FIXTURE_EARLY);day(FIXTURE_LATE_DAY,FIXTURE_LATE);
        jdbc.update("INSERT INTO journal_chapter(id,journal_day_id,sort_order,chapter_type) VALUES(?,?,1,'DIARY'),(?,?,1,'DIARY')",FIXTURE_EARLY_CHAPTER,FIXTURE_EARLY_DAY,FIXTURE_LATE_CHAPTER,FIXTURE_LATE_DAY);
        entry(FIXTURE_FIRST,FIXTURE_EARLY_CHAPTER,FIXTURE_TITLE_B,1,FIXTURE_OWNER,"JOURNAL_DIARY",false);
        entry(FIXTURE_SECOND,FIXTURE_LATE_CHAPTER,FIXTURE_TITLE_A,1,FIXTURE_OWNER,"JOURNAL_DIARY",false);
        entry(FIXTURE_EMPTY_TITLE,FIXTURE_EARLY_CHAPTER,FIXTURE_EMPTY,2,FIXTURE_OWNER,"JOURNAL_DIARY",false);
        entry(FIXTURE_NULL_TITLE,FIXTURE_LATE_CHAPTER,null,2,FIXTURE_OWNER,"JOURNAL_DIARY",false);
        entry(FIXTURE_OTHER_ENTRY,FIXTURE_EARLY_CHAPTER,FIXTURE_TITLE_A,3,FIXTURE_OTHER_OWNER,"JOURNAL_DIARY",false);
        entry(FIXTURE_DREAM_ENTRY,FIXTURE_EARLY_CHAPTER,FIXTURE_TITLE_A,4,FIXTURE_OWNER,"JOURNAL_DREAM",false);
        entry(FIXTURE_DELETED_ENTRY,FIXTURE_EARLY_CHAPTER,FIXTURE_TITLE_A,5,FIXTURE_OWNER,"JOURNAL_DIARY",true);
        entityManager=factory.createEntityManager();entityManager.getTransaction().begin();
        repository=new JournalEntryKeywordReadRepository();ReflectionTestUtils.setField(repository,"entityManager",entityManager);SQL.clear();
    }
    @AfterEach void end() {if(entityManager!=null){if(entityManager.getTransaction().isActive())entityManager.getTransaction().rollback();entityManager.close();}}

    @Test void narrowSelectionKeepsOriginalBodiesScopeAndDateOrder() throws Exception {
        var params=params();var result=repository.findOrdered(params);
        assertEquals(List.of(FIXTURE_SECOND,FIXTURE_NULL_TITLE,FIXTURE_FIRST,FIXTURE_EMPTY_TITLE),ids(result));
        assertTrue(result.stream().allMatch(row->FIXTURE_HTML_BODY.equals(row.getContent())));
        String first=SQL.get(0).toLowerCase(Locale.ROOT);
        assertTrue(first.startsWith("select distinct "));
        assertFalse(first.substring(0,first.indexOf(" from ")).contains(".content"));
        assertFalse(first.contains(" limit "));
    }
    @Test void allDeclaredSortsMatchExistingCriteriaAndKeepEmptyTitlesLast() throws Exception {
        for(String field:List.of("DATE","TITLE")) for(String direction:List.of("asc","desc")) {
            var params=params();params.put("sortField",field);params.put("sort",direction);
            var old=entityManager.getCriteriaBuilder().createQuery(JournalEntryEntity.class);var root=old.from(JournalEntryEntity.class);
            old.where(new JournalEntrySpec().searchWith(params).toPredicate(root,old,entityManager.getCriteriaBuilder()));
            var expected=ids(entityManager.createQuery(old).getResultList());entityManager.clear();
            var actual=ids(repository.findOrdered(params));assertEquals(expected,actual);
            if(field.equals("TITLE"))assertTrue(actual.subList(2,4).containsAll(List.of(FIXTURE_EMPTY_TITLE,FIXTURE_NULL_TITLE)));
        }
    }
    @Test void titleAndPeriodFiltersAndNoResultsRemainDatabaseOwned() throws Exception {
        var params=params();params.put("title",FIXTURE_TITLE_A);params.put("searchStartDt",FIXTURE_LATE.toString());
        assertEquals(List.of(FIXTURE_SECOND),ids(repository.findOrdered(params)));
        params.put("searchEndDt",FIXTURE_EARLY.toString());assertTrue(repository.findOrdered(params).isEmpty());
    }
    @Test void identicalSortKeysKeepBothEntriesWithoutCollapsingTheirIds() throws Exception {
        entry(FIXTURE_TIED_ENTRY,FIXTURE_EARLY_CHAPTER,FIXTURE_TITLE_B,1,FIXTURE_OWNER,"JOURNAL_DIARY",false);
        var params=params();var candidates=new ArrayList<>((List<Integer>)params.get("entryIds"));candidates.add(FIXTURE_TIED_ENTRY);params.put("entryIds",candidates);
        var result=ids(repository.findOrdered(params));
        assertEquals(5,result.size());assertEquals(5,new HashSet<>(result).size());
        assertEquals(List.of(FIXTURE_SECOND,FIXTURE_NULL_TITLE),result.subList(0,2));
        assertEquals(Set.of(FIXTURE_FIRST,FIXTURE_TIED_ENTRY),new HashSet<>(result.subList(2,4)));
        assertEquals(FIXTURE_EMPTY_TITLE,result.get(4));
    }
    @Test void emptyCandidatesNeverSelectAllAndScopeIsRequired() throws Exception {
        var params=params();params.put("entryIds",List.of());assertTrue(repository.findOrdered(params).isEmpty());
        params.remove("createdBy");assertThrows(IllegalArgumentException.class,()->repository.findOrdered(params));
    }
    @Test void largeCandidateSetIsNotTruncated() throws Exception {
        var candidates=new ArrayList<Integer>();for(int id=FIXTURE_LARGE_START;id<FIXTURE_LARGE_START+FIXTURE_LARGE_COUNT;id++){entry(id,FIXTURE_EARLY_CHAPTER,FIXTURE_TITLE_A,id,FIXTURE_OWNER,"JOURNAL_DIARY",false);candidates.add(id);}
        var params=params();params.put("entryIds",candidates);assertEquals(FIXTURE_LARGE_COUNT,repository.findOrdered(params).size());
    }
    @Test void tagAndStateConditionsKeepAndOrSemanticsWithoutDuplicateEntries() throws Exception {
        tag(FIXTURE_TAG_LINK_START,FIXTURE_FIRST,FIXTURE_TAG_A,FIXTURE_OWNER);tag(FIXTURE_TAG_LINK_START+1,FIXTURE_FIRST,FIXTURE_TAG_B,FIXTURE_OWNER);
        tag(FIXTURE_TAG_LINK_START+2,FIXTURE_FIRST,FIXTURE_TAG_A,FIXTURE_OWNER);tag(FIXTURE_TAG_LINK_START+3,FIXTURE_SECOND,FIXTURE_TAG_A,FIXTURE_OWNER);
        tag(FIXTURE_TAG_LINK_START+4,FIXTURE_SECOND,FIXTURE_TAG_B,FIXTURE_OTHER_OWNER);
        var params=params();params.put("tagIds",List.of(FIXTURE_TAG_A,FIXTURE_TAG_B));
        assertEquals(List.of(FIXTURE_FIRST),ids(repository.findOrdered(params)));
        params.remove("tagIds");params.put("tagId",FIXTURE_TAG_A);
        assertEquals(List.of(FIXTURE_SECOND,FIXTURE_FIRST),ids(repository.findOrdered(params)));
        jdbc.update("INSERT INTO state(id,ref_id,ref_content_type,state_key) VALUES(?,?,?,?),(?,?,?,?)",FIXTURE_STATE_LINK_START,FIXTURE_DREAM_ENTRY,"JOURNAL_DREAM",FIXTURE_STATE_A,FIXTURE_STATE_LINK_START+1,FIXTURE_DREAM_ENTRY,"JOURNAL_DREAM",FIXTURE_STATE_B);
        params=params();params.put("contentType","JOURNAL_DREAM");params.put("states",List.of(FIXTURE_STATE_A,FIXTURE_STATE_B));
        assertEquals(List.of(FIXTURE_DREAM_ENTRY),ids(repository.findOrdered(params)));
        params.put("states",List.of(FIXTURE_STATE_B));assertEquals(List.of(FIXTURE_DREAM_ENTRY),ids(repository.findOrdered(params)));
    }
    @Test void chapterAndDayDeletionKeepsExistingCriteriaResults() throws Exception {
        jdbc.update("UPDATE journal_chapter SET deleted_at=CURRENT_TIMESTAMP WHERE id=?",FIXTURE_EARLY_CHAPTER);
        assertEquals(existingIds(params()),ids(repository.findOrdered(params())));
        jdbc.update("UPDATE journal_day SET deleted_at=CURRENT_TIMESTAMP WHERE id=?",FIXTURE_LATE_DAY);
        assertEquals(existingIds(params()),ids(repository.findOrdered(params())));
    }
    @Test void proxiedReadServiceKeepsMappingInReadOnlyRepeatableReadAndReleasesTransaction() throws Exception {
        try(var context=readContext(null)) {
            var service=context.getBean(io.nicheblog.dreamdiary.feature.journal.entry.service.JournalEntryKeywordReadService.class);
            assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());
            var result=service.getListDto(params());
            assertEquals(List.of(FIXTURE_SECOND,FIXTURE_NULL_TITLE,FIXTURE_FIRST,FIXTURE_EMPTY_TITLE),result.stream().map(row->row.getId()).toList());
            assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());
        }
    }
    @Test void concurrentBodyChangeAndSoftDeleteAfterSelectionUseSameReadSnapshot() throws Exception {
        try(var context=readContext(JournalEntryKeywordReadRepositoryTest::changeFromOtherConnection)) {
            var result=context.getBean(io.nicheblog.dreamdiary.feature.journal.entry.service.JournalEntryKeywordReadService.class).getListDto(params());
            assertEquals(4,result.size());
            assertEquals(FIXTURE_HTML_BODY,result.stream().filter(row->row.getId()==FIXTURE_FIRST).findFirst().orElseThrow().getContent());
            assertEquals(FIXTURE_REVISED_BODY,jdbc.queryForObject("SELECT content FROM journal_entry WHERE id=?",String.class,FIXTURE_FIRST));
        }
    }
    @Test void mappingFailurePreservesRuntimeCauseAndReleasesReadTransaction() throws Exception {
        try(var context=readContext(null)) {
            var failure=new Exception(FIXTURE_MAPPING_ERROR);
            org.mockito.Mockito.doThrow(failure).when(context.getBean(io.nicheblog.dreamdiary.feature.journal.entry.mapstruct.JournalEntryMapstruct.class)).toDto(org.mockito.ArgumentMatchers.any());
            var service=context.getBean(io.nicheblog.dreamdiary.feature.journal.entry.service.JournalEntryKeywordReadService.class);
            assertSame(failure,assertThrows(RuntimeException.class,()->service.getListDto(params())).getCause());
            assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());
        }
    }
    /** DataSourceUtils의 현재 트랜잭션 참여를 거치지 않는 독립 연결로 동시 변경을 커밋한다. */
    private static void changeFromOtherConnection() {
        try(var connection=dataSource.getConnection();var statement=connection.prepareStatement("UPDATE journal_entry SET content=?,deleted_at=CURRENT_TIMESTAMP WHERE id=?")) {
            assertTrue(connection.getAutoCommit());
            statement.setString(1,FIXTURE_REVISED_BODY);statement.setInt(2,FIXTURE_FIRST);
            assertEquals(1,statement.executeUpdate());
        } catch(java.sql.SQLException error) {throw new IllegalStateException(error);}
    }
    /** 테스트 연결·실제 Spring 프록시만 구성하며 앱 설정·개인 DB를 시작하지 않는다. */
    private org.springframework.context.annotation.AnnotationConfigApplicationContext readContext(Runnable afterSelection) {
        var manager=new org.springframework.orm.jpa.JpaTransactionManager(factory);
        manager.setJpaDialect(new org.springframework.orm.jpa.vendor.HibernateJpaDialect());manager.setDataSource(dataSource);
        var shared=org.springframework.orm.jpa.SharedEntityManagerCreator.createSharedEntityManager(factory);
        EntityManager connected=shared;
        if(afterSelection!=null) {
            connected=org.mockito.Mockito.mock(EntityManager.class,org.mockito.AdditionalAnswers.delegatesTo(shared));
            org.mockito.Mockito.doAnswer(call->{
                javax.persistence.criteria.CriteriaQuery<?> criteria=call.getArgument(0);
                var query=shared.createQuery(criteria);
                if(criteria.getResultType()!=javax.persistence.Tuple.class)return query;
                var wrapped=org.mockito.Mockito.spy(query);
                org.mockito.Mockito.doAnswer(read->{var rows=query.getResultList();afterSelection.run();return rows;}).when(wrapped).getResultList();
                return wrapped;
            }).when(connected).createQuery(org.mockito.ArgumentMatchers.any(javax.persistence.criteria.CriteriaQuery.class));
        }
        var reader=new JournalEntryKeywordReadRepository();ReflectionTestUtils.setField(reader,"entityManager",connected);
        var mapper=org.mockito.Mockito.mock(io.nicheblog.dreamdiary.feature.journal.entry.mapstruct.JournalEntryMapstruct.class);
        try {
            org.mockito.Mockito.when(mapper.toDto(org.mockito.ArgumentMatchers.any())).thenAnswer(call->{
                assertTrue(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());
                assertTrue(org.springframework.transaction.support.TransactionSynchronizationManager.isCurrentTransactionReadOnly());
                assertEquals(java.sql.Connection.TRANSACTION_REPEATABLE_READ,org.springframework.transaction.support.TransactionSynchronizationManager.getCurrentTransactionIsolationLevel());
                JournalEntryEntity value=call.getArgument(0);
                return io.nicheblog.dreamdiary.feature.journal.entry.model.JournalEntryDto.builder().id(value.getId()).content(value.getContent()).build();
            });
        } catch(Exception error) {throw new IllegalStateException(error);}
        var context=new org.springframework.context.annotation.AnnotationConfigApplicationContext();
        context.registerBean("entityManagerFactory",javax.persistence.EntityManagerFactory.class,()->factory,definition->definition.setDestroyMethodName(""));
        context.registerBean("transactionManager",org.springframework.transaction.PlatformTransactionManager.class,()->manager);
        context.registerBean(JournalEntryKeywordReadRepository.class,()->reader);
        context.registerBean(io.nicheblog.dreamdiary.feature.journal.entry.mapstruct.JournalEntryMapstruct.class,()->mapper);
        context.registerBean(io.nicheblog.dreamdiary.feature.journal.entry.service.JournalEntryKeywordReadService.class);
        context.register(Transactions.class);context.refresh();
        // persistence 주입이 끝난 실제 빈에 동시 쓰기 관측용 연결을 지정한다.
        ReflectionTestUtils.setField(context.getBean(JournalEntryKeywordReadRepository.class),"entityManager",connected);
        return context;
    }
    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    @org.springframework.transaction.annotation.EnableTransactionManagement
    static class Transactions {}
    private static void tag(int id,int ref,int tagId,String owner){jdbc.update("INSERT INTO tag_content(id,ref_id,tag_id,created_by,ref_content_type) VALUES(?,?,?,?,?)",id,ref,tagId,owner,"JOURNAL_DIARY");}
    private List<Integer> existingIds(Map<String,Object> params) {
        var builder=entityManager.getCriteriaBuilder();var query=builder.createQuery(JournalEntryEntity.class);var root=query.from(JournalEntryEntity.class);
        query.where(new JournalEntrySpec().searchWith(params).toPredicate(root,query,builder));
        return ids(entityManager.createQuery(query).getResultList());
    }
    private static List<Integer> ids(List<JournalEntryEntity> rows){return rows.stream().map(JournalEntryEntity::getId).toList();}
    private static Map<String,Object> params(){var values=new HashMap<String,Object>();values.put("createdBy",FIXTURE_OWNER);values.put("contentType","JOURNAL_DIARY");values.put("entryIds",List.of(FIXTURE_FIRST,FIXTURE_SECOND,FIXTURE_EMPTY_TITLE,FIXTURE_NULL_TITLE,FIXTURE_OTHER_ENTRY,FIXTURE_DREAM_ENTRY,FIXTURE_DELETED_ENTRY));return values;}
    private static void day(int id,LocalDate date){jdbc.update("INSERT INTO journal_day(id,journal_date,yy,mnth) VALUES(?,?,?,?)",id,date,date.getYear(),date.getMonthValue());}
    private static void entry(int id,int chapter,String title,int order,String owner,String type,boolean deleted){jdbc.update("INSERT INTO journal_entry(id,journal_chapter_id,title,sort_order,created_by,content_type,content,deleted_at) VALUES(?,?,?,?,?,?,?,?)",id,chapter,title,order,owner,type,FIXTURE_HTML_BODY,deleted?FIXTURE_DELETED_AT:null);}
}
