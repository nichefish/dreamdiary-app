package io.nicheblog.dreamdiary.feature.attachable.lifecycle.service;

import io.nicheblog.dreamdiary.auth.security.exception.NotAuthorizedException;
import io.nicheblog.dreamdiary.feature.attachable._shared.type.ContentType;
import io.nicheblog.dreamdiary.feature.attachable._shared.model.AttachableCacheContext;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.LifecycleKey;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.entity.LifecycleEntity;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.model.LifecycleSetDto;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.repository.jpa.LifecycleRepository;
import io.nicheblog.dreamdiary.feature.attachable.state.StateKey;
import io.nicheblog.dreamdiary.feature.attachable.state.entity.StateEntity;
import io.nicheblog.dreamdiary.feature.attachable.state.repository.jpa.StateRepository;
import io.nicheblog.dreamdiary.feature.attachable.state.service.StateService;
import io.nicheblog.dreamdiary.feature.attachable._shared.security.AttachableContentOwnershipGuard;
import io.nicheblog.dreamdiary.feature.journal.day.service.helper.JournalDayResolvedGuard;
import io.nicheblog.dreamdiary.feature.journal._shared.lifecycle.JournalReflectionLifecycleCascade;
import io.nicheblog.dreamdiary.global.model.ServiceResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.model.cmpstn.LifecycleCmpstn;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * 라이프사이클 기본 상태와 명시적 상태의 저장 계약 테스트.
 */
@ExtendWith(MockitoExtension.class)
class LifecycleServiceTest {

    private static final LocalDateTime FIXTURE_RESOLVED_AT = LocalDateTime.of(2026, 1, 2, 3, 4, 5, 123456000);
    private static final Integer FIXTURE_CONTENT_ID = 101;
    private static final ContentType FIXTURE_CONTENT_TYPE = ContentType.JOURNAL_DIARY;

    @Mock
    private LifecycleRepository repository;
    @Mock
    private StateRepository stateRepository;
    @Mock
    private StateService stateService;
    @Mock
    private AttachableContentOwnershipGuard attachableContentOwnershipGuard;
    @Mock
    private JournalDayResolvedGuard journalDayResolvedGuard;
    @Mock
    private JournalReflectionLifecycleCascade journalReflectionLifecycleCascade;

    private LifecycleService service;

    @BeforeEach
    void setUp() {
        service = new LifecycleService(
                repository,
                stateRepository,
                stateService,
                List.of(),
                attachableContentOwnershipGuard,
                journalDayResolvedGuard,
                journalReflectionLifecycleCascade
        );
    }

    /** 저장 row가 없는 컨텐츠를 OPEN으로 설정해도 row를 만들지 않는다. */
    @Test
    void setOpenWithoutStoredLifecycleKeepsStorageEmpty() throws Exception {
        when(repository.findByRefIdAndRefContentType(FIXTURE_CONTENT_ID, FIXTURE_CONTENT_TYPE.key))
                .thenReturn(Optional.empty());

        final ServiceResponse result = service.set(request(LifecycleKey.OPEN));

        assertTrue(result.getRslt());
        assertLifecycleResult(result, "OPEN", "OPEN");
        verify(repository).deleteCurrentByRef(FIXTURE_CONTENT_ID, FIXTURE_CONTENT_TYPE.key);
        verify(repository, never()).save(any());
    }

    /** 명시적 상태에서 OPEN으로 돌아가면 저장 row를 물리 삭제한다. */
    @Test
    void setOpenDeletesStoredLifecycle() throws Exception {
        when(repository.findByRefIdAndRefContentType(FIXTURE_CONTENT_ID, FIXTURE_CONTENT_TYPE.key))
                .thenReturn(Optional.of(stored(LifecycleKey.PENDING)));
        when(repository.deleteCurrentByRef(FIXTURE_CONTENT_ID, FIXTURE_CONTENT_TYPE.key)).thenReturn(1);

        final ServiceResponse result = service.set(request(LifecycleKey.OPEN));

        assertTrue(result.getRslt());
        assertLifecycleResult(result, "PENDING", "OPEN");
        verify(repository).deleteCurrentByRef(FIXTURE_CONTENT_ID, FIXTURE_CONTENT_TYPE.key);
        verify(repository, never()).save(any());
    }

