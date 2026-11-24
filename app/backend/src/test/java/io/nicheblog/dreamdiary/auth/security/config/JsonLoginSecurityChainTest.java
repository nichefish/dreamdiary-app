package io.nicheblog.dreamdiary.auth.security.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.nicheblog.dreamdiary.auth.config.AuthProperties;
import io.nicheblog.dreamdiary.auth.jwt.filter.JwtAuthenticationFilter;
import io.nicheblog.dreamdiary.auth.jwt.provider.JwtTokenProvider;
import io.nicheblog.dreamdiary.auth.jwt.service.RefreshTokenService;
import io.nicheblog.dreamdiary.auth.oauth2.handler.OAuth2AuthenticationFailureHandler;
import io.nicheblog.dreamdiary.auth.oauth2.handler.OAuth2AuthenticationSuccessHandler;
import io.nicheblog.dreamdiary.auth.policy.model.AuthPolicyQueryDto;
import io.nicheblog.dreamdiary.auth.policy.service.AuthPolicyQueryService;
import io.nicheblog.dreamdiary.auth.security.controller.AuthRestController;
import io.nicheblog.dreamdiary.auth.security.handler.AjaxAwareAuthenticationEntryPoint;
import io.nicheblog.dreamdiary.auth.security.handler.LoginFailureHandler;
import io.nicheblog.dreamdiary.auth.security.handler.LoginSuccessHandler;
import io.nicheblog.dreamdiary.auth.security.handler.LogoutHandler;
import io.nicheblog.dreamdiary.auth.security.handler.SecurityErrorResponseWriter;
import io.nicheblog.dreamdiary.auth.security.matcher.PublicApiRequestMatcher;
import io.nicheblog.dreamdiary.auth.security.matcher.WebSocketHandshakeRequestMatcher;
import io.nicheblog.dreamdiary.auth.security.model.AuthInfo;
import io.nicheblog.dreamdiary.auth.security.model.RoleDto;
import io.nicheblog.dreamdiary.auth.security.provider.DreamdiaryAuthenticationProvider;
import io.nicheblog.dreamdiary.auth.security.provider.helper.AuthenticationHelper;
import io.nicheblog.dreamdiary.auth.security.service.AuthService;
import io.nicheblog.dreamdiary.auth.security.service.AuthSessionPolicyService;
import io.nicheblog.dreamdiary.auth.security.service.manager.DupIdLoginManager;
import io.nicheblog.dreamdiary.auth.security.session.ClientChannelSessionRegistry;
import io.nicheblog.dreamdiary.auth.security.util.AuthUtils;
import io.nicheblog.dreamdiary.auth.type.ClientChannel;
import io.nicheblog.dreamdiary.feature.user.my.service.UserMyService;
import io.nicheblog.dreamdiary.global.ActiveProfile;
import io.nicheblog.dreamdiary.global.Url;
import io.nicheblog.dreamdiary.global.handler.ApplicationEventPublisherWrapper;
import io.nicheblog.dreamdiary.global.handler.CustomEventBus;
import io.nicheblog.dreamdiary.infrastructure.web.util.CookieUtils;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.context.ApplicationEvent;
import org.springframework.boot.convert.ApplicationConversionService;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.core.env.Environment;
import org.springframework.core.env.MapPropertySource;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockServletContext;
import org.springframework.security.core.Authentication;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.client.registration.InMemoryClientRegistrationRepository;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserRequest;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserService;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.session.HttpSessionEventPublisher;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.filter.RequestContextFilter;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import javax.servlet.Filter;
import javax.servlet.http.Cookie;
import javax.servlet.http.HttpSessionEvent;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** 실제 보안 설정과 JSON 컨트롤러의 인증 저장·세션 정책 결합을 가상 계정으로 검증한다. */
class JsonLoginSecurityChainTest {
    private static final String FIXTURE_ALPHA = "fixture-chain-alpha";
    private static final String FIXTURE_BETA = "fixture-chain-beta";
    private static final String FIXTURE_PASSWORD = "fixture-chain-password";
    private static final String FIXTURE_SECRET = "fixture-chain-signing-secret-only";
    private static final String FIXTURE_REFRESH = "fixture-chain-refresh";
    private static final String FIXTURE_OWNER_PATH = "/api/_fixture/chain-owner";
    private static final String FIXTURE_OLD_WEB = "fixture-old-web";
    private static final String FIXTURE_OLD_MOBILE = "fixture-old-mobile";
    private static final String FIXTURE_BETA_MOBILE = "fixture-beta-mobile";
    private static final String FIXTURE_ALPHA_PERMISSION = "fixture.permission.alpha";
    private static final String FIXTURE_BETA_PERMISSION = "fixture.permission.beta";
    private static final String FIXTURE_ROLE = "USER";
    private static final String FIXTURE_POLICY_SOURCE = "fixture-policy";
    private static final String FIXTURE_POLICY_PROPERTY = "fixture.duplicateAllowed";
    private static final String FIXTURE_REMEMBER_PARAMETER = "fixture-remember-me";
    private static final String FIXTURE_OAUTH_REGISTRATION = "fixture-oauth";
    private static final String FIXTURE_CLIENT_ID = "fixture-client";
    private static final String FIXTURE_OAUTH_BASE_URI = "http://example.invalid";

