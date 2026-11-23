package io.nicheblog.dreamdiary.feature.journal.search;

import io.nicheblog.dreamdiary.feature.journal.entry.entity.JournalEntryEntity;
import io.nicheblog.dreamdiary.feature.journal.entry.spec.JournalEntrySpec;
import org.junit.jupiter.api.Test;
import javax.persistence.criteria.*;
import java.util.List;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** 후보 누락이나 조건 구성 실패가 조건 없는 전체 조회로 변하지 않는지 검증한다. */
class JournalSearchSpecTest {
    @Test void rejectsUnresolvedKeywords() {
        assertThrows(IllegalArgumentException.class, () -> new JournalEntrySpec().searchWith(
                Map.of("contentType","JOURNAL_DIARY","searchKeywords",List.of(JournalSearchTestDatabase.FIXTURE_TITLE))));
    }
    @Test void predicateFailurePropagatesInsteadOfDroppingAllFilters() {
        var spec=new JournalEntrySpec() {
            @Override public List<Predicate> getPredicateWithParams(Map<String,Object> params,
                    Root<JournalEntryEntity> root, CriteriaQuery<?> query, CriteriaBuilder builder) {
                throw new IllegalArgumentException("Invalid candidate condition");
            }
        };
        assertThrows(IllegalArgumentException.class, () -> spec.searchWith(Map.of()).toPredicate(null,null,null));
    }
    @Test void emptyCandidatesBuildFalsePredicate() throws Exception {
        Root<JournalEntryEntity> root=mock(Root.class,RETURNS_DEEP_STUBS);
        var builder=mock(CriteriaBuilder.class);
        var falsePredicate=mock(Predicate.class);
        when(builder.disjunction()).thenReturn(falsePredicate);
        var predicates=new JournalEntrySpec().getPredicateWithParams(
                Map.of("contentType","JOURNAL_DIARY","createdBy",JournalSearchTestDatabase.FIXTURE_OWNER,"entryIds",List.of()),root,null,builder);
        assertTrue(predicates.contains(falsePredicate));
    }
}
