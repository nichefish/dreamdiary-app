package io.nicheblog.dreamdiary.infrastructure.search.journal;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import co.elastic.clients.json.jackson.JacksonJsonpMapper;
import co.elastic.clients.transport.rest_client.RestClientTransport;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchDocument;
import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchWrite;
import io.nicheblog.dreamdiary.global.config.ElasticConfig;
import io.nicheblog.dreamdiary.global.config.ElasticProperties;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import static io.nicheblog.dreamdiary.feature.journal.search.JournalSearchTestDatabase.*;
import static org.junit.jupiter.api.Assertions.*;

/** 독립적으로 정한 가상 문서·정답 집합으로 Nori 검색의 포함·제외 경계를 검증한다. 순서는 DB 계약이다. */
@EnabledIfSystemProperty(named="dreamdiary.elasticsearch.test-uri", matches="http://127\\.0\\.0\\.1:9200")
class JournalSearchQualityIntegrationTest {
    private static final String FIXTURE_LATIN_TITLE = "QUARTZ";
    private static final String FIXTURE_LATIN_BODY = "파란 우산을 접었다.";
    private static final String FIXTURE_COMPOUND_PART = "도서";
    private static final String FIXTURE_COMPOUND_SUFFIX = "관";
    private static final String FIXTURE_MAP_KEYWORD = "지도";
    private static final List<FixtureCase> FIXTURE_CASES = List.of(
            new FixtureCase("particle removal",List.of("도서관에서"),Set.of(101)),
            new FixtureCase("compound",List.of(FIXTURE_BODY_KEYWORD),Set.of(101)),
            new FixtureCase("compound component",List.of(FIXTURE_COMPOUND_PART),Set.of(101,105)),
            new FixtureCase("spaced compound stays in one field",List.of("도서 관"),Set.of(101)),
            new FixtureCase("compound suffix",List.of(FIXTURE_COMPOUND_SUFFIX),Set.of(101,105)),
            new FixtureCase("title or content",List.of(FIXTURE_MAP_KEYWORD),Set.of(101,104)),
            new FixtureCase("single item cannot cross fields",List.of("지도 기차"),Set.of()),
            new FixtureCase("separate items can cross fields",List.of(FIXTURE_MAP_KEYWORD,FIXTURE_REFLECTION_KEYWORD),Set.of(101,104)),
            new FixtureCase("reflection terms",List.of("기차 여행"),Set.of(101)),
            new FixtureCase("lowercase",List.of("quartz"),Set.of(103)),
            new FixtureCase("uppercase",List.of(FIXTURE_LATIN_TITLE),Set.of(103)),
            new FixtureCase("absent",List.of(FIXTURE_ABSENT_KEYWORD),Set.of()),
            new FixtureCase("punctuation has no tokens",List.of("!!!"),Set.of()),
            new FixtureCase("no latin prefix expansion",List.of("quar"),Set.of()),
            new FixtureCase("no typo expansion",List.of("도서괸"),Set.of()));

    /** 포함할 문서와 제외할 문서를 같은 corpus에 넣어 형태소·필드별 AND·문자 확장 경계를 함께 검사한다. */
    @Test
    void matchesExplicitExpectedSetsForKoreanAndLatinQueries() throws Exception {
        String fixtureIndex="fixture-journal-search-"+UUID.randomUUID();
        var properties=new ElasticProperties();
        properties.setUris(new String[]{System.getProperty("dreamdiary.elasticsearch.test-uri")});
        try(var rest=new ElasticConfig().elasticsearchRestClient(properties)) {
            var client=new ElasticsearchClient(new RestClientTransport(rest,new JacksonJsonpMapper(new ObjectMapper())));
            var index=new JournalSearchElasticsearchIndex(client,fixtureIndex,fixtureIndex+"-alias");
            try {
                index.beginRebuild();
                index.writeBatch(List.of(
                        new JournalSearchWrite(new JournalSearchDocument(101,FIXTURE_OWNER,"JOURNAL_DIARY",FIXTURE_TITLE,FIXTURE_BODY,List.of(FIXTURE_REFLECTION_BODY),false),1),
                        new JournalSearchWrite(new JournalSearchDocument(103,FIXTURE_OWNER,"JOURNAL_DIARY",FIXTURE_LATIN_TITLE,FIXTURE_LATIN_BODY,List.of(),false),1),
                        new JournalSearchWrite(new JournalSearchDocument(104,FIXTURE_OWNER,"JOURNAL_DIARY",FIXTURE_MAP_KEYWORD,FIXTURE_REFLECTION_KEYWORD,List.of(),false),1),
                        new JournalSearchWrite(new JournalSearchDocument(105,FIXTURE_OWNER,"JOURNAL_DIARY",FIXTURE_COMPOUND_PART,FIXTURE_COMPOUND_SUFFIX,List.of(),false),1)));
                index.completeRebuild();
                assertAll(FIXTURE_CASES.stream().map(fixture -> () -> {
                    var actual=index.findEntryIds(FIXTURE_OWNER,"JOURNAL_DIARY",fixture.keywords());
                    assertEquals(fixture.expectedIds(),Set.copyOf(actual),fixture.name());
                    assertEquals(actual.size(),Set.copyOf(actual).size(),fixture.name()+" duplicate IDs");
                }));
            } finally {
                if(client.indices().exists(request -> request.index(fixtureIndex)).value()) client.indices().delete(request -> request.index(fixtureIndex));
            }
        }
    }

    private record FixtureCase(String name,List<String> keywords,Set<Integer> expectedIds) { }
}
