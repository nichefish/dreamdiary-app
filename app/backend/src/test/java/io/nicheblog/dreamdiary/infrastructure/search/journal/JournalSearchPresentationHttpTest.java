package io.nicheblog.dreamdiary.infrastructure.search.journal;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import co.elastic.clients.json.jackson.JacksonJsonpMapper;
import co.elastic.clients.transport.rest_client.RestClientTransport;
import com.fasterxml.jackson.databind.*;
import com.sun.net.httpserver.HttpServer;
import io.nicheblog.dreamdiary.global.config.*;
import org.elasticsearch.client.RestClient;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.util.*;
import static io.nicheblog.dreamdiary.feature.journal.search.JournalSearchTestDatabase.*;
import static org.junit.jupiter.api.Assertions.*;

/** 실제 typed transport에서 표시 요청·부분 실패·timeout·잘못된 메타데이터·PIT 해제를 검증한다. */
class JournalSearchPresentationHttpTest {
    private static final String FIXTURE_INDEX="fixture-presentation-index", FIXTURE_ALIAS="fixture-presentation-alias";
    private static final String FIXTURE_PIT="FIXTURE_PIT", FIXTURE_INVALID_FRAGMENT="<img src=x>";
    private static final String FIXTURE_BODY_FRAGMENT="<mark>FIXTURE_BODY</mark>", FIXTURE_UNMATCHED_FRAGMENT="<mark>FIXTURE_UNMATCHED_TITLE</mark>";
    private final ObjectMapper json=new ObjectMapper();
    private final List<JsonNode> searches=new ArrayList<>();
    private HttpServer server;
    private RestClient rest;
    private JournalSearchElasticsearchIndex index;
    private String failure="";
    private int closes;

    @BeforeEach void setUp() throws Exception {
        server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/",exchange -> {
            String path=exchange.getRequestURI().getPath(), method=exchange.getRequestMethod();
            Object body;
            if(path.endsWith("/_mapping")) body=Map.of(FIXTURE_INDEX,Map.of("mappings",Map.of("_meta",Map.of("contract","dreamdiary-journal-entry-v1","initialized",true))));
            else if(path.startsWith("/_alias/")) body=Map.of(FIXTURE_INDEX,Map.of("aliases",Map.of(FIXTURE_ALIAS,Map.of("is_write_index",true))));
            else if(path.equals("/_pit") && method.equals("DELETE")) { closes++; body=Map.of("succeeded",true,"num_freed",1); }
            else if(path.endsWith("/_pit")) body=Map.of("id",FIXTURE_PIT);
            else if(path.equals("/_search")) {
                searches.add(json.readTree(exchange.getRequestBody()));
                boolean first=!searches.get(searches.size()-1).has("search_after");
                var hit=new LinkedHashMap<String,Object>();
                hit.put("_index",FIXTURE_INDEX); hit.put("_id",String.valueOf(FIXTURE_ENTRY_ID)); hit.put("sort",List.of(1));
                hit.put("matched_queries",failure.equals("metadata") ? List.of() : List.of("k0:content"));
                hit.put("highlight",Map.of("content",List.of(failure.equals("fragment") ? FIXTURE_INVALID_FRAGMENT : FIXTURE_BODY_FRAGMENT),
                        "title",List.of(FIXTURE_UNMATCHED_FRAGMENT)));
                body=Map.of("took",1,"timed_out",failure.equals("timeout"),"_shards",Map.of("total",1,"successful",1,"skipped",0,"failed",failure.equals("shards") ? 1 : 0),
                        "hits",Map.of("hits",first ? List.of(hit) : List.of()));
            } else body=Map.of();
            byte[] bytes=json.writeValueAsBytes(body);
            exchange.getResponseHeaders().add("Content-Type","application/json; charset=UTF-8");
            exchange.getResponseHeaders().add("X-Elastic-Product","Elasticsearch");
            exchange.sendResponseHeaders(200,method.equals("HEAD") ? -1 : bytes.length);
            if(!method.equals("HEAD")) exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();
        var props=new ElasticProperties(); props.setUris(new String[]{"http://127.0.0.1:"+server.getAddress().getPort()});
        rest=new ElasticConfig().elasticsearchRestClient(props);
        index=new JournalSearchElasticsearchIndex(new ElasticsearchClient(new RestClientTransport(rest,new JacksonJsonpMapper(json))),FIXTURE_INDEX,FIXTURE_ALIAS);
    }
    @AfterEach void close() throws Exception { if(rest!=null) rest.close(); if(server!=null) server.stop(0); }

    @Test void usesSameCanonicalConditionsAndNeverTreatsHighlightAsFieldEvidence() throws Exception {
        var displayed=index.findMatches(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_BODY_KEYWORD),true);
        assertEquals(1,displayed.size()); assertEquals(1,displayed.get(0).searchMatch().snippets().size());
        assertEquals("CONTENT",displayed.get(0).searchMatch().snippets().get(0).field().name());
        assertEquals(2,searches.size()); assertEquals(1,closes);
        var presented=searches.get(0);
        assertEquals(20000,presented.at("/highlight/max_analyzed_offset").asInt());
        assertEquals(120,presented.at("/highlight/fragment_size").asInt());
        assertEquals(2,presented.at("/highlight/number_of_fragments").asInt());
        assertEquals("html",presented.at("/highlight/encoder").asText());
        assertEquals(3,presented.at("/query/bool/must/0/dis_max/queries").size());
        assertTrue(presented.toString().contains("k0:content"));
        searches.clear();
        var ids=index.findEntryIds(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_BODY_KEYWORD));
        assertEquals(List.of(FIXTURE_ENTRY_ID),ids); assertEquals(2,searches.size()); assertEquals(2,closes);
        assertFalse(searches.get(0).has("highlight")); assertFalse(searches.get(0).toString().contains("_name"));
        assertEquals(presented.at("/query/bool/filter"),searches.get(0).at("/query/bool/filter"));
    }

    @ParameterizedTest @ValueSource(strings={"shards","timeout","metadata","fragment"})
    void rejectsIncompleteOrInvalidPresentationAndClosesPit(String kind) {
        failure=kind;
        assertThrows(IOException.class,() -> index.findMatches(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_BODY_KEYWORD),true));
        assertEquals(1,closes);
    }
}
