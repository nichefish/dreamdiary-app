# DreamDiary 프로젝트 특약

## 1. 적용 범위와 정본

이 문서는 [AGENTS.md](../AGENTS.md)의 공통 원칙을 DreamDiary에 적용하는 프로젝트 계약이다. 프로젝트 진입·컨텍스트 복구·새 변경 묶음 시작 시 전문을 읽고, 변경 전 관련 정본의 본문과 실제 구현·호출자를 확인한다.

- 공통 원칙과 진입 지시: `AGENTS.md`. `CLAUDE.md`·`.cursor/rules/cursor.mdc`는 같은 내용의 사본이다. 갱신 시 `python scripts/sync_agent_rules.py`, 동기화 검증은 `python scripts/check_agent_rules_sync.py`를 사용한다.
- 프로젝트별 승인·실행·SAVEPOINT·데이터 보존·도구 명령: 이 문서.
- 화면·인터랙션·컴포넌트의 합의된 동작 계약: `docs/migration/**`의 해당 spec. 도메인별 설계·API 계약은 `docs/spec/**`와 해당 기능 문서를 실제로 읽고 적용한다.
- `docs/DEV_NOTES.md`는 구조·개발 절차의 참고 문서다. 현재 적용 범위와 시점이 다른 마이그레이션 기록을 현재 계약으로 채택하지 않는다. 권위 있는 문서와 구현이 충돌하면 해당 작업을 멈추고 근거와 결정을 보고한다.
- 현재 웹 UI의 기준은 Vue 구현과 대응 spec이다. `legacy/` 소스는 존재하지 않는다. 보관 소스·Git 이력은 조사 근거로 사용하며, 현재 UI 계약을 바꾸는 근거로 자동 승격하지 않는다.
- 규칙 문서는 현재 합의된 계약을 기술한다. 구현에서 관측한 사실·실험·미확정 제안과 계약을 구별하고, 제안은 `docs/ideas/` 하위의 기능별 아이디어 노트에 둔다.

## 2. 확인된 기술 구성과 책임 경계

아래 구성·명령의 현재 값은 저장소 파일로 확인하며, 버전 변경은 관련 설정과 검증을 함께 정합한다.

| 영역 | 확인 경로 | 현재 구성 |
|---|---|---|
| 백엔드 | `build.gradle`, `app/backend/src/main/java` | Java 17·Spring Boot 2.7.18 |
| 웹 UI | `app/frontend-vue`, `build.gradle` | Vue SPA·TypeScript·Vite, Gradle Node 20.11.1 |
| DB 변경 | `config/application.yml`, `app/backend/src/main/resources/schema` | MariaDB·Flyway 마이그레이션 파일, 적용 시점은 사용자 통제 |

- 원천 데이터의 의미·공통 규칙은 소유한 서버·데이터 경로에서 확정한다. 프론트는 서버가 내려준 확정 상태를 표시·전송하는 역할에 집중한다.
- 핵심 분기와 예외 상황은 실행 경로와 원인을 확인할 수 있도록 로그로 남긴다.
- Java 주석은 Javadoc, TypeScript·JavaScript 주석은 JSDoc 기준을 따른다. 주석 유실·축약·의미 훼손·인코딩 손상은 변경 묶음의 실패로 취급한다.

## 3. 사전 승인과 실행 자율성

공통 원칙 3절의 변경 범위와 5절의 작업 통제에 적용한다.

