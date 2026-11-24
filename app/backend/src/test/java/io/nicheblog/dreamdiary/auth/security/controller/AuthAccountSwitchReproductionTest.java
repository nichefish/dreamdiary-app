package io.nicheblog.dreamdiary.auth.security.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.nicheblog.dreamdiary.auth.config.AuthProperties;
import io.nicheblog.dreamdiary.auth.jwt.filter.JwtAuthenticationFilter;
import io.nicheblog.dreamdiary.auth.jwt.provider.JwtTokenProvider;
import io.nicheblog.dreamdiary.auth.jwt.service.RefreshTokenService;
import io.nicheblog.dreamdiary.auth.policy.service.AuthPolicyQueryService;
import io.nicheblog.dreamdiary.auth.policy.entity.AuthPolicyEntity;
import io.nicheblog.dreamdiary.auth.security.handler.SecurityErrorResponseWriter;
import io.nicheblog.dreamdiary.auth.security.matcher.PublicApiRequestMatcher;
import io.nicheblog.dreamdiary.auth.security.model.AuthInfo;
import io.nicheblog.dreamdiary.auth.security.model.RoleDto;
import io.nicheblog.dreamdiary.auth.security.provider.DreamdiaryAuthenticationProvider;
import io.nicheblog.dreamdiary.auth.security.provider.helper.AuthenticationHelper;
import io.nicheblog.dreamdiary.auth.security.service.AuthService;
import io.nicheblog.dreamdiary.auth.security.service.AuthSessionPolicyService;
import io.nicheblog.dreamdiary.auth.security.service.manager.DupIdLoginManager;
import io.nicheblog.dreamdiary.auth.security.util.AuthUtils;
import io.nicheblog.dreamdiary.auth.type.ClientChannel;
import io.nicheblog.dreamdiary.feature.user.my.service.UserMyService;
import io.nicheblog.dreamdiary.global.ActiveProfile;
import io.nicheblog.dreamdiary.global.Url;
import io.nicheblog.dreamdiary.global.handler.ApplicationEventPublisherWrapper;
import io.nicheblog.dreamdiary.infrastructure.web.util.CookieUtils;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.context.ApplicationEvent;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextPersistenceFilter;
import org.springframework.security.web.authentication.session.ChangeSessionIdAuthenticationStrategy;
import org.springframework.security.web.authentication.session.SessionAuthenticationStrategy;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.filter.RequestContextFilter;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import javax.servlet.Filter;
import javax.servlet.http.Cookie;
import java.util.List;
import java.util.Map;
import java.util.ArrayList;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertAll;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.doAnswer;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * JSON 로그인 계정 전환의 세션/JWT/보호된 조회 인증 일치를 보장하는 회귀 테스트.
 *
 * <p>Servlet 서버와 DB 없이 실제 컨트롤러·인증 provider·JWT 필터를 실행한다.
 * 세션 인증의 요청 간 저장/복원은 현재 Spring Security 5.7의 기본 repository와
 * persistence filter를 사용한다. 전체 보안 체인·중복 로그인 정책·세션 고정 보호를
 * 검증하는 테스트는 아니다. 기존 세션의 계정 전환에서도 새 JWT·앱 세션·인증 확인·
 * 보호된 조회가 새 계정으로 일치하고 이전 context 객체는 보존돼야 한다.</p>
 */
class AuthAccountSwitchReproductionTest {

    private static final String FIXTURE_ALPHA = "fixture-auth-alpha";
    private static final String FIXTURE_BETA = "fixture-auth-beta";
    private static final String FIXTURE_PASSWORD = "fixture-password-only";
    private static final String FIXTURE_REFRESH_TOKEN = "fixture-refresh-only";
    private static final String FIXTURE_JWT_SECRET = "fixture-auth-switch-signing-key-only";
    private static final String FIXTURE_OWNER_PATH = "/api/_fixture/auth-owner";
    private static final String FIXTURE_ROLE = "USER";
    private static final String FIXTURE_CREDENTIAL_FAILURE = "fixture-denied";
    private static final String FIXTURE_PROVIDER_FAILURE = "fixture-provider-failure";

