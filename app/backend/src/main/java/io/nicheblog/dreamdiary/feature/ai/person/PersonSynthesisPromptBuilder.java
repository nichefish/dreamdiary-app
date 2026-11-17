package io.nicheblog.dreamdiary.feature.ai.person;

import io.nicheblog.dreamdiary.feature.journal.embedding.model.RagSearchResult;
import io.nicheblog.dreamdiary.global.util.MessageUtils;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * 인물 질문의 시스템 프롬프트·스냅샷 블록·가드 재시도 프롬프트를 조립한다.
 *
 * <p>질문 유형별 스냅샷을 사용하고, 해석·표시 문구는 {@link PersonSynthesisResponseBuilder}와 공유한다.
 * LLM 호출과 응답 가드는 호출자가 소유한다.</p>
 */
@Component
@RequiredArgsConstructor
public class PersonSynthesisPromptBuilder {

    private final PersonSnapshotService personSnapshotService;
    private final PersonFocusResolver personFocusResolver;
    private final PersonSynthesisResponseBuilder responseBuilder;

    /**
     * chat.ai.* 카탈로그 메시지를 현재 locale로 조회한다.
     *
     * <p>{@link MessageUtils#getMessage(String, Object[])}는 가변인자가 아니라 배열을 받으므로
     * hybrid 프롬프트 빌더에서 varargs 헬퍼로 감싼다.</p>
     */
    private String msg(final String key, final Object... args) {
        return MessageUtils.getMessage(key, args);
    }

    /**
     * person SYNTHESIS hybrid 경로용 시스템 프롬프트를 만듭니다.
     *
     * <p>전체 RAG 덤프 대신 {@link PersonMeaningSnapshot}만 전달합니다. 태도 질문은 rich-trust 자유 산문을
     * 안내하고 최소 게이트만 적용합니다.
     * 등장(appearance) 질문은 현행대로 4섹션 형식을 프롬프트로 안내합니다.</p>
     */
    public String buildHybridSystemPrompt(
            final PersonFocus personFocus,
            final List<RagSearchResult> results,
            final String queryText
    ) {
        final StringBuilder sb = new StringBuilder();
        sb.append(msg("chat.ai.guard.response-rules"));
        sb.append(msg("chat.ai.prompt.rag.hybrid.header"));
        sb.append(msg("chat.ai.prompt.rag.hybrid.rule.snapshot-only"));
        sb.append(msg("chat.ai.prompt.rag.hybrid.rule.no-internal-fields"));
        sb.append(msg("chat.ai.prompt.rag.hybrid.rule.tag-hash-only"));
        sb.append(msg("chat.ai.prompt.rag.hybrid.rule.context-followup"));

        if (PersonQueryClassifier.isPersonAttitudeQuery(queryText)) {
            sb.append(msg("chat.ai.prompt.rag.hybrid.stance.opening"));
            sb.append(msg("chat.ai.prompt.rag.hybrid.stance.evidence"));
            sb.append(msg("chat.ai.prompt.rag.hybrid.stance.format-free"));
            sb.append(msg("chat.ai.prompt.rag.hybrid.stance.ground-only"));
            sb.append(msg("chat.ai.prompt.rag.hybrid.stance.continue-interpretation"));
            sb.append(msg("chat.ai.prompt.rag.hybrid.stance.length"));
        } else if (PersonQueryClassifier.isPersonAppearanceQuery(queryText)) {
            sb.append(msg("chat.ai.prompt.rag.hybrid.appearance.question"));
            sb.append(msg("chat.ai.prompt.rag.hybrid.appearance.format"));
            sb.append(msg("chat.ai.prompt.rag.hybrid.appearance.forbidden"));
        } else {
            sb.append(msg("chat.ai.prompt.rag.hybrid.meaning.question"));
            sb.append(msg("chat.ai.prompt.rag.hybrid.meaning.guide"));
        }

        sb.append(msg("chat.ai.prompt.rag.hybrid.snapshot.header"));
        appendPersonSynthesisSnapshotBlock(sb, personFocus, results, queryText);
        return sb.toString().trim();
    }