    private final ObjectMapper mapper = new ObjectMapper();

    @AfterEach
    void clearAuthentication() {
        SecurityContextHolder.clearContext();
        DupIdLoginManager.removeKey(FIXTURE_ALPHA, ClientChannel.WEB);
        DupIdLoginManager.removeKey(FIXTURE_BETA, ClientChannel.WEB);
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void jsonLoginUsesTheConfiguredSessionPolicyAndPersistsTheNewAccount(final boolean duplicateAllowed)
            throws Exception {
        try (AnnotationConfigWebApplicationContext context = new AnnotationConfigWebApplicationContext()) {
            final MockServletContext servletContext = new MockServletContext();
            context.setServletContext(servletContext);
            context.addBeanFactoryPostProcessor(factory ->
                    factory.setConversionService(new ApplicationConversionService()));
            context.getEnvironment().getPropertySources().addFirst(new MapPropertySource(FIXTURE_POLICY_SOURCE,
                    Map.of(FIXTURE_POLICY_PROPERTY, duplicateAllowed)));
            context.register(FixtureConfiguration.class);
            context.refresh();
            servletContext.setAttribute(WebApplicationContext.ROOT_WEB_APPLICATION_CONTEXT_ATTRIBUTE, context);

            final List<String> eventActors = new ArrayList<>();
            doAnswer(invocation -> {
                eventActors.add(AuthUtils.requireLoginUsername());
                return null;
            }).when(context.getBean(ApplicationEventPublisherWrapper.class))
                    .publishAsyncEvent(any(ApplicationEvent.class));

            final ClientChannelSessionRegistry registry = context.getBean(ClientChannelSessionRegistry.class);
            if (!duplicateAllowed) {
                registry.registerNewSession(FIXTURE_OLD_WEB, fixtureInfo(FIXTURE_ALPHA), ClientChannel.WEB);
                registry.registerNewSession(FIXTURE_OLD_MOBILE, fixtureInfo(FIXTURE_ALPHA), ClientChannel.MOBILE);
                registry.registerNewSession(FIXTURE_BETA_MOBILE, fixtureInfo(FIXTURE_BETA), ClientChannel.MOBILE);
            }
            final MockMvc mvc = MockMvcBuilders.webAppContextSetup(context)
                    .addFilters(new RequestContextFilter(), cookieBinding())
                    .apply(springSecurity()).build();
            final MockHttpSession anonymousSession = new MockHttpSession(servletContext);
            final String anonymousId = anonymousSession.getId();
            final LoginState alpha = login(mvc, FIXTURE_ALPHA, anonymousSession, null);
            assertThat(alpha.session().getId()).isNotEqualTo(anonymousId);
            final String alphaId = alpha.session().getId();
            final SecurityContext alphaContext = persistedContext(alpha.session());
            final LoginState beta = login(mvc, FIXTURE_BETA, alpha.session(), alpha.cookie());

            assertThat(beta.session().getId()).isNotEqualTo(alphaId);
            assertThat(persistedContext(beta.session()).getAuthentication().getName()).isEqualTo(FIXTURE_BETA);
            assertThat(persistedContext(beta.session())).isNotSameAs(alphaContext);
            assertThat(alphaContext.getAuthentication().getName()).isEqualTo(FIXTURE_ALPHA);
            final MvcResult verification = mvc.perform(get(Url.API_AUTH_INFO).servletPath(Url.API_AUTH_INFO)
                    .session(beta.session()).cookie(beta.cookie())).andExpect(status().isOk()).andReturn();
            assertThat(mapper.readTree(verification.getResponse().getContentAsByteArray())
                    .path("rsltObj").path("username").asText()).isEqualTo(FIXTURE_BETA);
            final MvcResult protectedRead = mvc.perform(get(FIXTURE_OWNER_PATH).servletPath(FIXTURE_OWNER_PATH)
                    .session(beta.session()).cookie(beta.cookie())).andExpect(status().isOk()).andReturn();
            assertThat(mapper.readTree(protectedRead.getResponse().getContentAsByteArray())
                    .path("owner").asText()).isEqualTo(FIXTURE_BETA);
            assertThat(eventActors).containsExactly(FIXTURE_ALPHA, FIXTURE_ALPHA, FIXTURE_BETA, FIXTURE_BETA);

            if (duplicateAllowed) {
                assertThat(registry.getAllPrincipals()).isEmpty();
            } else {
                assertThat(registry.getSessionInformation(FIXTURE_OLD_WEB).isExpired()).isTrue();
                assertThat(registry.getSessionInformation(FIXTURE_OLD_MOBILE).isExpired()).isFalse();
                assertThat(registry.getSessionInformation(FIXTURE_BETA_MOBILE).isExpired()).isFalse();
                assertThat(registry.getSessionInformation(alphaId)).isNull();
                final AuthInfo registered = (AuthInfo) registry.getSessionInformation(beta.session().getId())
                        .getPrincipal();
                assertThat(registered.getUsername()).isEqualTo(FIXTURE_BETA);
                assertThat(registry.getClientChannel(beta.session().getId())).isEqualTo(ClientChannel.WEB);
            }
        }
    }

    private LoginState login(final MockMvc mvc, final String username, final MockHttpSession session,
                             final Cookie previousCookie) throws Exception {
        var request = post(Url.API_AUTH_LOGIN).servletPath(Url.API_AUTH_LOGIN).session(session)
                .header(ClientChannel.HEADER_NAME, ClientChannel.WEB.name()).with(containerSessionIdEvents())
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsString(Map.of("username", username, "password", FIXTURE_PASSWORD)));
        if (previousCookie != null) request.cookie(previousCookie);
        final MvcResult result = mvc.perform(request).andExpect(status().isOk()).andReturn();
        assertThat(mapper.readTree(result.getResponse().getContentAsByteArray()).path("rslt").asBoolean()).isTrue();
        final Cookie cookie = result.getResponse().getCookie(CookieUtils.JWT_COOKIE_NAME);
        assertThat(cookie).isNotNull();
        return new LoginState((MockHttpSession) result.getRequest().getSession(false), cookie);
    }

