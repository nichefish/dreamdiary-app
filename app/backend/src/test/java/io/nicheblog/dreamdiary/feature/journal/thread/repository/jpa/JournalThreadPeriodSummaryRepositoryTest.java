package io.nicheblog.dreamdiary.feature.journal.thread.repository.jpa;

import io.nicheblog.dreamdiary.global.type.TextClass;
import io.nicheblog.dreamdiary.auth.security.config.TestAuditConfig;
import io.nicheblog.dreamdiary.feature.attachable._shared.entity.BaseAttachableKey;
import io.nicheblog.dreamdiary.feature.attachable.tag.entity.TagContentEntity;
import io.nicheblog.dreamdiary.feature.attachable.tag.entity.TagEntity;
import io.nicheblog.dreamdiary.feature.attachable.prefix.entity.PrefixContentEntity;
import io.nicheblog.dreamdiary.feature.attachable.prefix.entity.PrefixEntity;
import io.nicheblog.dreamdiary.feature.attachable.prefix.entity.PrefixScopeEntity;
import io.nicheblog.dreamdiary.feature.attachable.prefix.type.PrefixScopeType;
import io.nicheblog.dreamdiary.feature.journal.chapter.entity.JournalChapterEntity;
import io.nicheblog.dreamdiary.feature.journal.chapter.repository.jpa.JournalChapterRepository;
import io.nicheblog.dreamdiary.feature.journal.chapter.type.ChapterType;
import io.nicheblog.dreamdiary.feature.journal.day.entity.JournalDayEntity;
import io.nicheblog.dreamdiary.feature.journal.day.repository.jpa.JournalDayRepository;
import io.nicheblog.dreamdiary.feature.journal.entry.entity.JournalEntryEntity;
import io.nicheblog.dreamdiary.feature.journal.entry.repository.jpa.JournalEntryRepository;
import io.nicheblog.dreamdiary.feature.journal.thread.entity.JournalThreadEntity;
import io.nicheblog.dreamdiary.feature.journal.thread.entity.JournalThreadEntryEntity;
import io.nicheblog.dreamdiary.feature.journal.thread.model.JournalThreadPeriodSummaryProjection;
import io.nicheblog.dreamdiary.feature.user.account.entity.UserEntity;
import io.nicheblog.dreamdiary.feature.user.account.entity.UserStateEntity;
import io.nicheblog.dreamdiary.feature.user.account.repository.jpa.UserRepository;
import io.nicheblog.dreamdiary.global.TestConstant;
import io.nicheblog.dreamdiary.global.config.DataSourceConfig;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.boot.autoconfigure.ImportAutoConfiguration;
import org.springframework.boot.test.autoconfigure.jdbc.AutoConfigureTestDatabase;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.context.annotation.Import;
import org.springframework.data.domain.AuditorAware;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.test.context.ActiveProfiles;

import javax.annotation.Resource;
import javax.persistence.EntityManager;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertAll;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.when;

/**
 * 기간별 스레드 집계 repository 계약 검증.
 * <p>
 * 주·월 범위, 사용자 소유권, 스레드별 기간 내 엔트리 수와 최초 등장일을 실제 조인으로 확인한다.
 */
@DataJpaTest
@ActiveProfiles("test")
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@ImportAutoConfiguration(DataSourceConfig.class)
@Import(TestAuditConfig.class)
class JournalThreadPeriodSummaryRepositoryTest {

    private static final String FIXTURE_USERNAME = "period_summary_user";
    private static final String OTHER_USERNAME = "period_summary_other";
    private static final String FIXTURE_DELETION_THREAD_TITLE = "FIXTURE_DELETION_THREAD";
    private static final String FIXTURE_DELETION_TAG_NAME = "FIXTURE_DELETION_TAG";
    private static final LocalDate FIXTURE_DELETION_DATE = LocalDate.of(2026, 7, 6);
    private static final LocalDateTime FIXTURE_DELETED_AT = LocalDateTime.of(2026, 7, 7, 12, 0);

    private enum DeletedSource { ENTRY, CHAPTER, DAY, MEMBERSHIP }