    /**
     * hybrid LLM에 전달할 person-meaning 스냅샷 블록을 조립합니다.
     */
    private void appendPersonSynthesisSnapshotBlock(
            final StringBuilder sb,
            final PersonFocus personFocus,
            final List<RagSearchResult> results,
            final String queryText
    ) {
        if (personFocus == null) return;

        final PersonMeaningSnapshot snapshot = personSnapshotService.build(results, personFocus, queryText);
        final String target = personFocusResolver.resolvePersonFocusTarget(personFocus);

        sb.append(msg("chat.ai.prompt.rag.hybrid.snapshot.label.target"))
                .append(": ")
                .append(StringUtils.defaultString(target))
                .append('\n');

        if (!snapshot.repeatedTagCountMap().isEmpty()) {
            sb.append(msg("chat.ai.prompt.rag.hybrid.snapshot.label.repeated-tags"))
                    .append(": ")
                    .append(responseBuilder.formatTopTagsForDisplay(snapshot.repeatedTagCountMap(), 8))
                    .append('\n');
        }
        if (!snapshot.linkedContextTagCountMap().isEmpty()) {
            sb.append(msg("chat.ai.prompt.rag.hybrid.snapshot.label.linked-context"))
                    .append(": ")
                    .append(responseBuilder.formatTopTagsForDisplay(snapshot.linkedContextTagCountMap(), 8))
                    .append('\n');
        }
        if (!snapshot.chapterPrefixCountMap().isEmpty()) {
            sb.append(msg("chat.ai.prompt.rag.hybrid.snapshot.label.chapter-prefix"))
                    .append(": ")
                    .append(responseBuilder.formatChapterPrefixSpread(snapshot.chapterPrefixCountMap()))
                    .append('\n');
        }
        if (!snapshot.roleAxesKo().isEmpty()) {
            sb.append(msg("chat.ai.prompt.rag.hybrid.snapshot.label.role-axes"))
                    .append(": ")
                    .append(String.join(", ", snapshot.roleAxesKo()))
                    .append('\n');
        }
        if (!snapshot.contentKindCountMap().isEmpty()) {
            sb.append(msg("chat.ai.prompt.rag.hybrid.snapshot.label.content-kind"))
                    .append(": ")
                    .append(responseBuilder.formatContentKindSpread(snapshot.contentKindCountMap()))
                    .append('\n');
        }
        if (StringUtils.isNotBlank(snapshot.firstDate()) || StringUtils.isNotBlank(snapshot.lastDate())) {
            sb.append(msg(
                    "chat.ai.prompt.rag.hybrid.snapshot.label.period",
                    StringUtils.defaultIfBlank(snapshot.firstDate(), "?"),
                    StringUtils.defaultIfBlank(snapshot.lastDate(), "?")
            ));
        }
        if (!snapshot.evidenceSnippets().isEmpty()) {
            final String evidenceLabel = PersonQueryClassifier.isPersonAttitudeQuery(queryText)
                    ? msg("chat.ai.prompt.rag.hybrid.snapshot.label.evidence")
                    : msg("chat.ai.prompt.rag.hybrid.snapshot.label.evidence-short");
            sb.append(evidenceLabel).append(": ")
                    .append(String.join(" | ", snapshot.evidenceSnippets()))
                    .append('\n');
        }

        final String interpretiveSeed;
        if (PersonQueryClassifier.isPersonAttitudeQuery(queryText)) {
            interpretiveSeed = responseBuilder.buildPersonStanceInterpretiveLead(
                    target,
                    snapshot.repeatedTagCountMap(),
                    snapshot.roleAxesKo(),
                    snapshot.contentKindCountMap(),
                    snapshot.linkedContextTagCountMap(),
                    snapshot.chapterPrefixCountMap()
            );
        } else if (PersonQueryClassifier.isPersonAppearanceQuery(queryText)) {
            interpretiveSeed = responseBuilder.buildPersonAppearanceInterpretiveLead(
                    target,
                    snapshot.repeatedTagCountMap(),
                    snapshot.roleAxesKo(),
                    snapshot.contentKindCountMap(),
                    snapshot.linkedContextTagCountMap(),
                    snapshot.chapterPrefixCountMap()
            );
        } else {
            interpretiveSeed = responseBuilder.buildPersonMeaningInterpretiveLead(
                    target,
                    snapshot.repeatedTagCountMap(),
                    snapshot.roleAxesKo(),
                    snapshot.contentKindCountMap(),
                    snapshot.linkedContextTagCountMap(),
                    snapshot.chapterPrefixCountMap()
            );
        }
        if (StringUtils.isNotBlank(interpretiveSeed)) {
            sb.append(msg("chat.ai.prompt.rag.hybrid.snapshot.label.interpretive-seed"))
                    .append(": ")
                    .append(interpretiveSeed)
                    .append('\n');
        }
    }

