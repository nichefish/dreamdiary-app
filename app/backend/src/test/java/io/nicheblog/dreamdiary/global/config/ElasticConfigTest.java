package io.nicheblog.dreamdiary.global.config;

import org.junit.jupiter.api.Test;

import java.time.Duration;

import static org.junit.jupiter.api.Assertions.*;

/** 네트워크 연결 없이 공식 클라이언트 설정의 필수 입력과 URI 해석을 검증한다. */
class ElasticConfigTest {
    private static final String FIXTURE_URI = "127.0.0.1:19200";

    @Test
    void acceptsTheExistingSchemeLessLocalUri() throws Exception {
        var properties = new ElasticProperties();
        properties.setUris(new String[]{FIXTURE_URI});
        try (var client = new ElasticConfig().elasticsearchRestClient(properties)) {
            assertEquals("127.0.0.1", client.getNodes().get(0).getHost().getHostName());
            assertEquals(19200, client.getNodes().get(0).getHost().getPort());
        }
    }

    @Test
    void rejectsMissingUrisAndUnboundedTimeouts() {
        var properties = new ElasticProperties();
        assertThrows(IllegalArgumentException.class, () -> new ElasticConfig().elasticsearchRestClient(properties));
        properties.setUris(new String[]{FIXTURE_URI});
        properties.setSocketTimeout(Duration.ZERO);
        assertThrows(IllegalArgumentException.class, () -> new ElasticConfig().elasticsearchRestClient(properties));
    }
}
