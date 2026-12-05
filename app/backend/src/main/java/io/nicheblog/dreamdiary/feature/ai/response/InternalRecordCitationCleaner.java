package io.nicheblog.dreamdiary.feature.ai.response;

    /**
     * AI 응답에서 RAG 내부 기록 인덱스([1], [2] 등) 인용을 제거합니다. 마크다운 기호는 보존하며 클라이언트에서 HTML로 렌더합니다.
     */
public final class InternalRecordCitationCleaner {
    private InternalRecordCitationCleaner() {}

    /**
     * AI 응답에서 RAG 내부 기록 인덱스([1], [2] 등) 인용을 제거합니다. 마크다운 기호는 보존하며 클라이언트에서 HTML로 렌더합니다.
     */
    public static String stripInternalRecordCitations(final String text) {
        if (text == null) return null;
        return text
                .replaceAll("\\[(\\d{1,2})\\]\\s*기록", "기록")
                .replaceAll("\\[(\\d{1,2})\\]", "")
                .replaceAll(" {2,}", " ")
                .replaceAll(" (?=[.,!?])", "")
                .trim();
    }
}
