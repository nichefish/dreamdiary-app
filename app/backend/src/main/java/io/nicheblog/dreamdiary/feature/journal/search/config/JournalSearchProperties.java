package io.nicheblog.dreamdiary.feature.journal.search.config;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;
import org.springframework.validation.annotation.Validated;

import javax.validation.constraints.Max;
import javax.validation.constraints.AssertTrue;
import javax.validation.constraints.Min;
import javax.validation.constraints.NotNull;
import java.time.Duration;

/** 검색 outbox 워커의 제한된 배치와 지연 재시도를 구성한다. */
@Component
@ConfigurationProperties(prefix = "app.journal.search")
@Validated
@Getter
@Setter
public class JournalSearchProperties {
    /** 한 tick에서 처리할 최대 Primary 수. */
    @Min(1) @Max(100)
    private int batchSize = 20;
    /** 실패 요청을 다시 시도하기 전 대기 시간. */
    @NotNull
    private Duration retryDelay = Duration.ofSeconds(30);
    /** 키워드 검색에서 자신의 미반영 작업을 기다리는 최대 시간. */
    @NotNull
    private Duration searchWaitTimeout = Duration.ofSeconds(3);
    /** 이전 tick 종료 후 다음 tick까지의 간격. */
    @Min(100)
    private long fixedDelayMs = 1000;
    /** 프로세스 기동 후 첫 tick까지의 간격. */
    @Min(0)
    private long initialDelayMs = 15000;

    /** 잘못된 재시도 설정은 기동 시 거절해 처리되지 않는 큐로 숨기지 않는다. */
    @AssertTrue(message = "Journal search retry delay must be positive")
    public boolean isRetryDelayPositive() {
        return retryDelay != null && !retryDelay.isNegative() && !retryDelay.isZero();
    }
}
