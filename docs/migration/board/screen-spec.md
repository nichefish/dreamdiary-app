# 게시판 화면 스펙 (Board Screen Spec)

> 전체 라우트 목록: `docs/migration/vue-screen-overview.md`

웹 게시글·댓글 수정 저장과 삭제는 [공통 확인 대기 계약](../common/interaction-spec.md#crud-수정삭제-확인)을 따른다. 등록은 기존 확인 흐름을 유지한다.

## 라우트·화면 매핑

| 화면 | Vue route | Vue view | 구현 |
|------|-----------|----------|------|
| 게시판 목록 | `/board/:boardKey` | `BoardPostList.vue` | ✓ |

---

## 게시판 목록 (`board-post-list`)

- **Vue SPA**: `/board/:boardKey`
- **스토어**: `features/board/stores/boardPost.ts`
- **레이아웃**: `BoardPostLayout` > `BoardPostViewToolbar` + `BoardPostList.vue`
- **i18n**: 목록 조회 오류는 현재 locale의 클라이언트 카탈로그 메시지를 표시한다. 목록 API 실패(`board.post.list.load.failure`)는 테이블에 표시하며 정상 빈 목록(`board.post.list.empty`)과 구분한다. 실패·`rslt` soft-fail 시 직전 성공 목록을 유지한다. 등록·수정·삭제 결과는 서버 `message`를 우선 사용하고, 서버 메시지가 없을 때 현재 locale의 클라이언트 카탈로그 메시지를 표시한다.

### Layout Structure

- 레이아웃: `BoardPostLayout` (사이드바 없음). `BoardPostViewToolbar`(등록, `pe-5 mt-3 mb-1`)를 목록 위에 둔다. ASIDE는 없다. 탭용 `mt-5` 빈 여백은 두지 않는다.
- Vue 목록 본문 상단은 breadcrumb와 중복되는 `게시판` 제목을 렌더링하지 않는다. 헤더·검색 카드는 **저널 스레드 목록과 동일 골격**이되 등록은 뷰 툴바로 옮긴다(변경 전: 검색 카드 우측 등록).
  - 상단 행: 태그 클라우드만.
  - 하단 행(`border-top pt-3`): 말머리 select + 키워드 input + 검색·초기화 버튼.
  - 검색 카드는 `margin-top: 0`으로 툴바에 붙인다.
- **검색 필터**: `store.filterKeyword`/`filterPrefixId`를 API의 `searchKeyword`/`prefixId`로 전송한다. 검색 실행은 항상 첫 페이지부터 조회하고, 초기화는 두 조건을 비운 뒤 재조회한다.
- **태그 클라우드**: `GET /api/tags?contentType=<boardKey>` 로 조회한다(스레드와 같은 범용 태그 API). 표시는 공통 `TagCloud`(저널·Keep 과 동일)를 쓴다. 태그 버튼 클릭은 저널과 같은 `TagContextMenu`를 열며, 첫 항목은 이 화면의 주 동작인 목록 필터 토글(거르기/해제), 둘째 항목 「태그 설정」은 `contentType=<boardKey>` 태그 프로필 모달을 연다. 게시판 태그는 `tag_content.ref_content_type` 에 **boardKey**(예: `TEST`)로 저장되며 `ContentType` enum 의 `BOARD` 가 아니다 — 게시물 목록 API 의 `contentType` 규약과 같다. 태그 버튼 클릭 시 해당 태그로 목록을 거르고, 같은 태그를 다시 누르면 해제한다. 태그 조건은 공통 `BaseAttachableSearchParam.tags`(List&lt;Integer&gt;)로 전달하므로 `BoardPostSearchParam` 에 별도 필드가 필요 없다. 태그 클라우드는 게시판 전환(`setBoard`) 시마다 다시 조회하고, 초기화는 태그 선택도 함께 해제한다.
- **행 액션**: 목록 행의 수정·삭제는 저널 스레드 목록·저널 일자와 동일하게 `...` 컨텍스트 메뉴(`data-kt-menu`)로 제공한다(테이블 행 액션 SSOT). `.table-responsive`가 없으므로 overflow portal은 쓰지 않는다. 트리거 `@click.stop` 금지(KTMenu body 위임); 행 상세는 `isMetronicMenuEventTarget` 가드. `store.loading` 종료 시 `reinitMetronicAfterDom()` 재바인딩.
- **말머리 선택지**: `GET /api/board/{boardKey}/prefixes`는 `GLOBAL + boardKey` Scope의 활성 Prefix를 `sort_order,id` 순으로 반환한다. Scope가 아직 없으면 빈 목록을 반환한다. 게시판 전환과 같은 boardKey 화면 재진입(`setBoard`) 시마다 다시 조회하며 활성 Prefix가 없으면 화면은 **말머리 select를 렌더링하지 않는다**.
- **등록·수정 폼**: 말머리는 `prefixId` nullable 단일 선택이다. 활성 선택지가 있으면 말머리 `col-lg-2` + 제목 `col-lg-10`으로 배치하고, 없으면 제목을 `col-12`로 유지한다. 기존 비활성 말머리를 가진 글은 수정 화면에서 해당 값을 사용 중지 상태로 표시하며 같은 선택을 유지하거나 활성 값/없음으로 바꿀 수 있다.
- **변경 전/후**: 공통 코드의 `category_group_code/category_code` 문자열을 조회·저장하던 경로와 Vue 이식 중 누락된 등록 폼 분류 select를 제거한다. 현재는 게시판별 `GLOBAL + boardKey` Scope 소속 Prefix를 `prefix_content(ref_id, ref_content_type=boardKey, prefix_id)`에 저장하고 서버가 Scope 일치와 활성 신규 선택을 검증한다. `board.prefix_scope_id`, `board_post.prefix_id`, 게시판 간 목록 공유는 제거됐으며 Category/Prefix dual-path는 없다.

### Key UI Elements

| Element | Type | class/id | Data source | Notes |
|---------|------|----------------|-------------|-------|
| 뷰 툴바 | `BoardPostViewToolbar` | Vue 신규 툴바 | `useBoardPostStore.openRegist` | 등록 버튼만. 저널 스레드·결산 액션 행과 동형(`pe-5 mt-3 mb-1`). ASIDE 없음 |
| Vue 태그·검색 카드 | `.card.mb-4` + `margin-top: 0` | Vue 신규 검색 카드 | `/api/tags?contentType=<boardKey>`, `/api/board/{boardKey}/prefixes` | 태그·말머리·제목 검색. 등록은 뷰 툴바로 이동 |
| 회사생활 안내 버튼 | `<button>` | `.btn.btn-sm.btn-light.btn-active-secondary.mx-1` | `board == 'cmpyLife'` | `blink` 애니메이션 + `bi-lightbulb-fill.text-noti` |
| 테이블 | `<table>` | `.table.align-middle.table-row-dashed.fs-small.gy-5.table-fixed.hoverTable.mb-3` | `store.postList` | `BoardPostList.vue` 렌더 |
| 번호 열 | `<th>` | `.text-center.wb-keepall.w-10.hidden-table` | `post.rnum` | 모바일 숨김 |
| 제목 열 | `<th>` | `.col-lg-8.col-9.text-center.wb-keepall` | `post.title` | 태그 포함 시 `pb-4` |
| 첨부파일 열 | `<th>` | `.col-lg-1.text-center.wb-keepall.hidden-table` | 파일 정보 | 모바일 숨김 |
| 제목 링크 | `<a>` | `.text-dark.vertical-middle.text-underline-dotted` | `post.title`, `post.board`, `post.id`, `post.notionPageId` | 상세 페이지 링크 |
| 말머리 배지 | `<span>` | `.ctgr-span.ctgr-gray` | `post.prefix.name` | 기존 중립 스타일로 제목 앞 표시 |
| 댓글 수 | Vue 인라인 | `.text-noti.btn-active-warning.cursor-pointer` | `post.comment.cnt` | 댓글 모달 오픈 |
| 신규 배지 | `.badge.border-0.text-white.bg-noti.blink.fs-8.ms-2` | `post.isNew` | N 텍스트 blink |
| 태그 목록 | Vue 인라인 | `.me-6.fs-7` | `post.tag.list` | `#` 접두사 태그 배지 |
| 모달 보기 버튼 | Vue 인라인 | `.badge.badge-secondary.p-2.btn-white.bg-hover-white.blank.blink-slow.float-end` | `post.id` | `bi-stickies.text-noti` |
| 첨부파일 버튼 | Vue 인라인 | `.badge.badge-secondary.p-2.btn-white.blink-slow` | `post.fileGroupId` | `bi-file-earmark-arrow-down.text-info` |

### Action Buttons & Interactions

| Action | Trigger | handler | Expected behavior |
|--------|---------|---------|-------------------|
| 등록 모달 열기 | 뷰 툴바(`BoardPostViewToolbar`) 등록 버튼 클릭 | `store.openRegist()` | 등록 모달 오픈 |
| 게시글 상세 이동 | 제목 링크 클릭 | `board`/`id`/`notionPageId`로 상세 이동 | 상세 페이지 이동 |
| 상세 모달 열기 | `bi-stickies` 아이콘 클릭 | `useBoardPostStore.openDetail(id)` | 상세 모달 오픈 |
| 댓글 모달 | 댓글 수 클릭 | `commentStore.openCommentList(id, contentType)` | 댓글 목록 모달 |
| 파일 모달 | 첨부파일 아이콘 클릭 | `fileListStore.openFileList(fileGroupId)` | 파일 목록 모달 |
| 태그 상세 | 태그 클릭 | `tagProfileStore.openTagProfile(payload)` | 태그 상세 모달 |

### Data Displayed

목록 데이터(`store.postList`) 각 행:
- `post.rnum`: 행 번호
- `post.id`: 게시글 ID
- `post.board`: 게시판 구분
- `post.notionPageId`: Notion 페이지 ID (있을 경우)
- `post.title`: 제목
- `post.prefix`, `post.prefixId`: 말머리 표시 정보와 단일 FK
- `post.isNew`: 신규 여부
- `post.comment.cnt`: 댓글 수
- `post.contentType`: 컨텐츠 타입 (댓글 모달용)
- `post.fileGroupId`: 파일 그룹 ID
- `post.fileGroupInfo.fileRecordList`: 파일 목록 (유무 체크)
- `post.tagStrList`, `post.tag.list`, `tag.tagId`, `tag.ctgr`, `tag.name`: 태그

### Modals opened from this page

| Modal | 파일 | 열리는 조건 |
|-------|------|-----------|
| 게시글 상세 | `BoardPostDetailModal.vue` | 모달 아이콘 클릭 |
| 댓글 목록 | `CommentListModal.vue` | 댓글 수 클릭 |
| 파일 목록 | `FileGroupListModal.vue` | 첨부파일 아이콘 클릭 |

### Special behaviors

- `board == 'cmpyLife'` 조건 분기: 회사생활 게시판이면 안내 버튼 추가 렌더
- 신규 게시글 blink 배지 (`bg-noti blink`)
- 상세 모달은 `useBoardPostStore.openDetail(id)`로 연다.

## 독립 상세 삭제

- 삭제 성공은 결과 안내와 목록 재조회를 기존대로 수행한다. 목록으로 교체 이동하는 동작은 삭제를 시작한 독립 상세 방문에만 적용한다.

## 상세 댓글

- 게시물 독립 상세와 빠른 보기 모달의 공통 본문은 댓글 제목·건수·본문 목록과 빈 상태를 표시한다. 댓글 등록 버튼은 해당 게시물의 ID와 contentType으로 공통 등록 모달을 열고, 건수 버튼은 공통 댓글 목록 모달을 연다. 식별 정보가 없으면 열기를 차단하고 경고 로그를 남긴다.
- 등록 성공 안내 확인 뒤 저장 대상 게시판의 현재 목록 페이지와, 같은 게시물이 열려 있으면 그 상세를 재조회한다. 검색 조건과 상세 표면(페이지·모달)을 유지한다. 다른 게시판으로 이동한 뒤 도착한 저장 성공은 현재 게시판을 갱신하지 않는다.
- 댓글 등록·수정 모달은 공통 attachable 영역에서 저장을 처리하고 저장한 대상의 ID·contentType을 호스트에 전달한다. 게시판 레이아웃이 등록·목록 모달을 마운트한다.
