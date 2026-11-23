package io.nicheblog.dreamdiary.global.config;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import co.elastic.clients.json.jackson.JacksonJsonpMapper;
import co.elastic.clients.transport.rest_client.RestClientTransport;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.http.HttpHost;
import org.apache.http.auth.AuthScope;
import org.apache.http.auth.UsernamePasswordCredentials;
import org.apache.http.impl.client.BasicCredentialsProvider;
import org.elasticsearch.client.RestClient;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.Arrays;

/**
 * ElasticConfig
 * <pre>
 *  ElasticSearch 관련 설정 커스터마이즈.
 *  공식 Java API client와 공통 REST 연결을 구성하고 연결 수명은 Spring이 관리한다.
 * </pre>
 *
 * @author nichefish
 */
@Configuration
public class ElasticConfig {
    /** 공식 spring.elasticsearch 설정으로 시간 제한·선택적 기본 인증을 구성한다. */
    @Bean(destroyMethod = "close")
    public RestClient elasticsearchRestClient(ElasticProperties properties) {
        if (properties.getUris() == null || properties.getUris().length == 0) {
            throw new IllegalArgumentException("spring.elasticsearch.uris is required");
        }
        HttpHost[] hosts = Arrays.stream(properties.getUris()).map(value -> {
            if (value == null || value.isBlank()) throw new IllegalArgumentException("Elasticsearch URI is empty");
            String uri = value.trim();
            HttpHost host = HttpHost.create(uri.contains("://") ? uri : "http://" + uri);
            if (!"http".equals(host.getSchemeName()) && !"https".equals(host.getSchemeName())) {
                throw new IllegalArgumentException("Elasticsearch URI must use HTTP or HTTPS");
            }
            return host;
        }).toArray(HttpHost[]::new);
        int connectionTimeout = Math.toIntExact(properties.getConnectionTimeout().toMillis());
        int socketTimeout = Math.toIntExact(properties.getSocketTimeout().toMillis());
        if (connectionTimeout <= 0 || socketTimeout <= 0) {
            throw new IllegalArgumentException("Elasticsearch timeouts must be positive");
        }
        var builder = RestClient.builder(hosts).setRequestConfigCallback(request -> request
                .setConnectTimeout(connectionTimeout).setConnectionRequestTimeout(connectionTimeout)
                .setSocketTimeout(socketTimeout));
        if (properties.getUsername() != null && !properties.getUsername().isBlank()) {
            if (properties.getPassword() == null) throw new IllegalArgumentException("Elasticsearch password is required with username");
            var credentials = new BasicCredentialsProvider();
            credentials.setCredentials(AuthScope.ANY,
                    new UsernamePasswordCredentials(properties.getUsername(), properties.getPassword()));
            builder.setHttpClientConfigCallback(client -> client.setDefaultCredentialsProvider(credentials));
        }
        return builder.build();
    }

    /** REST 연결은 위 bean이 닫고 transport는 같은 연결과 애플리케이션 JSON mapper를 사용한다. */
    @Bean(destroyMethod = "")
    public RestClientTransport elasticsearchTransport(RestClient restClient, ObjectMapper objectMapper) {
        return new RestClientTransport(restClient, new JacksonJsonpMapper(objectMapper));
    }

    /** 검색 투영 adapter가 사용하는 공식 typed client를 제공한다. */
    @Bean
    public ElasticsearchClient elasticsearchClient(RestClientTransport transport) {
        return new ElasticsearchClient(transport);
    }
}
