package io.nicheblog.dreamdiary.feature.user.account.controller;

import io.nicheblog.dreamdiary.auth.jwt.provider.JwtTokenProvider;
import io.nicheblog.dreamdiary.auth.security.handler.SecurityErrorResponseWriter;
import io.nicheblog.dreamdiary.auth.security.matcher.PublicApiRequestMatcher;
import io.nicheblog.dreamdiary.auth.security.service.AuthSessionPolicyService;
import io.nicheblog.dreamdiary.feature.user.account.service.UserService;
import io.nicheblog.dreamdiary.global.model.ServiceResponse;
import io.nicheblog.dreamdiary.infrastructure.web.config.WebMvcTestSliceSupportConfig;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Bean;
import org.springframework.http.MediaType;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.method.configuration.EnableGlobalMethodSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** 관리자 계정 해제 API의 실행 권한과 응답 경계를 검증한다. */
@WebMvcTest(UserRestController.class)
@Import({WebMvcTestSliceSupportConfig.class, UserUnlockControllerTest.MethodSecurityConfig.class})
@ActiveProfiles("test")
class UserUnlockControllerTest {
    private static final Integer FIXTURE_USER_ID = 31;
    private static final String FIXTURE_UNLOCK_URL = "/api/users/{id}/unlock";

    /** 운영과 같은 permission 기반 메서드 권한 검사를 활성화한다. */
    @TestConfiguration
    @EnableGlobalMethodSecurity(prePostEnabled = true, proxyTargetClass = true)
    static class MethodSecurityConfig {
        /** 외부 OAuth 설정을 로드하지 않고 API 인증과 실제 메서드 권한 검사를 분리해 검증한다. */
        @Bean
        SecurityFilterChain apiSecurity(final HttpSecurity http) throws Exception {
            http.authorizeRequests().anyRequest().authenticated();
            http.exceptionHandling().authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED));
            return http.build();
        }
    }

    @Autowired private MockMvc mvc;
    @MockBean private UserService service;
    @MockBean private JwtTokenProvider jwtTokenProvider;
    @MockBean private AuthSessionPolicyService authSessionPolicyService;
    @MockBean private SecurityErrorResponseWriter securityErrorResponseWriter;
    @MockBean private PublicApiRequestMatcher publicApiRequestMatcher;

    @Test
    @WithMockUser(authorities = "menu.admin.user_account")
    void permittedAdministratorUnlocksSelectedAccount() throws Exception {
        when(service.userUnlock(FIXTURE_USER_ID)).thenReturn(ServiceResponse.builder().rslt(true).build());
        mvc.perform(post(FIXTURE_UNLOCK_URL, FIXTURE_USER_ID).with(csrf()).accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isOk()).andExpect(jsonPath("$.rslt").value(true));
        verify(service).userUnlock(FIXTURE_USER_ID);
    }

    @Test
    @WithMockUser(authorities = "menu.admin.user_account")
    void businessFailureIsNotReportedAsSuccess() throws Exception {
        when(service.userUnlock(FIXTURE_USER_ID)).thenReturn(ServiceResponse.builder().rslt(false).build());
        mvc.perform(post(FIXTURE_UNLOCK_URL, FIXTURE_USER_ID).with(csrf()).accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isOk()).andExpect(jsonPath("$.rslt").value(false));
    }

    @Test
    @WithMockUser(roles = "MNGR")
    void managerRoleWithoutAccountPermissionCannotUnlock() throws Exception {
        mvc.perform(post(FIXTURE_UNLOCK_URL, FIXTURE_USER_ID).with(csrf()).accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isForbidden());
        verifyNoInteractions(service);
    }

    @Test
    @WithMockUser(roles = "USER")
    void ordinaryUserCannotUnlock() throws Exception {
        mvc.perform(post(FIXTURE_UNLOCK_URL, FIXTURE_USER_ID).with(csrf()).accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isForbidden());
        verifyNoInteractions(service);
    }

    @Test
    void unauthenticatedRequestCannotUnlock() throws Exception {
        mvc.perform(post(FIXTURE_UNLOCK_URL, FIXTURE_USER_ID).with(csrf()).accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(service);
    }
}