    /** MockMvc가 자동 발생시키지 않는 컨테이너의 세션 ID 변경 listener 호출만 보충한다. */
    private RequestPostProcessor containerSessionIdEvents() {
        return request -> {
            request.setRequestedSessionId(request.getSession().getId());
            request.setRequestedSessionIdValid(true);
            final MockHttpServletRequest observed = spy(request);
            doAnswer(invocation -> {
                final String oldId = observed.getSession().getId();
                final String newId = (String) invocation.callRealMethod();
                new HttpSessionEventPublisher().sessionIdChanged(new HttpSessionEvent(observed.getSession()), oldId);
                return newId;
            }).when(observed).changeSessionId();
            return observed;
        };
    }

    /** 가상 요청/응답에 쿠키 유틸을 연결하고 요청 종료 시 기존 참조를 복원한다. */
    private Filter cookieBinding() {
        return (request, response, chain) -> {
            final Object oldRequest = ReflectionTestUtils.getField(CookieUtils.class, "request");
            final Object oldResponse = ReflectionTestUtils.getField(CookieUtils.class, "response");
            ReflectionTestUtils.setField(CookieUtils.class, "request", request);
            ReflectionTestUtils.setField(CookieUtils.class, "response", response);
            try { chain.doFilter(request, response); }
            finally {
                ReflectionTestUtils.setField(CookieUtils.class, "request", oldRequest);
                ReflectionTestUtils.setField(CookieUtils.class, "response", oldResponse);
            }
        };
    }

