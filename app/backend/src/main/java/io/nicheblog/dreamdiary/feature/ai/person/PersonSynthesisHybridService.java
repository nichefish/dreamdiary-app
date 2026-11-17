package io.nicheblog.dreamdiary.feature.ai.person;

import static io.nicheblog.dreamdiary.feature.ai.response.InternalRecordCitationCleaner.stripInternalRecordCitations;

import io.nicheblog.dreamdiary.feature.ai.client.OllamaClient;
import io.nicheblog.dreamdiary.feature.ai.model.AiChatMessage;
import io.nicheblog.dreamdiary.feature.ai.rag.RagIntent;
import io.nicheblog.dreamdiary.feature.journal.embedding.model.RagSearchResult;
import lombok.RequiredArgsConstructor;
import lombok.extern.log4j.Log4j2;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * Path C person SYNTHESIS hybrid 오케스트레이션.
 *
 * <p>스냅샷 프롬프트·LLM 호출·rule-primary 폴백·재시도 프롬프트를 담당한다.
 * 언어·person 가드 구현은 {@link PersonSynthesisGuardPort}로 주입받으며,
 * 세션 메시지 로딩은 chat 오케스트레이터가 수행한다.</p>
 *
 * <p>프롬프트 조립은 {@link PersonSynthesisPromptBuilder}, 규칙 응답 조립은
 * {@link PersonSynthesisResponseBuilder}에 위임하고 호출·가드·재시도 순서를 소유한다.</p>
 */
@Component
@RequiredArgsConstructor
@Log4j2
public class PersonSynthesisHybridService {

    private final OllamaClient ollamaClient;
    private final PersonSynthesisResponseBuilder responseBuilder;
    private final PersonSynthesisPromptBuilder promptBuilder;


    /**
     * SYNTHESIS person 질문은 스냅샷 hybrid(LLM 해석 + rule-primary 폴백) 경로를 탑니다.
     */
    public boolean shouldUsePathC(
            final PersonFocus personFocus,
            final RagIntent intent,
            final String queryText
    ) {
        return intent == RagIntent.SYNTHESIS
                && personFocus != null
                && PersonQueryClassifier.isPersonMeaningQuery(queryText);
    }

    /**
     * person SYNTHESIS: 서버 스냅샷 집계 후 LLM 해석 1회를 시도하고, 가드 실패 시 RULE_PRIMARY로 폴백합니다.
     *
     * <p>세션 메시지 로딩은 chat 오케스트레이터가 담당하며, 이미 변환된 {@link AiChatMessage} 목록을 받는다.</p>
     */
    public PersonSynthesisResult resolveHybrid(
            final Integer sessionId,
            final String message,
            final RagIntent intent,
            final PersonFocus personFocus,
            final List<RagSearchResult> results,
            final List<AiChatMessage> context,
            final PersonSynthesisGuardPort guard
    ) throws Exception {
        final String rulePrimaryFallback = responseBuilder.buildRulePrimaryPersonSynthesisResponse(personFocus, results, message);
        if (personFocus == null
                || results == null
                || results.isEmpty()) {
            return new PersonSynthesisResult(rulePrimaryFallback, "RULE_PRIMARY", "empty_tagged_sources");
        }

        final String systemPrompt = promptBuilder.buildHybridSystemPrompt(personFocus, results, message);
        final List<AiChatMessage> hybridContext = context == null ? List.of() : context;

        String rawResponse = ollamaClient.chat(systemPrompt, hybridContext);
        if (guard.containsDisallowedHanScript(rawResponse)) {
            log.warn("AI person synthesis hybrid language guard retry. sessionId={}", sessionId);
            rawResponse = ollamaClient.chat(systemPrompt + guard.languageRetryPrompt(), hybridContext);
        }

        String strippedResponse = stripInternalRecordCitations(rawResponse);
        if (guard.containsDisallowedHanScript(strippedResponse)) {
            log.warn("AI person synthesis hybrid language fallback to rule-primary. sessionId={}", sessionId);
            return new PersonSynthesisResult(rulePrimaryFallback, "RULE_PRIMARY", "language_guard");
        }
        if (!guard.isDegradedPersonResponse(strippedResponse, personFocus, results, intent, message)) {
            return new PersonSynthesisResult(strippedResponse, "PERSON_SYNTHESIS_HYBRID", null);
        }

        final String firstGuardDetail = guard.describePersonGuardFailure(
                strippedResponse, personFocus, results, intent, message);
        log.warn("AI person synthesis hybrid degraded, retrying once. sessionId={}, guardDetail={}",
                sessionId, firstGuardDetail);
        final String retryResponse = stripInternalRecordCitations(ollamaClient.chat(
                systemPrompt + promptBuilder.buildPersonMeaningRetryPrompt(personFocus, results, message, firstGuardDetail),
                hybridContext
        ));
        if (!guard.containsDisallowedHanScript(retryResponse)
                && !guard.isDegradedPersonResponse(retryResponse, personFocus, results, intent, message)) {
            return new PersonSynthesisResult(retryResponse, "PERSON_SYNTHESIS_HYBRID", null);
        }

        final String retryGuardDetail = guard.describePersonGuardFailure(
                retryResponse, personFocus, results, intent, message);
        log.warn("AI person synthesis hybrid guard failed, rule-primary fallback. sessionId={}, guardDetail={}, retryGuardDetail={}",
                sessionId, firstGuardDetail, retryGuardDetail);
        return new PersonSynthesisResult(rulePrimaryFallback, "RULE_PRIMARY", firstGuardDetail, retryGuardDetail);
    }


}
