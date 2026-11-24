package io.nicheblog.dreamdiary.infrastructure.search.journal;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import co.elastic.clients.json.jackson.JacksonJsonpMapper;
import co.elastic.clients.transport.rest_client.RestClientTransport;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.nicheblog.dreamdiary.feature.journal.search.model.*;
import io.nicheblog.dreamdiary.global.config.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import java.util.*;
import static io.nicheblog.dreamdiary.feature.journal.search.JournalSearchTestDatabase.*;
import static io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchMatch.Field.*;
import static org.junit.jupiter.api.Assertions.*;

/** 실제 Nori·PIT·표시 옵션의 같은 후보 집합과 형태소/필드/긴 본문/문자 HTML 경계를 검증한다. */
@EnabledIfSystemProperty(named="dreamdiary.elasticsearch.test-uri", matches="http://127\\.0\\.0\\.1:9200")
class JournalSearchPresentationIntegrationTest {
    private static final int FIXTURE_PAGE_MATCHES=505, FIXTURE_EXPECTED_MATCHES=509, FIXTURE_FIRST_ID=1;
    private static final int FIXTURE_TITLE_ID=506, FIXTURE_REFLECTION_ID=507, FIXTURE_LONG_ID=508, FIXTURE_LITERAL_ID=509;
    private static final int FIXTURE_CROSS_ID=510, FIXTURE_ARRAY_ID=511, FIXTURE_FOREIGN_ID=512, FIXTURE_DREAM_ID=513, FIXTURE_DELETED_ID=514;
    private static final String FIXTURE_QUERY = "도서관에서";
    private static final String FIXTURE_MORPHOLOGY_BODY = "도서관에 작은 모형을 놓았다.";
    private static final String FIXTURE_LITERAL_HTML = "<img src=x onerror=FIXTURE_BAD> 도서관 & 별";
    private static final String FIXTURE_LONG_BODY = "x ".repeat(12000) + FIXTURE_BODY_KEYWORD;
    private static final String FIXTURE_MAP = "지도";

