package io.nicheblog.dreamdiary.feature.ai.person;

import io.nicheblog.dreamdiary.feature.journal.embedding.model.RagSearchResult;
import io.nicheblog.dreamdiary.global.util.MessageUtils;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * 인물 스냅샷의 규칙 응답과 hybrid 프롬프트가 공유하는 해석·표시 문구를 조립한다.
 *
 * <p>질문 유형별 스냅샷 예산과 카탈로그 문구를 사용하며 LLM 호출·응답 가드는 호출자가 소유한다.</p>
 */
@Component
@RequiredArgsConstructor
public class PersonSynthesisResponseBuilder {

    private final PersonSnapshotService personSnapshotService;
    private final PersonFocusResolver personFocusResolver;
    private static final int RULE_PRIMARY_EVIDENCE_MAX_LENGTH = PersonSnapshotService.RULE_PRIMARY_EVIDENCE_MAX_LENGTH;

    /**
     * 응답 카탈로그 메시지를 현재 locale과 인자 배열로 조회한다.
     */
    private String msg(final String key, final Object... args) {
        return MessageUtils.getMessage(key, args);
    }

    /**
     * person SYNTHESIS 질문 유형에 맞는 규칙 기반 응답을 조립합니다.
     */
    public String buildRulePrimaryPersonSynthesisResponse(
            final PersonFocus personFocus,
            final List<RagSearchResult> results,
            final String queryText
    ) {
        if (PersonQueryClassifier.isPersonAttitudeQuery(queryText)) {
            return buildPersonStanceDeterministicFallback(personFocus, results, queryText);
        }
        if (PersonQueryClassifier.isPersonAppearanceQuery(queryText)) {
            return buildPersonAppearanceDeterministicFallback(personFocus, results);
        }
        return buildPersonMeaningDeterministicFallback(personFocus, results);
    }

    /**
     * 상위 태그 카운트를 프롬프트에 넣기 좋은 문자열로 변환합니다.
     */
    String formatTopTags(final Map<String, Integer> tagCountMap, final int limit) {
        return tagCountMap.entrySet().stream()
                .sorted(Map.Entry.<String, Integer>comparingByValue(Comparator.reverseOrder()))
                .limit(limit)
                .map(entry -> entry.getKey() + "(" + entry.getValue() + ")")
                .collect(Collectors.joining(", "));
    }

    /**
     * 규칙 기반 person 응답에 쓸 태그 요약 문자열입니다.
     */
    String formatTopTagsForDisplay(final Map<String, Integer> tagCountMap, final int limit) {
        return tagCountMap.entrySet().stream()
                .sorted(Map.Entry.<String, Integer>comparingByValue(Comparator.reverseOrder()))
                .limit(limit)
                .map(entry -> personFocusResolver.formatDisplayTag(entry.getKey()) + "(" + entry.getValue() + ")")
                .filter(entry -> StringUtils.isNotBlank(entry) && !entry.startsWith("("))
                .collect(Collectors.joining(", "));
    }

    /**
     * Appends role/function text from linked context tags and chapter Prefix values.
     */
    private void appendPersonMeaningLinkedContextRoleHint(
            final StringBuilder sb,
            final Map<String, Integer> linkedContextTagCountMap,
            final Map<String, Integer> chapterPrefixCountMap,
            final boolean scaffoldStyle
    ) {
        if ((linkedContextTagCountMap == null || linkedContextTagCountMap.isEmpty())
                && (chapterPrefixCountMap == null || chapterPrefixCountMap.isEmpty())) {
            if (scaffoldStyle) {
                sb.append(msg("chat.ai.fallback.linked-context.scaffold-empty"));
            } else {
                sb.append(msg("chat.ai.fallback.linked-context.empty"));
            }
            return;
        }

        if (!scaffoldStyle) {
            sb.append(msg("chat.ai.fallback.linked-context.prefix")).append(" ");
        }
        final List<String> hintParts = new ArrayList<>();
        if (linkedContextTagCountMap != null && !linkedContextTagCountMap.isEmpty()) {
            hintParts.add(formatTopTags(linkedContextTagCountMap, 3));
        }
        if (chapterPrefixCountMap != null && !chapterPrefixCountMap.isEmpty()) {
            hintParts.add(formatChapterPrefixSpread(chapterPrefixCountMap));
        }
        sb.append(String.join(" · ", hintParts));
        if (scaffoldStyle) {
            sb.append(msg("chat.ai.fallback.linked-context.suffix-scaffold"));
        } else {
            sb.append(msg("chat.ai.fallback.linked-context.suffix"));
        }
    }