    /** PENDING은 명시적 상태이므로 저장 row를 생성한다. */
    @Test
    void setPendingPersistsLifecycle() throws Exception {
        when(repository.findByRefIdAndRefContentType(FIXTURE_CONTENT_ID, FIXTURE_CONTENT_TYPE.key))
                .thenReturn(Optional.empty());

        final ServiceResponse result = service.set(request(LifecycleKey.PENDING));

        assertTrue(result.getRslt());
        assertLifecycleResult(result, "OPEN", "PENDING");
        verify(repository).save(any(LifecycleEntity.class));
        verify(repository, never()).deleteCurrentByRef(any(), any());
    }

    /** RESOLVED는 라이프사이클 row와 파생 COLLAPSED 상태를 함께 생성한다. */
    @Test
    void setResolvedPersistsLifecycleAndCreatesCollapsedState() throws Exception {
        when(repository.findByRefIdAndRefContentType(FIXTURE_CONTENT_ID, FIXTURE_CONTENT_TYPE.key))
                .thenReturn(Optional.empty());
        when(stateRepository.findByRefIdAndRefContentTypeAndStateKey(
                FIXTURE_CONTENT_ID,
                FIXTURE_CONTENT_TYPE.key,
                StateKey.COLLAPSED.key
        )).thenReturn(null);

        final ServiceResponse result = service.set(request(LifecycleKey.RESOLVED));

        assertTrue(result.getRslt());
        assertLifecycleResult(result, "OPEN", "RESOLVED");
        verify(repository).save(argThat(entity -> LifecycleKey.RESOLVED.key.equals(entity.getLifecycleKey())));
        verify(stateRepository).save(argThat(entity ->
                FIXTURE_CONTENT_ID.equals(entity.getRefId())
                        && FIXTURE_CONTENT_TYPE.key.equals(entity.getRefContentType())
                        && StateKey.COLLAPSED.key.equals(entity.getStateKey())
        ));
    }

    /** 이미 COLLAPSED인 콘텐츠를 RESOLVED로 바꿔도 파생 상태를 중복 생성하지 않는다. */
    @Test
    void setResolvedKeepsExistingCollapsedStateWithoutDuplicate() throws Exception {
        when(repository.findByRefIdAndRefContentType(FIXTURE_CONTENT_ID, FIXTURE_CONTENT_TYPE.key))
                .thenReturn(Optional.empty());
        when(stateRepository.findByRefIdAndRefContentTypeAndStateKey(
                FIXTURE_CONTENT_ID,
                FIXTURE_CONTENT_TYPE.key,
                StateKey.COLLAPSED.key
        )).thenReturn(StateEntity.builder()
                .id(11)
                .refId(FIXTURE_CONTENT_ID)
                .refContentType(FIXTURE_CONTENT_TYPE.key)
                .stateKey(StateKey.COLLAPSED.key)
                .build());

        final ServiceResponse result = service.set(request(LifecycleKey.RESOLVED));

        assertTrue(result.getRslt());
        verify(stateRepository, never()).save(any());
    }

    /** Reflection 완료는 재진입 후에도 접히도록 저장된 펼침 고정을 해제한다. */
    @Test
    void resolvingReflectionRemovesExpandedPreference() throws Exception {
        final StateEntity expanded = StateEntity.builder().stateKey("EXPANDED").build();
        when(stateRepository.findByRefIdAndRefContentTypeAndStateKey(
                FIXTURE_CONTENT_ID, ContentType.JOURNAL_REFLECTION.key, "EXPANDED"))
                .thenReturn(expanded);

        final ServiceResponse result = service.set(LifecycleSetDto.builder()
                .id(FIXTURE_CONTENT_ID).contentType(ContentType.JOURNAL_REFLECTION)
                .lifecycleKey(LifecycleKey.RESOLVED).build());

        assertTrue(result.getRslt());
        verify(stateRepository).delete(expanded);
        verify(stateRepository).save(argThat(state -> "COLLAPSED".equals(state.getStateKey())));
    }

    /** 완료 캐시는 접힘 ON·펼침 고정 OFF를 함께 반영한다. */
    @Test
    void resolvingReflectionClearsExpandedCache() throws Exception {
        service.set(LifecycleSetDto.builder().id(FIXTURE_CONTENT_ID).contentType(ContentType.JOURNAL_REFLECTION)
                .lifecycleKey(LifecycleKey.RESOLVED)
                .cacheContext(AttachableCacheContext.builder().yy(2026).mnth(1).build()).build());
        verify(stateService).doCache(argThat(toggle -> toggle.getStateKey() == StateKey.COLLAPSED), eq(true));
        verify(stateService).doCache(argThat(toggle -> toggle.getStateKey() == StateKey.EXPANDED), eq(false));
    }