    @Resource
    private JournalDayRepository journalDayRepository;
    @Resource
    private JournalChapterRepository journalChapterRepository;
    @Resource
    private JournalEntryRepository journalEntryRepository;
    @Resource
    private JournalThreadRepository journalThreadRepository;
    @Resource
    private JournalThreadEntryRepository journalThreadEntryRepository;
    @Resource
    private UserRepository userRepository;
    @Resource
    private EntityManager entityManager;

    @MockBean(name = "auditorRef")
    private AuditorAware<String> auditorRef;

    @BeforeEach
    void setUp() {
        useAuditor(FIXTURE_USERNAME);
    }

    /** 주간 집계는 같은 주의 엔트리만 세고 다른 사용자와 다른 주의 소속을 제외한다. */
    @Test
    void findPeriodSummaryByWeekStartDtAggregatesOnlyOwnedEntriesInWeek() {
        final LocalDate weekStartDt = LocalDate.of(2026, 7, 6);
        final JournalThreadEntity firstThread = saveThread("첫 번째 스레드", FIXTURE_USERNAME);
        final JournalThreadEntity secondThread = saveThread("두 번째 스레드", FIXTURE_USERNAME);
        final JournalThreadEntity otherThread = saveThread("다른 사용자 스레드", OTHER_USERNAME);
        final PrefixEntity firstPrefix = savePrefix(firstThread, "가상 말머리", TextClass.NOTI);

        final JournalEntryEntity firstEntry = saveEntry(LocalDate.of(2026, 7, 6), weekStartDt, FIXTURE_USERNAME);
        final JournalEntryEntity secondEntry = saveEntry(LocalDate.of(2026, 7, 8), weekStartDt, FIXTURE_USERNAME);
        final JournalEntryEntity outsideEntry = saveEntry(
                LocalDate.of(2026, 7, 13), LocalDate.of(2026, 7, 13), FIXTURE_USERNAME);
        final JournalEntryEntity otherEntry = saveEntry(LocalDate.of(2026, 7, 7), weekStartDt, OTHER_USERNAME);

        saveMembership(firstThread.getId(), firstEntry.getId(), FIXTURE_USERNAME);
        saveMembership(firstThread.getId(), secondEntry.getId(), FIXTURE_USERNAME);
        saveMembership(firstThread.getId(), outsideEntry.getId(), FIXTURE_USERNAME);
        saveMembership(secondThread.getId(), secondEntry.getId(), FIXTURE_USERNAME);
        saveMembership(otherThread.getId(), otherEntry.getId(), OTHER_USERNAME);
        journalThreadEntryRepository.flush();

        final Map<Integer, JournalThreadPeriodSummaryProjection> result =
                journalThreadEntryRepository.findPeriodSummaryByWeekStartDt(FIXTURE_USERNAME, weekStartDt)
                        .stream()
                        .collect(Collectors.toMap(
                                JournalThreadPeriodSummaryProjection::getThreadId,
                                Function.identity()
                        ));

        assertEquals(2, result.size());
        assertEquals(2L, result.get(firstThread.getId()).getEntryCount().longValue());
        assertEquals(LocalDate.of(2026, 7, 6), result.get(firstThread.getId()).getFirstEntryDate());
        assertEquals(firstPrefix.getId(), result.get(firstThread.getId()).getPrefixId());
        assertEquals("가상 말머리", result.get(firstThread.getId()).getPrefixName());
        assertEquals(TextClass.NOTI, result.get(firstThread.getId()).getPrefixTextClass());
        assertEquals("Y", result.get(firstThread.getId()).getPrefixActiveYn());
        assertEquals(1L, result.get(secondThread.getId()).getEntryCount().longValue());
        assertEquals(LocalDate.of(2026, 7, 8), result.get(secondThread.getId()).getFirstEntryDate());
        assertNull(result.get(secondThread.getId()).getPrefixId());
    }

