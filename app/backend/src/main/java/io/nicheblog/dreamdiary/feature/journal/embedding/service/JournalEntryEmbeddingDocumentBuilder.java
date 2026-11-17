package io.nicheblog.dreamdiary.feature.journal.embedding.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.nicheblog.dreamdiary.feature.attachable._shared.type.ContentType;
import io.nicheblog.dreamdiary.feature.attachable.tag.entity.TagContentEntity;
import io.nicheblog.dreamdiary.feature.journal.chapter.entity.JournalChapterEntity;
import io.nicheblog.dreamdiary.feature.journal.chapter.type.ChapterType;
import io.nicheblog.dreamdiary.feature.journal.day.entity.JournalDaySmpEntity;
import io.nicheblog.dreamdiary.feature.journal.entry.entity.JournalEntryEntity;
import io.nicheblog.dreamdiary.feature.journal.entry.service.helper.JournalDreamerFieldHelper;
import io.nicheblog.dreamdiary.global.util.date.DatePtn;
import io.nicheblog.dreamdiary.global.util.date.DateUtils;
import org.apache.commons.collections4.CollectionUtils;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Service;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Collectors;

/** 임베딩 문서의 텍스트·payload·해시·가중치·벡터화 가능 여부를 구성한다. DB 조회와 큐 상태 전이는 호출자가 담당한다. */
@Service
public class JournalEntryEmbeddingDocumentBuilder {
    private final ObjectMapper objectMapper = new ObjectMapper();

    /** 큐 저장에 사용할 문서 생성 결과. */
    public record Document(String contentKind, BigDecimal retrievalWeight, String embeddingText,
                           String contentHash, String payloadJson, boolean hasEmbeddableContent) {}

    /**
     * 초기화된 원본 엔트리·챕터에서 임베딩 문서를 구성한다.
     * @param entry 원본 엔트리
     * @param chapter 소속 챕터
     * @return 큐가 저장할 문서
     * @throws Exception 직렬화 또는 해시 생성 실패
     */
    public Document build(final JournalEntryEntity entry, final JournalChapterEntity chapter) throws Exception {
        final JournalDaySmpEntity journalDay = chapter == null ? null : chapter.getJournalDay();
        final String contentKind = resolveContentKind(entry, chapter);
        final BigDecimal retrievalWeight = resolveRetrievalWeight(contentKind);
        final String embeddingText = buildEmbeddingText(entry, chapter, journalDay, contentKind);
        final String contentHash = sha256Hex(embeddingText);
        final String payloadJson = objectMapper.writeValueAsString(buildPayload(entry, chapter, journalDay, contentKind, retrievalWeight));
        final boolean hasEmbeddableContent = hasEmbeddableContent(entry, chapter);
        return new Document(contentKind, retrievalWeight, embeddingText, contentHash, payloadJson, hasEmbeddableContent);
    }

    /**
     * 컨텐츠 타입과 챕터 타입을 기준으로 검색 가중치 분류를 결정한다.
     *
     * @param entry 원본 저널 엔트리
     * @param chapter 소속 저널 챕터
     * @return 검색 가중치 분류
     */
    private String resolveContentKind(final JournalEntryEntity entry, final JournalChapterEntity chapter) {
        if (chapter != null && chapter.getChapterType() == ChapterType.NOTE) return "NOTE";
        if (ContentType.JOURNAL_DREAM.key.equals(entry.getContentType())) return "DREAM";
        if (ContentType.JOURNAL_DIARY.key.equals(entry.getContentType())) return "DIARY";
        if (ContentType.JOURNAL_NOTE.key.equals(entry.getContentType())) return "NOTE";
        return "UNKNOWN";
    }

