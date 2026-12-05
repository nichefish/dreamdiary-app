package io.nicheblog.dreamdiary.feature.journal.annual.controller;

import io.nicheblog.dreamdiary.feature.journal.annual.model.JournalAnnualDto;
import io.nicheblog.dreamdiary.feature.journal.annual.service.my.MyJournalAnnualService;
import io.nicheblog.dreamdiary.global.Url;
import io.nicheblog.dreamdiary.global.util.MessageUtils;
import org.junit.jupiter.api.Test;
import org.mockito.MockedStatic;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** 연간 결산 상세의 존재·미등록 응답을 HTTP 경계에서 검증한다. */
class JournalAnnualRestControllerTest {

    private static final int FIXTURE_YEAR = 2024;
    private static final int FIXTURE_ID = 71;

    /** 회원 범위 상세 조회가 미등록을 반환하면 성공 응답에서 본문 데이터만 생략한다. */
    @Test
    void detailOfMissingAnnualIsSuccessfulEmpty() throws Exception {
        final MyJournalAnnualService service = mock(MyJournalAnnualService.class);
        when(service.getMyDetailDtoByYy(FIXTURE_YEAR)).thenReturn(null);

        try (final MockedStatic<MessageUtils> messages = mockStatic(MessageUtils.class)) {
            messages.when(() -> MessageUtils.getMessage("common.result.success")).thenReturn("success");
            mvc(service).perform(get(Url.JOURNAL_ANNUAL, FIXTURE_YEAR))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.rslt").value(true))
                    .andExpect(jsonPath("$.rsltObj").doesNotExist());
        }
    }

    /** 저장된 결산은 같은 응답 형식과 ID를 유지한다. */
    @Test
    void existingAnnualKeepsItsPayload() throws Exception {
        final MyJournalAnnualService service = mock(MyJournalAnnualService.class);
        final JournalAnnualDto dto = new JournalAnnualDto();
        dto.setId(FIXTURE_ID);
        dto.setYy(FIXTURE_YEAR);
        when(service.getMyDetailDtoByYy(FIXTURE_YEAR)).thenReturn(dto);

        try (final MockedStatic<MessageUtils> messages = mockStatic(MessageUtils.class)) {
            messages.when(() -> MessageUtils.getMessage("common.result.success")).thenReturn("success");
            mvc(service).perform(get(Url.JOURNAL_ANNUAL, FIXTURE_YEAR))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.rslt").value(true))
                    .andExpect(jsonPath("$.rsltObj.id").value(FIXTURE_ID))
                    .andExpect(jsonPath("$.rsltObj.yy").value(FIXTURE_YEAR));
        }
    }

    /** 실제 MVC 경로를 사용하고 데이터 조회는 가상 서비스로 대체한다. */
    private MockMvc mvc(final MyJournalAnnualService service) {
        return MockMvcBuilders.standaloneSetup(new JournalAnnualRestController(null, service, null, null)).build();
    }
}
