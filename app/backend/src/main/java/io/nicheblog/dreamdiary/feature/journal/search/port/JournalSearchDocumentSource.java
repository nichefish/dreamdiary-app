package io.nicheblog.dreamdiary.feature.journal.search.port;

import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchDocument;

/** 검색 투영에 필요한 최신 원본을 읽는 포트. */
public interface JournalSearchDocumentSource {
    /** 활성 원본의 본문 HTML을 텍스트로 투영한 문서 또는 검색 대상에서 빠졌음을 나타내는 삭제 표식을 반환한다. */
    JournalSearchDocument load(int entryId);
}
