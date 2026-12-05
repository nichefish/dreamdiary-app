package io.nicheblog.dreamdiary.global;

/**
 * ApiUrl
 * <pre>
 *  공통 상수 :: 웹사이트 호출 Url 정의.
 * </pre>
 *
 * @author nichefish
 * @see Url
 */
public interface ApiUrl {

    String API_ALIVE_CHECK = Prefix.API + "/alive-check";

    /** 로그인 관련 */
    String API_AUTH_LGN_PROC = Prefix.API + "/auth/login-proc";
    String API_AUTH_LGN_PW_CHG = Prefix.API + "/auth/login-pw-chg";
    String API_AUTH_LGOUT = Prefix.API + "/auth/logout";
    String API_AUTH_REFRESH = Prefix.API + "/auth/refresh";
    String API_AUTH_EXPIRE_SESSION = Prefix.API + "/auth/expire-session";
    String API_AUTH_VERIFY = Prefix.API + "/auth/verify/{token}";
    String API_AUTH_INFO = Prefix.API + "/auth/get-auth-info";
    /** Vue SPA authenticated action preflight. */
    String API_SESSION_PING = Prefix.API + "/session/ping";
    /** Vue SPA용 JSON 로그인/로그아웃 */
    String API_AUTH_LOGIN = Prefix.API + "/auth/login";
    String API_AUTH_LGOUT_JSON = Prefix.API + "/auth/logout-json";

    /** 관리자 홈 */
    String ADMIN_PAGE_BOOTSTRAP = Prefix.API + "/admin/page/bootstrap";

    /** 소셜 로그인 팝업 */
    String OAUTH2_GOOGLE = "/oauth2/authorization/google";
    String OAUTH2_GOOGLE_REDIRECT_URI = "/login/oauth2/code/google";
    String OAUTH2_NAVER = "/oauth2/authorization/naver";
    String OAUTH2_NAVER_REDIRECT_URI = "/login/oauth2/code/naver";

    /** 저널 일자 */
    String JOURNAL_DAYS = Prefix.API + "/journal/days";
    String JOURNAL_DAY = Prefix.API + "/journal/day/{id}";
    /** 저널 일자 축별 완결 플래그 토글 */
    String JOURNAL_DAY_RESOLVED = Prefix.API + "/journal/day/{id}/resolved";
    /** 저널 일자 태그 */
    String JOURNAL_DAY_TAGS = Prefix.API + "/journal/day/tags";
    String JOURNAL_DAY_TAG_GROUP_LIST = Prefix.API + "/journal/day/tag/group-list";
    String JOURNAL_DAY_TAG = Prefix.API + "/journal/day/tag/{tagId}";
    String JOURNAL_DAY_TAG_YYS = Prefix.API + "/journal/day/tag/{tagId}/years";
    String JOURNAL_DAY_TAG_CATEGORIES = Prefix.API + "/journal/day/tag/categories";
    /** 저널 일자 메타 */
    String JOURNAL_DAY_METAS = Prefix.API + "/journal/day/metas";
    String JOURNAL_DAY_META = Prefix.API + "/journal/day/metas/{id}";
    String JOURNAL_DAY_META_YYS = Prefix.API + "/journal/day/metas/{id}/years";
    String JOURNAL_DAY_META_CATEGORIES = Prefix.API + "/journal/day/meta/categories";

    /** 저널 챕터 */
    String JOURNAL_CHAPTERS = Prefix.API + "/journal/chapters";
    /** 꿈(DREAM) 챕터 자동 생성 전용 (수동 챕터 등록 API로는 DREAM 생성 불가) */
    String JOURNAL_CHAPTER_DREAM_AUTO = Prefix.API + "/journal/chapters/dream-auto";
    String JOURNAL_CHAPTER = Prefix.API + "/journal/chapter/{id}";
    /** 챕터 일자 이동 */
    String JOURNAL_CHAPTER_MOVE = Prefix.API + "/journal/chapter/{id}/move";
    String JOURNAL_CHAPTER_EXPORT = Prefix.API + "/journal/chapter/{id}/export";

