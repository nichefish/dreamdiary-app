package io.nicheblog.dreamdiary.feature.ai.response;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;
import static io.nicheblog.dreamdiary.feature.ai.response.InternalRecordCitationCleaner.stripInternalRecordCitations;

/** 가상 문구로 공통 응답 후처리의 기존 문자열 계약을 검증한다. */
class InternalRecordCitationCleanerTest {
    private static final String FIXTURE_MARKDOWN = "**가상 문구**\n- 항목\n[링크](https://example.com)";

    /** null·빈 문자열과 앞뒤 공백 처리 계약. */
    @Test
    void handlesNullAndBlank() {
        assertThat(stripInternalRecordCitations(null)).isNull();
        assertThat(stripInternalRecordCitations("  ")).isEmpty();
        assertThat(stripInternalRecordCitations("  가상 문구  ")).isEqualTo("가상 문구");
    }

    /** 한두 자리 인용과 기록 접두부를 처리하고 문장부호 앞 공백을 정리한다. */
    @Test
    void stripsInternalIndexesInOriginalOrder() {
        assertThat(stripInternalRecordCitations(" [1] 기록  가상 문구 [22] , 끝 ! ")).isEqualTo("기록 가상 문구, 끝!");
        assertThat(stripInternalRecordCitations("[123] [A] [0] [99]")).isEqualTo("[123] [A]");
    }

    /** 비숫자 링크와 마크다운 줄 구조를 보존한다. */
    @Test
    void preservesMarkdownAndLineBreaks() {
        assertThat(stripInternalRecordCitations(FIXTURE_MARKDOWN)).isEqualTo(FIXTURE_MARKDOWN);
        assertThat(stripInternalRecordCitations("첫줄\n[2] 기록\n끝줄")).isEqualTo("첫줄\n기록\n끝줄");
    }
}
