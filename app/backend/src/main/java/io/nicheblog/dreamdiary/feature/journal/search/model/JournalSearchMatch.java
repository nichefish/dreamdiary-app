package io.nicheblog.dreamdiary.feature.journal.search.model;

import java.util.List;

/** 같은 검색 응답의 키워드·매칭 필드와 표시용 관련 구절. 원문 HTML이나 저장 모델로 사용하지 않는다. */
public record JournalSearchMatch(List<Keyword> keywords, List<FieldSnippets> snippets) {
    public JournalSearchMatch { keywords = List.copyOf(keywords); snippets = List.copyOf(snippets); }

    /** 위치 표시는 실제 검색 조건의 matched_queries를 사용한다. enum 순서는 화면 필드 순서다. */
    public enum Field {
        TITLE("title"), CONTENT("content"), REFLECTION("reflectionContents");
        private final String indexField;
        Field(String indexField) { this.indexField = indexField; }
        public String indexField() { return indexField; }
        /** 사용자 문자열을 이름에 넣지 않고 정규화한 항목 순번과 필드로 고유하게 식별한다. */
        public String queryName(int keywordIndex) { return "k" + keywordIndex + ":" + indexField; }
    }

    /** 응답 당시 정규화된 검색어를 보존해 직전 결과를 현재 URL 조건으로 재해석하지 않는다. */
    public record Keyword(String value, List<Field> fields) {
        public Keyword { fields = List.copyOf(fields); }
    }
    /** 구절이 없는 매칭 필드도 빈 snippets로 보존한다. */
    public record FieldSnippets(Field field, List<Snippet> snippets) {
        public FieldSnippets { snippets = List.copyOf(snippets); }
    }
    /** 관련 구절의 텍스트·강조 상태. 전체 Boolean 조건의 위치를 보장하지 않는다. */
    public record Snippet(List<Segment> segments) {
        public Snippet { segments = List.copyOf(segments); }
    }
    /** text는 HTML이 아닌 텍스트이며 matched일 때만 클라이언트가 고정 mark 요소를 만든다. */
    public record Segment(String text, boolean matched) { }
}
