package io.nicheblog.dreamdiary.feature.user.account.service;

import io.nicheblog.dreamdiary.auth.config.AuthProperties;
import io.nicheblog.dreamdiary.auth.policy.service.AuthPolicyQueryService;
import io.nicheblog.dreamdiary.auth.security.repository.jpa.RoleRepository;
import io.nicheblog.dreamdiary.feature.user.account.entity.UserEntity;
import io.nicheblog.dreamdiary.feature.user.account.entity.UserStateEntity;
import io.nicheblog.dreamdiary.feature.user.account.repository.jpa.UserRepository;
import io.nicheblog.dreamdiary.feature.user.account.spec.UserSpec;
import io.nicheblog.dreamdiary.global.util.date.DateUtils;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.crypto.password.PasswordEncoder;

import javax.persistence.EntityNotFoundException;
import java.time.LocalDateTime;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** 관리자 해제의 잠금 초기화·장기 미접속 해소·기타 인증 정보 보존을 검증한다. */
@ExtendWith(MockitoExtension.class)
class UserUnlockServiceTest {
    private static final Integer FIXTURE_USER_ID = 31;
    private static final String FIXTURE_PASSWORD = "FIXTURE_PASSWORD_HASH";
    private static final LocalDateTime FIXTURE_UNLOCK_AT = LocalDateTime.of(2026, 1, 15, 12, 30);
    @Mock private UserRepository repository;
    @Mock private UserSpec spec;
    @Mock private AuthPolicyQueryService authPolicyQueryService;
    @Mock private AuthProperties authProperties;
    @Mock private PasswordEncoder passwordEncoder;
    @Mock private UserPasswordHistoryService userPasswordHistoryService;
    @Mock private RoleRepository roleRepository;
    @InjectMocks private UserService service;

    @Test
    void unlockClearsLockStateAndRefreshesLastLoginWithoutChangingPassword() throws Exception {
        final UserEntity entity = new UserEntity();
        entity.setId(FIXTURE_USER_ID);
        entity.setPassword(FIXTURE_PASSWORD);
        entity.acntStus = UserStateEntity.builder().lockedYn("Y").loginFailCnt(4)
                .loginFailWindowStartedAt(LocalDateTime.now().minusMinutes(2))
                .lockExpiresAt(LocalDateTime.now().plusMinutes(30))
                .lastLoginAt(LocalDateTime.now().minusYears(1)).needsPasswordReset("Y").build();
        when(repository.findById(FIXTURE_USER_ID)).thenReturn(Optional.of(entity));
        when(repository.saveAndFlush(entity)).thenReturn(entity);
        // Date 기반 밀리초 시계와 LocalDateTime.now()의 나노초 비교 대신 저장 시각을 고정한다.
        try (MockedStatic<DateUtils> dates = mockStatic(DateUtils.class)) {
            dates.when(DateUtils::getCurrLocalDateTime).thenReturn(FIXTURE_UNLOCK_AT);
            assertTrue(service.userUnlock(FIXTURE_USER_ID).getRslt());
        }

        assertEquals("N", entity.acntStus.getLockedYn());
        assertEquals(0, entity.acntStus.getLoginFailCnt());
        assertNull(entity.acntStus.getLoginFailWindowStartedAt());
        assertNull(entity.acntStus.getLockExpiresAt());
        assertEquals(FIXTURE_UNLOCK_AT, entity.acntStus.getLastLoginAt());
        assertEquals(FIXTURE_PASSWORD, entity.getPassword());
        assertEquals("Y", entity.acntStus.getNeedsPasswordReset());
        verify(repository).saveAndFlush(entity);
    }

    @Test
    void missingAccountDoesNotWrite() {
        when(repository.findById(FIXTURE_USER_ID)).thenReturn(Optional.empty());
        assertThrows(EntityNotFoundException.class, () -> service.userUnlock(FIXTURE_USER_ID));
        verify(repository, never()).saveAndFlush(any());
    }
}
