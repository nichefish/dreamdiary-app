# 관리자 화면 스펙 (Admin Screen Spec)

> 라우트: `app/frontend-vue/src/app/router/index.ts`
> 전체 라우트 목록: `docs/migration/vue-screen-overview.md`
> 모든 관리자 화면은 `DefaultLayout` 하위, `MNGR` 권한 필요.
> 웹 수정 폼·설정·정렬의 명시적 저장과 삭제는 [공통 확인 대기 계약](../common/interaction-spec.md#crud-수정삭제-확인)을 따른다. 계정 잠금 해제·비밀번호 초기화도 수정 확인을 사용한다. 신규 등록·즉시 토글·드래그 정렬은 기존 흐름을 유지한다.
> 관리자 화면 본문 상단은 breadcrumb와 중복되는 화면 제목·설명문을 렌더링하지 않는다. 화면 설명은 `menu.menu_description`을 SSOT로 삼아 공통 breadcrumb 하단에 표시하고, 본문 상단에는 필요한 액션 버튼만 표시한다.
> 관리자 화면의 API 결과 메시지는 서버 `message`를 우선 표시하고, 서버 메시지가 없을 때는 현재 locale의 클라이언트 카탈로그 메시지를 fallback으로 표시한다. 메뉴 확장 방식 선택지도 현재 locale 변경에 반응해 갱신한다. 계정·코드·메뉴·게시판 그룹·사용자 그룹·로그 목록 조회 실패는 `store.error`로 표시하며 정상 빈 목록과 구분하고, 실패 시 직전 성공 목록을 유지한다.

## 라우트·화면 매핑

| 화면 | Vue route | Vue view | 구현 |
|------|-----------|----------|------|
| 사이트 관리 | `/admin` | `AdminPage.vue` | ✓ |
| 인증 정책 관리 | `/admin/auth-policy` | `AuthPolicyPage.vue` | ✓ |
| 게시판 그룹 관리 | `/admin/board-group` | `BoardGroupAdminPage.vue` | ✓ |
| 코드 관리 | `/admin/code` | `CodeAdminPage.vue` | ✓ |
| 템플릿 관리 | `/admin/tmplat` | `TmplatAdminPage.vue` | ✓ |
| 메뉴 관리 | `/admin/menu` | `MenuAdminPage.vue` | ✓ |
| 사용자 그룹 관리 | `/admin/user-groups` | `UserGroupAdminPage.vue` | ✓ |
| 계정 관리 | `/admin/users` | `UserAdminPage.vue` | ✓ |
| 로그 관측 | `/admin/log` | `LogAdminPage.vue` | ✓ |
| 사용자별 로그 통계 | `/admin/log/stats-user` | `LogAdminPage.vue` (route로 분기) | ✓ |
| 계정 신청 승인 관리 | `/admin/users?tab=signup` (계정 관리 탭) | `UserSignupApprovalList.vue` | ✓ |

---

## 사이트 관리 (`admin-page`)

**Vue view**: `app/frontend-vue/src/features/admin/AdminPage.vue`  
**스토어**: `features/admin/stores/adminPage.ts` / **타입**: `features/admin/types/adminPage.types.ts`

**기능**:
- 사이트 관리 본문 상단에는 `일반 관리` / `AI 관리` 탭을 표시한다.
  - 탭 마크업·여백은 저널 일자 뷰 툴바(`JournalDayViewToolbar`)와 동일 골격이다: `admin-view-toolbar` 래퍼 + `nav nav-tabs nav-tabs-line ps-5 mt-5 mb-0`(헤더와의 상단 간격 `mt-5`).
  - 기본 진입(`/admin`)은 `일반 관리` 탭이다.
  - `AI 관리` 탭은 `/admin?tab=ai`, `일반 관리` 탭은 `/admin?tab=general` query로 상태를 유지한다.
- 화면 설명은 `ADMIN_PAGE` 메뉴의 `menuDescription`으로 breadcrumb 하단에 표시한다. 본문 상단 전용 새로고침 버튼은 두지 않는다(브라우저 새로고침 또는 진입·탭 전환 시 자동 조회).
- `일반 관리` 탭:
  - 운영 도구 모음 (캐시 관리, 공휴일 동기화, Notion 요청)
  - 권한 정보 표시
  - 탭 진입·전환 시 bootstrap 데이터(권한/meta)를 조회한다.
- 캐시 목록 조회 → `GET /api/cache/cache-active-map`
- 캐시 초기화 → `POST /api/cache/cache-evict` / `POST /api/cache-clear`
- `AI 관리` 탭:
  - AI Embedding Backfill → `GET /api/admin/journal-entry-embeddings/stats`, `POST /api/admin/journal-entry-embeddings/sync`, `POST /api/admin/journal-entry-embeddings/requeue-failed`
  - Chat RAG settings card → `GET`/`PATCH /admin/chat/settings` (`rag_enabled`, `rag_top_k`, `rag_min_score`, `rag_summary_top_k`, `rag_synthesis_top_k`, `rag_stance_top_k`, `rag_synthesis_min_score`); under Ollama health on AI tab.
  - Entity Queue Backfill → `GET /api/admin/journal-entry-entities/stats`, `POST /api/admin/journal-entry-entities/sync`, `POST /api/admin/journal-entry-entities/requeue-failed`
  - `GET /api/admin/ollama/health` 상태를 AI 관리 탭의 Embedding 섹션 상단에 표시한다.
  - 탭 진입·전환 시 embedding/entity stats·Ollama health·RAG settings를 조회한다. Embedding/Entity 카드 안의 Refresh는 해당 섹션만 재조회한다.
  - AI 관리 탭은 AI Embedding Backfill / Entity Queue Backfill 카드를 5:5 컬럼으로 배치한다.
  - 서버 기동 시 `app.journal.embedding.sync-on-startup`(기본 `true`)이고 `aiEnabled`가 ON이면 Admin Sync Entries와 동일한 embedding queue sync job을 자동 enqueue (`DreamdiaryInitializer`). OFF면 기동 sync·Admin Sync Entries·임베딩 워커와 개체(entity) 카탈로그 enqueue·스케줄러·워커를 함께 실행하지 않고(양 파이프라인은 `aiEnabled` 공통 게이트를 큐 서비스 진입점에서 적용) Sync Entries/Requeue Failed 버튼을 비활성화한다.
  - `JOURNAL_ENTRY_EMBEDDING_SYNC` 실행 스레드의 p6spy statement SQL은 DEBUG로 남긴다. 요청 스레드 SQL은 INFO를 유지한다.
  - 전수 sync는 챕터와 기존 임베딩 행을 배치 조회하고 진행 하트비트는 50건마다 갱신한다. 단건 적재 경로의 flush 계약은 그대로다.
  - `total` = active journal entry count (Entries baseline)
  - `queueRows` / `unqueuedEntries` = queue table row count / entries not yet queued
  - progress bars use entry coverage (`embedded/total`, `synced/total`)
- Embedding/Entity 백필은 서버 스케줄러·워커에서 비동기 처리한다. Admin 화면을 떠나도 작업은 계속된다.
  - `syncRunning` / pending / processing 중이면 탭과 무관하게 상단 백그라운드 안내 배너 표시
  - "페이지를 떠나도 됨" 안내는 중복 노출하지 않고 상단 백그라운드 안내 배너에만 표시
  - Sync 성공 alert에 백그라운드 처리 문구 포함
  - Entity 섹션에 pending/processing 시 worker 상태 패널 표시 (Embedding과 동일 패턴)
  - `adminPage` store가 backfill 활성 시 5초 폴링을 유지하며, AdminPage unmount 후에도 SPA 내 다른 화면으로 이동해도 stats 갱신이 계속된다

---

## 인증 정책 관리 (`auth-policy`)

**Vue view**: `app/frontend-vue/src/features/admin/AuthPolicyPage.vue`  
**스토어**: `features/admin/stores/authPolicy.ts`

**기능**:
- 화면 설명은 `AUTH_POLICY` 메뉴의 `menuDescription`으로 breadcrumb 하단에 표시한다. 본문 상단 전용 새로고침 버튼은 두지 않는다.
- 인증 정책 단건 조회/수정 (싱글톤)
- `sessionTimeoutMinutes`: 사용자 체감 로그인 유지 시간(분). `HttpSession#setMaxInactiveInterval`, JWT access token `exp`, JWT 쿠키 max-age, JWT 검증의 `issuedAt + policyTimeout` 기준에 함께 적용
- `passwordHistoryCount`: 최근 비밀번호 재사용 제한 개수. 기본값은 `2`이며, `0`이면 현재 비밀번호/이전 비밀번호 이력 재사용 검사를 수행하지 않는다.
- IP 허용 정책, 허용 IP 목록 CRUD
- `GET /api/auth/policy` → 현재 정책 조회. 이 화면에 들어온 뒤 확인된 조회에 성공해야 편집과 저장을 열며, 실패하면 정책 조회만 다시 시도한다.
- `PUT /api/auth/policy` → 정책 수정

---


## 사용자 그룹 관리 (`user-group-admin`)

**Vue view**: `app/frontend-vue/src/features/admin/UserGroupAdminPage.vue`  
**스토어**: `features/admin/stores/userGroup.ts`

**기능**:
- 화면 설명은 `USER_GROUP` 메뉴의 `menuDescription`으로 breadcrumb 하단에 표시한다.
- 사용자 그룹 목록 조회/검색/페이지네이션 → `GET /api/user/groups`
- 그룹 상세(멤버십·부여 permission) → `GET /api/user/groups/{id}`. 등록·수정 폼의 인증, 상세와 로딩·실패는 최신 선택만 반영하며, 닫은 폼의 응답으로 다른 초안을 바꾸지 않는다.
- 그룹 등록/수정/삭제 → `POST /api/user/groups`, `PUT /api/user/groups/{id}`, `DELETE /api/user/groups/{id}`
- 권한 카탈로그 목록 → `GET /api/permissions`
- 시스템 롤(`USER`/`MNGR`/`DEV`)과 직교하는 축이다. 그룹에 permission을 부여하면 멤버의 유효 권한(롤∪그룹 합집합)에 반영된다.
- API는 `@PreAuthorize("hasAuthority('menu.admin.user_group')")` 이다.

## 게시판 그룹 관리 (`board-group-admin`)

**Vue view**: `app/frontend-vue/src/features/admin/BoardGroupAdminPage.vue`  
**스토어**: `features/admin/stores/boardGroup.ts`

**기능**:
- 등록은 저널 스레드·게시판·코드/계정 관리와 동형인 뷰 툴바(`board-group-view-toolbar`, `pe-5 mt-3 mb-1`)에 둔다. ASIDE·탭용 `mt-5` 빈 여백은 없다. 목록 카드는 `margin-top: 0`으로 툴바에 붙인다. 화면 설명은 `BOARD_ADMIN` 메뉴의 `menuDescription`으로 breadcrumb 하단에 표시한다. 본문 상단 전용 새로고침 버튼은 두지 않는다.
- 목록 관리 열의 ⋯ 컨텍스트 메뉴는 저널 일자·게시판 목록과 동일하게 Metronic `data-kt-menu`를 쓴다. `.table-responsive` overflow 클리핑은 `data-kt-menu-overflow="true"`(body portal)로 해결하며, 목록 렌더 후 `reinitMetronicAfterDom()`으로 재바인딩한다. 트리거 `@click.stop` 금지(KTMenu body 위임); 행 클릭이 있으면 `isMetronicMenuEventTarget` 가드. **변경 전**: Bootstrap `strategy:fixed` 땜빵으로 메뉴가 여러 행에서 열린 채 겹쳤다. 메뉴 관리 트리(Bootstrap·비테이블)와는 다른 계약이다.
- 게시판 그룹 목록/등록/수정/삭제. 가장 최근 목록 조회만 행·페이지·오류·로딩을 갱신하며, 조회 중에는 순서 저장을 잠근다.
- 게시판 등록은 게시판 기본 정보만 저장하고 PrefixScope를 사전 생성하거나 다른 게시판 목록을 공유하지 않는다. 첫 Prefix 등록 시 서버가 `GLOBAL + boardKey` Scope를 lazy 생성한다. 기존 `categoryGroupCode` 자유 입력과 목록 열, `prefixSourceBoardId` 공유 선택 행은 제거됐고 Scope 식별자는 관리 폼에 노출하지 않는다.
- `boardKey`는 게시글·attachable 연결·라우팅·GLOBAL PrefixScope가 공유하는 영속 content type이다. 수정 모달은 기존처럼 read-only로 표시하고, 서버도 생성 후 다른 값으로의 변경을 거부한다. 신규 등록은 고정 시스템 `ContentType`과 충돌하는 키를 거부한다.
- 목록 행의 ⋯ 컨텍스트 메뉴에서 `말머리 관리`를 선택하면 게시판 전용 Prefix 관리 모달을 연다. 모달은 비활성 포함 평면 목록과 이름·색상·정렬 순서 등록/수정, 사용/미사용 전환을 제공하며 삭제 대신 비활성화로 기존 게시글 참조를 보존한다(✓).
- 열린 말머리 관리 창에는 해당 창의 마지막 조회 결과·오류·로딩만 표시한다. 창을 다시 열면 같은 게시판이어도 새로 조회한다. 변경 저장에 성공하면 편집을 종료하고, 뒤따른 목록 갱신 오류는 마지막 목록과 함께 표시한다. 다시 시도는 목록만 조회한다.
- 기존 공통 코드에서 이관된 게시판은 boardKey별로 복제된 Prefix를 즉시 관리할 수 있고, Prefix가 없는 신규 게시판은 같은 모달에서 첫 Prefix를 등록한다.
- 관리자 Prefix 조회 응답은 Scope 내부 ID나 공유 메타데이터를 노출하지 않는다. 생성·수정·활성 변경은 게시판 ID로 boardKey를 확정한 뒤 해당 `GLOBAL + boardKey` Scope 소속 Prefix에만 허용한다.
- 변경 전에는 여러 게시판이 Scope 하나를 공유해 공동 반영 경고를 표시했다. 변경 후 게시판 목록은 서로 독립적이며 관리 모달에서 공유 경고·연결 변경·병합 UI를 제공하지 않는다.
- 사용/미사용 토글
- 위/아래 이동 버튼으로 현재 페이지의 정렬 순서를 바꾸고 별도 저장
- API: `GET/POST /api/board/groups`, `POST/DELETE /api/board/groups/{id}`, `POST .../use|unuse`, `PUT .../sort-orders`, `GET/POST /api/board/groups/{id}/prefixes`, `PUT /api/board/groups/{id}/prefixes/{prefixId}`, `PATCH .../{prefixId}/active`

---

## 코드 관리 (`code-admin`)

**Vue view**: `app/frontend-vue/src/features/admin/CodeAdminPage.vue`  
**스토어**: `features/admin/stores/codeAdmin.ts`

**기능**:
- 분류 코드 등록은 저널 스레드·게시판과 동형인 뷰 툴바(`code-admin-view-toolbar`, `pe-5 mt-3 mb-1`)에 둔다. ASIDE·탭용 `mt-5` 빈 여백은 없다. 목록 카드는 `margin-top: 0`으로 툴바에 붙인다. 화면 설명은 `CODE_ADMIN` 메뉴의 `menuDescription`으로 breadcrumb 하단에 표시한다. 본문 상단 전용 새로고침 버튼은 두지 않는다.
- 분류 목록·상세 아이템 관리 열의 ⋯ 컨텍스트 메뉴는 저널 일자·게시판 목록과 동일하게 Metronic `data-kt-menu` + `data-kt-menu-overflow="true"`를 쓴다. 메뉴 클릭은 행의 상세/아이템 수정 이동으로 전파하지 않으며, 분류·상세 목록 렌더 후 `reinitMetronicAfterDom()`으로 재바인딩한다. 트리거 `@click.stop` 금지(KTMenu body 위임); 행 클릭이 있으면 `isMetronicMenuEventTarget` 가드. **변경 전**: Bootstrap `strategy:fixed` 땜빵.
- 분류 코드(code_group) 목록/등록/수정/삭제
- 분류 코드별 상세 코드(code_item) 목록/등록/삭제. 마지막으로 연 그룹의 제목·항목·로딩·오류만 상세에 표시한다. 새 그룹 조회 중에는 항목 편집과 순서 저장을 노출하지 않는다.
- 상세 코드 정렬 순서 변경
- 상세 코드 등록/수정 시 다국어 번역명을 `로케일 select + 번역명` 행으로 관리한다. `+` 버튼으로 행을 추가하고 `-` 버튼으로 제거하며, 저장 시 남아 있는 행 전체가 해당 코드의 번역을 교체한다(제거한 행의 번역은 삭제된다). 레이블·placeholder·안내는 현재 locale의 클라이언트 카탈로그를 사용하고, 번역이 없는 locale 은 한국어 `codeName` 을 fallback 으로 사용한다.
  - **변경 전**: 영문 전용 단일 입력(`codeNameEn`)이었고, 서버는 `locale='en'` 한 건만 저장했다. `saveI18n()`이 기존 번역을 전부 지운 뒤 en 만 다시 써서, en 이외 locale 행은 저장할 때마다 유실됐다. **변경 후**: DTO 계약이 `i18nNames: Map<locale, 번역명>`으로 일반화되어 어떤 locale 도 보존된다. 읽기 모델 `CodeLookupItem.i18nNames` 와 같은 모양이다.
  - 로케일 선택지는 `SUPPORTED_LOCALES`(`shared/i18n/stores/locale.ts`)에서 기준 로케일 `ko` 를 제외한 값이다. 지원 로케일을 추가하면 코드 수정 없이 선택지에 반영된다. 현재는 `ko`,`en` 만 지원하므로 선택 가능한 값은 `en` 뿐이다.
  - `ko` 는 `code_item.code_name` 이 단일 원천이므로 `code_item_i18n` 과 번역명 목록에서 제외한다. 한국어는 `코드명` 필드가 담당한다. 서버는 `ko` 가 들어와도 저장하지 않고 경고 로그를 남긴다.
  - 같은 locale 행은 중복될 수 없다(`code_item_i18n` 복합 PK). 이미 사용 중인 locale 은 다른 행의 select 선택지에서 제외하고, 남은 로케일이 없으면 `+` 버튼을 비활성화한다.
  - 폼 전송은 기존 `FormData`(@ModelAttribute 바인딩)를 유지하며 `i18nNames[<locale>]=<번역명>` 형식을 사용한다.
- 다국어 번역은 `code_item_i18n` 테이블(code_item_id, locale, code_name 복합PK)에 저장. 현재 `en` 언어만 지원.
- API: `GET/POST /api/code/groups`, `GET/PATCH/DELETE /api/code/group/{id}`
- API: `GET/POST /api/code/items`, `GET/DELETE /api/code/item`, `PUT /api/code/items/sort-orders`

---

## 템플릿 관리 (`tmplat-admin`)

**Vue view**: `app/frontend-vue/src/features/admin/TmplatAdminPage.vue`  
**스토어**: `features/admin/stores/tmplat.ts`

**기능**:
- 저널 엔트리 작성 에디터에서 드롭다운으로 골라 삽입하는 전역 공용 템플릿을 관리한다. 평면 단일 목록으로 `제목 + HTML 내용` 한 쌍을 등록/수정/삭제한다. 그룹·분류 계층은 없다.
- 템플릿 등록 버튼은 코드 관리와 동형인 뷰 툴바(`tmplat-admin-view-toolbar`, `pe-5 mt-3 mb-1`)에 둔다. ASIDE·탭용 `mt-5` 빈 여백은 없다. 목록 카드는 `margin-top: 0`으로 툴바에 붙인다. 화면 설명은 `TMPLAT_ADMIN` 메뉴의 `menuDescription`으로 breadcrumb 하단에 표시한다.
- 목록 열: 번호·제목·정렬·사용 여부·관리(⋯). ⋯ 컨텍스트 메뉴는 코드 관리와 동일하게 Metronic `data-kt-menu` + `data-kt-menu-overflow="true"`를 쓰고, 목록 렌더 후 `reinitMetronicAfterDom()`으로 재바인딩한다. 행 클릭은 수정 모달을 열되 `isMetronicMenuEventTarget` 로 메뉴 클릭을 가드한다.
- 등록/수정 모달: `제목`(text) + `내용`(공용 `RichEditor`, height 320) + `정렬 순서`(number) + `사용 여부`(switch). 폼 전송은 `FormData`(@ModelAttribute 바인딩).
- 신규·수정·닫기·화면 이탈은 이전 편집 조회를 끝낸다. 최신 수정 요청의 대상이 확인될 때만 그 폼을 열며, 현재 조회에 실패하면 기존 오류 안내를 표시한다.
- 사용 여부(`useYn`)는 목록 노출용 플래그다. 에디터 소비 API는 `useYn=Y` 만 반환한다.
- API: `GET/POST /api/tmplats`, `GET/POST/DELETE /api/tmplat/{id}`, `GET /api/tmplats/active`(에디터 소비용, 인증 사용자).

---

## 메뉴 관리 (`menu-admin`)

**Vue view**: `app/frontend-vue/src/features/admin/MenuAdminPage.vue`  
**관련 컴포넌트**: `MenuAdminTreeNode.vue`  
**스토어**: `features/admin/stores/menuAdmin.ts`

**기능**:
- 화면 설명은 `MENU_ADMIN` 메뉴의 `menuDescription`으로 breadcrumb 하단에 표시한다. 본문 상단 전용 새로고침 버튼은 두지 않는다. 본문 보드(`menu-admin-board`)는 저널 일자 뷰 툴바·사이트 관리 탭과 동일하게 상단 `mt-5` 여백을 둔다.
- 메뉴 트리 2컬럼 구조 (사용자 메뉴 / 관리자 메뉴)를 유지하고, `sidebarVisibleYn=N` 메뉴는 하단 `숨김·시스템 메뉴` 섹션으로 분리 표시한다.
- 메뉴 등록/수정/삭제
- 하위 메뉴 추가, 사용 여부 토글
- 드래그로 순서를 변경한다. 저장 실패 시 직전 확인 순서로 복원하고 목록 복구 조회를 시도한다. 저장 성공 뒤 조회만 실패하면 저장된 순서는 유지하며, 다시 조회는 저장 없이 목록만 요청한다.
- 신규 메뉴는 기존 트리의 하위 메뉴로만 등록한다. 메인 메뉴 등록 버튼과 메뉴 유형 입력은 제공하지 않으며, 백엔드는 신규 등록을 `SUB`로 고정하고 상위 메뉴를 필수 검증한다. 신규 `MAIN`은 시드/마이그레이션으로만 추가한다.
- 관리자/사용자 메뉴 여부는 최상위 `MAIN` 메뉴의 `adminYn`으로만 판정한다. 개별 메뉴 등록/수정 폼은 `adminYn`을 직접 토글하거나 저장하지 않는다.
- 하위 메뉴를 다른 최상위 메뉴 계열로 이동하면 백엔드는 최상위 메뉴 기준 관리자/사용자 판정 캐시(`isMngrMenu`)를 무효화한다.
- 메뉴 등록/수정 모달은 사용 여부와 사이드바 표시 여부 토글, 상위 메뉴 읽기 전용 필드를 입력 높이 기준으로 세로 정렬한다. `sidebarVisibleYn=N`은 메뉴 테이블과 breadcrumb/권한/화면 메타 원천에는 남기되 사이드바 트리 렌더링에서 제외한다. `메뉴명`과 필수 `메뉴 라벨`은 기본 정보 row 안에서 병렬 입력으로 배치한다. `URL`은 `submenuExpandType=NO_SUB`일 때만 표시하고 필수로 받으며, 그 외 확장형 메뉴는 저장 시 URL을 빈 값으로 정규화한다. `미열람 카운트`는 스위치와 조건부 입력을 한 줄로 배치하며, 스위치 ON이면 카운트 이름 입력을 필수로 받는다.
- 메뉴 등록/수정 모달은 선택 메뉴의 `menuDescription`을 `메뉴 설명` textarea로 관리한다. 저장된 설명은 sidebar 메뉴 API 응답에 포함되고, 현재 route에 매칭된 메뉴의 설명이 공통 breadcrumb 하단에 표시된다. 설명이 비어 있으면 breadcrumb 하단 설명 영역은 렌더링하지 않는다.
- `protectedYn=Y`는 메뉴 자체의 수정·사용여부 변경·삭제와 자기 자신 드래그 이동을 막는 시스템 보호 의미다. 보호 메뉴는 drag source와 sibling drop target이 되지 않지만, 보호 메뉴 아래에도 하위 메뉴를 추가하거나 다른 하위 메뉴를 이동할 수 있다.
- **BOARD 확장 메뉴의 사이드바 하위 항목**: `submenuExpandType=BOARD` 메뉴(`일반게시판`)는 하위 메뉴를 menu 테이블에 두지 않는다. 게시판은 `board` 테이블이 소유하므로, 서버가 사이드바 조회 시 사용중(`useYn=Y`) 게시판을 `sortOrder` 순으로 `subMenuList` 에 주입한다(`MenuSiteMenuService.attachBoardSubMenus`). 각 게시판은 `/app/board/post/list.do?contentType=<boardKey>` URL 을 가진 `NO_SUB` 메뉴로 변환하며, 프론트 `urlMapping` 이 이를 `/board/<boardKey>` 라우트로 흡수한다. 변경 전에는 주입이 없어 BOARD 메뉴가 자식도 URL 도 없는 빈 메뉴였고, 게시판을 등록해도 사용자 화면에 나타나지 않았다(프론트는 `subMenuList` 가 있어야 아코디언으로 펼친다). BOARD 메뉴 자체는 링크 없이 아코디언 역할만 한다.
  - 캐시: 사이드바 메뉴 캐시(`userMenuList`/`userMenuMetaList`/`mngrMenuList`/`mngrMenuMetaList`)에 주입 결과가 함께 담긴다. 게시판 등록·수정·삭제·사용여부·정렬 변경 시 `BoardService` 후처리에서 이 캐시들도 무효화해야 새 게시판이 반영된다.
- `managementType=BOARD`는 게시판 관리가 내용을 소유하는 메뉴다. `MenuDto.getManagementType()`이 `submenuExpandType=BOARD` 여부로 파생하는 값이며 DB 컬럼이 아니다. 메뉴 관리에서는 행 우측 액션 영역에 넓은 `게시판 관리로 이동` 링크를 표시하고, **`...` 컨텍스트 메뉴도 함께 표시**한다(변경 전: 컨텍스트 메뉴를 숨기고 링크만 표시). BOARD 메뉴도 수정·사용여부 전환·삭제가 가능하며, 하위 메뉴 추가만 노출하지 않는다(백엔드 `MenuService`가 BOARD 부모 아래 하위 메뉴 등록을 거부). BOARD 메뉴 자체는 drag source가 될 수 있지만 하위 메뉴 생성 대상이나 sibling drop target은 되지 않는다.
- 메뉴 트리 행의 액션은 `...` 컨텍스트 메뉴로 제공한다. 메뉴 항목은 하위 메뉴 추가, 수정, 사용/미사용 전환, 삭제이며 각 항목은 시스템 보호 상태에 따라 비활성화한다.
- 메뉴 등록·수정 폼의 URL 레이블은 현재 locale의 `common.technical.url` 카탈로그를 사용하며 URL 입력·검증 계약은 유지한다.
- **메뉴명·설명 다국어**: 사이드바 메뉴명(`menuName`)과 설명(`menuDescription`)은 `menu_i18n (menu_id, locale)` 테이블에 locale 별 번역을 둔다. 한국어(ko)는 `menu.menu_name`/`menu.menu_description` 이 단일 원천이라 `menu_i18n` 에 저장하지 않는다. 조회 시 요청 locale(`Accept-Language` → `AcceptHeaderLocaleResolver`)의 번역이 있으면 그 값으로, 없으면 기본값으로 fallback 한다.
  - 사이드바 조회(`getUserMenuList`/`getUserMenuMetaList`/`getMngrMenuList`/`getMngrMenuMetaList`)는 트리를 재귀 지역화하며, `@Cacheable` 캐시 key 에 locale(`LocaleContextHolder.getLocale().getLanguage()`)을 포함해 언어별로 분리 캐시한다(변경 전: locale 무관 단일 엔트리라 먼저 접속한 언어가 전체에 노출되던 결함). `ko` 는 번역 조회 없이 원본을 반환한다.
  - 메뉴 관리 트리 조회(`menu-main-list` → `getMainMenuList`)도 같은 방식으로 지역화한다. 편집 폼은 이 목록이 아니라 상세 조회(`GET /menu/{id}`, 지역화하지 않음)를 원천으로 쓰므로, 트리에 번역이 보여도 수정 대상(ko 원본)과 어긋나지 않는다. 이 조회는 캐시가 없어 locale 별 캐시 key 가 필요 없다. 하위 메뉴 추가 시 `상위 메뉴` 읽기 전용 필드에는 트리의 번역된 이름이 표시되지만 저장 payload 에는 포함되지 않는다(표시 전용). `MenuAdminPage` 는 locale 변경을 watch 해 `fetchTree()` 로 트리를 재조회한다.
  - 관리 상세 조회(`GET /menu/{id}`)는 `MenuDto.i18nList`(locale 별 `menuName`/`menuDescription` 레코드 목록)를 함께 내려준다. 등록/수정은 폼에서 `i18nList[n].locale`/`menuName`/`menuDescription` 로 전송하며, 서버는 기존 번역을 전부 지우고 전달 목록으로 교체한다(번역명이 빈 행·`ko` 행은 제외). 저장 시 사이드바 캐시 4종을 무효화한다.
  - 메뉴 등록/수정 모달은 `메뉴 설명` 아래에 다국어 번역 영역을 둔다. 각 행은 `로케일 select + 번역된 메뉴명 + 번역된 설명`이며 `+`로 추가, `-`로 제거한다. 로케일 선택지는 `MENU_I18N_LOCALE_OPTIONS`(= `SUPPORTED_LOCALES` − `ko`)이고, 이미 다른 행이 쓰는 로케일은 select에서 제외하며 남은 로케일이 없으면 `+`를 비활성화한다(같은 locale 중복 불가 — 복합 PK). 레이블·placeholder·안내는 현재 locale의 클라이언트 카탈로그를 사용한다.
  - 클라이언트 `localeStore.setLocale`은 catalog 재로드 후 `menuStore.refreshMenu()`로 사이드바를 재조회해 새 언어의 메뉴명/설명을 반영한다(모듈 순환 회피 위해 지연 import). 재조회 실패는 콘솔 경고로 남기고 기존 메뉴를 유지한다.
  - i18n 계약을 `code_item` 처럼 `Map<locale, 번역명>` 이 아니라 `List<MenuI18nDto>` 레코드로 둔 이유: 메뉴는 번역 필드가 `menuName`+`menuDescription` 둘이라, 맵 두 개로 쪼개면 두 맵의 locale 키 집합이 어긋난 고아 행이 생길 수 있어서다.
  - locale 전환 시 사이드바 반영: 클라이언트 `setLocale` 이 메뉴 재조회를 트리거해야 새 언어가 사이드바에 나타난다(서버 캐시는 locale 별로 분리되어 있으므로 재조회만으로 반영됨).
- `submenuExpandType=NO_SUB`는 해당 메뉴가 하위 메뉴를 생성하거나 이동받을 수 없는 leaf 메뉴임을 의미한다. `submenuExpandType=BOARD`도 게시판 관리 소유 메뉴이므로 하위 메뉴 추가 액션과 상위 메뉴 후보, 트리 이동 대상 부모에서 제외한다.
- 메뉴 트리의 보호/숨김 아이콘은 Bootstrap tooltip을 `v-tooltip` directive로 활성화한다. `protectedYn=Y` 메뉴는 `bi-shield-lock text-warning`와 `시스템 보호 메뉴`로 표시하며, `sidebarVisibleYn=N` 메뉴는 `bi-eye-slash text-muted`와 `사이드바 숨김 메뉴`로 표시한다. 아이콘 hover cursor는 도움말(`help`)이다.
- 하위 메뉴 등록/수정 모달의 상위 메뉴는 호출한 부모 또는 기존 부모를 읽기 전용으로 표시한다. 상위 메뉴 변경은 트리 드래그 앤 드롭과 `PUT /api/menus/tree` 전용이며, 일반 수정 API는 `parentMenuId` 변경 요청을 거부한다.
- API: `GET /api/menus`, `POST/GET/PATCH/DELETE /api/menu(s)/{id}`, `PUT /api/menus/sort-orders`, `PUT /api/menus/tree`

---

## 계정 관리 (`user-admin`)

**Vue view**: `app/frontend-vue/src/features/admin/UserAdminPage.vue`  
**스토어**: `features/admin/stores/userAdmin.ts`

**기능**:
- 계정 등록은 저널 스레드·게시판·코드 관리와 동형인 뷰 툴바(`user-admin-view-toolbar`, `pe-5 mt-3 mb-1`)에 둔다. ASIDE·탭용 `mt-5` 빈 여백은 없다. 목록 카드는 `margin-top: 0`으로 툴바에 붙인다. 화면 설명은 `USER_ACCOUNT` 메뉴의 `menuDescription`으로 breadcrumb 하단에 표시한다. 본문 상단 전용 새로고침 버튼은 두지 않는다.
- 목록 관리 열의 ⋯ 컨텍스트 메뉴는 저널 일자·게시판 목록과 동일하게 Metronic `data-kt-menu` + `data-kt-menu-overflow="true"`를 쓴다. 목록 렌더 후 `reinitMetronicAfterDom()`으로 재바인딩한다. 트리거 `@click.stop` 금지(KTMenu body 위임); 행 클릭이 있으면 `isMetronicMenuEventTarget` 가드. 본인 계정(isMe) 삭제는 disabled다. **변경 전**: Bootstrap `strategy:fixed` 땜빵(메뉴 관리와 동일하다는 주석은 사실이 아니었다).
- 계정 목록 조회/검색/권한 필터
- 목록의 계정 표시는 아바타 옆에 `아이디 (이름)` 한 줄로 표시한다. 이름은 기존과 같이 `userNm`, `nickname`, `-` 순으로 선택한다.
- 계정 상세/등록/수정 (프로필·고용정보 서브폼 포함). 상세는 마지막으로 선택한 계정의 데이터·로딩·실패만 반영한다. 등록·수정 폼의 인증과 초기 조회는 마지막 선택에만 적용하며, 닫은 폼을 이전 응답으로 다시 열지 않는다.
- 목록·상세의 잠금 상태는 `user_state.locked_yn`을 조회 DTO의 `lockedYn`으로 매핑한 서버 확정값을 사용한다.
- 잠긴 계정의 상세에는 `잠금 해제` 버튼을 표시한다. Swal 확인을 취소하면 상태를 유지하고, 확인하면 `menu.admin.user_account` 권한으로 `POST /api/users/{id}/unlock`을 호출한다. 확인창부터 요청·결과 안내·갱신이 끝날 때까지 중복 해제를 막는다. 성공 안내 확인 뒤 현재 검색·권한 필터·페이지의 목록과 같은 계정의 열린 상세를 다시 조회하며, 요청 중 상세를 닫거나 다른 계정을 열면 이전 응답이 상세를 바꾸지 않는다. 실패하면 기존 상태와 서버 오류 안내를 유지한다.
- 관리자 잠금 해제는 잠금 플래그와 실패 횟수·실패 집계 시작 시각·잠금 만료 시각을 초기화한다. 기존 해제 동작에 따라 최종 로그인 시각을 현재로 갱신하여 장기 미접속 판정도 해소한다. 비밀번호·비밀번호 초기화 요구·역할·허용 IP는 유지한다.
- 계정 등록/수정 저장 시 허용 IP 목록이 비어 있으면 `useAllowedIpYn`을 `N`으로, 허용 IP 목록을 빈 값으로 정규화해 저장한다(canonical `preModify` 계약, 등록·수정 공통). ✓
- 계정 삭제 (본인 계정 삭제 불가)
- 비밀번호 초기화. 초기화 전 비밀번호 해시는 `user_password_history`에 기록되어 `auth_policy.password_history_count` 재사용 제한에 포함된다.
- 중복 체크 (아이디/이메일)
- 고용정보 이메일 ID·도메인 입력을 유지하며 도메인 placeholder는 현재 locale의 `user.form.email-domain-placeholder` 카탈로그를 사용한다.
- 엑셀 다운로드
- API: `GET/POST /api/users`, `GET/POST/DELETE /api/users/{id}`, `POST .../password-reset`, `POST .../unlock`, `GET .../xlsx-download`

---

## 로그 관측 / 사용자별 로그 통계 (`log-list`, `log-stats-user`)

**Vue view**: `app/frontend-vue/src/features/admin/LogAdminPage.vue` (route로 뷰 분기)  
**스토어**: `features/admin/stores/logAdmin.ts`

**기능**:
- 본문 상단 목록/통계 전환 버튼 표시. 화면 설명은 메뉴의 `menuDescription`으로 breadcrumb 하단에 표시
- 운영 로그 목록/검색/상세 모달. 상세의 인증·본문·로딩·실패 알림은 마지막으로 선택한 상세에만 적용하며, 닫으면 이전 조회를 무효화한다.
- `/admin/log` → 전체 로그 관측 뷰 (`isStatsView = false`)
- `/admin/log/stats-user` → 사용자별 통계 뷰 (`isStatsView = true`) — 로그인 사용자별 + 비로그인 구분별 활동 건수 목록(로그 수 내림차순·순번 부여). 기간 미지정 시 **오늘 통계**. 통계 뷰 진입 시 조회. 통계 조회 실패(`store.statsError`)는 정상 빈 통계와 구분하며 직전 성공 통계를 유지한다
- 목록과 통계는 각각 마지막 조회의 결과를 반영한다. 활성 탭은 해당 탭의 로딩과 오류만 표시한다. 목록에 직전 결과가 남아 있으면 통계에서 돌아올 때 그대로 표시한다.
- 로그 목록·검색·상세의 URL·URI·Trace·IP·Referer와 응답시간 `ms` 단위는 현재 locale의 공통 기술 카탈로그를 사용하며 기술 표기 자체는 한·영에서 동일하게 유지한다.
- API: `GET /api/logs`, `GET /api/logs/{id}`, `GET /api/logs/stats-user` (`LogStatsUserQueryService`, 응답 `rsltObj = { userList, anonymousList }`)

---

## 계정 신청 승인 관리 (`user-signup-approval`)

**Vue view**: `app/frontend-vue/src/features/user/signup/UserSignupApprovalList.vue`  
**스토어**: `features/user/stores/userSignup.ts`

**계정 관리 탭으로 흡수**: 이 화면은 독립 메뉴/화면이 아니라 **계정 관리(`/admin/users`)의 `계정 신청 승인` 탭**으로 표시한다. 컴포넌트 자체는 그대로 두고 `UserAdminPage` 가 탭 본문으로 마운트한다. 배지와 탭의 동시 조회는 한 요청을 공유한다. 최신 유효 조회만 대기·최근 목록을 반영하며, 승인·반려 성공 시 처리 이전 조회로 돌아가지 않는다.
- 탭 상태는 `AdminPage` 와 동일하게 `?tab=` query 로 유지한다(`accounts` 기본 / `signup`).
- **스토어는 합치지 않는다.** 계정 관리(`/api/users`)와 신청 승인(신청 API)은 데이터 원천이 완전히 분리돼 있어, 화면만 탭으로 묶고 `userAdmin`·`userSignup` 스토어는 각자 유지한다.
- 탭 라벨에 **승인 대기 건수 배지**를 표시한다. 메뉴가 분리돼 있을 때는 대기 건수가 눈에 띄었으나 탭 안으로 들어가면 묻히므로, 어느 탭에 있든 보이도록 화면 진입 시 신청 목록을 함께 조회하고 계정 탭으로 돌아올 때 갱신한다(승인·반려 결과 반영).
- 등록 버튼은 `계정 관리` 탭에서만 노출한다. 상세·수정 모달은 탭과 무관하게 항상 마운트해 탭 전환 중에도 유지된다.
- 기존 라우트 `/user/signup/approval` 은 **2단계에서 제거**한다(메뉴 DB 행 정리·라우터 예외·`urlMapping` 정리와 함께). 그때까지는 유지된다.

**기능**:
- breadcrumb와 중복되는 본문 상단 제목은 표시하지 않는다.
- 승인 대기 신청 목록 조회
- 최근 신청 내역 (최근 30건)
- 승인 대기·최근 신청 표의 ID·이메일 열 레이블은 현재 locale의 클라이언트 카탈로그를 사용한다.
- 승인관리 목록 조회 실패(`store.listError` / `user.signup.approval.list.load.failure`)는 정상 빈 목록과 구분하며, 실패 시 직전 성공 목록을 유지한다.
- 신청 승인 → `POST /api/user/signup-requests/{id}/approval`
- 신청 반려 → `POST /api/user/signup-requests/{id}/rejection`
- 승인·반려의 통신 실패로 결과를 확인하지 못하면 직전 목록·상태를 그대로 표시하고 조회로 확인하도록 안내한다. 요청을 자동 재전송하지 않으며 인증 만료는 공통 처리한다.