    /**
     * Formats chapter Prefix counts for person-meaning sentences.
     */
    String formatChapterPrefixSpread(final Map<String, Integer> chapterPrefixCountMap) {
        if (chapterPrefixCountMap == null || chapterPrefixCountMap.isEmpty()) return "";

        return chapterPrefixCountMap.entrySet().stream()
                .sorted(Map.Entry.<String, Integer>comparingByValue(Comparator.reverseOrder()))
                .limit(6)
                .map(entry -> entry.getKey() + "(" + entry.getValue() + ")")
                .collect(Collectors.joining(", "));
    }

    /**
     * RULE_PRIMARY 근거 장면에서 대화 인용·화자 라벨을 줄여 한 줄 요약으로 만듭니다.
     *
     * <p>hybrid SNAPSHOT용 스냅샷 스니펫 원문은 변경하지 않습니다.</p>
     */
    public String compactRulePrimaryEvidenceSnippet(final String snippet) {
        return compactRulePrimaryEvidenceSnippet(snippet, RULE_PRIMARY_EVIDENCE_MAX_LENGTH);
    }

    private String compactRulePrimaryEvidenceSnippet(final String snippet, final int maxLength) {
        if (StringUtils.isBlank(snippet)) return "";

        String normalized = StringUtils.normalizeSpace(snippet);
        normalized = normalized.replaceAll("\"[^\"]*\"", " ");
        normalized = normalized.replaceAll("[\\p{L}0-9]+님\\s*:", " ");
        normalized = normalized.replaceAll("\\b나\\s*:", " ");
        normalized = StringUtils.normalizeSpace(normalized);
        normalized = normalized.replaceAll("\\.{2,}", "...");
        if (StringUtils.isBlank(normalized)) {
            normalized = StringUtils.normalizeSpace(snippet.replaceAll("\"[^\"]*\"", " "));
        }
        return StringUtils.abbreviate(normalized, maxLength);
    }

    /**
     * RULE_PRIMARY fallback 답변에 근거 장면을 덧붙입니다.
     *
     * <p>질문 유형별 {@link PersonSnapshotService.PersonMeaningSnapshotOptions} 예산을 따릅니다. 태도 질문은 hybrid와 같이
     * 최대 {@link PersonSnapshotService}건·PersonSnapshotService stance snippet max자,
     * 그 외는 PersonSnapshotService meaning evidence limit건·{@link PersonSnapshotService#RULE_PRIMARY_EVIDENCE_MAX_LENGTH}자입니다.</p>
     */
    public void appendRulePrimaryEvidenceSection(final StringBuilder sb, final List<String> evidenceSnippets) {
        appendRulePrimaryEvidenceSection(sb, evidenceSnippets, PersonSnapshotService.PersonMeaningSnapshotOptions.defaults());
    }

    private void appendRulePrimaryEvidenceSection(
            final StringBuilder sb,
            final List<String> evidenceSnippets,
            final PersonSnapshotService.PersonMeaningSnapshotOptions options
    ) {
        if (evidenceSnippets == null || evidenceSnippets.isEmpty()) return;

        final String compact = evidenceSnippets.stream()
                .filter(StringUtils::isNotBlank)
                .limit(options.evidenceLimit())
                .map(snippet -> compactRulePrimaryEvidenceSnippet(snippet, options.snippetMaxLength()))
                .filter(StringUtils::isNotBlank)
                .collect(Collectors.joining(" | "));
        if (StringUtils.isBlank(compact)) return;

        final String evidenceLabel = options.spreadEvidenceAcrossSources()
                ? msg("chat.ai.fallback.section.evidence-full")
                : msg("chat.ai.fallback.section.evidence-compact");
        sb.append("\n").append(evidenceLabel).append(": ").append(compact);
    }

