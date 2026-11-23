package io.nicheblog.dreamdiary.feature.journal.entry.spec;

import io.nicheblog.dreamdiary.feature.attachable._shared.spec.BaseAttachableSpec;
import io.nicheblog.dreamdiary.feature.attachable._shared.type.ContentType;
import io.nicheblog.dreamdiary.feature.journal.chapter.entity.JournalChapterSmpEntity;
import io.nicheblog.dreamdiary.feature.journal.day.entity.JournalDaySmpEntity;
import io.nicheblog.dreamdiary.feature.journal.entry.entity.JournalEntryEntity;
import io.nicheblog.dreamdiary.feature.journal.entry.service.policy.JournalEntryTagAxis;
import io.nicheblog.dreamdiary.feature.journal.entry.service.policy.JournalEntryTypePolicy;
import io.nicheblog.dreamdiary.global.util.date.DateUtils;
import org.apache.commons.collections4.CollectionUtils;
import org.apache.commons.lang3.StringUtils;

import javax.persistence.criteria.*;
import java.util.ArrayList;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

public class JournalEntrySpec extends BaseAttachableSpec<JournalEntryEntity> {

    /** 원시 키워드는 ES에서 해석하고 DB 조건 구성 실패는 조건 없는 조회로 바꾸지 않는다. */
    @Override
    public org.springframework.data.jpa.domain.Specification<JournalEntryEntity> searchWith(final Map<String,Object> input) {
        final Map<String,Object> params = new java.util.HashMap<>(input);
        final Object raw = params.remove("searchKeywords");
        if (raw != null && (!(raw instanceof List<?> list) || list.stream().anyMatch(value -> value != null && !value.toString().isBlank()))) {
            throw new IllegalArgumentException("Journal keywords must resolve ES candidates before DB filtering");
        }
        return (root, query, builder) -> {
            try {
                final List<Predicate> predicates = getPredicateWithParams(params,root,query,builder);
                postQuery(root,query,builder,params);
                return builder.and(predicates.toArray(new Predicate[0]));
            } catch (RuntimeException error) {
                throw error;
            } catch (Exception error) {
                throw new IllegalStateException("Journal search predicate construction failed");
            }
        };
    }


    /**
     * 조회 후 정렬 조건과 distinct 설정을 적용한다.
     *
     * @param root 조회 루트
     * @param query Criteria 쿼리
     * @param builder Criteria 빌더
     * @param searchParamMap 검색 파라미터
     */
    @Override
    public void postQuery(
            final Root<JournalEntryEntity> root,
            final CriteriaQuery<?> query,
            final CriteriaBuilder builder,
            final Map<String, Object> searchParamMap
    ) {
        final List<Order> order = new ArrayList<>();
        final Join<JournalEntryEntity, JournalChapterSmpEntity> chapterJoin = root.join("journalChapter", JoinType.INNER);
        final Join<JournalChapterSmpEntity, JournalDaySmpEntity> journalDayJoin = chapterJoin.join("journalDay", JoinType.INNER);
        final String sort = String.valueOf(searchParamMap.getOrDefault("sort", "desc")).toLowerCase();
        final String sortField = String.valueOf(searchParamMap.getOrDefault("sortField", "DATE")).toUpperCase();
        final boolean asc = "asc".equals(sort);
        final Expression<LocalDate> dateExp = journalDayJoin.get("journalDate");
        if ("TITLE".equals(sortField)) {
            /* 제목 정렬: 빈 제목(null/'')은 방향과 무관하게 항상 맨 뒤로 민다. 그다음 제목 asc/desc,
               동일 제목은 일자·챕터·엔트리 순번으로 안정화한다. */
            final Expression<String> titleExp = root.get("title");
            final Expression<Integer> emptyTitleLast = builder.<Integer>selectCase()
                    .when(builder.or(builder.isNull(titleExp), builder.equal(titleExp, "")), 1)
                    .otherwise(0);
            final Expression<String> titleLowerExp = builder.lower(titleExp);
            order.add(builder.asc(emptyTitleLast));
            order.add(asc ? builder.asc(titleLowerExp) : builder.desc(titleLowerExp));
            order.add(builder.desc(dateExp));
        } else {
            order.add(asc ? builder.asc(dateExp) : builder.desc(dateExp));
        }
        order.add(builder.asc(chapterJoin.get("sortOrder")));
        order.add(builder.asc(root.get("sortOrder")));
        query.orderBy(order);
        query.distinct(true);
    }

