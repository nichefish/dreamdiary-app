package io.nicheblog.dreamdiary.feature.journal.chapter.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.nicheblog.dreamdiary.auth.security.util.AuthUtils;
import io.nicheblog.dreamdiary.feature.journal.chapter.entity.JournalChapterEntity;
import io.nicheblog.dreamdiary.feature.journal.chapter.controller.JournalChapterRestController;
import io.nicheblog.dreamdiary.feature.journal.chapter.model.JournalChapterMoveResultDto;
import io.nicheblog.dreamdiary.feature.journal.chapter.repository.jpa.JournalChapterRepository;
import io.nicheblog.dreamdiary.feature.journal.chapter.type.ChapterType;
import io.nicheblog.dreamdiary.feature.journal.day.entity.JournalDayEntity;
import io.nicheblog.dreamdiary.feature.journal.day.model.JournalDayDto;
import io.nicheblog.dreamdiary.feature.journal.day.repository.jpa.JournalDayRepository;
import io.nicheblog.dreamdiary.feature.journal.day.service.JournalDayService;
import io.nicheblog.dreamdiary.feature.journal.day.service.helper.JournalDayResolvedGuard;
import io.nicheblog.dreamdiary.feature.journal._shared.handler.JournalCacheEvictWorker;
import io.nicheblog.dreamdiary.global.exception.BusinessException;
import io.nicheblog.dreamdiary.global.model.ServiceResponse;
import io.nicheblog.dreamdiary.global.util.MessageUtils;
import io.nicheblog.dreamdiary.infrastructure.web.model.AjaxResponse;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationContext;

import java.time.LocalDate;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/** 날짜 변경 응답과 기존 이동 제한을 실제 DB 없이 검증한다. */
@ExtendWith(MockitoExtension.class)
class JournalChapterMoveResultTest {
    private static final Integer FIXTURE_CHAPTER_ID = 101;
    private static final Integer FIXTURE_OLD_DAY_ID = 11;
    private static final Integer FIXTURE_NEW_DAY_ID = 12;
    private static final Integer FIXTURE_OWNER_ID = 21;
    private static final String FIXTURE_OWNER = "FIXTURE_OWNER";
    private static final String FIXTURE_DATE = "2030-02-12";
    @Mock private JournalChapterRepository repository;
    @Mock private JournalDayRepository journalDayRepository;
    @Mock private JournalDayService journalDayService;
    @Mock private JournalDayResolvedGuard journalDayResolvedGuard;
    @Mock private JournalCacheEvictWorker journalCacheEvictWorker;
    @Mock private ApplicationContext context;
    @Mock private JournalChapterService proxy;
    @InjectMocks private JournalChapterService service;

    /** 기존·신규·동일 일자 모두 확정된 소속 일자를 반환한다. */
    @Test
    void moveReturnsConfirmedDayForExistingNewAndSameDate() throws Exception {
        for (String mode : new String[]{"existing", "new", "same"}) {
            reset(repository, journalDayRepository, journalDayService, context, proxy);
            JournalChapterEntity chapter = fixtureChapter();
            JournalDayEntity target = new JournalDayEntity();
            target.setId("same".equals(mode) ? FIXTURE_OLD_DAY_ID : FIXTURE_NEW_DAY_ID);
            target.setJournalDate(LocalDate.parse(FIXTURE_DATE));
            target.setYy(2030); target.setMnth(2); target.setWeekStartDt(LocalDate.of(2030, 2, 11));
            when(repository.findById(FIXTURE_CHAPTER_ID)).thenReturn(Optional.of(chapter));
            if ("new".equals(mode)) {
                when(journalDayRepository.findByJournalDate(target.getJournalDate(), FIXTURE_OWNER_ID)).thenReturn(null, target);
            } else when(journalDayRepository.findByJournalDate(target.getJournalDate(), FIXTURE_OWNER_ID)).thenReturn(target);
            if (!"same".equals(mode)) {
                when(context.getBean(JournalChapterService.class)).thenReturn(proxy);
                when(repository.findLastIndexByJournalDay(target.getId())).thenReturn(Optional.of(3));
            }
            try (MockedStatic<AuthUtils> auth = fixtureAuth()) {
                ServiceResponse response = service.moveChapter(FIXTURE_CHAPTER_ID, FIXTURE_DATE);
                assertTrue(response.getRslt());
                Object payload = AjaxResponse.fromResponseWithObj(response, "FIXTURE_SUCCESS").getRsltObj();
                assertNotNull(payload);
                Map<?, ?> json = new ObjectMapper().convertValue(payload, Map.class);
                assertEquals(Map.of("id", FIXTURE_CHAPTER_ID, "journalDayId", target.getId(), "stdrdDt", FIXTURE_DATE), json);
                assertEquals(target.getId(), chapter.getJournalDayId());
                if ("same".equals(mode)) verify(repository, never()).saveAndFlush(any());
                else { verify(proxy).normalizeSortOrder(FIXTURE_OLD_DAY_ID); verify(proxy).normalizeSortOrder(target.getId()); }
                verify(journalDayService, times("new".equals(mode) ? 1 : 0)).regist(any(JournalDayDto.class));
            }
        }
    }