- 변경 묶음의 첫 수정 전에 확인한 사실·원인 확정 여부·구체적인 수정안·영향 범위·트레이드오프·검증 방법을 요약하고 명시적 진행 승인을 받는다.
- 승인된 범위의 통상적인 편집·호출자 정합·테스트 작성·검증과 그 과정에서 생긴 국소 오류 수정은 반복 승인 없이 완료한다. 승인한 목적·관측 가능 동작·정본·구조 계약을 바꾸는 결정은 이 실행 권한에 포함되지 않는다.
- UI 레이아웃·스타일·컴포넌트 구조·사용자 조작 흐름, 전체 재조회·부분 교체 폐기·상태 초기화·스크롤 컨테이너·캐시 무효화·API 호출량 등 사용감·성능·상태·데이터 흐름에 영향을 주는 변경은 장단점·대안과 함께 별도 승인받는다.
- 테스트·빌드 실패 시 기준선·실행 환경·이번 변경의 영향을 먼저 구별한다. 승인 범위 안의 통상 오류는 원인을 확인한 뒤 수정·재검증한다. 새 설계 결정·범위 변경·데이터 손실 위험·규칙 충돌이나 다른 세션의 변경을 수정·되돌려야 하는 상황이면 영향을 받는 작업을 멈추고 결정받는다.
- 중요한 기준 부재·원인 미확정·외부 실무 근거 부족을 임의의 설계·우회 구현으로 메우지 않는다. 허용된 조사와 독립 작업은 계속할 수 있다.
- 로컬 적재는 10절의 정형 실행 승인 범위를 따른다.

## 4. spec과 문서의 역할

- spec은 현재 합의된 화면·동작·인터랙션·컴포넌트 계약과 구현 현황을 함께 기술한다. 정상 구현은 반증 가능한 계약의 증거이며, 실험적 잔재·버그·폐기 예정 동작·미채택 기능·외부 보장이 불필요한 구현 세부는 맥락을 확인한다.
- 계약 내부에서만 구현 완료(✓)·부분 구현(⚠)·미구현(❌)을 표시한다. ❌는 합의된 계약의 구현 누락을 뜻한다. 계약 외부의 아이디어·후보 기능에는 구현 상태를 붙이거나 spec·주석에 등재하지 않는다.
- 관련 spec 본문을 실제로 열고, 해당 계약이 없으면 추가하고 현실과 달라지면 갱신한다. 현실과 일치하면 확인한 항목과 근거를 붙여 `spec 갱신 불필요 — 이유: ...`를 보고한다. 변경 타입만으로 갱신 여부를 판단하지 않는다.
- 합의된 계약의 누락 기능은 spec에 먼저 기록한 뒤 구현한다. 관련 spec·주석·검증·작업 기록은 같은 변경 의도의 SAVEPOINT에 포함한다.
- 주석·spec은 현재 구조·흐름·제약을 긍정문으로 직접 기술한다. 보안 경계·수정 불가 필드·지원 카디널리티·금지된 사이드이펙트 등 금지 자체가 계약인 경우에는 부정문을 사용한다. 설계 역사와 폐기 사유는 Git 또는 사용자가 승인한 ADR·마이그레이션 실행 기록에 둔다.
- 같은 주제·마이그레이션은 기존 문서에서 관리하며, 필요하면 Phase 섹션을 사용한다. 기존 phase 문서의 일괄 통합은 별도 합의한 범위에서 수행한다.

| 변경 대상 | 실제로 확인할 spec |
|---|---|
| 저널 화면 | `docs/migration/journal/screen-spec.md` |
| 저널 인터랙션 | `docs/migration/journal/interaction-spec.md` |
| 저널 전용 컴포넌트 | `docs/migration/journal/component-spec.md` |
| Prospective 화면 | `docs/migration/prospective/screen-spec.md` |
| Prospective 인터랙션 | `docs/migration/prospective/interaction-spec.md` |
| Prospective 전용 컴포넌트 | `docs/migration/prospective/component-spec.md` |
| 공통 컴포넌트·인터랙션 | `docs/migration/common/component-spec.md`, `docs/migration/common/interaction-spec.md` |
| 인증·관리·게시판·모바일 | `docs/migration/auth/screen-spec.md`, `docs/migration/admin/screen-spec.md`, `docs/migration/board/screen-spec.md`, `docs/migration/mobile/screen-spec.md`의 관련 본문 |

## 5. UTF-8과 한글 보존

