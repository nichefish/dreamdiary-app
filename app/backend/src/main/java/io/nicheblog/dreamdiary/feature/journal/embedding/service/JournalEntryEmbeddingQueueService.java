package io.nicheblog.dreamdiary.feature.journal.embedding.service;

import io.nicheblog.dreamdiary.feature.journal.chapter.entity.JournalChapterEntity;
import io.nicheblog.dreamdiary.feature.journal.chapter.repository.jpa.JournalChapterRepository;
import io.nicheblog.dreamdiary.feature.journal.day.entity.JournalDaySmpEntity;
import io.nicheblog.dreamdiary.feature.journal.embedding.entity.JournalEntryEmbeddingEntity;
import io.nicheblog.dreamdiary.feature.journal.embedding.model.JournalEntryEmbeddingStatsDto;
import io.nicheblog.dreamdiary.feature.journal.embedding.model.JournalEntryEmbeddingSyncResultDto;
import io.nicheblog.dreamdiary.feature.journal.embedding.repository.jpa.JournalEntryEmbeddingRepository;
import io.nicheblog.dreamdiary.feature.journal.entry.entity.JournalEntryEntity;
import io.nicheblog.dreamdiary.feature.journal.entry.repository.jpa.JournalEntryRepository;
import lombok.Getter;
import lombok.RequiredArgsConstructor;
import lombok.extern.log4j.Log4j2;
import org.apache.commons.lang3.StringUtils;
import org.hibernate.Hibernate;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.math.BigDecimal;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import io.nicheblog.dreamdiary.feature.journal.setting.service.JournalSettingService;
import java.util.Objects;
import java.util.Set;
import java.util.function.IntConsumer;
import java.util.stream.Collectors;

/**
 * 저널 엔트리 임베딩 작업 큐의 상태 전이를 담당하는 서비스입니다.
 *
 * <p>대기 작업 선점, 오래된 처리 중 작업 재대기, 성공/실패/스킵 마킹,
 * 관리자 진행률 집계를 한곳에서 처리한다.</p>
 */
@Service
@RequiredArgsConstructor
@Log4j2
public class JournalEntryEmbeddingQueueService {

    public static final String STATUS_PENDING = "PENDING";
    public static final String STATUS_PROCESSING = "PROCESSING";
    public static final String STATUS_EMBEDDED = "EMBEDDED";
    public static final String STATUS_FAILED = "FAILED";
    public static final String STATUS_SKIPPED = "SKIPPED";

    private static final int MIN_BATCH_SIZE = 1;
    private static final int MAX_BATCH_SIZE = 100;
    private static final int ERROR_MESSAGE_LIMIT = 4000;
    /** 전수 sync 진행 하트비트·flush 간격. prefix/state {@code @BatchSize}와 맞춘다. */
    private static final int SYNC_PROGRESS_INTERVAL = 50;

    @Getter
    private final JournalEntryEmbeddingRepository repository;
    private final JournalEntryEmbeddingSearchService searchService;
    private final JournalEntryRepository journalEntryRepository;
    private final JournalChapterRepository journalChapterRepository;
    private final JournalSettingService journalSettingService;
    private final JournalEntryEmbeddingDocumentBuilder documentBuilder;

    private enum SyncAction {
        CREATED,
        REQUEUED,
        UNCHANGED,
        SKIPPED
    }

    /**
     * 원본 저널 엔트리 ID를 기준으로 임베딩 작업을 생성하거나 갱신한다.
     *
     * @param journalEntryId 원본 저널 엔트리 ID
     * @throws Exception 임베딩 작업 구성 중 예외가 발생한 경우
     */
    @Transactional
    public void queueForEntryId(final Integer journalEntryId) throws Exception {
        if (journalEntryId == null) return;

        if (!journalSettingService.isAiEnabled()) {
            log.debug("Journal entry embedding queue skipped. reason=aiDisabled, entryId={}", journalEntryId);
            return;
        }

        final JournalEntryEntity entry = journalEntryRepository.findById(journalEntryId).orElse(null);
        if (entry == null) {
            removeByJournalEntryId(journalEntryId);
            return;
        }

        queueForEntry(entry);
    }