    /** 월간 집계는 월 경계를 넘는 같은 스레드의 소속을 해당 월 건수에 포함하지 않는다. */
    @Test
    void findPeriodSummaryByMonthUsesRequestedMonthBoundary() {
        final JournalThreadEntity thread = saveThread("월간 경계 스레드", FIXTURE_USERNAME);
        final JournalEntryEntity julyEntry = saveEntry(
                LocalDate.of(2026, 7, 31), LocalDate.of(2026, 7, 27), FIXTURE_USERNAME);
        final JournalEntryEntity augustEntry = saveEntry(
                LocalDate.of(2026, 8, 1), LocalDate.of(2026, 7, 27), FIXTURE_USERNAME);
        saveMembership(thread.getId(), julyEntry.getId(), FIXTURE_USERNAME);
        saveMembership(thread.getId(), augustEntry.getId(), FIXTURE_USERNAME);
        journalThreadEntryRepository.flush();

        final List<JournalThreadPeriodSummaryProjection> result =
                journalThreadEntryRepository.findPeriodSummaryByMonth(FIXTURE_USERNAME, 2026, 7);

        assertEquals(1, result.size());
        assertEquals(thread.getId(), result.get(0).getThreadId());
        assertEquals(1L, result.get(0).getEntryCount().longValue());
        assertEquals(LocalDate.of(2026, 7, 31), result.get(0).getFirstEntryDate());
    }

    /** 일간 집계는 지정한 일자의 엔트리만 세고 다른 날·다른 사용자 소속을 제외한다. */
    @Test
    void findPeriodSummaryByStdrdDtAggregatesOnlyEntriesOnDate() {
        final LocalDate targetDate = LocalDate.of(2026, 7, 6);
        final JournalThreadEntity thread = saveThread("일간 스레드", FIXTURE_USERNAME);
        final JournalThreadEntity otherThread = saveThread("다른 사용자 일간 스레드", OTHER_USERNAME);

        final JournalEntryEntity firstOnDate = saveEntry(targetDate, targetDate, FIXTURE_USERNAME);
        final JournalEntryEntity secondOnDate = saveEntry(targetDate, targetDate, FIXTURE_USERNAME);
        final JournalEntryEntity otherDate = saveEntry(LocalDate.of(2026, 7, 7), targetDate, FIXTURE_USERNAME);
        final JournalEntryEntity otherUserSameDate = saveEntry(targetDate, targetDate, OTHER_USERNAME);

        saveMembership(thread.getId(), firstOnDate.getId(), FIXTURE_USERNAME);
        saveMembership(thread.getId(), secondOnDate.getId(), FIXTURE_USERNAME);
        saveMembership(thread.getId(), otherDate.getId(), FIXTURE_USERNAME);
        saveMembership(otherThread.getId(), otherUserSameDate.getId(), OTHER_USERNAME);
        journalThreadEntryRepository.flush();

        final List<JournalThreadPeriodSummaryProjection> result =
                journalThreadEntryRepository.findPeriodSummaryByStdrdDt(FIXTURE_USERNAME, targetDate);

        assertEquals(1, result.size());
        assertEquals(thread.getId(), result.get(0).getThreadId());
        assertEquals(2L, result.get(0).getEntryCount().longValue());
        assertEquals(targetDate, result.get(0).getFirstEntryDate());
    }

