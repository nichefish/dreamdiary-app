package io.nicheblog.dreamdiary.feature.attachable.state.service;

import io.nicheblog.dreamdiary.auth.security.exception.NotAuthorizedException;
import io.nicheblog.dreamdiary.feature.attachable._shared.type.ContentType;
import io.nicheblog.dreamdiary.feature.attachable.state.StateKey;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.repository.jpa.LifecycleRepository;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.entity.LifecycleEntity;
import io.nicheblog.dreamdiary.feature.attachable.state.adapter.StateCacheUpdater;
import io.nicheblog.dreamdiary.feature.attachable.state.model.CacheContext;
import io.nicheblog.dreamdiary.feature.attachable.state.entity.StateEntity;
import io.nicheblog.dreamdiary.feature.attachable.state.model.StateToggleDto;
import io.nicheblog.dreamdiary.feature.attachable.state.repository.jpa.StateRepository;
import io.nicheblog.dreamdiary.feature.attachable.state.spec.StateSpec;
import io.nicheblog.dreamdiary.feature.attachable._shared.security.AttachableContentOwnershipGuard;
import io.nicheblog.dreamdiary.feature.journal.day.service.helper.JournalDayResolvedGuard;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationContext;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.verify;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verifyNoInteractions;

/**
 * 상태 토글의 원본 콘텐츠 소유권 경계 테스트.
 *
 * @author nichefish
 */
@ExtendWith(MockitoExtension.class)
class StateServiceTest {

    private static final Integer FIXTURE_CONTENT_ID = 201;
    private static final ContentType FIXTURE_CONTENT_TYPE = ContentType.JOURNAL_DIARY;

    @Mock
    private StateRepository repository;
    @Mock
    private StateSpec spec;
    @Mock
    private AttachableContentOwnershipGuard attachableContentOwnershipGuard;
    @Mock
    private JournalDayResolvedGuard journalDayResolvedGuard;
    @Mock
    private ApplicationContext context;
    @Mock
    private LifecycleRepository lifecycleRepository;
    @Mock
    private StateCacheUpdater cacheUpdater;

    private StateService service;

    @BeforeEach
    void setUp() {
        service = new StateService(
                repository,
                spec,
                List.of(cacheUpdater),
                attachableContentOwnershipGuard,
                journalDayResolvedGuard,
                lifecycleRepository,
                context
        );
    }

    /** 원본 콘텐츠 소유권 검증 실패는 state 조회·저장·캐시와 일자 잠금 검사 전에 전파한다. */
    @Test
    void toggleRejectsUnownedContentBeforePersistence() {
        doThrow(new NotAuthorizedException("common.result.access-not-authorized"))
                .when(attachableContentOwnershipGuard)
                .assertOwned(FIXTURE_CONTENT_ID, FIXTURE_CONTENT_TYPE);

        assertThrows(NotAuthorizedException.class, () -> service.toggle(request()));

        verifyNoInteractions(repository, journalDayResolvedGuard, context);
    }

    /** 펼침 고정 저장은 기존 접기를 같은 요청에서 제거한다. */
    @Test
    void expandingReflectionRemovesStoredCollapsed() throws Exception {
        when(context.getBean(StateService.class)).thenReturn(service);
        final StateEntity collapsed = StateEntity.builder().stateKey("COLLAPSED").build();
        when(repository.findByRefIdAndRefContentTypeAndStateKey(
                eq(FIXTURE_CONTENT_ID), eq(ContentType.JOURNAL_REFLECTION.key), any()))
                .thenAnswer(call -> "COLLAPSED".equals(call.getArgument(2)) ? collapsed : null);

        final var result = service.toggle(reflectionRequest("EXPANDED"));

        assertTrue(result.getRslt());
        verify(repository).delete(collapsed);
        verify(repository).save(argThat(state -> "EXPANDED".equals(state.getStateKey())));
    }

    /** 명시적 접기는 기존 펼침 고정을 제거한다. */
    @Test
    void collapsingReflectionRemovesStoredExpanded() throws Exception {
        when(context.getBean(StateService.class)).thenReturn(service);
        final StateEntity expanded = StateEntity.builder().stateKey("EXPANDED").build();
        when(repository.findByRefIdAndRefContentTypeAndStateKey(
                eq(FIXTURE_CONTENT_ID), eq(ContentType.JOURNAL_REFLECTION.key), any()))
                .thenAnswer(call -> "EXPANDED".equals(call.getArgument(2)) ? expanded : null);

        final var result = service.toggle(reflectionRequest("COLLAPSED"));

        assertTrue(result.getRslt());
        verify(repository).delete(expanded);
        verify(repository).save(argThat(state -> "COLLAPSED".equals(state.getStateKey())));
    }

    /** 완료된 Reflection은 API 직접 호출로도 펼침 고정을 켤 수 없다. */
    @Test
    void cannotPinCompletedReflection() throws Exception {
        when(context.getBean(StateService.class)).thenReturn(service);
        when(lifecycleRepository.findByRefIdAndRefContentType(FIXTURE_CONTENT_ID, ContentType.JOURNAL_REFLECTION.key))
                .thenReturn(Optional.of(LifecycleEntity.builder().lifecycleKey("RESOLVED").build()));
        assertFalse(service.toggle(reflectionRequest("EXPANDED")).getRslt());
        verify(repository, never()).save(any());
        verify(repository, never()).delete(any(StateEntity.class));
        verifyNoInteractions(cacheUpdater);
    }

    /** 고정을 끌 때는 반대 선호를 켜지 않고 기본 규칙으로 돌아간다. */
    @Test
    void disablingExpandedDoesNotCreateCollapsed() throws Exception {
        when(context.getBean(StateService.class)).thenReturn(service);
        final StateEntity expanded = StateEntity.builder().stateKey("EXPANDED").build();
        when(repository.findByRefIdAndRefContentTypeAndStateKey(
                FIXTURE_CONTENT_ID, ContentType.JOURNAL_REFLECTION.key, "EXPANDED")).thenReturn(expanded);
        assertTrue(service.toggle(reflectionRequest("EXPANDED")).getRslt());
        verify(repository).delete(expanded);
        verify(repository, never()).save(any());
        verifyNoInteractions(lifecycleRepository);
    }

    /** 맞교환된 두 선호 모두 캐시에 반영해 다음 호스트 조회와 재진입 시 저장 상태를 보존한다. */
    @Test
    void preferenceSwitchUpdatesBothCacheFlags() throws Exception {
        when(context.getBean(StateService.class)).thenReturn(service);
        when(cacheUpdater.supports(ContentType.JOURNAL_REFLECTION)).thenReturn(true);
        final StateToggleDto request = reflectionRequest("EXPANDED");
        request.setCacheContext(CacheContext.builder().yy(2026).mnth(1).build());
        assertTrue(service.toggle(request).getRslt());
        verify(cacheUpdater).update(argThat(toggle -> toggle.getStateKey() == StateKey.COLLAPSED), eq(false));
        verify(cacheUpdater).update(argThat(toggle -> toggle.getStateKey() == StateKey.EXPANDED), eq(true));
    }

    private StateToggleDto reflectionRequest(final String key) {
        return StateToggleDto.builder().id(FIXTURE_CONTENT_ID)
                .contentType(ContentType.JOURNAL_REFLECTION).stateKey(StateKey.getByKey(key)).build();
    }

    private StateToggleDto request() {
        return StateToggleDto.builder()
                .id(FIXTURE_CONTENT_ID)
                .contentType(FIXTURE_CONTENT_TYPE)
                .stateKey(StateKey.IMPRTC)
                .build();
    }
}
