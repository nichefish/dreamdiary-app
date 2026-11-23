package io.nicheblog.dreamdiary.global.config;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.time.Duration;

/**
 * ElasticProperty
 * <pre>
 *  application.yml에서 ElasticSearch 관련 설정값을 가져온다.
 * </pre>
 *
 * @author nichefish
 */
@Component
@ConfigurationProperties(prefix = "spring.elasticsearch")
@Getter
@Setter
public class ElasticProperties {

    /** ElasticSearch 사용자 */
    private String username;
    /** ElasticSearch 패스워드 */
    private String password;
    /** ElasticSearch uris */
    private String[] uris;
    /** 공식 spring.elasticsearch.connection-timeout. 큐 행 잠금 중 연결 대기를 제한한다. */
    private Duration connectionTimeout = Duration.ofSeconds(2);
    /** 공식 spring.elasticsearch.socket-timeout. 큐 행 잠금 중 응답 대기를 제한한다. */
    private Duration socketTimeout = Duration.ofSeconds(10);
}
