// @vitest-environment happy-dom
import { createApp, h, nextTick } from "vue";
import { createPinia } from "pinia";
import { expect, it, vi } from "vitest";
import axios from "axios";
import JournalThreadDetailContent from "./JournalThreadDetailContent.vue";
import { useJournalThreadStore } from "../../stores/journalThread";

vi.mock("axios", () => ({ default: { get: vi.fn() } }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn(async () => true) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/metronicReinit", () => ({ reinitMetronicAfterDom: vi.fn() }));
vi.mock("@/features/journal/entry/components/JournalEntryItem.vue", () => ({ default: { render: () => null } }));

function rows(id?: number) {
  return { data: { rslt: true, rsltList: id == null ? [] : [{ id, targetId: id, targetTitle: `합성 관계 ${id}` }] } };
}
function delayed() {
  let resolve!: (value: ReturnType<typeof rows>) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<ReturnType<typeof rows>>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
it.each(["success", "failure"])("이전 상세 방문의 직접 관계가 최신 표면을 바꾸지 않는다 (%s)", async (kind) => {
  const old = delayed(), latest = delayed();
  let relatedReads = 0;
  vi.mocked(axios.get).mockImplementation(async (url) => {
    if (url.startsWith("/api/related/")) return ++relatedReads === 1 ? old.promise : latest.promise;
    if (/\/api\/journal\/threads\/\d+$/.test(url)) return { data: { rslt: true, rsltObj: { id: Number(url.split("/").pop()), title: "합성 상세" } } };
    return rows();
  });
  const pinia = createPinia(), store = useJournalThreadStore(pinia);
  let openAction: Promise<boolean>;
  const el = document.createElement("div");
  const app = createApp({ render: () => [
    ...[11, 22].map((id) => h("button", { "data-case": id, onClick: () => { openAction = store.openDetailPage(id); } }, "상세 이동")),
    store.detailOpen && store.detailModel ? h(JournalThreadDetailContent) : null,
  ] }).use(pinia);
  app.mount(el);
  const open = (id: number) => { el.querySelector<HTMLButtonElement>(`[data-case="${id}"]`)!.click(); return openAction; };
  try {
    await open(11);
    store.closeDetail();
    await open(kind === "success" ? 22 : 11);
    expect(relatedReads).toBe(2);
    if (kind === "failure") {
      old.reject(new Error("낡은 가상 관계 오류"));
      await new Promise((done) => setTimeout(done, 0));
      expect(store.detailRelatedThreadsLoading).toBe(true);
      expect(store.detailRelatedError).toBeNull();
    }
    latest.resolve(rows(222));
    await vi.waitFor(() => expect(el.textContent).toContain("합성 관계 222"));
    const toggle = el.querySelector<HTMLButtonElement>('[title="journal.thread.related.toggle.tooltip"]')!;
    toggle.click();
    await nextTick();
    expect(store.detailIncludedRelatedThreadIds).toEqual([222]);
    if (kind === "success") old.resolve(rows(111));
    await new Promise((done) => setTimeout(done, 0));
    expect(el.textContent).toContain("합성 관계 222");
    expect(el.textContent).not.toContain("합성 관계 111");
    expect(store.detailIncludedRelatedThreadIds).toEqual([222]);
  } finally { app.unmount(); }
});
