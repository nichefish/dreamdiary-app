package io.nicheblog.dreamdiary.infrastructure.search.journal;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import co.elastic.clients.elasticsearch._types.ElasticsearchException;
import co.elastic.clients.json.jackson.JacksonJsonpMapper;
import co.elastic.clients.transport.rest_client.RestClientTransport;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchDocument;
import io.nicheblog.dreamdiary.global.config.ElasticConfig;
import io.nicheblog.dreamdiary.global.config.ElasticProperties;
import org.elasticsearch.client.RestClient;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

import static io.nicheblog.dreamdiary.feature.journal.search.JournalSearchTestDatabase.*;
import static org.junit.jupiter.api.Assertions.*;

/** 공식 API/REST client의 실제 HTTP 요청으로 매핑·alias·버전·refresh 계약을 검증한다. */
class JournalSearchElasticsearchIndexTest {
    private static final String FIXTURE_INDEX = "fixture-search-index";
    private static final String FIXTURE_ALIAS = "fixture-search-alias";
    private HttpServer server;
    private RestClient rest;
    private JournalSearchElasticsearchIndex index;
    private final List<String> writes = new ArrayList<>();
    private final List<String> bodies = new ArrayList<>();
    private volatile String contract = "dreamdiary-journal-entry-v1";
    private volatile boolean missingPlugin;
    private volatile boolean wrongAlias;
    private volatile boolean exists;
    private volatile boolean failedCount;
    private final List<String> requests = new ArrayList<>();

    @BeforeEach
    void setUp() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            String path = exchange.getRequestURI().getPath();
            String method = exchange.getRequestMethod();
            requests.add(method+" "+path);
            String body = "{}";
            int status = 200;
            if ("HEAD".equals(method)) {
                status = exists ? 200 : 404;
            } else if (path.endsWith("/_mapping")) {
                body = "{\"" + FIXTURE_INDEX + "\":{\"mappings\":{\"_meta\":{\"contract\":\"" + contract + "\",\"initialized\":true}}}}";
            } else if (path.startsWith("/_alias/")) {
                body = "{\"" + FIXTURE_INDEX + "\":{\"aliases\":{\"" + FIXTURE_ALIAS + "\":{\"is_write_index\":" + !wrongAlias + "}}}}";
            } else if (path.endsWith("/_count")) {
                body="{\"count\":10,\"_shards\":{\"total\":1,\"successful\":"+ (failedCount ? 0 : 1)+",\"skipped\":0,\"failed\":"+(failedCount ? 1 : 0)+"}}";
            } else if (path.contains("/_doc/")) {
                writes.add(exchange.getRequestURI().toString());
                bodies.add(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
                body = "{\"_index\":\"" + FIXTURE_INDEX + "\",\"_id\":\"101\",\"_version\":7,\"result\":\"updated\",\"_shards\":{\"total\":1,\"successful\":1,\"failed\":0},\"_seq_no\":1,\"_primary_term\":1}";
            } else if (missingPlugin) {
                status = 400;
                body = "{\"error\":{\"type\":\"illegal_argument_exception\",\"reason\":\"FIXTURE_PLUGIN_MISSING\"},\"status\":400}";
            } else {
                body = "{\"acknowledged\":true,\"shards_acknowledged\":true,\"index\":\"" + FIXTURE_INDEX + "\"}";
            }
            exchange.getResponseHeaders().add("X-Elastic-Product", "Elasticsearch");
            exchange.getResponseHeaders().add("Content-Type", "application/json; charset=UTF-8");
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, "HEAD".equals(method) ? -1 : bytes.length);
            if (!"HEAD".equals(method)) exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();
        var properties = new ElasticProperties();
        properties.setUris(new String[]{"http://127.0.0.1:" + server.getAddress().getPort()});
        rest = new ElasticConfig().elasticsearchRestClient(properties);
        var client = new ElasticsearchClient(new RestClientTransport(rest, new JacksonJsonpMapper(new ObjectMapper())));
        index = new JournalSearchElasticsearchIndex(client, FIXTURE_INDEX, FIXTURE_ALIAS);
    }

    @AfterEach
    void tearDown() throws Exception {
        if (rest != null) rest.close();
        if (server != null) server.stop(0);
    }

    @Test
    void statusOfMissingIndexNeverBootstrapsOrWrites() throws Exception {
        assertEquals(new io.nicheblog.dreamdiary.feature.journal.search.port.JournalSearchIndexMaintenance.Status(false,false,0,0),index.status());
        assertEquals(List.of("HEAD /"+FIXTURE_INDEX),requests);
    }

    @Test
    void statusRejectsPartialCountAndDoesNotWriteExistingIndex() throws Exception {
        exists=true;
        assertTrue(index.status().initialized());
        assertTrue(requests.stream().noneMatch(request -> request.startsWith("PUT ") || request.startsWith("DELETE ")));
        failedCount=true;
        assertThrows(java.io.IOException.class,() -> index.status());
    }

    @Test
    void writesTheFixedIdThroughAnAliasWithExternalVersionAndSearchVisibility() throws Exception {
        index.write(new JournalSearchDocument(FIXTURE_ENTRY_ID, FIXTURE_OWNER, "JOURNAL_DIARY",
                FIXTURE_TITLE, FIXTURE_BODY, List.of(FIXTURE_REFLECTION_BODY), false), 7);
        assertEquals(1, writes.size());
        assertTrue(writes.get(0).startsWith("/" + FIXTURE_ALIAS + "/_doc/101?"));
        for (String parameter : List.of("require_alias=true", "version=7", "version_type=external_gte", "refresh=wait_for")) {
            assertTrue(writes.get(0).contains(parameter), parameter);
        }
        var body = new ObjectMapper().readTree(bodies.get(0));
        assertEquals(FIXTURE_BODY, body.get("content").asText());
        assertEquals(FIXTURE_REFLECTION_BODY, body.get("reflectionContents").get(0).asText());
    }

    @Test
    void missingNoriOrWrongContractOrWrongWriteAliasNeverSilentlyWrites() {
        missingPlugin = true;
        assertThrows(ElasticsearchException.class, () -> index.write(JournalSearchDocument.tombstone(FIXTURE_ENTRY_ID), 7));
        missingPlugin = false;
        contract = "FIXTURE_WRONG_CONTRACT";
        assertThrows(IllegalStateException.class, () -> index.write(JournalSearchDocument.tombstone(FIXTURE_ENTRY_ID), 7));
        contract = "dreamdiary-journal-entry-v1";
        wrongAlias = true;
        assertThrows(IllegalStateException.class, () -> index.write(JournalSearchDocument.tombstone(FIXTURE_ENTRY_ID), 7));
        assertTrue(writes.isEmpty());
    }
}