    /**
     * person-meaning 해석 리드의 집계 본문(주어 없음)을 조립합니다.
     */
    private String buildPersonMeaningLeadBody(
            final Map<String, Integer> repeatedTagCountMap,
            final List<String> roleAxesKo,
            final Map<String, Integer> contentKindCountMap,
            final Map<String, Integer> linkedContextTagCountMap,
            final Map<String, Integer> chapterPrefixCountMap
    ) {
        final List<String> leadParts = new ArrayList<>();
        if (repeatedTagCountMap != null && !repeatedTagCountMap.isEmpty()) {
            leadParts.add(msg("chat.ai.fallback.lead-body.repeated-axis", formatTopTagsForDisplay(repeatedTagCountMap, 3)));
        }
        if (linkedContextTagCountMap != null && !linkedContextTagCountMap.isEmpty()) {
            leadParts.add(msg("chat.ai.fallback.lead-body.linked-tags", formatTopTagsForDisplay(linkedContextTagCountMap, 2)));
        }
        if (chapterPrefixCountMap != null && !chapterPrefixCountMap.isEmpty()) {
            leadParts.add(msg("chat.ai.fallback.lead-body.chapter", formatChapterPrefixSpread(chapterPrefixCountMap)));
        }
        if (roleAxesKo != null && !roleAxesKo.isEmpty()) {
            final String topRoleAxis = roleAxesKo.get(0);
            final int parenIndex = topRoleAxis.indexOf('(');
            final String roleLabel = parenIndex > 0 ? topRoleAxis.substring(0, parenIndex) : topRoleAxis;
            if (StringUtils.isNotBlank(roleLabel)) {
                leadParts.add(msg("chat.ai.fallback.lead-body.role-axis", roleLabel));
            }
        }

        final String contentKindHint = formatPersonMeaningContentKindHint(contentKindCountMap);
        if (StringUtils.isNotBlank(contentKindHint)) {
            leadParts.add(contentKindHint);
        }
        if (leadParts.isEmpty()) return "";
        return String.join(", ", leadParts);
    }

    /**
     * person-meaning 해석 리드 문단을 규칙 기반으로 조립합니다.
     */
    String buildPersonMeaningInterpretiveLead(
            final String target,
            final Map<String, Integer> repeatedTagCountMap,
            final List<String> roleAxesKo,
            final Map<String, Integer> contentKindCountMap,
            final Map<String, Integer> linkedContextTagCountMap,
            final Map<String, Integer> chapterPrefixCountMap
    ) {
        if (StringUtils.isBlank(target)) return "";

        final String leadBody = buildPersonMeaningLeadBody(
                repeatedTagCountMap,
                roleAxesKo,
                contentKindCountMap,
                linkedContextTagCountMap,
                chapterPrefixCountMap
        );
        if (StringUtils.isBlank(leadBody)) return "";
        return msg("chat.ai.lead.person-meaning", target, leadBody);
    }

    /**
     * person-stance 해석 리드 문단을 규칙 기반으로 조립합니다.
     *
     * <p>person-meaning과 동일한 집계 본문을 쓰되, 3인칭 주어 없이 2인칭 태도 비춤으로 시작합니다.</p>
     */
    String buildPersonStanceInterpretiveLead(
            final String target,
            final Map<String, Integer> repeatedTagCountMap,
            final List<String> roleAxesKo,
            final Map<String, Integer> contentKindCountMap,
            final Map<String, Integer> linkedContextTagCountMap,
            final Map<String, Integer> chapterPrefixCountMap
    ) {
        final String leadBody = buildPersonMeaningLeadBody(
                repeatedTagCountMap,
                roleAxesKo,
                contentKindCountMap,
                linkedContextTagCountMap,
                chapterPrefixCountMap
        );
        if (StringUtils.isBlank(leadBody)) return "";
        return msg("chat.ai.lead.person-stance", leadBody);
    }

    /**
     * DREAM/DIARY/NOTE 비중을 person-meaning 리드 문장으로 변환합니다.
     */
    private String formatPersonMeaningContentKindHint(final Map<String, Integer> contentKindCountMap) {
        if (contentKindCountMap == null || contentKindCountMap.isEmpty()) return "";

        final int dreamCount = contentKindCountMap.getOrDefault("DREAM", 0);
        final int diaryCount = contentKindCountMap.getOrDefault("DIARY", 0);
        final int noteCount = contentKindCountMap.getOrDefault("NOTE", 0);
        if (dreamCount == 0 && diaryCount == 0 && noteCount == 0) return "";

        if (dreamCount > diaryCount && dreamCount > noteCount) return msg("chat.ai.hint.content-kind.dream");
        if (diaryCount > dreamCount && diaryCount > noteCount) return msg("chat.ai.hint.content-kind.diary");
        if (noteCount > dreamCount && noteCount > diaryCount) return msg("chat.ai.hint.content-kind.note");
        if (dreamCount == diaryCount && dreamCount > 0) return msg("chat.ai.hint.content-kind.dream-diary");
        return "";
    }

