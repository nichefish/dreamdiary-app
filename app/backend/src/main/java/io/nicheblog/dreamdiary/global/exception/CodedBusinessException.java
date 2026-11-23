package io.nicheblog.dreamdiary.global.exception;

import lombok.Getter;
import java.util.Objects;

/** 안전한 사용자 메시지 키와 오류 코드를 함께 전달한다. 구체적인 HTTP 상태는 예외 처리기가 소유한다. */
@Getter
public class CodedBusinessException extends BusinessException {
    private final ErrorCode errorCode;

    /**
     * 실패 조건을 메시지 문자열에서 역추정하지 않고 명시한다.
     *
     * @param errorCode 문서화된 비즈니스 오류 코드
     * @param messageKey 기존 메시지 번들 키
     */
    public CodedBusinessException(final ErrorCode errorCode, final String messageKey) {
        super(messageKey);
        this.errorCode = Objects.requireNonNull(errorCode);
    }
}