    @Test void keepsSameScopedCandidatesAndReturnsTypedPresentationAcrossPages() throws Exception {
        String name = "fixture-journal-presentation-" + UUID.randomUUID();
        var properties = new ElasticProperties(); properties.setUris(new String[]{System.getProperty("dreamdiary.elasticsearch.test-uri")});
        try (var rest = new ElasticConfig().elasticsearchRestClient(properties)) {
            var client = new ElasticsearchClient(new RestClientTransport(rest, new JacksonJsonpMapper(new ObjectMapper())));
            var index = new JournalSearchElasticsearchIndex(client, name, name + "-alias");
            try {
                index.beginRebuild();
                var writes = new ArrayList<JournalSearchWrite>();
                for (int id=FIXTURE_FIRST_ID; id<=FIXTURE_PAGE_MATCHES; id++) writes.add(write(id, FIXTURE_OWNER, "JOURNAL_DIARY", null, FIXTURE_MORPHOLOGY_BODY, List.of()));
                writes.add(write(FIXTURE_TITLE_ID,FIXTURE_OWNER,"JOURNAL_DIARY",FIXTURE_BODY_KEYWORD,null,List.of()));
                writes.add(write(FIXTURE_REFLECTION_ID,FIXTURE_OWNER,"JOURNAL_DIARY",null,null,List.of(FIXTURE_BODY_KEYWORD)));
                writes.add(write(FIXTURE_LONG_ID,FIXTURE_OWNER,"JOURNAL_DIARY",null,FIXTURE_LONG_BODY,List.of()));
                writes.add(write(FIXTURE_LITERAL_ID,FIXTURE_OWNER,"JOURNAL_DIARY",null,FIXTURE_LITERAL_HTML,List.of()));
                writes.add(write(FIXTURE_CROSS_ID,FIXTURE_OWNER,"JOURNAL_DIARY",FIXTURE_MAP,null,List.of(FIXTURE_REFLECTION_KEYWORD)));
                writes.add(write(FIXTURE_ARRAY_ID,FIXTURE_OWNER,"JOURNAL_DIARY",null,null,List.of(FIXTURE_MAP,FIXTURE_REFLECTION_KEYWORD)));
                writes.add(write(FIXTURE_FOREIGN_ID,FIXTURE_OTHER_OWNER,"JOURNAL_DIARY",null,FIXTURE_BODY_KEYWORD,List.of()));
                writes.add(write(FIXTURE_DREAM_ID,FIXTURE_OWNER,"JOURNAL_DREAM",null,FIXTURE_BODY_KEYWORD,List.of()));
                writes.add(new JournalSearchWrite(JournalSearchDocument.tombstone(FIXTURE_DELETED_ID),1));
                index.writeBatch(writes); index.completeRebuild();
                var hits = index.findMatches(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_QUERY),true);
                var ids = hits.stream().map(JournalSearchHit::entryId).toList();
                assertEquals(FIXTURE_EXPECTED_MATCHES, ids.size()); assertEquals(ids.size(),new HashSet<>(ids).size());
                assertEquals(new HashSet<>(index.findEntryIds(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_QUERY))),new HashSet<>(ids));
                assertTrue(index.findMatches(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_QUERY),false).stream().allMatch(hit -> hit.searchMatch()==null));
                var byId = new HashMap<Integer,JournalSearchMatch>(); hits.forEach(hit -> byId.put(hit.entryId(),hit.searchMatch()));
                assertEquals(List.of(CONTENT),byId.get(FIXTURE_FIRST_ID).keywords().get(0).fields());
                assertEquals(FIXTURE_QUERY,byId.get(FIXTURE_FIRST_ID).keywords().get(0).value());
                assertFalse(FIXTURE_MORPHOLOGY_BODY.contains(FIXTURE_QUERY));
                assertTrue(byId.get(FIXTURE_FIRST_ID).snippets().get(0).snippets().get(0).segments().stream().anyMatch(JournalSearchMatch.Segment::matched));
                assertEquals(List.of(TITLE),byId.get(FIXTURE_TITLE_ID).keywords().get(0).fields());
                assertEquals(List.of(REFLECTION),byId.get(FIXTURE_REFLECTION_ID).keywords().get(0).fields());
                assertEquals(List.of(CONTENT),byId.get(FIXTURE_LONG_ID).keywords().get(0).fields());
                assertTrue(byId.get(FIXTURE_LONG_ID).snippets().get(0).snippets().isEmpty());
                var literal = byId.get(FIXTURE_LITERAL_ID).snippets().get(0).snippets().get(0).segments();
                assertEquals(FIXTURE_LITERAL_HTML,literal.stream().map(JournalSearchMatch.Segment::text).collect(java.util.stream.Collectors.joining()));
                var crossed=index.findMatches(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_MAP,FIXTURE_REFLECTION_KEYWORD),true);
                assertEquals(Set.of(FIXTURE_CROSS_ID,FIXTURE_ARRAY_ID),new HashSet<>(crossed.stream().map(JournalSearchHit::entryId).toList()));
                var primary=crossed.stream().filter(hit -> hit.entryId()==FIXTURE_CROSS_ID).findFirst().orElseThrow().searchMatch();
                assertEquals(List.of(TITLE),primary.keywords().get(0).fields()); assertEquals(List.of(REFLECTION),primary.keywords().get(1).fields());
                var array=index.findMatches(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_MAP+" "+FIXTURE_REFLECTION_KEYWORD),true);
                assertEquals(List.of(FIXTURE_ARRAY_ID),array.stream().map(JournalSearchHit::entryId).toList());
                assertEquals(List.of(REFLECTION),array.get(0).searchMatch().keywords().get(0).fields());
                assertTrue(index.findMatches(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_ABSENT_KEYWORD),true).isEmpty());
            } finally { if(client.indices().exists(request -> request.index(name)).value()) client.indices().delete(request -> request.index(name)); }
        }
    }
    private static JournalSearchWrite write(int id,String owner,String type,String title,String content,List<String> reflections) {
        return new JournalSearchWrite(new JournalSearchDocument(id,owner,type,title,content,reflections,false),1);
    }
}
