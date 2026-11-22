package io.nicheblog.dreamdiary.infrastructure.web.model;

import com.fasterxml.jackson.annotation.JsonInclude;
import io.nicheblog.dreamdiary.global.model.ServiceResponse;
import io.nicheblog.dreamdiary.global.exception.ErrorCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import lombok.experimental.SuperBuilder;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * AjaxResponse
 * <pre>
 *  (공통) Ajax Response Body
 * </pre>
 *
 * @author nichefish
 */
@Getter
@Setter
@SuperBuilder(toBuilder = true)
@NoArgsConstructor
@JsonInclude(JsonInclude.Include.NON_NULL)
public class AjaxResponse
        extends ServiceResponse {

    /** status */
    private Integer status;

    /** 실패 조건 식별자. 성공 응답은 생략한다. */
    private ErrorCode errorCode;
    /** X-Trace-Id와 같은 요청 추적 ID. 서버 로그 조회용이다. */
    private String traceId;

    /**
     * 실패 응답에 진단 식별자를 부착한다. HTTP 상태·메시지·업무 데이터는 유지한다.
     *
     * @param code 오류 조건 코드
     * @param requestTraceId TraceFilter가 지정한 요청 ID
     * @return 현재 응답
     */
    public AjaxResponse withError(final ErrorCode code, final String requestTraceId) {
        this.errorCode = code;
        this.traceId = requestTraceId;
        return this;
    }

    /** TODO: url to replace? */
    private String url;

    /** 페이징 정보 */
    private PaginationInfo pagination;

    /* ----- */

    /**
     * 생성자.
     *
     * @param rslt AJAX 요청 결과 (true: 성공, false: 실패)
     * @param message 요청에 대한 메시지
     */
    public AjaxResponse(final Boolean rslt, final String message) {
        super(rslt, message);
        if (this.status == null) this.status = rslt ? 200 : 400;
    }

    /**
     * Ajax 결과 세팅.
     *
     * @param rslt AJAX 요청 결과 (true: 성공, false: 실패)
     * @param message 요청에 대한 메시지
     */
    public static AjaxResponse withAjaxResult(final Boolean rslt, final String message) {
        return AjaxResponse.builder()
                .rslt(rslt)
                .message(message)
                .status(rslt ? 200 : 400)
                .build();
    }

    /**
     * 정적 팩토리 메소드
     */
    public static AjaxResponse fromResponse(final ServiceResponse response, final String rsltMsg) {
        return AjaxResponse.builder()
                .rslt(response.getRslt())
                .message(rsltMsg)
                .build();
    }

    /**
     * 정적 팩토리 메소드
     */
    public static AjaxResponse fromResponseWithObj(final ServiceResponse response, final String rsltMsg) {
        return AjaxResponse.builder()
                .rslt(response.getRslt())
                .message(rsltMsg)
                .rsltObj(response.getRsltObj())
                .build();
    }

    /**
     * Ajax 결과 세팅.
     *
     * @param rslt AJAX 요청 결과 (true: 성공, false: 실패)
     * @param message 요청에 대한 메시지
     */
    public AjaxResponse setAjaxResult(final Boolean rslt, final String message) {
        setResult(rslt, message);
        if (this.status == null) this.status = rslt ? 200 : 400;
        return this;
    }

    /**
     * 체이닝 메소드
     */
    public AjaxResponse withObj(Object rsltObj) {
        this.setRsltObj(rsltObj);
        return this;
    }

    /**
     * 체이닝 메소드
     */
    public AjaxResponse withMap(HashMap<String, ?> rsltMap) {
        this.setRsltMap(rsltMap);
        return this;
    }
    /**
     * Map이 들어올 시 HashMap으로 변환.
     *
     * @param map 변환할 Map 객체
     */
    public AjaxResponse withMap(final Map<String, ?> map) {
        this.setRsltMap(new HashMap<>(map));
        return this;
    }

    /**
     * 체이닝 메소드
     */
    public AjaxResponse withList(List<?> rsltList) {
        this.setRsltList(rsltList);
        return this;
    }
}
