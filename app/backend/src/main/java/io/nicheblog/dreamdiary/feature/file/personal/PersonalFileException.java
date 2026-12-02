package io.nicheblog.dreamdiary.feature.file.personal;

import lombok.Getter;

/** 파일명·물리 경로를 포함하지 않는 보관함 오류. */
@Getter
public class PersonalFileException extends RuntimeException {
    private final int status;
    public PersonalFileException(final int status, final String messageKey) {
        super(messageKey);
        this.status = status;
    }
}