    /**
     * 검색 가중치 분류별 기본 랭킹 가중치를 반환한다.
     *
     * @param contentKind 검색 가중치 분류
     * @return 검색 랭킹 가중치
     */
    private BigDecimal resolveRetrievalWeight(final String contentKind) {
        return switch (StringUtils.defaultString(contentKind)) {
            case "DREAM" -> new BigDecimal("1.30");
            case "NOTE" -> new BigDecimal("0.85");
            case "DIARY" -> new BigDecimal("1.00");
            default -> new BigDecimal("1.00");
        };
    }

    /**
     * 임베딩 모델에 전달할 정규화 텍스트를 구성한다.
     *
     * @param entry 원본 저널 엔트리
     * @param journalDay 소속 저널 일자
     * @param contentKind 검색 가중치 분류
     * @return 임베딩 입력 텍스트
     */
    private String buildEmbeddingText(
            final JournalEntryEntity entry,
            final JournalChapterEntity chapter,
            final JournalDaySmpEntity journalDay,
            final String contentKind
    ) {
        final StringBuilder builder = new StringBuilder();
        final String tagSummary = buildTagSummary(entry);
        appendLine(builder, "유형", contentKind);
        appendLine(builder, "날짜", formatDate(journalDay == null ? null : journalDay.getJournalDate()));
        appendLine(builder, "챕터", chapter == null ? null : chapter.getTitle());
        appendLine(builder, "챕터 말머리", resolveChapterPrefixName(chapter));
        appendLine(builder, "핵심 태그", tagSummary);
        appendLine(builder, "주제 태그", tagSummary);
        appendLine(builder, "태그", tagSummary);
        appendLine(builder, "제목", entry.getTitle());
        appendLine(builder, "본문", entry.getContent());
        appendLine(builder, "타인의 꿈 여부", JournalDreamerFieldHelper.hasDreamerName(entry.getDreamerName()) ? "Y" : "N");
        appendLine(builder, "꿈 제공자", entry.getDreamerName());
        return StringUtils.trim(builder.toString());
    }

    /**
     * 실제 벡터화할 만한 제목 또는 본문이 있는지 확인한다.
     *
     * @param entry 원본 저널 엔트리
     * @return 벡터화 가능한 본문 존재 여부
     */
    private boolean hasEmbeddableContent(final JournalEntryEntity entry, final JournalChapterEntity chapter) {
        return StringUtils.isNotBlank(entry.getTitle())
                || StringUtils.isNotBlank(entry.getContent())
                || StringUtils.isNotBlank(entry.getDreamerName())
                || (chapter != null && StringUtils.isNotBlank(chapter.getTitle()))
                || StringUtils.isNotBlank(buildTagSummary(entry));
    }

    /**
     * 검색/디버깅에 사용할 구조화 payload를 구성한다.
     *
     * @param entry 원본 저널 엔트리
     * @param chapter 소속 저널 챕터
     * @param journalDay 소속 저널 일자
     * @param contentKind 검색 가중치 분류
     * @param retrievalWeight 검색 랭킹 가중치
     * @return JSON 직렬화 대상 payload
     */
    private Map<String, Object> buildPayload(
            final JournalEntryEntity entry,
            final JournalChapterEntity chapter,
            final JournalDaySmpEntity journalDay,
            final String contentKind,
            final BigDecimal retrievalWeight
    ) {
        final Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("source", "journal_entry");
        payload.put("journalEntryId", entry.getId());
        payload.put("contentType", entry.getContentType());
        payload.put("contentKind", contentKind);
        payload.put("retrievalWeight", retrievalWeight);
        payload.put("title", entry.getTitle());
        payload.put("journalChapterId", entry.getJournalChapterId());
        payload.put("journalChapterTitle", chapter == null ? null : chapter.getTitle());
        payload.put("journalChapterType", chapter == null || chapter.getChapterType() == null ? null : chapter.getChapterType().name());
        payload.put("journalChapterSummaryYn", chapter == null ? null : chapter.getSummaryYn());
        payload.put("journalChapterPrefixId", chapter == null ? null : chapter.getSelectedPrefixId());
        payload.put("journalChapterPrefixName", resolveChapterPrefixName(chapter));
        payload.put("journalDayId", chapter == null ? null : chapter.getJournalDayId());
        payload.put("journalDate", formatDate(journalDay == null ? null : journalDay.getJournalDate()));
        payload.put("journalDatePrecision", journalDay == null || journalDay.getJournalDatePrecision() == null ? null : journalDay.getJournalDatePrecision().name());
        payload.put("yy", journalDay == null ? null : journalDay.getYy());
        payload.put("mnth", journalDay == null ? null : journalDay.getMnth());
        payload.put("sortOrder", entry.getSortOrder());
        payload.put("dreamerName", entry.getDreamerName());
        payload.put("tags", buildTagSummary(entry));
        return payload;
    }

