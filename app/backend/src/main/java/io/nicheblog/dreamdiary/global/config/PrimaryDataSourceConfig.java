package io.nicheblog.dreamdiary.global.config;

import com.zaxxer.hikari.HikariDataSource;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.jdbc.DataSourceBuilder;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;
import javax.sql.DataSource;

/** 웹 앱과 명시적 JDBC 유지보수 명령이 공유하는 원본 연결 설정. ORM·스케줄러를 시작하지 않는다. */
@Configuration(proxyBeanMethods = false)
public class PrimaryDataSourceConfig {
    /**
     * 빈 등록 :: dataSource
     * `@ConfigurationProperties`를 통해 application.yml 속성을 자동 매핑한다.
     *
     * @return {@link DataSource} -- DataSource 객체
     */
    @Bean(name = "primaryOriginalDataSource")
    @Primary
    @ConfigurationProperties(prefix = "spring.datasource.primary")
    public DataSource dataSource() {
        return DataSourceBuilder.create().type(HikariDataSource.class).build();
    }
}