    /** 동일한 RESOLVED 요청은 부모 후처리를 반복하지 않고 Reflection 완료 연쇄만 다시 검사한다. */
    @Test
    void repeatedResolvedSkipsParentSideEffectsAndRechecksReflectionCascade() throws Exception {
        final LifecycleEntity lifecycle = stored(LifecycleKey.RESOLVED);
        when(repository.findByRefIdAndRefContentType(FIXTURE_CONTENT_ID, FIXTURE_CONTENT_TYPE.key))
                .thenReturn(Optional.of(lifecycle));
        final LifecycleSetDto request = request(LifecycleKey.RESOLVED);

        final ServiceResponse result = service.set(request);

        assertTrue(result.getRslt());
        assertLifecycleResult(result, "RESOLVED", "RESOLVED");
        assertEquals(LifecycleKey.RESOLVED.key, lifecycle.getLifecycleKey());
        verify(repository, never()).save(any());
        verify(repository, never()).deleteCurrentByRef(any(), any());
        verifyNoInteractions(stateRepository, stateService);
        verify(journalReflectionLifecycleCascade).cascadeResolvedToAttachedReflections(request);
    }

    /** PENDING 전환은 기존 COLLAPSED 상태를 생성하거나 해제하지 않는다. */
    @Test
    void setPendingDoesNotMutateCollapsedState() throws Exception {
        final LifecycleEntity lifecycle = stored(LifecycleKey.RESOLVED);
        when(repository.findByRefIdAndRefContentType(FIXTURE_CONTENT_ID, FIXTURE_CONTENT_TYPE.key))
                .thenReturn(Optional.of(lifecycle));

        final ServiceResponse result = service.set(request(LifecycleKey.PENDING));

        assertTrue(result.getRslt());
        assertLifecycleResult(result, "RESOLVED", "PENDING");
        assertEquals(LifecycleKey.PENDING.key, lifecycle.getLifecycleKey());
        verify(stateRepository, never()).findByRefIdAndRefContentTypeAndStateKey(any(), any(), any());
        verify(stateRepository, never()).save(any());
        verify(stateService, never()).doCache(any(), anyBoolean());
    }

    /** 원본 콘텐츠 소유권 검증 실패는 lifecycle·state 저장 전에 전파한다. */
    @Test
    void setRejectsUnownedContentBeforePersistence() throws Exception {
        doThrow(new NotAuthorizedException("common.result.access-not-authorized"))
                .when(attachableContentOwnershipGuard)
                .assertOwned(FIXTURE_CONTENT_ID, FIXTURE_CONTENT_TYPE);

        assertThrows(NotAuthorizedException.class, () -> service.set(request(LifecycleKey.PENDING)));

        verifyNoInteractions(repository, stateRepository, stateService, journalDayResolvedGuard);
    }

    /** 라이프사이클 미지원 콘텐츠 타입은 저장과 쓰기 잠금 검사 전에 거절한다. */
    @Test
    void setRejectsUnsupportedContentTypeWithoutPersistence() throws Exception {
        final LifecycleSetDto unsupported = LifecycleSetDto.builder()
                .id(FIXTURE_CONTENT_ID)
                .contentType(ContentType.BOARD)
                .lifecycleKey(LifecycleKey.PENDING)
                .build();

        final ServiceResponse result = service.set(unsupported);

        assertFalse(result.getRslt());
        verifyNoInteractions(
                repository,
                stateRepository,
                stateService,
                attachableContentOwnershipGuard,
                journalDayResolvedGuard
        );
    }

    /** 필수 라이프사이클 값이 없으면 영속 경로에 진입하지 않는다. */
    @Test
    void setRejectsMissingLifecycleKeyWithoutPersistence() throws Exception {
        final LifecycleSetDto missingLifecycle = LifecycleSetDto.builder()
                .id(FIXTURE_CONTENT_ID)
                .contentType(FIXTURE_CONTENT_TYPE)
                .build();

        final ServiceResponse result = service.set(missingLifecycle);

        assertFalse(result.getRslt());
        verifyNoInteractions(
                repository,
                stateRepository,
                stateService,
                attachableContentOwnershipGuard,
                journalDayResolvedGuard
        );
    }

