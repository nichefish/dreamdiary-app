package io.nicheblog.dreamdiary.infrastructure.search.journal;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import co.elastic.clients.json.jackson.JacksonJsonpMapper;
import co.elastic.clients.transport.rest_client.RestClientTransport;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchDocument;
import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchWrite;
import io.nicheblog.dreamdiary.global.config.ElasticConfig;
import io.nicheblog.dreamdiary.global.config.ElasticProperties;
import io.nicheblog.dreamdiary.global.exception.ServiceUnavailableException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import static io.nicheblog.dreamdiary.feature.journal.search.JournalSearchTestDatabase.*;
import static org.junit.jupiter.api.Assertions.*;

/** 실제 Nori 후보 조회의 준비 상태·전체 페이지·소유권·타입·삭제·AND 계약을 검증한다. */
@EnabledIfSystemProperty(named="dreamdiary.elasticsearch.test-uri", matches="http://127\\.0\\.0\\.1:9200")
class JournalSearchLookupIntegrationTest {
    @Test
    void readsAllCandidatePagesAndRejectsUninitializedProjection() throws Exception {
        String fixtureIndex = "fixture-journal-search-" + UUID.randomUUID();
        var properties = new ElasticProperties();
        properties.setUris(new String[]{System.getProperty("dreamdiary.elasticsearch.test-uri")});
        try (var rest = new ElasticConfig().elasticsearchRestClient(properties)) {
            var client = new ElasticsearchClient(new RestClientTransport(rest, new JacksonJsonpMapper(new ObjectMapper())));
            var index = new JournalSearchElasticsearchIndex(client, fixtureIndex, fixtureIndex+"-alias");
            try {
                index.beginRebuild();
                assertThrows(ServiceUnavailableException.class, () -> index.findEntryIds(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_BODY_KEYWORD)));
                var writes = new ArrayList<JournalSearchWrite>();
                for (int id=1; id<=505; id++) writes.add(new JournalSearchWrite(new JournalSearchDocument(id,
                        FIXTURE_OWNER,"JOURNAL_DIARY",FIXTURE_TITLE,FIXTURE_BODY,
                        id==1 ? List.of(FIXTURE_REFLECTION_BODY) : List.of(),false),1));
                writes.add(new JournalSearchWrite(new JournalSearchDocument(506,FIXTURE_OTHER_OWNER,"JOURNAL_DIARY",FIXTURE_TITLE,FIXTURE_BODY,List.of(),false),1));
                writes.add(new JournalSearchWrite(new JournalSearchDocument(507,FIXTURE_OWNER,"JOURNAL_DREAM",FIXTURE_TITLE,FIXTURE_BODY,List.of(),false),1));
                writes.add(new JournalSearchWrite(JournalSearchDocument.tombstone(508),1));
                index.writeBatch(writes);
                index.completeRebuild();
                assertEquals(505,index.findEntryIds(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_BODY_KEYWORD)).size());
                assertEquals(List.of(1),index.findEntryIds(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_BODY_KEYWORD,FIXTURE_REFLECTION_KEYWORD)));
                assertTrue(index.findEntryIds(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_ABSENT_KEYWORD)).isEmpty());
                assertEquals(List.of(506),index.findEntryIds(FIXTURE_OTHER_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_BODY_KEYWORD)));
                assertEquals(List.of(507),index.findEntryIds(FIXTURE_OWNER,"JOURNAL_DREAM",List.of(FIXTURE_BODY_KEYWORD)));
            } finally {
                if (client.indices().exists(request -> request.index(fixtureIndex)).value()) client.indices().delete(request -> request.index(fixtureIndex));
            }
        }
    }
}
