package io.nicheblog.dreamdiary.auth.security.config;

import io.nicheblog.dreamdiary.auth.security.handler.AjaxAwareAuthenticationEntryPoint;
import io.nicheblog.dreamdiary.auth.security.handler.SecurityErrorResponseWriter;
import io.nicheblog.dreamdiary.auth.security.model.AuthInfo;
import io.nicheblog.dreamdiary.feature.file.personal.*;
import io.nicheblog.dreamdiary.global.Url;
import io.nicheblog.dreamdiary.global.util.MessageUtils;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.MockedStatic;
import org.springframework.boot.autoconfigure.web.servlet.MultipartProperties;
import org.springframework.boot.convert.ApplicationConversionService;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.mock.web.MockServletContext;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** 제품 WebSecurityAdapter와 실제 디스크 보관함을 연결해 익명·계정 간 접근을 검증한다. */
class PersonalFileSecurityChainTest {
    private static final String FIXTURE_NAME = "가상 파일 + #.apk";
    private static final byte[] FIXTURE_BYTES = "FIXTURE_PRIVATE_BYTES".getBytes(java.nio.charset.StandardCharsets.UTF_8);
    @TempDir Path root;
    private AnnotationConfigWebApplicationContext context;
    private MockMvc mvc;
    private MockedStatic<MessageUtils> messages;

    @BeforeEach void setUp() throws Exception {
        messages = mockStatic(MessageUtils.class);
        messages.when(() -> MessageUtils.getMessage(anyString())).thenAnswer(i -> i.getArgument(0));
        context = new AnnotationConfigWebApplicationContext();
        final MockServletContext servlet = new MockServletContext();
        context.setServletContext(servlet);
        context.addBeanFactoryPostProcessor(factory -> factory.setConversionService(new ApplicationConversionService()));
        final PersonalFileProperties properties = new PersonalFileProperties();
        properties.setRootDir(root.toString());
        context.addBeanFactoryPostProcessor(factory -> {
            factory.registerSingleton("personalFileProperties", properties);
            factory.registerSingleton("multipartProperties", new MultipartProperties());
        });
        context.register(JsonLoginSecurityChainTest.FixtureConfiguration.class, PersonalFileService.class, PersonalFileRestController.class);
        context.refresh();
        servlet.setAttribute(WebApplicationContext.ROOT_WEB_APPLICATION_CONTEXT_ATTRIBUTE, context);
        final var entry = new AjaxAwareAuthenticationEntryPoint(context.getBean(SecurityErrorResponseWriter.class));
        doAnswer(i -> { entry.commence(i.getArgument(0), i.getArgument(1), i.getArgument(2)); return null; })
                .when(context.getBean(AjaxAwareAuthenticationEntryPoint.class)).commence(any(), any(), any());
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
    }
    @AfterEach void close() {
        if (context != null) context.close();
        if (messages != null) messages.close();
        org.springframework.security.core.context.SecurityContextHolder.clearContext();
    }

    @Test void anonymousListUploadAndDirectDownloadNeverReceiveFiles() throws Exception {
        mvc.perform(get(Url.USER_MY_FILES).accept("application/json")).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.errorCode").value("AUTH_REQUIRED"));
        mvc.perform(multipart(Url.USER_MY_FILES).file(file()).accept("application/json"))
                .andExpect(status().isUnauthorized());
        final String body = mvc.perform(get(Url.USER_MY_FILES_DOWNLOAD).param("name", FIXTURE_NAME))
                .andReturn().getResponse().getContentAsString();
        assertThat(body).contains("sign-in").doesNotContain("FIXTURE_PRIVATE_BYTES");
        assertThat(root.toFile().list()).isEmpty();
    }

    @Test void uploadAndDownloadArePrivateAttachmentsAndIgnoreRequestedOwner() throws Exception {
        mvc.perform(multipart(Url.USER_MY_FILES).file(file()).with(owner(101)).param("userId", "202")
                        .header("X-Requested-With", "XMLHttpRequest"))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"));
        assertThat(Files.readAllBytes(root.resolve("101").resolve(FIXTURE_NAME))).isEqualTo(FIXTURE_BYTES);
        assertThat(Files.exists(root.resolve("202"))).isFalse();
        mvc.perform(get(Url.USER_MY_FILES_DOWNLOAD).param("name", FIXTURE_NAME).with(owner(101)))
                .andExpect(status().isOk()).andExpect(content().bytes(FIXTURE_BYTES))
                .andExpect(content().contentType("application/octet-stream"))
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("Content-Disposition", org.hamcrest.Matchers.startsWith("attachment;")));
        mvc.perform(get(Url.USER_MY_FILES).with(owner(202)).param("userId", "101"))
                .andExpect(jsonPath("$.rsltObj.files").isEmpty()).andExpect(jsonPath("$.rsltObj.folder").value("202"));
        mvc.perform(get(Url.USER_MY_FILES_DOWNLOAD).with(owner(202)).param("name", FIXTURE_NAME))
                .andExpect(status().isNotFound());
    }

    @Test void pathEscapeAndCrossSiteSimpleUploadAreRejected() throws Exception {
        mvc.perform(multipart(Url.USER_MY_FILES).file(file()).with(owner(101)))
                .andExpect(status().isForbidden());
        mvc.perform(get(Url.USER_MY_FILES_DOWNLOAD).with(owner(101)).param("name", "../202/private.apk"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errorCode").value("BAD_REQUEST"));
        assertThat(Files.exists(root.resolve("101").resolve(FIXTURE_NAME))).isFalse();
    }

    private MockMultipartFile file() { return new MockMultipartFile("file", FIXTURE_NAME, "application/vnd.android.package-archive", FIXTURE_BYTES); }
    private RequestPostProcessor owner(int id) {
        return user(AuthInfo.builder().userId(id).username("FIXTURE_USER_" + id)
                .roles(List.of(io.nicheblog.dreamdiary.auth.security.model.RoleDto.builder().roleKey("ROLE_USER").build())).build());
    }
}
