package io.nicheblog.dreamdiary.global.exception;

/**
 * 메시지 번역과 독립적인 API 실패 조건의 식별자. 의미·대응 계약은 {@code docs/spec/ERROR_CODES.md}에 둔다.
 * HTTP 상태는 기존 응답 경로가 소유하며 코드는 상태나 예외 메시지를 변경하지 않는다.
 */
public enum ErrorCode {
    AUTH_REQUIRED,
    ACCESS_DENIED,
    VALIDATION_FAILED,
    BAD_REQUEST,
    NOT_FOUND,
    CONFLICT,
    PAYLOAD_TOO_LARGE,
    INTERNAL_ERROR,
    REFLECTION_TARGET_REQUIRED,
    REFLECTION_SAVE_FAILED,
    JOURNAL_SEARCH_NOT_READY,
    JOURNAL_SEARCH_UNAVAILABLE;

    /**
     * 공통 HTTP 오류의 기본 코드를 반환한다. 세부 검증·도메인 오류는 소유한 경로에서 지정한다.
     *
     * @param status 실제 HTTP 응답 상태
     * @return 공통 오류 식별자
     */
    public static ErrorCode fromHttpStatus(final int status) {
        return switch (status) {
            case 400 -> BAD_REQUEST;
            case 401 -> AUTH_REQUIRED;
            case 403 -> ACCESS_DENIED;
            case 404 -> NOT_FOUND;
            case 409 -> CONFLICT;
            case 413 -> PAYLOAD_TOO_LARGE;
            default -> INTERNAL_ERROR;
        };
    }
}