    /** Keep 최초 완료는 서버의 현재 UTC 시각을 저장한다. */
    @Test
    void keepFirstCompletionRecordsUtcTimestamp() throws Exception {
        when(repository.findByRefIdAndRefContentType(FIXTURE_CONTENT_ID, ContentType.PROSPECTIVE_KEEP.key))
                .thenReturn(Optional.empty());
        final LocalDateTime before = LocalDateTime.now(ZoneOffset.UTC);
        service.set(keepRequest(LifecycleKey.RESOLVED));
        final LocalDateTime after = LocalDateTime.now(ZoneOffset.UTC);
        verify(repository).save(argThat(entity -> entity.getResolvedAt() != null
                && !entity.getResolvedAt().isBefore(before) && !entity.getResolvedAt().isAfter(after)));
    }

    /** 동일 완료 요청은 이미 저장한 완료 시각을 유지한다. */
    @Test
    void keepRepeatedCompletionPreservesTimestamp() throws Exception {
        final LifecycleEntity lifecycle = keepStored(LifecycleKey.RESOLVED);
        lifecycle.setResolvedAt(FIXTURE_RESOLVED_AT);
        when(repository.findByRefIdAndRefContentType(FIXTURE_CONTENT_ID, ContentType.PROSPECTIVE_KEEP.key))
                .thenReturn(Optional.of(lifecycle));
        service.set(keepRequest(LifecycleKey.RESOLVED));
        assertEquals(FIXTURE_RESOLVED_AT, lifecycle.getResolvedAt());
    }

    /** 완료 시각이 없는 완료 행은 동일 완료 요청으로 시각을 추정하지 않는다. */
    @Test
    void keepRepeatedLegacyCompletionPreservesUnknownTimestamp() throws Exception {
        final LifecycleEntity lifecycle = keepStored(LifecycleKey.RESOLVED);
        when(repository.findByRefIdAndRefContentType(FIXTURE_CONTENT_ID, ContentType.PROSPECTIVE_KEEP.key))
                .thenReturn(Optional.of(lifecycle));
        service.set(keepRequest(LifecycleKey.RESOLVED));
        assertEquals(null, lifecycle.getResolvedAt());
    }

    /** 완료 밖의 명시적 상태 전이는 완료 시각을 비운다. */
    @ParameterizedTest
    @EnumSource(value = LifecycleKey.class, names = {"PENDING", "FAILED", "EXPIRED", "DROPPED"})
    void keepLeavingCompletionClearsTimestamp(final LifecycleKey nextKey) throws Exception {
        final LifecycleEntity lifecycle = keepStored(LifecycleKey.RESOLVED);
        lifecycle.setResolvedAt(FIXTURE_RESOLVED_AT);
        when(repository.findByRefIdAndRefContentType(FIXTURE_CONTENT_ID, ContentType.PROSPECTIVE_KEEP.key))
                .thenReturn(Optional.of(lifecycle));
        service.set(keepRequest(nextKey));
        assertEquals(null, lifecycle.getResolvedAt());
        assertEquals(nextKey.key, lifecycle.getLifecycleKey());
    }

    /** OPEN은 완료 시각을 포함한 현재 lifecycle 행을 삭제한다. */
    @Test
    void keepReopenDeletesTimestampWithLifecycleRow() throws Exception {
        final LifecycleEntity lifecycle = keepStored(LifecycleKey.RESOLVED);
        lifecycle.setResolvedAt(FIXTURE_RESOLVED_AT);
        when(repository.findByRefIdAndRefContentType(FIXTURE_CONTENT_ID, ContentType.PROSPECTIVE_KEEP.key))
                .thenReturn(Optional.of(lifecycle));
        service.set(keepRequest(LifecycleKey.OPEN));
        verify(repository).deleteCurrentByRef(FIXTURE_CONTENT_ID, ContentType.PROSPECTIVE_KEEP.key);
        verify(repository, never()).save(any());
    }