    /**
     * 원본 저널 엔트리 내용을 기반으로 임베딩 작업 row를 upsert한다.
     *
     * <p>본문 해시가 같고 이미 벡터가 있으면 벡터를 재생성하지 않고 메타데이터만 최신화한다.
     * 본문이 바뀌었거나 아직 완료되지 않은 작업이면 {@code PENDING} 상태로 되돌린다.</p>
     *
     * @param entry 원본 저널 엔트리 엔티티
     * @throws Exception payload JSON 또는 해시 생성 중 예외가 발생한 경우
     */
    private SyncAction queueForEntry(final JournalEntryEntity entry) throws Exception {
        if (entry == null || entry.getId() == null) return SyncAction.UNCHANGED;

        final JournalChapterEntity chapter = entry.getJournalChapterId() == null
                ? null
                : journalChapterRepository.findById(entry.getJournalChapterId()).orElse(null);
        final SyncAction action = upsertEmbeddingForEntry(
                entry,
                chapter,
                repository.findFirstByJournalEntryId(entry.getId()).orElse(null)
        );
        repository.flush();
        return action;
    }

    /**
     * 원본 엔트리와 미리 조회한 챕터·임베딩 행으로 큐 row를 upsert한다.
     *
     * <p>단건 적재는 조회 후 즉시 flush하고, 전수 sync는 호출측에서 간격을 두고 flush한다.</p>
     *
     * @param entry 원본 저널 엔트리
     * @param chapter 소속 챕터. 없으면 {@code null}
     * @param existing 기존 임베딩 행. 없으면 {@code null}
     * @return 동기화 액션
     * @throws Exception payload JSON 또는 해시 생성 중 예외가 발생한 경우
     */
    private SyncAction upsertEmbeddingForEntry(
            final JournalEntryEntity entry,
            final JournalChapterEntity chapter,
            final JournalEntryEmbeddingEntity existing
    ) throws Exception {
        final JournalDaySmpEntity journalDay = chapter == null ? null : chapter.getJournalDay();
        final JournalEntryEmbeddingDocumentBuilder.Document document = documentBuilder.build(entry, chapter);
        final String contentKind = document.contentKind();
        final BigDecimal retrievalWeight = document.retrievalWeight();
        final String embeddingText = document.embeddingText();
        final String contentHash = document.contentHash();
        final String payloadJson = document.payloadJson();
        final boolean hasEmbeddableContent = document.hasEmbeddableContent();

        final boolean exists = existing != null;
        final JournalEntryEmbeddingEntity entity = exists
                ? existing
                : JournalEntryEmbeddingEntity.builder()
                .journalEntryId(entry.getId())
                .build();
        final boolean hasReusableVector = Objects.equals(entity.getContentHash(), contentHash)
                && STATUS_EMBEDDED.equals(entity.getEmbeddingStatus())
                && StringUtils.isNotBlank(entity.getEmbeddingVectorJson());

        entity.setJournalEntryId(entry.getId());
        entity.setContentType(entry.getContentType());
        entity.setContentKind(contentKind);
        entity.setJournalDate(journalDay == null ? null : journalDay.getJournalDate());
        entity.setJournalDatePrecision(journalDay == null || journalDay.getJournalDatePrecision() == null ? null : journalDay.getJournalDatePrecision().name());
        entity.setRetrievalWeight(retrievalWeight);
        entity.setEmbeddingText(embeddingText);
        entity.setEmbeddingPayloadJson(payloadJson);
        entity.setContentHash(contentHash);

        if (!hasEmbeddableContent) {
            entity.setEmbeddingStatus(STATUS_SKIPPED);
            entity.setEmbeddingModel(null);
            entity.setEmbeddingVectorJson(null);
            entity.setEmbeddedAt(null);
            entity.setErrorMessage("no embeddable title, content, tag, chapter, or dreamer context");
            repository.save(entity);
            return SyncAction.SKIPPED;
        } else if (!hasReusableVector) {
            entity.setEmbeddingStatus(STATUS_PENDING);
            entity.setEmbeddingModel(null);
            entity.setEmbeddingVectorJson(null);
            entity.setEmbeddedAt(null);
            entity.setErrorMessage(null);
            repository.save(entity);
            return exists ? SyncAction.REQUEUED : SyncAction.CREATED;
        } else {
            entity.setErrorMessage(null);
            repository.save(entity);
            return SyncAction.UNCHANGED;
        }
    }