    /** 저널 엔트리(통합) */
    String JOURNAL_ENTRIES = Prefix.API + "/journal/entries";
    String JOURNAL_ENTRIES_TAGS_BULK = Prefix.API + "/journal/entries/tags/bulk";  // 엔트리 일괄 태그 추가·제거
    String JOURNAL_ENTRIES_TAGS_BULK_UNDO = Prefix.API + "/journal/entries/tags/bulk/undo";  // 일괄 태그 마지막 작업 되돌리기
    String JOURNAL_ENTRY = Prefix.API + "/journal/entry/{id}";
    String JOURNAL_ENTRIES_EXPORT = Prefix.API + "/journal/entries/export";
    /** 작성 중 엔트리·리플렉션 본문 미리보기 (미저장 HTML → markdownContent) */
    String JOURNAL_ENTRY_PREVIEW = Prefix.API + "/journal/entries/preview";

    /** 저널 Reflection(Commentary) 쓰기 — 별도 Aggregate(journal_reflection). 읽기는 대상 엔트리 embed 로 실린다. */
    String JOURNAL_REFLECTIONS = Prefix.API + "/journal/reflections";
    String JOURNAL_REFLECTION = Prefix.API + "/journal/reflection/{id}";
    /** 저널 엔트리 태그(통합) */
    String JOURNAL_ENTRY_TAGS = Prefix.API + "/journal/entry/tags";
    String JOURNAL_ENTRY_TAG_GROUP_LIST_AJAX = Prefix.API + "/journal/entry/tag/group-list";
    String JOURNAL_ENTRY_TAG_CATEGORIES = Prefix.API + "/journal/entry/tag/categories";

    /** Prospective Keep */
    String PROSPECTIVE_KEEPS = Prefix.API + "/prospective/keeps";
    String PROSPECTIVE_KEEP = Prefix.API + "/prospective/keep/{id}";
    String PROSPECTIVE_KEEP_PROJECT = Prefix.API + "/prospective/keep/{id}/project";
    String PROSPECTIVE_KEEP_PREFIX = Prefix.API + "/prospective/keep/{id}/prefix";
    String PROSPECTIVE_KEEP_TAG_CATEGORIES = Prefix.API + "/prospective/keep/tag/categories";

    /** Prospective Project */
    String PROSPECTIVE_PROJECTS = Prefix.API + "/prospective/projects";
    String PROSPECTIVE_PROJECT = Prefix.API + "/prospective/project/{id}";
    String PROSPECTIVE_PROJECT_SORT_ORDERS = Prefix.API + "/prospective/projects/sort-orders";

    /** 저널 스레드 */
    String JOURNAL_THREAD_API_LIST = Prefix.API + "/journal/threads";
    /** 엔트리 소속 메뉴용 저널 스레드 후보 */
    String JOURNAL_THREAD_CANDIDATES = Prefix.API + "/journal/threads/candidates";
    /** 월간·주간 저널 화면용 기간별 스레드 집계 */
    String JOURNAL_THREAD_PERIOD_SUMMARY = Prefix.API + "/journal/threads/period-summary";
    String JOURNAL_THREAD_API = Prefix.API + "/journal/threads/{id}";
    /** 스레드 텍스트 내보내기 */
    String JOURNAL_THREAD_EXPORT = Prefix.API + "/journal/threads/{id}/export";
    /** 스레드 소속 엔트리 목록 조회 / 소속 등록 */
    String JOURNAL_THREAD_ENTRIES = Prefix.API + "/journal/threads/{id}/entries";
    /** 스레드 소속 해제 */
    String JOURNAL_THREAD_ENTRY = Prefix.API + "/journal/threads/{id}/entries/{entryId}";
    /** 엔트리가 속한 스레드 목록 조회 (한 엔트리가 여러 스레드에 속할 수 있다) */
    String JOURNAL_ENTRY_THREADS = Prefix.API + "/journal/entries/{entryId}/threads";

