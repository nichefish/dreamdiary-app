package io.nicheblog.dreamdiary.infrastructure.search.journal;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import co.elastic.clients.json.jackson.JacksonJsonpMapper;
import co.elastic.clients.transport.rest_client.RestClientTransport;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.nicheblog.dreamdiary.feature.journal.search.JournalSearchTestDatabase;
import io.nicheblog.dreamdiary.global.config.ElasticConfig;
import io.nicheblog.dreamdiary.global.config.ElasticProperties;
import org.elasticsearch.client.RestClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import java.util.List;
import java.util.UUID;
import static io.nicheblog.dreamdiary.feature.journal.search.JournalSearchTestDatabase.*;
import static org.junit.jupiter.api.Assertions.*;

/**
 * "원문·해석 한 몸" 검색 계약을 검증한다.
 * <p>
 * Reflection은 별도 Aggregate(journal_reflection)이고 대상 필수(About-A)라 검색 결과 행이 되지 않는다.
 * 다만 대상 Primary(일기·꿈) 검색 시, 그 대상을 가리키는 Reflection 본문에 키워드가 있으면 대상 Primary가
 * 결과에 포함된다. 실제 JDBC 원본 투영과 Nori 후보 조회를 결합하며 개인 DB와 운영 alias는 사용하지 않는다.
 * 태그·state는 대상을 매칭시키지 않으며 검색 스코프는 요청 타입 단독이다.
 *
 * @author nichefish
 */
@EnabledIfSystemProperty(named="dreamdiary.elasticsearch.test-uri", matches="http://127\\.0\\.0\\.1:9200")
class JournalEntryReflectionKeywordSearchIntegrationTest {
    /** 가상 픽스처 — Reflection 본문에만 등장하는 키워드(대상 일기 본문에는 없음). */
    private static final String FIXTURE_REFLECTION_KEYWORD = "물놀이해석";
    /** 가상 픽스처 — 어느 본문에도 없는 키워드. */
    private static final String FIXTURE_ABSENT_KEYWORD = "존재하지않는키워드";
    private static final String FIXTURE_REFLECTION_CONTENT = "이 기록에 대한 "+FIXTURE_REFLECTION_KEYWORD+" 사유";
    private String fixtureIndex;
    private RestClient rest;
    private ElasticsearchClient client;
    private JournalSearchElasticsearchIndex index;

    @BeforeEach
    void setUpProjection() throws Exception {
        fixtureIndex="fixture-journal-search-"+UUID.randomUUID();
        var properties=new ElasticProperties();
        properties.setUris(new String[]{System.getProperty("dreamdiary.elasticsearch.test-uri")});
        rest=new ElasticConfig().elasticsearchRestClient(properties);
        client=new ElasticsearchClient(new RestClientTransport(rest,new JacksonJsonpMapper(new ObjectMapper())));
        index=new JournalSearchElasticsearchIndex(client,fixtureIndex,fixtureIndex+"-alias");
        var db=new JournalSearchTestDatabase();
        db.insertEntry();
        db.jdbc.update("INSERT INTO journal_reflection VALUES(?,?,?,?,?,?,NULL)",501,FIXTURE_OWNER,
                FIXTURE_ENTRY_ID,"JOURNAL_DIARY",FIXTURE_REFLECTION_CONTENT,1);
        index.write(new JournalSearchJdbcDocumentSource(db.dataSource).load(FIXTURE_ENTRY_ID),1);
        index.completeRebuild();
    }

    @AfterEach
    void removeFixtureProjection() throws Exception {
        try {
            if (client != null && client.indices().exists(request -> request.index(fixtureIndex)).value()) {
                client.indices().delete(request -> request.index(fixtureIndex));
            }
        } finally {
            if (rest != null) rest.close();
        }
    }

    /** 대상 일기 본문에 없고 딸린 Reflection 본문에만 있는 키워드로도 대상 일기가 검색된다. */
    @Test
    void diaryFoundByKeywordInAttachedReflection() throws Exception {
        assertEquals(List.of(FIXTURE_ENTRY_ID),index.findEntryIds(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_REFLECTION_KEYWORD)));
    }

    /** 어느 본문에도 없는 키워드는 대상 일기를 반환하지 않는다. */
    @Test
    void diaryNotFoundWhenKeywordAbsentEverywhere() throws Exception {
        assertTrue(index.findEntryIds(FIXTURE_OWNER,"JOURNAL_DIARY",List.of(FIXTURE_ABSENT_KEYWORD)).isEmpty());
    }
}