    /**
     * 1차 답변이 거부된 구체 사유를 재시도 프롬프트에 반영합니다.
     *
     * <p>describePersonGuardFailure 코드와 동일한 토큰을 사용합니다.</p>
     */
    private void appendPersonGuardRetryHint(final StringBuilder sb, final String guardDetail) {
        if (StringUtils.isBlank(guardDetail)) {
            return;
        }
        sb.append(msg("chat.ai.prompt.rag.retry.guard-detail-label", guardDetail));
        switch (guardDetail) {
            case "person_stance_too_short" -> sb.append(
                    msg("chat.ai.prompt.rag.retry.hint.person-stance-too-short"));
            case "person_stance_scaffold_leak" -> sb.append(
                    msg("chat.ai.prompt.rag.retry.hint.person-stance-scaffold-leak"));
            case "person_stance_generic_bucket" -> sb.append(
                    msg("chat.ai.prompt.rag.retry.hint.person-stance-generic-bucket"));
            case "person_meaning_hollow" -> sb.append(
                    msg("chat.ai.prompt.rag.retry.hint.person-meaning-hollow"));
            case "language_guard" -> sb.append(
                    msg("chat.ai.prompt.rag.retry.hint.language-guard"));
            case "empty_response" -> sb.append(
                    msg("chat.ai.prompt.rag.retry.hint.empty-response"));
            default -> sb.append(msg("chat.ai.prompt.rag.retry.hint.default"));
        }
    }

    /**
     * Builds a one-shot retry prompt when person-meaning hollow guard rejects the first LLM answer.
     */
    public String buildPersonMeaningRetryPrompt(
            final PersonFocus personFocus,
            final List<RagSearchResult> results,
            final String queryText,
            final String guardDetail
    ) {
        if (PersonQueryClassifier.isPersonAttitudeQuery(queryText)) {
            return buildPersonStanceRetryPrompt(personFocus, results, queryText, guardDetail);
        }
        final StringBuilder sb = new StringBuilder();
        sb.append(msg("chat.ai.prompt.rag.retry.meaning.header"));
        appendPersonGuardRetryHint(sb, guardDetail);
        sb.append(msg("chat.ai.prompt.rag.retry.meaning.rejected"));
        sb.append(msg("chat.ai.prompt.rag.retry.meaning.cite-required"));
        sb.append(msg("chat.ai.prompt.rag.retry.meaning.no-generic-bucket"));

        if (personFocus != null) {
            final PersonMeaningSnapshot snapshot = personSnapshotService.build(results, personFocus, null);
            if (!snapshot.repeatedTagCountMap().isEmpty()) {
                sb.append(msg("chat.ai.prompt.rag.retry.label.person-tags"))
                        .append(": ")
                        .append(responseBuilder.formatTopTags(snapshot.repeatedTagCountMap(), 4))
                        .append('\n');
            }
            if (!snapshot.linkedContextTagCountMap().isEmpty()) {
                sb.append(msg("chat.ai.prompt.rag.retry.label.linked-context"))
                        .append(": ")
                        .append(responseBuilder.formatTopTags(snapshot.linkedContextTagCountMap(), 4))
                        .append('\n');
            }
            if (!snapshot.chapterPrefixCountMap().isEmpty()) {
                sb.append(msg("chat.ai.prompt.rag.retry.label.chapter-prefix"))
                        .append(": ")
                        .append(responseBuilder.formatChapterPrefixSpread(snapshot.chapterPrefixCountMap()))
                        .append('\n');
            }
            if (!snapshot.contentKindCountMap().isEmpty()) {
                sb.append(msg("chat.ai.prompt.rag.retry.label.content-kind"))
                        .append(": ")
                        .append(responseBuilder.formatContentKindSpread(snapshot.contentKindCountMap()))
                        .append('\n');
            }
        }
        return sb.toString();
    }