    /** 저널 연간 */
    String JOURNAL_ANNUALS = Prefix.API + "/journal/annuals";
    String JOURNAL_ANNUAL = Prefix.API + "/journal/annual/{yy}";
    String JOURNAL_ANNUAL_DIARIES = Prefix.API + "/journal/annual/{yy}/diaries";
    String JOURNAL_ANNUAL_DREAMS = Prefix.API + "/journal/annual/{yy}/dreams";
    String JOURNAL_ANNUAL_TAGS = Prefix.API + "/journal/annual/{yy}/tags";

    String JOURNAL_ANNUAL_MAKE_AJAX = Prefix.API + "/journal/annual/make";
    String JOURNAL_ANNUAL_MAKE_TOTAL_AJAX = Prefix.API + "/journal/annual/make-total";
    String JOURNAL_ANNUAL_DREAM_COMPT_AJAX = Prefix.API + "/journal/annual/dream-compt";
    /** 저널 연간 총 집계 조회 */
    String JOURNAL_ANNUAL_TOTAL = Prefix.API + "/journal/annual/total";
    /** 저널 연간 리뷰 */
    String JOURNAL_ANNUAL_REVIEWS = Prefix.API + "/journal/annual/reviews";
    String JOURNAL_ANNUAL_REVIEW = Prefix.API + "/journal/annual/review/{id}";

    /** 게시판 */
    String BOARD_POSTS = Prefix.API + "/board/posts";
    String BOARD_POST = Prefix.API + "/board/posts/{id}";
    /** 게시판별 활성 말머리 목록 */
    String BOARD_PREFIXES = Prefix.API + "/board/{boardKey}/prefixes";

    /** 사용자 관리 */
    String USERS = Prefix.API + "/users";
    String USER = Prefix.API + "/users/{id}";
    String USER_PASSWORD_RESET = Prefix.API + "/users/{id}/password-reset";
    String USER_UNLOCK = Prefix.API + "/users/{id}/unlock";
    String USERS_XLSX_DOWNLOAD = Prefix.API + "/users/xlsx-download";
    String USERS_DUPLICATE_USERNAME_CHECK = Prefix.API + "/users/duplicate-check/username";
    String USERS_DUPLICATE_EMAIL_CHECK = Prefix.API + "/users/duplicate-check/email";

    /** 내 정보 관리 */
    String USER_MY_INFO = Prefix.API + "/user/my";
    String USER_MY_UPLOAD_PROFL_IMG_AJAX = Prefix.API + "/user/my/upload-profl-img";
    String USER_MY_REMOVE_PROFL_IMG_AJAX = Prefix.API + "/user/my/remove-profl-img";
    String USER_MY_PW_CF_AJAX = Prefix.API + "/user/my/pw-cf";
    String USER_MY_PW_CHG_AJAX = Prefix.API + "/user/my/pw-chg";

    /** 댓글 */
    String COMMENTS = Prefix.API + "/comments";
    String COMMENT = Prefix.API + "/comment/{id}";

    /** 이력 */
    String HISTORIES = Prefix.API + "/history/{contentType}/{id}";
    String HISTORY = Prefix.API + "/history/{contentType}/{id}/{historyId}";
    String HISTORY_RESTORE = Prefix.API + "/history/{contentType}/{id}/{historyId}/restore";
    String HISTORY_CLEAR = Prefix.API + "/history/{contentType}/{id}/clear";

    /** 관련글 */
    String RELATEDS = Prefix.API + "/related/{contentType}/{id}";
    String RELATED = Prefix.API + "/related/{relatedContentId}";

    /** 상태 */
    String STATES = Prefix.API + "/states";
    /** 라이프사이클 */
    String LIFECYCLES = Prefix.API + "/lifecycles";

    /** 태그 */
    String TAGS = Prefix.API + "/tags";
    String TAG = Prefix.API + "/tags/{id}";
    String TAG_PROFILE = Prefix.API + "/tags/{tagId}/profile";

    /** 인증 정책 (싱글톤 리소스: GET 조회, PUT 갱신) */
    String AUTH_POLICY = Prefix.API + "/auth/policy";