    private final ObjectMapper objectMapper = new ObjectMapper();
    private MockMvc mvc;
    private JwtTokenProvider jwtTokenProvider;
    private AuthService authService;
    private AuthenticationHelper authenticationHelper;
    private ApplicationEventPublisherWrapper publisher;
    private Object previousCookieRequest;
    private Object previousCookieResponse;

    @BeforeEach
    void setUp() throws Exception {
        SecurityContextHolder.clearContext();
        previousCookieRequest = ReflectionTestUtils.getField(CookieUtils.class, "request");
        previousCookieResponse = ReflectionTestUtils.getField(CookieUtils.class, "response");

        authService = mock(AuthService.class);
        when(authService.loadUserByUsername(anyString())).thenAnswer(invocation ->
                fixtureAuthInfo(invocation.getArgument(0)));
        authenticationHelper = mock(AuthenticationHelper.class);
        when(authenticationHelper.validateAuth(any(Authentication.class), any(AuthInfo.class))).thenReturn(true);
        when(authenticationHelper.validateAuth(any(AuthInfo.class))).thenReturn(true);
        final AuthSessionPolicyService sessionPolicy = mock(AuthSessionPolicyService.class);
        when(sessionPolicy.getSessionTimeoutSeconds()).thenReturn(600L);
        when(sessionPolicy.getSessionTimeoutSecondsAsInt()).thenReturn(600);
        final AuthProperties properties = new AuthProperties();
        properties.getJwt().setSecret(FIXTURE_JWT_SECRET);
        jwtTokenProvider = new JwtTokenProvider(authService, authenticationHelper, sessionPolicy, properties);
        ReflectionTestUtils.invokeMethod(jwtTokenProvider, "init");

        final RefreshTokenService refreshTokenService = mock(RefreshTokenService.class);
        when(refreshTokenService.issue(anyString())).thenReturn(FIXTURE_REFRESH_TOKEN);
        when(refreshTokenService.getRefreshTokenTtlSeconds()).thenReturn(600L);
        final DreamdiaryAuthenticationProvider provider = new DreamdiaryAuthenticationProvider(
                authService, jwtTokenProvider, refreshTokenService, sessionPolicy, authenticationHelper);
        final ActiveProfile profile = new ActiveProfile();
        profile.setActive("test");
        final HttpSessionSecurityContextRepository repository = new HttpSessionSecurityContextRepository();
        final DefaultListableBeanFactory securityObjects = new DefaultListableBeanFactory();
        securityObjects.registerSingleton("sessionStrategy", new ChangeSessionIdAuthenticationStrategy());
        securityObjects.registerSingleton("contextRepository", repository);
        final AuthPolicyQueryService policyQueryService = mock(AuthPolicyQueryService.class);
        final AuthPolicyEntity policy = mock(AuthPolicyEntity.class);
        when(policy.getLoginAttemptLimit()).thenReturn(3);
        when(policyQueryService.getDtlEntity()).thenReturn(policy);
        when(authService.applyLoginFailCnt(anyString())).thenReturn(1);
        publisher = mock(ApplicationEventPublisherWrapper.class);
        final AuthRestController controller = new AuthRestController(
                mock(UserMyService.class), jwtTokenProvider, authService, refreshTokenService,
                provider, policyQueryService, sessionPolicy,
                publisher, profile,
                securityObjects.getBeanProvider(SessionAuthenticationStrategy.class),
                securityObjects.getBeanProvider(SecurityContextRepository.class));
        final JwtAuthenticationFilter jwtFilter = new JwtAuthenticationFilter(
                jwtTokenProvider, sessionPolicy, new SecurityErrorResponseWriter(objectMapper),
                new PublicApiRequestMatcher());

        mvc = MockMvcBuilders.standaloneSetup(controller, new FixtureOwnerController())
                .addFilters(new RequestContextFilter(), cookieBinding(),
                        new SecurityContextPersistenceFilter(repository),
                        jwtFilter)
                .build();
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
        ReflectionTestUtils.setField(CookieUtils.class, "request", previousCookieRequest);
        ReflectionTestUtils.setField(CookieUtils.class, "response", previousCookieResponse);
        DupIdLoginManager.removeKey(FIXTURE_ALPHA, ClientChannel.WEB);
        DupIdLoginManager.removeKey(FIXTURE_BETA, ClientChannel.WEB);
    }

