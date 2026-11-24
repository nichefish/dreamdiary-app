package io.nicheblog.dreamdiary.feature.user.account.mapstuct;

import io.nicheblog.dreamdiary.feature.user.account.entity.UserEntity;
import io.nicheblog.dreamdiary.feature.user.account.entity.UserStateEntity;
import io.nicheblog.dreamdiary.feature.user.account.mapstruct.UserMapstruct;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** 계정 상태가 목록·상세 조회 DTO까지 전달되는지 검증한다. */
class UserLockMappingTest {
    @ParameterizedTest
    @ValueSource(strings = {"Y", "N"})
    void mapsAccountLockStateToReadDto(final String lockedYn) throws Exception {
        final UserEntity entity = new UserEntity();
        entity.acntStus = UserStateEntity.builder().lockedYn(lockedYn).build();
        final var detail = UserMapstruct.INSTANCE.toDto(entity);
        assertEquals(lockedYn, detail.getLockedYn());
        assertEquals("Y".equals(lockedYn), detail.getIsLocked());
        assertEquals(lockedYn, UserMapstruct.INSTANCE.dtlToList(detail).getLockedYn());
    }
}
