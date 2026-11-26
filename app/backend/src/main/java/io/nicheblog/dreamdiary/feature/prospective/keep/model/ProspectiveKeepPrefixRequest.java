package io.nicheblog.dreamdiary.feature.prospective.keep.model;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/** Keep의 말머리 연결만 변경하는 요청. */
@Getter
@Setter
@NoArgsConstructor
public class ProspectiveKeepPrefixRequest {

    /** 선택할 말머리 ID. null이면 말머리 선택을 해제한다. */
    private Integer prefixId;
}
