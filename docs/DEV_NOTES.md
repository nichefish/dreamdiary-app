# DEV NOTES


## Agent / CI 빌드 검증

Agent shell·일부 CI에는 PATH `npm`이 없다. **Vue 빌드는 Gradle Node로 돌린다** (`build.gradle` → `com.github.node-gradle.node`, `nodeProjectDir = app/frontend-vue`).

Java 빌드 계약 (2026-07-19): Gradle wrapper를 실행한 IDE·셸 JBR과 무관하게 Java compiler toolchain과 Gradle Daemon JVM은 17을 사용한다. `build.gradle`의 `java.toolchain`과 `gradle/gradle-daemon-jvm.properties`가 저장소 SSOT이며, 빌드 머신에는 JDK 17이 설치되어 있어야 한다. Lombok 1.18.42는 IntelliJ IDEA 2026.1.1의 JBR 25와 호환하고, `lombok.config`는 버전 갱신 전의 JaCoCo·Jackson annotation 생성 계약을 보존한다.

| 목적 | 명령 |
|------|------|
| Vue 프로덕션 빌드 | `./gradlew buildFrontend` |
| npm install | `./gradlew npmInstall` |
| 기타 package.json 스크립트 | `./gradlew npm_run_<script>` (`type-check` → `npm_run_type_check`) |

### Windows Agent 셸의 Gradle loopback 오류 해결

`Unable to establish loopback connection`과 함께 `sun.nio.ch.PipeImpl`, `UnixDomainSockets.connect0`, `SocketException: Invalid argument: connect`가 나타나면 **빌드 불가를 보고하거나 아래 폴백으로 넘어가기 전에 다음 옵션으로 Gradle을 실행한다.**

Windows Agent 셸 / Microsoft JDK 17.0.19에서 `-Djdk.net.unixdomain.tmpdir=C:/Dev`를 지정해 Gradle 실행 성공을 확인했다. `C:/Dev`는 실제 존재하는 디렉터리다. 이 옵션은 JDK 내부 Unix-domain socket의 임시 경로를 지정한다. 기본 임시 경로에서 실패하고 지정 경로에서 성공한 사실은 확인했으며, 기본 경로가 실패하는 환경 내부 원인은 미확정이다. `--no-daemon`만 적용하거나 `WindowsSelectorProvider`를 지정한 실행은 같은 오류로 실패했다.

PowerShell 실행 예시(옵션은 해당 실행에만 적용하고 원래 환경 변수 복원):

```powershell
$taskPreviousJavaOptions = $env:JAVA_TOOL_OPTIONS
$taskGradleExitCode = $null
try {
    $env:JAVA_TOOL_OPTIONS = (($taskPreviousJavaOptions + ' -Djdk.net.unixdomain.tmpdir=C:/Dev').Trim())
    .\gradlew.bat --no-daemon help
    $taskGradleExitCode = $LASTEXITCODE
} finally {
    $env:JAVA_TOOL_OPTIONS = $taskPreviousJavaOptions
}
if ($taskGradleExitCode -ne 0) {
    throw "Gradle 실패: exit code $taskGradleExitCode"
}
```

`help`를 필요한 `buildFrontend`, `compileJava`, `test` 등으로 바꾸어 사용한다. 저장소 설정이나 사용자 전역 JVM 설정을 바꾸지 않고 실행할 수 있다. PowerShell 호출 자체의 종료 상태와 Gradle 결과를 혼동하지 않도록 `$LASTEXITCODE`와 `BUILD SUCCESSFUL` / `BUILD FAILED`를 확인한다.

검증 결과(2026-10-07):
- `help`: `BUILD SUCCESSFUL`.
- `test --tests '*LifecycleServiceTest' --tests '*ProspectiveKeepServiceTest'`: 두 클래스 합계 20개 테스트, 실패 0개·오류 0개. 실행에 포함된 `buildFrontend` 성공.
- 위 선별 테스트 실행 전체는 `jacocoTestCoverageVerification`에서 실패했다. LINE 8%·INSTRUCTION 7%가 하한 9%보다 낮았다. loopback 문제 해결과 테스트 통과는 확인됐지만 전체 빌드 게이트 통과를 의미하지 않는다. 커버리지 검증은 전체 테스트 실행 결과로 판단하며 기존 하한을 유지한다.

아래 폴백은 위 옵션을 적용한 Gradle 실행까지 실패한 경우에 검토한다.
gradlew 폴백 (2026-07-10): 일부 agent shell 에서는 `./gradlew` 가 데몬 loopback 연결 실패(`Unable to establish loopback connection`)로 아예 동작하지 않는다 — IntelliJ·일반 터미널에서는 정상이므로 셸 환경 한정 문제다. 이때는 Gradle 이 받아둔 `.gradle/nodejs/node-v<버전>-win-x64` 를 PATH 에 추가하고 `app/frontend-vue` 에서 `npm run build` / `npm run test` 를 직접 실행한다 — `buildFrontend` 와 동일 Node 버전·동일 스크립트라 게이트 등가.

Java 컴파일 검증 폴백 (2026-08-14 실증): 이 셸에서는 `./gradlew compileJava` 도 (`--no-daemon`·샌드박스 해제 포함) 동일 loopback 으로 막힌다. 그래도 gradle 없이 `javac` 로 등가 검증이 가능하다:
- classpath = `build/classes/java/main`(직전 성공 빌드 산출) + `~/.gradle/caches/modules-2` 하위 전 `*.jar` (경로 `/c/`→`C:/`, `;` 로 join)
- `-processorpath` = 캐시의 `lombok-<버전>.jar`, 옵션 `-proc:full -encoding UTF-8`
- 소스셋 = 신규/편집 `.java` + 그들이 참조하는 편집 소스(예: `Url`/`ApiUrl`/`AppUrl` 를 함께 넣는다). jar 수가 많아 명령행 한계를 넘으므로 **반드시 `javac @argfile`** 로 넘긴다. Windows `javac` 이므로 `-d /tmp/..` 는 `C:\tmp\..` 로 나간다(git-bash `/tmp` 아님). exit 0 + `.class` 생성으로 확인하며, Lombok `@SuperBuilder` 도 컴파일된 부모(`.class`) 경계를 넘어 정상 동작한다.
- 전제: `build/classes/java/main` 이 없으면(클린 트리) 이 폴백은 못 쓴다 — 이때만 사용자 머신 `./gradlew build` 로 넘긴다. 어느 경우든 JDK 17 은 설치되어 있어야 Gradle Daemon JVM 기준을 충족한다.


백엔드 테스트·배포 게이트 (`gradle/testconfig.gradle`, `Dockerfile`, 2026-07-05):
- `ignoreFailures` 제거 — `./gradlew test` / `check` / `build` 는 테스트 실패 시 중단된다. (`bootJar` 는 `test` 비의존.)
- JaCoCo 하한: LINE·INSTRUCTION 9% (측정 baseline ~10.5%, 회귀 차단용).
- Docker 런타임: `eclipse-temurin:17-jre-jammy` — build.gradle Java 17 과 일치.

인코딩 게이트: `python scripts/check_encoding.py` (`npm run check:encoding`과 동일).

에이전트용 상세: `.cursor/rules/agent-build-toolchain.mdc`

---

## 공통 인코딩 게이트

- `npm run check:encoding` → `scripts/check_encoding.py`. 실패 시 **해당 변경 묶음 전체 폐기·되돌림**(부분 통과 없음). `scripts/`에는 검증 외 자동 수정 도구를 두지 않는다(`scripts/README.md`).

---

## 문서 기록 원칙

- **남길 것**: 아키텍처·SSOT·마이그레이션 방향, 제거·합의된 단일 경로, 되돌리기 어려운 계약, 운영·보안상 필수 결정.
- **남기지 말 것**: 자잘한 리네임·한 줄 수정·매 커밋 단위 “변경 로그”용 `.md` 양산.
- **같은 주제·같은 마이그레이션**은 이 파일(또는 `DESIGN_NOTES.md`) 안에서 정리한다. Phase별로 파일을 새로 만들지 말고, 필요하면 **한 문서에 `### Phase N` 섹션**만 둔다.
- UTF-8 깨짐이 보이면 **일괄 스크립트·전역 치환으로 복구하지 말고** 해당 범위에서 작업을 중단한다. (연쇄 손상 방지.)

---

## 설정 네임스페이스

- `spring.*` 아래에는 Spring Boot/Spring Security가 직접 해석하는 공식 설정만 둔다. 앱 코드가 임의로 읽는 커스텀 설정은 `spring.*`에 새로 추가하지 않는다.
- DreamDiary 앱 런타임 설정은 `app.*`로 수렴한다. 인증 커스텀 설정은 `app.auth.*`를 사용한다.
- 외부 연동 커스텀 설정은 `app.integration.*`를 사용한다.
- 커스텀 `app.*` 설정을 Java 코드에서 읽을 때는 새 `@Value`를 늘리지 않고, 책임 경계의 `*Properties` 클래스에 `@ConfigurationProperties`로 바인딩한다.
- Spring Boot/외부 라이브러리 공식 namespace(`spring.*`, `server.*`, `springdoc.*`)는 공식 설정 계약을 유지한다. 앱 코드가 소수 값을 직접 참조해야 하는 경우에도 별도 `app.*` 래핑을 기본값으로 만들지 않는다.
- JWT 직접 발급 설정은 `app.auth.jwt.*`, refresh token 유지 시간은 `app.auth.refresh-token.*`에 둔다. 사용자 체감 세션 유지 시간처럼 재기동 없이 바뀌어야 하는 정책은 yml/env가 아니라 `auth_policy`를 SSOT로 둔다.

## JSON 로그인 계정 전환의 인증 정합