    /**
     * 모델이 빈 분류만 내놓았을 때 스캐폴드 데이터로 결정적 person-meaning 답변을 만듭니다.
     */
    /**
     * 모델이 빈 분류만 내놓았을 때 스캐폴드 데이터로 결정적 person-meaning 답변을 만듭니다.
     */
    public String buildPersonMeaningDeterministicFallback(
            final PersonFocus personFocus,
            final List<RagSearchResult> results
    ) {
        if (personFocus == null) {
            return msg("chat.ai.clarify.need-context");
        }
        if (results == null || results.isEmpty()) {
            final String target = personFocusResolver.resolvePersonFocusTarget(personFocus);
            return msg("chat.ai.clarify.no-info-for-target", target);
        }

        final String target = personFocusResolver.resolvePersonFocusTarget(personFocus);
        final PersonMeaningSnapshot snapshot = personSnapshotService.build(results, personFocus, null);
        final StringBuilder sb = new StringBuilder();

        final String interpretiveLead = buildPersonMeaningInterpretiveLead(
                target,
                snapshot.repeatedTagCountMap(),
                snapshot.roleAxesKo(),
                snapshot.contentKindCountMap(),
                snapshot.linkedContextTagCountMap(),
                snapshot.chapterPrefixCountMap()
        );
        if (StringUtils.isNotBlank(interpretiveLead)) {
            sb.append(interpretiveLead).append("\n\n");
        } else {
            sb.append(msg("chat.ai.fallback.person-meaning.intro-no-lead", target)).append("\n\n");
        }

        if (!snapshot.repeatedTagCountMap().isEmpty()) {
            sb.append(msg("chat.ai.fallback.section.repeated-axis")).append(' ')
                    .append(formatTopTagsForDisplay(snapshot.repeatedTagCountMap(), 6)).append('\n');
            sb.append(msg("chat.ai.fallback.person-meaning.repeated-axis-interpret", target)).append('\n');
        } else {
            sb.append(msg("chat.ai.fallback.person-meaning.repeated-axis-empty", target)).append('\n');
        }

        if (!snapshot.linkedContextTagCountMap().isEmpty()) {
            sb.append(msg("chat.ai.fallback.section.linked-context")).append(' ')
                    .append(formatTopTagsForDisplay(snapshot.linkedContextTagCountMap(), 8))
                    .append('\n');
            sb.append(msg("chat.ai.fallback.person-meaning.linked-context-interpret", target)).append('\n');
        }

        if (!snapshot.chapterPrefixCountMap().isEmpty()) {
            sb.append(msg("chat.ai.fallback.section.chapter-prefix")).append(' ')
                    .append(formatChapterPrefixSpread(snapshot.chapterPrefixCountMap()))
                    .append('\n');
        }

        sb.append(msg("chat.ai.fallback.section.role-function")).append(' ');
        if (!snapshot.roleAxesKo().isEmpty()) {
            sb.append(String.join(", ", snapshot.roleAxesKo())).append('\n');
        } else {
            appendPersonMeaningLinkedContextRoleHint(
                    sb,
                    snapshot.linkedContextTagCountMap(),
                    snapshot.chapterPrefixCountMap(),
                    false
            );
            sb.append('\n');
        }

        if (!snapshot.contentKindCountMap().isEmpty()) {
            sb.append(msg("chat.ai.fallback.section.content-kind")).append(' ')
                    .append(formatContentKindSpread(snapshot.contentKindCountMap())).append('\n');
        }

        if (StringUtils.isNotBlank(snapshot.firstDate()) || StringUtils.isNotBlank(snapshot.lastDate())) {
            sb.append(msg(
                    "chat.ai.fallback.section.period",
                    StringUtils.defaultIfBlank(snapshot.firstDate(), "?"),
                    StringUtils.defaultIfBlank(snapshot.lastDate(), "?")
            )).append('\n');
        }

        appendRulePrimaryEvidenceSection(sb, snapshot.evidenceSnippets());

        sb.append('\n').append(msg("chat.ai.fallback.person-meaning.uncertainty"));
        return sb.toString().trim();
    }