- 텍스트는 UTF-8(BOM 없음)으로 읽고 쓴다. 한글이 있는 `.vue`·`.ts`·`.java`·`.md`·`.xml`·`.properties`·템플릿 등은 인코딩을 명시하고 기존 문자열을 보존한다.
- PowerShell 읽기: `[System.IO.File]::ReadAllText($f, (New-Object System.Text.UTF8Encoding $false))`. 쓰기: `[System.IO.File]::WriteAllText($f, $text, (New-Object System.Text.UTF8Encoding $false))`.
- 시스템 기본 인코딩(cp949 등)에 의존하는 편집 도구를 사용하지 않는다. 콘솔이 깨져 보이면 수정 전에 UTF-8로 다시 확인한다.
- 편집 전후 표시 문자열과 최종 `git diff`에서 헤더·기존 한글·주석을 육안 대조한다. 한글이 ASCII `?`로 치환된 손상은 인코딩 게이트만으로 검출되지 않는다.
- 인코딩 게이트는 `python scripts/check_encoding.py`이며, Windows에서는 `py -3 scripts/check_encoding.py`도 사용한다. 게이트 실패 또는 한글·주석 손상은 해당 변경 묶음 전체를 실패로 취급한다. 영향받는 편집을 멈추고 범위를 보고하며, 부분 납품·부분 커밋이나 원문 확인 없는 전역 치환 복구로 넘기지 않는다.
- `scripts/`에 파일 자동 수정 도구를 새로 추가하지 않는다. 규칙 사본 갱신은 기존 `scripts/sync_agent_rules.py`의 정해진 복사 경로를 사용한다.

## 6. UI와 구조 수렴

- 화면·인터랙션 변경은 3절의 승인 범위를 따른다. 리팩터링은 DOM 구조·CSS 클래스·레이아웃·상태·조작 흐름을 보존한다.
- 특정 픽셀·문구·간격 문제가 제기되면 관련 컴포넌트 단위로 현재 구현과 spec을 대조해 차이 목록을 만들고, 승인받은 범위에서 정합한다. 의미가 불명확하면 질문한다. 사용자에게 차이를 하나씩 찾아내게 하는 방식으로 검수를 대신하지 않는다.
- 구조 전환은 coexistence보다 convergence를 우선한다. 공통 entry·state·rendering 축으로 재배치하고, 재배치가 끝난 경로는 제거해 단일 진입·상태·렌더 경로를 남긴다.
- 명시적 승인 없이 dual-path·fallback·bridge·feature flag·safe rollback을 도입하지 않는다. 임시 구조는 필요성·유지 비용·제거 조건을 확인하고 승인받는다. 오류·기준 부재·미구현을 정상처럼 보이게 만드는 우회 경로는 금지한다.
- 개인 프로젝트의 구조 마이그레이션 중에는 메인 배포 브랜치의 중간 커밋에서도 기능 미가동·페이지 오류를 허용한다. 중간 가동성을 유지하기 위한 추가 호환 경로를 만들지 않는다. 최종 수렴 후 올바른 단일 경로와 SAVEPOINT의 빌드·인코딩·호출 그래프 정합성을 확보한다.
- 중간 기능 가동성 허용은 실제 데이터 훼손·임의 삭제·권한 없는 배포·DB 적용의 승인을 뜻하지 않는다. 데이터 흐름·보존 조건을 바꾸는 결정은 3절과 7절의 승인 경계를 따른다.

## 7. DB·외부 소스·개인 정보

### DB 스키마

- 테이블·컬럼·인덱스·제약조건 변경은 `app/backend/src/main/resources/schema/migration/mariadb/`에 `V{version}__{description}.sql` 파일로 작성한다. 예: `V0.28.1__add_column_journal_entry_mood.sql`. 채팅·문서에 실행 SQL만 적는 것으로 대체하지 않는다.
- 버전은 `config/application.yml`의 `spring.flyway.target` 이후 순번과 기존 마이그레이션 파일을 확인해 정한다. 마스터 스키마 `app/backend/src/main/resources/schema/full/mariadb/schema-*.sql`도 동기화한다.
- Flyway 자동 실행은 1.0 전까지 비활성화 상태다(`FlywayRunner`의 `@Component` 주석처리). SQL 작성과 실제 DB 적용은 구별하며, 적용 시점은 사용자가 수동 통제한다.

### 외부 소스

