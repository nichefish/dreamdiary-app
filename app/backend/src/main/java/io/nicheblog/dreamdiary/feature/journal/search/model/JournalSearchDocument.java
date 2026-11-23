package io.nicheblog.dreamdiary.feature.journal.search.model;

import java.util.List;

/**
 * Primary 엔트리와 같은 소유자의 직접 Reflection 본문을 텍스트로 담는 검색 투영.
 * 삭제 표식은 버전 역전을 방지하며 원문·작성자를 보유하지 않는다.
 *
 * @param entryId 원본 Primary ID
 * @param owner 원본 작성자
 * @param contentType Primary 콘텐츠 타입
 * @param title 원본 제목
 * @param content 원본 HTML에서 추출한 검색 텍스트 본문
 * @param reflectionContents 직접 연결된 활성 Reflection HTML에서 추출한 검색 텍스트 본문
 * @param deleted 검색 대상에서 제외되는 버전 표식 여부
 */
public record JournalSearchDocument(int entryId, String owner, String contentType, String title,
                                    String content, List<String> reflectionContents, boolean deleted) {
    /** 문서 ID와 불변 본문 목록을 검증한다. */
    public JournalSearchDocument {
        if (entryId <= 0) throw new IllegalArgumentException("Journal search entry ID must be positive");
        reflectionContents = List.copyOf(reflectionContents);
        if (deleted && (owner != null || contentType != null || title != null || content != null || !reflectionContents.isEmpty())) {
            throw new IllegalArgumentException("Deleted journal search documents must not retain source text or owner");
        }
        if (!deleted && (owner == null || owner.isBlank())) {
            throw new IllegalArgumentException("Active journal search documents require an owner");
        }
    }

    /** 본문·작성자가 없는 삭제 버전 표식을 생성한다. */
    public static JournalSearchDocument tombstone(int entryId) {
        return new JournalSearchDocument(entryId, null, null, null, null, List.of(), true);
    }

    /** 실수로 문서를 로그에 전달해도 본문·작성자가 출력되지 않게 한다. */
    @Override
    public String toString() {
        return "JournalSearchDocument[entryId=" + entryId + ", deleted=" + deleted + "]";
    }
}