    /**
     * 대화/기록 속 인물 등장 방식 질문용 규칙 기반 응답을 만듭니다.
     */
    /**
     * 대화/기록 속 인물 등장 방식 질문용 규칙 기반 응답을 만듭니다.
     */
    public String buildPersonAppearanceDeterministicFallback(
            final PersonFocus personFocus,
            final List<RagSearchResult> results
    ) {
        if (personFocus == null) {
            return msg("chat.ai.clarify.need-context");
        }
        if (results == null || results.isEmpty()) {
            final String target = personFocusResolver.resolvePersonFocusTarget(personFocus);
            return msg("chat.ai.clarify.no-appearance-for-target", target);
        }

        final String target = personFocusResolver.resolvePersonFocusTarget(personFocus);
        final PersonMeaningSnapshot snapshot = personSnapshotService.build(results, personFocus, null);
        final StringBuilder sb = new StringBuilder();

        final String interpretiveLead = buildPersonAppearanceInterpretiveLead(
                target,
                snapshot.repeatedTagCountMap(),
                snapshot.roleAxesKo(),
                snapshot.contentKindCountMap(),
                snapshot.linkedContextTagCountMap(),
                snapshot.chapterPrefixCountMap()
        );
        if (StringUtils.isNotBlank(interpretiveLead)) {
            sb.append(interpretiveLead).append("\n\n");
        } else {
            sb.append(msg("chat.ai.fallback.person-appearance.intro-no-lead", target)).append("\n\n");
        }

        sb.append(msg("chat.ai.fallback.person-appearance.section-tone")).append(' ');
        if (!snapshot.roleAxesKo().isEmpty()) {
            sb.append(String.join(", ", snapshot.roleAxesKo()));
        } else if (!snapshot.repeatedTagCountMap().isEmpty()) {
            sb.append(msg("chat.ai.fallback.person-appearance.repeated-tags-prefix")).append(' ')
                    .append(formatTopTagsForDisplay(snapshot.repeatedTagCountMap(), 6));
        } else {
            sb.append(msg("chat.ai.fallback.person-appearance.insufficient-axis"));
        }
        sb.append('\n');

        sb.append(msg("chat.ai.fallback.person-appearance.section-repeat")).append(' ');
        boolean hasRepeatPattern = false;
        if (!snapshot.linkedContextTagCountMap().isEmpty()) {
            sb.append(msg("chat.ai.fallback.person-appearance.linked-context-prefix")).append(' ')
                    .append(formatTopTagsForDisplay(snapshot.linkedContextTagCountMap(), 6));
            hasRepeatPattern = true;
        }
        if (!snapshot.chapterPrefixCountMap().isEmpty()) {
            if (hasRepeatPattern) sb.append("; ");
            sb.append(msg("chat.ai.fallback.person-appearance.chapter-prefix")).append(' ')
                    .append(formatChapterPrefixSpread(snapshot.chapterPrefixCountMap()));
            hasRepeatPattern = true;
        }
        if (!snapshot.contentKindCountMap().isEmpty()) {
            if (hasRepeatPattern) sb.append("; ");
            sb.append(msg("chat.ai.fallback.person-appearance.content-kind-prefix")).append(' ')
                    .append(formatContentKindSpread(snapshot.contentKindCountMap()));
            hasRepeatPattern = true;
        }
        if (StringUtils.isNotBlank(snapshot.firstDate()) || StringUtils.isNotBlank(snapshot.lastDate())) {
            if (hasRepeatPattern) sb.append("; ");
            sb.append(msg("chat.ai.fallback.person-appearance.period-prefix")).append(' ')
                    .append(StringUtils.defaultIfBlank(snapshot.firstDate(), "?"))
                    .append(" ~ ")
                    .append(StringUtils.defaultIfBlank(snapshot.lastDate(), "?"));
            hasRepeatPattern = true;
        }
        if (!hasRepeatPattern) {
            sb.append(msg("chat.ai.fallback.person-appearance.insufficient-repeat"));
        }
        sb.append('\n');

        sb.append(msg("chat.ai.fallback.person-appearance.section-bundled")).append(' ');
        if (!snapshot.repeatedTagCountMap().isEmpty()) {
            sb.append(formatTopTagsForDisplay(snapshot.repeatedTagCountMap(), 6));
        } else {
            sb.append(msg("chat.ai.fallback.person-appearance.no-person-tags"));
        }
        sb.append('\n');

        sb.append(msg("chat.ai.fallback.person-appearance.uncertainty")).append('\n');

        appendRulePrimaryEvidenceSection(sb, snapshot.evidenceSnippets());

        return sb.toString().trim();
    }