2026-11-25 초기 조사에서는 사용자 승인으로 [고정 실행 파일 비교 준비 중의 계정 불일치](#고정-실행-파일의-교대-비교-조사)를 가상 계정 두 개로 재현했다. 실행 중인 웹 앱·브라우저 로그인·DB·ES는 조작하지 않았다. `AuthAccountSwitchReproductionTest`는 실제 `AuthRestController`·`DreamdiaryAuthenticationProvider`·`JwtTokenProvider`·`JwtAuthenticationFilter`와 현재 Spring Security 5.7.11의 `SecurityContextPersistenceFilter`/`HttpSessionSecurityContextRepository`를 MockMvc에 연결한다. 사용자 조회·자격/정책 검증·refresh token 저장·이벤트 발행은 mock으로 두고 JWT 서명·검증과 쿠키 발급은 가상 키로 실제 실행한다. 식별자·비밀번호·키는 테스트의 `FIXTURE_*` 상수만 사용한다.

선행 절차는 [Spring MVC의 filter 등록 테스트](https://docs.spring.io/spring-framework/docs/5.3.31/reference/html/testing.html#spring-mvc-test-server-filters)와 [Spring Security 5.7.11의 요청 간 context 저장/복원](https://docs.spring.io/spring-security/site/docs/5.7.11/api/org/springframework/security/web/context/SecurityContextPersistenceFilter.html)을 따른다. 실제 컨트롤러와 필터를 실행하며 서버 프로세스·실제 소켓·DB 없이 요청과 세션만 mock한다. 전체 보안 체인·컨테이너·세션 고정 보호·WEB/MOBILE 중복 로그인 정책·OAuth2·remember-me의 통합 검증은 이 조사에 포함하지 않는다.

수정 전 재현 순서는 기존 계정으로 JSON 로그인 → 보호된 조회 한 번으로 Spring 인증을 세션에 저장 → 같은 세션에서 다른 계정으로 JSON 로그인 → 인증 확인과 보호된 조회를 비교하는 것이다. 로그인 응답의 새 JWT 쿠키와 Authorization 값은 같고 새 계정을 가리킨다. 앱 세션의 `authInfo`와 `GET /api/auth/get-auth-info` 응답도 새 계정이다. 반면 `AuthUtils.requireLoginUsername()`을 사용하는 보호된 조회와 세션의 `SPRING_SECURITY_CONTEXT`는 이전 계정을 유지한다. 이는 검색어·ES 후보·화면 렌더링에서 발생한 불일치가 아니다. 실제 저널의 `JournalEntryMyViewService.getMyList`도 같은 AuthUtils 반환값을 `getListDtoByUser`의 소유권 조건으로 전달한다.

| 가상 세션의 요청 순서 | 기대값 | 수정 전 결과 |
|---|---|---|
| 신규 JSON 로그인 → 인증 확인/보호된 조회 | 로그인 계정으로 일치 | 통과 |
| 첫 보호된 조회 전에 다른 계정으로 JSON 로그인 | 새 계정으로 일치 | 통과 |
| 기존 인증 세션에서 같은 계정으로 JSON 재로그인 | 같은 계정으로 일치 | 통과 |
| 기존 인증 세션에서 다른 계정으로 JSON 로그인 | 새 계정으로 일치 | 보호된 조회·Spring 세션 인증이 이전 계정이라 실패 |
| 기존 세션의 JSON 로그아웃 → 다른 계정 신규 로그인 | 새 계정으로 일치 | 통과 |
| 새 JWT만 유지하고 이전 서버 세션 없이 보호된 조회 | 새 계정으로 일치 | 통과 |

수정 전 원인은 다음 호출 경로에서 확인했다. `AuthRestController.loginApiAjax`는 provider가 반환한 새 `Authentication`에서 `AuthInfo`만 꺼내 `handleJsonLoginSuccess`로 전달하며 `SecurityContextHolder`의 인증을 교체하지 않는다. provider도 새 JWT·refresh cookie와 세션 `jwt`를 발급/저장할 뿐 요청 context를 교체하지 않는다. `JwtAuthenticationFilter`는 복원된 인증이 이미 있으면 가장 먼저 통과하므로 새 JWT가 그 인증을 갱신하지 않는다. context persistence filter는 유지된 이전 인증을 다시 세션에 저장한다. `getAuthInfo`는 context와 별도로 JWT를 직접 파싱해 새 계정을 반환하므로 인증 확인만으로 이 불일치를 발견하지 못한다.

수정 후보는 JSON 로그인 성공 시 반환된 `Authentication`을 Spring Security 성공 처리의 context 등록/저장 절차에 연결하는 것이다. [같은 버전의 표준 성공 처리](https://github.com/spring-projects/spring-security/blob/5.7.11/web/src/main/java/org/springframework/security/web/authentication/AbstractAuthenticationProcessingFilter.java#L300)는 새 context에 인증을 등록·저장한 뒤 성공 핸들러를 호출하며, 그 전에 session authentication strategy를 호출한다. 현재 JSON 경로와 이 절차의 정합, 기존 세션/클라이언트 채널 정책 및 이벤트가 참조하는 인증까지 수정 범위를 정해야 한다. 초기 조사에서는 이 수정 후보를 적용하지 않고 실패를 먼저 고정했다.

재현 명령은 `.\gradlew.bat test --tests io.nicheblog.dreamdiary.auth.security.controller.AuthAccountSwitchReproductionTest --console=plain`이다. 초기 실행과 실제 응답 쿠키를 다음 요청에 재사용하도록 강화한 최종 실행 모두 6개 중 정상/대조 5개 통과·계정 전환 1개 실패·오류 0개·비활성 0개로 위 불일치를 고정했다. Vue 타입 검사·프로덕션 빌드와 Java 컴파일은 통과했고 Gradle 명령은 이 실패 테스트 때문에 종료 코드 1이었다. 전체 백엔드 회귀는 실행하지 않았다. 실패 사례는 새 계정이어야 한다는 기대값을 유지하며 비활성화하거나 현행 이전 계정 값으로 약화하지 않는다. 초기 조사 시점에는 이 테스트를 포함한 선별 검사가 실패했다. 이 기록은 수정 전 재현의 근거이며 아래 제품 수정 후 검증과 구분한다.

### JSON 로그인 성공 인증의 등록·저장

재현 기록을 `1b362b643`으로 커밋한 뒤 사용자 승인으로 제품 수정을 진행했다. `WebSecurityAdapter.configuredSecurity`는 기존 HttpSecurity 설정을 한 번 구성하고, 생성된 필터 체인·SessionAuthenticationStrategy·SecurityContextRepository를 불변 묶음으로 보관한다. 세션 전략 bean은 form/OAuth2 필터가 사용하는 shared object와 같은 인스턴스이고, 저장소 bean은 웹 보안 체인의 인증 복원·세션 관리 필터가 사용하는 shared object와 같다. JSON 컨트롤러는 MVC 기동 중 이 보안 구성에 재진입하지 않도록 ObjectProvider로 로그인 요청 시점에 조회한다. 별도의 세션 정책을 복제하거나 IF_REQUIRED·최대 세션 수·WEB/MOBILE 비교 규칙을 바꾸지 않는다.

`AuthRestController.loginApiAjax`는 provider의 성공 인증을 받은 후 같은 세션 인증 전략을 실행하고, 새 SecurityContext에 그 Authentication을 등록해 공통 repository에 저장한다. 이후 기존 `handleJsonLoginSuccess`가 앱 세션과 성공 이벤트를 처리한다. 이 순서는 [Spring Security 5.7.11 성공 처리](https://github.com/spring-projects/spring-security/blob/5.7.11/web/src/main/java/org/springframework/security/web/authentication/AbstractAuthenticationProcessingFilter.java#L219)와 같이 세션 전략 → 새 context 등록·저장 → 성공 후처리를 따른다. 이전 context 객체를 직접 변경하지 않아 이전 요청/이벤트가 잡고 있는 객체의 인증도 보존한다. JWT 발급·정책 검증과 실패 응답은 기존 provider/controller 경로를 사용한다. 로그인 화면의 조작 흐름·API 응답 형태와 JWT 필터의 기존 인증 통과 경로는 유지한다.

회귀 검증은 기존 6개 인증 일치 사례에 성공 이벤트가 참조하는 holder/저장소의 새 계정, 자격 거절 401·provider 내부 오류 500에서 기존 인증 보존을 추가한다. 보호된 조회 전에 Spring 인증이 이미 저장되는 점은 이번 성공 처리 계약에 맞춰 검사하며, 계정 전환의 핵심 새 계정 기대값은 유지한다. `JsonLoginSecurityChainTest`는 실제 WebSecurityAdapter와 컨트롤러를 메모리 웹 context로 기동해 중복 로그인 허용/비허용 양쪽을 검사한다. 세션 ID 변경, 이전 context 보존, 새 계정의 메서드 권한 검사와 인증 확인·조회 일치, 성공 이벤트의 인증 주체, 같은 채널의 기존 WEB 만료·MOBILE 공존·전환 뒤 새 계정의 registry 등록을 확인한다. MockMvc가 발생시키지 않는 Servlet 세션 ID 변경 listener 호출만 테스트에서 보충하고, 나머지 보안 체인은 제품 설정을 그대로 사용한다. 사용자 저장소·자격/정책 검증·refresh 저장·이벤트 외부 발행과 외부 OAuth2 제공자는 가상 경계로 둔다.

로그인 screen spec에 JSON 성공 인증의 등록/저장과 계정 일치 계약을 정합했다. RBAC_USER_GROUP의 사용자 로드·권한 구성·SPA 전달 계약은 그대로 적용한다. 아래 로컬 브라우저 검수는 격리 검증과 구분하며, 실제 OAuth2/remember-me 로그인·전체 백엔드 회귀는 수행하지 않았다.

최종 선별 실행은 인증 일치/실패 처리 9개·실제 보안 체인 2개·채널별 동시 세션 7개·중복 로그인 확인 6개·중복 로그인 캐시 5개·채널 유틸 4개·공개 API/WebSocket matcher 6개·Ajax 인증 예외 3개, 총 42개 통과·실패/오류/비활성 0개였다. Gradle `test`에 해당 두 신규/확장 클래스와 `auth.security.session.*`, `AuthenticationHelperDupLoginTest`, `auth.security.matcher.*`, `auth.security.filter.*`, `ClientChannelUtilsTest`, `DupIdLoginManagerTest`를 `--tests`로 지정했다. Java 컴파일·Vue 타입 검사·프로덕션 빌드는 통과했다. 이 선별 실행의 전역 JaCoCo LINE은 818/34,383(약 2.38%), INSTRUCTION은 4,483/227,946(약 1.97%)로 기준 9%에 미달해 결합 Gradle 명령은 `jacocoTestCoverageVerification`에서 종료 코드 1이었다. 전체 테스트를 실행한 프로젝트 커버리지와 구분하며 게이트를 변경하지 않았다. 인코딩·규칙 사본 동기화·공백·가상 fixture 및 최종 diff도 검사했다.

2026-11-25 사용자 요청으로 수정분을 `d9e79a24b`에 커밋하고, 이전 고정 실행 앱의 소유 콘솔을 Ctrl+C로 종료한 뒤 `.\gradlew.bat localAppRun --console=plain`으로 적용했다. 같은 내장 브라우저의 메인 로그인 화면에서 사용자가 로그아웃 없이 기존 계정 → 다른 계정 → 기존 계정으로 직접 로그인했다. 각 단계에서 JWT를 확인하는 `GET /api/auth/get-auth-info`와 Spring 인증을 사용하는 보호된 `GET /api/user/my`가 모두 HTTP 200이며 인증 주체가 일치했다. 전환 사이에는 앱을 재시작하지 않았다.

실제 키워드 검색은 기존 계정의 일기 15건 → 다른 계정의 일기 0건 → 복귀한 기존 계정의 일기 15건·꿈 125건으로 확인했다. 비어 있지 않은 각 응답의 작성자가 현재 계정과 같은지 메모리에서 대조했으며, 빈 목록 자체를 소유권 일치의 증거로 삼지 않았다. 메인 검색 진입으로 사용하던 기존 팝업을 다시 불러온 최종 화면은 일기 15행·검색 일치 영역 15개·하이라이트 53개, 꿈 125행·일치 영역 125개·하이라이트 298개였다. 메인과 두 팝업 모두 세션 만료 안내가 없었다. 임시 API 확인 탭은 닫고, 기존 계정의 메인과 검색 팝업 및 적용된 앱을 유지했다. 실제 계정 식별자·자격 증명·저널 원문·응답 본문은 검수 기록에 복제하지 않았다.

## 로컬 Elasticsearch 검색 투영

클라이언트 구성은 `global/config/ElasticConfig`가 공식 Java API/REST client 8.10.4를 함께 사용한다. 기존 `spring.elasticsearch.uris`의 `localhost:9200` 형식을 지원하며 공식 `connection-timeout`·`socket-timeout` 기본값은 각각 2초·10초다. Hibernate 영속 이벤트 → `journal_search_outbox` → 원본 재조회 → Elasticsearch 쓰기 경로와 정본/버전/삭제 표식 계약은 `docs/spec/DESIGN_NOTES.md`의 검색 절에서 관리한다.

로컬 노드는 Elasticsearch 8.19.25와 Nori를 사용하며 `127.0.0.1:9200`에서만 접근하고 힙은 512MB다. 앱의 목록·TXT 내보내기·키워드가 있는 연간 조회는 ES 후보 ID를 기존 DB 필터·정렬·DTO 조립에 전달한다. 엔트리·직접 Reflection 본문은 원본 조회 adapter에서 HTML을 텍스트로 변환해 검색 투영에 담는다. 제목 전용 부분 문자열 검색은 DB를 사용한다. 키워드 검색은 자신의 미반영 작업을 최대 3초 기다리고 초기화 미완료·지연 지속·검색 장애는 503으로 응답한다.

`V0.30.18__create_journal_search_outbox.sql`은 새 코드의 저널 쓰기·워커 실행 전에 수동 적용해야 한다. 2026-11-23 사용자 승인으로 로컬 MariaDB `localhost:3306/dreamdiary_private`에 정본 SQL을 적용하고 실제 테이블 정의를 확인했다. Flyway 자동 실행·target(`0.30.17`)·이력 테이블은 변경하지 않았다. 같은 날 초기 색인은 `JournalSearchReindexService`의 실제 JDBC 원본 조회·outbox·ES bulk 경로로 수행했다. 요청 9,412건을 모두 ack했고, 활성 문서 9,377건·삭제 표식 35건·미반영 0건과 `_meta.initialized=true`를 확인했다. 원문이나 결과 본문은 fixture·실행 파일·검증 보고서에 저장하지 않았다.

기본 검증 명령은 `./gradlew test --tests '*JournalSearch*' --tests '*ElasticConfigTest' --tests '*JournalEntryReflectionKeywordSearchIntegrationTest'`다. H2 테스트는 실제 migration과 개인 DB와 분리된 축소 원본 테이블을 사용하며 MariaDB 서버의 적용 검증을 대신하지 않는다. HTTP 계약 테스트는 임시 loopback 서버를 사용한다. 실제 Elasticsearch 결합 검증은 실행 프로세스에 `-Ddreamdiary.elasticsearch.test-uri=http://127.0.0.1:9200`을 명시한 경우에만 수행한다. 위 Windows 실행 예시의 임시 `JAVA_TOOL_OPTIONS`에 이 옵션을 추가하면 테스트 JVM에도 전달되며 원래 환경은 복원한다. 결합 검증은 `fixture-journal-search-<UUID>` 색인·alias와 가상 원문만 사용하고 종료 시 자신이 만든 색인만 삭제한다.

검증(2026-11-23): 위 로컬 결합 옵션을 포함한 선별 테스트 56개가 실패·오류·skip 없이 통과했다. 원본 rollback·동시 enqueue·재시도·JPA 쓰기/JDBC 소비·Reflection 대상 변경·연쇄 삭제·실행기 거절·HTTP 매핑/alias 계약·실제 Nori 색인·삭제 버전 역전 방지와 505건 후보의 PIT 페이지 처리·키워드 AND·준비 상태·미반영 대기/재조회·전수 요청/ack·조건 오류 전파를 확인했다. 실제 목록 컨트롤러·추적 필터·예외 처리기를 연결한 검사에서 검색 준비 지연과 장애 모두 503·고유 오류 코드·동일 추적 ID로 응답했다. 상태 조회의 무변경·부분 집계 실패, 비로컬 대상 차단, 명령 context의 웹/배치 격리와 named lock 거절/해제 순서도 검증했다. `JournalSearchQualityIntegrationTest`는 독립적으로 정한 가상 corpus와 정답 집합으로 아래 15개 품질 조건을 검사한다. Java 컴파일·Vue 타입 검사/프로덕션 빌드·인코딩 검사와 migration/마스터 스키마 대조도 통과했다. 선별 실행의 전역 JaCoCo LINE/INSTRUCTION 비율은 약 1%로 하한 9%에 미달해 전체 Gradle 명령은 실패했다. 전체 회귀는 수행하지 않았다.

앱은 Gradle이 해석한 최신 runtime classpath로 `localhost:18081` 기동을 확인했다. 기존 IntelliJ 실행 구성은 이전 REST client 7.17 classpath를 보유하고 있었으므로, IDE에서 다시 실행할 때는 Gradle 도구 창에서 프로젝트를 다시 로드하고 실행 classpath를 갱신한다. 로컬 운용 기동은 위 Windows JVM 옵션을 적용한 `./gradlew localAppRun`을 사용한다. 이 명령은 기존 웹 앱을 Java 17·힙 512MB~1GB·devtools 재시작 없이 foreground에서 실행한다. 개발용 `bootRun`과 IDE 실행 구성은 유지한다.

실제 로컬 원본과 초기 색인에 운영 `JournalSearchQueryService`를 연결한 읽기 검증에서는 가상 fixture의 고정 검색어로 일기 후보 15건·꿈 후보 125건을 조회했다. 각 후보의 DB 작성자·타입·활성 일자/챕터/엔트리 범위를 대조해 일치와 미반영 0건을 확인했다. 원문·작성자 값·결과 본문은 출력하지 않았다.

로그인한 실제 Vue 검색 화면(`/vue-app/journal/entry/search`)에서도 같은 고정 검색어의 일기 15건·꿈 125건을 확인했다. 복수 키워드 AND는 1건으로 좁혀졌고 꿈 상태 필터를 추가하면 정상 0건 안내와 조건 수정 버튼을 표시했다. 제목 정렬 조건의 URL 반영·재조회, 제목 전용 검색, 초기화 후 검색 전 안내, 문자 일치 하이라이트와 URL 재진입·새로고침 후 같은 15건 유지도 확인했다. 실제 개인 기록의 저장·삭제나 결과 본문 다운로드는 수행하지 않았다. 저장 후 동기화·삭제·지연·장애 계약은 위 격리된 가상 데이터 자동 검증과 구분한다.

### 기동·종료·상태·재색인

저장소 루트에서 실행한다. ES와 앱은 각각 자기 터미널에서 foreground로 실행하고 해당 터미널의 Ctrl+C로 종료한다. 기존 IDE/터미널 실행이 있으면 먼저 그 실행을 종료해 같은 포트에 두 프로세스를 띄우지 않는다. PID 이름만 보고 다른 Java 프로세스를 일괄 종료하지 않는다.

Windows에서 ES가 `stopped`/`closed`를 기록한 뒤 배치 종료 확인(`Y/N`)을 표시하면 `Y`로 마친다. `localAppRun`의 Ctrl+C는 Gradle에서 취소에 따른 실패 종료로 표시될 수 있다. 아래 유지보수 명령의 상태 종료 코드와 구분하고 실제 포트 해제를 확인한다.

```powershell
# 터미널 1 — 설치된 공식 ZIP 노드. 기존 loopback·Nori·512MB 설정을 사용한다.
& 'C:\Dev\tools\elasticsearch-8.19.25\bin\elasticsearch.bat'

# 터미널 2 — 위 Windows Agent JVM 옵션이 필요한 환경에는 같은 임시 옵션을 적용한다.
.\gradlew.bat localAppRun

# 터미널 3 — 웹 서버나 다른 스케줄러를 추가 기동하지 않는 유지보수 명령
.\gradlew.bat journalSearchStatus
.\gradlew.bat journalSearchReindex
```

`journalSearchStatus`는 없는 색인을 만들지 않는다. `READY`·미반영 0건이면 Java 종료 코드 0, 초기화 미완료·미반영 존재는 2, DB/ES 연결·계약 오류는 1이다. Gradle은 0이 아닌 자식 JVM 종료를 실패로 보고하므로 출력의 Java 종료 코드와 상태를 함께 확인한다. 상태·재색인은 Vue 빌드를 실행하지 않고 정본 백엔드 리소스와 같은 runtime 의존성을 사용한다.

`journalSearchReindex`는 원본 저널을 수정하지 않고 outbox의 요청 버전을 올려 같은 색인을 재반영한다. 실행 중에는 검색이 준비 미완료(503)로 응답하고 전체 ack 후 준비 완료로 돌아온다. DB 세션 named lock으로 중복 명령은 즉시 거절한다. 실패·프로세스 중단 후 outbox/ES 버전을 지우지 말고 노드와 DB 상태를 복구한 뒤 같은 명령을 다시 실행한다. 남아 있는 일반 미반영 작업은 앱 워커가 지연 재시도한다.

공식 ZIP 기동·Ctrl+C 종료는 [Elastic Windows 실행 절차](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/zip-windows.html#zip-windows-start)와 같다. 설치·서비스 등록·보안 설정 변경·DB 마이그레이션 자동 실행은 이 명령들의 기능에 포함되지 않는다.

로컬 운용 검증(2026-11-23): 정식 재색인 명령으로 9,412개 요청을 재반영하고 미반영 0건·활성 9,377건·삭제 표식 35건을 확인했다. 실행 중 두 번째 명령은 종료 코드 1로 거절됐고 완료 후 DB lock이 해제됐다. 실행 중 상태는 `NOT_READY`/2, 복구 후는 `READY`/0, ES 중단 중은 연결 오류/1로 구분됐다.

장애 복구 검증은 기존 활성 엔트리 한 건의 **검색 요청만** 재발행해 수행했다. ES를 의도적으로 중단하자 요청 1건이 `INDEX_SYNC_FAILED`와 지연 재시도 상태로 남았다. 그 상태에서 앱 프로세스도 중단하고 `localAppRun`과 공식 ES 실행으로 재기동하자 워커가 자동 반영해 대기·버전 불일치·실패 횟수가 모두 0으로 돌아왔다. 추가로 두 foreground 실행의 Ctrl+C 후 포트 해제를 확인했고 ES는 `stopped`/`closed`를 기록했다. 다시 기동한 뒤 기존 검색 후보 15건/125건과 DB 범위 일치를 재확인했다. 상태 명령 실행은 웹 앱 프로세스를 재시작하지 않았다. 원본 엔트리와 outbox 행 수는 각각 9,412건을 유지했다.

### 한국어 품질·후보 조회 시간 점검

2026-11-23 가상 문서 4개에 대해 조사 제거·합성어/분해어·띄어 쓴 합성어·제목/본문 OR·필드별 AND·별도 키워드 간 AND·Reflection 검색·영문 대소문자·없는 단어·구두점·접두어/오타 확장 부재 등 15개 포함/제외 조건을 확인했다. 정답은 corpus의 제목·본문·Reflection 배치를 기준으로 미리 정했으며 ES 결과를 복사해 만들지 않았다. 결과 순서는 이 검사의 대상이 아니며 기존 DB 정렬 계약을 따른다. 분석기와 필드별 조건은 [Nori tokenizer](https://www.elastic.co/guide/en/elasticsearch/plugins/8.19/analysis-nori-tokenizer.html)·[multi_match](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/query-dsl-multi-match-query.html#operator-min) 동작과 일치한다.

HTML 텍스트화 적용 전 로컬 색인 9,377개 활성 문서에서 운영 `JournalSearchQueryService`를 직접 호출했다. 앱·ES를 실행한 상태에서 별도 테스트/빌드가 끝난 뒤, 같은 Hikari 설정을 사용하는 별도 JVM에서 조건별 5회 예열 후 5조건을 번갈아 각 30회 측정했다. 아래 p50/p95는 정렬 표본의 nearest-rank이며 네트워크·PIT 생성/조회/종료·앞뒤 DB 미반영 확인을 포함한다. 원문·작성자·후보 ID는 출력하지 않았고 검색 조건은 가상 fixture의 일반 단어만 사용했다. 이 값은 텍스트화 적용 전 참고 측정이며 적용 후 성능 측정으로 대체하지 않는다.

| 조건 | 후보 수 | p50 | p95 | 최대 |
|---|---:|---:|---:|---:|
| 일기 단일 키워드 | 15 | 7.48ms | 9.21ms | 10.05ms |
| 꿈 단일 키워드 | 125 | 9.95ms | 12.88ms | 21.91ms |
| 꿈 복수 키워드 AND | 1 | 7.06ms | 8.67ms | 8.82ms |
| 일기 추가 키워드 조건 | 120 | 12.88ms | 14.94ms | 14.96ms |
| 일기 없는 단어 | 0 | 4.81ms | 6.39ms | 6.72ms |

새 JVM의 첫 일기 조회는 310.67ms였다. OS/ES 캐시를 비운 측정은 아니며 이 값과 예열 표본을 섞지 않았다. 이 측정은 소유권이 제한된 **후보 ID 조회**로, 후속 MariaDB 필터·정렬·DTO/HTML 생성·인증 HTTP 요청·브라우저 렌더·동시 부하를 포함하지 않는다. 성능 목표가 정해지지 않아 SLA 통과 판정이나 운영 부하 용량으로 해석하지 않는다. [Profile API](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/search-profile.html)의 계측 오버헤드를 피하려고 profile을 켜지 않았다.

검색 본문은 `JournalSearchJdbcDocumentSource`의 공통 변환으로 jsoup fragment 텍스트를 추출한다. 기존 `CmmUtils.htmlToText`는 리터럴 `\n`까지 개행으로 바꾸는 내보내기 후처리를 포함하므로 검색에서는 같은 jsoup의 텍스트 추출만 사용한다. null·빈 값·일반 텍스트·인라인/블록 경계·엔티티·문자로 적은 HTML·역슬래시·script/style 제외·직접 Reflection 변환·DB 원본 보존을 회귀 검사한다. 수정 전 새 검사 4개의 실패를 확인했고 수정 후 모두 통과했다. `JournalSearchHtmlProjectionIntegrationTest`는 저장 HTML이 들어 있던 가상 문서를 outbox 요청 버전 1→2로 재색인해 태그/속성 검색은 0건, 본문·Reflection·문자로 적은 HTML 검색은 유지됨을 검증한다. 같은 원본 조회 adapter를 일반 워커와 재색인이 함께 사용한다.

검색 결과의 매칭 위치·형태소 관련 구절 표시는 아래 「검색 일치 위치·구절 표시」 절을 따른다. 추가 검토 항목은 [검색 품질 검토](ideas/journal-search-quality.md)에 둔다.

HTML 텍스트 투영의 로컬 반영(2026-11-23): 사용자 승인으로 기존 앱을 중지한 뒤 정식 `journalSearchReindex`로 9,412건을 반영했다. 활성 9,377건·삭제 표식 35건·미반영/버전 불일치/실패 상태 0건, 초기화 완료와 DB lock 해제를 확인했다. outbox 요청 버전 범위는 2~3에서 3~4로 증가했고 전체 ES 9,412건의 버전을 DB 반영 버전과 대조해 일치했다. 활성 원본 표본 20건은 새 JDBC 텍스트 투영과 ES 문서를 실행 메모리에서 비교해 일치했으며 원문·실제 ID·작성자는 출력하거나 파일로 복제하지 않았다. 원본 엔트리와 outbox 행 수는 각각 9,412건을 유지했다. 원본 저널 수정·DB 스키마/색인 매핑/alias 변경은 수행하지 않았다. `localAppRun`으로 앱을 재기동해 `18081` 기동 완료를 확인했고 운영 검색 서비스의 후보 15건/125건과 DB 범위 일치·미반영 0건을 재확인했다.

### 인증된 검색 API의 서버 처리 시간

2026-11-23 HTML 텍스트화 반영 후, 사용자가 로그인한 내장 브라우저의 실제 검색 화면에서 `GET /api/journal/entries`를 호출했다. 단일 키워드 일기/꿈 각각 첫 요청과 예열 5회를 구분한 뒤 30회씩 순차 조회했다. 화면 건수는 각각 15건/125건을 유지했고, 해당 60개 표본은 모두 HTTP 200이었다. 첫 요청·예열과 별도 조건 확인까지 포함한 검색 요청 75개도 모두 HTTP 200이었다.

| 조건 | 응답 건수 | 표본 수 | p50 | p95 | 최대 | 조건별 첫 관측 |
|---|---:|---:|---:|---:|---:|---:|
| 일기 단일 키워드 | 15 | 30 | 96ms | 220ms | 316ms | 1,493ms |
| 꿈 단일 키워드 | 125 | 30 | 149ms | 256ms | 319ms | 316ms |

시간 정본은 기존 `LogInterceptor`의 `HTTP_FLOW.durationMs`다. `preHandle` 진입부터 `afterCompletion`까지이므로 ES 후보 조회·DB 필터·DTO/부가 정보 조립·응답 직렬화를 포함하고 앞선 인증 필터·네트워크 전송·브라우저 렌더는 제외한다. p50/p95는 30개 정렬 표본의 nearest-rank다. 기존 서버 로그에서 상태·시간만 실행 메모리로 추출하고 측정 파일/문서에는 집계만 남겼다. 측정 파일/문서에 원문·사용자·IP·실제 ID·인증 쿠키와 응답 본문을 포함하지 않았다. 브라우저 자동화의 시간 제한으로 중간에 연결을 복구했지만 완료된 서버 요청 수를 대조해 꿈 표본 27개 뒤 남은 3개만 수집했다. 계측 도구 소요 시간을 서버 응답 시간으로 사용하지 않았다.

추가 정합 검증에서는 렌더된 꿈 엔트리 125개의 ID 중복이 없고 날짜가 내림차순임을 확인했다. 오름차순 전환 후 동일한 ID 집합·올바른 날짜 순서·125건 유지가 확인됐다. 직접 연결된 Reflection까지 포함하는 복수 키워드 AND는 기존 결과의 부분집합인 1건(56ms), 가상 부재 단어를 더한 AND는 정상 0건(31ms)과 조건 수정 안내로 응답했다. 초기화·유형 전환 후에는 검색 전 안내와 빈 목록을 표시하고 목록 API를 호출하지 않았다. 실제 ID·날짜 값은 실행 메모리에서만 비교했다. 원본 기록의 저장·삭제·내보내기는 수행하지 않았다.

이 측정은 로컬 단일 사용자·현재 데이터의 참고값이며 동시 부하나 캐시를 비운 성능을 보장하지 않는다. 첫 관측과 예열 표본을 구분했으며 첫 요청 지연의 원인을 확정하지 않았다. 점검 후 앱과 ES는 실행 상태, outbox 미반영·버전 불일치·실패 횟수는 0이었다. 서버·UI 동작과 기존 검색/인증 계약은 변경하지 않았다.

같은 요청의 후속 분석에서는 로그 **MDC 헤더의 traceId·메서드·URI**로 동기 요청만 묶었다. SQL 본문에 traceId를 저장하는 비동기 활동 로그 INSERT는 이 집계에서 제외한다. 첫 1,493ms 요청의 동기 SQL은 33건·실행 합계 50ms였고, 첫 사용자 미반영 count SQL 완료부터 후보 조회 뒤 두 번째 count SQL 완료까지 849ms였다. `JournalSearchQueryService`의 호출 순서상 이 간격에는 ES 후보 조회와 Java 클라이언트 처리가 들어간다. 마지막 SQL 완료부터 HTTP 완료까지는 76ms였다. 이 간격을 ES 서버 실행 시간이나 JSON 직렬화 시간 하나로 등치하지 않는다.

| 요청 구간 | 요청 수 | SQL 수 중앙값 | SQL 실행 합계 중앙값 | 후보 조회 전후 count 간격 중앙값 | 마지막 SQL 이후 중앙값 |
|---|---:|---:|---:|---:|---:|
| 첫 일기 요청 | 1 | 33 | 50ms | 849ms | 76ms |
| 예열 후 일기 | 30 | 32 | 15ms | 18ms | 7ms |
| 예열 후 꿈 | 30 | 47 | 19ms | 25ms | 14ms |

위 30회 집계는 앞선 HTTP 표본의 p50/p95와 대조해 같은 요청 구간임을 확인했다. 각 열은 독립적인 중앙값이므로 합산해 한 요청의 전체 시간으로 사용하지 않는다. 서비스 진입/완료 계측이 비활성이라 첫 요청 안의 ES 왕복·클래스 로딩·JSON 처리·DTO 조립 비용을 각각 분리한 값은 없다.

앱 재기동 없이 별도 non-web 유지보수 context의 새 JVM 3개에서 같은 일기 후보 조회를 비교한 보조 실험도 수행했다. 첫 조회는 695.987/488.683/361.743ms였고, 각 5회 예열 뒤 10회 조회 중앙값은 29.692/17.445/14.684ms였다. 같은 클라이언트를 재사용하는 새 adapter의 첫 조회(매핑·alias 검증 포함)는 35.774/23.620/26.345ms였다. 모두 같은 15건을 반환했다. 이 실험은 DB 미반영 확인·DTO·HTTP·브라우저를 제외한 후보 adapter 호출이며 ES/OS 캐시를 비운 실험은 아니다. 최초 JVM·클라이언트 사용 비용은 원인 후보지만, 이 보조 실험만으로 원래 웹 요청의 정확한 초기화 지점을 확정하지 않았다. 원본 기록과 설정·검색 동작은 유지했다.

2026-11-24에는 새 JVM 3개에서 공식 client 8.10.4의 [Instrumentation](https://raw.githubusercontent.com/elastic/elasticsearch-java/v8.10.4/java-client/src/main/java/co/elastic/clients/transport/instrumentation/Instrumentation.java)과 [동기 transport 호출 순서](https://raw.githubusercontent.com/elastic/elasticsearch-java/v8.10.4/java-client/src/main/java/co/elastic/clients/transport/ElasticsearchTransportBase.java)를 이용해 첫 사용 구간을 분리했다. 앱과 같은 REST 연결 설정·JSON mapper·옵션을 사용하고 후보 adapter에만 계측을 연결했다. Spring context·클라이언트 생성이 끝난 뒤 첫 후보 조회를 측정하고, 같은 JVM에서 추가 5회 예열 뒤 1회를 별도로 측정했다. 모든 조회는 같은 15건이었다. 아래 각 행은 한 번의 관측이며 분포 통계가 아니다.

| 새 JVM | 첫 후보 조회 전체 | 요청 준비 합계 | HTTP 호출 합계 | 응답 해석 합계 | transport context 밖 | 예열 뒤 전체 | 예열 뒤 응답 해석 |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | 688.226ms | 7.801ms | 345.032ms | 280.846ms | 54.371ms | 26.393ms | 1.744ms |
| 2 | 453.754ms | 6.756ms | 113.874ms | 280.894ms | 52.091ms | 25.936ms | 1.463ms |
| 3 | 382.047ms | 6.086ms | 94.258ms | 236.253ms | 45.309ms | 23.140ms | 1.551ms |

요청 준비는 transport context 생성부터 HTTP 전송 직전, HTTP 호출은 전송 직전부터 응답 수신 콜백, 응답 해석은 그 뒤 typed 응답 해석 완료 콜백까지다. HTTP 호출에는 저수준 클라이언트·네트워크·ES 처리가 함께 들어가며 ES 서버 시간만을 뜻하지 않는다. context 밖에는 API 요청 객체 구성과 adapter 처리가 들어가고 콜백·종료 처리의 작은 잔여 비용 때문에 표의 열을 정확한 분해 합계로 사용하지 않는다. 최초에는 매핑·alias 검증을 포함해 8회, 예열 뒤에는 준비 상태 조회·PIT 열기·검색 2회·PIT 닫기 등 5회 호출했다. 첫 매핑 응답 해석은 111.390~124.742ms, 첫 검색 응답 해석은 118.543~151.528ms였다. JVM 1의 첫 검색은 ES가 반환한 `took`도 108ms였고, JVM 2/3에서는 각각 5/4ms였다. 첫 사용 비용과 서버 처리 변동이 함께 관측됐다.

별도 JVM 한 번에서는 [JDK 17 Recording API](https://docs.oracle.com/en/java/javase/17/docs/api/jdk.jfr/jdk/jfr/Recording.html)로 첫 조회 동안 클래스 로딩·실행 표본 이벤트만 활성화했다. 기록 파일의 이벤트 종류를 확인했고 시스템 속성·환경 변수·요청/응답 본문은 수집하지 않았다. 이 구간에 클래스 로딩 이벤트 1,517개가 있었으며 ES 매핑 타입 359개·그 밖의 ES 클라이언트 타입 647개·Jackson 타입 39개였다. 실행 표본은 전체 3개, main 스레드는 2개뿐이어서 스택 비중으로 비용을 정량 배분하지 않았다. JFR을 켠 실행의 시간은 위 표본에 섞지 않았다.

이 보조 실험에서는 첫 사용의 응답 해석 비용과 다수 클라이언트 클래스 로딩을 확인했다. 원래 웹 요청 1,493ms의 모든 지연을 특정 초기화 코드에 귀속할 수는 없다. 예열 후 후보 조회와 앞선 실제 API 측정을 근거로 이번 성능 조사는 여기서 마치며, 앱 시작 시 자동 예열이나 검색 경로 변경은 적용하지 않았다. 재기동 후 첫 검색의 허용 시간을 정하거나 실사용 지연이 반복될 때 해당 조건을 따로 평가한다.

최종 읽기 전용 확인에서는 후보 일기 15건·꿈 125건의 DB 소유권/유형/활성 범위 일치, 색인 초기화 완료·열린 검색 context 0건을 확인했다. 원본 엔트리와 outbox는 각각 9,413건으로 이전 단계 집계보다 1건 늘었고, ES도 활성 9,378건·삭제 표식 35건으로 합계가 일치했다. DB 요청/반영 버전 불일치와 최대 실패 횟수는 0이었다. 이 진단은 원본·outbox·색인 문서를 쓰지 않았고 기존 앱·ES 프로세스를 유지했다.

### 검색 일치 위치·구절 표시

2026-11-24 사용자 승인으로 검색 팝업의 본문 문자 강조를 검색 전용 `검색 일치` 영역으로 교체했다. `includeSearchMatches=true`인 목록 요청에만 키워드별 제목·본문·Reflection 위치와 관련 구절을 붙인다. 정본 계약과 응답 구조는 `docs/spec/DESIGN_NOTES.md` 및 저널 screen/interaction/component spec에서 관리한다. 기존 매핑·alias·DB 스키마를 사용하며 재색인은 필요하지 않다.

사전 실험에서는 격리된 가상 문서 14개의 13조건을 정답 집합과 비교해 기존 `multi_match`·named `dis_max`·구절 추가 요청의 결과가 모두 같음을 확인했다. 새 구현의 실제 Java API client 검사에서는 509건의 표시 자료를 PIT 두 페이지 이상으로 읽어 ID 전용 조회와 같은 집합·중복 부재를 확인했다. 위치 판정은 실제 검색 조건의 named query를 사용하고 구절은 표시 정보로 취급한다. 문자 HTML은 escape된 ES 구절에서 고정 `mark`만 해석한 뒤 텍스트 segment로 전달한다. 긴 본문의 분석 한도 뒤 일치는 위치를 유지하면서 구절이 없을 수 있다.

검증: 미구현 단계에서 새 ES 통합 검사 1개와 화면 검사 2개의 실패를 먼저 확인했다. 실제 화면에서 표시 옵션을 추가할 때 `URLSearchParams`를 일반 객체로 펼쳐 유형·키워드가 빠지는 요청 오류도 확인했다. 직렬화 실패를 회귀 검사로 고정한 뒤 기존 `URLSearchParams`에 옵션만 추가하도록 수정했다. 최종 백엔드 선별 73개·저널 프론트 310개가 실패·오류·skip 없이 통과했다. 실제 Nori/필드별 AND·Reflection 배열·소유권/유형/삭제·표시 옵션 유무·500건 초과 페이지·미반영 후 재조회·부분 shard 실패/timeout·표시 메타데이터 오류·PIT 해제·긴 본문·문자 HTML·응답 직렬화·DB 결과/순서 결합·이전/실패 응답·저장 prepare 이벤트의 재조회·가상 원문 복사/TXT 보존을 포함한다. Java 컴파일과 Vue 타입 검사/프로덕션 빌드도 통과했다. 선별 실행의 전역 JaCoCo LINE/INSTRUCTION 비율은 약 2%로 하한 9%에 미달해 결합 Gradle 명령은 해당 게이트에서 실패했다. 전체 백엔드 회귀는 수행하지 않았다.

기존 앱을 Ctrl+C로 정상 종료해 데이터 소스 종료·포트 해제를 확인한 뒤 `localAppRun`으로 재기동했다. 사용자가 로그인한 실제 화면에서 일기 15건·꿈 125건 모두 매칭 영역과 형태소 강조를 표시했다. 1280×900·390×844 viewport의 영역/페이지 가로 넘침 부재, 꿈 오름차순의 같은 125건·날짜 순서, 복수 항목 AND 1건의 부분집합·두 검색어 표시, 부재 단어 추가 시 정상 0건·조건 수정 안내, 초기화의 검색 전 상태를 확인했다. 원문 엔트리 HTML에는 새 강조 태그를 넣지 않았다. 실제 저널을 저장·수정·삭제하거나 원문을 테스트 파일로 내보내지 않았다.

인증된 API 비교는 같은 앱에서 단일 키워드 일기/꿈별로 표시 off/on을 교대로 호출했다. 모드별 5회 예열 뒤 각 30회를 수집했고, 예열을 포함한 140회 모두 HTTP 200·JSON `rslt=true`였다. 매 응답의 ID 집합·순서를 실행 메모리에서 비교해 두 모드가 같고 표시 자료의 포함/생략이 요청과 일치함을 확인했다. 시간은 기존 `HTTP_FLOW.durationMs`이며 로그의 MDC 헤더 GET·URI를 기준으로 유형별 정확히 70개 이벤트를 대조했다. 표본은 로컬 단일 사용자·예열 상태이며 p50/p95는 nearest-rank다. JSON 바이트는 브라우저가 받은 원래 JSON 텍스트의 UTF-8 길이로, 압축·헤더·네트워크 전송량을 뜻하지 않는다.

| 유형 | 표시 자료 | 응답 건수 | 표본 수 | p50 | p95 | 최대 | JSON 바이트 |
|---|---|---:|---:|---:|---:|---:|---:|
| 일기 | off | 15 | 30 | 137ms | 243ms | 304ms | 203,728 |
| 일기 | on | 15 | 30 | 203ms | 394ms | 468ms | 213,102 |
| 꿈 | off | 125 | 30 | 175ms | 404ms | 665ms | 688,419 |
| 꿈 | on | 125 | 30 | 271ms | 1,397ms | 1,534ms | 748,856 |

표시 자료를 추가하면 구절 추출·직렬화 비용과 응답 크기가 늘어난다. 이번 표본의 중앙값 차이는 일기 66ms·꿈 96ms, JSON 증가는 각각 9,374/60,437바이트였다. 꿈 on의 p95 1.397초는 관측한 지연이며 성능 보장이나 원인 하나의 비용으로 해석하지 않는다. 성능 목표·동시 부하·광범위 검색의 비용은 별도 평가 대상이다. 별도 non-web 조회에서도 모드별 30회씩 후보 15/125건의 동일 집합·표시 포함/생략·미반영 0건을 확인했다. 출력·측정 파일에는 집계만 보관하고 원문·실제 ID·사용자·쿠키는 기록하지 않았다.

최종 상태는 원본/outbox 각각 9,413건, ES 활성 9,378건·삭제 표식 35건, 요청/반영 버전 불일치·최대 실패 횟수·열린 검색 context 0건과 초기화 완료였다. 표시 검사용 가상 색인은 모두 제거했다. 앱과 ES는 실행 상태로 유지했다.

#### 표시 비용과 긴 응답의 단계별 조사

2026-11-24 후속 승인 범위에서 위 인증 API 표본을 재분석하고, 기존 구현을 공식 Java client instrumentation에 연결한 별도 non-web 조회로 비용을 나누었다. 앱 코드·설정·매핑·DB 원본은 변경하지 않았다. 임시 진단은 무시되는 `build/local-elasticsearch` 안에서 실행하고 원문·실제 ID·사용자·SQL 바인딩·응답 본문은 실행 메모리에서만 대조했다.

기존 로그의 MDC 헤더 GET·URI와 요청 완료 순서를 대조해 유형별 예열 10회·본 표본 60회를 구분했다. 각 요청의 미반영 count SQL은 정확히 두 번이었다. 첫 count 완료에서 두 번째 count 시작까지를 후보 검색 구간으로 잡았다. 이 구간은 ES 왕복·Java 처리 등을 포함하는 관측 경계이며 순수 ES 실행 시간은 아니다. P6Spy 시간도 JDBC 호출 구간으로, DB 서버 실행 시간만 뜻하지 않는다.

| 유형·표시 | 후보 구간 p50/p95 | SQL 합계 p50/p95 | SQL 수 | 마지막 SQL 이후 p50/p95 |
|---|---:|---:|---:|---:|
| 일기 off | 27/47ms | 24/57ms | 32 | 7/14ms |
| 일기 on | 100/225ms | 22/62ms | 32 | 8/22ms |
| 꿈 off | 19/37ms | 36/233ms | 47 | 12/28ms |
| 꿈 on | 125/224ms | 33/1,095ms | 47 | 13/40ms |

꿈 on에서 전체 1,534/1,397ms였던 두 요청은 엔트리·챕터·일자를 읽는 단일 목록 SQL에 각각 1,151/1,078ms를 썼다. 같은 요청의 후보 구간은 224/134ms, 마지막 SQL 이후는 11/26ms였다. 표시 off의 최대 665ms 요청도 같은 목록 SQL에 514ms를 썼다. 각 유형의 70개 목록 SQL은 표시 옵션과 무관하게 동일한 문자열이었다. 따라서 이 표본의 1초대 긴 응답을 구절 추출이나 응답 JSON 크기만으로 설명할 수 없다. 마지막 SQL 이후 구간에는 응답 조립·직렬화 등이 포함되며 직렬화 단독 시간으로 배분하지 않았다. 각 열의 분위수는 서로 다른 요청일 수 있어 합산하지 않는다.

별도 후보 조회는 같은 결과 일기 15건·꿈 125건에 대해 모드별 5회 예열 후 순서를 교대하며 40회씩 측정했다. 조회마다 후보 집합·중복 부재·표시 옵션 일치를 검사했다. 준비 상태 확인·PIT·두 search 페이지·PIT 해제는 기존 어댑터 경로 그대로다. ES `took`은 두 search 응답의 합계이며 [Search API의 정의](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/search-search.html#search-api-response-body)에 따라 ES 실행·대기 시간을 포함하고 응답 JSON 직렬화·전송은 제외한다.

| 유형·표시 | 후보 조회 p50/p95 | ES search took p50/p95 | 전체 ES 응답 해석 p50/p95 | transport 밖 p50/p95 | 내부 hit JSON p50/p95 |
|---|---:|---:|---:|---:|---:|
| 일기 off | 12.107/23.506ms | 2/6ms | 0.607/1.095ms | 1.301/1.755ms | 0.058/0.117ms |
| 일기 on | 46.850/94.850ms | 34/73ms | 0.747/1.342ms | 2.405/4.468ms | 0.180/0.412ms |
| 꿈 off | 6.942/9.816ms | 2/3ms | 0.309/0.705ms | 0.814/1.452ms | 0.038/0.064ms |
| 꿈 on | 54.990/72.579ms | 46/52ms | 0.572/0.903ms | 2.913/5.314ms | 0.305/0.747ms |

transport 밖에는 outbox JDBC 확인과 구절 segment 변환 등이 포함된다. 내부 hit JSON은 전체 HTTP DTO가 아니다. 이번 예열 실행의 표시 추가 비용은 주로 ES 서버 구간에서 관측됐고 Java 해석·segment 변환은 작은 부분이었다. 이전 측정과 실행 시점·클라이언트 JVM이 달라 절대 시간을 개선 전후 값으로 비교하지 않는다. 현재 text 매핑에는 postings offsets·term vectors가 없어 unified highlighter가 문서를 재분석하는 [공식 offsets strategy](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/highlighting.html#_offsets_strategy)를 사용한다. named query와 highlight 각각의 비용은 이 계측만으로 분리하지 않았다.

MariaDB 12.2.2의 목록 SQL을 [ANALYZE FORMAT=JSON](https://mariadb.com/docs/server/reference/sql-statements/administrative-sql-statements/analyze-and-explain-statements/analyze-format-json)으로 유형별 5회 실행했다. 엔트리는 PRIMARY range 15/125행, 네 챕터·일자 조인은 PRIMARY eq_ref였다. 실행 계획은 filesort와 temporary_table을 포함했고 매번 세션 `Created_tmp_disk_tables`가 1 증가했다. 본문을 포함한 정렬용 중간 결과가 디스크 임시 테이블을 쓰는 것은 MariaDB의 [TEXT 중간 결과 제약](https://mariadb.com/docs/server/reference/data-types/string-data-types/text)과 부합한다. 현재 spec은 조건과 정렬에서 챕터·일자 join을 각각 생성한다. `DISTINCT`만 제거한 별도 SELECT도 같은 열·순서였지만 디스크 임시 테이블을 계속 만들었다. 모든 필터에서 중복이 없다는 검증 없이 전역 DISTINCT를 제거하는 안은 채택하지 않았다.

추가 읽기 전용 비교는 하나의 REPEATABLE READ 트랜잭션에서 기존 SQL과 «같은 조건·정렬의 ID/정렬값 projection → 해당 ID의 원래 열 조회 → 첫 조회 순서로 조립»을 교대했다. 각 방식 5회 예열·30회 본 표본이며 읽은 모든 열·행 순서를 메모리에서 비교했다. DB 트랜잭션은 진단 연결에만 적용했고 종료 시 rollback했다.

| 유형 | 기존 전체 열 p50/p95 | 두 단계 전체 열 p50/p95 | 디스크 임시 테이블 기존/두 단계 | 결과 |
|---|---:|---:|---:|---|
| 일기 15건 | 7.010/11.041ms | 1.442/2.133ms | 30/0 | 모든 열·순서 동일 |
| 꿈 125건 | 9.463/14.634ms | 3.036/4.796ms | 30/0 | 모든 열·순서 동일 |

이 수치는 JDBC 행 읽기·두 단계 조립을 포함하지만 Hibernate 매핑·연관 로딩·enrich·HTTP 응답은 포함하지 않는다. 후속 비교에서는 원래의 1초대 SQL 지연이 재현되지 않았다. 디스크 임시 테이블 제거 가능성은 확인했으나 이전 지연의 물리 I/O·잠금·스케줄링 원인이나 적용 후 p95 개선을 입증한 것은 아니다. UI·API·검색 결과·구절 한도는 기존 계약을 유지하며 적용 후보와 검증 조건은 `docs/ideas/journal-search-quality.md`에서 관리한다. 정본 spec 갱신 불필요 — 이번 작업은 기존 검색·표시 계약을 바꾸지 않은 계측과 읽기 전용 비교다.

조사 후 원본/outbox 각각 9,413건, 요청/반영 버전 불일치·최대 실패 횟수·열린 검색 context 0건, 색인 초기화 완료와 기존 앱·ES 프로세스 유지를 확인했다. 프로덕션 경로의 성능 개선이나 재색인은 적용하지 않았다.

#### 키워드 후보의 두 단계 DB 조회 적용

2026-11-24 사용자 승인으로 `JournalEntryKeywordReadRepository`가 기존 `JournalEntrySpec`의 조건·정렬·DISTINCT를 ID/정렬값 projection에 적용한 뒤 엔트리를 일괄 조회하도록 연결했다. 본조회에는 소유권·유형·활성을 명시하고 첫 조회 순서로 반환한다. `JournalEntryKeywordReadService`의 별도 Spring 프록시가 두 조회와 기존 MapStruct 변환을 읽기 전용 REPEATABLE READ로 묶으며, ES 미반영 대기·조회 후 확인은 그 전에 완료한다. 기존 공통 목록의 매핑 예외 전파도 보존한다. 정본은 DESIGN NOTES와 저널 screen spec에 반영했다. 저널 interaction/component spec의 API 호출·표시·복사/TXT 계약은 동일해 갱신하지 않았다.

개인 DB를 시작하지 않는 H2 영속 모델 검사에서 미구현 조회의 실패를 먼저 확인했다. 최종 선별 33개가 실패·오류·skip 없이 통과했다. 날짜/제목 양방향·빈 제목·같은 정렬값의 다른 ID·소유권/유형/삭제·제목/기간 결합·태그 AND/중복·상태 OR·0건·511건 후보, 기존 Criteria 결과, 실제 Spring 프록시의 읽기 전용/격리 수준·DTO 매핑 범위·실패 후 트랜잭션 해제, 두 연결 사이 본문 변경/소프트 삭제의 snapshot 보존을 포함한다. 동시 쓰기는 Spring 트랜잭션에 자동 참여하는 `JdbcTemplate` 대신 독립 auto-commit 연결로 커밋했다. 실제 ES Nori·500건 초과 구절 조회·기존 검색 실패/재조회·HTTP/TXT·매칭 자료 결합도 함께 확인했다. 로컬 검색 관련 다섯 테이블의 엔진은 InnoDB였다.

Java 컴파일과 Vue 타입 검사·프로덕션 빌드가 통과했다. 선별 실행의 전역 JaCoCo LINE/INSTRUCTION 비율은 약 2%로 하한 9%에 미달하여 결합 Gradle 명령은 해당 게이트에서 실패했다. 전체 백엔드 회귀는 실행하지 않았다. 기본 test 프로필이 개인 DB를 참조하므로 이번 영속 검사는 독립 H2 구성만 사용했다.

기존 `localAppRun` 앱은 Ctrl+C로 종료·포트 해제를 확인했다. 이후 다른 IDE 실행이 18081을 사용해 추가 기동은 포트 충돌로 실패했고, 직접 시작한 실패 인스턴스만 종료했다. 기존 IDE 실행의 argument file에서 같은 작업 공간의 classes/resources를 확인했고 세 변경 클래스가 그 프로세스 기동 전에 컴파일됐음을 확인했다. 검수는 사용자의 메인 로그인 → 메인 화면의 실제 일기/꿈 검색 버튼 → 새 검색 팝업으로 수행했다. 팝업을 독립 로그인 진입으로 취급했던 검수 동선을 바로잡았으며 인증 UI·계약은 변경하지 않았다. 두 팝업에서 일기 15건·꿈 125건, 각 행의 매칭 자료와 하이라이트, 만료 안내 부재를 확인했다. 임시 API 탭을 닫고 화면 크기 override를 해제했으며 메인과 두 검색 팝업을 유지했다.

같은 로그인 상태의 실제 GET API를 유형·표시 옵션별 5회 예열하고 각각 30회 측정했다. 총 140회 모두 HTTP 200·정상 JSON이었다. 본 표본은 off/on 시작 순서를 교대했고 요청 완료 로그의 `HTTP_FLOW.durationMs`를 사용했다. 반복 응답의 전체 DTO·순서, off/on의 표시 자료를 제외한 전체 DTO·순서·중복 부재, 표시 자료의 포함/생략을 실행 메모리에서 검사했다. 이전 적용 전 응답 전체는 보관하지 않았으므로 이전/현재의 전체 DTO 동등성을 새로 대조한 것은 아니다. 건수와 JSON 바이트 수는 이전 표본과 같았다.

| 유형·표시 | 이전 p50/p95 | 적용 후 p50/p95 | 적용 후 최대 | 건수 | JSON 바이트 |
|---|---:|---:|---:|---:|---:|
| 일기 off | 137/243ms | 98/166ms | 171ms | 15 | 203,728 |
| 일기 on | 203/394ms | 150/305ms | 360ms | 15 | 213,102 |
| 꿈 off | 175/404ms | 198/393ms | 951ms | 125 | 688,419 |
| 꿈 on | 271/1,397ms | 257/603ms | 728ms | 125 | 748,856 |

이전은 `localAppRun`, 적용 후는 같은 classes를 읽는 IDE 프로세스이며 시점·기동 조건·호스트 부하가 다르다. 이번 표는 관측 비교이며 DB 변경의 인과 효과나 SLA를 보장하지 않는다. 꿈 off의 중앙값과 최대값은 이전보다 컸다. 적용 후 가장 느린 꿈 off 951ms 요청의 두 단계 목록 SQL 합계는 6ms, 모든 SQL 합계 353ms, 후보 구간 88ms, 마지막 SQL 이후 43ms였다. 남은 요청 비용이나 물리 원인은 이 계측으로 확정하지 않는다. 각 구간의 합계는 요청 전체의 완전한 분해가 아니다.

| 유형·표시 | 후보 구간 p50/p95 | 모든 SQL 합계 p50/p95 | 두 단계 목록 SQL 합계 p50/p95 | SQL 수 | 마지막 SQL 이후 p50/p95 |
|---|---:|---:|---:|---:|---:|
| 일기 off | 17/28ms | 2/10ms | 0/4ms | 33 | 5/8ms |
| 일기 on | 72/161ms | 2/29ms | 0/1ms | 33 | 5/12ms |
| 꿈 off | 14/23ms | 10/76ms | 4/11ms | 48 | 16/38ms |
| 꿈 on | 98/169ms | 8/86ms | 4/8ms | 48 | 17/26ms |

P6Spy는 정수 ms여서 0은 측정 해상도 아래 값을 포함한다. 요청당 SQL은 이전 32/47개에서 33/48개로 하나 늘었다. 유형별 예열 포함 70개 요청 모두 projection과 본조회가 각각 한 번 실행됐고 각 단계의 SQL 문자열은 표시 옵션과 무관하게 같았다. 실제 ORM projection에는 본문이 없고 본조회에는 정렬이 없음을 확인했다. 이 실제 SQL을 별도 읽기 전용 REPEATABLE READ 연결에서 단계별 5회 `ANALYZE FORMAT=JSON`으로 재실행했다. projection에는 filesort·메모리 임시 결과가 남았고 본조회에는 둘 다 없었다. 두 유형·두 단계의 20회 모두 세션 `Created_tmp_disk_tables` 증가는 0이었다. 전체 ORM/enrich 경로의 모든 쿼리에서 임시 테이블이 없다는 뜻은 아니다.

최종 읽기 전용 상태 확인에서 원본/outbox는 각각 9,416건, ES 활성 9,381건·삭제 표식 35건이었다. 앞 조사 시점보다 원본·활성 문서가 3건 늘었으나 이번 작업은 저널 원본 쓰기를 수행하지 않았고 측정 중 검색 응답은 동일했다. 미반영·요청/반영 버전 불일치·최대 실패 횟수·열린 검색 context는 0, 초기화는 완료였다. 실행 중인 기존 IDE 앱과 ES를 유지했다. 응답 원문·실제 ID·사용자·쿠키·SQL 바인딩은 측정 산출물이나 문서에 저장하지 않았다.

#### 동일 앱 프로세스의 검색 구간별 계측

2026-11-24 사용자 승인으로 실행 중인 같은 IDE 앱 프로세스와 ES를 유지한 채 남은 검색 비용을 나눴다. 앱 코드·설정·DB 스키마·ES 매핑·검색 의미는 수정하지 않았다. [Arthas의 공식 trace 절차](https://arthas.aliyun.com/doc/trace.html)를 적용해 메서드와 직속 호출의 wall time을 수집했다. 실제 인자·반환 객체·SQL·쿠키는 출력하지 않았고, trace에는 메서드 경로와 시간·호출 수만 보관했다. 도구는 공식 배포본 4.3.5를 사용했고 진단 listener를 loopback에만 열었다. 외부 tunnel·통계 수신처는 설정하지 않았다.

대조군은 메서드 추적 전·추적 중·추적 해제 후의 세 구간이다. 각 구간에서 일기/꿈 × 표시 off/on별 5회 예열·30회 본 표본을 수집하고 pair 시작 모드를 교대했다. 세 구간의 GET 총 420회는 모두 HTTP 200·정상 JSON이었다. 결과는 일기 15건·꿈 125건이고, 반복한 전체 DTO·순서와 표시 자료를 제외한 off/on DTO·순서, 중복 부재, 표시 자료 포함/생략을 메모리에서 대조했다. JSON 크기도 직전 기록과 같았다. 아래 요청 시간은 기존 `HTTP_FLOW.durationMs`이며 nearest-rank p50/p95다.

| 유형·표시 | 추적 전 p50/p95 | 추적 중 p50/p95 | 추적 해제 후 p50/p95 |
|---|---:|---:|---:|
| 일기 off | 88/165ms | 99/142ms | 75/101ms |
| 일기 on | 143/340ms | 138/330ms | 102/173ms |
| 꿈 off | 200/270ms | 191/559ms | 173/215ms |
| 꿈 on | 267/480ms | 294/910ms | 239/365ms |

추적 중 꿈 p95가 대조군보다 컸고 대조군 전후에도 값이 달랐다. 메서드 계측의 부담·호스트 변동을 분리한 통제 실험은 아니므로 아래 시간을 평상시 지연이나 개선 가능량으로 곧바로 환산하지 않는다. 첫 계측 확인 요청은 본 표본에서 제외했다. 추적의 DispatcherServlet 트리에서 실제 목록 컨트롤러 호출이 있는 요청만 골라 유형별 70개와 요청 완료 순서를 대조했고 예열 10개를 제외했다. 다른 endpoint의 트리 한 건은 제외했다. 반복 호출 노드는 마지막 호출의 `cost` 대신 `totalCost`와 `times`를 사용해 15/125회 매핑을 합산했다.

| 유형·표시 | ES+미반영 확인 p50/p95 | repository/ORM p50/p95 | DTO 매핑 합계 p50/p95 | 부가 정보 결합 p50/p95 | 응답 쓰기 p50/p95 |
|---|---:|---:|---:|---:|---:|
| 일기 off | 10.3/20.4ms | 15.9/22.8ms | 20.1/30.0ms | 41.5/74.6ms | 3.0/5.5ms |
| 일기 on | 47.2/111.8ms | 14.7/39.0ms | 24.0/47.2ms | 41.3/99.0ms | 2.9/10.3ms |
| 꿈 off | 14.4/45.2ms | 52.9/117.2ms | 77.8/160.0ms | 28.9/84.2ms | 13.0/39.5ms |
| 꿈 on | 100.9/343.4ms | 54.0/192.9ms | 86.4/191.6ms | 29.9/214.8ms | 14.5/43.5ms |

ES 열은 `JournalSearchQueryService.findMatches` 전체로 미반영 count·후보 조회·조회 후 count를 포함한다. repository는 두 Criteria 조회·엔티티/연관 로딩·조립을 포함하며 JDBC SQL 시간만 뜻하지 않는다. DTO 매핑은 `JournalEntryMapstruct.toDto` 호출 합계로 필요한 lazy 로딩도 포함한다. 부가 정보는 `JournalEntryMyViewService.enrichEntries`다. 응답 쓰기는 `AbstractJackson2HttpMessageConverter.writeInternal`로 Jackson과 출력 스트림 쓰기를 포함하며 순수 직렬화 CPU 시간이나 브라우저 수신 시간이 아니다. 단계의 wall time에는 스케줄링·GC 등 대기가 들어갈 수 있다. 상위 메서드와 하위 호출은 중첩되고 열별 분위수의 요청도 다르므로 합산하지 않는다.

가장 느린 계측 꿈 on 요청은 DispatcherServlet 기준 1,066.7ms였다. 같은 요청의 ES+확인 344.2ms, DB/DTO 서비스 557.2ms(그 안 repository 256.0ms·매핑 298.4ms), 부가 정보 120.4ms, 응답 쓰기 24.4ms였다. 일기 off 최대 427.7ms 요청은 부가 정보 346.5ms 중 Reflection 결합이 302.4ms였다. 긴 응답은 한 단계에만 고정되지 않았고 JSON 쓰기만으로 설명되지 않았다. 이전 951ms 요청을 다시 계측한 것이 아니므로 그 과거 요청의 정확한 원인으로 소급하지 않는다.

추가 세부 추적은 off 모드만 유형별 5회 예열·10회 본 표본(총 GET 30회)으로 수행했다. 같은 응답을 유지했고 `JournalEntryMapstructImpl.toDto`와 공통 후처리, `MarkdownUtils.markdown`, Reflection DTO 변환을 좁혀 관측했다. 이 세부 추적은 다른 instrumentation 구성이라 위 표와 절대 시간을 직접 비교하지 않는다.

| 세부 구간 | 일기 p50/p95 | 꿈 p50/p95 |
|---|---:|---:|
| 엔트리 DTO 매핑 합계 | 36.620/147.923ms | 118.209/150.627ms |
| 그 안 Markdown 렌더링 합계 | 25.348/120.491ms | 67.583/83.696ms |
| 공통 기본 필드 후처리 합계 | 1.283/3.789ms | 5.756/7.194ms |
| 공통 부착 필드 후처리 합계 | 2.092/4.076ms | 6.825/11.477ms |
| Reflection DTO 매핑 합계 | 24.162/83.116ms | 0.779/1.161ms |
| 그 안 Markdown 렌더링 합계 | 19.554/71.648ms | 0.307/0.447ms |

현재 생성된 엔트리 mapper는 `mapBaseFields`와 `mapBaseListFields`가 같은 기본 후처리 helper를 호출한다. 꿈 125건에서 helper 250회를 확인했지만 이번 표본에서는 Markdown 렌더링보다 작은 부분이었다. 댓글·태그·상태도 생성 매핑과 공통 후처리 양쪽에서 변환되는 소스 경로가 있다. 이 사실만으로 중복 부분을 삭제하거나 계약을 바꾸지 않았다. Markdown 경로는 `JournalEntryReadMapstructSupport.mapJournalEntryViewFields` → `MarkdownUtils.markdown` → Jsoup 본문 파싱·텍스트 노드 순회·인라인 패턴 처리이며, 노드/재귀 처리 안의 반복 `Pattern.compile`을 확인했다. 정규식 컴파일·Jsoup·문자열 처리 각각의 비용은 이번 trace로 분리하지 않았다. 후속 후보와 미확정 효과는 검색 품질 아이디어 노트에서 관리한다.

[공식 reset/stop 절차](https://arthas.aliyun.com/doc/en/commands.html)로 1차 14개·세부 8개 클래스를 복원하고 진단 서버를 종료했다. stop 시 HTTP 연결은 응답 전 닫혔으며, 두 진단 포트의 listener가 없어졌음을 별도로 확인했다. 앱·ES 프로세스는 유지했다. 해제 후 API 응답을 다시 대조하고 기존 꿈 검색 팝업을 새로고침해 결과 125건·매칭 영역 125개·하이라이트·만료 안내 부재를 확인했다. 임시 API 탭은 닫았다. 원본/outbox 각 9,416건, ES 활성 9,381건·삭제 표식 35건, 미반영·버전 불일치·최대 실패 횟수·열린 검색 context 0건과 초기화 완료를 확인했다.

spec 갱신 불필요 — DESIGN NOTES의 검색 진입·DB snapshot·표시 계약과 저널 screen/interaction/component spec의 검색·본문 렌더링·복사/TXT 계약을 대조했고 이번 작업은 관측만 수행했다. 앱 소스 변경이 없어 Java 테스트·Vue 빌드는 재실행하지 않았으며, 직전 적용의 선별 33개/Vue 통과와 전역 커버리지 미달 기록은 위 절을 따른다.

#### 저널 렌더링의 Pattern 재사용

2026-11-24 사용자 승인으로 `MarkdownUtils`의 저널 표시 경로에서 노드·재귀마다 컴파일하던 정규식 8개를 `static final Pattern`으로 올렸다. 기존 정규식 문자열·플래그·적용 순서·재귀 깊이/그룹 길이 상한은 유지한다. [Java 17 Pattern 계약](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/regex/Pattern.html)에 따라 불변 Pattern만 공유하며 Matcher·파싱 DOM·생성 HTML 목록은 호출마다 생성한다. 클래스 초기화에서 컴파일과 보관 비용을 한 번 부담한다. 채팅 마크다운과 저장 정규화 경로는 수정하지 않았다.

변경 전 먼저 가상 자료의 전체 HTML을 고정했다. `MarkdownPatternReuseTest`는 11개 표시 사례(인라인 패턴·혼합 따옴표·중첩 태그·literal HTML·pre 제외·목록·표·수평선·문장 경계·줄바꿈·빈 값·기존 고정 문구의 깊이 처리), procText의 null/빈 값·3,000/3,001자·미완성 마커, 8개 스레드에서 64개 작업의 출력 독립성을 검사한다. 기존 고정 문구의 재귀 처리도 변경 전 출력을 보존하며 이번 성능 변경에서 별도 수정하지 않았다. 기준 실행은 활성 29개 통과·기존 비활성 3개였다. 최종 렌더링/검색 선별 실행은 65개 중 활성 62개 통과·기존 비활성 3개, 실패·오류 0개였다. 실제 ES Nori·500건 초과 후보/구절·DB snapshot·HTTP/TXT·표시 자료 결합 검사를 포함한다. Java 컴파일과 Vue 타입 검사·프로덕션 빌드도 통과했다. 선별 실행의 전역 JaCoCo LINE/INSTRUCTION 비율은 3%로 기준 9% 미달이어서 결합 Gradle 명령은 해당 게이트에서 실패했다. 전체 백엔드 회귀는 실행하지 않았다.

독립 렌더링 진단은 무시되는 `build/local-elasticsearch`에서 이전 소스를 별도 클래스 이름으로 격리하고, 이전/현재 렌더러를 같은 Java 17 JVM(힙 512MB~1GB·devtools 비활성)에서 교대했다. 진단 사본은 제품 classpath에 넣지 않았다. loopback 대상·미반영 0건을 확인한 뒤 같은 소유자의 검색 후보 본문과 직접 Reflection 본문을 읽기 전용 REPEATABLE READ 연결로 읽고 rollback했다. 선택된 비어 있지 않은 본문은 일기 18개·꿈 126개였다. 각 방식 10회 예열·40회 본 표본이며 매번 생성된 전체 HTML 리스트를 메모리에서 대조해 같았다. 원문·생성 HTML·실제 ID·소유자·SQL 바인딩은 파일이나 출력에 복제하지 않았다.

| 본문 표본 | 이전 p50/p95 | Pattern 재사용 p50/p95 |
|---|---:|---:|
| 일기·직접 Reflection 18개 | 17.622/25.128ms | 14.769/21.981ms |
| 꿈·직접 Reflection 126개 | 19.575/25.669ms | 14.497/20.137ms |

이 수치는 HTML 생성 리스트까지의 단일 JVM 진단으로 ORM/DTO·enrich·HTTP를 포함하지 않으며 JMH의 다중 fork 측정이나 운영 성능 보장이 아니다. 첫 진단은 devtools 종료 예외로 정상 종료하지 못해 제외했고, 공식 유지보수 실행과 같이 restart를 비활성화한 종료 코드 0 실행만 위 표에 사용했다.

실제 API 비교는 기존 IDE 앱을 검증한 대상 콘솔의 Ctrl+C로 정상 종료한 뒤, 변경 전/후 모두 `localAppRun`·Java 17·힙 512MB~1GB·devtools 비활성·동일 포트/DB/ES로 기동했다. 변경 전은 기존 컴파일 결과, 변경 후는 새 Pattern 필드가 있는 컴파일 결과를 사용했다. 사용자 재로그인 후 메인 검색 버튼으로 정상 팝업 진입을 확인했다. 측정마다 일기/꿈 × off/on별 5회 예열·30회 본 표본으로 시작 모드를 교대했다. 변경 후 지연이 커진 첫 창 때문에 코드·프로세스를 그대로 유지하고 추가 창을 한 번 더 수집했다. 세 창 총 GET 420회 모두 HTTP 200·정상 JSON이며, 변경 전 기준과 모든 요청의 전체 DTO·배열 순서가 같았다. off/on의 표시 자료를 제외한 전체 DTO·순서·중복 부재와 표시 자료 포함/생략도 대조했다. 결과 건수와 JSON 크기는 일기 15건 203,728/213,102바이트, 꿈 125건 688,419/748,856바이트로 유지됐다. 원문과 응답은 실행 메모리에서만 비교했다.

| 유형·표시 | 변경 전 p50/p95 | 변경 후 첫 창 p50/p95 | 변경 후 추가 창 p50/p95 |
|---|---:|---:|---:|
| 일기 off | 57/83ms | 76/214ms | 42/67ms |
| 일기 on | 95/195ms | 147/360ms | 67/104ms |
| 꿈 off | 81/116ms | 162/277ms | 161/640ms |
| 꿈 on | 138/189ms | 246/697ms | 339/917ms |

실제 API의 성능 개선은 확인하지 못했다. 변경 후 첫 창은 모든 행이 느려졌고 추가 창의 꿈 검색도 기준보다 느렸다. 기동 설정은 같지만 별도 JVM·시점·JIT/GC·호스트 부하·DB/ES 상태를 통제한 교차 실험은 아니다. 측정 기간에 공유 작업 공간의 다른 세션이 계정 관리 소스를 수정하고 컴파일 결과를 갱신한 것도 관측했다. 해당 변경은 보존했으며 동시 작업이 지연의 원인이라고 단정하거나 전후 앱 전체가 격리된 실험이었다고 보고하지 않는다. 원인을 Pattern 재사용이나 환경 한쪽으로 단정하지 않는다. 표시 on인 꿈의 후보 구간 p50/p95는 63/89 → 124/287 → 177/401ms, 모든 SQL 합계는 4/8 → 12/74 → 30/158ms였다. 추가 창의 꿈 off 최대 841ms 요청은 SQL 합계 551ms·두 단계 목록 SQL 합계 41ms였다. 반복 정규식 컴파일 감소만으로 이 전체 지연을 설명하거나 제거했다고 보고하지 않는다. 요청당 SQL 수는 일기 33개·꿈 48개로 같았다. 같은 프로세스에서 얻은 추가 창도 일기는 작아지고 꿈은 커졌으므로, 가장 좋은 창만 골라 HTTP 개선 성과로 삼지 않았다.

최종 앱에서 메인 검색 버튼으로 연 일기/꿈 팝업은 15/125건·같은 매칭 영역 수·하이라이트와 만료 안내 부재를 확인했다. 임시 API 탭을 닫고 viewport override를 해제했다. 새 코드의 `localAppRun`과 ES를 실행 상태로 유지했다. 원본/outbox 각 9,416건, ES 활성 9,381건·삭제 표식 35건, 미반영·버전 불일치·최대 실패 횟수·열린 검색 context 0건과 초기화 완료를 확인했다. 원본 저널 쓰기·DB 마이그레이션·재색인은 수행하지 않았다.

spec 갱신 불필요 — DESIGN NOTES의 검색/투영·저널 screen/interaction/component의 본문·매칭 표시·복사/TXT, 공통 RichEditor 저장 HTML과 미리보기 계약을 실제 호출 경로와 대조했다. `JournalEntryReadMapstructSupport`와 미리보기 컨트롤러는 같은 `MarkdownUtils.markdown` 출력을 사용하며 표시·저장·검색 의미는 유지한다. 현재 구현과 비용·검증 한계는 이 절에서 관리한다.

#### 고정 실행 파일의 교대 비교 조사

2026-11-25 사용자 승인으로 위 API 지연을 고정 실행 파일로 재확인했다. 공통 클래스 1,794개·리소스 624개·의존 JAR 273개를 한 번 고정하고, `MarkdownUtils.class` 하나만 이전(`cdd6de918`)·현재(`47e7f8a5b`) Git 소스로 각각 Java 17 컴파일했다. 공통 클래스/리소스는 하나의 thin JAR, 각 변형은 클래스 하나의 JAR로 묶었다. 전체 앱의 두 Git checkout 비교가 아니라 같은 공통 바이너리에서 렌더러 한 클래스만 바꾼 진단이다. 파일·의존성·외부 설정의 SHA-256을 기록하고 변경 여부를 확인한다. 진단 산출물은 무시되는 `build/local-elasticsearch`에 둔다.

계획은 새 JVM A1 → B1 → A2 → B2이며 유형 순서는 일기/꿈 → 꿈/일기 → 꿈/일기 → 일기/꿈으로 교대한다. 모든 기동은 Java 17·힙 512MB~1GB·devtools 비활성·같은 DB/ES/포트를 사용하고 GC/safepoint 로그를 켠다. 각 유형/기동마다 off/on별 10회 예열 뒤 30회 본 표본을 모으고, 본 표본의 요청 쌍은 off/on과 on/off 시작 순서를 교대한다. 응답 전체 DTO·배열 순서·중복·표시 정보 포함/생략을 메모리에서 비교한다. 앱 메서드 계측은 성능 창에서 사용하지 않는다. SQL과 검색 후보 구간은 기존 로그의 동일 HTTP trace에서 구분하며 후보 구간은 두 outbox 확인 사이여서 순수 ES 서버 시간과 다르다. CPU는 약 2초 간격의 호스트 busy와 접근 가능한 프로세스 CPU 증분을 수집하고 빌드 프로세스/활성 Gradle 구간은 비교 판정에서 제외한다. 다른 세션의 앱·빌드·IDE를 종료하지 않는다.

준비 중 디렉터리 classpath 기동은 클래스 파일 탐색에서 지연되어 제외했고 양쪽을 같은 JAR 형태로 맞췄다. 계정 전환 뒤 JWT 직접 인증 확인과 실제 검색 함수의 계정이 달라 빈 결과를 반환한 준비 요청도 제외했다. 임시 Arthas 관측은 기대 계정/유형/검색어의 일치 여부와 건수만 확인했으며 reset/stop 후 성능 표본을 수집하는 JVM을 새로 기동했다. 재기동 뒤 기존 일기/꿈 검색 건수를 복구했으며 인증 제품 코드는 수정하지 않았다. 가용 메모리 약 600MB와 동시 작업이 있는 개발 PC이므로 실행 파일 고정만으로 호스트 부하가 통제됐다고 보지 않는다.

실행은 A1과 B1까지 진행했다. A1은 유형별 예열 20회·본 표본 60회, 총 160회 HTTP 200을 완료했고 응답 전체 DTO·배열 순서·중복 부재와 표시 자료 포함/생략이 같았다. 일기 15건, 꿈 125건이었다. 아래 수치는 빌드가 겹친 창의 관측값이며 코드 성능 비교에서 제외한다. 두 창 모두 빌드 활동이 한 번 이상 관측돼 유효한 A/B 표본으로 채택하지 않았다.

| A1 이전 렌더러·표시 | HTTP p50/p95 | SQL 합계 p50/p95 | 후보 구간 p50/p95 |
|---|---:|---:|---:|
| 일기 off | 89/117ms | 2/7ms | 15/24ms |
| 일기 on | 141/197ms | 2/10ms | 61/111ms |
| 꿈 off | 307/1,344ms | 81/805ms | 30/87ms |
| 꿈 on | 629/1,867ms | 81/398ms | 301/1,137ms |

A1 일기 창의 호스트 busy는 가중 평균 73.59%·최대 93.303%, 빌드 활동은 32개 CPU 표본 중 1개였다. 꿈 창은 평균 90.90%·최대 100%, 빌드 활동은 75개 중 62개였다. 이 표본 수는 약 2초 단위 관측으로 HTTP 요청 수와 다르다. A1 꿈 off의 최장 요청은 2,229ms 중 JDBC 로그 시간 합계 1,756ms·두 단계 목록 SQL 합계 181ms였고 겹친 JVM GC pause는 없었다. 꿈 on 최장 2,145ms도 후보 구간 1,137ms·SQL 합계 555ms이며 겹친 GC pause는 없었다. 이전 렌더러에서도 큰 지연을 재현했지만, CPU 경합·DB 대기·I/O의 개별 원인과 인과 기여율은 분리하지 못했다. GC가 모든 지연을 설명한다고 볼 수 없다.

B1 첫 꿈 예열은 HTTP 200 20회·최대 4,025ms 후 브라우저 제어가 제한 시간을 넘겨 중단됐다. 작은 묶음으로 다시 시도한 창도 HTTP 200 1회·2,638ms 후 응답 읽기 제한 시간에 걸렸다. 두 준비 창을 별도로 남기고 본 성능 표본에서 제외했다. B1 CPU 수집 83개 표본의 호스트 busy는 가중 평균 98.81%·최대 100%였고 빌드 활동 플래그는 0개였다. 이는 빌드가 관측되지 않아도 호스트가 포화됐다는 관측이며 어떤 프로세스가 지연을 일으켰다는 인과 판정은 아니다. A1 CPU 수집기는 `Math.Max` 정수 overload 선택으로 CPU 증분의 소수점이 소실되어 프로세스별 CPU 합계를 폐기했고 B1부터 double 연산으로 수정했다. MariaDB 프로세스 CPU는 접근 결과가 비어 있어 수집하지 못했으며 SQL 시간으로만 관측했다. B1 중 브라우저 메모리가 초기화되어 A1/B1의 전체 DTO 대조를 완결하지 못했다.

호스트 부하와 반복된 수집 중단 때문에 조사에 필요한 유효 창을 확보하지 못해 A2/B2는 진행하지 않았다. 따라서 **고정 파일의 교대 비교는 미완료이고 Pattern 재사용의 HTTP 개선·회귀 여부는 여전히 미확정**이다. 이전 코드에서도 지연이 발생했다는 사실과 높은 호스트 부하·SQL/후보 구간 변동을 확인한 것이 이번 조사의 범위다. 앱·DB·ES를 공유하는 개발 PC에서 진단을 무한 재시도하지 않고 수집기를 정지했다. 후속 판정에는 다른 작업과 충돌하지 않는 측정 환경 및 완주한 교대 표본이 필요하다.

최종 공통 클래스·리소스·의존 JAR·두 변형 클래스·외부 설정의 해시 검사는 통과했다. 현재 Pattern 재사용 변형 B1을 실행 상태로 유지했고, 꿈 API 정상 응답 125건과 기존 메인 진입으로 열었던 일기 검색 팝업을 새로고침해 15행·매칭 영역 15개·강조 53개·만료 안내 부재를 확인했다. 임시 API 탭을 닫고 viewport override를 해제했다. 준비 시 원본/outbox는 이미 각 9,417건이었고 최종에도 같았으며 미반영·최대 실패 횟수는 0이었다. ES 활성 9,382건·삭제 표식 35건, 초기화 완료·열린 검색 context 0건과 진단 포트 종료도 확인했다. 이 작업은 원본 쓰기·마이그레이션·재색인을 수행하지 않았다.

spec 갱신 불필요 — DESIGN NOTES의 후보/DB snapshot/표시 계약과 저널 screen·interaction·component의 검색 팝업/본문/복사·TXT 계약을 다시 읽고 실제 컨트롤러 → my view → 후보 조회 → DB 읽기 → mapper 호출을 확인했다. 제품 동작을 변경하지 않은 관측 작업이며 앱 소스·테스트·spec은 수정하지 않았다. Vue 빌드와 Java 테스트는 재실행하지 않았고 위 Pattern 변경의 검증 기록을 유지한다. 인코딩·규칙 사본·공백 검사는 통과했다.

## Spring Cache 저장소 선택

- 일반 `@Cacheable` 메소드는 Ehcache 메모리 저장소를 사용한다. 캐시 namespace는 `config/ehcache/ehcache.xml`에 등록되어 있어야 하며, 누락 시 no-op 캐시로 감추지 않고 오류로 처리한다.
- Redis 공유 캐시는 메소드 또는 대상 클래스에 `@CacheableConfig(cacheTarget = SHARED|MEMORY_AND_SHARED)`가 명시된 경우에만 사용한다. `MEMORY_AND_SHARED`는 Redis 장애 시 사용 가능한 Ehcache를 유지하며, `SHARED` 단독 설정은 Redis 장애 시 명시적으로 실패한다.
- Redis 기반 refresh token·인증 코드 저장은 Spring Cache resolver와 별도 계약이다. 일반 `@Cacheable` 조회는 Redis 연결 확인을 수행하지 않는다.

---

## 패키지 구조

- "패키지는 파일 묶음이 아니라 책임 경계다."
- `feature`는 사용자 시나리오와 비즈니스 규칙에만 집중한다.
- "`global` 상수는 `auth`/`feature`/`infrastructure`를 import하면 안 된다."
- "`feature`-`infrastructure` 계층간 협력은 구현체가 아니라 명시적 계약(포트/서비스)으로 연결한다."

---

## 날짜·시간 처리 — java.time 수렴 (Date → LocalDateTime)

- **현황 (2026-07-03 진단)**: 백엔드 날짜 축은 `global/util/date`(DateUtils·DateParser·DatePtn·ChineseCalModule·DayOfWeek, 733줄). `DateUtils` 호출 106파일, `java.util.Date` 사용 79파일, **엔티티 날짜 필드 33건 전부 `Date`**(java.time 필드 0건). 전면 전환은 대수술이라 3단계로 분할한다.
- **계약**: `DatePtn` 은 SimpleDateFormat 인스턴스를 **스레드 간 공유하지 않는다** — `format(Date)`/`parse(String)` 호출마다 새 인스턴스를 만든다. 파싱은 기존 SimpleDateFormat 의 **lenient 계약**(예: 13월 허용)과 `'S'` 밀리초 표기를 유지한다. `DateTimeFormatter` 전환은 이 해석 계약 변경을 수반하므로 Phase 1 에서 하지 않았다.
- 유틸의 외부 라이브러리 상속 패턴(FileUtils→commons-io `479e64175`, DateUtils→commons-lang3)은 전부 제거됨 — 새 유틸에서 재도입하지 말 것.

### Phase 1 — 내부 현대화 (완료, `332781c31`)

- `DatePtn`: enum 상수 필드로 공유하던 SimpleDateFormat 16개 제거 → `format`/`parse` 메서드 대체. **동시 요청 시 parse/format 오염 가능하던 스레드 버그 해소.**
- `DateUtils`: commons-lang3 DateUtils 상속 제거. 실사용 상속 메서드는 동등 시그니처 로컬 정의 — `isSameDay(Date,Date)` 는 Mapstruct 표현식(`ScheduleCalMapstruct`)에서 쓰므로 **unchecked 유지 필수**, `addDays(Date,int)` 동일 계약(null 시 NPE). `parseDateStrictly` 는 `DateParser` 에서 lang3 직접 호출. 미사용 공유 포맷터 `DF_DATE` 제거.
- 공개 시그니처 무변경 — 호출부 106파일 영향 없음.

### Phase 2 — 엔티티 전환 (진행 중, 전 필드 `LocalDateTime` 통일)

- 원칙: DTO 는 이미 String 날짜(API 계약 불변). `DateUtils` 의 Object-파라미터 API(asDate/asStr/asLocalDateTime)가 전환 브리지.

#### Phase 2-A — 감사 필드 축 (구현 완료, 로컬 빌드 게이트 대기)

- 베이스 3필드 전환: `BaseCrudEntity.deletedAt`·`BaseAuditRegEntity.createdAt`·`BaseAuditEntity.updatedAt` + 자체 선언分 `LogEntity.createdAt`·`LogUrlNmEntity.deletedAt`. `@Temporal` 제거 (Spring auditing/@UpdateTimestamp 는 LocalDateTime 네이티브 지원).
- Spec 8종: `Expression<LocalDateTime>` + `asLocalDateTime` 비교로 전환. stale-requeue 체인(embedding·entitycatalog repo→service→worker)·LogStats 조회 체인 전환.
- **임시 브리지 (2-C 에서 acntStus 전환 시 제거)**: `AuthInfoMapstruct` lastLoginAt/passwordChangedAt 표현식의 `DateUtils.asDate(createdAt)`, `UserService` 휴면 판정의 동일 브리지.
- 겸사 수정: `RelatedContentRepository.softDeleteAllByRef` 의 `SET deletedAt = 'Y'`(날짜 필드에 문자열 대입하던 기존 결함) → `CURRENT_TIMESTAMP`. `ReleaseHistoryDto.createdAt` 은 `@JsonFormat` 으로 직렬화 포맷 계약 유지.

#### Phase 2-B — journal·schedule 도메인 필드 (구현 완료, 로컬 빌드 게이트 대기)

- **DB date 컬럼 필드는 `LocalDate` 채택** (전부 LocalDateTime 통일 합의를 수정 — `journal_day.journal_date`·`week_start_date`·`journal_entry_embedding.journal_date` 가 date 컬럼으로 확인됨): JournalDay(Smp) journalDate/weekStartDt, EmbeddingEntity.journalDate.
- datetime 컬럼은 `LocalDateTime`: ScheduleEntity.bgnDt/endDt, EmbeddingEntity.embeddedAt, SyncJob started/finished/heartbeatAt, EntityJob.processedAt.
- toEntity mapstruct 는 asDate → asLocalDate/asLocalDateTime, 조회 API(JsonFormat: EmbeddingStatsDto·SyncJobStatusDto) 직렬화 포맷 계약 유지. `isSameDay(LocalDateTime, LocalDateTime)` unchecked 오버로드 추가 (Mapstruct allDay 표현식용).
- DTO·SearchParam 의 날짜는 String 그대로 — 화면·API 계약 무변경.

#### Phase 2-C — 잔여 도메인 필드 (구현 완료, 로컬 빌드 게이트 대기)

- auth 축: UserStateEntity 7필드·AuthInfo 4필드 → LocalDateTime. 토큰 만료(plusSeconds)·잠금(plusMinutes)·실패 윈도(Duration.between)·비번 만료(plusDays)·리셋 토큰 창(plusMinutes) 로직을 java.time 연산으로 재작성 (의미 동일). **2-A 임시 브리지(AuthInfoMapstruct·UserService asDate) 제거 완료.**
- 나머지: signup approved/rejectedAt·emplym retireDt·pwHistory changedAt·chat lastMessageAt·viewer lastVisitedAt·release started/deployedAt(@JsonFormat)·Managt/History embeds·popup 2필드 → LocalDateTime. **date 컬럼**인 emplym.ecnyDt·profile.brthdy → LocalDate.
- 2-B 전환 필드에 남아 있던 `@Temporal` 잔여 6건 제거 (java.time 필드에 스펙 위반). **엔티티 `java.util.Date` 필드 0건 달성, `@Temporal` 전면 소멸.**
- attachable "새 글" 판정(managtDt 7일)·비번 만료 판정 등은 isAfter/isBefore 로 전환, mapstruct toEntity 는 asLocalDate(Time) 로 정렬.

### Phase 3 — 유틸 축소 (1차 완료: dead API 제거)

- 호출처 0 인 dead API 제거: DateUtils 19종(월 인덱스·어제/내일·연/분 가산·getDateDiff·요일 한글·@Deprecated 위임·isDateStr 등, 420→300줄) + DateParser.sDateParseStr 오버로드 2종 + DayOfWeek.asKorean. 잔여 참조 0건 검증.
- 유지 계약: 문자열↔날짜 변환(asDate/asStr/asLocalDate(Time)) + 레거시 호환 연산. **신규 코드는 java.time 직접 사용** (클래스 Javadoc 에 명시).
- 후속(비긴급): 호출부 java.time 점진 전환 → Object-파라미터 API 축소. lenient 파싱 의존처를 정리한 뒤에만 `DateTimeFormatter` 로 전환한다.

---

## 저널 도메인 — 데이터·프론트 수렴

마이그레이션 철학·폴백 금지·UI 동결 등은 `CLAUDE.md` 를 본다. 여기서는 **구조 결정·경계**만 요약한다.

### 공통 원칙

- 목표는 **convergence**. 공통 축(부트스트랩·브리지·상태·렌더)을 세운 뒤 레거시 이중 경로를 제거하고 **단일 진입**만 남긴다. 브리지 실패 시 조용한 HBS 폴백으로 이어가지 않고 **로그 후 중단**이 기본이다.
- 데이터와 코드가 어긋나면 클라이언트 **땜빵** 없이 DB·시드·서버 단일 진실 원천을 맞춘다.

### 레거시 복원 모드 — UI 동일성 SSOT

- 저널 Vue 마이그레이션에서 화면 UI의 SSOT는 legacy templates/static의 partial, FTL, CSS, 실제 DOM이다. `app/frontend-vue` 구현은 이를 재해석하지 않고 먼저 동일하게 복원한다.
- **legacy 원본 참조 경로 (2026-07-02 `legacy/` 폴더 삭제 이후)**: ① 템플릿·정적 소스 원본은 git 이력 — 각 모듈의 Vue 전환 커밋 직전 트리(예: 일정은 `4932678fd^`)에서 원래 경로(`app/backend/src/main/resources/templates/…`, `static/…`)로 조회. ② 삭제 직전 `legacy/` 폴더 스냅샷 전체(2,560개 파일, ftlh/hbs + static 이미지·GeoLite2 mmdb 포함)는 리포 밖 `../legacy_backup_20260702.zip` 아카이브. (`legacy/`는 gitignore 대상이었으므로 폴더 자체는 git 이력에 없다.)
- **FreeMarker MVC 렌더 경로 제거 (2026-07-02)**: 화면 뷰 전면 Vue 이관 완료에 따라 `FreemarkerInterceptor`·`FreemarkerModelContributor`(port/adapter)·MVC `FreeMarkerConfigurer` 커스터마이즈·`spring.freemarker` 설정·`spring-boot-starter-freemarker` 를 제거. FreeMarker 는 **이메일 템플릿 렌더**(`freemarkerEmailConfig` + `templates/email/*.ftlh`, `spring-context-support`)로만 잔존한다.
- 작업 순서: ① legacy partial/FTL 확인 ② legacy CSS 확인 ③ legacy 렌더 DOM·클래스 확인 ④ 현재 Vue 비교 ⑤ 차이 목록 작성 ⑥ 차이 전부 수정 ⑦ 타입체크와 필요한 spec 갱신.
- 사용자가 짚은 한 픽셀·문구·간격은 국소 요청이 아니라 해당 컴포넌트의 legacy 동등성 검수 신호로 취급한다. 그 지점만 고치고 끝내지 않는다.
- 의미를 이해하지 못한 UI는 추정·개선하지 않는다. 우선 legacy와 동일하게 옮긴 뒤, 개선은 별도 명시 요청이 있을 때만 진행한다.
- "현재 화면을 보고 적당히 비슷하게 맞춘 뒤 사용자가 발견한 차이만 수정"하는 방식은 실패다. 완료 보고 전 관련 범위의 legacy ↔ Vue DOM·클래스·스타일·동작 차이를 선제적으로 확인한다.
- 프레임워크 관용구로 마크업을 정리하지 않는다. legacy가 라벨과 코드를 별도 span/class/style로 나눴다면 Vue도 같은 DOM 경계와 class/style 경계를 유지한다. 클래스 통합, `fs-*` 통합, wrapper 합치기, gap 유틸 대체는 시각 차이를 만드는 재설계로 본다.
- 자동 비주얼 diff가 없는 범위에서는 완료 보고에 최소 검증 근거를 포함한다: 비교한 legacy 파일, 비교한 Vue 파일, 보존한 DOM/class/style 차이, 남은 미검증 범위. Playwright/스크린샷 diff 도입 전까지 이 항목은 수동 게이트다.

### 저장소: 저널 엔트리 하드컷

- Primary 영속화는 **`journal_entry`**. 다형은 `content_type`(예: `JOURNAL_DIARY`/`JOURNAL_DREAM`)으로 구분. NOTE도 동일 테이블에 두며 영속 `content_type`은 `JOURNAL_DIARY` 계약을 유지한다.
- Reflection(Commentary) 영속화는 **`journal_reflection`**(About-A `ref_id`/`ref_content_type` 필수).
- 선언 스키마 SSOT는 `app/backend/src/main/resources/schema/full/mariadb/schema-*.sql`이다(1.0 전 Flyway 증분 없음). `schema-journal-mariadb.sql`은 `journal_entry`·`journal_reflection` CREATE로 entity와 맞춘다.

### 결산(Annual) — Vue·ESM (A-6 정리)

- **`dF.JournalAnnual` 표면**: `static/vue/feature/journal/annual/services/journalAnnualService.ts`(ES module) 단일. CRUD/Ajax 는 `journalAnnualCrudService`, 상태·렌더는 `journalAnnualStateService`(태그 헤더 3행·엔트리 리스트는 모두 Vue 브리지로 수렴 — Handlebars 직호출 0건).
- **목록 (`journal_annual_list`)**: `JournalAnnualListApp` 가 `#journal_annual_list_div` 소유. `journalAnnualCrudService.listAjax` → `window.JournalAnnualListVueApp.setList` — Handlebars 목록 카드 경로 제거.
- **Aside (`_journal_annual_aside_base`)**: `journalAnnualAsideService` + `JournalAnnualAsidePanelApp`; 년/월 변경은 `dF.JournalAnnualAside.yyMnth` 단일. SSR 부트스트랩은 `window.__journalAnnualAsideBootstrap`.
- **등록/리뷰 모달**: `JournalAnnualRegModalApp` / `JournalAnnualReviewRegModalApp`; FTL 가드 안에서 서비스 번들 순서 고정.
- **상세 (`journal_annual_dtl`)**: 페이지 부트는 `JournalAnnualDtlPageBoot` ES module 단일 수렴(A-7-α). 상단 카드·리뷰 목록은 `JournalAnnualDtlCardApp` Vue(A-7-β, `journalAnnualCrudService.dtlAjax` → `JournalAnnualDtlVueApp.setModel`). 태그 헤더(DAY/DIARY/DREAM 3행)는 `JournalAnnualEntryTagListApp` Vue(A-7-δ, `journalAnnualStateService.renderTagList` → `JournalAnnualEntryTagListVueApp.applyTagRow`). 엔트리 리스트(DIARY/DREAM)는 `JournalAnnualEntryListApp` + `JournalAnnualEntryItem` Vue(A-7-γ, `journalAnnualStateService.renderEntryList` → `JournalAnnualEntryListVueApp.setList`) — 행 컴포넌트는 `JournalEntryContent` / `JournalEntryContextMenu` / `JournalDayContextMenu` Vue 컴포넌트를 1:1 재사용하고, 좌열 일자 셀(stdrdDt + holyday/weather 표시)과 우열 댓글 등록·복사 버튼은 행 내부 인라인이다.
- **가시 dead**: 목록 헤더 검색이 호출하는 `dF.JournalAnnual.search()` 미정의 — 폴백 별칭 없이 유지(룰).
- **dead partial 정리(A-8)**: A-7 시리즈 직후, 호출 그래프상 사용처 0건으로 확정된 7개 HBS partial 을 일괄 제거했다. 대상: `_journal_day_stdrd_dt_partial`, `_journal_day_context_btn_partial`, `_journal_day_meta_btn_partial`, `_journal_entry_content_partial`(자기 자신 `_by_type` 래퍼 포함), `_journal_entry_context_btn_partial`(`_by_type` 래퍼 포함), `_journal_entry_copy_btn_partial`(`_by_type` 래퍼 포함), `_comment_reg_btn_partial`. FTL include 제거 페이지: `journal_annual_dtl`, `journal_day_cal`, `journal_day_meta`, `journal_day_weekly`, `journal_day_daily`, `journal_day_monthly`, `journal_entry_search`. 검증 기준은 ① Handlebars `{{> ... }}` 호출 0건(자체 `_by_type` 래퍼도 호출자 0건), ② JS/TS 문자열 참조 0건. 살아있는 인접 partial(`tag_list_partial`, `tag_list_sized_partial`, `comment_list_partial`)은 본 정리 범위 밖(A-9 에서 별도 처리).
- **일기/꿈 엔트리 태그 헤더 Vue 흡수(A-9)**: 일자(monthly/weekly/daily/cal/meta) + 엔트리 검색 페이지의 `#journal_diary_tag_list_div` / `#journal_dream_tag_list_div` 컨테이너가 placeholder 안내 박스(하드컷)로 비워져 있던 것을 Vue 로 수렴해 마무리했다. 신규 ESM `static/vue/feature/journal/day/JournalDayEntryTagListApp.ts` 가 두 컨테이너 위에 Vue 앱을 마운트하고 `window.JournalDayEntryTagListVueApp.setList(kind, list, { module })` 브리지를 노출(적재 경합은 `pendingByType` 큐잉으로 흡수). `journalEntryTagService.renderList` 는 `cF.handlebars.compile(..., "journal_entry_tag_list")` 컴파일 코드를 제거하고 본 브리지를 호출 — 서비스의 마지막 Handlebars 직호출이 사라졌다. `journalDayUiBridgeService.syncTagCloud` 는 `paintJournalEntryTagCloudHardCutNotice` 안내 박스 코드를 제거하고 `dF.JournalEntryTag.get(ct).listAjax()` 진입(=service.renderList → Vue 브리지 단일 경로). FTL 6개(`journal_day_monthly/weekly/daily/cal/meta`, `journal_entry_search`)에 본 ESM `<script type="module">` 적재를 추가하고 `_journal_entry_tag_list_template.hbs` / `_tag_list_partial.hbs` / `_tag_list_sized_partial.hbs` include 를 제거. 호출 그래프 검증(`{{>}}` 호출 0건, JS/TS 문자열 참조 0건) 후 3개 partial 파일을 삭제했다(결산 `journal_annual_dtl.ftlh` 의 `_tag_list_partial.hbs` include 도 동시 정리 — A-5-α 이후 이미 dead). 마크업/onclick 시그니처는 `_tag_list_sized_partial.hbs`(`<span class="py-2 me-3 cursor-pointer opacity-hover" onclick="{module}.select({id},'{tagNm}','{ctgr}')">…`) 와 1:1 동등.
- **dead partial 추가 정리(A-10)**: A-9 직후, "저널 Vue 통합 평가" 에서 식별된 6개 dead 의심 hbs partial 을 호출 그래프 1:1 검증 후 삭제. 대상: `_journal_entry_reg_btn_partial`(자기 자신 `_by_type` 래퍼 포함), `_journal_entry_toggle_btn_partial`, `_journal_entry_states_partial`, `_journal_tag_group_list_template`, `_comment_list_partial`, `_meta_list_partial`. 검증 기준은 A-8 과 동일 — ① Handlebars `{{> ... }}` 호출 0건, ② JS/TS 문자열로 id 참조 0건. 흡수처(이미 Vue 가 동일 마크업/onclick 동작을 보유): 등록 버튼/토글 버튼/상태 뱃지는 `JournalDayCard` / `JournalEntryItem` / `JournalChapterItem` / `JournalEntrySearchItem` / `JournalInterpretationItem`, 메타 sized 행은 `JournalDayMetaHeaderList`, `_comment_list_partial` 은 id `comment_list_partial` 자체 호출자 0건(별개의 id `comment_list` 모달은 `_comment_list_modal.ftlh` 가 보유, 본 정리 범위 밖). `_journal_tag_group_list_template` 은 `<#include>` / `{{>}}` / JS 참조 모두 0건이라 기존 시점부터 단순 dead. FTL include 제거 페이지: `journal_annual_dtl`, `journal_day_monthly/weekly/daily/cal/meta`, `journal_entry_search`, `journal_sbjct_reg_form`, 그리고 attachable 공용 `_comment_list_partial` 의 dead 정리 일관성을 위해 `board/notice/notice_regist_form` 의 dead include 도 동시 제거(저널 phase 범위 밖이지만 partial 삭제로 컴파일 깨짐 방지).
- **Vue 글로벌 `Message` 결의 통일(D)**: A-9 hotfix 가 드러낸 ESM 스코프 식별자 결의 race(`Cannot read properties of undefined (reading 'get')` first-render 시 가능)를 사전 차단하기 위해 공용 헬퍼 `static/vue/common/messageHelper.ts` 의 `resolveMessage(key, fallback?)` 를 도입했다. 결의 규칙: `window.Message` → `globalThis.Message` 우선 결의, `Message.get` 이 함수가 아니거나 throw 하면 `fallback ?? key` 반환(렌더 안전성 우선, 절대 throw 안 함). Vue 측 `Message.get(...)` 직호출 ~52건을 본 헬퍼 호출로 일괄 치환 — (1) template/computed 매 렌더 평가 4건(`JournalDayTagPanelApp` — `data()` 마운트 시점 1회 결의 후 캐시), (2) module top-level eval 7건(`journalEntryService` 의 `configs.contentLabel/emptyLabel` 4건 + `journalAnnualStateService` 의 `tagListConfigsCache` 3건), (3) `data()` 내 `t()` 헬퍼 9 + ModalBody computed 8건(annual 컴포넌트 일대), (4) `typeof Message !== "undefined"` 가드 6건(Aside 4 + `JournalDayList` + `JournalDayEntryTagListApp` 의 A-9 인라인 결의 함수도 헬퍼 위임으로 통일), (5) 이벤트 핸들러 안 `Swal.fire` 류 28+건(services 일대). API 사용은 두 가지: 단발 호출 `resolveMessage("...")` 또는 `data() { return { ... fooLabel: resolveMessage("...") } }` (마운트 시점 1회 결의 후 캐시). 호출 시그니처 보존 — 결의 결과는 변경 전 동작과 동일하며, 미정의 환경에서만 폴백이 다를 수 있다(이전: 미정의 시 ReferenceError 또는 `""`/`key`. 이후: 명시적 폴백 → `key` 반환이 기본).
- **Metronic Vue 데모 전환 — defer anchor**: 베이스 전환(`metronic_vue_v8.2.1_demo1/`) 은 잠재 종착지로 인지하되 즉시 진입은 보류한다(룰: convergence 우선, 동축 아닌 변경 묶음 금지, dual-path/coexistence 금지). 데모 스택은 Vue 3 + Vite + vue-router(`createWebHistory`, `base=/metronic8/vue/demo1/`) + Pinia + axios + vue-i18n + Element Plus, 단일 SPA `#app`, `assets/ts` 의 `MenuComponent.bootstrap()` 를 route 변경 시 `reinitializeComponents()` 로 재호출, JWT(`Authorization: Token ...`, `localStorage.id_token`) 가정. 현 시스템(Spring + FreeMarker per-page SSR + `_head.ftlh` 글로벌 적재 + 페이지별 `<script type="module" src="/vue/...">` ESM 진입 + 전역 `dF.*`/`cF.*` + 서버 messageMap 인라인 + tsc-only sass + form login + JWT filter + oauth2 + session IF_REQUIRED + remember-me) 과의 구조적 갭은 5개 축에서 동시 발생: 레이아웃(SPA 트리 vs FTL 셸), 라우팅(vue-router vs FTL/MVC), 인증(JWT/Token vs 세션+폼), i18n(vue-i18n 클라 카탈로그 vs 서버 인라인 messageMap), 빌드(Vite vs tsc-only). 부분 통합은 dual-path 가 강제되어 룰 위반. 진입 조건은 `시기` 가 아니라 `기능 상태` 4개(EC-1~EC-4) 가 동시 충족되는 시점으로 정의: EC-1 콘텐츠 영역 활성 `.hbs` partial 0(잔존은 호출 그래프상 명시 dead 만 — A-8/A-10 검증 기준: `{{>}}` 호출 0 + JS/TS 문자열 참조 0), EC-2 HBS/FTL 인라인 `onclick="dF.*"` / `onclick="cF.*"` 0건(`templates/` + `.hbs` grep 0), EC-3 페이지 = 단일 Vue root(현재처럼 한 페이지에 여러 ESM 진입이 흩어져 있지 않고 단일 셸 컴포넌트로 합쳐진 상태 — router-view 가 받을 prerequisite), EC-4 `dF.*` 가 Vue 서비스 단일 경로(`static/vue/feature/**/services/`) 로만 등록(잔존 `static/js/view/feature/**/*_module.js` 의 dF 부착 0). 부가 게이트(EC 와 별축): 그 SAVEPOINT 에서 `npm run build:ts` + `npm run check:encoding` 그린. EC 와 무관하게 **셸 phase 까지 살아있어도 무방한 자산** 3개(셸 phase 본 작업 범위): `cF.util/ajax/handlebars/format/validate` 공용 util(SPA 안에서도 노출 가능), `KTMenu.createInstances()` + Metronic v8.2.5 HTML 번들(`plugins.bundle.js` / `scripts.bundle.js`) (데모의 `MenuComponent` 모델로 일괄 이전이 셸 phase 본 작업), `_head.ftlh` 의 `window.Message` 서버 messageMap 인라인(셸 phase 안에서 i18n 재설계 결정). 진입 phase 진입 시 결정해야 할 sub-questions(키워드 anchor): ① 셸 흡수 범위(`layout_default` / `layout_with_aside` / `layout_without_sidebar` 모두 vs 일부), ② 라우팅(`createWebHistory` vs hash, Spring 정적 폴백 정책), ③ 인증(현 form+session 유지 vs JWT-localStorage 재설계 + CSRF 정책 — 현 `csrf().disable()` 정합 재검토), ④ i18n(서버 messageMap 인라인 유지 = JSON 카탈로그 export vs vue-i18n 단일 진실원천 이전), ⑤ 빌드(tsc-only 폐기 → Vite 도입; 산출물 위치·`/vue/...?releaseDate` 경로·`scripts/check_encoding.py` 룰 재정의 — SFC 안 한글 주석까지 검사 확장 필요), ⑥ 글로벌 `cF.*` / `dF.*` 처리(Pinia 흡수 vs 호환 shim 한시 — 룰의 dual-path 금지 와 충돌 안 하게 phase 안에서 종료 시점 명시), ⑦ Metronic KT* 처리(흩어진 `KTMenu.createInstances()` 호출을 데모 `MenuComponent` / `reinitializeComponents()` 모델로 일괄 이전). 시기 표현(예: "B/C phase 완료") 은 본문 anchor 에 직접 쓰지 않고 EC 충족이 보통 그 시점에 도달한다는 부가 사실로만 둔다. 향후 사용자가 "metronic vue 가자" 라고 명시하면 본 anchor 의 EC-1~EC-4 + sub-questions 7개를 곧장 plan 첫 단계로 꺼낸다.

### 저널 일자(journal_day) — 목록·부트스트랩

- monthly/weekly/daily 목록은 `journalDayListAppMount` 및 `JournalDay*ListApp` 진입으로 `#journal_day_list_div` 를 소유한다. **단일 부트 축**으로 수렴.
- `dF.JournalDay.refresh`: Vue 마운트된 monthly/weekly 에서는 `JournalDayVueApp.refresh()` 로 reload 단일화.

### 어사이드·주간·필터·검색 파라미터

- 검색 파라미터·필터 상태 **단일 원천**으로 수렴. DOM 정렬·HBS 주입 폴백은 제거 방향.

### 런타임·`dF.JournalDay`

- 레거시 상태 저장소 역할은 전용 모듈로 분리하고, 파사드 최소 API·`dF.JournalDay` 참조 축소를 지속한다.

### 인라인 `onclick`·레거시 호출

- 이벤트 브리지·데이터 속성으로 옮기고 구역별 직접 호출을 정리해 **단일 액션 진입**만 남긴다.

### 태그 UI·모달

- Vue 분할·HBS 폴백 제거 방향. **TEXT_CLASS_CD / EMOTION** 등은 DB 시드가 단일 진실(UI 임시 옵션 금지).

### Vue 컴포넌트 디렉터리

- `journal/day/components` 에 섞였던 entry/chapter/interpretation 조립 컴포넌트는 `feature/journal/entry|chapter|interpretation/components` 로 직접 이동했다. **UI/DOM/클래스 불변.**

### frontend SPA 패키지 구조 기준 (Vue·React)

- flat `src/views/`, `src/stores/`, `src/layouts/`, `src/router/` hybrid 는 제거됐다. import 축은 `@/app/`, `@/shared/`, `@/features/` 이다.
- `src/app/` — `router/`, `layouts/`, `pages/Error*.vue` 등 앱 shell.
- `src/shared/` — auth·config·theme·menu store, `ui/editor|tag`, 범용 `utils/`, `components/system/`.
- `src/features/{admin,journal,chat,board,calendar,user,attachable,auth}/` — 화면 + feature store(+ types) co-location. 백엔드 `feature/*` 축과 맞춘다.
- feature store는 Pinia 상태·API 조립까지만 담당한다. store가 Vue 컴포넌트나 DOM을 import하면 구조 위반이다.
- 스토어 HTTP는 `@/shared/api/client` 로 수렴한다. 백엔드 `AjaxResponse` 계약(`rslt`·`message`·`rsltObj`·`rsltList`)을 `AjaxResponse<T>`/`PageResult<T>` 로 타입화하고, 저수준 `api{Get,Post,Put,Patch,Delete}`(throw 안 함 — soft-fail·raw 소비용) + 언랩 `unwrap{Obj,List,Ok,Page}`/`assertOk`(!rslt면 서버 메시지 우선 throw) + 편의 `get{Obj,List,Page}` 를 제공한다. 새 스토어·기존 스토어 수정 시 직접 `axios` 대신 이 계층을 쓴다. client가 undefined config 를 생략해 자연스러운 axios 호출을 유지하므로 기존 계약·테스트는 불변이다. (admin·calendar·user CRUD 스토어 이관 완료; 나머지는 touch 시 기회적 채택.)
- `src/styles/` 는 앱 전역 스타일 경계다.
- `src/platform/metronic/` 는 UI 플랫폼 킷(Metronic) 경계다. npm vendor·제품 도메인이 아닌 **UI platform 층**으로 분류한다. `frontend-vue`·`frontend-react` 공통 SSOT.
- `src` top-level 책임: `app/`(shell), `shared/`(횡단 플랫폼), `features/`(제품), `platform/`(UI 킷), `styles/`(앱 스타일).
- `metronic_vue_v8.2.1_demo1/` 은 Metronic 원본 참조·업그레이드 diff용 외부 경계(앱 import 축 아님).

### journal Vue 패키지 기준

- `features/journal/**` 는 Java `feature/journal/**` 패키지 경계를 따른다. `day`, `entry`, `chapter`, `interpretation`, `todo`, `annual`, `thread`, `shared` 를 기준으로 둔다.
- 횡단 store(`journal.ts`, `journalModal.ts`, `journalAside.ts` 등)는 `features/journal/stores/` 에 둔다.
- `daily`, `weekly`, `monthly`, `calendar`, `meta` 는 독립 feature가 아니라 `journal.day` 의 view mode/presentation 이다. 화면 파일은 `features/journal/day/` 아래에 둔다.
- `features/journal/day/components` 는 day aggregate 표시용 컴포넌트만 둔다. `JournalEntryItem`, `JournalChapterItem`, `JournalInterpretationItem` 처럼 다른 journal feature의 항목 컴포넌트는 각 feature 하위에 둔다.
- 여러 journal feature가 함께 쓰는 context menu, tag profile, comment/related modal 은 `features/journal/shared/**` 에 둔다.
- modal 위치도 대상 도메인을 따른다. 예: day 등록/상세/meta/tag 상세는 `day/modals`, entry 등록은 `entry/modals`, chapter 등록은 `chapter/modals`, todo 등록은 `todo/modals`.

### Metronic platform 경계 (UI 킷 층)

분류: Metronic은 **외부 npm vendor**도 **DreamDiary 제품 도메인**(`app`/`shared`/`features`)도 아니다. 앱 부트스트랩·전역 SCSS·layout 런타임에 깊게 붙은 **UI platform kit** 으로 본다.

| 층 | 경로 | 역할 |
|---|---|---|
| 제품 | `app/`, `shared/`, `features/` | DreamDiary 라우트·상태·도메인 UI |
| 통합 | `app/layouts/**` | Metronic DOM/class를 DreamDiary 방식으로 소유·감쌈 |
| UI 킷 | `platform/metronic/**` | Metronic 원본(runtime, assets, demo 잔재) |
| import 축 | `@metronic` alias | 물리 경로 `src/platform/metronic` — 앱 코드에 물리 경로 하드코딩 금지 |

`frontend-vue`·`frontend-react` 공통:
- **물리 경로 SSOT**: `src/platform/metronic/`
- **alias SSOT**: `@metronic` → 위 경로 (`vite.config`·`tsconfig` paths)
- **내부 subtree**: Vue(`core/` 등)와 React(`layout/`, `partials/` 등)는 킷·스타터가 달라 **1:1 동일할 필요 없음**. 맞출 것은 층·alias·편집 정책.

물리 경로 이전 현황:
- Vue: `src/vendor/metronic` → `src/platform/metronic` (✓ 완료)
- React: `src/_metronic` → `src/platform/metronic` (✓ 완료)

- **Metronic asset**: CSS/SCSS, 폰트, 이미지, 아이콘, 데모 미디어 등 정적 자산. 예: `src/platform/metronic/assets/**`, `public/media/**`.
- **Metronic runtime/core**: 앱이 직접 import하는 helper/plugin/service. 예: `@metronic/core/services/ApiService`, `@metronic/core/plugins/keenthemes`, `@metronic/core/helpers/assets`. public repo에서는 Metronic 원본 재배포 이슈로 git 미추적; **로컬 킷 복원 절차**로 채운다.
- **Metronic demo source**: 원본 스타터 샘플 화면·컴포넌트. 예: `platform/metronic/components/**`, `views/crafted/**`, `LayoutBuilder.vue`, 데모용 drawer/search/toolbar/modal. 제품에서 import하지 않으면 제거.
- **앱 소유 컴포넌트**: Metronic class/icon/asset을 쓰더라도 DreamDiary 라우트·레이아웃·기능에서 import하는 Vue/React 컴포넌트는 `src/app/**`, `src/shared/**`, `src/features/**` 소유.
- 예외 판단: `app/layouts/default/components/modals/Modals.vue` 처럼 Metronic demo modal을 조립하는 파일은 demo source. 제품에서 필요해지면 `shared` 또는 `app` 으로 승격 후 import 경로를 앱 소유 컴포넌트에 맞춘 뒤 커밋. 쓰지 않으면 제거.
- **편집 원칙**: `platform/metronic` 자체를 앱 루트로 만들지 않는다. 킷 내부 링크 일괄 수정은 피하고 `app/layouts` adapter에서 감쌈. 장기적으로 demo source(`components/**` 등)는 삭제 대상.
- **추적 원칙**: 추적되는 앱 코드가 import하는 파일은 ignored 로 두지 않는다. ignored 킷 파일을 import해야 하면 앱 소유 코드로 승격하거나 명시적 **킷 복원 절차**를 문서화한다.
- public repo 원칙: Metronic 원본 소스·SCSS·폰트·이미지·데모 미디어는 git에 올리지 않는다. 필요한 경우 라이선스를 보유한 개발자가 로컬 **킷 복원 절차**로 채운다.

### 검증

- `./gradlew buildFrontend` (또는 PATH `npm` 있을 때 `npm run build`). 브라우저 회귀: monthly/weekly·필터·주간 네비·태그·모달 등.

---

## 관리·공통 플랫폼 — Vue·URL·i18n

### UI 규약

- 화면 변경은 **명시 요청** 없으면 하지 않는다. 마이그레이션은 동작·마크업·클래스·플로우 보존.

### Vue 정적 리소스

- `static/vue/feature` 중심으로 경로 통일(예: admin/chat → `feature/admin`, `feature/chat`). 템플릿 스크립트 URL `/vue/feature/...` 정합.
- Vue 프로덕션 빌드의 `/vue-app/assets/**`는 내용 해시 파일명을 사용하며 `public, max-age=31536000, immutable` 브라우저 캐시를 적용한다. SPA 진입점과 fallback `index.html`은 이 장기 캐시 경계에 포함하지 않는다.
- 서버는 1KB 이상의 JS·CSS·JSON·HTML·XML·SVG·일반 텍스트 응답을 압축한다. 이미지·폰트처럼 자체 압축된 바이너리는 서버 압축 대상에 포함하지 않는다.

### i18n 카탈로그

- `GET /i18n/{locale}.json` 단일 축, 비인증 접근 등 프록시 규칙 정합.

### RESTful·URL

- 태그·사용자·게시판·권한 등 API 스타일은 모듈마다 동일 원칙(리소스 중심, `.do` 정리 등). 세부 문자열은 코드·컨트롤러를 본다.

### Ajax 오류 처리

- 공통 실패 핸들러에서 XHR 메시지 노출 방식 정리.

### 페이지네이션·관리 UX

- 어드민·코드 등 페이지 번호 파서·FTL 기본값 **선행 순위** 규칙 정합.

### 게시판·코드·메뉴·공지·권한·사용자·로그

- 보드/post Vue, 코드 관리, 메뉴 관리, 공지·권한·사용자, 운영 로그 등은 **저널과 동형**으로 브리지 축소·컴포넌트화·단일 경로 수렴을 적용했다. DB 시드 순서 이슈는 **DB가 단일 진실**.

### 예약(enum)·사이트

- 구조적 예약 키는 enum 등으로 명시. 메뉴 라벨·캐시 무효화 정책은 운영 기대에 맞게 정리.

### 릴리즈 이력(`release_info`)

- 배포 단위 변경을 구조적으로 남긴다. 예: `SERVER_START`(매 기동), `DEPLOY`(릴리즈 식별 키 변경 시만). 초기화기에서 기록 실패가 부팅 전체를 막지 않게 예외 처리. 조회 API 예: `GET /cmm/get-release-history.do?size=20`.

### 메뉴 컬럼 하드컷 런북

- `menu` 테이블 컬럼명 하드컷·코드그룹 제거 등 **운영 DB 절차**는 별도 긴 런북이었으나, 본 저장소에서는 **실제 MariaDB 마이그레이션 스크립트·커밋 메시지**를 기준으로 검증한다(경로 고정 파일 없음).

### 검증

- `npm run build:ts` 및 화면별 회귀.

---

## 저널 일자(journal_day) 마이그레이션 — 문서 인덱스

- **도메인 의도**: `DESIGN_NOTES.md`
- **철학·규약**: `CLAUDE.md`
- **기술 롤업**: 아래 절.

---

## 저널 일자(journal_day) 마이그레이션 — 기술 변경 롤업

**규약·철학**은 `CLAUDE.md` 를 본다(중복 서술 생략).

### 1. 2026-05-07 — 모달·메타 페이지 Vue 이전

| 기록 | 한 줄 요약 |
|------|------------|
| 상세 모달 | HBS 제거 → `JournalDayDetailModalApp`, teleport, `JournalDayDetailVueApp` 큐 패턴 |
| 등록/수정 모달 | HBS 제거 → `JournalDayRegModalApp`, 플러그인·폼 서비스 브리지 |
| 메타 조회 모달 | HBS 제거 → `JournalDayMetaModalApp` / `JournalDayMetaVueApp` |
| 메타 페이지 설정 스트립 | `JournalDayMetaPageApp`, FTL/HBS 정리 |
| 검색 파라미터 SSOT | `getSharedSearchParams()` 등 접근 경로 단일화 |

### 2. 2026-05-08 — 검색·필터·폼·CRUD (Phase 1~6)

| Phase | 한 줄 요약 |
|-------|------------|
| 1 | `JournalDayListApp` 검색 파라미터 Vue reactive SSOT |
| 2 | CRUD·컨텍스트 메뉴 → Vue 소유, 레거시 `CrudService` 직접 호출 제거 |
| 3 | 등록 폼 TinyMCE/Tagify/datepicker·`regAjax` Vue 소유 |
| 4 | 이중 쓰기 제거, 레거시 get/patch → Vue SSOT 프록시 |
| 5 | 필터 핸들러 5종 Vue·`JournalDayVueApp` 노출 |
| 6 | 외부 호출자 `JournalDayVueApp` 직접 호출, 레거시 SearchStateService 축소 |

### 3. 2026-05-09 — Phase 9 ~ 17

| 구간 | 한 줄 요약 |
|------|------------|
| 9 | `journalDayUiBridgeService` 에서 `dF` 제거, URL·검색 SSOT 직결 |
| 10 | Vue에서 `JournalDayPageStateService` / `ViewService` 제거 |
| 11 | 레거시 데드코드·`runtime_service.refresh` 단순화 |
| 12 | aside/tag `getViewType()` 제거 → Vue SSOT |
| 13 | `JournalDayPageStateService` 완전 제거 |
| 14 | `JournalDayViewService` 일부 삭제·`.js` 동기화 |
| 15 | `JournalDayViewService` 삭제, `navigateToWeekDay` 브리지 |
| 16 | `refresh()` 외부 호출 제거·런타임 정리 |
| 17 | `JournalDayBootstrapService` 삭제 → `bootstrapDfJournalDayShell` |

### 4. 2026-05-09 — 소규모 슬라이스

- 태그 Vue 브리지 실패 시 침묵 제거 → DOM/`Swal`/`console`.
- 태그/메타 URL `yy` 폴백 제거: Vue SSOT만.
- 주간 네비 DOM 폴백 제거: 브리지 실패 시 경고·`console.error`.
- ListApp ↔ Aside 주간 네비: `syncAsideWeekNavigator` 직접.
- Aside `init` 순서: `initJournalDayAsideShell` 후 `JournalDayAside.init`.
- 엔트리 태그: `listEntryTagAjax` 제거 등 하드컷.
- `journalDayTagService` 브리지: `dF.JournalDayTag` 단일 위임.
- 목록 뷰 bootstrap: `journalDayListAppMount` 동기 구간 단일 호출.
- 룰: 비정상 감추 금지·메인 중간 깨짐 허용·새 폴백 금지 → `CLAUDE.md` 반영.

### 5. 목록 진입 3분할 + `journalDayListAppMount`

| 진입 모듈 | 역할 |
|-----------|------|
| `JournalDayMonthlyListApp.ts` | `mountJournalDayListApp("MONTHLY")` 만 호출 |
| `JournalDayWeeklyListApp.ts` | `await mountJournalDayListApp("WEEKLY")` 후 주간 전용 셸 |
| `JournalDayDailyListApp.ts` | `await mountJournalDayListApp("DAILY")` 후 일간 전용 셸 |
| `journalDayListAppMount.ts` | Vue·브리지·데이터 로드 SSOT(단일 구현) |

레거시 `journal_day_weekly.ts` / `journal_day_daily.ts` 의 `Page` 및 동명 `.js` 는 제거했다.

### 6. 일간 리소스 이름 (`journal_day_daily`)

| 항목 | 변경 |
|------|------|
| FTL | `journal_day_view.ftlh` → `journal_day_daily.ftlh` |
| 일간 진입 | `JournalDayDailyListApp.ts` — 레거시 `journal_day_daily.ts` / `Page` 제거 후 통합 |
| Spring 뷰 | `JournalDayPageController` → `…/journal_day_daily` |
| P3~P4 | 탭 `changeView` → `registerJournalDayViewService.js` + `journalDayUiBridgeService`. 런타임은 `journal_day_runtime_service.js` side-effect import. FTL에서 classic 서비스 스크립트 줄 제거. |

### 7. 운영 런북(메뉴 하드컷)

- 메뉴 DB 하드컷 런북은 **저널 일자 마이그레이션과 별개** 운영 절차로, 본 롤업에 포함하지 않음. 스크립트는 저장소 `schema`/마이그레이션을 본다.

---

## 2026-05-17 frontend-vue 마이그레이션 지시 누락 정리

이번 대화에서 나온 요구는 "화면을 Vue 파일로 만든다"가 아니라 **legacy templates/static 동작을 `app/frontend-vue`의 단일 앱 경계로 흡수한다**는 의미다. 중간 단계가 깨지는 것은 허용하지만, 완료라고 말하려면 아래 항목의 legacy 동등성을 검수해야 한다.

| 범위 | 결정/기록 |
|------|-----------|
| Metronic platform 경계 | `platform/metronic` 을 UI platform kit 층으로 둔다(제품 도메인·npm vendor 아님). 킷 자체를 앱 루트로 만들지 않고 `app/layouts` adapter에서 감싼다. import는 `@metronic` alias. 장기적으로 demo source(`platform/metronic/components/**` 등)는 삭제 대상. 물리 이동: Vue `vendor/metronic` → `platform/metronic` (✓). React `_metronic` → `platform/metronic` (✓). |
| 기본 레이아웃명 | `layout/default-layout`은 의미 중복이므로 `layouts/default`로 둔다. |
| 첫 화면 메뉴 | 대시보드가 placeholder여도 기본 메뉴/사이드바가 있어야 한다. 이동 수단 없는 빈 화면은 마이그레이션 완료 상태가 아니다. |
| 사용자/관리자 메뉴 | 메뉴는 1차원 하드코딩이 아니라 `GET /api/menus?mode=USER|MNGR` + `subMenuList` depth 기반이어야 한다. fallback 메뉴는 서버 실패 시 보조 수단으로만 둔다. |
| 관리자 화면 | boardGroup, code, menu, users, logs, stats_user, auth-policy는 `/admin/**` Vue route로 들어온다. 각 화면은 legacy 기능 단위로 재검수한다. |
| 인증 결과 | `verify_success.ftlh`, `verify_failure.ftlh`는 `/auth/verify-result` 단일 Vue 화면으로 흡수한다. |
| attachable | 댓글/이력/관련글/태그/파일 등은 하나씩 Vue modal/store로 흡수하고 FTLH owner를 제거한다. |
| `static/vue/global` | 공통 전역은 `src/stores`, `src/utils`, `src/services`, `src/styles`로 재배치한다. 임시 참조가 남으면 migration spec에 제거 기준을 남긴다. |
| 폰트 | legacy `font.css`를 `/css/font.css`로 로드하고 `/font/**` 파일은 Spring Boot static 경로를 사용한다. Vite dev server는 `/css`, `/font` proxy를 둔다. |
| 저널 태그클라우드 | day/diary/dream tag row를 Vue에서 표시한다. "1개짜리 태그 숨김"과 "해당년도 태그 다 보기" 기능은 제거 요구에 따라 복원하지 않는다. |
| 태그 클릭 | 태그 클릭은 즉시 검색이 아니다. `TagContextMenu`를 열고, 검색 액션에서 일자 태그는 상세 모달, 일기/꿈 태그는 새 창 검색으로 간다. |
| 엔트리 검색 새 창 | `/vue-app/journal/entry/search`는 legacy `journal_entry_search.ftlh`의 replacement다. 새 창이므로 메뉴/aside 없는 `SystemLayout` auth route로 둔다. 현재 구현은 목록/태그/키워드 조회와 결과 전체/개별 복사를 포함하며, export/sort/고급 다중 입력은 남은 검수 대상이다. |

문서 위치:
- 공통 통합 기준: `docs/migration/common/component-spec.md`
- 저널 태그/검색 흐름: `docs/migration/journal/component-spec.md`, `interaction-spec.md`, `screen-spec.md`
- 제품 동작 기준: `docs/JOURNAL_SCREEN_BEHAVIOR_SPEC.md`

## 사용자별 개인 파일 보관함

- 웹에서 `내 설정 → 개인 보관함`(`/vue-app/my/files`)을 연다. 로그인 계정마다 파일 목록·업로드·다운로드가 분리된다. 다른 계정이나 비로그인 상태에서는 다운로드 주소를 알아도 원래 사용자의 파일을 받을 수 없다.
- 앱에서는 `나 → 개인 보관함`을 연다. 같은 서버·계정의 목록을 사용하며 시스템 파일 선택 업로드와 저장 폴더 선택 다운로드를 제공한다. `expo-document-picker`·`expo-file-system`이 포함된 새 APK를 빌드·설치해야 한다. 전송 중 취소·화면 종료·서버/계정 변경 시 앱 임시 파일을 정리한다.
- `app.personal-files.root-dir` 또는 환경 변수 `PERSONAL_FILES_ROOT`로 저장 루트를 설정한다. 기본은 서버 실행 작업 디렉터리의 `files/personal`이다. 이 경로를 `static`, `files/contents`, `files/upfiles` 같은 HTTP 리소스 경로 아래에 두거나 프록시의 공개 파일 경로에 연결하지 않는다.
- 최초 목록 조회·업로드 시 `{저장 루트}/{사용자 영속 ID}/`를 만든다. 화면의 `서버의 내 폴더 번호`가 이 하위 폴더명이다. 해당 폴더 바로 아래로 파일을 복사한 뒤 목록을 새로고침하면 DB 등록·앱 재시작 없이 다운로드할 수 있다. 서버에서 큰 파일을 복사할 때는 `.upload-`로 시작하는 임시 이름으로 복사를 끝낸 뒤 최종 파일명으로 바꿔 게시한다.
- 휴대폰 브라우저에서 파일을 선택해 업로드하면 같은 폴더에 저장된다. 파일 하나씩 전송하며 서버 multipart 요청 한도는 현재 500MB다(파일과 multipart 메타데이터 합계). 같은 이름은 409로 거부하므로 이름을 바꿔 올린다. 실패한 전송은 임시 파일을 정리하고, 응답 유실은 목록에서 등록 여부를 확인한 뒤 다시 선택한다.
- 숨김·임시 파일·하위 폴더·심볼릭 링크는 다운로드 대상에 포함하지 않는다. 인증 토큰이나 소유자 ID를 다운로드 query에 넣지 않으며 요청한 파일명은 본인 폴더 안에서만 해석한다. 업로드는 쿠키 인증에 더해 `X-Requested-With: XMLHttpRequest`를 요구한다.
- 보관함은 기존 첨부파일 DB·공개 GitHub APK 릴리스와 별개의 서버 로컬 저장소다. 파일 종류를 실행·미리보기하지 않고 첨부 파일로 스트리밍한다. 기존 공개 릴리스의 삭제·비공개 전환은 이 기능 신설에 포함되지 않는다.
