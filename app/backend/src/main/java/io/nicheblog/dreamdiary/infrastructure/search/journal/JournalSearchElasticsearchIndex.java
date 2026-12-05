package io.nicheblog.dreamdiary.infrastructure.search.journal;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import co.elastic.clients.elasticsearch._types.ElasticsearchException;
import co.elastic.clients.elasticsearch._types.Refresh;
import co.elastic.clients.elasticsearch._types.VersionType;
import co.elastic.clients.elasticsearch.indices.Alias;
import co.elastic.clients.elasticsearch._types.SortOrder;
import co.elastic.clients.elasticsearch._types.query_dsl.Operator;
import co.elastic.clients.elasticsearch._types.query_dsl.Query;
import co.elastic.clients.json.JsonData;
import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchDocument;
import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchWrite;
import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchHit;
import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchMatch;
import co.elastic.clients.elasticsearch.core.search.Highlight;
import co.elastic.clients.elasticsearch.core.search.HighlighterType;
import co.elastic.clients.elasticsearch.core.search.HighlighterEncoder;
import co.elastic.clients.elasticsearch.core.search.Hit;
import io.nicheblog.dreamdiary.feature.journal.search.port.JournalSearchIndex;
import io.nicheblog.dreamdiary.feature.journal.search.port.JournalSearchLookup;
import io.nicheblog.dreamdiary.feature.journal.search.port.JournalSearchIndexMaintenance;
import io.nicheblog.dreamdiary.global.exception.ServiceUnavailableException;
import io.nicheblog.dreamdiary.global.exception.ErrorCode;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.util.List;
import java.util.ArrayList;
import java.util.Map;
import java.util.Arrays;
import java.util.EnumSet;

/** 공식 Java API client로 정본 매핑·alias·원본 버전을 검증하고 검색 투영을 반영한다. */
@Component
public class JournalSearchElasticsearchIndex implements JournalSearchIndex, JournalSearchLookup, JournalSearchIndexMaintenance {
    public static final String INDEX_NAME = "dreamdiary-journal-entry-v1";
    public static final String ALIAS = "dreamdiary-journal-entry";
    private static final String CONTRACT = "dreamdiary-journal-entry-v1";
    private final ElasticsearchClient client;
    private final String indexName;
    private final String alias;
    private volatile boolean prepared;

    /** 애플리케이션은 정본에 지정된 index·alias 하나를 사용한다. */
    @Autowired
    public JournalSearchElasticsearchIndex(ElasticsearchClient client) {
        this(client, INDEX_NAME, ALIAS);
    }

    /** 통합 테스트가 운영 alias와 격리된 가상 index를 사용하도록 패키지 내부에서 주입한다. */
    JournalSearchElasticsearchIndex(ElasticsearchClient client, String indexName, String alias) {
        this.client = client;
        this.indexName = indexName;
        this.alias = alias;
    }

    /** 정본 매핑을 준비한 뒤 요청 버전을 검색에서 관측할 수 있을 때까지 기다린다. */
    @Override
    public void write(JournalSearchDocument document, long version) throws IOException {
        if (version <= 0) throw new IllegalArgumentException("Journal search version must be positive");
        prepare();
        client.index(request -> request.index(alias).requireAlias(true).id(String.valueOf(document.entryId()))
                .version(version).versionType(VersionType.ExternalGte).refresh(Refresh.WaitFor).document(document));
    }

    /** 전수 반영 중 부분 결과를 반환하지 않도록 초기화 상태를 해제한다. */
    @Override
    public void beginRebuild() throws IOException {
        prepare();
        setInitialized(false);
    }

    /** 조회 명령은 bootstrap 없이 현재 계약·준비 상태와 문서 집계만 확인한다. */
    @Override
    public Status status() throws IOException {
        if (!client.indices().exists(request -> request.index(indexName)).value()) return new Status(false,false,0,0);
        validateOwnedIndex();
        var mapping = client.indices().getMapping(request -> request.index(indexName)).result().get(indexName);
        var initialized = mapping.mappings().meta().get("initialized");
        var active = client.count(request -> request.index(alias).query(query -> query.term(term -> term.field("deleted").value(false))));
        var tombstones = client.count(request -> request.index(alias).query(query -> query.term(term -> term.field("deleted").value(true))));
        if (active.shards().failed().intValue()>0 || tombstones.shards().failed().intValue()>0) throw new IOException("Journal search status counts did not complete");
        return new Status(true,initialized != null && Boolean.TRUE.equals(initialized.to(Boolean.class)),active.count(),tombstones.count());
    }