    /**
     * 원본 저널 엔트리가 삭제되었을 때 활성 임베딩 작업을 검색 대상에서 제거한다.
     *
     * @param journalEntryId 원본 저널 엔트리 ID
     */
    @Transactional
    public void removeByJournalEntryId(final Integer journalEntryId) {
        if (journalEntryId == null) return;

        repository.findFirstByJournalEntryId(journalEntryId)
                .ifPresent(repository::delete);
        searchService.removeEntry(journalEntryId);
    }

    /**
     * 현재 활성 저널 엔트리를 기준으로 임베딩 작업 테이블을 재동기화한다.
     *
     * <p>누락된 임베딩 작업은 생성하고, 원본이 사라진 활성 임베딩 작업은 제거하며,
     * 본문 해시가 달라진 작업은 다시 {@code PENDING} 상태로 돌린다.
     * 챕터와 기존 임베딩 행은 배치 조회하고, 진행 하트비트는 {@link #SYNC_PROGRESS_INTERVAL}건마다 갱신한다.</p>
     *
     * @return 동기화 처리 결과
     * @throws Exception 임베딩 작업 구성 중 예외가 발생한 경우
     */
    @Transactional
    public JournalEntryEmbeddingSyncResultDto syncWithJournalEntries() throws Exception {
        return syncWithJournalEntries(null);
    }

    @Transactional
    public JournalEntryEmbeddingSyncResultDto syncWithJournalEntries(final IntConsumer progressConsumer) throws Exception {
        final List<JournalEntryEntity> entryList = journalEntryRepository.findAll();
        final List<JournalEntryEmbeddingEntity> embeddingListBefore = repository.findAll();
        if (progressConsumer != null) {
            progressConsumer.accept(0);
        }
        final Set<Integer> activeEntryIdSet = entryList.stream()
                .map(JournalEntryEntity::getId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());

        long removed = 0L;
        for (final JournalEntryEmbeddingEntity embedding : embeddingListBefore) {
            if (!activeEntryIdSet.contains(embedding.getJournalEntryId())) {
                repository.delete(embedding);
                removed++;
            }
        }
        repository.flush();

        final Map<Integer, JournalChapterEntity> chapterById = loadChaptersForSync(entryList);
        final Map<Integer, JournalEntryEmbeddingEntity> embeddingByEntryId = embeddingListBefore.stream()
                .filter(embedding -> embedding.getJournalEntryId() != null)
                .collect(Collectors.toMap(
                        JournalEntryEmbeddingEntity::getJournalEntryId,
                        embedding -> embedding,
                        (left, right) -> left
                ));

        long created = 0L;
        long requeued = 0L;
        long unchanged = 0L;
        long skipped = 0L;
        int processed = 0;
        final int total = entryList.size();
        for (final JournalEntryEntity entry : entryList) {
            if (entry == null || entry.getId() == null) {
                continue;
            }
            final JournalChapterEntity chapter = entry.getJournalChapterId() == null
                    ? null
                    : chapterById.get(entry.getJournalChapterId());
            final SyncAction action = upsertEmbeddingForEntry(
                    entry,
                    chapter,
                    embeddingByEntryId.get(entry.getId())
            );
            switch (action) {
                case CREATED -> created++;
                case REQUEUED -> requeued++;
                case SKIPPED -> skipped++;
                case UNCHANGED -> unchanged++;
                default -> unchanged++;
            }
            processed++;
            if (progressConsumer != null && shouldReportSyncProgress(processed, total)) {
                repository.flush();
                progressConsumer.accept(processed);
            }
        }
        repository.flush();

        return JournalEntryEmbeddingSyncResultDto.builder()
                .activeEntryCount(entryList.size())
                .activeEmbeddingCountBefore(embeddingListBefore.size())
                .created(created)
                .requeued(requeued)
                .unchanged(unchanged)
                .skipped(skipped)
                .removed(removed)
                .activeEmbeddingCountAfter(repository.count())
                .build();
    }