- `vendor/` 하위 전체는 외부 소스다. 원인 조사·참조를 위한 읽기·검색만 허용한다. 수정·삭제·이동·재작성·일괄 포맷·자동 수정·코드 생성 대상에서 제외한다.
- vendor 변경이 필요해 보이면 설정·래퍼·상위 소스 등 외부 원본을 보존하는 대안을 제시한다.

### 개인정보와 fixture

- 테스트·spec 예시·시드·fixture·데모·주석·커밋 메시지에 실제 인물명·호칭·대화 인용·저널 스니펫·본인 기록에서 유래한 문구를 넣지 않는다. 프로덕션 로그·실제 DB·개인 저널·채팅/RAG 개발 메모를 테스트 데이터 정본으로 쓰지 않는다.
- 가상 fixture만 사용한다. `FIXTURE_*` 상수로 고정하고 헬퍼가 재사용한다. 대상은 `**/test/**`, `**/*Test.java`, `**/*.spec.ts`, `**/*.test.ts`, `docs/spec/**`, `docs/migration/**`의 예시와 샘플·시드·fixture 헬퍼다.
- 기존 개인 문자열을 발견하면 새 작업에 유지·확장하지 않고 별도 정리 범위로 보고한다. 테스트·spec·예시가 포함된 커밋·push 직전 저장소 검색과 diff로 유출 여부를 확인한다. 원격 유출은 히스토리 정리가 필요한 사고로 취급하고 임의 rewrite로 처리하지 않는다.

## 8. 검증과 SAVEPOINT

- SAVEPOINT는 사용자의 커밋 시점이다. 사용자가 요청해 에이전트가 커밋하는 경우도 같은 경계로 취급한다. 한 phase 또는 sub-phase의 정합과 검증을 완료하면 멈추고, 커밋과 다음 변경 묶음의 명시적 진행 지시를 기다린다.
- 큰 변경은 착수 전 sub-SAVEPOINT 분할안과 각 안의 규모·회복 비용을 설명하고 결정받는다. 진입한 sub-phase는 승인 범위까지 완료한다. 다음 phase를 임의로 끼워 넣지 않는다.
- 각 SAVEPOINT는 외부 호출자·타입·링킹이 연결돼 있어야 한다. 프론트 빌드와 인코딩 필수 게이트를 통과하고, 관련 문서·참조·최종 diff를 확인한다. 중간 페이지 가동성 허용과 빌드·호출 그래프 정합성은 구별한다.
- 검증은 변경 위험에 비례해 직접 영향받는 것부터 선택한다. 핵심 업무 규칙·재현 가능한 버그는 실패 사례를 먼저 고정한다. 전체 회귀는 요청 또는 넓은 영향 범위가 있을 때 수행한다.
- 실패 원인 조사·통상 수정의 자율성과 중단 경계는 3절을 따른다. 검증 실패 원인을 확인하지 않은 반복 실행, 무관한 변경 수정, 요청 밖 검증 도구 제작은 금지한다.

| 목적 | 명령·확인 경로 |
|---|---|
| Vue 타입 검사·프로덕션 빌드 | `./gradlew buildFrontend` (Windows: `.\gradlew.bat buildFrontend`) |
| 프론트 의존성 설치 | `./gradlew npmInstall` |
| 프론트 테스트 | `./gradlew testFrontend` |
| 기타 npm 스크립트 | `./gradlew npm_run_<script>` — 하이픈은 camelCase (`type-check` → `npm_run_type_check`) |
| 인코딩 | `python scripts/check_encoding.py` / `py -3 scripts/check_encoding.py` |
| 규칙 사본 동기화·검사 | `python scripts/sync_agent_rules.py` / `python scripts/check_agent_rules_sync.py` |
| 최종 공백·stage 검사 | `git diff --check`, `git diff --cached --check` |

- Gradle Node는 `node.version = '20.11.1'`, `nodeProjectDir = app/frontend-vue`이며, `buildFrontend`는 `npmInstall`에 의존해 `npm run build`를 실행한다. PATH에 npm이 없어도 이 경로를 먼저 시도한다. `gradlew` 자체가 `JAVA_HOME` 등으로 실패한 경우에는 실제 환경 한계와 미검증 범위를 보고한다.

## 9. 커밋과 공동 소유

