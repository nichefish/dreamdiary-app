# 공통 컴포넌트 마이그레이션 스펙 (Component Spec)

> 저널 전용 컴포넌트(JournalTagCloudHeader, JournalAsideFilterHeader 등)는 ``journal/component-spec.md`` 참조.


## Vue SPA 소스 레이아웃 (feature module)

백엔드 `feature/*` 축과 맞춘 **도메인 우선** 구조.

| 영역 | 경로 | 역할 |
|------|------|------|
| App shell | `app/frontend-vue/src/app/` | `router/`, `layouts/`, `pages/Error*.vue` |
| Shared platform | `app/frontend-vue/src/shared/` | auth·config·theme·menu store, 공통 UI(RichEditor·Tagify), 범용 `utils/` |
| Product features | `app/frontend-vue/src/features/{admin,journal,chat,board,calendar,user,attachable,auth}/` | 화면 + feature store + (admin) types co-location |
| Journal 횡단 store | `features/journal/stores/` | `journal.ts`, `journalModal.ts`, `journalAside.ts` 등 subdomain 공유 상태 |
| Journal domain utils | `features/journal/utils/` | `journalDate.ts`, `journalDayRefresh.ts` 등 |
| UI platform kit (Metronic) | `src/platform/metronic/` (`frontend-vue`·`frontend-react` 공통 SSOT) | UI platform kit 층. import `@metronic` alias. 제품 도메인(`app`/`shared`/`features`)·npm vendor 아님. 상세·편집 정책은 `docs/DEV_NOTES.md` §Metronic platform 경계. Vue·React `src/platform/metronic` (✓). |
| App styles | `src/styles/` | 앱 전역 스타일 |

Import alias: `@/features/...`, `@/shared/...`, `@/app/...`, `@metronic/...`(→ `src/platform/metronic`). 이전 `@/views/`, `@/stores/`, `@/layouts/` 경로는 re-export 없이 제거됐다.
## 공통 컴포넌트 목록

## Vue SPA 공통 구현 (소스 기준)

> Freemarker 매크로를 **별도 Vue 컴포넌트로 추출하지 않은** 항목은 feature 목록·모달 내부에 인라인 구현되어 있다.