    @Transactional(readOnly = true)
    public long countJournalEntriesForSync() {
        return journalEntryRepository.count();
    }

    /**
     * 전수 sync에 필요한 챕터를 한 번에 조회하고 prefix/state 컬렉션을 배치 초기화한다.
     *
     * @param entryList 동기화 대상 엔트리
     * @return 챕터 ID를 키로 한 챕터 맵
     */
    private Map<Integer, JournalChapterEntity> loadChaptersForSync(final List<JournalEntryEntity> entryList) {
        final Set<Integer> chapterIdSet = entryList.stream()
                .map(JournalEntryEntity::getJournalChapterId)
                .filter(Objects::nonNull)
                .collect(Collectors.toCollection(LinkedHashSet::new));
        if (chapterIdSet.isEmpty()) {
            return Map.of();
        }

        final List<JournalChapterEntity> chapterList = journalChapterRepository.findAllById(chapterIdSet);
        initializeChapterEmbeds(chapterList);
        return chapterList.stream()
                .filter(chapter -> chapter.getId() != null)
                .collect(Collectors.toMap(
                        JournalChapterEntity::getId,
                        chapter -> chapter,
                        (left, right) -> left
                ));
    }

    /**
     * 챕터 prefix/state 지연 컬렉션을 초기화해 {@code @BatchSize} IN 조회가 묶이게 한다.
     *
     * @param chapterList 배치 조회한 챕터
     */
    private void initializeChapterEmbeds(final List<JournalChapterEntity> chapterList) {
        for (final JournalChapterEntity chapter : chapterList) {
            if (chapter.getPrefix() != null) {
                Hibernate.initialize(chapter.getPrefix().getList());
            }
            if (chapter.getState() != null) {
                Hibernate.initialize(chapter.getState().getList());
            }
        }
    }

    /**
     * 전수 sync 진행 하트비트를 남길 시점인지 판단한다.
     *
     * @param processed 처리한 엔트리 수
     * @param total 전체 엔트리 수
     * @return 하트비트를 남기면 {@code true}
     */
    static boolean shouldReportSyncProgress(final int processed, final int total) {
        if (processed <= 0 || total <= 0) {
            return false;
        }
        if (processed >= total) {
            return true;
        }
        return processed % SYNC_PROGRESS_INTERVAL == 0;
    }


    /**
     * 대기 중인 작업을 배치 크기만큼 선점하고 처리 중 상태로 변경한다.
     *
     * @param batchSize 선점할 최대 작업 개수
     * @return 처리 중 상태로 변경된 임베딩 작업 목록
     */
    @Transactional
    public List<JournalEntryEmbeddingEntity> claimPendingBatch(final Integer batchSize) {
        final int normalizedBatchSize = normalizeBatchSize(batchSize);
        final List<JournalEntryEmbeddingEntity> entityList = repository.findAndLockPendingBatch(normalizedBatchSize);

        entityList.forEach(entity -> {
            entity.setEmbeddingStatus(STATUS_PROCESSING);
            entity.setErrorMessage(null);
        });
        repository.saveAll(entityList);
        repository.flush();

        return entityList;
    }