    @Test
    void freshLoginUsesTheSameAccountForVerificationAndProtectedReads() throws Exception {
        final LoginState login = login(FIXTURE_BETA, null, null);

        assertThat(verifiedUsername(login)).isEqualTo(FIXTURE_BETA);
        assertThat(protectedOwner(login)).isEqualTo(FIXTURE_BETA);
        assertThat(persistedUsername(login.session())).isEqualTo(FIXTURE_BETA);
    }

    @Test
    void switchingBeforeTheFirstAuthenticatedReadUsesTheNewAccount() throws Exception {
        final LoginState alpha = login(FIXTURE_ALPHA, null, null);
        assertThat(persistedUsername(alpha.session())).isEqualTo(FIXTURE_ALPHA);
        final LoginState beta = login(FIXTURE_BETA, alpha.session(), alpha.cookie());

        assertThat(verifiedUsername(beta)).isEqualTo(FIXTURE_BETA);
        assertThat(protectedOwner(beta)).isEqualTo(FIXTURE_BETA);
    }

    @Test
    void sameAccountReloginKeepsVerificationAndProtectedReadsConsistent() throws Exception {
        final LoginState alpha = authenticatedAlpha();
        final LoginState relogin = login(FIXTURE_ALPHA, alpha.session(), alpha.cookie());

        assertThat(verifiedUsername(relogin)).isEqualTo(FIXTURE_ALPHA);
        assertThat(protectedOwner(relogin)).isEqualTo(FIXTURE_ALPHA);
    }

    @Test
    void switchingAnAuthenticatedSessionMustReplaceTheProtectedReadAccount() throws Exception {
        final LoginState alpha = authenticatedAlpha();
        final SecurityContext previousContext = (SecurityContext) alpha.session().getAttribute(
                HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY);
        final LoginState beta = login(FIXTURE_BETA, alpha.session(), alpha.cookie());
        final String verified = verifiedUsername(beta);
        final String owner = protectedOwner(beta);

        assertAll(
                () -> assertThat(jwtTokenProvider.getUsernameFromToken(beta.cookie().getValue()))
                        .as("new access token subject").isEqualTo(FIXTURE_BETA),
                () -> assertThat(((AuthInfo) beta.session().getAttribute("authInfo")).getUsername())
                        .as("application session authInfo").isEqualTo(FIXTURE_BETA),
                () -> assertThat(verified).as("JWT verification endpoint").isEqualTo(FIXTURE_BETA),
                () -> assertThat(owner).as("protected read via AuthUtils").isEqualTo(FIXTURE_BETA),
                () -> assertThat(persistedUsername(beta.session()))
                        .as("persisted Spring Security authentication").isEqualTo(FIXTURE_BETA),
                () -> assertThat(previousContext.getAuthentication().getName()).isEqualTo(FIXTURE_ALPHA),
                () -> assertThat(beta.session().getAttribute(
                        HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY)).isNotSameAs(previousContext)
        );
    }

    @Test
    void loggingOutBeforeSwitchingCreatesAConsistentNewSession() throws Exception {
        final LoginState alpha = authenticatedAlpha();
        mvc.perform(post(Url.API_AUTH_LGOUT_JSON).servletPath(Url.API_AUTH_LGOUT_JSON)
                        .session(alpha.session()).cookie(alpha.cookie()))
                .andExpect(status().isOk());
        assertThat(alpha.session().isInvalid()).isTrue();
        final LoginState beta = login(FIXTURE_BETA, null, null);

        assertThat(verifiedUsername(beta)).isEqualTo(FIXTURE_BETA);
        assertThat(protectedOwner(beta)).isEqualTo(FIXTURE_BETA);
    }