    /**
     * person-appearance 해석 리드 문단을 규칙 기반으로 조립합니다.
     */
    String buildPersonAppearanceInterpretiveLead(
            final String target,
            final Map<String, Integer> repeatedTagCountMap,
            final List<String> roleAxesKo,
            final Map<String, Integer> contentKindCountMap,
            final Map<String, Integer> linkedContextTagCountMap,
            final Map<String, Integer> chapterPrefixCountMap
    ) {
        if (StringUtils.isBlank(target)) return "";

        final String leadBody = buildPersonMeaningLeadBody(
                repeatedTagCountMap,
                roleAxesKo,
                contentKindCountMap,
                linkedContextTagCountMap,
                chapterPrefixCountMap
        );
        if (StringUtils.isBlank(leadBody)) return "";
        return msg("chat.ai.lead.person-appearance", target, leadBody);
    }

    /**
     * 태도 질문에서 모델이 성격 평가·코칭만 내놓았을 때 기록 근거로 2인칭 태도 답변을 만듭니다.
     */
    /**
     * 태도 질문에서 모델이 성격 평가·코칭만 내놓았을 때 기록 근거로 2인칭 태도 답변을 만듭니다.
     */
    public String buildPersonStanceDeterministicFallback(
            final PersonFocus personFocus,
            final List<RagSearchResult> results,
            final String queryText
    ) {
        if (personFocus == null) {
            return msg("chat.ai.clarify.need-context");
        }
        if (results == null || results.isEmpty()) {
            final String target = personFocusResolver.resolvePersonFocusTarget(personFocus);
            return msg("chat.ai.clarify.no-stance-for-target", target);
        }

        final String target = personFocusResolver.resolvePersonFocusTarget(personFocus);
        final PersonMeaningSnapshot snapshot = personSnapshotService.build(results, personFocus, queryText);
        final StringBuilder sb = new StringBuilder();

        final String interpretiveLead = buildPersonStanceInterpretiveLead(
                target,
                snapshot.repeatedTagCountMap(),
                snapshot.roleAxesKo(),
                snapshot.contentKindCountMap(),
                snapshot.linkedContextTagCountMap(),
                snapshot.chapterPrefixCountMap()
        );
        if (StringUtils.isNotBlank(interpretiveLead)) {
            sb.append(interpretiveLead);
        } else {
            sb.append(msg("chat.ai.fallback.person-stance.intro-no-lead", target));
        }
        sb.append(msg("chat.ai.fallback.person-stance.caveat"));

        final List<String> stanceSnippets = snapshot.evidenceSnippets();
        if (stanceSnippets != null && !stanceSnippets.isEmpty()) {
            final int snippetLimit = Math.min(stanceSnippets.size(), 3);
            sb.append(msg("chat.ai.fallback.person-stance.evidence-intro"))
                    .append(String.join(" / ", stanceSnippets.subList(0, snippetLimit)));
        }

        return sb.toString().trim();
    }

    /**
     * DREAM/DIARY/NOTE 비율을 person-meaning fallback 문장으로 포맷합니다.
     */
    String formatContentKindSpread(final Map<String, Integer> contentKindCountMap) {
        if (contentKindCountMap == null || contentKindCountMap.isEmpty()) return "";

        final List<String> parts = new ArrayList<>();
        appendContentKindPart(parts, contentKindCountMap, "DREAM", msg("chat.ai.fallback.content-kind.dream"));
        appendContentKindPart(parts, contentKindCountMap, "DIARY", msg("chat.ai.fallback.content-kind.diary"));
        appendContentKindPart(parts, contentKindCountMap, "NOTE", msg("chat.ai.fallback.content-kind.note"));
        for (final Map.Entry<String, Integer> entry : contentKindCountMap.entrySet()) {
            if (entry == null || entry.getValue() == null || entry.getValue() <= 0) continue;
            final String kind = StringUtils.defaultString(entry.getKey());
            if ("DREAM".equalsIgnoreCase(kind) || "DIARY".equalsIgnoreCase(kind) || "NOTE".equalsIgnoreCase(kind)) {
                continue;
            }
            parts.add(kind + "(" + entry.getValue() + ")");
        }
        return String.join(", ", parts);
    }

    /**
     * 기록 유형 한 항목을 fallback 문장 조각으로 추가합니다.
     */
    private void appendContentKindPart(
            final List<String> parts,
            final Map<String, Integer> contentKindCountMap,
            final String kind,
            final String label
    ) {
        for (final Map.Entry<String, Integer> entry : contentKindCountMap.entrySet()) {
            if (entry == null || entry.getValue() == null || entry.getValue() <= 0) continue;
            if (!kind.equalsIgnoreCase(StringUtils.defaultString(entry.getKey()))) continue;
            parts.add(label + "(" + entry.getValue() + ")");
            return;
        }
    }
}