- 커밋은 사용자 요청으로 수행하며 제목·본문 설명은 한글로 작성한다. Conventional Commits 타입·스코프와 파일명·심볼·명령어 등 식별자는 원문을 유지한다.
- squash 단위는 하나의 독립적인 변경 의도다. 이를 완성·기술·기록하는 구현·테스트·spec·주석·백로그는 같은 의도에 포함한다. 여러 작업을 가로지르는 독립적인 정리는 별도로 둔다. 타입·파일 위치·커밋 수나 사소한 변경의 기술적 되돌림 가능성만으로 분할·병합을 강제하지 않는다. 혼합 사례는 근거·불확실성을 보고한다.
- 공유 워킹트리·브랜치·히스토리는 여러 세션이 공동 소유한다. 다른 세션의 변경이 사라져 보이면 최근 커밋 반영 여부부터 확인한다. 소유 확인 없이 stash·reflog·fsck로 복원하거나 임의로 되돌리지 않는다.
- 실제 수정한 파일·부분만 `git add <경로>`로 명시적으로 stage한다. `git add -A`·`git add .`는 금지한다. 커밋 직전 status와 staged diff로 다른 세션의 변경이 섞이지 않았는지 확인한다.
- rebase·squash·force-push·commit --amend는 단독 소유와 승인 범위가 확실할 때만 수행한다. 불확실하면 사용자에게 확인하며, rewrite 전 백업 ref를 확보하고 다른 세션의 커밋을 보존한다. 커밋 요청을 push·배포 승인으로 확대하지 않는다.

## 10. 로컬 적재 계약

외부 소스 링크·식별자와 `적재해`·`로컬에 적재해`·`파일로 적재해`(및 소스별 추가 트리거)가 함께 주어지면 아래 해당 소스의 로컬 적재 작업 계약을 적용한다. 각 트리거는 계약 문서에 정의된 정형 작업(읽기 전용 조회·로컬 저장·미러/인덱스 동기화·검증) 전체에 대한 명시적 실행 승인이며, 이 문서의 사전 승인 절차을 적용하지 않는다. 세부 절차·예외는 각 계약 문서를 정본으로 한다. 소스를 추가할 때는 새 상위 번호를 만들지 말고 이 부록에 서브섹션으로 붙인다.

### Confluence

- **Confluence 링크와 `적재해`·`로컬에 적재해`·`파일로 적재해`가 함께 주어지면** [Confluence 로컬 적재 작업 계약](CONFLUENCE_LOCAL_INGESTION.md)을 적용한다.
- 위 명령은 계약에 정의된 읽기 전용 Confluence 조회, 로컬 Markdown 저장, 미러 `index.json` 메타데이터 동기화 및 검증까지의 명시적 실행 승인이다. 이 정형 작업에는 이 문서의 사전 승인 절차을 적용하지 않는다.
- Confluence에는 API 접근 로그 외 상태 변화를 남기지 않는다. 브라우저, 로컬 DreamDiary API·DB, 임시 파일이나 별도 보고서로 우회하지 않는다.

### ChatGPT 대화

