package io.nicheblog.dreamdiary.feature.journal.entry.service.helper;

import io.nicheblog.dreamdiary.feature.attachable.state.StateKey;
import io.nicheblog.dreamdiary.feature.attachable.state.model.cmpstn.StateCmpstn;
import io.nicheblog.dreamdiary.feature.journal._shared.state.JournalState;
import io.nicheblog.dreamdiary.feature.journal._shared.state.JournalStateApplier;
import io.nicheblog.dreamdiary.feature.journal.entry.model.JournalEntryDto;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** 월·주간 캐시의 Reflection 표시 선호를 임베드 DTO로 병합하는 계약을 검증한다. */
class JournalReflectionDisplayStateTest {
    private static final int FIXTURE_PARENT_ID = 101;
    private static final int FIXTURE_REFLECTION_ID = 201;

    /** 캐시 갱신 후 재조회는 펼침 고정을 보존하고, 완료 뒤에는 접힘만 남긴다. */
    @Test
    void cacheMergePreservesExpandedAndThenAppliesCompletion() {
        final var reflection = JournalEntryDto.builder().id(FIXTURE_REFLECTION_ID)
                .state(new StateCmpstn()).contentType("JOURNAL_REFLECTION").build();
        final var parent = JournalEntryDto.builder().id(FIXTURE_PARENT_ID)
                .state(new StateCmpstn()).reflectionList(List.of(reflection)).build();
        final var cached = JournalState.builder().imprtc(true).build();
        final var reflectionMap = Map.of(FIXTURE_REFLECTION_ID, cached);

        JournalStateApplier.apply(cached, StateKey.EXPANDED, true);
        JournalEntryStateViewHelper.applyStates(List.of(parent), Map.of(), reflectionMap);
        assertEquals(Set.of("EXPANDED", "IMPRTC"), keys(reflection));

        JournalStateApplier.apply(cached, StateKey.EXPANDED, false);
        JournalStateApplier.apply(cached, StateKey.COLLAPSED, true);
        JournalEntryStateViewHelper.applyStates(List.of(parent), Map.of(), reflectionMap);
        assertEquals(Set.of("COLLAPSED", "IMPRTC"), keys(reflection));
    }

    private Set<String> keys(JournalEntryDto dto) {
        return dto.getState().getList().stream().map(state -> state.getStateKey()).collect(Collectors.toSet());
    }
}