    /** 사용자 그룹 관리 */
    String USER_GROUPS = Prefix.API + "/user/groups";
    String USER_GROUP = Prefix.API + "/user/groups/{id}";
    /** 권한 카탈로그 목록 */
    String PERMISSIONS = Prefix.API + "/permissions";

    /** 메뉴 관리 */
    String MENU_MAIN_LIST_AJAX = Prefix.API + "/menu/menu-main-list";
    String MENUS = Prefix.API + "/menus";
    String MENUS_SORT_ORDERS = Prefix.API + "/menus/sort-orders";
    String MENUS_TREE = Prefix.API + "/menus/tree";
    String MENU = Prefix.API + "/menu/{id}";

    /** 게시판 관리 */
    String BOARD_GROUPS = Prefix.API + "/board/groups";
    String BOARD_GROUP = Prefix.API + "/board/groups/{id}";
    String BOARD_GROUP_USE = Prefix.API + "/board/groups/{id}/use";
    String BOARD_GROUP_UNUSE = Prefix.API + "/board/groups/{id}/unuse";
    String BOARD_GROUPS_SORT_ORDERS = Prefix.API + "/board/groups/sort-orders";
    /** 게시판 관리 문맥의 말머리 목록·등록 */
    String BOARD_GROUP_PREFIXES = Prefix.API + "/board/groups/{id}/prefixes";
    /** 게시판 관리 문맥의 말머리 수정 */
    String BOARD_GROUP_PREFIX = Prefix.API + "/board/groups/{id}/prefixes/{prefixId}";
    /** 게시판 관리 문맥의 말머리 활성 상태 변경 */
    String BOARD_GROUP_PREFIX_ACTIVE = Prefix.API + "/board/groups/{id}/prefixes/{prefixId}/active";

    /** 팝업 관리 (TODO) */
    String POPUP_LIST = "";

    /** 코드 관리 */
    String CODE_GROUPS = Prefix.API + "/code/groups";
    String CODE_GROUP = Prefix.API + "/code/group/{id}";
    String CODE_ITEMS = Prefix.API + "/code/items";
    String CODE_ITEM = Prefix.API + "/code/item";
    String CODE_ITEMS_SORT_ORDERS = Prefix.API + "/code/items/sort-orders";
    String CODE_ITEM_USE = Prefix.API + "/code/item/use";
    String CODE_ITEM_UNUSE = Prefix.API + "/code/item/unuse";

    /** 템플릿 관리 */
    String TMPLATS = Prefix.API + "/tmplats";
    String TMPLAT = Prefix.API + "/tmplat/{id}";
    String TMPLATS_ACTIVE = Prefix.API + "/tmplats/active";

    /** 로그 조회 */
    String LOGS = Prefix.API + "/logs";
    String LOG_STATS_USER = Prefix.API + "/logs/stats-user";
    String LOG = Prefix.API + "/logs/{id}";
    String LOG_LIST_XLSX_DOWNLOAD = Prefix.API + "/log/list-xlsx-download.do";

    /** AI 임베딩 관리 */
    String ADMIN_JOURNAL_ENTRY_EMBEDDING_STATS = Prefix.API + "/admin/journal-entry-embeddings/stats";
    String ADMIN_JOURNAL_ENTRY_EMBEDDING_SYNC = Prefix.API + "/admin/journal-entry-embeddings/sync";
    String ADMIN_JOURNAL_ENTRY_EMBEDDING_REQUEUE_FAILED = Prefix.API + "/admin/journal-entry-embeddings/requeue-failed";
    String ADMIN_JOURNAL_ENTRY_EMBEDDING_QUALITY_EVAL = Prefix.API + "/admin/journal-entry-embeddings/quality-eval";
    String ADMIN_OLLAMA_HEALTH = Prefix.API + "/admin/ollama/health";
    String ADMIN_JOURNAL_ENTRY_ENTITY_STATS = Prefix.API + "/admin/journal-entry-entities/stats";
    String ADMIN_JOURNAL_ENTRY_ENTITY_SYNC = Prefix.API + "/admin/journal-entry-entities/sync";
    String ADMIN_JOURNAL_ENTRY_ENTITY_REQUEUE_FAILED = Prefix.API + "/admin/journal-entry-entities/requeue-failed";

