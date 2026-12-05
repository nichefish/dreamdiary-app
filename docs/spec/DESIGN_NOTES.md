# DESIGN NOTES

문서를 새로 쓸 때는 **무엇을 남길지**를 `docs/DEV_NOTES.md` 의 「문서 기록 원칙」을 본다.

## 저널(journal)
- journal-day
  - journal-chapter
    - journal-diary
    - journal-dream
    - journal-note
    - journal-reflection
- journal-thread
- journal-annual
  - journal-annual-review

---

### 저널 일자(journal-day)
- **축별 완결·쓰기 잠금** (diaryResolvedYn / dreamResolvedYn): 일자 provide 가 있는 목록·상세뿐 아니라 검색 팝업·엔트리 뷰 모달도 잠겠야 한다. 엔트리 DTO에 일자 플래그를 투영하고 mergeDayResolvedAxis 로 provide·DTO 를 병합한다. 서버 JournalDayResolvedGuard 가 우회 POST 를 거절한다.
- 클라이언트 쪽 마이그레이션·Phase 요약표는 `docs/DEV_NOTES.md`(저널 일자 마이그레이션 롤업)를 본다.
- 사용자별 일자 데이터.
- 저널 일자 신규 등록 후에는 `JournalDayBootstrapService`가 시스템 요약 챕터(`summaryYn=Y`)와 빈 DIARY 엔트리 구조를 보장한다. 이미 DIARY 챕터가 있으면 추가 생성하지 않는다.
- 월간(monthly)/달력(calendar) 조회: 정형 데이터. 성능 최적화 및 응답 일관성 확보를 위해 캐시 기반 조회 유지.
  - "월 단위 데이터는 해당 월 이후부턴 조회 빈도 대비 변경 빈도가 낮다. DB 조회 비용보다 캐시 유지 + 서버 필터링이 더 효율적이다."
  - 특정 년월(yyyy-mm) 단위로 데이터를 캐싱.
  - 조회 시 DB 재조회 없이 캐시 데이터 사용. 필터링은 DB가 아닌 서버(Java) 레벨에서 수행. 동일한 캐시 데이터를 기반으로 다양한 필터 조건 대응.
  - 등록/수정/삭제 발생 시 → 해당 년월 캐시 전체 무효화(invalidate).
  - 인덱스 처리 위해 journal_date에서 파생된 yy, mnth 컬럼 유지
- 검색 (search) 조회: 월간 캐시와 분리한다. 키워드 후보는 Elasticsearch, 소유권·제목/태그/기간/상태 필터와 정렬·응답 조립은 MariaDB가 담당한다.
  - "검색은 범위가 비정형적이며(기간, 키워드 등) 캐시 효율이 낮고 관리 비용이 높다. 따라서: 캐시 적중률보다 정확성과 유연성을 우선한다."
  - 키워드가 있는 조회는 결과 캐시를 사용하지 않는다. 키워드 없는 기존 연간 조회 캐시는 유지한다.

### 저널 챕터(journal-chapter)
- 저널 일기를 담는 묶음.
  - "단순 컨테이너가 아니라, 일기들의 상위 서사 프레임에 더 가깝다. '구조적 구획'이면서 동시에 '의미 있는 묶음'이다."
  - "chapter는 삭제하면 안 된다. 오히려 앞으로 더 중요해질 테이블이다."
  - "실제로 중요한 것은 데이터 값이 아니라 도메인 경계다. chapter는 이미 '하루의 사건 단위'라는 도메인 경계를 가지고 있다."
- 최초 non-DREAM 챕터는 제출 Prefix와 무관하게 시스템 요약 역할(`summaryYn=Y`)로 지정한다. 이 역할은 사용자가 선택하는 Prefix가 아니며 일반 챕터에서 직접 지정할 수 없다.
- 요약 챕터는 헤더에 고정 `요약` 명칭을 표시하고 Prefix를 보유하지 않는다.
- 일반 챕터 헤더는 선택한 개인 Prefix 이름을 타입 라벨 뒤에 한 줄로 붙인다.
  - 예: `일기:관계`, `노트:리뷰`
  - 타입 라벨 바로 뒤에 공백 없이 `:`를 붙인다.
  - Prefix 이름은 헤더 크기(`fs-6`)를 상속하고 설정 색상(없으면 `#287D94`)을 쓴다.
  - 시스템 요약 챕터에는 Prefix 대신 고정 `요약` 명칭만 표시한다.
- 글접기시 하위 일기 태그 묶음을 요약해서 보여준다.

### 저널 일기(journal-diary)

### 검색

개념·구성요소의 역할·저장 및 검색 흐름은 [DreamDiary 저널 검색의 개념과 구조](../JOURNAL_SEARCH_ARCHITECTURE.md)를 참고한다. 세부 설계 계약은 아래 절에서 관리한다.

- 새 창
- 검색: Ajax 대신 URL 기반 접근 처리
  - "검색은 상태다. 검색 결과는 재현 가능해야 하고 주소 기반 공유가 가능해야 한다."
- 중복 키워드, 중복 태그 검색 처리

#### Elasticsearch 색인·영속 동기화

