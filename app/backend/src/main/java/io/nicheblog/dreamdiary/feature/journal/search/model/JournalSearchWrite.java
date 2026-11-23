package io.nicheblog.dreamdiary.feature.journal.search.model;

/** 원본 요청 버전과 투영 문서의 대량 쓰기 단위. 문서의 문자열 표현은 원문을 출력하지 않는다. */
public record JournalSearchWrite(JournalSearchDocument document, long version) { }
