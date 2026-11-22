package io.nicheblog.dreamdiary.feature.attachable.lifecycle.service;

import io.nicheblog.dreamdiary.feature.attachable._shared.model.AttachableCacheContext;
import io.nicheblog.dreamdiary.feature.attachable._shared.type.ContentType;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.LifecycleKey;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.adapter.LifecycleCacheUpdater;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.entity.LifecycleEntity;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.model.LifecycleSetDto;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.policy.AttachableContentLifecyclePolicy;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.repository.jpa.LifecycleRepository;
import io.nicheblog.dreamdiary.feature.attachable.state.StateKey;
import io.nicheblog.dreamdiary.feature.attachable.state.entity.StateEntity;
import io.nicheblog.dreamdiary.feature.attachable.state.model.CacheContext;
import io.nicheblog.dreamdiary.feature.attachable.state.model.StateToggleDto;
import io.nicheblog.dreamdiary.feature.attachable.state.repository.jpa.StateRepository;
import io.nicheblog.dreamdiary.feature.attachable.state.service.StateService;
import io.nicheblog.dreamdiary.feature.journal._shared.lifecycle.JournalReflectionLifecycleCascade;
import io.nicheblog.dreamdiary.feature.attachable._shared.security.AttachableContentOwnershipGuard;
import io.nicheblog.dreamdiary.feature.journal.day.service.helper.JournalDayResolvedGuard;
import io.nicheblog.dreamdiary.global.model.ServiceResponse;
import io.nicheblog.dreamdiary.global.util.MessageUtils;
import io.nicheblog.dreamdiary.global.util.TransactionHookUtils;
import lombok.RequiredArgsConstructor;
import lombok.extern.log4j.Log4j2;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import io.nicheblog.dreamdiary.feature.attachable.lifecycle.model.cmpstn.LifecycleCmpstn;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * 부착 가능 컨텐츠의 라이프사이클 축을 처리하는 서비스.
 *
 * <p>라이프사이클은 state처럼 여러 개를 켜고 끄는 값이 아니라, 컨텐츠의 현재 진행 단계를 나타내는 단일값이다.
 * 그래서 API 의미도 {@code toggle}이 아니라 {@code set}으로 둔다.</p>
 */
@Service
@RequiredArgsConstructor
@Log4j2
public class LifecycleService {

    private final LifecycleRepository repository;
    private final StateRepository stateRepository;
    private final StateService stateService;
    private final List<LifecycleCacheUpdater> cacheUpdaters;
    private final AttachableContentOwnershipGuard attachableContentOwnershipGuard;
    private final JournalDayResolvedGuard journalDayResolvedGuard;
    private final JournalReflectionLifecycleCascade journalReflectionLifecycleCascade;