    /** 삭제된 원본은 목록 건수·기간·태그와 모든 기간 요약에서 같은 범위로 제외한다. */
    @ParameterizedTest
    @EnumSource(DeletedSource.class)
    void deletedSourcesAreExcludedFromMembershipAndPeriodSummaries(final DeletedSource deletedSource) {
        final JournalThreadEntity thread = saveThread(FIXTURE_DELETION_THREAD_TITLE, FIXTURE_USERNAME);
        final JournalEntryEntity entry = saveEntry(FIXTURE_DELETION_DATE, FIXTURE_DELETION_DATE, FIXTURE_USERNAME);
        saveMembership(thread.getId(), entry.getId(), FIXTURE_USERNAME);
        final TagEntity tag = new TagEntity(FIXTURE_DELETION_TAG_NAME);
        entityManager.persist(tag);
        entityManager.persist(TagContentEntity.builder()
                .tagId(tag.getId()).refId(entry.getId()).refContentType(entry.getContentType())
                .createdBy(FIXTURE_USERNAME).build());
        entityManager.flush();
        entityManager.clear();

        final List<Integer> threadIds = List.of(thread.getId());
        final var before = journalThreadEntryRepository.findMembershipStatsByThreadIds(threadIds, FIXTURE_USERNAME);
        assertEquals(1, before.size());
        assertEquals(1L, before.get(0).getMembershipCount().longValue());
        assertEquals(FIXTURE_DELETION_DATE, before.get(0).getFirstEntryDate());
        assertEquals(FIXTURE_DELETION_DATE, before.get(0).getLastEntryDate());
        assertEquals(1, journalThreadEntryRepository.findMembershipTagsByThreadIds(threadIds, FIXTURE_USERNAME).size());
        assertEquals(1, journalThreadRepository.findLatestMemberEntryDates(threadIds).size());
        assertTrue(journalThreadEntryRepository.findPeriodSummaryByYear(FIXTURE_USERNAME, 2026).stream()
                .anyMatch(row -> thread.getId().equals(row.getThreadId()) && row.getEntryCount().longValue() == 1L));

        markSourceDeleted(deletedSource, entry.getId(), thread.getId());
        entityManager.flush();
        entityManager.clear();

        assertAll(
                () -> assertTrue(journalThreadEntryRepository.findMembershipStatsByThreadIds(threadIds, FIXTURE_USERNAME).isEmpty()),
                () -> assertTrue(journalThreadEntryRepository.findMembershipTagsByThreadIds(threadIds, FIXTURE_USERNAME).isEmpty()),
                () -> assertTrue(journalThreadRepository.findLatestMemberEntryDates(threadIds).isEmpty()),
                () -> assertNoPeriodSummary(thread.getId())
        );
    }

    /** 삭제한 스레드는 일·주·월·연간 기간 요약에 남지 않는다. */
    @Test
    void deletedThreadIsExcludedFromEveryPeriodSummary() {
        final JournalThreadEntity thread = saveThread(FIXTURE_DELETION_THREAD_TITLE, FIXTURE_USERNAME);
        final JournalEntryEntity entry = saveEntry(FIXTURE_DELETION_DATE, FIXTURE_DELETION_DATE, FIXTURE_USERNAME);
        saveMembership(thread.getId(), entry.getId(), FIXTURE_USERNAME);
        thread.setDeletedAt(FIXTURE_DELETED_AT);
        entityManager.flush();
        entityManager.clear();

        assertNoPeriodSummary(thread.getId());
    }

    /** 서비스 삭제 후의 각 원본 상태를 가상 행에서 독립적으로 재현한다. */
    private void markSourceDeleted(final DeletedSource source, final Integer entryId, final Integer threadId) {
        final JournalEntryEntity entry = journalEntryRepository.findById(entryId).orElseThrow();
        switch (source) {
            case ENTRY -> entry.setDeletedAt(FIXTURE_DELETED_AT);
            case CHAPTER -> journalChapterRepository.findById(entry.getJournalChapterId()).orElseThrow()
                    .setDeletedAt(FIXTURE_DELETED_AT);
            case DAY -> {
                final JournalChapterEntity chapter = journalChapterRepository.findById(entry.getJournalChapterId()).orElseThrow();
                journalDayRepository.findById(chapter.getJournalDayId()).orElseThrow().setDeletedAt(FIXTURE_DELETED_AT);
            }
            case MEMBERSHIP -> journalThreadEntryRepository.findAnyByPair(threadId, entryId, FIXTURE_USERNAME)
                    .orElseThrow().setDeletedAt(FIXTURE_DELETED_AT);
        }
    }

    /** 각 기간의 조회는 다른 가상 스레드와 구분해 대상 스레드를 제외해야 한다. */
    private void assertNoPeriodSummary(final Integer threadId) {
        assertAll(
                () -> assertTrue(journalThreadEntryRepository.findPeriodSummaryByStdrdDt(FIXTURE_USERNAME, FIXTURE_DELETION_DATE)
                        .stream().noneMatch(row -> threadId.equals(row.getThreadId()))),
                () -> assertTrue(journalThreadEntryRepository.findPeriodSummaryByWeekStartDt(FIXTURE_USERNAME, FIXTURE_DELETION_DATE)
                        .stream().noneMatch(row -> threadId.equals(row.getThreadId()))),
                () -> assertTrue(journalThreadEntryRepository.findPeriodSummaryByMonth(FIXTURE_USERNAME, 2026, 7)
                        .stream().noneMatch(row -> threadId.equals(row.getThreadId()))),
                () -> assertTrue(journalThreadEntryRepository.findPeriodSummaryByYear(FIXTURE_USERNAME, 2026)
                        .stream().noneMatch(row -> threadId.equals(row.getThreadId())))
        );
    }

