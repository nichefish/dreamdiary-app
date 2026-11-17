package io.nicheblog.dreamdiary.feature.journal.embedding.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.nicheblog.dreamdiary.feature.journal.chapter.entity.JournalChapterEntity;
import io.nicheblog.dreamdiary.feature.journal.chapter.type.ChapterType;
import io.nicheblog.dreamdiary.feature.journal.entry.entity.JournalEntryEntity;
import org.junit.jupiter.api.Test;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import static org.assertj.core.api.Assertions.assertThat;

/** 가상 기록으로 문서 출력·해시·분류와 빈 문서 판정을 검증한다. */
class JournalEntryEmbeddingDocumentBuilderTest {
    private static final int FIXTURE_ID = 101;
    private static final String FIXTURE_TITLE = "가상 제목";
    private static final String FIXTURE_CONTENT = "가상 본문";
    private final JournalEntryEmbeddingDocumentBuilder builder = new JournalEntryEmbeddingDocumentBuilder();

    /** 라벨 순서·공백·UTF-8 해시와 payload의 필드 순서를 고정한다. */
    @Test
    void buildsStableDocumentAndHash() throws Exception {
        final JournalEntryEntity entry = JournalEntryEntity.builder().id(FIXTURE_ID)
                .contentType("JOURNAL_DIARY").title(FIXTURE_TITLE).content(FIXTURE_CONTENT).build();
        final var document = builder.build(entry, null);
        final String expected = "유형: DIARY\n제목: " + FIXTURE_TITLE + "\n본문: " + FIXTURE_CONTENT + "\n타인의 꿈 여부: N";
        assertThat(document.embeddingText()).isEqualTo(expected);
        assertThat(document.contentHash()).isEqualTo(HexFormat.of().formatHex(
                MessageDigest.getInstance("SHA-256").digest(expected.getBytes(StandardCharsets.UTF_8))));
        assertThat(document.retrievalWeight()).isEqualByComparingTo("1.00");
        assertThat(document.hasEmbeddableContent()).isTrue();
        final var payload = new ObjectMapper().readTree(document.payloadJson());
        assertThat(payload.get("journalEntryId").asInt()).isEqualTo(FIXTURE_ID);
        assertThat(payload.get("title").asText()).isEqualTo(FIXTURE_TITLE);
        assertThat(payload.get("journalChapterTitle").isNull()).isTrue();
        assertThat(document.payloadJson()).startsWith("{\"source\":\"journal_entry\",\"journalEntryId\":101,\"contentType\":\"JOURNAL_DIARY\",\"contentKind\":\"DIARY\",\"retrievalWeight\":1.00,");
    }

    /** NOTE 챕터 분류와 시스템 요약 말머리 규칙을 유지한다. */
    @Test
    void usesNoteChapterAndSummaryPrefix() throws Exception {
        final JournalEntryEntity entry = JournalEntryEntity.builder().id(FIXTURE_ID).contentType("JOURNAL_DIARY").build();
        final JournalChapterEntity chapter = JournalChapterEntity.builder().chapterType(ChapterType.NOTE)
                .summaryYn("Y").title(FIXTURE_TITLE).build();
        final var document = builder.build(entry, chapter);
        assertThat(document.contentKind()).isEqualTo("NOTE");
        assertThat(document.retrievalWeight()).isEqualByComparingTo("0.85");
        assertThat(document.embeddingText()).contains("챕터 말머리: 요약");
        assertThat(document.hasEmbeddableContent()).isTrue();
    }

    /** 내용 없는 엔트리는 문서의 유형 라벨과 별개로 벡터화 불가다. */
    @Test
    void classifiesEmptyDreamWithoutMakingItEmbeddable() throws Exception {
        final var document = builder.build(JournalEntryEntity.builder().id(FIXTURE_ID).contentType("JOURNAL_DREAM").build(), null);
        assertThat(document.contentKind()).isEqualTo("DREAM");
        assertThat(document.retrievalWeight()).isEqualByComparingTo("1.30");
        assertThat(document.hasEmbeddableContent()).isFalse();
    }
}