| 구분 | Vue 경로 | 대응 매크로 | 비고 |
|------|----------|-------------------|------|
| 리치 에디터 | `shared/ui/editor/RichEditor.vue` | TinyMCE | 저널·게시판 등록 모달. TinyMCE 런타임·플러그인·스킨은 `RichEditor` 최초 렌더 시 단일 공유 Promise로 로드하고 준비 중에는 spinner를 표시하며, 로드 실패는 앱 런타임 상태와 콘솔에 기록한다. placeholder(`rich-editor.placeholder`), 이미지·접기 섹션 버튼 tooltip, 새 섹션 기본 문구, 이미지 검증·업로드 실패 문구는 에디터 초기화 시점 locale의 클라이언트 카탈로그를 사용한다. 작성 중 내용·커서 보존을 위해 locale 변경만으로 열린 TinyMCE 인스턴스를 재생성하지 않는다. 모달 안 code/link 등 `.tox-tinymce-aux`는 `TINYMCE_AUX_Z`(6190)로 Bootstrap 모달 위에 표시하며, `draggable_modal=true`로 소스 코드·링크·표 등 TinyMCE 모달을 헤더 드래그로 이동할 수 있다. `.tox-tinymce-aux`로의 focusin은 `installModalStacking`이 capture 단계에서 가로채 Bootstrap 모달 FocusTrap의 포커스 회수를 면제해, 모달 안에서 find/replace 등 다이얼로그 입력창 타이핑이 막히지 않는다. 선택적 `enableTemplates` prop 을 켜면 툴바에 `tmplat` 메뉴버튼(드롭다운)을 노출하고, 열 때마다 `GET /api/tmplats/active`(활성 템플릿)를 조회해 선택 시 커서 위치에 `mceInsertContent`로 비파괴 삽입한다. 기본값 false 라 다른 사용처의 툴바·동작은 변하지 않는다. |
| 태그 입력 | `shared/ui/tag/TagifyEditor.vue` + `shared/utils/tagifyHelper.ts` | Tagify | ✓ 카테고리·메타 2단계 흐름. Tagify 런타임과 기본 스타일은 `TagifyEditor` 최초 렌더 시 단일 공유 Promise로 로드하고 준비 중에는 spinner를 표시하며, 로드 실패는 앱 런타임 상태와 콘솔에 기록한다. 카테고리·메타 값 placeholder, 태그 삭제 접근성 레이블, 직접입력 선택지는 현재 locale의 클라이언트 카탈로그를 사용한다. helper는 번역 레이블을 옵션으로 주입받으며 locale 변경 시 Tagify 인스턴스를 재생성하지 않고 기존 태그·draft·포커스를 보존한다. 자동완성은 `categoryMap` 태그명 prefix를 영문 대소문자 구분 없이 비교하고 카탈로그의 원래 표기를 후보·저장에 유지한다. dropdown은 `document.body`에 append 하고 Bootstrap 모달보다 높은 z-index로 표시한다. |
| 댓글 목록/등록 | `features/attachable/CommentListModal.vue` 등 | `list_comment`, `CommentList.modal` | `useCommentModalStore.openCommentList` |
| 파일 그룹 | `FileGroupListModal.vue`, `FileGroupDetail.vue`, `FileGroupSection.vue` | `list_file_group` | `openFileList`. 다운로드 레이블과 파일 크기 단위는 현재 locale의 클라이언트 카탈로그를 사용하며 다운로드 URL·클릭 흐름은 유지한다. |
| 개인 파일 보관함 | `features/user/components/UserMyFilesTab.vue` | — | `/my/files` 내 설정 탭. 인증 사용자의 전용 폴더를 조회·업로드·다운로드하며 직접 복사한 파일도 목록에 반영한다. 파일 목록·선택·요청은 계정 변경 시 폐기한다. 상세 계약은 인증/사용자 화면 spec의 개인 보관함 절을 따른다. |
| 이력 | `HistoryModal.vue` | — | `openHistory`. 각 이력 카드에 텍스트 복사 버튼(`bi bi-copy`) 구현 완료 |
| 태그 목록/프로필 | `JournalTagListModal.vue` 등 | `list_tag` | `openTagList`, `openTagProfile` |
| 게시판 목록 행 | `BoardPostList.vue` 인라인 | `list_comment`, `list_tag`, `list_dtl_modal` | `useBoardPostStore.fetchList` + 페이지 버튼 |
| 스레드 목록 행 | `JournalThreadList.vue` 인라인 | 동일 | `useJournalThreadStore` |
| 페이지네이션 | 목록 Vue 인라인 + `shared/utils/paginationDataService.ts` | `Pagination` | 서버 JSON script 태그 호환 유틸만 존재, `Pagination.vue` 없음 |
| 페이지 breadcrumb | `app/layouts/default/components/content/PageBreadcrumb.vue` | 메뉴 경로 표시 | `useMenuStore.menuMetaList` + `toVuePath(menu.url)` 기준 현재 route와 매칭되는 메뉴 트리를 표시. `menuMetaList`가 비어 있으면 로딩 전 fallback으로 `menuList`를 사용한다. 매칭된 메뉴의 `menuDescription`이 있으면 breadcrumb 하단에 설명을 표시하고, 비어 있으면 설명 영역을 렌더링하지 않는다. 홈 레이블은 현재 locale의 클라이언트 카탈로그를 사용하며 `route.meta.breadcrumbs/pageTitleKey`를 표시 원천으로 쓰지 않는다. |
| 브라우저 탭 제목 | `App.vue`, `app/router/index.ts` | 페이지 제목 | 모든 최종 route는 `meta.pageTitleKey`를 제공하며, `App.vue`가 현재 locale의 클라이언트 카탈로그로 제목을 해석해 `{페이지 제목} - {VITE_APP_NAME}` 형식으로 표시한다. route 또는 locale 변경 시 같은 단일 경로에서 즉시 갱신한다. |
| 사이드바 로고 | `app/layouts/default/components/sidebar/SidebarLogo.vue` | 앱 로고 | 브랜드명은 locale과 무관하게 `DreamDiary`로 고정 표시한다. locale 변경은 브랜드 표기·홈 링크·DOM·CSS를 변경하지 않는다. |
| Footer | `app/layouts/default/components/footer/Footer.vue` | footer | `2024©` tooltip은 프로젝트 기간(`2024.03.20 ~ (진행중)`), 사이트 링크 tooltip은 작업인원(`nysnyari`)을 표시한다. 프로젝트 기간·진행 상태·작업인원·About 레이블은 현재 locale의 클라이언트 카탈로그를 사용한다. tooltip은 `v-tooltip`로 locale 변경 시 재생성하며 링크·DOM·배치는 유지한다. |
| 모달 헤더/버튼 | 각 `modals/*.vue` | `modal_header`, `modal_btn_*` | 공통 추출 **MISSING** |
| AI 채팅 드로어 | `features/chat/AppChat.vue` | Metronic app-chat | 인증 후 전역 플로팅 버튼·드로어. `chat.*` 카탈로그로 셸 UI·RAG 메타 레이블·person-role·response-mode·guard 문구를 표시한다. assistant 메시지에 `metadataJson` RAG 근거가 있으면 접이식 상세(출처 건수·intent·responseMode·personFocus·태그/타임라인·`ragSources` score/snippet)를 렌더한다. 출처는 기본 5건이며 `+N more`로 펼친다. `journalEntryId`가 있는 출처 행은 `journalModal.openEntryView`로 읽기 전용 원문 모달을 연다(`App.vue` 전역 `JournalEntryViewModal`, 팝업 라우트 제외). 모달 footer의 편집은 `openEntryModifyFromView`로 기존 수정 모달로 전환한다. 응답 대기 중에는 서버 `PROGRESS` 단계(`SEARCHING`/`GENERATING`)를 typing 인디케이터 옆에 `chat.waiting.*`로 표시한다. assistant 버블은 `markdownContent`(서버 `renderChatMarkdown`)를 `v-html`로 렌더하고 USER는 평문이다. 메시지가 비어 있으면 `chat.empty.prompt` 아래에 카탈로그 시드 질문(`chat.empty.seed.1`..`4`) 칩을 보이고, 클릭 시 즉시 전송한다. 직접 입력한 질문은 열린 소켓에 넘긴 뒤 해당 입력이 그대로일 때만 비운다. 전송하지 못한 질문과 그 뒤에 입력한 글은 유지하며 전송을 자동으로 반복하지 않는다. 세션 칩 제목은 더블클릭 인라인 편집으로 `PATCH /chat/sessions/{id}` 저장한다. 본경로 응답 생성 중에는 WS `DELTA`로 임시 assistant 버블(`streamingContent`)을 평문 누적하고, 완성 ASSISTANT 메시지가 도착하면 교체한다. 응답 대기 중 현재 소켓이 끊기면 대기와 미확정 조각만 정리해 중단을 표시하며, 확정 메시지와 입력은 유지한다. locale 변경은 WebSocket·세션 목록·작성 중 메시지를 초기화하지 않는다. |
| 앱 런타임 상태 | `shared/components/system/AppRuntimeStatus.vue` + `shared/utils/appRuntimeStatus.ts` | — | 라우팅 지연·렌더 예외·전역 런타임 예외를 화면에 표시 |
| 오류 화면 | `app/pages/ErrorPage.vue` | 오류 화면 | 오류 분류·제목·설명·메인 이동 레이블은 현재 locale의 클라이언트 카탈로그를 사용한다. URL query로 전달된 상세 메시지는 서버 원문을 그대로 표시하며 오류 유형·상태 코드·메인 이동 흐름은 유지한다. |
| 앱 헤더 Navbar | `app/layouts/default/components/header/Header.vue`, `Navbar.vue` — 테마·사용자/관리자 모드·국기 버튼(🇰🇷/🇺🇸)·프로필·모바일 헤더/사이드바 메뉴 | — | `useLocaleStore.setLocale()` ko↔en 토글. 테마 전환 tooltip, 사용자/관리자 모드 선택지, 언어 전환 tooltip, 프로필 대체 텍스트, 모바일 헤더·사이드바 메뉴 tooltip은 현재 locale의 클라이언트 카탈로그를 사용하며 locale 변경은 테마·메뉴 모드·라우트·인증 상태를 변경하지 않는다. |
| 사용자 계정 메뉴·사이드바 Footer | `app/layouts/default/components/menus/UserAccountMenu.vue`, `sidebar/SidebarFooter.vue` | — | 사용자 역할·내 설정·로그아웃·로그아웃 확인 문구는 현재 locale의 클라이언트 카탈로그를 사용한다. 사용자 계정 dropdown에는 권한별로 노출되는 메뉴 항목을 두지 않으며(역할 뱃지 아이콘만 isMngr 기준으로 구분), 로그아웃 API, 로그인 화면 이동 흐름은 유지한다. |
| 내 설정 허브 | `features/user/UserMyPage.vue`, `components/UserMy*Tab.vue`, `stores/userMy.ts`, `stores/userJournalSetting.ts`, `stores/userPrefixes.ts` | 내 설정 화면 + 비밀번호 변경 모달 | ✓ `/my/profile`, `/my/security`, `/my/journal`, `/my/prefixes`, `/my/files` URL 기반 탭. 공통 정체성 헤더 아래 내 정보·보안·저널 설정·말머리 관리를 분리하며 `/my`는 프로필 탭으로 redirect한다. 마이페이지 내부 섹션 이동은 요약 영역 버튼을 중복 제공하지 않고 이 탭만 사용한다. 내 정보 탭은 조회/편집 상태를 분리하고 닉네임·개인 연락처·생년월일·음력 여부·자기소개만 `PUT /api/user/my`로 저장한다. 생년월일과 양력/음력 토글은 같은 행에 두고 모바일에서 세로 배치한다. 이메일·재직 정보는 조회 전용이며, 저장 성공 후 내 정보와 인증 상태를 다시 조회해 공통 헤더 닉네임까지 서버 확정 상태로 갱신한다. 저널 설정 탭은 `GET/PUT /api/journal/settings/me`로 일간·주간·월간 기본 보기를 조회·저장한다. |
| 언어 토글 (로그인) | `features/auth/SignIn.vue` — 로그인 패널 우상단 국기 버튼 | — | `localeStore.setLocale()` + `localeStore.t()` 카탈로그로 화면 텍스트 전환. 비로그인 상태에서는 카탈로그·언어 저장값·요청 언어 헤더만 갱신하며 메뉴 API를 호출하지 않는다. 로그인 처리 중에는 로그인 패널의 다른 조작과 함께 비활성화한다. 언어 선택지 레이블은 `locale.label.ko` / `locale.label.en` |

