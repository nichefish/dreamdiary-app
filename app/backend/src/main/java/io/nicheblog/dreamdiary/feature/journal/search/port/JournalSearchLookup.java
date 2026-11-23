package io.nicheblog.dreamdiary.feature.journal.search.port;

import java.util.List;
import java.io.IOException;

/** 초기화된 검색 투영에서 사용자·유형·복수 키워드에 맞는 전체 후보 ID를 읽는다. */
public interface JournalSearchLookup {
    /** 정상 0건과 준비/통신 실패를 구분하며 결과를 임의로 자르지 않는다. */
    List<Integer> findEntryIds(String owner, String contentType, List<String> keywords) throws IOException;
}
