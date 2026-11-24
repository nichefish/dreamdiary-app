package io.nicheblog.dreamdiary.feature.journal.search.service;

import io.nicheblog.dreamdiary.feature.journal.search.config.JournalSearchProperties;
import io.nicheblog.dreamdiary.feature.journal.search.port.JournalSearchLookup;
import io.nicheblog.dreamdiary.feature.journal.search.port.JournalSearchOutbox;
import io.nicheblog.dreamdiary.global.exception.ErrorCode;
import io.nicheblog.dreamdiary.global.exception.ServiceUnavailableException;
import lombok.RequiredArgsConstructor;
import lombok.extern.log4j.Log4j2;
import org.springframework.stereotype.Service;
import java.util.List;
import java.util.Objects;
import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchHit;

/** 사용자 소유 미반영 작업을 기다리고 키워드 후보를 단일 ES 경로에서 읽는다. */
@Service
@RequiredArgsConstructor
@Log4j2
public class JournalSearchQueryService {
    private final JournalSearchOutbox outbox;
    private final JournalSearchLookup lookup;
    private final JournalSearchProperties properties;

    /** 빈 항목·앞뒤 공백·중복을 제거해 API와 내부 조회가 같은 키워드를 사용하게 한다. */
    public static List<String> normalizeKeywords(List<String> keywords) {
        return keywords == null ? List.of() : keywords.stream().filter(Objects::nonNull).map(String::trim)
                .filter(value -> !value.isEmpty()).distinct().toList();
    }

    /** 지연·초기화 미완료·ES 실패를 정상 0건으로 바꾸지 않는다. */
    public List<Integer> findEntryIds(String owner, String contentType, List<String> rawKeywords) {
        return findMatches(owner, contentType, rawKeywords, false).stream().map(JournalSearchHit::entryId).toList();
    }

    /** 후보와 표시 정보를 같은 미반영 대기·재조회에 통과시켜 오래된 표시 근거를 반환하지 않는다. */
    public List<JournalSearchHit> findMatches(String owner, String contentType, List<String> rawKeywords, boolean includeSearchMatches) {
        if (owner == null || owner.isBlank()) throw new IllegalArgumentException("Journal search owner is required");
        List<String> keywords = normalizeKeywords(rawKeywords);
        if (keywords.isEmpty()) throw new IllegalArgumentException("Journal search keywords are required");
        long deadline = System.nanoTime() + properties.getSearchWaitTimeout().toNanos();
        try {
            while (true) {
                while (outbox.pendingCount(owner) > 0) {
                    if (System.nanoTime() >= deadline) throw notReady();
                    Thread.sleep(25);
                }
                var ids = lookup.findMatches(owner, contentType, keywords, includeSearchMatches);
                if (outbox.pendingCount(owner) == 0) return ids;
                if (System.nanoTime() >= deadline) throw notReady();
            }
        } catch (ServiceUnavailableException error) {
            throw error;
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw notReady();
        } catch (Exception error) {
            log.warn("Journal keyword search failed. errorType={}", error.getClass().getSimpleName());
            throw new ServiceUnavailableException(ErrorCode.JOURNAL_SEARCH_UNAVAILABLE, "journal.search.unavailable");
        }
    }

    private static ServiceUnavailableException notReady() {
        return new ServiceUnavailableException(ErrorCode.JOURNAL_SEARCH_NOT_READY, "journal.search.not-ready");
    }
}