    /** DREAM 날짜 이동은 기존과 동일하게 거부한다. */
    @Test
    void dreamMoveRemainsRejected() {
        JournalChapterEntity chapter = fixtureChapter(); chapter.setChapterType(ChapterType.DREAM);
        when(repository.findById(FIXTURE_CHAPTER_ID)).thenReturn(Optional.of(chapter));
        try (MockedStatic<AuthUtils> auth = mockStatic(AuthUtils.class)) {
            auth.when(() -> AuthUtils.isCreatedBy(FIXTURE_OWNER)).thenReturn(true);
            assertThrows(BusinessException.class, () -> service.moveChapter(FIXTURE_CHAPTER_ID, FIXTURE_DATE));
            verifyNoInteractions(journalDayRepository); verify(repository, never()).saveAndFlush(any());
        }
    }

    /** 이동 컨트롤러가 소속 정보와 성공 메시지를 함께 직렬화 대상으로 전달한다. */
    @Test
    void controllerIncludesConfirmedMoveResult() throws Exception {
        ServiceResponse result = new ServiceResponse(); result.setRslt(true);
        JournalChapterMoveResultDto moved = new JournalChapterMoveResultDto(FIXTURE_CHAPTER_ID, FIXTURE_NEW_DAY_ID, FIXTURE_DATE);
        result.setRsltObj(moved);
        when(proxy.moveChapter(FIXTURE_CHAPTER_ID, FIXTURE_DATE)).thenReturn(result);
        try (MockedStatic<MessageUtils> messages = mockStatic(MessageUtils.class)) {
            messages.when(() -> MessageUtils.getMessage("common.result.success")).thenReturn("FIXTURE_SUCCESS");
            JournalChapterRestController controller = new JournalChapterRestController(proxy, null, null);
            AjaxResponse response = controller.journalChapterMoveAjax(FIXTURE_CHAPTER_ID, FIXTURE_DATE).getBody();
            assertNotNull(response); assertTrue(response.getRslt());
            assertEquals("FIXTURE_SUCCESS", response.getMessage()); assertSame(moved, response.getRsltObj());
        }
    }

    /** 가상 소유자의 일반 챕터를 만든다. */
    private JournalChapterEntity fixtureChapter() {
        JournalChapterEntity chapter = new JournalChapterEntity(); chapter.setId(FIXTURE_CHAPTER_ID);
        chapter.setJournalDayId(FIXTURE_OLD_DAY_ID); chapter.setChapterType(ChapterType.NOTE); chapter.setCreatedBy(FIXTURE_OWNER);
        return chapter;
    }

    /** 이동 권한·캐시 키에 필요한 인증 정보만 제공한다. */
    private MockedStatic<AuthUtils> fixtureAuth() {
        MockedStatic<AuthUtils> auth = mockStatic(AuthUtils.class);
        auth.when(() -> AuthUtils.isCreatedBy(FIXTURE_OWNER)).thenReturn(true);
        auth.when(AuthUtils::getLoginUsername).thenReturn(FIXTURE_OWNER);
        auth.when(AuthUtils::requireLoginUserId).thenReturn(FIXTURE_OWNER_ID);
        return auth;
    }
}
