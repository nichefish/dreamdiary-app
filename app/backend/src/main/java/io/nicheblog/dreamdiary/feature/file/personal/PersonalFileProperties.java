package io.nicheblog.dreamdiary.feature.file.personal;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/** 공개 정적 리소스와 분리한 개인 파일 저장 루트. */
@Component
@ConfigurationProperties(prefix = "app.personal-files")
@Getter
@Setter
public class PersonalFileProperties {
    private String rootDir = "files/personal";
}
