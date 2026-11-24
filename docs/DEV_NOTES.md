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