    /**
     * 일정 시간 이상 처리 중 상태에 머문 작업을 다시 대기 상태로 되돌린다.
     *
     * @param staleBefore 오래된 처리 중 작업으로 판단할 기준 시각
     * @param batchSize 한 번에 재대기시킬 최대 작업 개수
     * @return 재대기 처리한 작업 건수
     */
    @Transactional
    public int requeueStaleProcessing(final LocalDateTime staleBefore, final Integer batchSize) {
        final int normalizedBatchSize = normalizeBatchSize(batchSize);
        final List<JournalEntryEmbeddingEntity> entityList =
                repository.findAllByEmbeddingStatusAndUpdatedAtBeforeOrderByUpdatedAtAscIdAsc(
                        STATUS_PROCESSING,
                        staleBefore,
                        PageRequest.of(0, normalizedBatchSize)
                );

        entityList.forEach(entity -> {
            entity.setEmbeddingStatus(STATUS_PENDING);
            entity.setErrorMessage("Requeued stale PROCESSING row.");
        });
        repository.saveAll(entityList);

        if (!entityList.isEmpty()) {
            log.info("Requeued {} stale journal entry embedding rows.", entityList.size());
        }

        return entityList.size();
    }

    /**
     * 임베딩 벡터 생성에 성공한 작업을 완료 상태로 마킹한다.
     *
     * @param id 임베딩 작업 ID
     * @param expectedContentHash 워커가 벡터화한 시점의 본문 해시
     * @param embeddingModel 벡터 생성에 사용한 모델명
     * @param embeddingVectorJson 생성된 벡터 JSON 배열 문자열
     */
    @Transactional
    public void markEmbedded(final Integer id, final String expectedContentHash, final String embeddingModel, final String embeddingVectorJson) {
        repository.findById(id).ifPresent(entity -> {
            if (!Objects.equals(entity.getContentHash(), expectedContentHash)) {
                log.info("Skip stale embedding result. id={}, expectedHash={}, currentHash={}", id, expectedContentHash, entity.getContentHash());
                return;
            }
            entity.setEmbeddingStatus(STATUS_EMBEDDED);
            entity.setEmbeddingModel(embeddingModel);
            entity.setEmbeddingVectorJson(embeddingVectorJson);
            entity.setEmbeddedAt(LocalDateTime.now());
            entity.setErrorMessage(null);
        });
    }

    /**
     * 처리 중 예외가 발생한 임베딩 작업을 실패 상태로 마킹한다.
     *
     * @param id 임베딩 작업 ID
     * @param exception 실패 원인이 된 예외
     */
    @Transactional
    public void markFailed(final Integer id, final Exception exception) {
        repository.findById(id).ifPresent(entity -> {
            entity.setEmbeddingStatus(STATUS_FAILED);
            entity.setErrorMessage(toErrorMessage(exception));
        });
    }

    /**
     * 지정한 작업들을 다시 대기 상태로 되돌린다.
     *
     * @param idList 재대기시킬 임베딩 작업 ID 목록
     * @param reason 재대기 사유
     */
    @Transactional
    public void requeueByIds(final List<Integer> idList, final String reason) {
        if (idList == null || idList.isEmpty()) return;

        final List<JournalEntryEmbeddingEntity> entityList = repository.findAllById(idList);
        entityList.forEach(entity -> {
            entity.setEmbeddingStatus(STATUS_PENDING);
            entity.setErrorMessage(StringUtils.abbreviate(reason, ERROR_MESSAGE_LIMIT));
        });
    }

    /**
     * 임베딩할 수 없는 작업을 스킵 상태로 마킹한다.
     *
     * @param id 임베딩 작업 ID
     * @param reason 스킵 사유
     */
    @Transactional
    public void markSkipped(final Integer id, final String reason) {
        repository.findById(id).ifPresent(entity -> {
            entity.setEmbeddingStatus(STATUS_SKIPPED);
            entity.setErrorMessage(StringUtils.abbreviate(reason, ERROR_MESSAGE_LIMIT));
        });
    }

