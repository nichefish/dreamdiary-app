package io.nicheblog.dreamdiary.feature.journal.chapter.model;

/**
 * 챕터 날짜 이동 후 확정된 소속 정보.
 * 편집창은 이 정보만 반영하여 작성 중인 다른 필드를 보존한다.
 *
 * @param id 챕터 식별자
 * @param journalDayId 이동 후 소속 일자 식별자
 * @param stdrdDt 이동 후 기준 날짜 (yyyy-MM-dd)
 */
public record JournalChapterMoveResultDto(Integer id, Integer journalDayId, String stdrdDt) {
}