    /** 호출자가 전체 ack를 확인한 뒤 검색 준비 완료를 기록한다. */
    @Override
    public void completeRebuild() throws IOException {
        client.indices().refresh(request -> request.index(indexName));
        setInitialized(true);
    }

    private void setInitialized(boolean initialized) throws IOException {
        client.indices().putMapping(request -> request.index(indexName).meta(Map.of(
                "contract", JsonData.of(CONTRACT), "initialized", JsonData.of(initialized))));
    }

    /** 제한된 배치를 한 번의 refresh 대기로 반영하고 일부 실패도 호출 실패로 알린다. */
    @Override
    public void writeBatch(List<JournalSearchWrite> writes) throws IOException {
        if (writes.isEmpty()) return;
        prepare();
        var request = new co.elastic.clients.elasticsearch.core.BulkRequest.Builder().refresh(Refresh.WaitFor);
        for (var write : writes) {
            if (write.version() <= 0) throw new IllegalArgumentException("Journal search version must be positive");
            request.operations(operation -> operation.index(item -> item.index(alias).requireAlias(true)
                    .id(String.valueOf(write.document().entryId())).version(write.version())
                    .versionType(VersionType.ExternalGte).document(write.document())));
        }
        var response = client.bulk(request.build());
        if (response.errors() || response.items().size() != writes.size()) throw new IOException("Journal search bulk write failed");
    }

    /** PIT/search_after로 전체 후보를 읽고 범위 밖·삭제 문서·부분 성공을 반환하지 않는다. */
    @Override
    public List<JournalSearchHit> findMatches(String owner, String contentType, List<String> keywords, boolean includeSearchMatches) throws IOException {
        if (owner == null || owner.isBlank() || keywords.isEmpty()) throw new IllegalArgumentException("Scoped journal search keywords are required");
        prepare();
        var mapping = client.indices().getMapping(request -> request.index(indexName)).result().get(indexName);
        var ready = mapping == null ? null : mapping.mappings().meta().get("initialized");
        if (ready == null || !Boolean.TRUE.equals(ready.to(Boolean.class))) {
            throw new ServiceUnavailableException(ErrorCode.JOURNAL_SEARCH_NOT_READY, "journal.search.not-ready");
        }
        var bool = new co.elastic.clients.elasticsearch._types.query_dsl.BoolQuery.Builder()
                .filter(query -> query.term(term -> term.field("owner").value(owner)))
                .filter(query -> query.term(term -> term.field("contentType").value(contentType)))
                .filter(query -> query.term(term -> term.field("deleted").value(false)));
        // best_fields의 필드별 match + dis_max를 명시해 실제 검색 조건에서만 매칭 위치를 얻는다.
        for (int keywordIndex=0; keywordIndex<keywords.size(); keywordIndex++) {
            final int position=keywordIndex;
            var fields = Arrays.stream(JournalSearchMatch.Field.values()).map(field -> Query.of(query -> query.match(match -> {
                match.field(field.indexField()).query(keywords.get(position)).operator(Operator.And);
                if (includeSearchMatches) match.queryName(field.queryName(position));
                return match;
            }))).toList();
            bool.must(query -> query.disMax(disMax -> disMax.queries(fields)));
        }
        Query query = bool.build()._toQuery();
        String pit = client.openPointInTime(request -> request.index(alias).keepAlive(time -> time.time("1m"))).id();
        List<JournalSearchHit> ids = new ArrayList<>();
        List<co.elastic.clients.elasticsearch._types.FieldValue> after = List.of();
        try {
            while (true) {
                final String pagePit = pit;
                final var pageAfter = after;
                var response = client.search(request -> {
                    request.pit(value -> value.id(pagePit).keepAlive(time -> time.time("1m")))
                            .query(query).size(500).source(value -> value.fetch(false)).allowPartialSearchResults(false)
                            .sort(sort -> sort.field(field -> field.field("_shard_doc").order(SortOrder.Asc)));
                    if (!pageAfter.isEmpty()) request.searchAfter(pageAfter);
                    if (includeSearchMatches) request.highlight(searchHighlight());
                    return request;
                }, Void.class);
                if (response.pitId() != null) pit = response.pitId();
                if (response.timedOut() || response.shards().failed().intValue() > 0) throw new IOException("Journal search did not complete");
                var hits = response.hits().hits();
                if (hits.isEmpty()) break;
                for (var hit : hits) ids.add(new JournalSearchHit(Integer.parseInt(hit.id()),
                        includeSearchMatches ? presentation(hit, keywords) : null));
                after = hits.get(hits.size()-1).sort();
            }
        } finally {
            final String closePit = pit;
            client.closePointInTime(request -> request.id(closePit));
        }
        return List.copyOf(ids);
    }

