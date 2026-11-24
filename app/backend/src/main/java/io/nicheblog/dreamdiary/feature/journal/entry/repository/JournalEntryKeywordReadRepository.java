package io.nicheblog.dreamdiary.feature.journal.entry.repository;

import io.nicheblog.dreamdiary.feature.journal.entry.entity.JournalEntryEntity;
import io.nicheblog.dreamdiary.feature.journal.entry.spec.JournalEntrySpec;
import io.nicheblog.dreamdiary.feature.attachable._shared.type.ContentType;
import io.nicheblog.dreamdiary.feature.journal.entry.service.policy.JournalEntryTypePolicy;
import io.nicheblog.dreamdiary.global.util.cmm.CmmUtils;
import org.springframework.stereotype.Repository;
import javax.persistence.EntityManager;
import javax.persistence.PersistenceContext;
import javax.persistence.criteria.Selection;
import java.util.*;

/** 키워드 후보의 DB 조건·정렬과 원본 엔트리 조회를 담당한다. */
@Repository
public class JournalEntryKeywordReadRepository {
    @PersistenceContext
    private EntityManager entityManager;

    /**
     * 기존 조건·정렬·중복 제거를 ID/정렬값에 적용한 뒤 본문을 정렬 없이 읽는다.
     * 호출 서비스가 두 조회와 DTO 매핑을 같은 읽기 snapshot으로 묶는다.
     */
    public List<JournalEntryEntity> findOrdered(final Map<String,Object> params) throws Exception {
        final Object owner=params.get("createdBy"), rawType=params.get("contentType"), candidates=params.get("entryIds");
        final ContentType type=rawType instanceof ContentType value ? value : ContentType.get(rawType == null ? null : rawType.toString());
        if (!(owner instanceof String username) || username.isBlank() || !JournalEntryTypePolicy.isEntryType(type)
                || !(candidates instanceof List<?> candidateIds) || candidateIds.stream().anyMatch(id -> !(id instanceof Integer))) {
            throw new IllegalArgumentException("Scoped journal keyword candidates are required");
        }
        // 빈 후보는 SQL을 실행하지 않고 종료한다.
        if (candidateIds.isEmpty()) return List.of();
        final var filtered=CmmUtils.filterParamMap(new HashMap<>(params));
        final var builder=entityManager.getCriteriaBuilder();
        final var selection=builder.createTupleQuery();
        final var root=selection.from(JournalEntryEntity.class);
        selection.where(new JournalEntrySpec().searchWith(filtered).toPredicate(root,selection,builder));
        final List<Selection<?>> columns=new ArrayList<>();
        columns.add(root.get("id"));
        // DISTINCT와 ORDER BY에 같은 식을 사용한다. 제목의 CASE/lower와 보조 정렬도 정본에서 받는다.
        selection.getOrderList().forEach(order -> columns.add(order.getExpression()));
        selection.multiselect(columns);
        final List<Integer> ids=entityManager.createQuery(selection).getResultList().stream()
                .map(tuple -> tuple.get(0,Integer.class)).toList();
        if (ids.isEmpty()) return List.of();

        final var hydration=builder.createQuery(JournalEntryEntity.class);
        final var entry=hydration.from(JournalEntryEntity.class);
        hydration.select(entry).where(entry.get("id").in(ids),builder.equal(entry.get("createdBy"),username),
                builder.equal(entry.get("contentType"),type.key),builder.isNull(entry.get("deletedAt")));
        final Map<Integer,JournalEntryEntity> byId=new HashMap<>();
        entityManager.createQuery(hydration).getResultList().forEach(value -> byId.put(value.getId(),value));
        final List<JournalEntryEntity> ordered=new ArrayList<>(ids.size());
        for (Integer id:ids) {
            final var value=byId.get(id);
            if (value == null) throw new IllegalStateException("Journal keyword snapshot could not hydrate its selection");
            ordered.add(value);
        }
        return ordered;
    }
}
