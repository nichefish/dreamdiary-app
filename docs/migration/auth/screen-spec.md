# 인증/사용자 화면 스펙 (Auth & User Screen Spec)

> Vue 라우트: `app/frontend-vue/src/app/router/index.ts` / React 라우트: `app/frontend-react/src/router.tsx`
> 전체 라우트 목록: `docs/migration/vue-screen-overview.md`, `docs/migration/react-screen-overview.md`
> 웹의 프로필·비밀번호·저널 설정 수정 저장과 이미지 변경·삭제는 [공통 확인 대기 계약](../common/interaction-spec.md#crud-수정삭제-확인)을 따른다. 계정 신청과 인증·로그아웃 확인은 기존 흐름을 유지한다.
> 인증/사용자 Vue store의 API 결과 메시지는 서버 `message`를 우선 사용하고, 서버 메시지가 없을 때는 현재 locale의 클라이언트 카탈로그 메시지를 fallback으로 사용한다.

## 라우트·화면 매핑

| 화면 | Vue route | Vue view | React view | 레이아웃 | Vue | React |
|------|-----------|----------|------------|---------|-----|-------|
| 로그인 | `/sign-in` | `SignIn.vue` | `SignInPage.tsx` | AuthLayout | ✓ | ✓ |
| 계정 신청 | `/user/signup` | `UserSignupPage.vue` | — | AuthLayout | ✓ | ❌ |
| 계정 인증 결과 | `/auth/verify-result` | `VerifyResultPage.vue` | — | AuthLayout | ✓ | ❌ |
| 내 설정 | `/my/profile`, `/my/security`, `/my/journal`, `/my/prefixes`, `/my/files` | `UserMyPage.vue` + `UserMy*Tab.vue` | — | DefaultLayout | ✓ | ❌ |

> 계정 신청 승인 관리는 계정 관리 화면의 탭(`/admin/users?tab=signup`)으로 흡수됐다. 관리자 기능이므로 `admin/screen-spec.md` 참조.

---

## 로그인 (`sign-in`)

**Vue view**: `app/frontend-vue/src/features/auth/SignIn.vue`  
**Vue 스토어**: `shared/auth/stores/auth.ts`

**React view**: `app/frontend-react/src/features/auth/SignInPage.tsx`  
**React 스토어**: `shared/auth/authStore.ts` (zustand)  
**React 레이아웃**: `app/layouts/AuthLayout.tsx`  
**Spring 서빙**: `/react-app/**` → `static/react-app/` SPA fallback (`WebMvcContextConfig`)

**기능**:
- ID/PW 폼 로그인 → `POST /api/auth/login`
- JSON 로그인 성공은 웹 보안 체인의 세션 인증 전략을 실행하고, provider가 반환한 인증을 새 Spring Security context에 등록해 같은 저장소에 저장한 뒤 성공 후처리를 수행한다. 기존 인증 세션에서 계정을 전환해도 응답·JWT·앱 세션·보호된 조회의 인증 주체가 새 계정으로 일치한다. 세션 고정 보호와 클라이언트 채널별 동시 로그인 정책은 같은 체인의 설정을 사용한다.
- 로그인 처리 중에는 ID·비밀번호·로그인 유지·언어 선택·로그인·소셜 로그인·회원가입 버튼을 비활성화하고 중복 제출을 막는다. 잠금은 인증 확인과 성공 후 화면 이동이 끝날 때까지 유지한다. 실패·통신 오류·비밀번호 변경 안내로 입력을 다시 받을 수 있으면 해제한다. 중복 로그인 확인과 확인 후 재시도 또는 취소 후 세션 정리도 같은 잠금 구간에 포함한다. 필수 입력 검증 실패 시에는 요청과 잠금을 시작하지 않으며, 기존 화면 배치와 로그인 버튼 스피너를 유지한다.
- 언어 선택은 카탈로그·언어 저장값·`Accept-Language` 헤더를 갱신한다. 비로그인 상태에서는 메뉴 API를 호출하지 않으며, 언어 변경의 메뉴 재조회는 카탈로그 로딩 후 현재 로그인 상태인 경우에만 수행한다.
- 아이디 또는 비밀번호가 비어 있으면 `POST /api/auth/login`을 호출하지 않고 해당 필드에 `auth.login.required`를 표시한다. 빈 비밀번호 제출은 로그인 실패로 집계하지 않는다.
- POST /api/auth/login internal server errors return HTTP 500 with a login-scoped error message and must not be classified as login-required/session-expired.
- Vue auth verification treats only HTTP 401 from `/api/auth/get-auth-info` as unauthenticated/session-expired; HTTP 403, HTTP 500, and network failures surface as auth verification/runtime errors and must not purge auth state as a login-required diagnosis. 정상 인증 결과는 새로고침 시 초기화되는 메모리에 15초간 신선한 상태로 보존하고, 같은 구간의 라우트 이동은 서버 조회를 생략한다. 로그인·프로필 변경·팝업 사전 확인은 `force` 검증을 사용한다.
- Google OAuth2 소셜 로그인 → `/oauth2/authorization/google` (팝업)
- Naver OAuth2 소셜 로그인 → `/oauth2/authorization/naver` (팝업)
- 로그인 실패 메시지 표시
- 로그인 실패 횟수 및 계정 잠금 정책은 `POST /api/auth/login` JSON 로그인에서도 적용
- 로그인 실패 응답이 `isDupIdLogin`이면 중복 로그인 확인 다이얼로그 표시 후 확인 시 재로그인, 취소 시 `/api/auth/expire-session` 호출
- 로그인 실패 응답이 `isCredentialExpired` 또는 `needsPasswordReset`이면 로그인 비밀번호 변경 모달 오픈
- 로그인 비밀번호 변경 모달 저장 → `POST /api/auth/login-pw-chg`
- 로그인 비밀번호 변경은 `auth_policy.password_history_count` 기준으로 현재 비밀번호와 최근 이력 재사용을 막는다. 정책값 기본은 `2`이며, `0`이면 재사용 검사를 수행하지 않는다.
- 별도 `redirect`가 없는 로그인 성공 → `/journal/daily` 일간 뷰로 이동

---

## 계정 신청 (`user-signup`)

**Vue view**: `app/frontend-vue/src/features/auth/UserSignupPage.vue`

**기능**:
- 신규 계정 신청 폼 (이름, 이메일, 비밀번호 등)
- 신청 확인은 공통 `swalConfirm()`(SweetAlert2)으로 표시하며, 확인 후에만 신청 요청을 전송한다. 취소하면 입력값을 유지한다.
- 상단 홈 링크와 하단 돌아가기 버튼은 같은 `swalConfirm()`으로 입력 내용 폐기를 확인한다. 확인하면 `/sign-in`으로 이동하고, 취소하면 화면과 입력값을 유지한다.
- 신청 완료 → `POST /api/user/signup-requests`
- 신청 결과는 `swalAjaxResult()`로 표시하고, 성공 안내가 닫힌 뒤 `/sign-in`으로 이동한다. 실패하면 입력 화면을 유지한다.
- **i18n**: 화면 내 모든 UI 텍스트는 `useLocaleStore.t()` 카탈로그 키로 표시 (`user.signup.*`, `user.form.*`, `user.profile.*`, `user.emplym.*`). 이메일 필드 레이블도 `user.form.email`을 사용하며 관련 messages_ko/en.properties 키를 동일하게 제공한다.

---

## 계정 인증 결과 (`auth-verify-result`)

**Vue view**: `app/frontend-vue/src/features/auth/VerifyResultPage.vue`

**기능**:
- 이메일 인증 토큰 결과 표시
- `?status=success` → "인증이 완료되었습니다"
- `?status=failure&message=...` → "인증에 실패했습니다" + 메시지
- **i18n**: 화면 내 모든 UI 텍스트는 `useLocaleStore.t()` 카탈로그 키로 표시 (`auth.verify.*`). 관련 messages_ko/en.properties 키 일괄 정의 완료.

---

## 내 설정 (`user-my`)

- **Vue SPA**: `/my/profile`, `/my/security`, `/my/journal`, `/my/prefixes`, `/my/files` (`/my`는 `/my/profile`로 redirect)
- **스토어**: `features/user/stores/userMy.ts`, `features/user/stores/userCategories.ts`
- **본문 상단**: breadcrumb와 중복되는 제목·설명문 및 별도 새로고침 버튼은 렌더링하지 않는다. 프로필 이미지·닉네임·계정·역할 공통 정체성 헤더와 URL 기반 탭을 표시한다.
- **메뉴 모드**: `/my` 진입은 사용자/관리자 메뉴 모드를 전환하지 않는다. 관리자 모드에서 프로필 메뉴로 들어오면 관리자 사이드바를 유지하고, 사용자 모드에서 들어오면 사용자 사이드바를 유지한다.

### URL 기반 탭

| 탭 | Route | 컴포넌트 | 동작 |
|---|---|---|---|
| 내 정보 | `/my/profile` | `UserMyProfileTab.vue` | 개인 연락처·프로필은 조회·수정하고 재직 정보는 조회 전용으로 표시한다. |
| 보안 | `/my/security` | `UserMySecurityTab.vue` | 허용 IP를 표시하고 비밀번호 변경 모달을 연다. |
| 저널 설정 | `/my/journal` | `UserMyJournalTab.vue` | 저널 일자 공통 진입점에서 사용할 일간·주간·월간 기본 보기를 조회·저장한다. |
| 말머리 관리 | `/my/prefixes` | `UserMyPrefixesTab.vue` | 초기 화면의 작은 `저널` 도메인 헤더 아래 `일기 챕터 / 노트 챕터 / 일기 / 꿈 / 노트` 고정 대상 5행, 이어서 `Keep` 도메인 헤더 아래 `Keep 항목`(content_type `PROSPECTIVE_KEEP`) 1행을 표시하고, 행을 누르면 해당 개인 Prefix 목록의 생성·수정·정렬·색·활성 상태를 관리하는 공통 모달(`PersonalPrefixManageModal`)을 연다. 스레드 말머리(`JOURNAL_THREAD`)는 저널 스레드 목록의 말머리 탭 행과 등록·수정 공용 편집 폼에서 같은 모달로 관리한다. 색은 태그 프로필 모달과 같은 `TEXT_CLASS_CD` select 로 고르며 선택지·표시 규약을 그대로 공유한다. |
| 개인 보관함 | `/my/files` | `UserMyFilesTab.vue` | 로그인 사용자 본인의 서버 폴더 파일을 조회·업로드·다운로드한다. |

### 개인 보관함

- `GET/POST /api/my/files`, `GET /api/my/files/download?name=`는 매 요청 인증을 요구한다. 서버 인증 정보의 사용자 영속 ID만 폴더 선택에 사용하며 요청으로 소유자를 지정하지 않는다. 관리자도 본인의 보관함을 사용한다.
- 저장 위치는 `app.personal-files.root-dir`(기본 `files/personal`) 아래 `{사용자 영속 ID}/`다. 폴더 바로 아래에 복사한 일반 파일은 DB 등록 없이 다음 목록 조회에 표시된다. 하위 폴더·숨김 파일·임시 업로드 파일·심볼릭 링크는 제공하지 않는다. 파일은 공개 정적 경로 밖에 보관한다.
- 파일명·크기·수정 시각과 다운로드를 표시하고 파일 하나를 선택해 업로드한다. 업로드 중 중복 전송을 막고 진행률을 표시한다. 업로드는 기존 서버의 500MB 요청 한도를 따르며 같은 이름은 409로 거부해 기존 파일을 보존한다. 쿠키 인증 업로드는 `X-Requested-With: XMLHttpRequest`를 요구해 외부 사이트의 단순 form POST를 차단한다. 실패한 업로드는 임시 파일을 정리하고 미완성 파일을 게시하지 않는다. 응답이 유실되면 목록으로 결과를 확인하며 자동 재전송하지 않는다.
- 다운로드는 인증된 요청에서 첨부 파일로 스트리밍하며 파일 종류에 따라 실행·미리보기를 하지 않는다. 응답은 브라우저·공유 캐시에 저장하지 않는다. 경로 이탈·운영체제 특수 파일명·링크를 통한 다른 폴더 접근을 거부한다.
- 목록 실패는 빈 상태와 구분하고 재시도를 제공한다. 업로드 성공 후 목록 갱신 실패는 업로드 성공과 조회 오류를 함께 표시하며 재시도는 조회만 수행한다. 업로드 결과를 확인하지 못했다는 안내는 목록 오류와 독립이며, 업로드 결과가 불명확해진 뒤 시작한 목록 조회가 성공하면 해제한다. 화면 해제·인증 사용자 변경 후 이전 응답을 반영하지 않는다. 실제 저장 경로와 복사 절차는 `docs/DEV_NOTES.md`의 개인 보관함 절을 따른다.

### 공통 설정 동작

- 탭은 로컬 상태가 아니라 Vue Router 하위 route로 유지하므로 새로고침·직접 URL 진입·브라우저 앞뒤 이동 시 같은 탭을 복원한다.
- 공통 헤더의 보안 버튼은 `/my/security`로 이동하며 비밀번호 모달을 직접 열지 않는다.
- 프로필 이미지 변경·삭제는 탭과 무관하게 공통 헤더에서 처리하고 사용자 정보와 인증 상태를 함께 갱신한다. 변경·삭제 성공 뒤 화면 갱신에 실패하면 성공한 작업과 갱신 오류를 함께 표시하며 다시 시도는 조회만 수행한다.
- 내 정보 수정은 로그인 사용자 본인의 `nickname`, `phoneNumber`, `profile.brthdy`, `profile.lunarYn`, `profile.proflCn`만 허용한다. `username`, 역할·허용 IP, 재직 정보는 요청 계약에 포함하지 않는다.
- 생년월일과 달력 구분은 한 행에 표시한다. 조회 상태는 날짜 뒤에 `(양력|음력)`을 붙이고, 편집 상태는 날짜 입력 오른쪽의 토글을 사용해 OFF `양력`·ON `음력`을 명시한다. 모바일에서는 날짜 입력과 토글을 세로로 배치한다.
- 계정 이메일은 OAuth2 사용자 식별에도 사용되며 일반 프로필 저장 요청의 변경 필드에 포함되지 않는다.
- 저장 성공 후 내 정보와 인증 상태를 다시 조회해 공통 정체성 헤더·계정 메뉴의 닉네임을 서버 확정 상태로 갱신한다.
- 저널 설정은 `GET /api/journal/settings/me`의 서버 확정값을 표시하고 `PUT /api/journal/settings/me`로 선택값만 저장한다. 저장 버튼은 선택값이 서버 확정값과 다를 때 활성화한다. 조회 실패 동안에는 값을 표시하거나 편집하지 않고 같은 탭에서 설정만 다시 조회한다. 저장 실패는 선택을 유지한다.
- 말머리는 콘텐츠당 0개 또는 1개다. 관리 화면은 `(user, content_type)`별 개인 Scope를 `JOURNAL_CHAPTER_DIARY`, `JOURNAL_CHAPTER_NOTE`, `JOURNAL_DIARY`, `JOURNAL_DREAM`, `JOURNAL_NOTE`, `JOURNAL_THREAD`로 분리한다. 챕터 말머리는 일기 챕터·노트 챕터로 나뉘며, 챕터의 attachable 정체성(`prefix_content.ref_content_type`)은 `JOURNAL_CHAPTER`로 유지한다.
- 대상 5행은 Scope 존재 여부와 무관하게 `저널` 도메인 그룹 안에 `일기 챕터 / 노트 챕터 / 일기 / 꿈 / 노트` 순으로 항상 표시한다. 초기 화면에서는 각 목록을 미리 조회하거나 말머리 미리보기를 표시하지 않고, 행을 눌러 관리 모달을 열 때 해당 `contentType` 목록만 조회한다. Prefix가 하나도 없는 모달은 빈 상태와 추가 버튼을 표시하며 최초 등록 시 서버가 Scope를 lazy 생성한다.
- 이번 화면 SAVEPOINT는 여섯 목록 관리까지만 포함하고 실제 챕터·일기·꿈·노트 등록·수정 소비 연결은 후속 범위다.
- Prefix는 해당 Scope의 평면 목록이며 이름·색 의미 코드·정렬·활성 상태를 관리한다. 비활성화는 기존 콘텐츠 선택을 보존한다.

### Layout Structure

- 레이아웃: 앱 기본 레이아웃.
- 툴바: 별도 툴바 없음. `/my` 화면 진입 시 사용자 정보를 조회하고, 프로필 이미지 변경/삭제 후에는 내부적으로 사용자 정보와 인증 상태를 갱신한다.
- 메인 영역: `UserMyPage.vue` — 공통 정체성 헤더(프로필 이미지·닉네임·계정·역할) + URL 기반 탭(`UserMyProfileTab` / `UserMySecurityTab` / `UserMyJournalTab` / `UserMyPrefixesTab` / `UserMyFilesTab`).
- 모달: 비밀번호 변경 모달(보안 탭)

### Key UI Elements

| Element | 컴포넌트 | Notes |
|---------|----------|-------|
| 페이지 셸 | `UserMyPage.vue` | 공통 정체성 헤더 + URL 기반 탭 |
| 탭 | `UserMyProfileTab` / `UserMySecurityTab` / `UserMyJournalTab` / `UserMyPrefixesTab` | 프로필·보안·저널 설정·말머리 관리 |
| 프로필 이미지 | 프로필 탭 내 파일 입력 | `.png`, `.jpg`, `.jpeg` 허용 |

### Action Buttons & Interactions

`UserMyPage.vue`와 탭 컴포넌트가 처리한다.

| Action | 기대 동작 |
|--------|----------|
| 수정 | 내 정보 탭의 개인 연락처·프로필 표시를 편집 폼으로 전환한다. 재직 정보는 조회 전용으로 유지한다. |
| 저장 | 「내 정보를 저장하시겠습니까?」 확인 후 로그인 사용자 본인의 닉네임·개인 연락처·생년월일·음력 여부·자기소개를 저장한 뒤 서버 상태를 다시 조회한다. 확인을 취소하면 API를 호출하지 않고 편집 상태를 유지한다. |
| 취소 | 저장하지 않고 조회 상태로 돌아가며 서버에서 조회한 값을 복원한다. |
| 말머리 관리 모달 | `저널` 그룹의 `일기 챕터 / 노트 챕터 / 일기 / 꿈 / 노트` 행을 누르면 해당 `(user, content_type)` 목록만 조회해 관리 모달(`PersonalPrefixManageModal`)을 연다. 모달을 닫을 때 편집 중이면 미저장 변경 폐기 확인을 표시하고, 취소하면 현재 모달과 편집 상태를 유지한다. |
| 프로필 이미지 업로드 | 파일 선택 후 `/file/fileUploadAjax.do` 업로드 |
| 프로필 이미지 삭제 | 이미지 제거 |
| 비밀번호 변경 | 비밀번호 변경 모달 오픈 |

### Data Displayed

내 설정 데이터 필드(`userMy` store):

**user 객체**:
- `id`, `username`, `nickname`, `email`, `phoneNumber`, `profileImageUrl`
- `userRoles[].roleKey`, `userRoles[].roleName`
- `isAllowedIpY`: IP 허용 여부
- `allowedIpList[].allowedIp`: 허용 IP 목록
- `userInfo.userProfileId`, `userInfo.cmpyNm`, `userInfo.teamNm`, `userInfo.emplymNm`
- `userInfo.rankNm`, `userInfo.rankCd`
- `userInfo.apntcYn`: 수습 여부 (`Y`/`N`)
- `userInfo.ecnyDt`: 입사일
- `userInfo.retireYn`, `userInfo.retireDt`
- `userInfo.brthdy`: 생년월일
- `userInfo.acntBank`, `userInfo.acntNo`: 계좌 정보
- `userInfo.itemList[].itemNm`, `.itemCn`, `.itemDc`: 추가 항목 목록

**vacation 객체** (입사일 있는 경우만 표시):
- `visible`: `authInfo.hasEcnyDt`
- `statsYy`, `bgnDt`, `endDt`: 연차 기준 연도/기간
- `total`, `used`, `remains`: 총/사용/잔여 연차
- `tooltip`: 연차 상세 내용 (기본연차, 신입연차, 근속연차, 프로젝트연차 조합)

**labels 객체**: 모든 UI 레이블 i18n 텍스트 포함

**errorMsg**: 서버 에러 메시지 (있을 경우 표시)

### Modals opened from this page

| Modal | 파일 | 열리는 조건 |
|-------|------|-----------|
| 비밀번호 변경 | `UserMySecurityTab.vue` | 보안 탭의 비밀번호 변경 버튼 클릭 |

- 비밀번호 변경: 확인을 열 때 검증된 입력을 저장 대상으로 고정하고, 같은 창에서 확인·요청이 진행 중이면 중복 제출하지 않는다. 창을 다시 열면 이전 응답이 새 입력, 오류, 닫기 상태에 영향을 주지 않는다. 이전 변경이 성공한 경우 현재 입력을 가리지 않는 안내로만 알린다.

### Special behaviors

- `vacation.visible`: `authInfo.hasEcnyDt` 기반 — 입사일 없는 사용자에게는 연차 정보 미표시
- 연차 툴팁: 기본연차(신입 여부 포함) + 근속추가연차 + 프로젝트추가연차 조합 문자열 (`\n` 개행)
- 프로필 이미지 업로드: `onchange="return false;"` — Vue에서 직접 파일 접근 후 처리