화면 위치/제목/설명 표시는 breadcrumb가 담당한다. 각 화면 본문 상단에는 breadcrumb와 중복되는 page title 또는 메뉴 설명을 별도로 렌더링하지 않고, 필요한 액션 버튼만 둔다.

`useTagListModalStore`는 태그 목록, `useTagProfileModalStore`는 태그 프로필과 공유 색상 선택지를 소유한다. 상태·라이프사이클 요청은 `features/attachable/api/attachableActions.ts`의 `toggleState`·`setLifecycle`을 사용한다.
`RelatedContentAddModal.vue`의 제목·필드·옵션·검색 상태·검증·결과 메시지는 현재 locale의 클라이언트 카탈로그를 사용하며, 저장 API가 서버 `message`를 반환하면 그 값을 우선 표시한다. 연결 대상 검색은 선택 유형을 `DIARY|DREAM`으로 변환해 통합 `GET /api/journal/entries`를 호출하고 제목 또는 본문 일치 결과를 최신순 최대 8건 표시한다. 요청 실패는 오류 메시지로 표시해 정상 0건과 구분한다. `openRelated`는 일반 관련글(RELATED) 전용이다.
현재 `RelatedContentAddModal.vue`와 `/api/related` API는 일기·꿈 사이의 직접 관련글 1단계 연결을 구현한다. 엔트리 관련글 행의 직접 관계 해제도 **구현 완료(✓)**다.
`TagProfileModal.vue`의 제목·필드·선택지·버튼·확인·결과 메시지는 현재 locale의 클라이언트 카탈로그를 사용하며, 저장·삭제 API가 서버 `message`를 반환하면 그 값을 우선 표시한다. 크기 고정(`cloudSizeLock`)은 태그클라우드에서 MAX면 `ts-9`, MIN이면 `ts-1`로 고정하며(AUTO는 빈도 산출) 엔트리 본문 태그줄에는 적용하지 않는다.
`JournalTagListModal.vue`의 제목·빈 상태·분류·버튼·태그별 일자 목록 툴팁은 현재 locale의 클라이언트 카탈로그를 사용한다.
`CommentRegistModal.vue`의 제목·필드·버튼·검증·확인·결과 메시지는 현재 locale의 클라이언트 카탈로그를 사용하며, 등록·수정 API가 서버 `message`를 반환하면 그 값을 우선 표시한다.

---

### RichEditor 저장 HTML 계약

이미지 업로드의 성공·실패는 파일 선택을 시작한 편집 인스턴스의 현재 초안에만 적용한다. 다른 에디터로 포커스가 이동해도 초안이 열려 있으면 그 초안에 삽입한다. `RichEditor.vue`는 TinyMCE HTML 원문을 전송하고, 서버 저장 정규화(`MarkdownUtils.normalize`)가 유효한 에디터 HTML 구조와 literal escaped HTML 텍스트를 보존한다. 단일 `<p>` 안에 직접 자식 `<br>`로 문단이 나뉘어 들어온 경우에는 저장 시 별도 `<p>` 문단으로 분리해 문단 간격을 보존한다.

---

### 공통 요청 오류창

`shared/utils/swal.ts`는 오류 메시지와 코드·HTTP 상태·사용 가능한 추적 ID를 SweetAlert2의 같은 창에 표시한다. 메시지·식별자는 `textContent`로 렌더한다. 「오류 정보 복사」는 코드·상태·추적 ID만 복사하며 요청 URL·본문·헤더·원시 예외를 포함하지 않는다. 복사 성공·실패는 버튼 레이블로 표시하고 오류창을 닫거나 재요청하지 않는다. 레이블과 전송 실패 안내는 ko/en 카탈로그를 사용한다. 인증 만료 중복 알림 억제·최상단 z-index·성공 알림은 유지한다. [코드 일람과 대응 기준](../../spec/ERROR_CODES.md)을 따른다.

### 수정·삭제 확인 버튼 대기