    /**
     * 컨텐츠 하나의 현재 라이프사이클 값을 설정한다.
     *
     * <p>{@code PENDING}/{@code RESOLVED}는 {@code contentType + id} 기준 row 하나로 저장하고,
     * 기본 상태인 {@code OPEN}은 row를 제거해 표현한다. 새 값이 {@code RESOLVED}이면
     * 화면 접힘을 사용하는 콘텐츠에 {@code COLLAPSED} state를 함께 켠다. Project는 작업공간
     * 노출만 바꾸므로 접힘 상태를 파생하지 않는다. primary 엔트리의 동일한 {@code RESOLVED} 요청은 부모
     * 저장·파생 상태·캐시 후처리를 반복하지 않고, 미완료 Reflection 을 수렴시키는 완료 연쇄만 다시
     * 검사한다. 저장 전에는 현재 로그인 사용자가 원본 저널 콘텐츠의 작성자인지 검증한다.</p>
     *
     * @param lifecycleSet 라이프사이클 설정 요청 및 캐시 컨텍스트
     * @return 이전 라이프사이클과 현재 라이프사이클을 담은 처리 결과
     * @throws Exception 캐시 훅 등록 또는 저장 처리 중 예외가 발생한 경우
     */
    @Transactional
    public ServiceResponse set(final LifecycleSetDto lifecycleSet) throws Exception {
        if (lifecycleSet.getContentType() == null || lifecycleSet.getLifecycleKey() == null) {
            return ServiceResponse.builder()
                    .rslt(false)
                    .message(MessageUtils.getMessage("lifecycle.required"))
                    .build();
        }
        if (!AttachableContentLifecyclePolicy.isAllowed(lifecycleSet.getContentType(), lifecycleSet.getLifecycleKey())) {
            return ServiceResponse.builder()
                    .rslt(false)
                    .message(MessageUtils.getMessage(
                            "lifecycle.not-allowed",
                            new Object[]{
                                    lifecycleSet.getContentType().key,
                                    lifecycleSet.getLifecycleKey().key
                            }))
                    .build();
        }

        attachableContentOwnershipGuard.assertOwned(lifecycleSet.getId(), lifecycleSet.getContentType());
        journalDayResolvedGuard.assertWritableForRef(lifecycleSet.getId(), lifecycleSet.getContentType());

        final LifecycleEntity lifecycle = repository.findByRefIdAndRefContentType(
                        lifecycleSet.getId(),
                        lifecycleSet.getContentType().key
                )
                .orElse(null);
        final LifecycleKey previousKey = lifecycle == null
                ? LifecycleKey.OPEN
                : normalize(lifecycle.getLifecycleKey());
        final boolean repeatedResolved = LifecycleKey.RESOLVED.equals(previousKey)
                && LifecycleKey.RESOLVED.equals(lifecycleSet.getLifecycleKey())
                && JournalReflectionLifecycleCascade.isPrimaryTargetType(lifecycleSet.getContentType());
        final String persistenceAction;

        if (repeatedResolved) {
            persistenceAction = "NOOP_SAME_VALUE";
        } else if (LifecycleKey.OPEN.equals(lifecycleSet.getLifecycleKey())) {
            final int deletedCount = repository.deleteCurrentByRef(
                    lifecycleSet.getId(),
                    lifecycleSet.getContentType().key
            );
            persistenceAction = deletedCount > 0 ? "DELETE" : "NOOP";
        } else if (lifecycle == null) {
            final LifecycleEntity created = LifecycleEntity.of(lifecycleSet);
            this.updateKeepResolvedAt(created, lifecycleSet, previousKey);
            this.updateChangedAt(created, lifecycleSet, previousKey);
            repository.save(created);
            persistenceAction = "INSERT";
        } else {
            this.updateKeepResolvedAt(lifecycle, lifecycleSet, previousKey);
            this.updateChangedAt(lifecycle, lifecycleSet, previousKey);
            lifecycle.setLifecycleKey(lifecycleSet.getLifecycleKey().key);
            repository.save(lifecycle);
            persistenceAction = "UPDATE";
        }
        log.debug(
                "[Lifecycle.set] lifecycle persistence. contentType={}, id={}, previous={}, current={}, action={}",
                lifecycleSet.getContentType(),
                lifecycleSet.getId(),
                previousKey,
                lifecycleSet.getLifecycleKey(),
                persistenceAction
        );

        if (repeatedResolved) {
            log.info(
                    "[Lifecycle.set] repeated RESOLVED keeps parent side effects unchanged and rechecks cascade. contentType={}, id={}",
                    lifecycleSet.getContentType(),
                    lifecycleSet.getId()
            );
        } else {
            final StateToggleDto derivedCollapsedToggle = this.applyDerivedStates(lifecycleSet);
            this.scheduleCacheUpdateAfterCommit(
                    lifecycleSet,
                    previousKey,
                    lifecycleSet.getLifecycleKey(),
                    derivedCollapsedToggle
            );
        }
        // primary(일기·꿈·노트) RESOLVED 시 딸린 Reflection 도 RESOLVED 로 맞춘다. (REFLECTION_ONE_TYPE §5)
        journalReflectionLifecycleCascade.cascadeResolvedToAttachedReflections(lifecycleSet);

        final Map<String, String> rsltObj = new LinkedHashMap<>();
        rsltObj.put("previousLifecycleKey", previousKey.key);
        rsltObj.put("currentLifecycleKey", lifecycleSet.getLifecycleKey().key);

        return ServiceResponse.builder()
                .rslt(true)
                .rsltObj(rsltObj)
                .build();
    }

