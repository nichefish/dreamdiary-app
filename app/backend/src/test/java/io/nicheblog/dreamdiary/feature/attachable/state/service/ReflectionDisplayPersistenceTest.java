package io.nicheblog.dreamdiary.feature.attachable.state.service;

import io.nicheblog.dreamdiary.feature.attachable._shared.security.AttachableContentOwnershipGuard;
import io.nicheblog.dreamdiary.feature.attachable._shared.type.ContentType;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.LifecycleKey;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.entity.LifecycleEntity;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.model.LifecycleSetDto;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.repository.jpa.LifecycleRepository;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.service.LifecycleService;
import io.nicheblog.dreamdiary.feature.attachable.state.StateKey;
import io.nicheblog.dreamdiary.feature.attachable.state.entity.StateEntity;
import io.nicheblog.dreamdiary.feature.attachable.state.model.StateToggleDto;
import io.nicheblog.dreamdiary.feature.attachable.state.repository.jpa.StateRepository;
import io.nicheblog.dreamdiary.feature.attachable.state.spec.StateSpec;
import io.nicheblog.dreamdiary.feature.journal._shared.lifecycle.JournalReflectionLifecycleCascade;
import io.nicheblog.dreamdiary.feature.journal._shared.state.cache.JournalStateCacheUpdater;
import io.nicheblog.dreamdiary.feature.journal.day.service.helper.JournalDayResolvedGuard;
import io.nicheblog.dreamdiary.feature.journal.reflection.entity.JournalReflectionEntity;
import io.nicheblog.dreamdiary.feature.journal.reflection.repository.jpa.JournalReflectionRepository;
import io.nicheblog.dreamdiary.global.intrfc.repository.impl.BaseRepositoryImpl;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.orm.jpa.LocalContainerEntityManagerFactoryBean;
import org.springframework.orm.jpa.vendor.HibernateJpaVendorAdapter;
import org.springframework.test.context.junit.jupiter.SpringJUnitConfig;
import org.springframework.transaction.annotation.EnableTransactionManagement;

import javax.persistence.EntityManagerFactory;
import javax.sql.DataSource;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/**
 * 외부 DB와 연결하지 않는 H2에서 실제 서비스·JPA·트랜잭션의 표시 선호 저장과 완료 연쇄를 검증한다.
 * 원본 소유권·일자 잠금은 전용 테스트에 위임하고, 대상 조회만 가상 Reflection 목록으로 제공한다.
 */
@SpringJUnitConfig(ReflectionDisplayPersistenceTest.PersistenceConfig.class)
class ReflectionDisplayPersistenceTest {
    private static final int FIXTURE_REFLECTION_ID = 201;
    private static final int FIXTURE_PARENT_ID = 101;
    private static final String FIXTURE_DB_PREFIX = "jdbc:h2:mem:reflection-display-";

    @Configuration
    @EnableTransactionManagement(proxyTargetClass = true)
    @EnableJpaRepositories(basePackageClasses = {StateRepository.class, LifecycleRepository.class}, repositoryBaseClass = BaseRepositoryImpl.class)
    @Import({StateService.class, LifecycleService.class, JournalReflectionLifecycleCascade.class})
    static class PersistenceConfig {
        @Bean DataSource dataSource() {
            return new DriverManagerDataSource(FIXTURE_DB_PREFIX + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1", "sa", "");
        }
        @Bean LocalContainerEntityManagerFactoryBean entityManagerFactory(DataSource source) {
            final var factory = new LocalContainerEntityManagerFactoryBean();
            factory.setDataSource(source);
            factory.setPackagesToScan(StateEntity.class.getPackageName(), LifecycleEntity.class.getPackageName());
            factory.setJpaVendorAdapter(new HibernateJpaVendorAdapter());
            factory.setJpaPropertyMap(Map.of("hibernate.hbm2ddl.auto", "create-drop", "hibernate.dialect", "org.hibernate.dialect.H2Dialect"));
            return factory;
        }
        @Bean JpaTransactionManager transactionManager(EntityManagerFactory factory) { return new JpaTransactionManager(factory); }
        @Bean StateSpec stateSpec() { return mock(StateSpec.class); }
        @Bean AttachableContentOwnershipGuard ownershipGuard() { return mock(AttachableContentOwnershipGuard.class); }
        @Bean JournalDayResolvedGuard dayGuard() { return mock(JournalDayResolvedGuard.class); }
        @Bean JournalReflectionRepository reflectionRepository() { return mock(JournalReflectionRepository.class); }
        @Bean JournalStateCacheUpdater stateCacheUpdater() { return new JournalStateCacheUpdater(); }
    }

    @Autowired private StateService stateService;
    @Autowired private LifecycleService lifecycleService;
    @Autowired private StateRepository states;
    @Autowired private LifecycleRepository lifecycles;
    @Autowired private JournalReflectionRepository reflections;
    @Autowired private DataSource source;

    /** 서비스 요청마다 별도 트랜잭션을 커밋하고 다음 조회에서 저장 값을 다시 읽는다. */
    @BeforeEach
    void resetFixtures() {
        states.deleteAllInBatch(); lifecycles.deleteAllInBatch(); reset(reflections);
    }

