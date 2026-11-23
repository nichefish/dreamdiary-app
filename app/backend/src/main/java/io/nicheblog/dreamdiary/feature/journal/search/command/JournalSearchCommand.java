package io.nicheblog.dreamdiary.feature.journal.search.command;

import com.zaxxer.hikari.HikariDataSource;
import io.nicheblog.dreamdiary.DreamdiaryApplication;
import io.nicheblog.dreamdiary.feature.journal.search.port.JournalSearchIndexMaintenance;
import io.nicheblog.dreamdiary.feature.journal.search.port.JournalSearchOutbox;
import io.nicheblog.dreamdiary.feature.journal.search.service.JournalSearchReindexService;
import io.nicheblog.dreamdiary.global.config.ElasticConfig;
import io.nicheblog.dreamdiary.global.config.ElasticProperties;
import io.nicheblog.dreamdiary.global.config.PrimaryDataSourceConfig;
import io.nicheblog.dreamdiary.infrastructure.search.journal.*;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.Banner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.autoconfigure.jackson.JacksonAutoConfiguration;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.core.env.Environment;
import javax.sql.DataSource;
import java.io.PrintStream;
import java.net.URI;
import java.util.Arrays;
import java.util.Set;

/** 로컬 검색 유지보수 진입점. 웹 앱의 component scan·초기화·스케줄링을 수행하지 않는다. */
public final class JournalSearchCommand {
    private JournalSearchCommand() { }

    /** status/reindex만 허용하고 정상·미준비·오류를 종료 코드 0/2/1로 구분한다. */
    public static void main(String[] args) {
        int result=1;
        if (args.length!=1 || !Set.of("status","reindex").contains(args[0])) {
            System.err.println("Usage: JournalSearchCommand status|reindex");
            System.exit(2);
        }
        try {
            DreamdiaryApplication.loadDotEnvProperties();
            var application=new SpringApplication(CommandConfiguration.class);
            application.setWebApplicationType(WebApplicationType.NONE);
            application.setBannerMode(Banner.Mode.OFF);
            application.setLogStartupInfo(false);
            try (var context=application.run()) {
                var source=context.getBean("primaryOriginalDataSource",HikariDataSource.class);
                requireLocalTargets(context.getEnvironment(),source.getJdbcUrl(),context.getBean(ElasticProperties.class));
                var outbox=context.getBean(JournalSearchOutbox.class);
                var index=context.getBean(JournalSearchIndexMaintenance.class);
                if ("reindex".equals(args[0])) {
                    try (var lease=JournalSearchRebuildLock.acquire(source)) {
                        long requested=context.getBean(JournalSearchReindexService.class).rebuild();
                        System.out.println("REINDEX_COMPLETE requested="+requested);
                    }
                }
                result=status(outbox,index,System.out);
            }
        } catch (Exception error) {
            result=1;
            // JDBC/설정/ES 예외 원문에는 인증 정보나 원문이 들어갈 수 있다.
            System.err.println("JOURNAL_SEARCH_COMMAND_FAILED errorType="+error.getClass().getSimpleName());
        }
        System.exit(result);
    }

    /** 상태 집계만 출력하며 없는 index와 미반영 요청을 정상 준비 완료로 표시하지 않는다. */
    static int status(JournalSearchOutbox outbox,JournalSearchIndexMaintenance index,PrintStream output) throws Exception {
        var state=index.status();
        long pending=outbox.pendingCount();
        boolean ready=state.exists() && state.initialized() && pending==0;
        output.printf("JOURNAL_SEARCH_STATUS state=%s indexExists=%s initialized=%s active=%d tombstones=%d pending=%d%n",
                ready ? "READY" : "NOT_READY",state.exists(),state.initialized(),state.activeDocuments(),state.tombstones(),pending);
        return ready ? 0 : 2;
    }

    /** 연결을 사용하기 전에 local 프로필과 모든 DB/ES 호스트의 loopback 범위를 검증한다. */
    static void requireLocalTargets(Environment environment,String jdbcUrl,ElasticProperties properties) {
        if (!Arrays.equals(environment.getActiveProfiles(),new String[]{"local"})) throw new IllegalArgumentException("Local profile is required");
        if (jdbcUrl==null || !jdbcUrl.startsWith("jdbc:mariadb://") || !isLoopback(URI.create(jdbcUrl.substring(5)))) {
            throw new IllegalArgumentException("Loopback MariaDB is required");
        }
        if (properties.getUris()==null || properties.getUris().length==0) throw new IllegalArgumentException("Loopback Elasticsearch is required");
        for (String value:properties.getUris()) {
            if (value==null || value.isBlank() || !isLoopback(URI.create(value.contains("://") ? value : "http://"+value))) {
                throw new IllegalArgumentException("Loopback Elasticsearch is required");
            }
        }
    }

    private static boolean isLoopback(URI uri) {
        return uri.getHost()!=null && Set.of("localhost","127.0.0.1","[::1]","::1").contains(uri.getHost().toLowerCase(java.util.Locale.ROOT));
    }

    /** 명시적 main source로만 사용한다. @Configuration/component scan이 없어 웹 앱은 이 구성을 발견하지 않는다. */
    @Import({PrimaryDataSourceConfig.class,ElasticConfig.class,JacksonAutoConfiguration.class,
            JournalSearchOutboxRepository.class,JournalSearchJdbcDocumentSource.class,
            JournalSearchElasticsearchIndex.class,JournalSearchReindexService.class})
    @EnableConfigurationProperties(ElasticProperties.class)
    public static class CommandConfiguration {
        /** 같은 Hikari 설정을 사용하되 유지보수 조회는 SQL 관측 래퍼를 거치지 않는다. 원본 bean만 닫는다. */
        @Bean(name="primaryDataSource",destroyMethod="")
        public DataSource commandDataSource(@Qualifier("primaryOriginalDataSource") DataSource source) { return source; }
    }
}