    /**
     * Keep의 현재 완료 전이 시각을 UTC로 관리한다.
     *
     * <p>RESOLVED 진입은 새 시각을 저장하고 동일 완료 요청은 기존 값(null 포함)을 유지한다.
     * 완료 이외의 명시적 상태는 시각을 비우며 OPEN은 호출 경로에서 행을 삭제한다.</p>
     *
     * @param lifecycle 저장할 현재 라이프사이클 행
     * @param request 라이프사이클 설정 요청
     * @param previousKey 변경 전 상태
     */
    private void updateKeepResolvedAt(
            final LifecycleEntity lifecycle,
            final LifecycleSetDto request,
            final LifecycleKey previousKey
    ) {
        if (request.getContentType() != ContentType.PROSPECTIVE_KEEP) return;
        final String action;
        if (request.getLifecycleKey() != LifecycleKey.RESOLVED) {
            lifecycle.setResolvedAt(null);
            action = "CLEAR";
        } else if (previousKey == LifecycleKey.RESOLVED) {
            action = lifecycle.getResolvedAt() == null ? "PRESERVE_UNKNOWN" : "PRESERVE";
        } else {
            lifecycle.setResolvedAt(LocalDateTime.now(ZoneOffset.UTC));
            action = "STAMP";
        }
        log.debug("[Lifecycle.set] Keep completion timestamp. id={}, previous={}, current={}, action={}, resolvedAt={}",
                request.getId(), previousKey, request.getLifecycleKey(), action, lifecycle.getResolvedAt());
    }
    /**
     * 현재 상태로 바뀐 시각을 UTC로 기록한다. (모든 컨텐츠 타입 공통)
     *
     * <p>상태가 실제로 바뀌는 저장(신규 행 또는 다른 키로 갱신)에만 새 시각을 찍고,
     * 같은 상태의 반복 요청은 기존 값(null 포함)을 유지한다. OPEN은 호출 경로에서 행을 삭제하므로 여기 오지 않는다.</p>
     *
     * @param lifecycle 저장할 현재 라이프사이클 행
     * @param request 라이프사이클 설정 요청
     * @param previousKey 변경 전 상태
     */
    private void updateChangedAt(
            final LifecycleEntity lifecycle,
            final LifecycleSetDto request,
            final LifecycleKey previousKey
    ) {
        if (request.getLifecycleKey() == previousKey) return;
        lifecycle.setChangedAt(LocalDateTime.now(ZoneOffset.UTC));
        log.debug("[Lifecycle.set] state change timestamp. contentType={}, id={}, previous={}, current={}, changedAt={}",
                request.getContentType(), request.getId(), previousKey, request.getLifecycleKey(), lifecycle.getChangedAt());
    }

    /**
     * 저널 UX에 남아 있는 state 파생 처리를 적용한다.
     *
     * <p>{@code RESOLVED}의 소유권은 라이프사이클로 옮겼지만, 완료된 글은 기본적으로 접혀야 한다.
     * 반대로 {@code OPEN}이나 {@code PENDING}으로 바뀌었다고 {@code COLLAPSED}를 자동 해제하지는 않는다.
     * 글접기는 진행 단계가 아니라 표시 선호에 가깝기 때문이다.</p>
     * <p>Reflection 완료는 펼침 고정(EXPANDED)을 같은 트랜잭션에서 해제한다.</p>
     *
     * @param lifecycleSet 현재 라이프사이클 설정 요청
     */
    private StateToggleDto applyDerivedStates(final LifecycleSetDto lifecycleSet) {
        if (!LifecycleKey.RESOLVED.equals(lifecycleSet.getLifecycleKey())) return null;
        // Project의 완료는 작업공간 노출만 바꾸며 접힘 표시 상태를 만들지 않는다.
        if (ContentType.PROSPECTIVE_PROJECT.equals(lifecycleSet.getContentType())) return null;

        if (ContentType.JOURNAL_REFLECTION.equals(lifecycleSet.getContentType())) {
            final StateEntity expanded = stateRepository.findByRefIdAndRefContentTypeAndStateKey(
                    lifecycleSet.getId(), lifecycleSet.getContentType().key, StateKey.EXPANDED.key);
            if (expanded != null) stateRepository.delete(expanded);
            log.debug("[Lifecycle.set] Reflection 완료 펼침 고정 해제. id={}, removed={}",
                    lifecycleSet.getId(), expanded != null);
        }

        final StateToggleDto collapsedToggle = StateToggleDto.builder()
                .id(lifecycleSet.getId())
                .contentType(lifecycleSet.getContentType())
                .stateKey(StateKey.COLLAPSED)
                .cacheContext(toStateCacheContext(lifecycleSet.getCacheContext()))
                .build();

        final StateEntity collapsed = stateRepository.findByRefIdAndRefContentTypeAndStateKey(
                collapsedToggle.getId(),
                collapsedToggle.getContentType().key,
                collapsedToggle.getStateKey().key
        );
        if (collapsed == null) {
            stateRepository.save(StateEntity.of(collapsedToggle));
        }
        return collapsedToggle;
    }

    /**
     * lifecycle 요청에서 전달된 저널 캐시 컨텍스트를 state 캐시 updater 형식으로 옮긴다.
     */
    private CacheContext toStateCacheContext(final AttachableCacheContext cacheContext) {
        if (cacheContext == null) return null;
        return CacheContext.builder()
                .yy(cacheContext.getYy())
                .mnth(cacheContext.getMnth())
                .weekStartDt(cacheContext.getWeekStartDt())
                .build();
    }

