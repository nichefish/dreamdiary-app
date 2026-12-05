# DreamDiary 저널 검색의 개념과 구조

DreamDiary는 저널 원본을 MariaDB에 저장하고, 키워드에 맞는 글을 Elasticsearch에서 찾는다. Elasticsearch가 찾은 후보에 기존 DB의 소유권·필터·정렬을 적용해 최종 결과를 만든다. 저장과 검색 사이의 동기화는 DB에 남기는 작업 목록인 outbox가 담당한다.

책에 비유하면 MariaDB는 본문이고 Elasticsearch는 찾아보기다. 찾아보기에서 관련 글을 찾은 다음 DB에서 실제 내용을 읽어 보여준다. Elasticsearch의 검색 데이터는 원본에서 다시 만들 수 있다.

이 문서는 현재 구조를 이해하기 위한 해설이다. 세부 설계 계약은 [DESIGN NOTES의 검색 절](spec/DESIGN_NOTES.md#검색), 화면·API 계약은 [저널 검색 팝업 spec](migration/journal/screen-spec.md#저널-엔트리-검색-새-창-journal-entry-search-popup), 로컬 실행·검증 기록은 [DEV NOTES](DEV_NOTES.md#로컬-elasticsearch-검색-투영)에서 관리한다.

## 구성요소의 역할

| 구성요소 | 맡는 일 |
|---|---|
| MariaDB 원본 | 엔트리·Reflection 원본과 관계를 보관하고, 최종 조회의 소유권·기간·태그·상태·제목 조건과 정렬을 적용한다. |
| Elasticsearch | 한국어 텍스트를 분석해 키워드에 맞는 엔트리 ID를 찾고, 요청한 경우 검색 일치 위치와 관련 구절을 제공한다. |
| Outbox | 엔트리별 색인 요청 버전·반영 버전·재시도 상태를 DB에 보관한다. |
| 워커 | Outbox의 미반영 작업을 읽고 최신 원본을 Elasticsearch에 반영한다. |
| 검색 서비스 | 해당 사용자의 미반영 작업을 확인하고 ES 후보 조회와 DB 최종 조회를 연결한다. |
| 검색 팝업 | URL의 검색 조건으로 API를 호출하고 결과·일치 위치·관련 구절을 표시한다. |

키워드 검색은 월간 목록 캐시와 분리되어 있고, 키워드 결과 캐시를 사용하지 않는다. 날짜·제목에 따른 최종 표시 순서는 기존 DB 정렬을 따른다.

## 검색을 이해하는 용어

**문서와 색인**: ES에서 검색하는 한 단위가 문서다. 이 검색에서는 결과 행의 기준이 되는 일기·꿈 글을 Primary 엔트리라고 부르며, 엔트리 하나가 검색 문서 하나에 대응한다. 이 문서들을 모아 검색하도록 관리하는 공간을 색인 또는 index라고 한다.

**토큰과 역색인**: 문장을 분석해 얻는 검색 단위가 토큰이다. ES는 토큰마다 그 토큰을 가진 문서들을 찾아갈 수 있는 역색인을 만든다. 검색어도 분석한 뒤 이 구조에서 관련 문서를 찾는다. 일반적인 동작 원리는 [Elastic의 전문 검색 설명](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/full-text-search.html)을 참고한다.

**Nori 분석**: 한국어 문장을 검색 단위로 분석하는 과정이다. 현재 `korean` 분석기는 `nori_tokenizer`와 소문자 변환, `nori_part_of_speech` 필터를 사용한다. Nori의 기본 합성어 분해 방식은 `discard`이며, 품사 필터는 조사 등 기본 제외 품사를 제거한다. 따라서 키워드 검색은 문자열의 일부분을 그대로 찾는 `LIKE`와 결과가 다를 수 있다. 자세한 설정 의미는 [Nori tokenizer](https://www.elastic.co/guide/en/elasticsearch/plugins/8.19/analysis-nori-tokenizer.html)와 [품사 필터](https://www.elastic.co/guide/en/elasticsearch/plugins/8.19/analysis-nori-speech.html)를 참고한다.

**검색 투영**: 원본에서 검색에 필요한 부분을 뽑아 만든 데이터다. DreamDiary의 ES 문서는 이 역할을 하며, DB의 저장 HTML과 별도로 본문 텍스트를 담는다.

**매핑과 alias**: 매핑은 각 필드의 자료형과 분석 방법을 정하는 설정이다. Alias는 앱이 색인에 접근할 때 사용하는 이름이다. 현재 색인은 `dreamdiary-journal-entry-v1`, alias는 `dreamdiary-journal-entry`이고, 매핑 원본은 [journal-entry-v1.json](../app/backend/src/main/resources/search/journal-entry-v1.json)이다.

**Outbox**: 원본 변경과 함께 DB에 남기는 검색 반영 작업 목록이다. 엔트리 ID와 버전·처리 상태를 보관하며, 본문이나 사용자 ID를 이 목록에 복제하지 않는다. 같은 엔트리의 변경 요청은 최신 요청 버전으로 합쳐 처리한다.

## 검색 문서와 검색 범위

활성 일자와 활성 챕터에 속한 일기·꿈 엔트리가 검색 대상이다. 문서는 엔트리 ID·작성자·콘텐츠 타입·제목·본문 텍스트·직접 연결된 Reflection 본문 목록·삭제 여부를 담는다.

| 입력 또는 데이터 | 처리 방식 |
|---|---|
| 키워드 입력 `searchKeywords` | ES에서 제목·본문·직접 연결된 Reflection 본문을 형태소 검색한다. |
| 제목 전용 입력 `title` | MariaDB에서 제목의 부분 문자열을 검색한다. |
| 기간·태그·상태 등 조건 | 기존 MariaDB 조회 조건으로 최종 결과를 제한한다. |
| 직접 연결된 Reflection | 같은 작성자가 소유한 활성 Reflection의 본문을 대상 엔트리의 검색 문서에 포함한다. 결과 행은 대상 엔트리다. |
| Reflection 제목·하위 Reflection·태그 프로필 본문 | 이 키워드 색인에 포함하지 않는다. |

키워드 항목들은 AND로 결합한다. 각 항목을 분석해 나온 단어들은 제목·본문·Reflection 본문 중 한 필드에서 모두 만족해야 한다. 서로 다른 키워드 항목은 서로 다른 필드에서 일치할 수 있다. Reflection 본문은 배열 필드이므로 한 항목의 단어들이 여러 직접 Reflection에 걸쳐 일치할 수도 있다.

본문과 Reflection은 jsoup으로 HTML fragment의 표시 텍스트를 추출한 뒤 색인한다. HTML 태그·속성·script/style 데이터는 제외하고 블록 경계는 공백으로 구분한다. DB의 저장 HTML은 보존한다.

목록 API·TXT 내보내기·키워드가 있는 연간 조회가 같은 키워드 검색 경로를 사용한다. 키워드가 없는 조회는 기존 DB 조회 경로를 사용한다.

## 저장에서 색인 반영까지

```mermaid
flowchart TD
    A[저널 저장 또는 수정과 삭제] --> B
    subgraph TX[같은 MariaDB 트랜잭션]
        B[원본 변경] --> C[Hibernate 이벤트로 outbox 요청 기록]
    end
    C --> D[커밋된 미반영 작업을 워커가 조회]
    D --> E[DB에서 최신 원본과 직접 Reflection 재조회]
    E --> F[검색 문서 생성과 HTML 텍스트 추출]
    F --> G[Elasticsearch 반영과 refresh 대기]
    G --> H[성공한 버전을 outbox에 반영 완료로 기록]
```

원본 변경과 outbox 요청은 같은 JDBC 연결·트랜잭션에서 처리한다. 원본 저장이 롤백되면 요청도 함께 롤백된다. 커밋 뒤 워커가 원본을 다시 읽으므로 outbox에 본문을 복제할 필요가 없다. Reflection의 연결 대상을 바꾸면 이전 대상과 새 대상 모두 갱신을 요청한다.

워커는 원본 저장과 별도의 트랜잭션에서 대기 행을 잠그고 처리한다. ES 쓰기는 outbox 요청 버전을 외부 버전 `external_gte`로 전달하고, `refresh=wait_for`로 검색에서 관측할 수 있게 된 뒤 반영 완료를 기록한다. ES 호출 동안 같은 엔트리의 outbox 행 잠금을 유지하므로 해당 엔트리의 후속 변경 요청이 잠시 기다릴 수 있다.

실패한 요청은 DB에 남기고 지연 재시도한다. 프로세스가 재시작되어도 남아 있는 작업을 이어 처리하며, ES 반영 후 DB 완료 기록 전에 중단된 작업도 같은 버전으로 재처리할 수 있다.

삭제되거나 검색 대상에서 제외된 엔트리는 ES에 `deleted=true`인 삭제 표식을 남긴다. 이 표식은 본문·작성자를 비우면서 버전을 보존해, 오래된 요청이 삭제 전 내용을 다시 살리는 것을 막는다.

이벤트 관측은 Hibernate 쓰기 경로에 적용된다. 네이티브 SQL이나 bulk DML로 원본을 쓰는 경로를 추가할 때는 같은 트랜잭션에서 명시적으로 outbox 요청을 기록해야 한다.

## 검색 요청에서 화면 표시까지

```mermaid
sequenceDiagram
    participant UI as 검색 팝업
    participant APP as 검색 서비스
    participant DB as MariaDB
    participant ES as Elasticsearch
    UI->>APP: 검색 조건과 키워드
    APP->>DB: 현재 사용자의 미반영 작업 확인과 대기
    APP->>ES: 작성자와 타입을 제한한 키워드 검색
    ES-->>APP: 후보 ID와 요청한 검색 일치 정보
    APP->>DB: 미반영 작업 재확인
    Note over APP,DB: 새 작업이 관측되면 반영 대기 후 ES 후보부터 다시 조회
    APP->>DB: 후보에 소유권과 조건을 적용하고 정렬하여 원본 조회
    DB-->>APP: 최종 결과
    APP-->>UI: 결과와 검색 일치 정보
```

서버가 인증된 사용자의 소유권 조건을 정한다. ES에서도 작성자·콘텐츠 타입·`deleted=false`를 필터하고, DB 최종 조회에서도 소유권과 활성 범위를 확인한다. 클라이언트가 ES 후보 ID를 지정하는 방식은 사용하지 않는다.

ES는 PIT와 `search_after`로 여러 페이지의 후보를 끝까지 읽는다. PIT는 후보 조회에 사용할 검색 시점을 유지하고, `search_after`는 앞 페이지 다음부터 읽는 기준을 제공한다. 기본 검색 건수나 10,000건 상한에 맞춰 결과를 잘라 반환하지 않는다.

DB 단계에서는 ID·정렬값을 먼저 조회한 뒤 엔트리를 일괄 읽고 그 순서로 응답을 조립한다. 두 조회와 DTO 매핑은 같은 읽기 전용 REPEATABLE READ 트랜잭션에서 수행한다. ES의 관련도 점수로 화면 순서를 바꾸지 않는다.

## 저장 직후의 최신성과 장애 처리

DB 커밋과 ES 반영은 서로 다른 시점에 일어난다. 검색 서비스는 조회 전 해당 사용자의 미반영 작업이 없어질 때까지 기본 최대 3초 기다린다. ES 조회 뒤에도 다시 확인하고, 그 사이 새 작업이 관측되면 같은 한도 안에서 반영을 기다린 뒤 ES 후보부터 다시 조회한다. ES 최신성 확인을 마친 뒤 DB 읽기 트랜잭션을 시작한다.

이 3초는 **미반영 작업을 기다리는 한도**다. ES 통신·후보 페이지 조회·DB 최종 조회를 모두 포함한 API 전체 응답 시간의 상한을 뜻하지 않는다. ES 조회와 DB 읽기를 하나의 분산 트랜잭션으로 묶는 구조도 아니다.

| 상태 | 동작 |
|---|---|
| 색인 준비 완료이며 미반영 작업 없음 | ES 후보와 DB 최종 조회를 수행한다. 조건에 맞는 글이 없으면 정상 0건이다. |
| 사용자의 미반영 작업 존재 | 반영을 기다리고 한도가 지나면 HTTP 503으로 알린다. |
| 초기 색인 또는 전수 재색인 미완료 | 준비 미완료로 HTTP 503을 반환한다. |
| ES 장애·검색 timeout·부분 shard 실패 | 검색 실패로 처리한다. DB 키워드 검색으로 우회하거나 정상 0건으로 바꾸지 않는다. |

검색 팝업은 실패 시 직전 응답의 목록·검색어·일치 표시를 함께 보존한다. 동기화 지연과 준비 미완료는 `JOURNAL_SEARCH_NOT_READY`, 검색 장애는 `JOURNAL_SEARCH_UNAVAILABLE` 코드로 구분한다.

## 검색 일치 표시와 하이라이트

검색 팝업은 `includeSearchMatches=true`로 일치 표시 정보를 요청한다. 서버는 ES의 named query 결과로 키워드별 일치 필드인 제목·본문·Reflection을 구분하고, unified highlighter로 관련 구절을 얻는다. DB 최종 필터를 통과한 결과에만 이 정보를 결합한다. TXT·연간 조회는 이 표시 정보를 요청하지 않는다.

구절은 필드별 120자 기준 최대 2개이며 앞 20,000자를 분석하는 한도가 있다. 구절이 없어도 일치 필드 정보는 보존한다. **하이라이트는 관련 단어를 보여주는 표시**이며 모든 검색 조건이 같은 문장이나 같은 Reflection에서 만족했다는 증거는 아니다. 특정 Reflection ID로 연결하는 기능도 제공하지 않는다.

ES 구절은 HTML 인코딩과 고정 강조 태그 해석을 거쳐 `{text, matched}` 조각으로 변환한다. 화면은 텍스트를 바인딩하고 일치 조각만 강조한다. 검색 결과의 원본 HTML과 복사·TXT 출력은 기존 내용을 사용한다.

## 로컬 구성과 재색인

현재 로컬 구성은 MariaDB·DreamDiary 앱·Elasticsearch와 Nori다. ES는 별도 프로세스이며 loopback `127.0.0.1:9200`에서 접근한다. 설치된 노드는 8.19.25이고 앱의 공식 Java API client와 REST client는 8.10.4다. 앱과 ES가 함께 실행되어야 키워드 검색과 지속적인 색인 반영을 사용할 수 있다.

전수 재색인은 원본과 기존 outbox 버전을 이용해 검색 투영을 다시 반영하는 작업이다. 초기화 상태를 미완료로 바꾸고 모든 요청의 반영을 확인한 뒤 준비 완료로 전환한다. 기존 outbox 버전과 ES 삭제 표식을 보존한다. 검색 본문 변환 변경을 적용할 때는 앱을 종료해 이전 워커의 쓰기를 멈춘 뒤 새 코드로 재색인하고 앱을 재기동한다.

상태 확인은 `journalSearchStatus`, 전수 재색인은 `journalSearchReindex`, 앱 기동은 `localAppRun` Gradle 작업을 사용한다. 실행 조건과 복구 절차는 [로컬 유지보수 계약](spec/DESIGN_NOTES.md#로컬-유지보수-명령)과 [로컬 실행 기록](DEV_NOTES.md#로컬-elasticsearch-검색-투영)을 따른다.

## 구현을 따라 읽는 순서

| 관심사 | 구현 위치 |
|---|---|
| 키워드 조회 진입과 결과 결합 | [JournalEntryService](../app/backend/src/main/java/io/nicheblog/dreamdiary/feature/journal/entry/service/JournalEntryService.java)의 `getListDtoByUser` |
| 사용자별 최신성 대기와 오류 처리 | [JournalSearchQueryService](../app/backend/src/main/java/io/nicheblog/dreamdiary/feature/journal/search/service/JournalSearchQueryService.java) |
| ES 조건·페이지 조회·일치 정보·버전 쓰기 | [JournalSearchElasticsearchIndex](../app/backend/src/main/java/io/nicheblog/dreamdiary/infrastructure/search/journal/JournalSearchElasticsearchIndex.java) |
| DB 최종 필터·정렬·원본 읽기 | [JournalEntryKeywordReadService](../app/backend/src/main/java/io/nicheblog/dreamdiary/feature/journal/entry/service/JournalEntryKeywordReadService.java)와 [JournalEntryKeywordReadRepository](../app/backend/src/main/java/io/nicheblog/dreamdiary/feature/journal/entry/repository/JournalEntryKeywordReadRepository.java) |
| 원본 변경과 outbox 요청 연결 | [JournalSearchOutboxIntegrator](../app/backend/src/main/java/io/nicheblog/dreamdiary/infrastructure/search/journal/JournalSearchOutboxIntegrator.java) |
| Outbox 처리·잠금·반영 완료·재시도 | [JournalSearchOutboxRepository](../app/backend/src/main/java/io/nicheblog/dreamdiary/infrastructure/search/journal/JournalSearchOutboxRepository.java)와 [JournalSearchWorker](../app/backend/src/main/java/io/nicheblog/dreamdiary/feature/journal/search/service/JournalSearchWorker.java) |
| 원본에서 검색 텍스트 생성 | [JournalSearchJdbcDocumentSource](../app/backend/src/main/java/io/nicheblog/dreamdiary/infrastructure/search/journal/JournalSearchJdbcDocumentSource.java) |
| 검색 문서의 필드와 분석 설정 | [journal-entry-v1.json](../app/backend/src/main/resources/search/journal-entry-v1.json) |
| 검색 팝업과 일치 표시 | [JournalEntrySearchPage.vue](../app/frontend-vue/src/features/journal/entry/JournalEntrySearchPage.vue) |