    /**
     * 검색 파라미터를 기반으로 엔트리 조회 Predicate 목록을 구성한다.
     *
     * @param searchParamMap 검색 파라미터
     * @param root 조회 루트
     * @param query Criteria 쿼리
     * @param builder Criteria 빌더
     * @return Predicate 목록
     * @throws Exception 변환/해석 중 예외
     */
    @Override
    public List<Predicate> getPredicateWithParams(
            final Map<String, Object> searchParamMap,
            final Root<JournalEntryEntity> root,
            final CriteriaQuery<?> query,
            final CriteriaBuilder builder
    ) throws Exception {

        final List<Predicate> predicate = new ArrayList<>();
        final ContentType contentType = resolveContentType(searchParamMap);
        final Join<JournalEntryEntity, JournalChapterSmpEntity> chapterJoin = root.join("journalChapter", JoinType.INNER);
        final Join<JournalChapterSmpEntity, JournalDaySmpEntity> journalDayJoin = chapterJoin.join("journalDay", JoinType.INNER);
        final Expression<LocalDate> effectiveDtExp = journalDayJoin.get("journalDate");
        final String createdBy = resolveCreatedBy(searchParamMap);
        predicate.add(buildListContentTypePredicate(builder, root, contentType));

        for (final String key : searchParamMap.keySet()) {
            /* contentType 은 buildListContentTypePredicate 로 이미 스코프했다. default equal 에 들어가면 일기 축 OR 가 깨진다. */
            if ("sort".equals(key) || "sortField".equals(key) || "contentType".equals(key)) continue;

            final Object value = searchParamMap.get(key);
            switch (key) {
                case "searchStartDt":
                    predicate.add(builder.greaterThanOrEqualTo(effectiveDtExp, DateUtils.asLocalDate(value)));
                    continue;
                case "searchEndDt":
                    predicate.add(builder.lessThanOrEqualTo(effectiveDtExp, DateUtils.asLocalDate(value)));
                    continue;
                case "yy":
                    final Integer yy = (Integer) value;
                    if (yy != 9999) predicate.add(builder.equal(journalDayJoin.get(key), yy));
                    continue;
                case "mnth":
                    final Integer mnth = (Integer) value;
                    if (mnth != 99) predicate.add(builder.equal(journalDayJoin.get(key), mnth));
                    continue;
                case "journalDayId":
                    predicate.add(builder.equal(journalDayJoin.get("id"), value));
                    continue;
                case "journalChapterId":
                    predicate.add(builder.equal(chapterJoin.get("id"), value));
                    continue;
                case "refContentType":
                    // Reflection 한정 서브 facet. REFLECTION 검색에서만 target 유형으로 필터한다.
                    // Reflection 은 대상 필수(About-A)라 대상 없는(INDEPENDENT) 선택지는 없다.
                    if (value == null || contentType != ContentType.JOURNAL_REFLECTION) continue;
                    final String refCtValue = value.toString().trim();
                    if (refCtValue.isEmpty()) continue;
                    predicate.add(builder.equal(root.get("refContentType"), ContentType.get(refCtValue)));
                    continue;
                case "title":
                    /* 제목 전용 검색: 키워드(제목+본문)와 달리 제목만 LIKE 매칭한다. */
                    if (value == null) continue;
                    final String titleKeyword = value.toString().trim().toLowerCase();
                    if (StringUtils.isEmpty(titleKeyword)) continue;
                    predicate.add(builder.like(builder.lower(root.get("title")), "%" + titleKeyword + "%"));
                    continue;
                case "entryIds":
                    if (!(value instanceof List<?> ids)) throw new IllegalArgumentException("Journal search candidates must be a list");
                    predicate.add(ids.isEmpty() ? builder.disjunction() : root.get("id").in(ids));
                    continue;
                case "tagId":
                    resolveTagIdPredicate(predicate, root, builder, value, createdBy, JournalEntryTagAxis.searchScopeKeys(contentType));
                    continue;
                case "tagIds":
                    resolveTagIdsPredicate(predicate, root, query, builder, value, createdBy, JournalEntryTagAxis.searchScopeKeys(contentType));
                    continue;
                case "states":
                    resolveStatesPredicate(predicate, root, query, builder, value, createdBy, JournalEntryTagAxis.searchScopeKeys(contentType));
                    break;
                default:
                    try {
                        predicate.add(builder.equal(root.get(key), value));
                    } catch (final Exception e) {
                        log.info("unable to locate attribute '{}' while trying root.get(key).", key);
                    }
            }
        }

        return predicate;
    }

    /**
     * 목록 검색의 contentType 스코프.
     * 검색 결과 행은 요청 타입의 Primary 엔트리(일기·꿈·노트)만이다. Reflection 은 별도 Aggregate
     * (journal_reflection)이고 대상 필수(About-A)라 검색 결과 행이 되지 않으며, 키워드 검색 시
     * ES의 직접 Reflection 본문 투영을 통해 대상 원문의 후보 ID에만 기여한다.
     *
     * @param builder Criteria 빌더
     * @param root 엔트리 루트
     * @param contentType 요청 검색 타입
     * @return contentType 스코프 Predicate
     */
    private Predicate buildListContentTypePredicate(
            final CriteriaBuilder builder,
            final Root<JournalEntryEntity> root,
            final ContentType contentType
    ) {
        return builder.equal(root.get("contentType"), contentType.key);
    }

    /**
     * 검색 파라미터에서 엔트리용 콘텐츠 타입을 해석한다.
     *
     * @param searchParamMap 검색 파라미터
     * @return 엔트리 콘텐츠 타입
     */
    private ContentType resolveContentType(final Map<String, Object> searchParamMap) {
        final Object value = searchParamMap.get("contentType");
        final ContentType contentType = value instanceof ContentType type
                ? type
                : ContentType.get(value != null ? value.toString() : null);
        if (!JournalEntryTypePolicy.isEntryType(contentType)) {
            throw new IllegalArgumentException("contentType is required for journal entry search.");
        }
        return contentType;
    }

}
