package io.nicheblog.dreamdiary.feature.journal._shared.state;

import lombok.Builder;
import lombok.Getter;
import lombok.Setter;

/**
 * JournalState
 * 저널 상태 캐시용 객체
 *
 * @author nichefish
 */
@Getter
@Setter
@Builder
public class JournalState {

    /** 글접기 여부 */
    private Boolean collapsed;
    /** Reflection 펼침 고정 여부 */
    private Boolean expanded;
    /** 중요 여부 */
    private Boolean imprtc;
    /** 참조 여부 */
    private Boolean refrnc;
    /** 악몽 (꿈 전용, {@link io.nicheblog.dreamdiary.feature.attachable.state.StateKey#NHTMR}) */
    private Boolean nhtmr;
    /** 입면 환각 (꿈 전용, {@link io.nicheblog.dreamdiary.feature.attachable.state.StateKey#HALLUC}) */
    private Boolean halluc;
}