    @Test
    void aValidNewTokenWithoutTheOldServerSessionUsesTheNewAccount() throws Exception {
        final LoginState alpha = authenticatedAlpha();
        final LoginState beta = login(FIXTURE_BETA, alpha.session(), alpha.cookie());
        final MvcResult firstRead = mvc.perform(get(FIXTURE_OWNER_PATH).servletPath(FIXTURE_OWNER_PATH)
                        .cookie(beta.cookie()))
                .andExpect(status().isOk()).andReturn();

        assertThat(body(firstRead).path("owner").asText()).isEqualTo(FIXTURE_BETA);
        assertThat(persistedUsername((MockHttpSession) firstRead.getRequest().getSession(false)))
                .isEqualTo(FIXTURE_BETA);
    }

    @Test
    void successEventsObserveTheNewStoredAuthentication() throws Exception {
        final LoginState alpha = authenticatedAlpha();
        final List<String> actors = new ArrayList<>();
        doAnswer(invocation -> {
            final var attributes = (ServletRequestAttributes) RequestContextHolder.currentRequestAttributes();
            actors.add(AuthUtils.requireLoginUsername());
            actors.add(persistedUsername((MockHttpSession) attributes.getRequest().getSession(false)));
            return null;
        }).when(publisher).publishAsyncEvent(any(ApplicationEvent.class));

        login(FIXTURE_BETA, alpha.session(), alpha.cookie());

        assertThat(actors).containsExactly(FIXTURE_BETA, FIXTURE_BETA, FIXTURE_BETA, FIXTURE_BETA);
    }