Vue·React의 `swalConfirm(text, { action: "modify" | "delete" })`는 `app/frontend-shared/confirmationCountdown.ts`의 웹 공통 훅을 사용한다. 이 모듈이 확인 버튼의 `3 → 2 → 1 → OK` 상태와 실행 전 3초 대기, Enter 차단, 창 종료·교체 시 타이머 정리를 소유한다. 문구는 텍스트로 표시하고 Vue의 기존 최상단 z-index를 유지한다. 호출자는 작업 종류와 확인 결과에 따른 실행만 소유한다. [SweetAlert2 공개 수명주기 API](https://sweetalert2.github.io/)의 `willOpen`에서 버튼을 잠그고 `preConfirm`으로 조기 실행을 막으며 `willClose`·`didDestroy`에서 정리한다. 세부 취소·실행 계약은 [공통 인터랙션의 CRUD 수정·삭제 확인](interaction-spec.md#crud-수정삭제-확인)을 따른다.

---

### AppRuntimeStatus

Vue SPA는 빌드가 성공했더라도 라우팅, 동적 import, 렌더링, 전역 Promise 예외가 발생하면 화면에 상태를 표시해야 한다.

- 라우터 이동이 500ms 이상 이어지면 상단 pending 배너에 `runtime.pending.navigation` 카탈로그 문구를 표시한다.
- Vue 렌더 오류, `app.config.errorHandler`, `router.onError`, `window.error`, `unhandledrejection`은 `AppRuntimeStatus` 패널에 오류 출처와 메시지를 표시한다.
- 오류 패널 제목·본문·액션(`runtime.action.reload`, `error.page.action.home`)은 현재 locale 카탈로그를 사용한다. 기본 오류 제목은 `runtime.error.default-title`, 라우터 이동 실패는 `runtime.error.navigation`, 인증 확인 실패는 `auth.verification.failure`.
- `app.mount` 실패 등 Vue mount 이전 부트 오류는 `main.ts`가 `/i18n/{locale}.json`에서 `runtime.boot.failure.title`·`runtime.action.reload`를 조회해 표시한다. catalog fetch 실패 시 `dreamdiary_locale` 기준 최소 ko/en fallback을 사용한다.
- 오류를 정상 화면처럼 숨기지 않는다. 콘솔에도 같은 오류를 남겨 개발자가 원인을 확인할 수 있어야 한다.

적용 파일:
- `app/frontend-vue/src/App.vue`
- `app/frontend-vue/src/main.ts`
- `app/frontend-vue/src/app/router/index.ts`
- `app/frontend-vue/src/shared/components/system/AppRuntimeStatus.vue`
- `app/frontend-vue/src/shared/utils/appRuntimeStatus.ts`

---

### 태그 빈도 스케일 색 토큰

`ts-1`(최저 빈도) ~ `ts-9`(최고 빈도)는 서버가 태그 사용 빈도로 확정해 내려주는 클래스이며, 화면은 해석 없이 그대로 적용한다. 정의 위치는 `app/frontend-vue/src/styles/components/tag.scss`다.

크기는 9단계지만 색은 다섯 갈래를 공유하므로 색 토큰도 다섯 개만 둔다. `.ts-N` 규칙은 색 리터럴을 직접 쓰지 않고 토큰만 참조한다.

| 토큰 | 값 | 적용 단계 |
|---|---|---|
| `--tag-scale-color-1` | `#9ca5ad` | `ts-1` |
| `--tag-scale-color-2` | `#7c858d` | `ts-2` |
| `--tag-scale-color-3` | `#5c75ad` | `ts-3` |
| `--tag-scale-color-4` | `$color-map`의 `dialog` | `ts-4`~`ts-6` |
| `--tag-scale-color-5` | `#0d6efd` | `ts-7`~`ts-9` |

`--tag-scale-color-4`는 팔레트의 `dialog` 색과 같은 값이라 리터럴을 중복하지 않고 `$color-map`을 참조한다. `--tag-scale-color-5`는 Metronic `$primary`(`#1B84FF`)와 다른 값이므로 `--bs-primary`로 대체하지 않는다.

---

### `TagContextMenu` (태그 컨텍스트 메뉴)

**Vue 구현**: `app/frontend-vue/src/shared/ui/tag/TagContextMenu.vue` · 상태는 `shared/ui/tag/tagContextMenu.ts`

**책임 경계**: 좌표에 항목 목록을 띄우는 표시 전용이다. **어떤 항목이 있어야 하는지 알지 않고** store 에 실려 온 `actions`(`{ label, icon, variant?, run }`)를 순서대로 그린다. 바깥 클릭·ESC·스크롤·리사이즈에 닫히고, 항목 실행 전에 먼저 닫는다. 화면당 하나만 마운트한다.

**항목 구성은 여는 화면이 정한다.**

| 화면 | 항목 |
|---|---|
| 저널 (`useJournalTagMenu`) | 검색 → (검색 팝업 안에서만) 검색에 추가 → 태그 설정 |
| 결산 요약·리뷰 (`useAnnualTagMenu`) | 태그 설정 (결산·결산 리뷰 타입별 프로필) |
| Keep (`KeepPage`) | 목록 필터 토글 → 태그 설정 |
| 게시판 (`BoardPostList`) | 목록 필터 토글 → 태그 설정 |

저널 전용 동작(엔트리 검색 팝업·일자 필터 모달·다중 태그 추가)은 `features/journal/shared/composables/useJournalTagMenu.ts` 가 소유한다. 도메인 공용인 「태그 설정」은 `features/attachable/composables/useTagProfileAction.ts` 가 제공하며 세 화면이 같은 것을 쓴다 — 정상 조회로 새 프로필 DTO를 받은 경우에는 빈 입력으로 시작한다. 일시 조회 실패에서는 현재 태그를 표시하고 그 조회만 다시 시도할 수 있으며 편집·저장·삭제를 제공하지 않는다.

게시판은 태그·프로필의 `contentType` 으로 `boardKey` 를 쓴다(태그 조회와 같은 규약).

**스타일**: `.ctx-menu` / `.ctx-menu-btn`(`styles/components/ctx-menu.scss`). 태그·메타·선택 세 메뉴가 공유하는 프리미티브라 저널 스타일시트가 아니라 공용에 둔다.

**현재 Vue 동등**: ✓ 구현 완료

---

### `TagChip` (인라인 태그)

**Vue 구현**: `app/frontend-vue/src/shared/ui/tag/TagChip.vue`

**사용 화면**: 저널 엔트리·챕터·일자 카드·일자 상세 모달·엔트리 뷰(페이지/모달)·일자 메타 모달, 연간 목록·연간 상세(요약/리뷰/엔트리), 스레드 목록·스레드 상세, 게시판 글 상세 모달, Keep 목록.

**표시 계약**: 표기는 `#[카테고리]태그명` 하나로 고정한다. `#`은 밑줄 밖에 두고, 카테고리(`fs-7 text-noti`)와 이름은 `border-bottom text-primary fw-lighter` 밑줄 안에 둔다. 카테고리가 없으면 대괄호 부분을 그리지 않는다. 빈도별 크기(`ts-N`)와 건수를 갖는 `TagCloud`와 달리 고정 크기이며 건수가 없다.

**책임 경계**: `clickable`이 참일 때만 `cursor-pointer`·`opacity-hover`를 붙이고 `click`을 내보낸다 — 클릭이 태그 컨텍스트 메뉴인지 필터 추가인지는 호출부가 결정한다. 글자 크기 등 문맥별 조정은 호출부가 넘긴 class가 root로 병합되어 적용된다(예: Keep 목록 행은 `fs-8`).

**Props**: `name`(필수) · `ctgr` · `clickable`.

**현재 Vue 동등**: ✓ 구현 완료

---

### `TagCloud` (태그 클라우드 한 행)

**Vue 구현**: `app/frontend-vue/src/shared/ui/tag/TagCloud.vue`

**사용 화면**: `JournalTagCloudHeader`(일자/일기/꿈 3행), `JournalAnnualDetail`(연간 태그 헤더), `KeepPage`, `BoardPostList`.

**표시 계약**: 라벨 열(`6.25rem`, `d-none d-md-flex`, `me-6`) + 태그 열 한 행이다. 여러 섹션을 쌓는 화면은 이 컴포넌트를 행마다 반복하고 구분선은 호출부가 둔다. 태그는 `btn btn-link px-0` 링크 버튼이며 `[카테고리]`는 `fs-7 text-noti`, 이름은 서버가 확정한 크기(`tagClass` = `ts-1`~`ts-9`)와 색(`textClass`)을 그대로 적용하고, 건수는 `fs-9 text-noti`에 좌측 `0.2em` 여백을 둔다. 이름 앞에 `#`을 붙이지 않는다. 정상 빈 목록은 기본 `-`로 표시하며 조회 실패 문구(`errorMessage`)와 구분한다.

**책임 경계**: 이 컴포넌트는 표시와 선택 상태만 책임진다. 클릭이 무엇을 하는지는 `tag-click` 이벤트로 호출부가 결정한다 — 저널·연간은 태그 컨텍스트 메뉴를 열고, Keep·게시판은 목록 필터를 토글한다. 필터형 호출부는 `selectedTagId`를 넘기며, 선택 표시는 글자 스타일(`tagClass`/`textClass`)을 덮지 않고 배경(`--bs-light-primary`)으로만 구분한다.

**Props**: `tags`(필수) · `label`(null이면 라벨 열 없음) · `loading` · `loadingText`(기본 `common.loading`) · `errorMessage` · `emptyText`(기본 `-`) · `tagTitle` · `selectedTagId` · `keyPrefix`.

**현재 Vue 동등**: ✓ 구현 완료

---

### TagifyEditor 스타일 보정

`TagifyEditor.vue`는 Tagify가 생성한 `.tagify` 래퍼와 내부 `.tagify__input`에 좌우 padding을 명시한다. 원본 input의 Bootstrap `form-control` 스타일과 Tagify 기본 스타일이 섞여 입력 커서 영역이 테두리나 태그에 딱 붙어 보이는 문제를 막기 위한 보정이다.

적용 위치: `app/frontend-vue/src/styles/components/tag.scss`

같은 파일은 body에 append 된 `.tagify__dropdown`을 Bootstrap 모달(`body.modal-open .modal`, z-index 6100)보다 위인 z-index 6120으로 둔다.

---

### 공통 목록/모달 매크로 (Vue 인라인)

`checkbox`·`mdfable`·`list_comment`·`list_dtl_modal`·`list_managtr`·`list_managtDt`·`list_file_group`·`list_tag`·`modal_header`·`modal_header_with_back`·`modal_header_dark`·`modal_btn_save`·`modal_btn_modify`·`modal_btn_delete`·`modal_btn_close` 대응 동작은 별도 공통 Vue 컴포넌트로 추출하지 않고 각 목록·모달 컴포넌트 내부에 인라인 구현한다. 현재 Vue 대응은 위 「Vue SPA 공통 구현」 매핑표와 아래 「공통 컴포넌트 현황 요약」을 참조한다.

### `FileGroupDetail` (읽기 전용 첨부파일 상세)

**Vue 컴포넌트**: `app/frontend-vue/src/features/attachable/FileGroupDetail.vue` (✓)

**동작 계약**:
- `files`가 존재하고 비어 있지 않을 때만 첨부파일 상세 영역을 렌더링한다.
- 영역 라벨과 다운로드 툴팁은 각각 `attach.label`, `attach.download.tooltip` i18n 키를 사용한다.
- 각 파일은 원본 파일명과 현재 locale의 `attach.file-size.unit` 카탈로그를 사용한 바이트 단위 파일 크기를 표시한다.
- 파일 클릭 시 `/api/file/file-download.do?fileGroupId={fileGroupId}&fileId={fileId}`를 새 창으로 열어 다운로드한다.

### 모달 안전 닫기 (`useSafeModalClose`)

`shared/utils/safeModalClose.ts`의 `useSafeModalClose()`가 2회 클릭 안전 닫기(2초 armed 상태)를 구현한다. 별도 컴포넌트 추출 없이 저널 등록·수정 모달 10곳+에서 헤더 X·푸터 닫기/취소에 적용한다(`journal/component-spec.md` 모달 정책).

### 페이지네이션

공통 `Pagination.vue`는 없다. 게시판(`BoardPostList.vue`)·스레드(`JournalThreadList.vue`) 목록에서 `store.totalPages` + `store.fetchList(p-1)`로 각 컴포넌트 내부에 클라이언트 페이지네이션을 인라인 구현한다. 서버 JSON script 태그 호환 유틸은 `shared/utils/paginationDataService.ts`에만 존재한다.

## 공통 컴포넌트 현황 요약

| 컴포넌트 | Vue 동등 | 우선순위 |
|---------|---------|---------|
| `checkbox` | MISSING | 중 |
| `mdfable` | MISSING | 중 |
| `list_comment` | MISSING (각 컴포넌트 내 인라인) | 높음 |
| `list_dtl_modal` | MISSING (각 컴포넌트 내 인라인) | 높음 |
| `list_managtr` | MISSING | 중 |
| `list_managtDt` | MISSING | 중 |
| `list_file_group` | MISSING (각 컴포넌트 내 인라인) | 높음 |
| `list_tag` | MISSING (각 컴포넌트 내 인라인) | 높음 |
| `modal_header` | MISSING | 높음 |
| `modal_header_with_back` | MISSING | 중 |
| `modal_header_dark` | MISSING | 낮음 |
| `modal_btn_save` | MISSING | 높음 |
| `modal_btn_modify` | MISSING | 중 |
| `modal_btn_delete` | MISSING | 중 |
| `modal_btn_close` | MISSING | 높음 |
| `modal_btn_close_safe` | ✓ (`useSafeModalClose` composable) | — |
| `Pagination` | ⚠ 인라인 구현 (공통 컴포넌트 없음) | — |

---


## 공통 CSS 클래스 패턴

### Blink 애니메이션

| 클래스 | 적용 대상 |
|--------|---------|
| `blink` | 신규 배지(`bg-noti.blink`), 회사생활 안내 아이콘 |
| `blink-slow` | 모달 열기 버튼, 첨부파일 버튼 (느린 깜빡임) |

### 투명도 hover

| 클래스 | 적용 대상 |
|--------|---------|
| `opacity-hover` | 태그명, 모달 아이콘, 파일 아이콘 — hover 시 불투명 |
| `opacity-75` | 관리자 수정 아이콘 |

### 카테고리 배지

```html
<span class="ctgr-span ctgr-gray">카테고리명</span>  <!-- 게시판 목록 -->
<span class="fs-7 text-noti">[카테고리]</span>        <!-- 태그 카테고리 -->
```

### 신규 배지

```html
<div class="badge border-0 text-white bg-noti blink fs-8 ms-2">N</div>
```

### 숨김 테이블 열 (모바일 반응형)

```html
<th class="hidden-table">...</th>
<td class="hidden-table">...</td>
```

`hidden-table` 클래스: `journal.css` 또는 공통 CSS에서 모바일 뷰에서 `display: none` 처리 (추정).

---

## frontend-vue 통합 검수 항목 (2026-05-17)

이 절은 기존 `templates` + `static/vue` 화면을 `app/frontend-vue`로 흡수할 때 누락되면 안 되는 공통 경계를 정리한다. 단순히 화면 파일이 존재하는 것과 동작이 보존되는 것은 별개로 본다.

### 레이아웃·메뉴 셸

| 항목 | Vue 위치 | 보존 기준 |
|------|----------|-----------|
| 기본 레이아웃 | `app/frontend-vue/src/app/layouts/default/DefaultLayout.vue` | 패키지명은 `layouts/default`로 둔다. `default-layout`처럼 의미가 중복되는 경로명은 쓰지 않는다. |
| 사이드바 메뉴 | `layouts/default/components/sidebar/SidebarMenu.vue`, `SidebarMenuItem.vue` | 첫 진입 화면에서도 사용자가 이동할 수 있는 메뉴가 보여야 한다. 메뉴 accordion은 항상 펼쳐진 상태로 표시하고, `menuLabel`은 최상위 섹션 라벨에만 사용한다. |
| 동적 메뉴 | `app/frontend-vue/src/shared/menu/stores/menu.ts` | `GET /api/menus?mode=USER|MNGR` 결과는 `sidebarVisibleYn=Y`인 사이드바 메뉴만 렌더링 대상으로 보존한다. 서버는 각 메뉴의 `required_perm_key`를 현재 사용자 유효 permission(롤∪그룹 합집합)으로 필터하며, 메뉴 캐시 키는 locale + permission 지문을 사용한다. `admin_yn`은 USER/MNGR 모드 트리 분리에 유지하고, 세부 노출은 permission 단일 경로로 판정한다. `GET /api/menus?mode=USER|MNGR&includeHidden=true` 결과는 `sidebarVisibleYn=N`인 숨김/시스템 메뉴까지 포함한 breadcrumb·화면 설명 메타 원천으로 보존한다. 하드코딩된 1차원 메뉴는 fallback으로만 허용한다. |
| 사용자/관리자 전환 | `Navbar.vue` + `useMenuStore.setMenuMode()` | 관리자 메뉴 모드 진입 기준은 `menu.view.admin` permission(`canUseMngrMenuMode`, 서버 `AuthUtils.hasPermission`)이다. `isMngr`는 fallback. 모드 전환 시 메뉴 캐시를 무효화하고 다시 조회한다. 조회 뒤 마지막 헤더 선택만 사용자 모드의 기본 저널 일간 화면(`/journal/day/home`) 또는 관리자 모드의 `/admin`으로 이동한다. |
| 경로별 메뉴 모드 복구 | `app/router/index.ts` + `useMenuStore.setMenuMode()` | 세션 만료 후 재로그인 redirect, 직접 URL 진입, 새로고침으로 관리자 경로(`/admin/**`)에 들어오면 관리자 권한 계정에 한해 사이드바 메뉴 모드를 `MNGR`로 복구한다. 사용자 경로(`/journal/**`, `/annual/**`, `/thread/**`, `/schedule`, `/board/**`)에 들어오면 사이드바 메뉴 모드를 `USER`로 복구한다. `/my`는 현재 사용자/관리자 메뉴 모드를 유지하는 계정 화면이며, 모드 전환 트리거로 쓰지 않는다. |
| URL 매핑 | `app/frontend-vue/src/shared/utils/urlMapping.ts` | `.do`/FTL 진입 URL은 Vue route로 흡수한다. 서버 redirect와 클라이언트 라우터가 같은 목적지를 가리켜야 한다. |
| Bootstrap tooltip | `app/frontend-vue/src/main.ts` 전역 `v-tooltip` directive | Vue 렌더링 생명주기에 맞춰 Bootstrap Tooltip 인스턴스를 mount/update/unmount에서 생성·정리한다. Vue 템플릿에서는 `data-bs-toggle="tooltip"`을 직접 반복하지 않고 `v-tooltip` + `title`로 활성화한다. |

### 관리자·계정 화면

| 항목 | Vue route | Vue view/store | 현재 기준 |
|-------------|-----------|----------------|-----------|
| boardGroup 관리자 화면 | `/admin/board-group` | `features/admin/BoardGroupAdminPage.vue`, `features/admin/stores/boardGroup.ts` | 목록/상세/등록·수정/사용여부/삭제 흐름을 검수한다. |
| 코드 관리 | `/admin/code` | `features/admin/CodeAdminPage.vue`, `features/admin/stores/codeAdmin.ts` | 코드그룹 + 상세코드 CRUD, 정렬/사용여부 동작을 검수한다. |
| 메뉴 관리 | `/admin/menu` | `features/admin/MenuAdminPage.vue`, `features/admin/MenuAdminTreeNode.vue`, `features/admin/stores/menuAdmin.ts` | tree depth, 사용자/관리자 구분, `submenuExpandType`, `sidebarVisibleYn` 기준 사이드바 표시/숨김 분리, 순서 변경을 검수한다. |
| 사용자 그룹 관리 | `/admin/user-groups` | `features/admin/UserGroupAdminPage.vue`, `features/admin/stores/userGroup.ts` | 그룹 CRUD·멤버십·permission 부여를 검수한다. |
| 계정 관리 | `/admin/users` | `features/admin/UserAdminPage.vue`, `features/admin/stores/userAdmin.ts` | 검색/권한 필터/상세/등록·수정/프로필·고용정보 서브폼을 검수한다. |
| 계정 신청 승인 | `/admin/users?tab=signup` | `UserSignupApprovalList.vue` | 계정 관리 화면의 `계정 신청 승인` 탭. 구 경로 `/user/signup/approval` 은 이 탭으로 리다이렉트된다. |
| 로그 | `/admin/log` | `features/admin/LogAdminPage.vue`, `features/admin/stores/logAdmin.ts` | 운영 로그 목록/검색/상세 모달을 검수한다. |
| `stats_user` | `/admin/log/stats-user` | `LogAdminPage.vue` | 현재 있는 사용자별 통계 + placeholder만 둔다. 없는 기능을 새로 만든 것처럼 표시하지 않는다. |
| 인증 결과 | `/auth/verify-result` | `VerifyResultPage.vue` | 인증 성공/실패를 단일 Vue 결과 화면으로 표시한다. success/failure는 query/status로 구분한다. |

### 정적 리소스·폰트

| 항목 | 기준 |
|------|------|
| 폰트 CSS | `app/frontend-vue/index.html`에서 `/css/font.css`를 로드한다. |
| font 파일 | Spring Boot 정적 리소스의 `/font/**` 경로를 그대로 사용한다. |
| 개발 서버 | `vite.config.ts`에서 `/css`, `/font`를 backend로 proxy한다. |
| 기본 폰트 검수 | `font.css`의 `NotoSans`, `Pretendard`, `Poppins` face가 브라우저 Network/Computed 탭에서 실제 로드되는지 확인한다. |
| Vue 해시 자산 캐시 | `/vue-app/assets/**`는 내용 해시 파일명을 사용하며 `Cache-Control: public, max-age=31536000, immutable`을 적용한다. SPA 진입점과 fallback `index.html`은 장기 캐시 대상에서 제외한다. |
| 서버 응답 압축 | 1KB 이상의 JS·CSS·JSON·HTML·XML·SVG·일반 텍스트 응답을 압축한다. 자체 압축된 이미지·폰트 바이너리는 압축 대상에 포함하지 않는다. |

### attachable 흡수 기준

| attachable 영역 | Vue 기준 |
|-----------------|----------|
| 댓글 등록/수정 | `useCommentModalStore.openCommentRegist/openCommentModify` + `CommentRegistModal.vue` |
| 댓글 목록 | `openCommentList` + `CommentListModal.vue` |
| 이력 | `openHistory` + `HistoryModal.vue`. 조회 실패는 정상 빈 목록과 구분해 표시하고, 같은 대상의 이력 조회만 다시 시도할 수 있다. 각 이력 카드는 저장된 원문을 기존 소스 변환기로 복사한다. 원문을 제공하지 않는 이전 응답만 렌더·미리보기 복사 방식을 유지한다. |
| 관련글 추가 | `openRelated` + `RelatedContentAddModal.vue` — RELATED 직접 연결 ✓ |
| 태그 목록 | `openTagList` + `JournalTagListModal.vue` |
| 태그 프로필 | `openTagProfile` + `features/attachable/TagProfileModal.vue` (저널·Keep·게시판 공용. 저장 성공은 `@success(contentType)` 로만 알리고 화면 갱신은 마운트한 화면이 한다) |
| 파일 그룹 | `FileGroup` 계열 컴포넌트로 흡수한다. FTLH가 owner인 상태를 최종 상태로 보지 않는다. |

### Prefix 기반축

| 영역 | 구현 상태 | 계약 |
|------|-----------|------|
| Prefix 영속 모델 | ✓ | `prefix_scope.scope_type`은 `PERSONAL/GLOBAL`이며 개인은 `(user_id, content_type)`, 게시판은 `(GLOBAL, boardKey)`가 목록 경계의 SSOT다. `created_by`는 감사 정보로만 쓰며 삭제 대신 `active_yn=N`으로 비활성화한다. |
| 콘텐츠 연결 모델 | ✓ | 개인 저널과 게시글은 `prefix_content(ref_id, ref_content_type, prefix_id)` attachable 연결로 콘텐츠당 활성 Prefix 0..1을 표현한다. 게시글의 `ref_content_type`은 동적 boardKey이며 Prefix 선택은 공통 연결 모델에서 관리한다. |
| Prefix 관리 서비스 | ✓ | 개인·게시판이 참조하는 PrefixScope 공통 경계에서 비활성 포함 이름 중복 금지, `sort_order,id` 정렬, 색 의미 코드와 Scope 소속을 서버에서 검증한다. 색은 hex 가 아니라 태그 프로필과 같은 `TEXT_CLASS_CD` 어휘(`prefix.text_class_cd`)로 저장하며, 렌더 클래스는 `TextClass.toCssClass()`(`text-<소문자 코드>`)가 해석해 `PrefixDto.textClass` 로 내려간다. 어휘를 공유하므로 말머리도 태그와 같은 테마 색을 따른다. 개인 API는 `/api/my/prefixes`, 게시판 관리자 API는 `/api/board/groups/{id}/prefixes`다. |
| 게시판 GLOBAL Scope | ✓ | 게시판 ID로 boardKey를 확정하고 첫 Prefix 등록 시 `GLOBAL + boardKey` Scope를 lazy 생성한다. 게시판별 목록은 독립적이며 다른 게시판에 변경을 전파하지 않는다. |
| 개인 Prefix 관리 UI | ✓ | 내 설정 `/my/prefixes` 초기 화면의 작은 `저널` 도메인 헤더 아래 Scope 존재 여부와 무관한 `일기 챕터 / 노트 챕터 / 일기 / 꿈 / 노트` 고정 5행을 표시한다. 화면 카탈로그는 도메인 그룹별 대상 배열로 구성해 다른 도메인을 같은 형식으로 아래에 추가할 수 있고, 영속 Prefix 구조는 바꾸지 않는다. 행을 누르면 실제 `JOURNAL_CHAPTER_DIARY / JOURNAL_CHAPTER_NOTE / JOURNAL_DIARY / JOURNAL_DREAM / JOURNAL_NOTE`별 공통 관리 모달(`PersonalPrefixManageModal`, `contentType` prop)을 열어 이름·색·정렬·활성 상태를 관리하며(색은 태그 프로필 모달과 같은 `TEXT_CLASS_CD` select 로 고르고 자유 hex 입력은 두지 않는다. 선택지는 `/api/code/items?groupCode=TEXT_CLASS_CD` 를 쓰는 `tagProfileStore.tagProfileTextClassOptions` 를 공유하며, 각 option 과 select 자체에 해당 색 클래스를 입혀 현재 색이 보이게 한다) 서버 응답을 store SSOT로 사용한다. 초기 화면은 목록과 말머리 미리보기를 조회하지 않고, 모달 마운트 시 해당 `contentType` 목록만 조회하며 모달 종료 시 목록과 진행 중 조회를 비우고 늦은 이전 응답을 폐기한다. 관리 등록·수정·활성 변경 성공 시 해당 `contentType`의 공통 활성 선택지 캐시만 무효화하고 모달은 `changed`를 발생시키며, 다음 소비 화면 진입이 서버 확정 목록을 다시 조회한다. 스레드 말머리(`JOURNAL_THREAD`)는 같은 모달을 저널 스레드 목록 말머리 탭 행에서 열어 관리하고, 목록 화면은 `changed`에서 선택지와 목록을 곧바로 다시 조회한다. 챕터의 attachable 정체성은 `JOURNAL_CHAPTER`를 유지하되 일기 챕터와 노트 챕터는 서로 다른 개인 Scope를 사용한다. 시스템 요약(`summaryYn=Y`)과 DREAM 챕터는 Prefix를 갖지 않는다. 일기·꿈·노트 엔트리도 각각의 개인 Prefix 목록을 등록·수정·조회·표시에 사용한다. NOTE 엔트리는 공통 `journal_entry`의 실제 연결 타입 `JOURNAL_DIARY`를 유지하되 선택 Scope만 소속 NOTE 챕터에서 `JOURNAL_NOTE`로 확정한다. 개인 말머리 등록·수정은 서버 저장 성공과 관리 목록 갱신을 구분한다. 저장이 확인되면 해당 편집 폼을 닫고 그 유형의 선택지 캐시와 현재 부모에만 알린다. 이후 목록 조회에 실패하면 마지막 확인 목록을 유지하고 목록만 다시 시도할 수 있다. 저장 자체가 실패하면 입력을 보존한다. |
| 게시판 Prefix 관리 UI | ✓ | `BoardPrefixManagementModal.vue`와 `stores/boardPrefixes.ts`가 게시판 관리 행 문맥에서 boardKey별 비활성 포함 Prefix를 관리한다. Scope ID·공유·연결 변경 UI는 노출하지 않는다. |
| 스레드 소비 | ✓ | DTO·저장·목록·후보·상세·내보내기·Vue 편집/필터/표시는 단일 `prefix`/`prefixId` 계약을 사용한다. 쓰기 MapStruct는 읽기용 중첩 `prefix`를 무시하고 서버가 검증한 `prefixId`만 FK에 반영한다. 비활성 과거 Prefix는 표시를 유지하고 신규 선택은 거부한다. |
| 게시판 소비 | ✓ | 게시글 DTO·저장·목록·상세·Vue 편집/필터/표시는 `GLOBAL + boardKey` Scope의 단일 `prefix`/`prefixId` 계약을 사용한다. 선택은 `prefix_content`에 저장하고 `PrefixEmbed`로 조립하며 검색도 같은 연결을 사용한다. 활성 선택지만 신규 선택하고 비활성 과거 Prefix는 표시·동일 선택 유지를 허용한다. |
| 스레드 편집 UX | ✓ | 공용 편집 폼에서 Prefix를 빠르게 추가하고 서버 옵션 재조회 후 현재 선택에 반영한다. 전체 관리는 스레드 목록 말머리 탭 행의 `말머리 관리` 버튼이 같은 화면 관리 모달로 제공한다. |

### static/vue/global 흡수 기준

`static/vue/global`의 역할은 `app/frontend-vue/src` 아래의 composable/store/service/style 경계로 옮긴다. 최종 기준은 다음과 같다.

- 화면이 `static/vue/global`을 직접 import하지 않는다.
- 공통 상태는 Pinia store 또는 composable로 들어간다.
- 공통 Ajax/URL/i18n/helper는 `src/services`, `src/utils`, `src/core` 중 하나의 명확한 경계로 들어간다.
- 공통 전역을 임시로 참조해야 하면 남은 의존성을 기록하고 제거 기준을 둔다.

## Lifecycle 조합 DTO

✓ `LifecycleCmpstn`은 `lifecycleKey`·`lifecycleDesc`와 nullable `resolvedAt`·`changedAt`(현재 상태로 바뀐 UTC 시각, 같은 형식, 현재 Keep 일괄 조회에서만 채움)을 제공한다. Keep의 현재 완료 전이 시각은 UTC ISO-8601 문자열(`yyyy-MM-dd'T'HH:mm:ss.SSSSSS'Z'`)로 표시한다. 완료 시각을 제공하지 않는 콘텐츠의 값은 null이다. Keep의 저장·조회 계약은 [Prospective 인터랙션 스펙](../prospective/interaction-spec.md)의 Keep 완료 시각 항목이 소유한다.

## 모바일 공통 HTTP 연결 오류

✓ `api/client.ts`의 `request`는 응답 본문까지 15초 제한을 적용하고 시간 초과 시 AbortController로 요청을 중단한다. 연결 실패·시간 초과는 `ApiConnectionError`(status 0, reason network/timeout)로 구분하며 네트워크와 휴대폰·PC Tailscale 확인 문구를 전달한다. 쓰기 요청은 서버 처리 여부가 미확정일 수 있음을 알리고 자동 재전송을 금지한다. 시간 초과 뒤 늦게 온 응답은 토큰 저장·401 로그아웃을 수행하지 않는다. 완료·오류 시 타이머와 호출자 취소 구독을 해제하며 HTTP 오류 메시지·401 처리·multipart boundary 계약을 유지한다.

## P6Spy 푸시 자격정보 로그 제외

✓ `P6SpySlf4JLogger`는 `keep_reminder_device` SQL을 메시지 포맷 전에 제외한다. ExpoPushToken·ExponentPushToken이 포함된 SQL·직접 로그·예외 원문은 출력하지 않는다. 다른 SQL의 INFO·quiet DEBUG와 ERROR/WARN 계약은 유지한다.

## 모바일 인증과 Keep 푸시 연결

✓ `AuthProvider`는 인증 소유자에 맞춰 Keep 푸시 등록을 연결하고 수신 상태를 인증 오류와 분리해 제공한다. 로그아웃은 실행 중 등록의 종료·기기 해제를 확인한 후 기존 서버 로그아웃과 로컬 토큰 정리를 수행한다. 해제 실패는 인증을 보존한다. 전역 401은 등록 인증 세대를 즉시 무효화한다. `NavigationContainer`의 ready·state change는 인증 후 대기 알림 진입을 재개한다.

✓ 관련 글 연결 모달은 `useRelatedContentModalStore` (`features/attachable/stores/relatedContentModal.ts`)가 상태·검색·선택·검증·저장을 소유한다. 엔트리의 관련 글 추가와 `RelatedContentAddModal`은 이 store를 직접 사용한다. 열기 전 인증 확인, 출처와 같은 대상 유형 기본값, 검색 실패와 빈 결과 구분, 자기 자신 연결 금지 및 저장 결과 계약을 유지한다. 전송을 시작한 저장은 이전 창을 닫아도 완료될 수 있지만, 그 응답은 새 창의 폼·잠금·안내·호스트 갱신에 관여하지 않는다.

✓ 댓글 등록/수정·목록은 `useCommentModalStore`, 이력 조회·복원·삭제는 `useHistoryModalStore`, 첨부파일 목록은 `useFileListModalStore`가 각 상태와 액션을 소유한다. 호출 화면과 모달은 전용 store에 직접 연결하며, 열기 전 인증 확인·닫기 초기화·이력 쓰기 잠금·인증 만료 오류 전파·호스트 갱신 책임을 유지한다. `CommentListItem`·`HistoryItem`·`FileRecord` 타입은 각 전용 store에서 제공한다.

첨부파일 목록은 성공한 빈 응답만 첨부 없음으로 표시하며, 일시 조회 실패에는 현재 파일 그룹만 다시 시도한다. 닫힌 창과 이전 파일 그룹의 응답을 폐기한다.

✓ 태그 목록·프로필 호출자는 각 전용 store에 직접 연결한다. 개인·게시판 말머리 관리의 TEXT_CLASS_CD 선택지는 태그 프로필 store의 동일 상태와 최초 로드 함수를 공유한다. 상태·라이프사이클 액션은 HTTP 요청·결과 변환·인증 만료 전파를 담당하고 모달 상태와 호스트 갱신은 호출자가 소유한다.

✓ 일정 편집은 `useScheduleEditor`가 폼·저장 중 상태·선택지·휴가/종료일 조건·초기화·참여자·검증·저장을 소유한다. `ScheduleCalendar`는 모달·날짜 피커 수명·상세 조회/삭제·달력/목록 조회를 소유하고 종료일 표시 동기화·모달 닫기·현재 조회 갱신을 콜백으로 연결한다. 저장 성공은 모달 닫기 → 결과 안내 → 현재 조회 갱신 순서를 따른다.

### 댓글 저장과 호스트 갱신

공통 댓글 등록·수정 모달은 `features/attachable/CommentRegistModal.vue`가 소유한다. 저장 성공 안내 확인 뒤 `saved` 이벤트로 저장 대상 `refId`·`refContentType`을 전달하며, 화면별 재조회는 마운트한 호스트가 담당한다. 저널 일자·일간 팝업·검색·스레드 호스트는 현재 경로의 저널 갱신을 수행하고, 스레드 댓글이면 현재 스레드 목록도 갱신한다. 게시판 호스트는 같은 게시판의 현재 목록과 같은 게시물의 열린 상세를 갱신한다. 인증 확인·저장 확인·정적 backdrop·닫기 보호와 중첩 모달 스택은 공통 댓글 계약을 따른다. 댓글 등록·수정 시작부터 인증과 상세 조회는 최신 편집 방문만 반영하며, 창을 닫으면 진행 중인 조회의 소유권을 끝낸다.