    /**
     * 임베딩 문맥에 사용할 챕터 말머리를 반환한다.
     * 시스템 요약은 사용자 Prefix가 아니므로 고정 역할명으로 표현하고, 일반 챕터는 선택된 Prefix 이름을 사용한다.
     *
     * @param chapter 소속 저널 챕터
     * @return 시스템 요약 역할명 또는 개인 Prefix 이름
     */
    private String resolveChapterPrefixName(final JournalChapterEntity chapter) {
        if (chapter == null) return null;
        if ("Y".equals(chapter.getSummaryYn())) return "요약";
        return chapter.getSelectedPrefix() == null ? null : chapter.getSelectedPrefix().getName();
    }

    /**
     * 태그 이름과 태그 카테고리를 임베딩 텍스트에 넣기 좋은 문자열로 구성한다.
     */
    private String buildTagSummary(final JournalEntryEntity entry) {
        if (entry == null || entry.getTag() == null || CollectionUtils.isEmpty(entry.getTag().getList())) {
            return null;
        }
        return entry.getTag().getList().stream()
                .map(this::formatTag)
                .filter(StringUtils::isNotBlank)
                .distinct()
                .collect(Collectors.joining(" "));
    }

    /**
     * 태그를 [카테고리]#태그 형식으로 변환한다.
     */
    private String formatTag(final TagContentEntity tagContent) {
        if (tagContent == null || tagContent.getTag() == null || StringUtils.isBlank(tagContent.getTag().getName())) {
            return null;
        }
        final String tagName = StringUtils.trim(tagContent.getTag().getName());
        final String category = StringUtils.trimToNull(tagContent.getTag().getCtgr());
        return category == null ? "#" + tagName : "[" + category + "]#" + tagName;
    }

    /**
     * 값이 비어 있지 않을 때만 라벨과 값을 한 줄로 추가한다.
     *
     * @param builder 텍스트 빌더
     * @param label 라벨
     * @param value 값
     */
    private void appendLine(final StringBuilder builder, final String label, final String value) {
        if (StringUtils.isBlank(value)) return;
        builder.append(label).append(": ").append(StringUtils.trim(value)).append('\n');
    }

    /**
     * 날짜 값을 임베딩 payload용 문자열로 변환한다.
     *
     * @param date 날짜 값
     * @return 날짜 문자열, 변환할 수 없으면 {@code null}
     */
    private String formatDate(final Object date) {
        try {
            return DateUtils.asStr(date, DatePtn.DATE);
        } catch (final Exception e) {
            return null;
        }
    }

    /**
     * 임베딩 입력 텍스트의 SHA-256 해시를 계산한다.
     *
     * @param text 해시를 계산할 텍스트
     * @return 16진수 SHA-256 해시
     * @throws Exception 해시 알고리즘을 사용할 수 없는 경우
     */
    private String sha256Hex(final String text) throws Exception {
        final MessageDigest digest = MessageDigest.getInstance("SHA-256");
        final byte[] hash = digest.digest(StringUtils.defaultString(text).getBytes(StandardCharsets.UTF_8));
        final StringBuilder builder = new StringBuilder(hash.length * 2);
        for (final byte b : hash) {
            builder.append(String.format("%02x", b & 0xff));
        }
        return builder.toString();
    }
}