    @Test
    void preferenceSurvivesSeparateRequestsAndRemainsExclusive() throws Exception {
        assertTrue(stateService.toggle(toggle(StateKey.EXPANDED)).getRslt());
        assertNotNull(state(StateKey.EXPANDED)); assertNull(state(StateKey.COLLAPSED));
        assertTrue(stateService.toggle(toggle(StateKey.COLLAPSED)).getRslt());
        assertNull(state(StateKey.EXPANDED)); assertNotNull(state(StateKey.COLLAPSED));
        assertTrue(stateService.toggle(toggle(StateKey.EXPANDED)).getRslt());
        assertNotNull(state(StateKey.EXPANDED)); assertNull(state(StateKey.COLLAPSED));
        assertTrue(stateService.toggle(toggle(StateKey.EXPANDED)).getRslt());
        assertNull(state(StateKey.EXPANDED)); assertNull(state(StateKey.COLLAPSED));
    }

    @Test
    void completionClearsPinAndRejectsReenablingUntilReopened() throws Exception {
        lifecycleService.set(lifecycle(FIXTURE_REFLECTION_ID, ContentType.JOURNAL_REFLECTION, LifecycleKey.PENDING));
        stateService.toggle(toggle(StateKey.EXPANDED));
        assertNotNull(state(StateKey.EXPANDED));
        lifecycleService.set(lifecycle(FIXTURE_REFLECTION_ID, ContentType.JOURNAL_REFLECTION, LifecycleKey.RESOLVED));
        assertNull(state(StateKey.EXPANDED)); assertNotNull(state(StateKey.COLLAPSED));
        assertFalse(stateService.toggle(toggle(StateKey.EXPANDED)).getRslt());
        lifecycleService.set(lifecycle(FIXTURE_REFLECTION_ID, ContentType.JOURNAL_REFLECTION, LifecycleKey.OPEN));
        assertTrue(stateService.toggle(toggle(StateKey.EXPANDED)).getRslt());
        assertNotNull(state(StateKey.EXPANDED)); assertNull(state(StateKey.COLLAPSED));
    }

    /** 원본 유형별로 실제 연쇄 서비스가 같은 완료 저장 경로를 호출하는지 확인한다. */
    @ParameterizedTest
    @EnumSource(value = ContentType.class, names = {"JOURNAL_DIARY", "JOURNAL_DREAM", "JOURNAL_NOTE"})
    void primaryCompletionClearsAttachedReflectionPin(ContentType primaryType) throws Exception {
        when(reflections.findAllByRefIdAndRefContentType(FIXTURE_PARENT_ID, primaryType))
                .thenReturn(List.of(JournalReflectionEntity.builder().id(FIXTURE_REFLECTION_ID)
                        .refId(FIXTURE_PARENT_ID).refContentType(primaryType).build()));
        stateService.toggle(toggle(StateKey.EXPANDED));
        lifecycleService.set(lifecycle(FIXTURE_PARENT_ID, primaryType, LifecycleKey.RESOLVED));
        assertNull(state(StateKey.EXPANDED)); assertNotNull(state(StateKey.COLLAPSED));
        assertEquals("RESOLVED", lifecycles.findByRefIdAndRefContentType(
                FIXTURE_REFLECTION_ID, ContentType.JOURNAL_REFLECTION.key).orElseThrow().getLifecycleKey());
    }

    /** 접기·완료 저장이 실패하면 선호 해제와 lifecycle 저장도 함께 롤백된다. */
    @Test
    void failedCompletionRollsBackPinRemovalAndLifecycle() throws Exception {
        stateService.toggle(toggle(StateKey.EXPANDED));
        final var jdbc = new JdbcTemplate(source);
        jdbc.execute("ALTER TABLE state ADD CONSTRAINT fixture_reject_collapsed CHECK (state_key <> 'COLLAPSED')");
        try {
            assertThrows(RuntimeException.class, () -> stateService.toggle(toggle(StateKey.COLLAPSED)));
            assertNotNull(state(StateKey.EXPANDED));
            assertThrows(RuntimeException.class, () -> lifecycleService.set(
                    lifecycle(FIXTURE_REFLECTION_ID, ContentType.JOURNAL_REFLECTION, LifecycleKey.RESOLVED)));
        } finally {
            jdbc.execute("ALTER TABLE state DROP CONSTRAINT fixture_reject_collapsed");
        }
        assertNotNull(state(StateKey.EXPANDED)); assertNull(state(StateKey.COLLAPSED));
        assertTrue(lifecycles.findByRefIdAndRefContentType(FIXTURE_REFLECTION_ID, ContentType.JOURNAL_REFLECTION.key).isEmpty());
    }

    private StateToggleDto toggle(StateKey key) {
        return StateToggleDto.builder().id(FIXTURE_REFLECTION_ID).contentType(ContentType.JOURNAL_REFLECTION).stateKey(key).build();
    }
    private StateEntity state(StateKey key) {
        return states.findByRefIdAndRefContentTypeAndStateKey(FIXTURE_REFLECTION_ID, ContentType.JOURNAL_REFLECTION.key, key.key);
    }
    private LifecycleSetDto lifecycle(int id, ContentType type, LifecycleKey key) {
        return LifecycleSetDto.builder().id(id).contentType(type).lifecycleKey(key).build();
    }
}
