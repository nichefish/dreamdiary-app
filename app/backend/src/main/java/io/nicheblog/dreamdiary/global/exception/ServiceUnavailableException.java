package io.nicheblog.dreamdiary.global.exception;

/** 준비되지 않았거나 일시적으로 사용할 수 없는 서비스의 안전한 HTTP 503 오류. */
public class ServiceUnavailableException extends CodedBusinessException {
    /** 코드와 번역 키를 전달하며 외부 응답·원문을 예외에 포함하지 않는다. */
    public ServiceUnavailableException(ErrorCode code, String messageKey) { super(code, messageKey); }
}