    /** 저널 도메인 설정 */
    String JOURNAL_SETTINGS = Prefix.API + "/journal/settings";

    /** 로그인 사용자의 저널 설정 */
    String JOURNAL_MY_SETTINGS = JOURNAL_SETTINGS + "/me";

    /** 로그인 사용자 개인 파일 보관함 */
    String USER_MY_FILES = Prefix.API + "/my/files";
    String USER_MY_FILES_DOWNLOAD = USER_MY_FILES + "/download";

    /** (공통) 파일 */
    String FILE_DOWNLOAD_CHK_AJAX = Prefix.API + "/file/file-download-chk";
    String FILE_INFO_LIST_AJAX = Prefix.API + "/file/file-info-list";
    String FILE_DOWNLOAD = Prefix.API + "/file/file-download.do";
    String FILE_UPLOAD_AJAX = Prefix.API + "/file/file-upload";

    /** (공통) 캐시 관리 */
    String CACHE_ACTIVE_MAP_AJAX = Prefix.API + "/cache/cache-active-map";
    String CACHE_ACTIVE_DTL_AJAX = Prefix.API + "/cache/cache-active-dtl";
    String CACHE_EVICT_AJAX = Prefix.API + "/cache/cache-evict";
    String CACHE_CLEAR_BY_NM_AJAX = Prefix.API + "/cache/cache-clear-by-nm";
    String CACHE_CLEAR_AJAX = Prefix.API + "/cache-clear";

    /* ---------- */

    /** 월별 공휴일 날짜 목록 (미니 달력용 경량 API) */
    String SCHEDULE_HOLIDAYS = Prefix.API + "/schedule/holidays";
    String SCHEDULE_CAL_LIST_AJAX = Prefix.API + "/schedule/cal-list";
    /** 일정 목록 VIEW (달력과 동일 필터·기간) */
    String SCHEDULE_LIST_AJAX = Prefix.API + "/schedule/list";
    String SCHEDULE_BOOTSTRAP = Prefix.API + "/schedule/bootstrap";
    String SCHEDULE_REG_AJAX = Prefix.API + "/schedule/cal-reg";
    String SCHEDULE_DTL_AJAX = Prefix.API + "/schedule/cal-dtl";
    String SCHEDULE_MDF_AJAX = Prefix.API + "/schedule/cal-mdf";
    String SCHEDULE_DEL_AJAX = Prefix.API + "/schedule/cal-del";

    /**
     * 사용자 계정 신청(가입 요청) API.
     * 변경 전: `/user/signup/signup-reg` 등 동사형·중복 접두.
     * 변경 후: 컬렉션 `signup-requests` 및 하위 명사 리소스 (`approval` / `rejection`).
     */
    String USER_SIGNUP_REQUESTS = Prefix.API + "/user/signup-requests";
    String USER_SIGNUP_REQUEST_APPROVAL = Prefix.API + "/user/signup-requests/{id}/approval";
    String USER_SIGNUP_REQUEST_REJECTION = Prefix.API + "/user/signup-requests/{id}/rejection";

    String JANDI_CONNECT_WH = "https://wh.jandi.com/connect-api/webhook";

    /** (API) 한국천문연구원 : 특일 정보 조회 */
    String API_HOLYDAY_GET = Prefix.API + "/holyday/get-holyday-info.do";
    
    /** (API) SNMP : 메세지 발신 */
    String URL_API_SNMP_SEND_AJAX = Prefix.API +"/snmp/send";

    /** (API) JANDI : 메세지 송수신 */
    String API_JANDI_SND_MSG = Prefix.API + "/jandi/send-msg.do";
    String API_JANDI_RCV_MSG = Prefix.API + "/jandi/receive-msg.do";

    /**
     * PREFIX 정의 정보
     */
    interface Prefix {
        String APP = "/app";
        String API = "/api";
    }
}
