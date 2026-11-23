package io.nicheblog.dreamdiary.feature.journal.search.command;

import io.nicheblog.dreamdiary.feature.journal.search.port.JournalSearchIndexMaintenance;
import io.nicheblog.dreamdiary.feature.journal.search.port.JournalSearchOutbox;
import io.nicheblog.dreamdiary.global.config.ElasticProperties;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.mock.env.MockEnvironment;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** 상태 명령의 무변경·실패 구분과 유지보수 context의 배치 격리를 검증한다. */
class JournalSearchCommandTest {
    @Test void readyStatusDoesNotMutateProjectionOrQueue() throws Exception {
        var outbox=mock(JournalSearchOutbox.class);
        var index=mock(JournalSearchIndexMaintenance.class);
        when(index.status()).thenReturn(new JournalSearchIndexMaintenance.Status(true,true,10,2));
        assertEquals(0,JournalSearchCommand.status(outbox,index,System.out));
        verify(index).status(); verify(outbox).pendingCount();
        verifyNoMoreInteractions(index,outbox);
    }
    @Test void missingIndexOrPendingWorkIsNotReady() throws Exception {
        var outbox=mock(JournalSearchOutbox.class);
        var index=mock(JournalSearchIndexMaintenance.class);
        when(index.status()).thenReturn(new JournalSearchIndexMaintenance.Status(false,false,0,0));
        assertEquals(2,JournalSearchCommand.status(outbox,index,System.out));
        when(index.status()).thenReturn(new JournalSearchIndexMaintenance.Status(true,true,10,2));
        when(outbox.pendingCount()).thenReturn(1L);
        assertEquals(2,JournalSearchCommand.status(outbox,index,System.out));
    }
    @Test void rejectsNonLocalProfileOrRemoteTargetBeforeDatabaseAccess() {
        var properties=new ElasticProperties(); properties.setUris(new String[]{"localhost:9200"});
        var local=new MockEnvironment().withProperty("spring.profiles.active","local"); local.setActiveProfiles("local");
        assertDoesNotThrow(() -> JournalSearchCommand.requireLocalTargets(local,"jdbc:mariadb://127.0.0.1:3306/FIXTURE_DATABASE",properties));
        assertThrows(IllegalArgumentException.class,() -> JournalSearchCommand.requireLocalTargets(local,"jdbc:mariadb://192.0.2.1:3306/FIXTURE_DATABASE",properties));
        properties.setUris(new String[]{"http://192.0.2.1:9200"});
        assertThrows(IllegalArgumentException.class,() -> JournalSearchCommand.requireLocalTargets(local,"jdbc:mariadb://localhost:3306/FIXTURE_DATABASE",properties));
        local.setActiveProfiles("prod");
        assertThrows(IllegalArgumentException.class,() -> JournalSearchCommand.requireLocalTargets(local,"jdbc:mariadb://localhost:3306/FIXTURE_DATABASE",properties));
    }
    @Test void commandContextLoadsOnlySearchInfrastructure() {
        new ApplicationContextRunner().withUserConfiguration(JournalSearchCommand.CommandConfiguration.class)
                .withPropertyValues("spring.datasource.primary.driver-class-name=org.h2.Driver",
                        "spring.datasource.primary.jdbc-url=jdbc:h2:mem:FIXTURE_COMMAND_CONTEXT",
                        "spring.elasticsearch.uris=http://127.0.0.1:9200")
                .run(context -> {
                    assertNull(context.getStartupFailure());
                    assertNotNull(context.getBean(io.nicheblog.dreamdiary.feature.journal.search.service.JournalSearchReindexService.class));
                    for(String absent:new String[]{"dreamdiaryInitializer","journalSearchWorker","entityManagerFactory","requestMappingHandlerMapping","taskScheduler"}) {
                        assertFalse(context.containsBean(absent),absent);
                    }
                });
    }
}