- MariaDB의 `journal_entry`·`journal_reflection`이 원본이고 Elasticsearch는 목록·TXT 조회의 키워드 후보를 제공하는 재생성 가능한 검색 투영이다.
- Spring Boot 2.7.18은 유지한다. Elasticsearch는 공식 Java API client/REST client 8.10.4를 함께 사용한다. 사용하지 않는 Spring Data Elasticsearch repository 경로는 제거해 클라이언트를 단일화한다.
- 검색 문서는 Primary 엔트리 ID, 작성자, 콘텐츠 타입, 제목, 본문, 같은 작성자 소유의 직접 연결된 활성 Reflection 본문을 담는다. Reflection 제목·Reflection의 하위 Reflection·태그 프로필은 이 키워드 색인에 포함하지 않는다. 활성 챕터·일자에 속한 일기·꿈만 활성 문서가 된다. 제목·본문은 Nori 기본 합성어 분해(`discard`)와 조사 제거를 사용한다.
- `journal_search_outbox`는 엔트리별 요청 버전·반영 버전·재시도 상태만 보관한다. 본문·사용자 ID·외부 오류 응답은 큐에 복제하지 않는다. 요청 버전은 완료 뒤에도 보존해 다음 변경에서 단조 증가한다.
- 검색 투영의 엔트리 본문·직접 Reflection 본문은 `JournalSearchJdbcDocumentSource`에서 jsoup의 HTML fragment 텍스트 추출로 변환한다. 태그·속성·script/style 데이터는 검색 텍스트에서 제외하고 엔티티와 문자로 적은 HTML은 표시 텍스트로 보존한다. 인라인 태그는 글자를 이어 붙이고 블록/줄바꿈 경계는 공백으로 구분하며 공백을 정규화한다. `null` 본문은 `null`, 빈 본문은 빈 문자열을 유지한다. 제목·검색어·DB 저장 HTML과 화면 렌더는 원래 값을 사용한다. 기존 내보내기 변환과 같은 [jsoup 텍스트 추출](https://jsoup.org/cookbook/extracting-data/attributes-text-html)을 사용하되 리터럴 `\n`까지 개행으로 치환하는 내보내기 후처리는 적용하지 않는다.
- Hibernate의 insert/update/delete 이벤트가 **원본을 변경한 동일 JDBC 연결·트랜잭션**으로 요청 버전을 올린다. 일반 저장·이력 복원·엔트리 연쇄 삭제를 같은 경로로 관측하고, 직접 연결된 Reflection의 변경은 대상 Primary를 갱신한다. Reflection 대상 변경은 이전·새 대상을 함께 갱신한다. 일자 삭제와 챕터 소속 일자 변경도 영향을 받는 엔트리를 갱신한다. 네이티브 SQL·bulk DML은 ORM 이벤트를 발생시키지 않으므로 향후 그런 쓰기 경로를 추가할 때 같은 트랜잭션에서 명시적으로 enqueue해야 한다.
- 워커는 원본 쓰기 트랜잭션 밖에서 같은 주 데이터 소스의 전용 JDBC 트랜잭션(READ COMMITTED)을 열고 대기 행을 `FOR UPDATE`로 잠근다. 최신 원본을 읽어 색인한 뒤 반영 버전을 갱신한다. 외부 호출 동안 해당 행 잠금을 유지하므로 같은 엔트리에 대한 다음 enqueue가 잠시 대기할 수 있다. 한 번에 잠그는 행은 하나이고 HTTP 연결·응답 시간과 작업 배치 수를 제한한다. 실패 시 요청을 보존하고 지연 재시도하며 프로세스 재시작 후에도 DB에서 이어간다. 실패는 개인 정보 없는 오류 코드로 기록한다.
- 공용 스케줄러는 기존 `taskExecutor`에 배치를 제출하고 즉시 반환한다. 제출 대기·실행 중인 배치는 프로세스당 하나이며 실행기 포화로 제출이 거절되면 원본 요청은 DB에 남고 다음 tick에서 다시 제출한다.
- 색인은 `dreamdiary-journal-entry-v1`, 접근 alias는 `dreamdiary-journal-entry`다. 매핑 정본은 `search/journal-entry-v1.json`이며 자동 생성된 임의 매핑으로 대체하지 않는다. 쓰기는 alias를 필수로 하고 outbox 요청 버전을 `external_gte`로 전달하며 `refresh=wait_for` 성공 후에만 반영 완료로 처리한다. 같은 버전의 재처리는 같은 원본 상태를 다시 투영하는 멱등 작업이다.
- 삭제되거나 검색 대상에서 빠진 엔트리는 본문·작성자를 비운 `deleted=true` 문서로 덮어쓴다. 이 버전 표식은 오래된 재시도가 삭제 전 내용을 복구하지 못하게 보존한다. 검색은 반드시 작성자·콘텐츠 타입·`deleted=false`를 필터한다. outbox 버전 행과 Elasticsearch 버전 표식을 임의로 삭제하거나 초기화하지 않는다.
- 키워드 검색은 Nori 형태소 검색이며 복수 키워드 AND·원문/직접 Reflection 본문 OR·소유권·태그/기간/상태·정렬·내보내기 계약을 유지한다. 제목 전용 부분 문자열 조건은 MariaDB에서 유지한다.
- DB 변경 정본은 `V0.30.18__create_journal_search_outbox.sql`과 마스터 스키마다. 실제 DB 적용은 사용자 승인 후 수동 실행하며 Flyway 자동 실행은 비활성화 상태로 유지한다. 릴리스의 DB target 메타데이터는 제품 버전과 별도로 관리하며 target 갱신으로 SQL을 적용하지 않는다. 이 SQL을 적용하기 전에는 새 코드로 원본 저널 쓰기·워커를 실행하지 않는다. 로컬 적용·초기 색인 검증 기록은 `docs/DEV_NOTES.md`에서 관리한다.

**선행 방식과 적용 범위**: [Hibernate Search outbox-polling](https://docs.hibernate.org/search/6.2/reference/en-US/html_single/#coordination-outbox-polling)의 동일 트랜잭션 이벤트 저장 → 백그라운드 원본 재조회 → 색인 절차를 따른다. Hibernate Search 라이브러리를 추가하는 대신 현재 Hibernate 5.6의 [Integrator/EventListenerRegistry](https://docs.hibernate.org/orm/5.6/integrationguide/html_single/) 확장점과 프로젝트의 JDBC/스케줄러를 사용한다. 이 프로젝트의 투영 단위는 Primary 엔트리이고 큐는 엔트리별 최신 요청으로 합친다. ES 쓰기의 버전·alias·refresh 계약은 [Index API](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/docs-index_.html)를 따른다. 가상 데이터로 rollback·중복 처리·변경/삭제·장애 재시도·동시 enqueue·버전 역전 방지를 검증하며 실제 MariaDB 적용과 실데이터 초기 색인은 구분한다.

#### 검색 조회·초기 색인

- `JournalEntryService.getListDtoByUser`가 키워드의 단일 검색 진입이다. 키워드가 있으면 ES 후보 ID를 조회하고, 서버 내부 `entryIds` 조건으로 기존 DB 소유권·타입·제목/기간/태그/상태 필터·정렬을 적용한다. 클라이언트는 후보 ID를 지정하지 않는다. `JournalEntrySpec`에 원시 키워드를 직접 전달하면 오류이며 별도의 SQL LIKE 키워드 경로를 유지하지 않는다. 제목 전용 LIKE는 유지한다.
- 키워드 후보의 DB 조회는 ID·정렬값 projection으로 기존 조건·정렬·중복 제거를 적용한 뒤 해당 엔트리를 일괄 읽고 첫 조회 순서로 DTO를 조립한다. `JournalEntryKeywordReadService`의 별도 프록시가 두 DB 조회와 기존 MapStruct 매핑을 읽기 전용 REPEATABLE READ 트랜잭션으로 묶는다. ES 미반영 대기·조회 후 확인은 그 트랜잭션 전에 끝낸다. 본조회도 소유권·활성·유형을 제한하며 전체 결과를 보존한다. 키워드 없는 조회·공통 enrich·표시/복사/TXT 계약은 기존 경로를 따른다. 선택 열 축소와 ID 선조회 절차의 근거·측정 한계는 DEV NOTES의 단계별 조사에서 관리한다.
- 키워드별 `title`·`content`·`reflectionContents` 중 한 필드에서 분석된 단어를 모두 만족해야 하고 키워드 항목들은 AND로 결합한다. 필드별 `match(operator=AND)`를 `dis_max`로 묶어 기존 `multi_match best_fields`와 같은 조건을 구성한다. ES 단계에서도 작성자·타입·`deleted=false`를 필터한다. PIT와 `search_after`로 전체 ID를 조회해 기본 10건·10,000건 상한에 결과를 잘라 맞추지 않는다. 부분 shard 실패·검색 timeout은 실패 응답이다.
- 목록의 `includeSearchMatches=true`는 키워드 검색의 표시 정보만 요청한다. 기본 false이며 TXT·연간 조회는 표시 정보를 요청하지 않는다. 하나의 조건 builder·PIT 페이지 경로에서 표시 요청에만 고유 named query와 unified highlight를 적용한다. 키워드별 위치는 `matched_queries`로 판정하고 해당 필드의 구절만 표시한다. 후보와 표시 정보는 같은 미반영 대기·조회 후 확인을 통과하며 DB 최종 필터·정렬 뒤 남은 DTO에 `searchMatch`를 결합한다.
- `searchMatch`는 응답 당시 정규화된 키워드별 `value`·`fields(TITLE/CONTENT/REFLECTION)`, 필드별 `snippets`를 가진다. 구절은 `{text, matched}` segment 배열로 전달한다. ES 구절은 HTML-encode한 뒤 고정 강조 태그만 해석하고 UI는 text를 텍스트 바인딩한다. 필드별 120자 기준 최대 2구절, 앞 20,000자 분석 한도를 적용한다. 구절이 없어도 매칭 위치는 보존한다. 강조는 관련 단어의 표시이며 Boolean 판정·전체 일치 위치의 증거가 아니다. Reflection 배열은 여러 원소가 필드 안 AND를 함께 만족할 수 있어 특정 Reflection ID로 연결하지 않는다.
  - 응답 구조: `keywords: {value: string, fields: Field[]}[]`, `snippets: {field: Field, snippets: {segments: {text: string, matched: boolean}[]}[]}[]`. 구절 없는 매칭 필드는 빈 `snippets`로 보존한다. 표시 정보를 요청하지 않은 DTO는 `searchMatch`를 생략한다.
- 키워드 검색은 해당 사용자의 미반영 작업을 최대 3초 기다린다. 조회 중 새 미반영 작업을 관측하면 같은 한도 안에서 다시 확인한다. 기초 색인 미완료·지연 지속·ES 장애는 HTTP 503으로 알리고 DB 키워드 검색으로 우회하거나 정상 0건으로 표시하지 않는다. 기존 화면의 실패 시 직전 결과 보존 계약을 따른다.
- 초기/전수 색인은 index `_meta.initialized=false`로 시작해 모든 원본 ID와 기존 버전 행을 재요청하고, 제한된 bulk 배치의 `refresh=wait_for` 성공 후 DB 반영 버전을 기록한다. ES 일부 성공 후 오류가 있으면 해당 배치는 ack하지 않고 동일 버전으로 재시도한다. 모든 요청 반영 후에만 initialized=true가 된다. 중간 색인을 정상 빈 결과로 취급하지 않는다.
- 검색 본문 변환 변경을 기존 색인에 적용할 때는 앱을 종료해 이전 워커의 쓰기를 멈춘 뒤 새 코드의 `journalSearchReindex`로 전수 반영하고 앱을 재기동한다. 현재 매핑·alias와 outbox 버전·삭제 표식을 보존한다.
- 초기 색인은 기존 로컬 원문을 실행 경로에서만 읽어 loopback ES로 전달한다. 원문·검색 결과 본문을 fixture·파일·보고서·로그에 복제하지 않는다. API·TXT 내보내기와 키워드가 있는 연간 조회가 같은 경로를 사용하며 키워드 결과 캐시는 사용하지 않는다.

페이지 처리와 검색 가시성은 [PIT/search_after](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/paginate-search-results.html), [bulk refresh=wait_for](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/docs-refresh.html) 절차를 따른다. 기존 날짜/제목 정렬은 DB가 소유하므로 ES 점수로 화면 순서를 바꾸지 않는다.

DB의 선택 열 축소는 [Spring Data JPA 2.7 projection](https://docs.spring.io/spring-data/jpa/docs/2.7.18/reference/html/#projections), ID 선조회 → 본조회 절차는 [Doctrine ORM의 ID 조회·WHERE IN](https://www.doctrine-project.org/projects/doctrine-orm/en/3.7/tutorials/pagination.html#how-offset-pagination-works)을 선행 방식으로 삼는다. 후자는 to-many fetch join의 페이지 정확성을 위한 절차이며, 여기서는 본문을 정렬 중간 결과에 싣지 않는 데 적용한다. 현재 JPA Criteria·MapStruct와 같은 DB snapshot을 사용하고 count·LIMIT·페이지를 추가하지 않는다. 비용 개선의 검증 범위는 DEV NOTES에 기록한다.

매칭 위치는 [best_fields의 필드별 match/dis_max 구성](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/query-dsl-multi-match-query.html#type-best-fields)에 [named queries](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/query-dsl-bool-query.html#named-queries)를 붙여 실제 검색 조건에서 얻는다. 구절 표시는 [unified highlighting](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/highlighting.html)의 HTML encoder·구절/분석 한도를 사용한다. 하이라이트가 Boolean 판정을 그대로 반영하지 않는 한계 때문에 위치 판정과 표시 구절을 구별한다. API/화면 검증과 로컬 비용 비교는 `docs/DEV_NOTES.md`의 검색 일치 표시 절에서 관리한다.

#### 로컬 유지보수 명령

- `journalSearchStatus`·`journalSearchReindex` Gradle 명령은 별도 non-web Spring context에서 검색에 필요한 bean만 구성한다. 앱과 같은 dotenv·프로필·`spring.datasource.primary`·`spring.elasticsearch` 설정을 사용하며, 웹 서버·초기화 작업·스케줄러를 시작하지 않는다. local 프로필과 loopback MariaDB/ES 대상만 허용한다.
- 상태 확인은 색인·alias 계약과 초기화 여부, 활성/삭제 표식 수, outbox 대기 수만 읽는다. 없는 색인을 생성하거나 요청 버전을 변경하지 않는다. 준비 완료/대기 0건은 종료 코드 0, 미준비/대기 존재는 2, 연결·계약 오류는 1이다.
- 전수 재색인은 같은 DB에 대한 MariaDB named lock을 연결 수명 동안 보유해 명령 프로세스 간 중복 실행을 거절한다. 기존 outbox 버전·삭제 표식을 보존하고 기존 재색인 서비스를 실행한다. 성공·실패 모두 lock을 해제하고 연결·클라이언트를 닫는다. 실패 시 준비 상태와 미반영 작업은 기존 계약대로 남는다.
- 명령 출력·실행 기록에는 집계와 안전한 오류 유형만 포함하고 원문·사용자 식별자·인증 정보를 넣지 않는다. 정상 기동/종료는 Gradle `localAppRun`·공식 ES ZIP 실행과 Ctrl+C 절차를 사용하며 DB/색인 디렉터리를 삭제하지 않는다. `localAppRun`은 기존 웹 앱을 devtools 재시작 없이 실행한다. 유지보수 명령은 같은 백엔드 리소스와 runtime 의존성을 사용하고 Vue 빌드에는 의존하지 않는다.

전용 context와 자식 JVM 실행은 [Spring Boot non-web 실행](https://docs.spring.io/spring-boot/docs/2.7.18/reference/html/features.html#features.spring-application.web-environment)·[Gradle JavaExec](https://docs.gradle.org/current/dsl/org.gradle.api.tasks.JavaExec.html)를 적용한다. 중복 재색인 잠금은 [MariaDB GET_LOCK/RELEASE_LOCK](https://mariadb.com/docs/server/reference/sql-functions/secondary-functions/miscellaneous-functions/get_lock)의 세션 소유·명시 해제 절차를 따른다. 로컬 MariaDB 명령에 한정하며 웹 요청·분산 배치의 일반 실행 제어로 확장하지 않는다.

### 저널 꿈(journal-dream)

- 지정 꿈꾼은 `journal_entry.dreamer_name` 하나로 저장한다. 트림한 이름이 있으면 타인의 꿈, 이름이 없으면 내 꿈으로 분류하며 별도 여부 플래그를 저장하지 않는다. 비꿈 엔트리의 `dreamer_name`은 `NULL`이다.
- **운영 DB 이관 기록(`V0.28.0-dreamer-name-hardcut`, 2026-08-15)**: `else_dreamer_nm` 공백 5,079행을 `NULL`로 정규화한 뒤 `dreamer_name`으로 변경하고, 이름과 값이 일치한 파생 `else_dream_yn`을 삭제했다. 임베딩 payload 9,112행도 `dreamerName` 단일 키로 바꿨으며 기존 벡터와 콘텐츠 해시는 유지한다. 복구 원본은 `_backup_journal_entry_full`의 지정 꿈꾼 11행과 이관 전 일치함을 확인했다.
### 저널 노트(journal-note)

- NOTE 는 **chapter 타입**(`ChapterType.NOTE`)으로 존재한다. 현재 쓰기 경로에서 NOTE chapter 의 entry 는 `JOURNAL_DIARY` 로 저장된다(`JOURNAL_NOTE` contentType 은 예약).
- Reflection 흡수 후 NOTE 의 추가 역할: day 없는 **orphan-NOTE 버킷 chapter** — 무소속 사유·이관 시 live target 없는 행의 착지처. 정본: `docs/migration/journal/reflection-domain-model.md` (§ standalone 4행 → Note 재분류).

### 저널 리플렉션(journal-reflection)

- **Reflection**(`JOURNAL_REFLECTION`)은 `journal_reflection` 별도 Aggregate다. `refId`/`refContentType` 대상은 필수이며 챕터·정렬·태그를 소유하지 않는다.
- 등록·수정·삭제·상세는 `/api/journal/reflection(s)` 전용 API와 `JournalReflectionService`가 담당한다.
- 표시는 대상 엔트리 아래 `JournalReflectionItem` 임베드로 제공하며, 대상 엔트리 접힘 상태와 일자 aside 기본 접힘 모드를 따른다.
- 태그클라우드·결산·챕터 접힘 요약과 검색 태그·state는 DIARY/DREAM 요청 타입 단일 축을 사용한다. Reflection 저장은 태그 캐시를 무효화하지 않는다.
- Reflection은 스레드 소속 대상이 아니며, 대상 본문과 함께 읽히는 하위 사유로 유지한다.
- 대상·라이프사이클·검색 계약 정본: `docs/spec/REFLECTION_ONE_TYPE.md`.
- as-built: `docs/migration/journal/{screen,interaction,component}-spec.md` 의 Reflection 항목.

### 저널 스레드(journal-thread)

- 저널 스레드는 특정 일자의 엔트리로 쓰기 어려운 상위 서사를 제목·본문으로 직접 서술하는 독립 aggregate다. Journal entry는 특정 시점의 기록이고, 태그는 분류·속성·검색 보조 축이다.
- 소속 대상은 Primary 엔트리인 일기·꿈·노트다. Reflection은 원본 엔트리 아래에서 함께 읽는 하위 사유이므로 스레드 소속 대상이 아니다.
- 스레드와 엔트리는 `journal_thread_entry`를 통한 **N:M** 관계다. 한 엔트리는 여러 스레드에 속할 수 있다.
- 소속 등록은 행 조회·복원·INSERT 전에 스레드와 대상 엔트리의 존재 및 현재 사용자 소유권을 검증한다. 존재하지 않는 대상은 not found, 타인 소유 대상은 access denied로 응답하며 소속 쓰기를 수행하지 않는다.
- 소속 등록·해제는 멱등이다. 해제는 `deleted_at`을 기록하고, 같은 `(thread_id, entry_id, created_by)` 소속을 다시 등록하면 `findAnyByPair` → `reviveById` 경로로 기존 행을 되살린다.
- 엔트리 응답의 `JournalEntryDto.threadList`는 현재 활성 소속을 제공한다. 스레드 상세는 소속 엔트리를 원본 엔트리와 같은 액션 경계로 표시한다.
- 소속 후보는 `GET /api/journal/threads/candidates`로 조회한다. 현재 사용자 소유 스레드를 현재 엔트리 소속 여부 → 최근 활성 소속 `created_at` → 활성 소속 수 → 스레드 수정·생성 시각 → ID 역순으로 정렬하고, 제목 검색·분류 필터·`includeResolved`·1~20 범위의 `limit`을 적용한다.
- 스레드 상세의 엔트리 순서는 일자 → 챕터 `sortOrder` → 원본 엔트리 `sortOrder` → ID 오름차순이다. nullable `journal_thread_entry.sort_order`는 표시 순서에 사용하지 않으며 별도 소속 역할을 두지 않는다.
- 제목과 본문이 스레드의 정체성과 상위 서사를 설명하는 SSOT다. 시작·최근 시점은 소속 엔트리 일자에서 파생한다. 스레드 라이프사이클은 `OPEN`·`PENDING`·`RESOLVED`이며, `OPEN`은 lifecycle 행 부재로 표현한다.
- 종결 시점·대표 엔트리·별도 핵심 질문 필드는 현재 계약에 포함하지 않는다.

### 저널 결산(journal-annual)
- 결산 주기: 연간으로 고정.
  - "월간 결산은 지금 기준으로 투머치다."
  - "결산의 베스트 프랙티스는: 시간이 충분히 지나 사건이 ‘정리되고’, 의미가 ‘침전된 뒤’에 하는 해석이다."
  - "월 단위는: 아직 사건이 닫히지 않았고, 감정이 진행 중이고, 반복/전환 여부가 보이지 않는다."
  - "월별 결산은 결국: 일기 요약, 감정 로그, “이번 달 뭐 했지?” 정리가 된다. 이건 결산이 아니라 로그 압축이다."
- URL: KEY 기반 접근 대신 년도 기반 접근
  - "yy UNIQUE가 이미 걸려 있다면, 년도 기반 url은 ‘문제 없음’이 아니라 ‘의도에 정확히 부합’한다."

## 로그
- 로그 기준 재설정 중.
  - "페이지 조회도, 데이터 조회 API도, 운영 관점에서 볼 때 예외 없으면 성공이다." “HTTP status 기준이 충분하다."
- 모든 요청에 traceID 추가.
  - "Filter가 HandlerInterceptor보다 먼저 작동한다." "Filter → Interceptor → Controller. 응답 시에는 역순으로 빠져나온다."
  - "Filter에서 모든 요청에 traceId를 생성한다."
  - "이 구조면 서버 로그 ↔ DB access 로그 ↔ audit 로그, 전부 하나의 traceId로 묶인다. 이게 운영 관측성(Observability)의 최소 단위다."

## 말머리(Prefix)

> PERSONAL/GLOBAL Scope와 게시판 boardKey 수렴의 상세 SSOT는 `docs/spec/PREFIX_SCOPE_DESIGN.md`다.

### 도메인 계약

- **용어와 역할**
  - 사용자 UI 명칭은 **말머리**, 코드·도메인 명칭은 **Prefix**로 통일한다.
  - Prefix는 제목 앞에 표시되어 콘텐츠를 읽는 대표 맥락을 제공하는, 게시판의 보편적인 말머리다. 콘텐츠를 여러 축으로 분류하는 Category/Taxonomy가 아니다.
  - 태그는 자유 생성·다중 선택되는 내용 키워드다. Prefix는 사용자가 미리 관리하는 평면 선택지 중 콘텐츠당 하나만 고르는 대표 슬롯이며 두 기능을 합치지 않는다.
  - 담당자·상태·프로젝트처럼 서로 다른 축이 추가로 필요해져도 Prefix를 다중화하지 않는다. 기존 태그로 표현하거나 실제 요구가 확인된 축을 별도 속성으로 설계한다.
  - 개인 저널과 게시판의 말머리는 관리 권한과 적용 대상은 다르지만, 「특정 범위가 관리하는 평면 선택지 중 콘텐츠당 하나를 선택한다」는 같은 도메인 계약을 가진다. 소비처마다 `JournalPrefix`, `BoardPrefix` 테이블을 만들지 않고 공통 Prefix 기반축을 사용한다.
  - **PrefixScope**는 Prefix 목록의 소유·선택 경계다. 개인 목록은 `(PERSONAL, user_id, content_type)`, 공용 목록은 `(GLOBAL, content_type)`으로 정규화하며 한 관리 문맥의 평면 목록 하나를 묶는다.

- **카디널리티와 범용 범위**
  - 콘텐츠는 Prefix를 **0개 또는 1개** 가진다. 선택하지 않은 상태를 허용하며 같은 콘텐츠에 둘 이상의 Prefix를 연결하지 않는다.
  - 하나의 PrefixScope는 여러 Prefix를 가지며, 각 Prefix는 정확히 하나의 PrefixScope에 속한다. 관계는 `PrefixScope 1:N Prefix`, `Content 0..1 Prefix`로 고정한다.
  - 개인 Scope에서는 사용자가, 게시판 Scope에서는 게시판 관리자가 해당 Scope의 Prefix 이름·색상·정렬·활성 상태를 관리한다. 선택지는 계층·Scheme·Assignment 없이 Scope별 평면 목록이다.
  - PrefixScope에는 `SINGLE|MULTI` 같은 선택 방식이 없다. 콘텐츠당 `prefix_content` 단일 연결(0..1)이라는 소비자 계약이 카디널리티를 결정한다.
  - 범용성은 소비자 resolver가 관리 권한과 논리 content type으로 PERSONAL/GLOBAL PrefixScope를 확정하는 수준으로 제한한다. 새로운 소비처는 실제 관리 권한·선택 화면·Scope 일치 검증·삭제 계약이 함께 마련될 때만 추가한다.
  - 개인 저널과 게시판이 현재 소비 대상이다. PrefixScope 도입 자체가 임의의 `ContentType`이나 ATTACHABLE 전체에 Prefix를 허용하지 않는다.

- **데이터·쓰기 계약**
  - 목록과 선택 연결을 분리한다. 목록은 `prefix_scope`+`prefix.scope_id`가, 선택은 attachable 연결 `prefix_content`가 담당한다.
  - **목록 정체성은 `prefix_scope(scope_type, owner_key, content_type)`로 정규화한다.** PERSONAL은 실제 `user_id`, GLOBAL은 `user_id=NULL`과 생성 컬럼 `owner_key=0`을 사용한다. Prefix는 정확히 하나의 Scope에 속한다(`prefix.scope_id`).
  - Scope는 사전 프로비저닝하지 않는다. 개인 또는 게시판 관리 문맥에서 해당 content type의 첫 Prefix를 등록하는 시점에 lazy 생성한다.
  - 개인 저널과 게시글 선택은 attachable 연결 `prefix_content(ref_id, ref_content_type, prefix_id)`에 저장하고 `PrefixEmbed`로 조립한다. 게시글의 `ref_content_type`은 동적 boardKey다.
  - `scope_type`은 `PERSONAL|GLOBAL` 소유 유형만 표현하고 임의 테이블을 가리키는 `scope_ref_id` 다형 pseudo-FK는 쓰지 않는다. PERSONAL 소유자는 `prefix_scope.user_id` 직접 FK이며 GLOBAL은 사용자 소유자가 없다.
  - Prefix 소유권 SSOT는 `created_by`가 아니라 `prefix_scope.(scope_type, user_id, content_type)`와 `prefix.scope_id` 관계다. `created_by`·`updated_by`는 감사 정보로만 유지한다.
  - 선택 쓰기는 고른 Prefix가 콘텐츠 문맥의 Scope에 속하는지 서버가 최종 검증한다. 개인 저널은 `PrefixService.requireSelectable`, 게시글은 `PrefixService.requireSelectableGlobal`을 사용하며 게시글 Scope content type은 boardKey와 일치해야 한다.
  - 비활성 Prefix는 신규 선택지에서 제외하고 새 연결을 거부하되, 과거 콘텐츠의 표시와 다른 필드 수정 과정에서 기존 선택을 임의로 유실하지 않는다.
  - 콘텐츠 soft-delete 시 Prefix 선택지와 `prefix_content` 연결을 보존해 복원 시 기존 선택을 유지한다.
  - 핵심 분기와 예외는 Scope 접근 권한 거부, 콘텐츠–Prefix Scope 불일치, 비활성 Prefix 신규 선택에 구조화 로그를 남긴다.
  - 개인 목록은 PERSONAL, 게시판 목록은 `GLOBAL + boardKey` Scope를 사용하며 모든 소비자는 `prefix_content` 단일 선택 경로를 사용한다.

- **관리 API와 권한 경계**
  - 개인 관리 UI와 API는 `/my/prefixes`·`/api/my/prefixes`를 유지하며 로그인 사용자의 `(user, content_type)`별 개인 Scope만 다룬다. 관리 화면은 Scope 존재 여부와 무관하게 작은 `저널` 도메인 헤더 아래 `일기 챕터 / 노트 챕터 / 일기 / 꿈 / 노트 / 스레드` 고정 6행을 표시하고, 행을 누르면 각각 `JOURNAL_CHAPTER_DIARY / JOURNAL_CHAPTER_NOTE / JOURNAL_DIARY / JOURNAL_DREAM / JOURNAL_NOTE / JOURNAL_THREAD` 목록을 조회하는 관리 모달을 연다. 초기 화면에서는 목록 조회나 말머리 미리보기를 하지 않는다.
  - 개인 활성 선택지는 `contentType`별 공통 클라이언트 캐시를 사용한다. 관리 등록·수정·활성 변경이 성공하면 해당 타입만 무효화하고 다음 소비 화면 진입에서 서버 확정 목록을 다시 조회한다. 정상 빈 목록과 동시 요청은 캐시하되 실패는 재시도하고, 로그아웃·사용자 전환 및 타입별 무효화 전에 시작한 늦은 응답은 세대·버전 검사로 폐기한다.
  - 사용자는 관리 대상을 추가·삭제하지 않는다. Prefix가 없는 대상도 고정 행으로 표시하며, 해당 관리 모달에서 첫 Prefix를 등록할 때 Scope를 lazy 생성한다. 일기·꿈·노트를 하나의 `JOURNAL_ENTRY` 논리 목록으로 합치지 않는다.
  - 게시판 Prefix 관리는 게시판 관리 문맥의 별도 UI와 `/api/board/groups/{boardId}/prefixes` 권한 API에서 수행한다. 일반 게시판 사용자는 `/api/board/{boardKey}/prefixes` 읽기 API로 활성 선택지만 조회한다.
  - API와 권한 서비스는 소비 문맥별로 분리할 수 있지만 PrefixScope·Prefix 영속 모델과 공통 불변식 검증은 공유한다.
  - 게시판 관리자에게 개인 Prefix 관리 권한을 주거나, 개인 사용자가 게시판 Scope를 자기 설정에서 변경하게 하지 않는다.

- **구현 상태** (dev_0.25.0 기준)
  - [x] 개인 목록은 `prefix_scope(PERSONAL, user_id, content_type)`, 게시판 목록은 `prefix_scope(GLOBAL, boardKey)`를 사용한다.
  - [x] `/my/prefixes`는 6개 개인 저널 대상을 관리하고 각 content type의 첫 등록에서 Scope를 lazy 생성한다.
  - [x] 일기·노트 챕터는 각각 `JOURNAL_CHAPTER_DIARY`, `JOURNAL_CHAPTER_NOTE` Scope를 사용하며 attachable 정체성은 `JOURNAL_CHAPTER`로 유지한다.
  - [x] 일기·꿈·노트 엔트리와 스레드는 각 PERSONAL Scope의 Prefix를 0..1개 선택한다.
  - [x] 게시판별 GLOBAL Scope는 관리 화면과 게시글 등록·수정·검색에서 같은 boardKey 목록을 사용한다.
  - [x] 모든 선택은 `prefix_content`와 `PrefixEmbed`를 사용하며 Scope 일치를 서버가 검증한다.
  - [x] 비활성 Prefix는 기존 콘텐츠에서 표시하고 동일 선택을 유지할 수 있으며 신규 선택은 거부한다.
  - [x] `prefix_scope`, `prefix`, `prefix_content` full schema와 운영 DB가 같은 계약을 사용한다.

### 댓글(comment)

### 단락(sectn)

### 태그(tag)

#### 태그 프로필(tag-profile)
- 태그클라우드 색상 설정 추가.
  - "태그를 색으로 분리하면 인지적 분류 비용이 급감한다." "이건 단순 스타일이 아니라 주의(attention)와 해석 레이어를 분리하는 기능이다."
- 태그클라우드 크기 고정(`cloudSizeLock`): MAX면 `ts-9`, MIN이면 `ts-1`로 고정(AUTO는 빈도 산출). 색(`textClass`)과 직교. sized 태그클라우드만(엔트리 본문 태그줄 제외).

### 메타(meta)

### 상태(state)

- `NHTMR`(악몽)와 `HALLUC`(입면 환각)는 저널 꿈 전용 의미 상태이며, `state`가 유일한 영속 원천이다. 두 상태는 서로 독립적인 불리언 표지로서 ON을 `(ref_content_type = JOURNAL_DREAM, ref_id, state_key)` 행 존재로 표현하고 OFF를 행 부재로 표현한다.
- 컨텐츠 타입별 허용 범위는 `AttachableContentStatePolicy`가 강제하고, 화면은 `POST /api/states` 토글 결과와 조회 DTO의 상태값을 표시한다.

#### 현재값 삭제 정책(state/lifecycle)

- `state`와 `lifecycle`은 변경 이력이 아니라 콘텐츠의 현재값을 저장하는 보조 테이블이다. `state`는 활성 상태만 행으로 저장하고 OFF를 행 부재로 표현한다. `lifecycle`은 `PENDING`·`RESOLVED`만 행으로 저장하고 기본값 `OPEN`을 행 부재로 표현한다.
- `state` OFF는 현재 행을 물리 삭제한다. `lifecycle`은 `PENDING` ↔ `RESOLVED` 전환을 동일 행 UPDATE로 처리하고, `OPEN` 전환은 현재 행을 물리 삭제한다. 유니크 기준은 각각 `(ref_content_type, ref_id, state_key)`, `(ref_content_type, ref_id)`이다.
- 이 물리 삭제는 현재값의 부재 표현과 유니크 키 재사용을 위한 영속 계약이다. `deleted_at`만 기록하는 소프트 삭제는 행과 인덱스 키를 보존하므로 DB 부하를 줄이는 수단으로 채택하지 않는다. 동일 키의 재등록을 지원하려면 삭제 행 조회·복원과 동시성·멱등 처리를 함께 설계해야 한다.
- 두 테이블의 PK는 `INT AUTO_INCREMENT`이며, 행을 물리 삭제한 뒤 같은 현재값을 다시 활성화하면 새 ID를 사용한다. ID의 숫자 크기와 빈 구간은 4바이트 `INT` 키의 크기를 바꾸지 않으므로, 성능은 ID 값 자체가 아니라 활성 행 수·인덱스 크기·실제 DELETE/INSERT 빈도로 판단한다. 사용자 조작으로 발생하는 현재 변경 빈도에서는 이 비용을 낮은 것으로 본다.
- AUTO_INCREMENT 카운터는 일상 운영에서 재사용하거나 초기화하지 않는다. 활성 행이 있는 테이블의 카운터를 낮추려면 PK 재번호화나 테이블 재구성이 필요하므로 정기 유지보수 수단으로 삼지 않는다.
- 제품 규모에서는 `information_schema.tables.AUTO_INCREMENT`와 일별 ID 증가량으로 잔여 기간을 관찰한다. signed `INT` 상한에 접근할 가능성이 생기면 ID 리셋 대신 PK와 애플리케이션 ID 타입을 `BIGINT`/`Long`으로 전환한다. 수억 단위 ID 자체는 전환 조건이 아니며, 예상 증가율에 따른 상한 도달 시점과 실제 쓰기 병목을 기준으로 결정한다.
- 복구가 도메인 계약인 콘텐츠·소속 관계는 소프트 삭제를 사용할 수 있다. `journal_thread_entry`는 해제된 동일 소속 행을 조회해 되살리는 `findAnyByPair` → `reviveById` 경로와 유니크 키를 하나의 계약으로 유지한다. 현재값 보조 테이블에는 이 복구 의미를 적용하지 않는다.
- 상태 전이의 감사·분석 요구가 생기면 `state`·`lifecycle` 현재 행을 tombstone으로 누적하지 않고 별도의 append-only 변경 이력으로 모델링한다. 성능 재검토는 실제 DELETE/INSERT 빈도, InnoDB purge lag, 잠금 경합, 테이블·인덱스 크기 측정에서 병목이 확인될 때 수행하며, 그 경우 현재값 상시 저장과 UPDATE 전환을 대안으로 비교한다.

### 조회자(viewer)

### 관련글(related)
- "기존 BaseAttachableKey(postNo + contentType) 체계 위에 명시적 관계 레이어를 하나 더 얹는다."
- 컬럼은 방향성을 드러내는 `src/dst`보다 중립적인 `left/right`를 사용한다.
- "A-B"와 "B-A"를 같은 관계로 보고, 물리적으로는 1행만 저장한다. 조회는 양방향으로 푼다. 자기 자신과의 관계는 금지한다.
- 저장 전에 항상 pair를 정규화한다. 정규화 후 앞쪽을 `left_*`, 뒤쪽을 `right_*`에 저장한다.
- 관련글 API·연결 생성의 지원 타입은 `JOURNAL_DIARY`·`JOURNAL_DREAM`·`JOURNAL_THREAD`다. `JOURNAL_REFLECTION`은 필수 target에 매달린 해석이므로 대칭 관련글 관계에 참여하지 않으며, Reflection에서 발견한 기록 간 관계는 대상 원본 엔트리에 연결한다. 엔트리 삭제 후처리의 관련글 정리 오버로드는 미지원 타입을 거절하지 않고 no-op 한다.

- `CAUSE`처럼 방향을 암시하는 일반 관련글 타입은 무방향 `left/right` 저장 모델에 맞춰 사용자 의미를 「인과 관계가 있음」 같은 대칭 라벨로 제한한다.

## 사용자
최소 가입. 가입 후 수정/보강.

## 관리자 기능

### 캐시
- "캐시 무효화는 DB 상태와 강하게 결합되어 있으므로, 트랜잭션이 롤백될 가능성이 있는 상태에서 선행 실행되면 "캐시는 비워졌지만 DB는 롤백된" 불일치 상태가 발생할 수 있다. 따라서 실제 커밋이 완료된 이후에만 캐시를 무효화한다."

### Board / User 도메인 네이밍 (패키지·테이블)

(2026-04-18 결정 요약.)

- 테이블·도메인 언어로 `board`, `user` 를 유지하고, 패키지 충돌은 **구조 쪽에서 흡수**한다. “정합성 총량”이 아니라 **우선순위**: 1) 도메인 언어(DB·API·대화) 2) 패키지 구조 3) 기술 접미사.
- 테이블: `board` / `board_post` …, `user` / `user_signup_request` …
- 엔티티 패키지 예: `BoardEntity` → `board.group`, `UserEntity` → `user.account`. `group` 은 강한 도메인 의미보다 **충돌 흡수용 중립어**로 선택.

### 메뉴 관리
- "프론트: 사용자 의도를 수집하고, 화면 규격에 맞는 payload를 만든다. 서버: 정합성, 권한, 비즈니스 규칙, 최종 상태 전이를 책임진다. 즉: __프론트는 인터랙션, 서버는 판정이다.__"
- "프론트에서 비즈니스를 많이 먹기 시작하면: 브라우저 상태가 진실의 원천이 되어 버린다. 우회 호출이나 stale 화면을 막을 수 없다. 규칙이 화면 곳곳에 중복된다. 나중에 모바일/다른 UI가 붙으면 같은 규칙을 또 구현해야 한다."
- "이동 규칙은 서버에서 강제한다. 허용: MAIN끼리 순서 변경. SUB를 MAIN 아래로 이동. SUB를 SUB 아래로 이동. 금지: MAIN을 다른 메뉴 아래로 이동. NO_SUB 메뉴 아래로 드롭. 자기 자신/자기 자손 아래로 이동. protectedYn=Y 메뉴 이동."
- "라벨 수정 불가: 이건 UI가 아니라 서버 계약으로 박아야 한다. 수정 시 menuLabel이 들어와도 무시하거나, 기존 값과 다르면 예외를 던지는 게 맞다."
- "프론트는 “A를 B 밑으로 옮겼고, source/target 형제 순서는 이렇다”까지만 보내면 된다. 그걸 허용할지, 순환인지, NO_SUB인지, protected인지, 실제 upperMenuNo와 idx를 어떻게 반영할지는 서버가 판단해야 한다."

## 일정(schedule)

### 일정 대분류 코드 vs 휴가 세부 코드 (2026-07-21)

**결론**: `SCHEDULE_CD`(대분류)와 `VCATN_CD`(휴가 세부)를 **구분**한다. 범용 `SCHEDULE_DETAIL_CD`로 합치지 않는다.

**행 모델** (`schedule` 테이블):
- `schedule_cd` — 모든 일정에 필수. 공휴일·외근·휴가·생일·기타 등 **종류**.
- `vcatn_cd` — **조건부**. `schedule_cd=VCATN`일 때만 채우고, 그 외는 `NULL`(비휴가로 바꾸면 클리어).

예: 외근 → `OUTDT` + `vcatn_cd=NULL` / 연차 → `VCATN` + `ANNUAL`.

**왜 휴가 코드를 일정 코드와 나누나**:
- 묻는 질문이 다르다. 대분류는 「이 일정의 종류」, 휴가 세부는 「휴가라면 어떤 휴가」.
- 대분류는 달력 색·단일일(공휴일)·상세 생략(생일)·필터 토글 등 **시스템 분기**와 붙고, Java `ScheduleType` enum과 이름이 맞물린 **하이브리드**(코드=표시·시드, enum=동작).
- 휴가 세부는 제도(연차·반차·공가…)에 따라 **자주 늘고**, 하드 분기가 거의 없어 **공통코드 관리**가 맞다.

**기각한 대안**:
- `SCHEDULE_CD` + 범용 `SCHEDULE_DETAIL_CD` — 이름만 대칭이고, 실제로는 「VCATN일 때만 쓰는 세부」 규칙을 숨긴다. 다른 대분류에 세부가 없으면 빈 추상화 부채다.
- 휴가 세부를 대분류로 평탄화(ANNUAL 등을 `SCHEDULE_CD` 형제) — 「휴가 전체」 집계·필터·enum 분기가 세부마다 복제된다.

**관리 가능 범위**:
- `VCATN_CD`: 추가·이름·활성/비활성·i18n — 관리 가능.
- `SCHEDULE_CD`: 표시명·정렬·사용여부는 가능하되, **신규 대분류 추가는 배포 계약**(enum·색·검증 동시). 코드만 추가하면 `ScheduleType.valueOf` 등이 깨진다.

**이후 변경 부채**:
- 휴가 제도 변화 → 코드만으로 거의 무부채.
- 다른 대분류에 세부가 생기면 그때 `*_CD` 추가 또는 `detail_cd` 일반화. 지금 미리 합치지 않는 편이 낫다.
- 전제: 비휴가에 `vcatn_cd`를 남기지 않기, 제목으로 휴가 종류를 추론하지 않기. (화면·저장 계약은 `docs/migration/journal/screen-spec.md`·`interaction-spec.md` 일정 절.)

### 사용자별 휴무일 투영 (2026-07-21)

**결론**: 전역 공휴일·주말인 `JournalDayDto.isHolyday`와 사용자 참가 휴가를 합치지 않는다. 저널 일자에는 별도 `vacationDayStatus`(`NONE`, `FULL_DAY`, `AM_HALF`, `PM_HALF`, `UNKNOWN`)와 `vacationReasonList`를 투영한다.

- 원천은 현재 사용자가 `schedule_participant`로 참가한 `schedule_cd=VCATN` 일정이다. 공개 여부만으로 다른 사용자의 휴가를 가져오지 않는다.
- 기간은 `bgn_dt`·`end_dt` 양 끝을 포함해 각 저널 일자로 펼친다. 조회한 일자 범위 전체를 한 번의 overlap 쿼리로 가져오며 일자별 N+1 조회나 별도 캐시는 두지 않는다.
- `AM_HALF`·`PM_HALF`는 각각 반일 상태이며 같은 날짜에 둘 다 있으면 `FULL_DAY`로 합친다. `ANNUAL`, `PBLEN`, `CTSNN`, `MNSTR`, `UNPAID`는 전일이다.
- 기존 NULL 또는 정책에 등록되지 않은 신규 코드는 제목으로 추정하지 않고 `UNKNOWN`으로 드러내며 경고 로그를 남긴다. 따라서 휴가 세부 코드는 표시·관리 데이터가 기본이지만, **저널 휴무 시간 의미가 있는 신규 코드 추가는 `VacationDayStatus` 판정 정책도 함께 배포하는 계약**이다.
- 사유는 일정 본문이 아니라 제목을 중복 제거한 목록으로 노출한다. 본문은 일자 헤더에 싣기에는 길고 민감할 수 있으며, 제목은 사용자가 달력에서 의도적으로 정한 표시명이다.

---

## 인증·권한 (RBAC)

- 사용자 그룹 / Permission 축 설계·현행 계약: [`docs/spec/RBAC_USER_GROUP.md`](./RBAC_USER_GROUP.md).
- 시스템 롤(`USER`/`MNGR`/`DEV`)과 직교. 1차 소비처는 메뉴 `required_perm_key`.
- `auth_policy`는 로그인·세션 정책이며 RBAC 가드와 별 도메인이다.