- **ChatGPT 대화 링크와 `적재해`·`로컬에 적재해`·`파일로 적재해`가 함께 주어지면** [ChatGPT 대화 로컬 적재 작업 계약](CHATGPT_LOCAL_INGESTION.md)을 적용한다.
- 모든 ChatGPT 적재는 계약에 정의된 커밋된 실행기로 `read_thread` pagination 회귀 사전점검을 먼저 통과해야 한다. 판정이 `UNKNOWN` 또는 `FALSE`이면 본문·인덱스·차단 기록·첨부파일을 수정하지 않는다.
- 위 명령은 계약에 정의된 읽기 전용 ChatGPT 대화 목록·본문 조회, 현재 선택 흐름의 로컬 텍스트 저장, `CHATGPT_INDEX.json` 메타데이터 동기화 및 검증까지의 명시적 실행 승인이다. 목록의 `updatedAt`이 인덱스 기준선과 같은 기존 적재 대화는 본문 조회를 생략한다. 이 정형 작업에는 이 문서의 사전 승인 절차을 적용하지 않는다.
- ChatGPT에는 조회 외 상태 변화를 남기지 않는다. 조회 결과에 원본 파일명과 읽을 수 있는 로컬 경로가 제공된 `.txt` 및 이미지(`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`) 첨부파일은 일반 적재 요청에도 원본 바이트로 자동 보존한다. 그 밖의 첨부파일은 사용자가 첨부 적재까지 요청한 경우에만 보존한다. 기본 범위의 첨부파일을 읽지 못하면 본문은 저장하고 `CHATGPT_BLOCKED.md`에 `ATTACHMENT_BLOCKED`로 기록하며 다음 일반 적재에서 재시도한다. 브라우저 스크래핑이나 로컬 DreamDiary API·DB로 우회하지 않는다.
- Assistant 응답이 없는 사용자 단독 턴은 정상 원문으로 적재한다. 반환된 Assistant 텍스트가 있으면 반환된 부분만 저장하고, 없는 응답을 추정하거나 Assistant 텍스트 부재만으로 대화를 차단하지 않는다.
- 사용자가 20,000자 반환 상한에 도달한 메시지의 부분 수동 복구를 명시하면 대화 끝까지 조회하고, 상한 도달 메시지를 인라인 마커로 표시한 `*.partial.txt`를 저장한다. 부분 파일은 정상 인덱스에서 제외한다. 사용자가 각 마커 사이를 전체 원문으로 교체하고 승인하면 대응 원격 접두부 20,000자를 검증하며, 모든 상한 도달 메시지가 검증된 경우에만 정식 `.txt`와 `MANUALLY_RESOLVED`로 전환한다.

### 블로그

- **공개 웹 글(블로그 등) 링크와 `적재해`·`로컬에 적재해`·`파일로 적재해`가 함께 주어지면** [블로그 로컬 적재 작업 계약](BLOG_LOCAL_INGESTION.md)을 적용한다.
- 위 명령은 계약에 정의된 읽기 전용 본문 조회, 로컬 Markdown 저장 및 검증까지의 명시적 실행 승인이다. 이 정형 작업에는 이 문서의 사전 승인 절차을 적용하지 않는다.
- 대상 사이트에는 조회 외 상태 변화를 남기지 않는다. 로그인·페이월 뒤를 우회하지 않는다. 로컬 DreamDiary API·DB에 저장하지 않는다.

### Jira

- **Jira 프로젝트 키·이슈 번호 범위와 `적재해`·`로컬에 적재해`·`쌓아줘`·`가보자고`처럼 적재 의사가 함께 주어지면** [Jira 로컬 적재 작업 계약](JIRA_LOCAL_INGESTION.md)을 적용한다.
- 위 명령은 계약에 정의된 읽기 전용 Jira 조회, 이슈 본문·댓글·상태 전이의 로컬 Markdown 저장, 프로젝트 미러 `index.json` 동기화 및 검증까지의 명시적 실행 승인이다. 이 정형 작업에는 이 문서의 사전 승인 절차을 적용하지 않는다.
- Jira에는 API 접근 로그 외 상태 변화를 남기지 않는다. 브라우저, 로컬 DreamDiary API·DB, 임시 파일이나 별도 보고서로 우회하지 않는다.

### ITSM

- ITSM 원격 적재는 종료되었으며, 이미 확보한 폐쇄형 로컬 아카이브만 [ITSM 로컬 보관·정제 계약](ITSM_LOCAL_INGESTION.md)에 따라 관리한다.
- ITSM URL이나 `ITSM 적재해`·`전체 ITSM 적재해` 같은 표현은 원격 조회·다운로드 승인을 뜻하지 않는다. 새 원격 적재는 별도의 계약과 사용자의 명시적 합의가 생기기 전까지 수행하지 않는다.
- 로컬 정제는 `LIMSpro` 원문을 보호하고, 비LIMS 자료에서는 LIMS와 비교할 가치가 검증된 시스템 병리와 그 최소 증거만 보존하는 방향으로 수렴한다.
- 분류·이동·삭제·인덱스 재생성은 로컬 파일 변경이므로 이 문서의 사전 승인·검증 절차를 적용한다.