    /**
     * 대기 중인 임베딩 작업 건수를 조회한다.
     *
     * @return 대기 중인 작업 건수
     */
    @Transactional(readOnly = true)
    public long countPending() {
        return repository.countByEmbeddingStatus(STATUS_PENDING);
    }

    /**
     * 관리자 화면에 표시할 임베딩 작업 통계를 집계한다.
     *
     * @return 임베딩 작업 상태별 건수와 진행률 DTO
     */
    @Transactional(readOnly = true)
    public JournalEntryEmbeddingStatsDto getStats() {
        final long activeEntryCount = journalEntryRepository.count();
        final long queueRows = repository.count();
        final long unqueuedEntries = Math.max(0L, activeEntryCount - queueRows);
        final long pending = repository.countByEmbeddingStatus(STATUS_PENDING);
        final long processing = repository.countByEmbeddingStatus(STATUS_PROCESSING);
        final long embedded = repository.countByEmbeddingStatus(STATUS_EMBEDDED);
        final long failed = repository.countByEmbeddingStatus(STATUS_FAILED);
        final long skipped = repository.countByEmbeddingStatus(STATUS_SKIPPED);
        final long remaining = unqueuedEntries + pending + processing + failed;
        final long completed = embedded + skipped + failed;

        return JournalEntryEmbeddingStatsDto.builder()
                .total(activeEntryCount)
                .queueRows(queueRows)
                .unqueuedEntries(unqueuedEntries)
                .pending(pending)
                .processing(processing)
                .embedded(embedded)
                .failed(failed)
                .skipped(skipped)
                .remaining(remaining)
                .completed(completed)
                .completionRate(toPercent(completed, activeEntryCount))
                .vectorizedRate(toPercent(embedded, activeEntryCount))
                .queueCompletionRate(toPercent(completed, queueRows))
                .build();
    }

    /**
     * FAILED 상태 임베딩 작업을 다시 PENDING으로 되돌립니다.
     *
     * @return 재대기 처리한 row 수
     */
    @Transactional
    public long requeueFailed() {
        final List<JournalEntryEmbeddingEntity> failedEntityList = repository.findAllByEmbeddingStatus(STATUS_FAILED);
        if (failedEntityList.isEmpty()) return 0L;

        failedEntityList.forEach(entity -> {
            entity.setEmbeddingStatus(STATUS_PENDING);
            entity.setErrorMessage(null);
        });
        repository.saveAll(failedEntityList);
        repository.flush();
        log.info("Requeued failed journal entry embedding rows. count={}", failedEntityList.size());
        return failedEntityList.size();
    }

    /**
     * 배치 크기를 허용 범위 안으로 보정한다.
     *
     * @param batchSize 요청된 배치 크기
     * @return 보정된 배치 크기
     */
    private int normalizeBatchSize(final Integer batchSize) {
        if (batchSize == null) return 20;
        return Math.max(MIN_BATCH_SIZE, Math.min(MAX_BATCH_SIZE, batchSize));
    }

    /**
     * 예외 메시지를 DB에 저장 가능한 길이로 축약한다.
     *
     * @param exception 실패 원인이 된 예외
     * @return 축약된 예외 메시지
     */
    private String toErrorMessage(final Exception exception) {
        if (exception == null) return null;
        final String message = exception.getMessage() == null ? exception.toString() : exception.getMessage();
        return StringUtils.abbreviate(message, ERROR_MESSAGE_LIMIT);
    }

    /**
     * 부분 건수를 전체 건수 기준 백분율로 변환한다.
     *
     * @param count 부분 건수
     * @param total 전체 건수
     * @return 소수점 둘째 자리까지 반올림한 백분율
     */
    private double toPercent(final long count, final long total) {
        if (total <= 0) return 0.0D;
        return Math.round(((double) count * 10000.0D) / (double) total) / 100.0D;
    }

}
