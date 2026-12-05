package io.nicheblog.dreamdiary.feature.prospective.keep.service;

import io.nicheblog.dreamdiary.auth.security.config.TestAuditConfig;
import io.nicheblog.dreamdiary.auth.security.exception.NotAuthorizedException;
import io.nicheblog.dreamdiary.feature.attachable._shared.type.ContentType;
import io.nicheblog.dreamdiary.feature.attachable.prefix.entity.PrefixContentEntity;
import io.nicheblog.dreamdiary.feature.attachable.prefix.model.PrefixDto;
import io.nicheblog.dreamdiary.feature.attachable.prefix.repository.jpa.PrefixContentRepository;
import io.nicheblog.dreamdiary.feature.attachable.prefix.service.PrefixService;
import io.nicheblog.dreamdiary.feature.prospective.keep.model.ProspectiveKeepDto;
import io.nicheblog.dreamdiary.feature.prospective.keep.model.ProspectiveKeepDtoTestFactory;
import io.nicheblog.dreamdiary.feature.prospective.project.model.ProspectiveProjectDto;
import io.nicheblog.dreamdiary.feature.prospective.project.service.ProspectiveProjectService;
import io.nicheblog.dreamdiary.feature.user.account.entity.UserEntity;
import io.nicheblog.dreamdiary.feature.user.account.entity.UserEntityTestFactory;
import io.nicheblog.dreamdiary.feature.user.account.repository.jpa.UserRepository;
import io.nicheblog.dreamdiary.global.TestConstant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import javax.annotation.Resource;
import javax.persistence.EntityManager;
import javax.persistence.PersistenceContext;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Keep 행 메뉴의 말머리 단독 변경({@link ProspectiveKeepService#changePrefix}) 계약 통합 테스트.
 * <pre>
 *  말머리만 교체·해제하고 본문·Project는 유지하며, 선택 검증은 등록·수정과 같은 계약을 따른다.
 * </pre>
 *
 * @author nichefish
 */
@SpringBootTest
@ActiveProfiles("test")
@Import(TestAuditConfig.class)
@Transactional
@WithMockUser(username = TestConstant.TEST_AUDITOR)
class ProspectiveKeepPrefixChangeIntegrationTest {

    private static final String KEEP_TYPE = ContentType.PROSPECTIVE_KEEP.key;
    private static final String FIXTURE_CONTENT = "보존할 가상 내용";

    @Resource
    private ProspectiveKeepService prospectiveKeepService;
    @Resource
    private ProspectiveProjectService prospectiveProjectService;
    @Resource
    private PrefixService prefixService;
    @Resource
    private PrefixContentRepository prefixContentRepository;
    @Resource
    private UserRepository userRepository;
    @PersistenceContext
    private EntityManager entityManager;

    /** 개인 Scope는 사용자 ID로 식별하므로 감사자 계정을 준비한다. */
    @BeforeEach
    void setUp() throws Exception {
        if (userRepository.findByUsername(TestConstant.TEST_AUDITOR).isPresent()) return;
        final UserEntity user = UserEntityTestFactory.create();
        user.setUsername(TestConstant.TEST_AUDITOR);
        user.setEmail("keep-prefix-auditor@example.test");
        userRepository.saveAndFlush(user);
    }

    /** 말머리만 교체·해제하고 본문과 Project 소속은 그대로 둔다. */
    @Test
    void changesAndClearsPrefixOnly() throws Exception {
        final PrefixDto first = createKeepPrefix("가상 말머리A", 1);
        final PrefixDto second = createKeepPrefix("가상 말머리B", 2);
        final ProspectiveProjectDto project = registProject("가상 프로젝트");
        final ProspectiveKeepDto registered = registKeep(first.getId(), project.getId());

        prospectiveKeepService.changePrefix(registered.getId(), second.getId());
        flushAndClear();
        assertEquals(second.getId(), linkedPrefixId(registered.getId()));
        final ProspectiveKeepDto changed = prospectiveKeepService.getDtlDto(registered.getId());
        assertEquals(FIXTURE_CONTENT, changed.getContent());
        assertEquals(project.getId(), changed.getProjectId());

        prospectiveKeepService.changePrefix(registered.getId(), null);
        flushAndClear();
        assertTrue(prefixContentRepository.findByRefIdAndRefContentType(registered.getId(), KEEP_TYPE).isEmpty());
        assertEquals(project.getId(), prospectiveKeepService.getDtlDto(registered.getId()).getProjectId());
    }

    /** 말머리가 없던 Keep에도 말머리를 새로 붙일 수 있다. */
    @Test
    void attachesPrefixToKeepWithoutPrefix() throws Exception {
        final PrefixDto prefix = createKeepPrefix("가상 말머리", 1);
        final ProspectiveKeepDto registered = registKeep(null, null);

        prospectiveKeepService.changePrefix(registered.getId(), prefix.getId());
        flushAndClear();

        assertEquals(prefix.getId(), linkedPrefixId(registered.getId()));
    }

    /** 비활성 말머리는 새로 고를 수 없지만, 이미 붙은 같은 말머리를 다시 고르는 것은 유지로 허용한다. */
    @Test
    void inactivePrefixRejectedForNewSelectionButKeptOnExisting() throws Exception {
        final PrefixDto kept = createKeepPrefix("유지할 말머리", 1);
        final PrefixDto retired = createKeepPrefix("내린 말머리", 2);
        final ProspectiveKeepDto registered = registKeep(kept.getId(), null);
        prefixService.setActive(KEEP_TYPE, kept.getId(), false);
        prefixService.setActive(KEEP_TYPE, retired.getId(), false);
        flushAndClear();

        assertThrows(IllegalStateException.class,
                () -> prospectiveKeepService.changePrefix(registered.getId(), retired.getId()));

        prospectiveKeepService.changePrefix(registered.getId(), kept.getId());
        flushAndClear();
        assertEquals(kept.getId(), linkedPrefixId(registered.getId()));
    }

    /** Project 말머리(PROSPECTIVE_PROJECT Scope)는 Keep 말머리로 쓸 수 없다. */
    @Test
    void projectPrefixCannotBeUsedForKeep() throws Exception {
        // Keep Scope를 준비해 Scope 누락이 아닌 다른 Scope의 말머리 접근 거부를 검증한다.
        createKeepPrefix("가상 Keep 말머리", 1);
        final PrefixDto projectPrefix = prefixService.create(ContentType.PROSPECTIVE_PROJECT.key, PrefixDto.builder()
                .name("Project용")
                .textClassCd("MUTED")
                .sortOrder(1)
                .build());
        final ProspectiveKeepDto registered = registKeep(null, null);
        flushAndClear();

        assertThrows(NotAuthorizedException.class,
                () -> prospectiveKeepService.changePrefix(registered.getId(), projectPrefix.getId()));
    }

    /** 가상 본문과 지정 말머리·Project로 Keep을 등록한다. */
    private ProspectiveKeepDto registKeep(final Integer prefixId, final Integer projectId) throws Exception {
        final ProspectiveKeepDto keep = ProspectiveKeepDtoTestFactory.create();
        keep.setContent(FIXTURE_CONTENT);
        keep.setPrefixId(prefixId);
        keep.setProjectId(projectId);
        return (ProspectiveKeepDto) prospectiveKeepService.regist(keep).getRsltObj();
    }

    /** 가상 Project를 등록한다. */
    private ProspectiveProjectDto registProject(final String title) throws Exception {
        return (ProspectiveProjectDto) prospectiveProjectService.regist(
                ProspectiveProjectDto.builder().title(title).description("가상 설명").build()).getRsltObj();
    }

    /** Keep(PROSPECTIVE_KEEP) 개인 말머리를 만든다. */
    private PrefixDto createKeepPrefix(final String name, final Integer sortOrder) {
        return prefixService.create(KEEP_TYPE, PrefixDto.builder()
                .name(name)
                .textClassCd("MUTED")
                .sortOrder(sortOrder)
                .build());
    }

    /** Keep에 연결된 말머리 ID. 연결이 없으면 null. */
    private Integer linkedPrefixId(final Integer keepId) {
        return prefixContentRepository.findByRefIdAndRefContentType(keepId, KEEP_TYPE)
                .map(PrefixContentEntity::getPrefixId)
                .orElse(null);
    }

    /** 영속성 컨텍스트를 비워 다음 조회가 DB 상태를 읽게 한다. */
    private void flushAndClear() {
        entityManager.flush();
        entityManager.clear();
    }
}