    /** 재완료는 새 시각을 저장하고 이전 완료 시각을 재사용하지 않는다. */
    @Test
    void keepRecompletionRecordsNewTimestamp() throws Exception {
        final LifecycleEntity lifecycle = keepStored(LifecycleKey.PENDING);
        when(repository.findByRefIdAndRefContentType(FIXTURE_CONTENT_ID, ContentType.PROSPECTIVE_KEEP.key))
                .thenReturn(Optional.of(lifecycle));
        service.set(keepRequest(LifecycleKey.RESOLVED));
        assertTrue(lifecycle.getResolvedAt().isAfter(FIXTURE_RESOLVED_AT));
    }

    /** 완료 시각 기록은 Keep에만 적용한다. */
    @Test
    void journalCompletionKeepsTimestampEmpty() throws Exception {
        when(repository.findByRefIdAndRefContentType(FIXTURE_CONTENT_ID, FIXTURE_CONTENT_TYPE.key))
                .thenReturn(Optional.empty());
        service.set(request(LifecycleKey.RESOLVED));
        verify(repository).save(argThat(entity -> entity.getResolvedAt() == null));
    }

    /** Keep 일괄 조회는 상태와 완료 시각을 함께 반환하고 JSON은 UTC를 명시한다. */
    @Test
    void keepMapIncludesTimestampAndSerializesUtc() throws Exception {
        final LifecycleEntity lifecycle = keepStored(LifecycleKey.RESOLVED);
        lifecycle.setResolvedAt(FIXTURE_RESOLVED_AT);
        when(repository.findAllByRefContentTypeAndRefIdIn(ContentType.PROSPECTIVE_KEEP.key, List.of(FIXTURE_CONTENT_ID)))
                .thenReturn(List.of(lifecycle));
        final LifecycleCmpstn result = service.getKeepLifecycleMap(List.of(FIXTURE_CONTENT_ID)).get(FIXTURE_CONTENT_ID);
        assertTrue(result.is(LifecycleKey.RESOLVED));
        assertEquals(FIXTURE_RESOLVED_AT, result.getResolvedAt());
        final ObjectMapper mapper = new ObjectMapper().registerModule(new JavaTimeModule());
        assertEquals("2026-01-02T03:04:05.123456Z", mapper.readTree(mapper.writeValueAsString(result)).get("resolvedAt").asText());
        verify(repository).findAllByRefContentTypeAndRefIdIn(ContentType.PROSPECTIVE_KEEP.key, List.of(FIXTURE_CONTENT_ID));
    }

    /** 시각 미확인 완료는 조회 응답에서도 null이다. */
    @Test
    void keepMapPreservesUnknownCompletionTimestamp() {
        when(repository.findAllByRefContentTypeAndRefIdIn(ContentType.PROSPECTIVE_KEEP.key, List.of(FIXTURE_CONTENT_ID)))
                .thenReturn(List.of(keepStored(LifecycleKey.RESOLVED)));
        assertEquals(null, service.getKeepLifecycleMap(List.of(FIXTURE_CONTENT_ID)).get(FIXTURE_CONTENT_ID).getResolvedAt());
    }

    /** Keep 을 DROPPED 로 바꾸면 상태 변경 시각을 UTC 로 새로 기록한다. */
    @Test
    void keepDroppedChangeStampsChangedAt() throws Exception {
        final LifecycleEntity lifecycle = keepStored(LifecycleKey.PENDING);
        lifecycle.setChangedAt(FIXTURE_RESOLVED_AT);
        when(repository.findByRefIdAndRefContentType(FIXTURE_CONTENT_ID, ContentType.PROSPECTIVE_KEEP.key))
                .thenReturn(Optional.of(lifecycle));
        final LocalDateTime before = LocalDateTime.now(ZoneOffset.UTC);
        service.set(keepRequest(LifecycleKey.DROPPED));
        final LocalDateTime after = LocalDateTime.now(ZoneOffset.UTC);
        assertEquals(LifecycleKey.DROPPED.key, lifecycle.getLifecycleKey());
        assertTrue(!lifecycle.getChangedAt().isBefore(before) && !lifecycle.getChangedAt().isAfter(after));
    }

    /** OPEN(행 없음)에서 처음 상태를 저장하면 컨텐츠 타입과 관계없이 변경 시각을 기록한다. */
    @Test
    void firstLifecycleInsertStampsChangedAt() throws Exception {
        when(repository.findByRefIdAndRefContentType(FIXTURE_CONTENT_ID, FIXTURE_CONTENT_TYPE.key))
                .thenReturn(Optional.empty());
        final LocalDateTime before = LocalDateTime.now(ZoneOffset.UTC);
        service.set(request(LifecycleKey.PENDING));
        verify(repository).save(argThat(entity -> entity.getChangedAt() != null && !entity.getChangedAt().isBefore(before)));
    }