    /**
     * 태도 질문 "풍부 신뢰"(Option A) 답이 rich 게이트(빈 일반론·너무 짧음·스캐폴드 유출)로 거부됐을 때 1회 재시도 프롬프트.
     *
     * <p>변경 전: 4섹션 형식·anti-톤 규제를 다시 강제. 변경 후: 형식 강제를 없애고 근거 장면 인용과
     * 2인칭 비춤만 요구해 Option A 계약과 일치시킨다.</p>
     */
    /**
     * 태도 질문 "풍부 신뢰"(Option A) 답이 rich 게이트로 거부됐을 때 1회 재시도 프롬프트.
     *
     * <p>형식 강제를 없애고 근거 장면 인용과 2인칭 비춤만 요구해 Option A 계약과 일치시킨다.</p>
     */
    private String buildPersonStanceRetryPrompt(
            final PersonFocus personFocus,
            final List<RagSearchResult> results,
            final String queryText,
            final String guardDetail
    ) {
        final StringBuilder sb = new StringBuilder();
        sb.append(msg("chat.ai.prompt.rag.retry.stance.header"));
        appendPersonGuardRetryHint(sb, guardDetail);
        sb.append(msg("chat.ai.prompt.rag.retry.stance.weak-evidence"));
        sb.append(msg("chat.ai.prompt.rag.retry.stance.honest-summary"));
        sb.append(msg("chat.ai.prompt.rag.retry.stance.opening-format"));
        sb.append(msg("chat.ai.prompt.rag.retry.stance.no-fabrication"));

        if (personFocus != null) {
            final PersonMeaningSnapshot snapshot = personSnapshotService.build(results, personFocus, queryText);
            final String interpretiveLead = responseBuilder.buildPersonStanceInterpretiveLead(
                    personFocusResolver.resolvePersonFocusTarget(personFocus),
                    snapshot.repeatedTagCountMap(),
                    snapshot.roleAxesKo(),
                    snapshot.contentKindCountMap(),
                    snapshot.linkedContextTagCountMap(),
                    snapshot.chapterPrefixCountMap()
            );
            if (StringUtils.isNotBlank(interpretiveLead)) {
                sb.append(msg("chat.ai.prompt.rag.retry.label.interpretive-seed"))
                        .append(": ")
                        .append(interpretiveLead)
                        .append('\n');
            }
            if (!snapshot.repeatedTagCountMap().isEmpty()) {
                sb.append(msg("chat.ai.prompt.rag.retry.label.person-tags"))
                        .append(": ")
                        .append(responseBuilder.formatTopTags(snapshot.repeatedTagCountMap(), 6))
                        .append('\n');
            }
            if (!snapshot.linkedContextTagCountMap().isEmpty()) {
                sb.append(msg("chat.ai.prompt.rag.retry.label.linked-context"))
                        .append(": ")
                        .append(responseBuilder.formatTopTags(snapshot.linkedContextTagCountMap(), 4))
                        .append('\n');
            }
            if (!snapshot.roleAxesKo().isEmpty()) {
                sb.append(msg("chat.ai.prompt.rag.retry.label.role-axes"))
                        .append(": ")
                        .append(String.join(", ", snapshot.roleAxesKo()))
                        .append('\n');
            }
            if (!snapshot.contentKindCountMap().isEmpty()) {
                sb.append(msg("chat.ai.prompt.rag.retry.label.content-kind"))
                        .append(": ")
                        .append(responseBuilder.formatContentKindSpread(snapshot.contentKindCountMap()))
                        .append('\n');
            }
            if (!snapshot.evidenceSnippets().isEmpty()) {
                sb.append(msg("chat.ai.prompt.rag.retry.label.evidence"))
                        .append(": ")
                        .append(String.join(" | ", snapshot.evidenceSnippets()))
                        .append('\n');
            }
        }
        return sb.toString();
    }
}
