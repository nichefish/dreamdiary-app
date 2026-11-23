package io.nicheblog.dreamdiary.infrastructure.search.journal;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import org.elasticsearch.client.ResponseException;
import co.elastic.clients.json.jackson.JacksonJsonpMapper;
import co.elastic.clients.transport.rest_client.RestClientTransport;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.nicheblog.dreamdiary.feature.journal.search.JournalSearchTestDatabase;
import io.nicheblog.dreamdiary.feature.journal.search.config.JournalSearchProperties;
import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchDocument;
import io.nicheblog.dreamdiary.feature.journal.search.service.JournalSearchWorker;
import io.nicheblog.dreamdiary.global.config.ElasticConfig;
import io.nicheblog.dreamdiary.global.config.ElasticProperties;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;

import java.util.UUID;

import static io.nicheblog.dreamdiary.feature.journal.search.JournalSearchTestDatabase.*;
import static org.junit.jupiter.api.Assertions.*;

/** 명시적으로 지정한 로컬 노드에 격리된 가상 색인만 만들어 실제 Nori·버전·outbox 결합을 검증한다. */
@EnabledIfSystemProperty(named = "dreamdiary.elasticsearch.test-uri", matches = "http://127\\.0\\.0\\.1:9200")
class JournalSearchElasticsearchIntegrationTest {
    @Test
    void commitsBecomeSearchVisibleAndOlderWritesCannotResurrectDeletedSource() throws Exception {
        String fixtureIndex = "fixture-journal-search-" + UUID.randomUUID();
        String fixtureAlias = fixtureIndex + "-alias";
        var properties = new ElasticProperties();
        properties.setUris(new String[]{System.getProperty("dreamdiary.elasticsearch.test-uri")});
        try (var rest = new ElasticConfig().elasticsearchRestClient(properties)) {
            var client = new ElasticsearchClient(new RestClientTransport(rest, new JacksonJsonpMapper(new ObjectMapper())));
            try {
                var db = new JournalSearchTestDatabase();
                db.insertEntry();
                db.jdbc.update("INSERT INTO journal_reflection VALUES(?,?,?,?,?,?,NULL)", 501, FIXTURE_OWNER,
                        FIXTURE_ENTRY_ID, "JOURNAL_DIARY", FIXTURE_REFLECTION_BODY, 1);
                var outbox = new JournalSearchOutboxRepository(db.dataSource);
                var source = new JournalSearchJdbcDocumentSource(db.dataSource);
                var index = new JournalSearchElasticsearchIndex(client, fixtureIndex, fixtureAlias);
                var worker = new JournalSearchWorker(outbox, source, index, new JournalSearchProperties(), Runnable::run);
                db.transaction.executeWithoutResult(status -> outbox.enqueue(FIXTURE_ENTRY_ID));
                worker.processBatch();
                assertEquals(0, outbox.pendingCount(), "The real ES write must be acknowledged");
                var analysis = client.indices().analyze(request -> request.index(fixtureIndex)
                        .analyzer("korean").text(FIXTURE_BODY));
                assertTrue(analysis.tokens().stream().anyMatch(token -> FIXTURE_ANALYZED_TOKEN.equals(token.token())));
                assertEquals(1, client.search(request -> request.index(fixtureAlias).query(query -> query.bool(bool -> bool
                        .filter(filter -> filter.term(term -> term.field("owner").value(FIXTURE_OWNER)))
                        .filter(filter -> filter.term(term -> term.field("deleted").value(false)))
                        .must(must -> must.match(match -> match.field("reflectionContents").query(FIXTURE_REFLECTION_KEYWORD))))),
                        JournalSearchDocument.class).hits().total().value());
                JournalSearchDocument original = source.load(FIXTURE_ENTRY_ID);
                index.write(original, 1); // 같은 버전의 재전송은 멱등이다.
                db.transaction.executeWithoutResult(status -> {
                    db.jdbc.update("UPDATE journal_entry SET deleted_at=CURRENT_TIMESTAMP WHERE id=?", FIXTURE_ENTRY_ID);
                    outbox.enqueue(FIXTURE_ENTRY_ID);
                });
                worker.processBatch();
                assertEquals(0, outbox.pendingCount());
                var error = assertThrows(ResponseException.class, () -> index.write(original, 1));
                assertEquals(409, error.getResponse().getStatusLine().getStatusCode());
                var conflict = new ObjectMapper().readTree(error.getResponse().getEntity().getContent());
                assertEquals("version_conflict_engine_exception", conflict.get("error").get("type").asText());
                var deleted = client.get(request -> request.index(fixtureAlias).id(String.valueOf(FIXTURE_ENTRY_ID)), JournalSearchDocument.class);
                assertTrue(deleted.source().deleted());
                assertNull(deleted.source().owner());
                assertNull(deleted.source().content());
                assertEquals(2L, deleted.version());
            } finally {
                if (!fixtureIndex.startsWith("fixture-journal-search-")) throw new IllegalStateException("Unexpected fixture index");
                if (client.indices().exists(request -> request.index(fixtureIndex)).value()) {
                    client.indices().delete(request -> request.index(fixtureIndex));
                }
            }
        }
    }
}