    /** 같은 상태의 반복 요청은 변경 시각을 유지한다. */
    @Test
    void sameStateRepeatPreservesChangedAt() throws Exception {
        final LifecycleEntity lifecycle = keepStored(LifecycleKey.DROPPED);
        lifecycle.setChangedAt(FIXTURE_RESOLVED_AT);
        when(repository.findByRefIdAndRefContentType(FIXTURE_CONTENT_ID, ContentType.PROSPECTIVE_KEEP.key))
                .thenReturn(Optional.of(lifecycle));
        service.set(keepRequest(LifecycleKey.DROPPED));
        assertEquals(FIXTURE_RESOLVED_AT, lifecycle.getChangedAt());
    }

    /** Keep 목록·상세 공용 일괄 조회는 종결 상태의 변경 시각을 UTC 로 노출하고, 완료가 아니면 resolvedAt 은 비운다. */
    @Test
    void keepMapExposesChangedAtAndSerializesUtc() throws Exception {
        final LifecycleEntity lifecycle = keepStored(LifecycleKey.DROPPED);
        lifecycle.setChangedAt(FIXTURE_RESOLVED_AT);
        when(repository.findAllByRefContentTypeAndRefIdIn(ContentType.PROSPECTIVE_KEEP.key, List.of(FIXTURE_CONTENT_ID)))
                .thenReturn(List.of(lifecycle));
        final LifecycleCmpstn result = service.getKeepLifecycleMap(List.of(FIXTURE_CONTENT_ID)).get(FIXTURE_CONTENT_ID);
        assertTrue(result.is(LifecycleKey.DROPPED));
        assertEquals(FIXTURE_RESOLVED_AT, result.getChangedAt());
        assertEquals(null, result.getResolvedAt());
        final ObjectMapper mapper = new ObjectMapper().registerModule(new JavaTimeModule());
        assertEquals("2026-01-02T03:04:05.123456Z", mapper.readTree(mapper.writeValueAsString(result)).get("changedAt").asText());
    }

    /** 빈 ID 목록은 DB를 조회하지 않는다. */
    @Test
    void keepMapEmptyInputSkipsQuery() {
        assertTrue(service.getKeepLifecycleMap(List.of()).isEmpty());
        verifyNoInteractions(repository);
    }

    /** 가상 Keep 상태 요청을 만든다. */
    private LifecycleSetDto keepRequest(final LifecycleKey key) {
        return LifecycleSetDto.builder().id(FIXTURE_CONTENT_ID)
                .contentType(ContentType.PROSPECTIVE_KEEP).lifecycleKey(key).build();
    }

    /** 가상 Keep 현재 상태 행을 만든다. */
    private LifecycleEntity keepStored(final LifecycleKey key) {
        return LifecycleEntity.builder().id(1).refId(FIXTURE_CONTENT_ID)
                .refContentType(ContentType.PROSPECTIVE_KEEP.key).lifecycleKey(key.key).build();
    }
    private LifecycleSetDto request(final LifecycleKey lifecycleKey) {
        return LifecycleSetDto.builder()
                .id(FIXTURE_CONTENT_ID)
                .contentType(FIXTURE_CONTENT_TYPE)
                .lifecycleKey(lifecycleKey)
                .build();
    }

    private LifecycleEntity stored(final LifecycleKey lifecycleKey) {
        return LifecycleEntity.builder()
                .id(1)
                .refId(FIXTURE_CONTENT_ID)
                .refContentType(FIXTURE_CONTENT_TYPE.key)
                .lifecycleKey(lifecycleKey.key)
                .build();
    }

    @SuppressWarnings("unchecked")
    private void assertLifecycleResult(
            final ServiceResponse result,
            final String previousLifecycleKey,
            final String currentLifecycleKey
    ) {
        final Map<String, String> lifecycleResult = (Map<String, String>) result.getRsltObj();
        assertEquals(previousLifecycleKey, lifecycleResult.get("previousLifecycleKey"));
        assertEquals(currentLifecycleKey, lifecycleResult.get("currentLifecycleKey"));
    }
}
