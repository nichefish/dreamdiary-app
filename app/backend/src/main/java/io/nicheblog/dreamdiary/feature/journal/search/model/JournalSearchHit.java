package io.nicheblog.dreamdiary.feature.journal.search.model;

/** 한 PIT 조회에서 얻은 후보 ID와 선택한 표시 정보. ID 전용 조회의 searchMatch는 null이다. */
public record JournalSearchHit(int entryId, JournalSearchMatch searchMatch) { }