    @Test
    void rejectedCredentialsDoNotReplaceTheExistingAuthentication() throws Exception {
        final LoginState alpha = authenticatedAlpha();
        when(authenticationHelper.validateAuth(any(Authentication.class), any(AuthInfo.class)))
                .thenThrow(new BadCredentialsException(FIXTURE_CREDENTIAL_FAILURE));

        final MvcResult failure = mvc.perform(post(Url.API_AUTH_LOGIN).servletPath(Url.API_AUTH_LOGIN)
                        .session(alpha.session()).cookie(alpha.cookie()).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("username", FIXTURE_BETA,
                                "password", FIXTURE_PASSWORD))))
                .andExpect(status().isUnauthorized()).andReturn();

        assertThat(failure.getResponse().getCookie(CookieUtils.JWT_COOKIE_NAME)).isNull();
        assertThat(persistedUsername(alpha.session())).isEqualTo(FIXTURE_ALPHA);
        assertThat(verifiedUsername(alpha)).isEqualTo(FIXTURE_ALPHA);
        assertThat(protectedOwner(alpha)).isEqualTo(FIXTURE_ALPHA);
    }

    @Test
    void providerRuntimeFailureDoesNotReplaceTheExistingAuthentication() throws Exception {
        final LoginState alpha = authenticatedAlpha();
        when(authenticationHelper.validateAuth(any(Authentication.class), any(AuthInfo.class)))
                .thenThrow(new IllegalStateException(FIXTURE_PROVIDER_FAILURE));

        final MvcResult failure = mvc.perform(post(Url.API_AUTH_LOGIN).servletPath(Url.API_AUTH_LOGIN)
                        .session(alpha.session()).cookie(alpha.cookie()).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("username", FIXTURE_BETA,
                                "password", FIXTURE_PASSWORD))))
                .andExpect(status().isInternalServerError()).andReturn();

        assertThat(failure.getResponse().getCookie(CookieUtils.JWT_COOKIE_NAME)).isNull();
        assertThat(persistedUsername(alpha.session())).isEqualTo(FIXTURE_ALPHA);
        assertThat(protectedOwner(alpha)).isEqualTo(FIXTURE_ALPHA);
    }

    private LoginState authenticatedAlpha() throws Exception {
        final LoginState alpha = login(FIXTURE_ALPHA, null, null);
        assertThat(protectedOwner(alpha)).isEqualTo(FIXTURE_ALPHA);
        assertThat(persistedUsername(alpha.session())).isEqualTo(FIXTURE_ALPHA);
        return alpha;
    }

    private LoginState login(final String username, final MockHttpSession session, final Cookie cookie)
            throws Exception {
        final MockHttpServletRequestBuilder request = post(Url.API_AUTH_LOGIN)
                .servletPath(Url.API_AUTH_LOGIN)
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("username", username, "password", FIXTURE_PASSWORD)));
        if (session != null) request.session(session);
        if (cookie != null) request.cookie(cookie);
        final MvcResult result = mvc.perform(request).andExpect(status().isOk()).andReturn();
        assertThat(body(result).path("rsltObj").path("username").asText()).isEqualTo(username);
        final String authorization = result.getResponse().getHeader("Authorization");
        assertThat(authorization).startsWith("Bearer ");
        final Cookie nextCookie = result.getResponse().getCookie(CookieUtils.JWT_COOKIE_NAME);
        assertThat(nextCookie).isNotNull();
        assertThat(nextCookie.getValue()).isEqualTo(authorization.substring(7));
        return new LoginState((MockHttpSession) result.getRequest().getSession(false), nextCookie);
    }

    private String verifiedUsername(final LoginState login) throws Exception {
        return body(mvc.perform(get(Url.API_AUTH_INFO).servletPath(Url.API_AUTH_INFO)
                        .session(login.session()).cookie(login.cookie()))
                .andExpect(status().isOk()).andReturn()).path("rsltObj").path("username").asText();
    }

    private String protectedOwner(final LoginState login) throws Exception {
        return body(mvc.perform(get(FIXTURE_OWNER_PATH).servletPath(FIXTURE_OWNER_PATH)
                        .session(login.session()).cookie(login.cookie()))
                .andExpect(status().isOk()).andReturn()).path("owner").asText();
    }

    private JsonNode body(final MvcResult result) throws Exception {
        return objectMapper.readTree(result.getResponse().getContentAsByteArray());
    }

    private String persistedUsername(final MockHttpSession session) {
        final SecurityContext context = (SecurityContext) session.getAttribute(
                HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY);
        assertThat(context).isNotNull();
        return context.getAuthentication().getName();
    }

    private AuthInfo fixtureAuthInfo(final String username) {
        assertThat(username).isIn(FIXTURE_ALPHA, FIXTURE_BETA);
        return AuthInfo.builder().username(username).password(FIXTURE_PASSWORD)
                .roles(List.of(RoleDto.builder().roleKey(FIXTURE_ROLE).build())).permissions(List.of()).build();
    }

    /**
     * 애플리케이션의 요청/응답 주입 프록시 대신 mock 요청마다 쿠키 유틸을 연결한다.
     *
     * @return 요청 종료 후 기존 정적 참조를 복원하는 필터
     */
    private Filter cookieBinding() {
        return (request, response, chain) -> {
            ReflectionTestUtils.setField(CookieUtils.class, "request", request);
            ReflectionTestUtils.setField(CookieUtils.class, "response", response);
            try {
                chain.doFilter(request, response);
            } finally {
                ReflectionTestUtils.setField(CookieUtils.class, "request", previousCookieRequest);
                ReflectionTestUtils.setField(CookieUtils.class, "response", previousCookieResponse);
            }
        };
    }

    private record LoginState(MockHttpSession session, Cookie cookie) { }

    /** 실제 저널 읽기 경로와 같은 AuthUtils 인증 주체를 관측하는 가상 엔드포인트. */
    @RestController
    public static class FixtureOwnerController {
        @GetMapping(FIXTURE_OWNER_PATH)
        public Map<String, String> owner() {
            return Map.of("owner", AuthUtils.requireLoginUsername());
        }
    }
}