    private SecurityContext persistedContext(final MockHttpSession session) {
        return (SecurityContext) session.getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY);
    }

    private static AuthInfo fixtureInfo(final String username) {
        assertThat(username).isIn(FIXTURE_ALPHA, FIXTURE_BETA);
        return AuthInfo.builder().username(username).password(FIXTURE_PASSWORD)
                .roles(List.of(RoleDto.builder().roleKey(FIXTURE_ROLE).build()))
                .permissions(List.of(FIXTURE_BETA.equals(username)
                        ? FIXTURE_BETA_PERMISSION : FIXTURE_ALPHA_PERMISSION)).build();
    }

    private record LoginState(MockHttpSession session, Cookie cookie) { }

    /** 외부 서비스와 실제 데이터 없이 제품 보안 설정을 기동하는 가상 경계. */
    @Configuration
    @EnableWebMvc
    @Import({WebSecurityAdapter.class, AuthRestController.class, FixtureOwnerController.class})
    static class FixtureConfiguration {
        @Bean AuthService authService() {
            final AuthService service = mock(AuthService.class);
            when(service.loadUserByUsername(anyString())).thenAnswer(i -> fixtureInfo(i.getArgument(0)));
            return service;
        }
        @Bean AuthenticationHelper authenticationHelper() throws Exception {
            final AuthenticationHelper helper = mock(AuthenticationHelper.class);
            when(helper.validateAuth(any(Authentication.class), any(AuthInfo.class))).thenReturn(true);
            when(helper.validateAuth(any(AuthInfo.class))).thenReturn(true);
            return helper;
        }
        @Bean AuthSessionPolicyService authSessionPolicyService() {
            final AuthSessionPolicyService policy = mock(AuthSessionPolicyService.class);
            when(policy.getSessionTimeoutSeconds()).thenReturn(600L);
            when(policy.getSessionTimeoutSecondsAsInt()).thenReturn(600);
            return policy;
        }
        @Bean AuthProperties authProperties() {
            final AuthProperties properties = new AuthProperties();
            properties.getJwt().setSecret(FIXTURE_SECRET);
            properties.getRememberMe().setKey(FIXTURE_SECRET);
            properties.getRememberMe().setParam(FIXTURE_REMEMBER_PARAMETER);
            return properties;
        }
        @Bean JwtTokenProvider jwtTokenProvider(AuthService service, AuthenticationHelper helper,
                                                AuthSessionPolicyService policy, AuthProperties properties) {
            return new JwtTokenProvider(service, helper, policy, properties);
        }
        @Bean RefreshTokenService refreshTokenService() {
            final RefreshTokenService service = mock(RefreshTokenService.class);
            when(service.issue(anyString())).thenReturn(FIXTURE_REFRESH);
            when(service.getRefreshTokenTtlSeconds()).thenReturn(600L);
            return service;
        }
        @Bean DreamdiaryAuthenticationProvider authenticationProvider(AuthService service, JwtTokenProvider jwt,
                RefreshTokenService refresh, AuthSessionPolicyService policy, AuthenticationHelper helper) {
            return new DreamdiaryAuthenticationProvider(service, jwt, refresh, policy, helper);
        }
        @Bean SecurityErrorResponseWriter securityErrorResponseWriter() {
            return new SecurityErrorResponseWriter(new ObjectMapper());
        }
        @Bean JwtAuthenticationFilter jwtAuthenticationFilter(JwtTokenProvider jwt, AuthSessionPolicyService policy,
                SecurityErrorResponseWriter writer, PublicApiRequestMatcher matcher) {
            return new JwtAuthenticationFilter(jwt, policy, writer, matcher);
        }
        @Bean AuthPolicyQueryService authPolicyQueryService(Environment environment) throws Exception {
            final AuthPolicyQueryDto dto = mock(AuthPolicyQueryDto.class);
            when(dto.getDuplicateLoginAllowedYn()).thenReturn(
                    environment.getProperty(FIXTURE_POLICY_PROPERTY, Boolean.class, false) ? "Y" : "N");
            final AuthPolicyQueryService service = mock(AuthPolicyQueryService.class);
            when(service.getDtlDto()).thenReturn(dto);
            return service;
        }
        @Bean ActiveProfile activeProfile() { final ActiveProfile p = new ActiveProfile(); p.setActive("test"); return p; }
        @Bean UserMyService userMyService() { return mock(UserMyService.class); }
        @Bean ApplicationEventPublisherWrapper publisher() { return mock(ApplicationEventPublisherWrapper.class); }
        @Bean Executor taskExecutor() { return Runnable::run; }
        @Bean CustomEventBus customEventBus() { return mock(CustomEventBus.class); }
        @Bean ClientChannelSessionRegistry sessionRegistry() { return new ClientChannelSessionRegistry(); }
        @Bean PublicApiRequestMatcher publicApiRequestMatcher() { return new PublicApiRequestMatcher(); }
        @Bean WebSocketHandshakeRequestMatcher webSocketHandshakeRequestMatcher() { return new WebSocketHandshakeRequestMatcher(); }
        @Bean LoginFailureHandler webLoginFailureHandler() { return mock(LoginFailureHandler.class); }
        @Bean LoginSuccessHandler webLoginSuccessHandler() { return mock(LoginSuccessHandler.class); }
        @Bean OAuth2AuthenticationSuccessHandler oauth2AuthenticationSuccessHandler() { return mock(OAuth2AuthenticationSuccessHandler.class); }
        @Bean OAuth2AuthenticationFailureHandler oauth2AuthenticationFailureHandler() { return mock(OAuth2AuthenticationFailureHandler.class); }
        @Bean AjaxAwareAuthenticationEntryPoint ajaxAwareAuthenticationEntryPoint() { return mock(AjaxAwareAuthenticationEntryPoint.class); }
        @Bean LogoutHandler logoutHandler() { return mock(LogoutHandler.class); }
        @Bean @SuppressWarnings("unchecked")
        OAuth2UserService<OAuth2UserRequest, OAuth2User> oauth2UserService() { return mock(OAuth2UserService.class); }
        @Bean ClientRegistrationRepository clientRegistrationRepository() {
            return new InMemoryClientRegistrationRepository(ClientRegistration.withRegistrationId(FIXTURE_OAUTH_REGISTRATION)
                    .clientId(FIXTURE_CLIENT_ID).clientSecret(FIXTURE_SECRET)
                    .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
                    .redirectUri(FIXTURE_OAUTH_BASE_URI + "/callback").authorizationUri(FIXTURE_OAUTH_BASE_URI + "/authorize")
                    .tokenUri(FIXTURE_OAUTH_BASE_URI + "/token").userInfoUri(FIXTURE_OAUTH_BASE_URI + "/user")
                    .userNameAttributeName("sub").build());
        }
    }

    /** 실제 보안 체인 뒤에서 인증 주체를 관측하는 가상 API. */
    @RestController
    public static class FixtureOwnerController {
        @GetMapping(FIXTURE_OWNER_PATH)
        @PreAuthorize("hasAuthority('" + FIXTURE_BETA_PERMISSION + "')")
        public Map<String, String> owner() { return Map.of("owner", AuthUtils.requireLoginUsername()); }
    }
}