    /** 기존 매핑의 _source는 ES 내부 구절 추출에만 사용하고 응답 본문 필드는 반환하지 않는다. */
    private static Highlight searchHighlight() {
        var highlight = new Highlight.Builder().type(HighlighterType.Unified).encoder(HighlighterEncoder.Html)
                .preTags("<mark>").postTags("</mark>").requireFieldMatch(true)
                .fragmentSize(120).numberOfFragments(2).maxAnalyzedOffset(20000);
        for (var field : JournalSearchMatch.Field.values()) highlight.fields(field.indexField(), value -> value);
        return highlight.build();
    }

    /** 위치는 named query만 판정하고, 그 필드의 관련 구절만 안전한 텍스트 segment로 변환한다. */
    private static JournalSearchMatch presentation(Hit<Void> hit, List<String> keywords) throws IOException {
        var matches = new ArrayList<JournalSearchMatch.Keyword>();
        var matchedFields = EnumSet.noneOf(JournalSearchMatch.Field.class);
        for (int keywordIndex=0; keywordIndex<keywords.size(); keywordIndex++) {
            final int position=keywordIndex;
            var fields = Arrays.stream(JournalSearchMatch.Field.values())
                    .filter(field -> hit.matchedQueries().contains(field.queryName(position))).toList();
            if (fields.isEmpty()) throw new IOException("Journal search match metadata missing");
            matchedFields.addAll(fields);
            matches.add(new JournalSearchMatch.Keyword(keywords.get(position), fields));
        }
        var snippets = new ArrayList<JournalSearchMatch.FieldSnippets>();
        for (var field : matchedFields) {
            var fragments = new ArrayList<JournalSearchMatch.Snippet>();
            for (String fragment : hit.highlight().getOrDefault(field.indexField(), List.of())) {
                fragments.add(new JournalSearchMatch.Snippet(JournalSearchHighlightParser.parse(fragment)));
            }
            snippets.add(new JournalSearchMatch.FieldSnippets(field,fragments));
        }
        return new JournalSearchMatch(matches,snippets);
    }

    /** 최초 쓰기에만 bootstrap하고 기존 매핑·alias의 소유권이 다르면 오류로 중단한다. */
    private synchronized void prepare() throws IOException {
        if (prepared) return;
        if (!client.indices().exists(request -> request.index(indexName)).value()) {
            try (var mapping = getClass().getResourceAsStream("/search/journal-entry-v1.json")) {
                if (mapping == null) throw new IllegalStateException("Journal search mapping resource is missing");
                try {
                    client.indices().create(request -> request.index(indexName).withJson(mapping)
                            .aliases(alias, new Alias.Builder().isWriteIndex(true).build()));
                } catch (ElasticsearchException error) {
                    // 여러 노드의 최초 bootstrap 경합만 허용한다. 그 밖의 매핑/플러그인 오류는 전파한다.
                    if (!"resource_already_exists_exception".equals(error.error().type())) throw error;
                }
            }
        }
        validateOwnedIndex();
        prepared = true;
    }

    /** 상태 조회와 최초 쓰기는 같은 매핑·전용 alias 소유권을 검증한다. */
    private void validateOwnedIndex() throws IOException {
        var mappings = client.indices().getMapping(request -> request.index(indexName)).result().get(indexName);
        var contract = mappings == null ? null : mappings.mappings().meta().get("contract");
        if (contract == null || !CONTRACT.equals(contract.to(String.class))) {
            throw new IllegalStateException("Journal search mapping contract does not match");
        }
        var aliases = client.indices().getAlias(request -> request.name(alias)).result();
        var target = aliases.get(indexName);
        if (aliases.size() != 1 || target == null || target.aliases().get(alias) == null
                || !Boolean.TRUE.equals(target.aliases().get(alias).isWriteIndex())) {
            throw new IllegalStateException("Journal search alias must exclusively target its versioned write index");
        }
    }
}
