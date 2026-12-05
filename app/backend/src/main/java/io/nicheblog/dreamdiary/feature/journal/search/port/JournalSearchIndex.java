package io.nicheblog.dreamdiary.feature.journal.search.port;

import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchDocument;

/** 원본 요청 버전으로 검색 문서를 멱등 반영하는 외부 색인 포트. */
public interface JournalSearchIndex {
    /** 동일 ID·버전 재처리를 허용하고 검색에서 반영을 관측할 수 있으면 반환한다. */
    void write(JournalSearchDocument document, long version) throws Exception;
}
