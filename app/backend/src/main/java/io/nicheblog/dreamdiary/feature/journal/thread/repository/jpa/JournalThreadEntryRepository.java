package io.nicheblog.dreamdiary.feature.journal.thread.repository.jpa;

import io.nicheblog.dreamdiary.feature.journal.thread.entity.JournalThreadEntryEntity;
import io.nicheblog.dreamdiary.feature.journal.thread.model.JournalThreadMembershipStatsProjection;
import io.nicheblog.dreamdiary.feature.journal.thread.model.JournalThreadMembershipTagProjection;
import io.nicheblog.dreamdiary.feature.journal.thread.model.JournalThreadPeriodSummaryProjection;
import io.nicheblog.dreamdiary.global.intrfc.repository.BaseStreamRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

/**
 * JournalThreadEntryRepository
 * <pre>
 *  저널 스레드-엔트리 소속 (JPA) Repository 인터페이스.
 *
 *  엔티티에 {@code @Where(deleted_at IS NULL)} 이 걸려 있어 일반 조회는 살아있는 소속만 본다.
 *  소프트 삭제된 행까지 봐야 하는 곳은 {@link #findAnyByPair} 처럼 nativeQuery 로 우회한다.
 * </pre>
 *
 * @author nichefish
 */
@Repository
public interface JournalThreadEntryRepository
        extends BaseStreamRepository<JournalThreadEntryEntity, Integer> {

    /**
     * 스레드의 소속 엔트리 목록.
     * <p>
     * 이 쿼리 순서는 소속 행 조회를 결정적으로 만들기 위한 것이며, 상세 표시 순서는 서비스가
     * 원본 엔트리의 일자·sortOrder·ID로 다시 정렬한다.
     *
     * @param threadId 스레드 ID
     * @param createdBy 등록자 계정명
     * @return 해당 스레드의 살아있는 소속 목록
     */
    @Query("SELECT te FROM JournalThreadEntryEntity te " +
            "WHERE te.threadId = :threadId " +
            "  AND te.createdBy = :createdBy " +
            "ORDER BY CASE WHEN te.sortOrder IS NULL THEN 1 ELSE 0 END, te.sortOrder ASC, te.createdAt ASC")
    List<JournalThreadEntryEntity> findAllByThread(
            final @Param("threadId") Integer threadId,
            final @Param("createdBy") String createdBy
    );

    /**
     * 엔트리가 속한 스레드 목록.
     * 한 엔트리가 여러 스레드에 속할 수 있으므로 List 로 돌려준다.
     *
     * @param entryId 엔트리 ID
     * @param createdBy 등록자 계정명
     * @return 해당 엔트리의 살아있는 소속 목록
     */
    List<JournalThreadEntryEntity> findAllByEntryIdAndCreatedByOrderByCreatedAtAsc(
            final Integer entryId,
            final String createdBy
    );

    /**
     * 여러 엔트리의 소속을 한 번에 조회한다. (목록 화면 N+1 방지)
     * <p>
     * 엔트리 목록을 그리는 화면은 각 엔트리가 어느 스레드에 속하는지 함께 표시한다.
     * 엔트리마다 단건 조회하면 화면 한 장에 N+1 요청이 나가므로, 일괄로 받아 메모리에서 묶는다.
     * 스레드 제목을 함께 쓰기 때문에 조인을 미리 걸어 가져온다.
     *
     * @param entryIds 대상 엔트리 ID 집합 (비어 있으면 호출하지 말 것)
     * @param createdBy 등록자 계정명
     * @return 해당 엔트리들의 살아있는 소속 목록
     */
    @Query("SELECT te FROM JournalThreadEntryEntity te " +
            "LEFT JOIN FETCH te.journalThread " +
            "WHERE te.entryId IN :entryIds " +
            "  AND te.createdBy = :createdBy " +
            "ORDER BY te.entryId ASC, te.createdAt ASC")
    List<JournalThreadEntryEntity> findAllByEntryIds(
            final @Param("entryIds") Collection<Integer> entryIds,
            final @Param("createdBy") String createdBy
    );

    /**
     * 여러 스레드의 소속을 한 번에 조회한다. (스레드 목록 N+1 방지)
     * <p>
     * 목록 화면은 페이지의 각 스레드에 소속 엔트리 태그 집계를 붙인다.
     * 스레드마다 단건 조회하면 N+1 이 되므로, 일괄로 받아 메모리에서 묶는다.
     *
     * @param threadIds 대상 스레드 ID 집합 (비어 있으면 호출하지 말 것)
     * @param createdBy 등록자 계정명
     * @return 해당 스레드들의 살아있는 소속 목록
     */
    @Query("SELECT te FROM JournalThreadEntryEntity te " +
            "WHERE te.threadId IN :threadIds " +
            "  AND te.createdBy = :createdBy " +
            "ORDER BY te.threadId ASC, te.createdAt ASC")
    List<JournalThreadEntryEntity> findAllByThreadIds(
            final @Param("threadIds") Collection<Integer> threadIds,
            final @Param("createdBy") String createdBy
    );

    /**
     * 주간 화면에 표시할 기간별 스레드 집계를 조회한다.
     * <p>
     * 현재 사용자 소유의 활성 소속·스레드·엔트리만 포함한다. 일자 목록의 키워드·챕터·
     * 일기/꿈 표시 필터는 적용하지 않아 태그클라우드와 같은 기간 전체 요약을 유지한다.
     *
     * @param createdBy 현재 사용자 계정명
     * @param weekStartDt 조회할 주의 시작일
     * @return 스레드별 기간 내 엔트리 수와 최초 등장일
     */
    @Query("SELECT te.threadId AS threadId, " +
            "       thread.title AS title, " +
            "       prefix.id AS prefixId, " +
            "       prefix.name AS prefixName, " +
            "       prefix.textClass AS prefixTextClass, " +
            "       prefix.activeYn AS prefixActiveYn, " +
            "       COUNT(DISTINCT te.entryId) AS entryCount, " +
            "       MIN(day.journalDate) AS firstEntryDate " +
            "FROM JournalThreadEntryEntity te " +
            "JOIN JournalThreadEntity thread ON thread.id = te.threadId AND thread.deletedAt IS NULL " +
            "LEFT JOIN PrefixContentEntity prefixContent " +
            "  ON prefixContent.refId = te.threadId " +
            " AND prefixContent.refContentType = 'JOURNAL_THREAD' " +
            "LEFT JOIN prefixContent.prefix prefix " +
            "JOIN JournalEntryEntity entry ON entry.id = te.entryId AND entry.deletedAt IS NULL " +
            "JOIN JournalChapterEntity chapter ON chapter.id = entry.journalChapterId AND chapter.deletedAt IS NULL " +
            "JOIN JournalDayEntity day ON day.id = chapter.journalDayId AND day.deletedAt IS NULL " +
            "WHERE te.createdBy = :createdBy " +
            "  AND thread.createdBy = :createdBy " +
            "  AND day.weekStartDt = :weekStartDt " +
            "GROUP BY te.threadId, thread.title, prefix.id, prefix.name, prefix.textClass, prefix.activeYn")
    List<JournalThreadPeriodSummaryProjection> findPeriodSummaryByWeekStartDt(
            final @Param("createdBy") String createdBy,
            final @Param("weekStartDt") LocalDate weekStartDt
    );

    /**
     * 월간 화면에 표시할 기간별 스레드 집계를 조회한다.
     *
     * @param createdBy 현재 사용자 계정명
     * @param yy 조회 연도
     * @param mnth 조회 월(1~12)
     * @return 스레드별 기간 내 엔트리 수와 최초 등장일
     * @see #findPeriodSummaryByWeekStartDt(String, LocalDate)
     */
    @Query("SELECT te.threadId AS threadId, " +
            "       thread.title AS title, " +
            "       prefix.id AS prefixId, " +
            "       prefix.name AS prefixName, " +
            "       prefix.textClass AS prefixTextClass, " +
            "       prefix.activeYn AS prefixActiveYn, " +
            "       COUNT(DISTINCT te.entryId) AS entryCount, " +
            "       MIN(day.journalDate) AS firstEntryDate " +
            "FROM JournalThreadEntryEntity te " +
            "JOIN JournalThreadEntity thread ON thread.id = te.threadId AND thread.deletedAt IS NULL " +
            "LEFT JOIN PrefixContentEntity prefixContent " +
            "  ON prefixContent.refId = te.threadId " +
            " AND prefixContent.refContentType = 'JOURNAL_THREAD' " +
            "LEFT JOIN prefixContent.prefix prefix " +
            "JOIN JournalEntryEntity entry ON entry.id = te.entryId AND entry.deletedAt IS NULL " +
            "JOIN JournalChapterEntity chapter ON chapter.id = entry.journalChapterId AND chapter.deletedAt IS NULL " +
            "JOIN JournalDayEntity day ON day.id = chapter.journalDayId AND day.deletedAt IS NULL " +
            "WHERE te.createdBy = :createdBy " +
            "  AND thread.createdBy = :createdBy " +
            "  AND day.yy = :yy " +
            "  AND day.mnth = :mnth " +
            "GROUP BY te.threadId, thread.title, prefix.id, prefix.name, prefix.textClass, prefix.activeYn")
    List<JournalThreadPeriodSummaryProjection> findPeriodSummaryByMonth(
            final @Param("createdBy") String createdBy,
            final @Param("yy") Integer yy,
            final @Param("mnth") Integer mnth
    );

    /**
     * 일간 화면에 표시할 하루치 스레드 집계를 조회한다.
     * <p>
     * 월간·주간과 동일하게 현재 사용자 소유의 활성 소속·스레드·엔트리만 포함하며,
     * 일자 목록의 키워드·챕터·일기/꿈 표시 필터는 적용하지 않아 태그클라우드와 같은 하루 전체 요약을 유지한다.
     *
     * @param createdBy 현재 사용자 계정명
     * @param journalDate 조회할 일자
     * @return 스레드별 그날 엔트리 수와 최초 등장일
     * @see #findPeriodSummaryByMonth(String, Integer, Integer)
     */
    @Query("SELECT te.threadId AS threadId, " +
            "       thread.title AS title, " +
            "       prefix.id AS prefixId, " +
            "       prefix.name AS prefixName, " +
            "       prefix.textClass AS prefixTextClass, " +
            "       prefix.activeYn AS prefixActiveYn, " +
            "       COUNT(DISTINCT te.entryId) AS entryCount, " +
            "       MIN(day.journalDate) AS firstEntryDate " +
            "FROM JournalThreadEntryEntity te " +
            "JOIN JournalThreadEntity thread ON thread.id = te.threadId AND thread.deletedAt IS NULL " +
            "LEFT JOIN PrefixContentEntity prefixContent " +
            "  ON prefixContent.refId = te.threadId " +
            " AND prefixContent.refContentType = 'JOURNAL_THREAD' " +
            "LEFT JOIN prefixContent.prefix prefix " +
            "JOIN JournalEntryEntity entry ON entry.id = te.entryId AND entry.deletedAt IS NULL " +
            "JOIN JournalChapterEntity chapter ON chapter.id = entry.journalChapterId AND chapter.deletedAt IS NULL " +
            "JOIN JournalDayEntity day ON day.id = chapter.journalDayId AND day.deletedAt IS NULL " +
            "WHERE te.createdBy = :createdBy " +
            "  AND thread.createdBy = :createdBy " +
            "  AND day.journalDate = :journalDate " +
            "GROUP BY te.threadId, thread.title, prefix.id, prefix.name, prefix.textClass, prefix.activeYn")
    List<JournalThreadPeriodSummaryProjection> findPeriodSummaryByStdrdDt(
            final @Param("createdBy") String createdBy,
            final @Param("journalDate") LocalDate journalDate
    );

    /**
     * 연간 결산 화면에 표시할 기간별 스레드 집계를 조회한다.
     *
     * @param createdBy 현재 사용자 계정명
     * @param yy 조회 연도
     * @return 스레드별 기간 내 엔트리 수와 최초 등장일
     * @see #findPeriodSummaryByMonth(String, Integer, Integer)
     */
    @Query("SELECT te.threadId AS threadId, " +
            "       thread.title AS title, " +
            "       prefix.id AS prefixId, " +
            "       prefix.name AS prefixName, " +
            "       prefix.textClass AS prefixTextClass, " +
            "       prefix.activeYn AS prefixActiveYn, " +
            "       COUNT(DISTINCT te.entryId) AS entryCount, " +
            "       MIN(day.journalDate) AS firstEntryDate " +
            "FROM JournalThreadEntryEntity te " +
            "JOIN JournalThreadEntity thread ON thread.id = te.threadId AND thread.deletedAt IS NULL " +
            "LEFT JOIN PrefixContentEntity prefixContent " +
            "  ON prefixContent.refId = te.threadId " +
            " AND prefixContent.refContentType = 'JOURNAL_THREAD' " +
            "LEFT JOIN prefixContent.prefix prefix " +
            "JOIN JournalEntryEntity entry ON entry.id = te.entryId AND entry.deletedAt IS NULL " +
            "JOIN JournalChapterEntity chapter ON chapter.id = entry.journalChapterId AND chapter.deletedAt IS NULL " +
            "JOIN JournalDayEntity day ON day.id = chapter.journalDayId AND day.deletedAt IS NULL " +
            "WHERE te.createdBy = :createdBy " +
            "  AND thread.createdBy = :createdBy " +
            "  AND day.yy = :yy " +
            "GROUP BY te.threadId, thread.title, prefix.id, prefix.name, prefix.textClass, prefix.activeYn")
    List<JournalThreadPeriodSummaryProjection> findPeriodSummaryByYear(
            final @Param("createdBy") String createdBy,
            final @Param("yy") Integer yy
    );


    /**
     * 스레드 목록 enrich 용 소속 수·기간 집계.
     * <p>
     * 엔트리 풀 DTO 로드 없이 활성 소속 수와 기준일 min/max 만 조회한다.
     * 소프트 삭제된 소속은 루트의 {@code @Where}로, 엔트리·챕터·일자는 각 조인의
     * {@code deletedAt IS NULL} 조건으로 제외한다. 연관 엔티티의 로딩 필터에 집계를 위임하지 않는다.
     * </p>
     *
     * @param threadIds 대상 스레드 ID 집합
     * @param createdBy 등록자 계정명
     * @return 스레드별 소속 집계. 소속이 없는 스레드는 결과에 없다.
     */
    @Query("SELECT te.threadId AS threadId, " +
            "       COUNT(DISTINCT te.entryId) AS membershipCount, " +
            "       MIN(day.journalDate) AS firstEntryDate, " +
            "       MAX(day.journalDate) AS lastEntryDate " +
            "FROM JournalThreadEntryEntity te " +
            "JOIN JournalEntryEntity entry ON entry.id = te.entryId AND entry.deletedAt IS NULL " +
            "JOIN JournalChapterEntity chapter ON chapter.id = entry.journalChapterId AND chapter.deletedAt IS NULL " +
            "JOIN JournalDayEntity day ON day.id = chapter.journalDayId AND day.deletedAt IS NULL " +
            "WHERE te.threadId IN :threadIds " +
            "  AND te.createdBy = :createdBy " +
            "GROUP BY te.threadId")
    List<JournalThreadMembershipStatsProjection> findMembershipStatsByThreadIds(
            final @Param("threadIds") Collection<Integer> threadIds,
            final @Param("createdBy") String createdBy
    );

    /**
     * 스레드 목록 enrich 용 소속 엔트리 태그 합집합 원천.
     * <p>
     * 동일 tagId 가 여러 엔트리에 있으면 행이 중복될 수 있다. 서비스가 tagId 기준 중복을 제거한다.
     * 원본 엔트리·챕터·일자의 활성 범위는 소속 수·기간 집계와 동일하다.
     * </p>
     *
     * @param threadIds 대상 스레드 ID 집합
     * @param createdBy 등록자 계정명
     * @return 스레드·태그 행 목록
     */
    @Query("SELECT te.threadId AS threadId, " +
            "       tc.tagId AS tagId, " +
            "       tag.name AS name, " +
            "       tagCategory.name AS ctgr " +
            "FROM JournalThreadEntryEntity te " +
            "JOIN JournalEntryEntity entry ON entry.id = te.entryId AND entry.deletedAt IS NULL " +
            "JOIN JournalChapterEntity chapter ON chapter.id = entry.journalChapterId AND chapter.deletedAt IS NULL " +
            "JOIN JournalDayEntity day ON day.id = chapter.journalDayId AND day.deletedAt IS NULL " +
            "JOIN TagContentEntity tc " +
            "  ON tc.refId = entry.id " +
            " AND tc.refContentType = entry.contentType " +
            "JOIN tc.tag tag " +
            "LEFT JOIN tag.tagCategory tagCategory " +
            "WHERE te.threadId IN :threadIds " +
            "  AND te.createdBy = :createdBy " +
            "ORDER BY te.threadId ASC, tag.name ASC, tc.tagId ASC")
    List<JournalThreadMembershipTagProjection> findMembershipTagsByThreadIds(
            final @Param("threadIds") Collection<Integer> threadIds,
            final @Param("createdBy") String createdBy
    );

    /**
     * 소속 행을 소프트 삭제 여부와 무관하게 조회한다.
     * <p>
     * UNIQUE KEY {@code uk_journal_thread_entry (thread_id, entry_id, created_by)} 는 deleted_at 을
     * 포함하지 않는다. 따라서 한 번 해제(소프트 삭제)한 소속을 다시 등록하면 INSERT 가 UNIQUE 제약에
     * 걸린다. 등록 경로는 이 메서드로 기존 행을 먼저 찾아 되살리고, 없을 때만 INSERT 한다.
     *
     * @param threadId 스레드 ID
     * @param entryId 엔트리 ID
     * @param createdBy 등록자 계정명
     * @return 소프트 삭제된 행을 포함한 기존 소속 (없으면 empty)
     */
    @Query(value = "SELECT * " +
            "FROM journal_thread_entry te " +
            "WHERE te.thread_id = :threadId " +
            "  AND te.entry_id = :entryId " +
            "  AND te.created_by = :createdBy " +
            "LIMIT 1", nativeQuery = true)
    Optional<JournalThreadEntryEntity> findAnyByPair(
            final @Param("threadId") Integer threadId,
            final @Param("entryId") Integer entryId,
            final @Param("createdBy") String createdBy
    );

    /**
     * 소프트 삭제된 소속을 되살린다. (등록 경로 전용)
     *
     * @param id 소속 ID
     * @return 갱신된 행 수
     */
    @Modifying
    @Query(value = "UPDATE journal_thread_entry " +
            "SET deleted_at = NULL " +
            "WHERE id = :id", nativeQuery = true)
    int reviveById(final @Param("id") Integer id);

    /**
     * 스레드의 소속을 일괄 소프트 삭제한다. (스레드 삭제 시 정리용)
     *
     * @param threadId 스레드 ID
     * @param createdBy 등록자 계정명
     * @return 갱신된 행 수
     */
    @Modifying
    @Query("UPDATE JournalThreadEntryEntity te " +
            "SET te.deletedAt = CURRENT_TIMESTAMP " +
            "WHERE te.threadId = :threadId " +
            "  AND te.createdBy = :createdBy")
    int softDeleteAllByThread(
            final @Param("threadId") Integer threadId,
            final @Param("createdBy") String createdBy
    );
}