    /**
     * 트랜잭션 커밋 이후 저널 라이프사이클 캐시를 갱신하도록 예약한다.
     *
     * @param lifecycleSet 현재 라이프사이클 설정 요청
     * @param previousKey 변경 전 라이프사이클
     * @param currentKey 변경 후 라이프사이클
     * @throws Exception 트랜잭션 훅 등록 중 예외가 발생한 경우
     */
    private void scheduleCacheUpdateAfterCommit(
            final LifecycleSetDto lifecycleSet,
            final LifecycleKey previousKey,
            final LifecycleKey currentKey,
            final StateToggleDto derivedCollapsedToggle
    ) throws Exception {
        if (lifecycleSet.getCacheContext() == null) return;

        TransactionHookUtils.runAfterCommitOrNow(
                () -> {
                    doCache(lifecycleSet, previousKey, currentKey);
                    if (derivedCollapsedToggle != null) {
                        stateService.doCache(derivedCollapsedToggle, true);
                        if (ContentType.JOURNAL_REFLECTION.equals(lifecycleSet.getContentType())) {
                            stateService.doCache(StateToggleDto.builder()
                                    .id(lifecycleSet.getId()).contentType(lifecycleSet.getContentType())
                                    .stateKey(StateKey.EXPANDED).cacheContext(derivedCollapsedToggle.getCacheContext())
                                    .build(), false);
                        }
                    }
                },
                e -> log.error(
                        "Lifecycle cache update failed [{}:{}:{}]: {}",
                        lifecycleSet.getContentType(),
                        lifecycleSet.getId(),
                        lifecycleSet.getLifecycleKey(),
                        e.getMessage(),
                        e
                )
        );
    }

    /**
     * contentType을 지원하는 updater에 라이프사이클 캐시 갱신을 위임한다.
     *
     * @param lifecycleSet 현재 라이프사이클 설정 요청
     * @param previousKey 변경 전 라이프사이클
     * @param currentKey 변경 후 라이프사이클
     */
    public void doCache(
            final LifecycleSetDto lifecycleSet,
            final LifecycleKey previousKey,
            final LifecycleKey currentKey
    ) {
        for (final LifecycleCacheUpdater updater : cacheUpdaters) {
            if (updater.supports(lifecycleSet.getContentType())) {
                updater.update(lifecycleSet, previousKey, currentKey);
                break;
            }
        }
    }

    /**
     * 목록 화면 병합용 라이프사이클 값을 {@code id -> key} 형태로 조회한다.
     *
     * @param contentType 부착 가능 컨텐츠 타입
     * @param refIds 라이프사이클을 붙일 컨텐츠 ID 목록
     * @return 컨텐츠 ID 기준 라이프사이클 키 맵
     */
    @Transactional(readOnly = true)
    public Map<Integer, String> getLifecycleMap(final ContentType contentType, final List<Integer> refIds) {
        if (contentType == null || refIds == null || refIds.isEmpty()) return Map.of();
        return repository.findAllByRefContentTypeAndRefIdIn(contentType.key, refIds).stream()
                .filter(lifecycle -> lifecycle.getRefId() != null && lifecycle.getLifecycleKey() != null)
                .collect(Collectors.toMap(
                        LifecycleEntity::getRefId,
                        LifecycleEntity::getLifecycleKey,
                        (left, right) -> right,
                        LinkedHashMap::new
                ));
    }

    /**
     * Keep 목록·상세에 필요한 현재 상태·완료 시각·상태 변경 시각을 한 번의 일괄 조회로 반환한다.
     *
     * @param refIds 조회할 Keep ID 목록
     * @return Keep ID별 라이프사이클 조합 객체. 행 부재는 호출자가 OPEN으로 표시한다.
     */
    @Transactional(readOnly = true)
    public Map<Integer, LifecycleCmpstn> getKeepLifecycleMap(final List<Integer> refIds) {
        if (refIds == null || refIds.isEmpty()) return Map.of();
        return repository.findAllByRefContentTypeAndRefIdIn(ContentType.PROSPECTIVE_KEEP.key, refIds).stream()
                .filter(lifecycle -> lifecycle.getRefId() != null && lifecycle.getLifecycleKey() != null)
                .collect(Collectors.toMap(
                        LifecycleEntity::getRefId,
                        lifecycle -> {
                            final LifecycleCmpstn result = LifecycleCmpstn.of(normalize(lifecycle.getLifecycleKey()));
                            if (result.is(LifecycleKey.RESOLVED)) result.setResolvedAt(lifecycle.getResolvedAt());
                            result.setChangedAt(lifecycle.getChangedAt());
                            return result;
                        },
                        (left, right) -> right,
                        LinkedHashMap::new
                ));
    }
    /**
     * 비어 있거나 알 수 없는 라이프사이클 값을 화면 기본값인 {@code OPEN}으로 정규화한다.
     *
     * @param lifecycleKey 저장된 라이프사이클 키
     * @return 해석된 라이프사이클 키. 없으면 {@link LifecycleKey#OPEN}
     */
    public static LifecycleKey normalize(final String lifecycleKey) {
        final LifecycleKey key = LifecycleKey.getByKey(lifecycleKey);
        return key == null ? LifecycleKey.OPEN : key;
    }
}
