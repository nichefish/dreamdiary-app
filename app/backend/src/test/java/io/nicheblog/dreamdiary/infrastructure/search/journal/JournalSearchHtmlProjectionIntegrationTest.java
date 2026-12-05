package io.nicheblog.dreamdiary.infrastructure.search.journal;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import co.elastic.clients.json.jackson.JacksonJsonpMapper;
import co.elastic.clients.transport.rest_client.RestClientTransport;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.nicheblog.dreamdiary.feature.journal.search.JournalSearchTestDatabase;
import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchDocument;
import io.nicheblog.dreamdiary.feature.journal.search.service.JournalSearchReindexService;
import io.nicheblog.dreamdiary.global.config.ElasticConfig;
import io.nicheblog.dreamdiary.global.config.ElasticProperties;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import static io.nicheblog.dreamdiary.feature.journal.search.JournalSearchTestDatabase.*;
import static org.junit.jupiter.api.Assertions.*;

/** 저장 HTML→JDBC 투영→outbox 재색인→실제 Nori 검색에서 태그 오탐 제거와 원본 보존을 검증한다. */
@EnabledIfSystemProperty(named="dreamdiary.elasticsearch.test-uri",matches="http://127\\.0\\.0\\.1:9200")
class JournalSearchHtmlProjectionIntegrationTest {
    private static final String FIXTURE_ATTRIBUTE_KEYWORD="editor";
    private static final String FIXTURE_REFLECTION_TEXT_KEYWORD="하늘";
    private static final String FIXTURE_LITERAL_HTML_KEYWORD="code";
    private static final List<String> FIXTURE_MARKUP_KEYWORDS=List.of("p","class",FIXTURE_ATTRIBUTE_KEYWORD,"fixture","reflection");

    @Test
    void rebuildReplacesLegacyHtmlTokensWithVisibleTextAtANewerVersion() throws Exception {
        String fixtureIndex="fixture-journal-search-"+UUID.randomUUID();
        var properties=new ElasticProperties();
        properties.setUris(new String[]{System.getProperty("dreamdiary.elasticsearch.test-uri")});
        try(var rest=new ElasticConfig().elasticsearchRestClient(properties)) {
            var client=new ElasticsearchClient(new RestClientTransport(rest,new JacksonJsonpMapper(new ObjectMapper())));
            var index=new JournalSearchElasticsearchIndex(client,fixtureIndex,fixtureIndex+"-alias");
            try {
                var db=new JournalSearchTestDatabase(); db.insertEntry();
                db.jdbc.update("UPDATE journal_entry SET content=? WHERE id=?",FIXTURE_HTML_BODY,FIXTURE_ENTRY_ID);
                db.jdbc.update("INSERT INTO journal_reflection VALUES(?,?,?,?,?,?,NULL)",501,FIXTURE_OWNER,
                        FIXTURE_ENTRY_ID,"JOURNAL_DIARY",FIXTURE_HTML_REFLECTION,1);
                var outbox=new JournalSearchOutboxRepository(db.dataSource);
                var source=new JournalSearchJdbcDocumentSource(db.dataSource);
                // 수정 전 저장 HTML 문서를 명시적으로 만들어 재색인으로 제거할 기존 토큰을 재현한다.
                var legacy=new JournalSearchDocument(FIXTURE_ENTRY_ID,FIXTURE_OWNER,"JOURNAL_DIARY",FIXTURE_TITLE,
                        FIXTURE_HTML_BODY,List.of(FIXTURE_HTML_REFLECTION),false);
                db.transaction.executeWithoutResult(status -> outbox.enqueue(FIXTURE_ENTRY_ID));
                assertEquals(io.nicheblog.dreamdiary.feature.journal.search.port.JournalSearchOutbox.Outcome.SYNCED,
                        outbox.processNext((id,version) -> index.write(legacy,version),Duration.ofSeconds(1)));
                index.completeRebuild();
                assertEquals(List.of(FIXTURE_ENTRY_ID),index.findEntryIds(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_ATTRIBUTE_KEYWORD)));
                assertEquals(1,new JournalSearchReindexService(outbox,source,index).rebuild());
                assertEquals(0,outbox.pendingCount());
                for(String keyword:FIXTURE_MARKUP_KEYWORDS) {
                    assertTrue(index.findEntryIds(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(keyword)).isEmpty(),keyword);
                }
                assertEquals(List.of(FIXTURE_ENTRY_ID),index.findEntryIds(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_BODY_KEYWORD,FIXTURE_REFLECTION_TEXT_KEYWORD)));
                assertEquals(List.of(FIXTURE_ENTRY_ID),index.findEntryIds(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_LITERAL_HTML_KEYWORD)),"Escaped markup is user text");
                var projected=client.get(request -> request.index(fixtureIndex).id(String.valueOf(FIXTURE_ENTRY_ID)),JournalSearchDocument.class);
                assertEquals(2L,projected.version());
                assertEquals(FIXTURE_TEXT_BODY,projected.source().content());
                assertEquals(List.of(FIXTURE_TEXT_REFLECTION),projected.source().reflectionContents());
                assertEquals(FIXTURE_HTML_BODY,db.jdbc.queryForObject("SELECT content FROM journal_entry WHERE id=?",String.class,FIXTURE_ENTRY_ID));
                assertEquals(FIXTURE_HTML_REFLECTION,db.jdbc.queryForObject("SELECT content FROM journal_reflection WHERE id=501",String.class));
            } finally {
                if(client.indices().exists(request -> request.index(fixtureIndex)).value()) client.indices().delete(request -> request.index(fixtureIndex));
            }
        }
    }
}