    /** 기간 집계 테스트용 가상 스레드를 저장한다. */
    private JournalThreadEntity saveThread(final String title, final String username) {
        useAuditor(username);
        return journalThreadRepository.saveAndFlush(JournalThreadEntity.builder()
                .contentType("JOURNAL_THREAD")
                .title(title)
                .createdBy(username)
                .build());
    }

    /** 스레드 기간 요약의 말머리 LEFT JOIN을 검증할 가상 Prefix 연결을 저장한다. */
    private PrefixEntity savePrefix(
            final JournalThreadEntity thread,
            final String name,
            final TextClass textClass
    ) {
        final String username = thread.getCreatedBy();
        final PrefixScopeEntity scope = PrefixScopeEntity.builder()
                .scopeType(PrefixScopeType.PERSONAL)
                .userId(ensureUser(username))
                .contentType("PERIOD_SUMMARY:" + thread.getId())
                .build();
        entityManager.persist(scope);
        final PrefixEntity prefix = PrefixEntity.builder()
                .scope(scope)
                .name(name)
                .textClass(textClass)
                .sortOrder(0)
                .activeYn("Y")
                .createdBy(username)
                .build();
        entityManager.persist(prefix);
        entityManager.persist(new PrefixContentEntity(
                prefix.getId(),
                new BaseAttachableKey(thread.getId(), "JOURNAL_THREAD")
        ));
        entityManager.flush();
        return prefix;
    }

    /** 지정 일자의 가상 일자·챕터·엔트리를 저장한다. */
    private JournalEntryEntity saveEntry(
            final LocalDate journalDate,
            final LocalDate weekStartDt,
            final String username
    ) {
        useAuditor(username);
        final Integer ownerId = ensureUser(username);
        final JournalDayEntity day = journalDayRepository.saveAndFlush(JournalDayEntity.builder()
                .contentType("JOURNAL_DAY")
                .ownerId(ownerId)
                .journalDate(journalDate)
                .weekStartDt(weekStartDt)
                .yy(journalDate.getYear())
                .mnth(journalDate.getMonthValue())
                .createdBy(username)
                .build());
        final JournalChapterEntity chapter = journalChapterRepository.saveAndFlush(JournalChapterEntity.builder()
                .contentType("JOURNAL_CHAPTER")
                .chapterType(ChapterType.DIARY)
                .journalDayId(day.getId())
                .createdBy(username)
                .build());
        return journalEntryRepository.saveAndFlush(JournalEntryEntity.builder()
                .contentType("JOURNAL_DIARY")
                .journalChapterId(chapter.getId())
                .createdBy(username)
                .build());
    }

    /** 가상 스레드 소속을 저장한다. */
    private void saveMembership(final Integer threadId, final Integer entryId, final String username) {
        useAuditor(username);
        journalThreadEntryRepository.saveAndFlush(JournalThreadEntryEntity.builder()
                .threadId(threadId)
                .entryId(entryId)
                .createdBy(username)
                .build());
    }

    /** PERSONAL Prefix Scope가 참조할 가상 사용자를 저장하고 ID를 반환한다. */
    private Integer ensureUser(final String username) {
        return userRepository.findByUsername(username)
                .map(UserEntity::getId)
                .orElseGet(() -> {
                    useAuditor(username);
                    final UserEntity user = UserEntity.builder()
                            .username(username)
                            .password(TestConstant.TEST_PASSWORD_ENCODED)
                            .nickname(username)
                            .email(username + "@example.test")
                            .acntStus(UserStateEntity.getRegistStus())
                            .build();
                    user.cascade();
                    return userRepository.saveAndFlush(user).getId();
                });
    }

    /** 다음 영속화 작업의 가상 감사 사용자를 지정한다. */
    private void useAuditor(final String username) {
        when(auditorRef.getCurrentAuditor()).thenReturn(Optional.of(username));
    }
}
