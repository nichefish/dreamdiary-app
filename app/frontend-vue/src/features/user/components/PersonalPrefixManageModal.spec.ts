/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi, type SpyInstance } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import axios from "axios";
import PersonalPrefixManageModal from "./PersonalPrefixManageModal.vue";
import { usePersonalPrefixOptionsStore } from "@/features/attachable/stores/personalPrefixOptions";

const { changed } = vi.hoisted(() => ({ changed: vi.fn() }));
vi.mock("axios", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), isAxiosError: () => false } }));
vi.mock("@/features/attachable/stores/tagProfileModal", () => ({ useTagProfileModalStore: () => ({
  tagProfileTextClassOptions: [], loadTagProfileTextClassOptions: vi.fn(),
}) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({ swalConfirm: async () => true }));

let root: HTMLDivElement;
let app: App;
let invalidate: SpyInstance<[string], void>;
const type = "JOURNAL_THREAD";
const old = { id: 4, name: "FIXTURE_OLD", sortOrder: 1, activeYn: "Y" };
const found = (rows: object[]) => ({ data: { rslt: true, rsltList: rows } });
const button = (key: string) => Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find(el => el.textContent?.trim() === key);
const tick = async () => { await new Promise(resolve => setTimeout(resolve, 0)); await nextTick(); };
beforeEach(async () => {
  vi.resetAllMocks();
  vi.mocked(axios.get).mockResolvedValueOnce(found([old]));
  const pinia = createPinia();
  invalidate = vi.spyOn(usePersonalPrefixOptionsStore(pinia), "invalidate");
  root = document.createElement("div"); document.body.append(root);
  app = createApp({ render: () => h(PersonalPrefixManageModal, { contentType: type, title: "fixture", description: "", onChanged: changed }) });
  app.use(pinia).mount(root);
  await tick();
});
afterEach(() => { app.unmount(); root.remove(); });
async function submit(edit: boolean) {
  button(edit ? "common.edit" : "user.my.prefixes.add")!.click(); await nextTick();
  const input = root.querySelector<HTMLInputElement>("form input")!;
  input.value = "FIXTURE_DRAFT";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  root.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await tick();
}

it.each([false, true])("confirmed save closes its form and offers GET-only recovery (edit=%s)", async (edit) => {
  const write = edit ? axios.put : axios.post;
  vi.mocked(write).mockResolvedValue({ data: { rslt: true } });
  let fail!: (error: Error) => void;
  vi.mocked(axios.get).mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
  await submit(edit);
  expect(write).toHaveBeenCalledTimes(1);
  expect(changed).toHaveBeenCalledTimes(1);
  expect(invalidate.mock.calls).toEqual([[type]]);
  expect(root.querySelector("form")).toBeNull();
  fail(new Error("FIXTURE_GET")); await tick();
  expect(root.textContent).toContain(old.name);
  expect(root.textContent).toContain("user.my.prefixes.refresh.failure");
  vi.mocked(axios.get).mockRejectedValueOnce(new Error("FIXTURE_GET_AGAIN")).mockResolvedValueOnce(found([{ ...old, name: "FIXTURE_UPDATED" }]));
  button("user.my.prefixes.refresh.retry")!.click(); await tick();
  expect(root.textContent).toContain(old.name);
  button("user.my.prefixes.refresh.retry")!.click(); await tick();
  expect(root.textContent).toContain("FIXTURE_UPDATED");
  expect(button("user.my.prefixes.refresh.retry")).toBeUndefined();
  expect(axios.get).toHaveBeenCalledTimes(4);
  expect(write).toHaveBeenCalledTimes(1);
  expect(changed).toHaveBeenCalledTimes(1);
});

it.each([false, true])("unconfirmed save preserves the draft (transport=%s)", async (transport) => {
  if (transport) vi.mocked(axios.post).mockRejectedValueOnce(new Error("FIXTURE_WRITE"));
  else vi.mocked(axios.post).mockResolvedValueOnce({ data: { rslt: false, message: "FIXTURE_WRITE" } });
  await submit(false);
  expect(root.querySelector<HTMLInputElement>("form input")?.value).toBe("FIXTURE_DRAFT");
  expect(root.textContent).toContain("FIXTURE_WRITE");
  expect(changed).not.toHaveBeenCalled();
  expect(invalidate).not.toHaveBeenCalled();
  expect(axios.get).toHaveBeenCalledTimes(1);
});


it("successful write and management GET show the updated list without a recovery action", async () => {
  vi.mocked(axios.post).mockResolvedValueOnce({ data: { rslt: true } });
  vi.mocked(axios.get).mockResolvedValueOnce(found([{ ...old, name: "FIXTURE_UPDATED" }]));
  await submit(false);
  expect(root.querySelector("form")).toBeNull();
  expect(root.textContent).toContain("FIXTURE_UPDATED");
  expect(button("user.my.prefixes.refresh.retry")).toBeUndefined();
  expect(changed).toHaveBeenCalledTimes(1);
});
