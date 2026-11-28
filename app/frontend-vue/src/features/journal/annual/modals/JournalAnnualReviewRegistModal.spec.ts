/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import axios from "axios";
import JournalAnnualReviewRegistModal from "./JournalAnnualReviewRegistModal.vue";
import { useJournalAnnualStore } from "@/features/journal/stores/journalAnnual";
import { swalAjaxResult, swalRequestError } from "@/shared/utils/swal";

vi.mock("axios", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("bootstrap", () => ({ Modal: class { show() {} hide() {} } }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({
  swalConfirm: vi.fn().mockResolvedValue(true), swalAlert: vi.fn(), swalAjaxResult: vi.fn(), swalRequestError: vi.fn(),
}));
vi.mock("@/shared/ui/editor/RichEditor.vue", () => ({ default: { props: ["modelValue"], template: '<textarea :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)"></textarea>' } }));
vi.mock("@/shared/ui/tag/TagifyEditor.vue", () => ({ default: { template: "<div />" } }));

const FIXTURE_YEAR = 2033;
const FIXTURE_OTHER_YEAR = 2034;
const FIXTURE_ANNUAL_ID = 91;
const FIXTURE_REVIEW_ID = 842;
const FIXTURE_ORIGIN_BODY = "FIXTURE_ORIGIN_REVIEW";
const FIXTURE_NEW_BODY = "FIXTURE_NEW_REVIEW_DRAFT";
const FIXTURE_FAILURE = "FIXTURE_REVIEW_SAVE_FAILED";
const detailUrl = (year: number) => "/api/journal/annual/" + year;
const FIXTURE_REVIEW_URL = "/api/journal/annual/review/" + FIXTURE_REVIEW_ID;

let app: App;
let root: HTMLDivElement;
let store: ReturnType<typeof useJournalAnnualStore>;
let resolveSave: (value: unknown) => void;
let rejectSave: (reason: Error) => void;

beforeEach(async () => {
  vi.clearAllMocks();
  vi.mocked(axios.get).mockImplementation(async (url: string) => ({ data: { rslt: true, rsltList: [], rsltObj: url === FIXTURE_REVIEW_URL
    ? { id: FIXTURE_REVIEW_ID, journalAnnualId: FIXTURE_ANNUAL_ID, yy: FIXTURE_YEAR }
    : { id: FIXTURE_ANNUAL_ID, yy: FIXTURE_YEAR } } }));
  vi.mocked(axios.post).mockReturnValue(new Promise((yes, no) => { resolveSave = yes; rejectSave = no; }));
  root = document.createElement("div"); document.body.append(root);
  const pinia = createPinia();
  store = useJournalAnnualStore(pinia);
  app = createApp(JournalAnnualReviewRegistModal).use(pinia);
  app.mount(root);
  await store.loadDetailView(FIXTURE_YEAR);
  await store.openReviewModify(FIXTURE_REVIEW_ID);
  await nextTick();
});

afterEach(() => { app.unmount(); root.remove(); });

function bodyInput() { return root.querySelector("textarea")!; }
function typeBody(body: string) {
  bodyInput().value = body;
  bodyInput().dispatchEvent(new Event("input", { bubbles: true }));
}

async function beginSave() {
  typeBody(FIXTURE_ORIGIN_BODY);
  root.querySelector<HTMLButtonElement>(".modal-footer .btn-primary")!.click();
  await vi.waitFor(() => expect(axios.post).toHaveBeenCalledTimes(1));
  const [url, body] = vi.mocked(axios.post).mock.calls[0]!;
  expect(url).toBe(FIXTURE_REVIEW_URL);
  expect(body).toBeInstanceOf(FormData);
  const fields = body as FormData;
  expect(fields.get("content")).toBe(FIXTURE_ORIGIN_BODY);
  expect(fields.get("journalAnnualId")).toBe(String(FIXTURE_ANNUAL_ID));
  expect(fields.get("id")).toBe(String(FIXTURE_REVIEW_ID));
}

async function closeAndReopen(sameId: boolean, activeYear: number) {
  const closeButton = root.querySelector<HTMLButtonElement>(".modal-header .btn-close")!;
  closeButton.click();
  closeButton.click();
  await nextTick();
  expect(store.reviewRegistOpen).toBe(false);
  if (activeYear !== FIXTURE_YEAR) await store.loadDetailView(activeYear);
  if (sameId) await store.openReviewModify(FIXTURE_REVIEW_ID);
  else await store.openReviewRegist(FIXTURE_ANNUAL_ID, activeYear);
  await nextTick();
  typeBody(FIXTURE_NEW_BODY);
  vi.mocked(axios.get).mockClear();
}

it.each(["same-id", "other-year", "business-failure", "network-failure"])("이미 전송한 이전 리뷰의 응답이 새 초안에 관여하지 않는다 (%s)", async (scenario) => {
  await beginSave();
  await closeAndReopen(scenario === "same-id", scenario === "other-year" ? FIXTURE_OTHER_YEAR : FIXTURE_YEAR);
  if (scenario === "network-failure") rejectSave(new Error(FIXTURE_FAILURE));
  else if (scenario === "business-failure") resolveSave({ data: { rslt: false, message: FIXTURE_FAILURE } });
  else resolveSave({ data: { rslt: true } });
  await vi.waitFor(() => expect(store.reviewSubmitting).toBe(false));
  expect(store.reviewRegistOpen).toBe(true);
  expect(bodyInput().value).toBe(FIXTURE_NEW_BODY);
  expect(swalRequestError).not.toHaveBeenCalled();
  expect(vi.mocked(swalAjaxResult).mock.calls.some(([result]) => result.rslt === false)).toBe(false);
  const expectedRefresh = scenario === "same-id" ? [[detailUrl(FIXTURE_YEAR)]] : [];
  expect(vi.mocked(axios.get).mock.calls).toEqual(expectedRefresh);
  expect(axios.post).toHaveBeenCalledTimes(1);
});

it.each(["success", "business-failure", "network-failure"])("현재 리뷰는 정상 저장과 오류 처리를 유지한다 (%s)", async (scenario) => {
  await beginSave();
  vi.mocked(axios.get).mockClear();
  if (scenario === "network-failure") rejectSave(new Error(FIXTURE_FAILURE));
  else resolveSave({ data: { rslt: scenario === "success", message: FIXTURE_FAILURE } });
  await vi.waitFor(() => expect(store.reviewSubmitting).toBe(false));
  if (scenario === "success") {
    expect(store.reviewRegistOpen).toBe(false);
    expect(bodyInput()).toBeNull();
    expect(swalAjaxResult).toHaveBeenCalledWith(expect.objectContaining({ rslt: true }));
    expect(axios.get).toHaveBeenCalledWith(detailUrl(FIXTURE_YEAR));
  } else {
    expect(store.reviewRegistOpen).toBe(true);
    expect(bodyInput().value).toBe(FIXTURE_ORIGIN_BODY);
    if (scenario === "network-failure") expect(swalRequestError).toHaveBeenCalled();
    else expect(swalAjaxResult).toHaveBeenCalledWith(expect.objectContaining({ rslt: false, message: FIXTURE_FAILURE }));
    expect(axios.get).not.toHaveBeenCalled();
  }
});
