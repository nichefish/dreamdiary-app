// @vitest-environment happy-dom
import { createApp, nextTick } from "vue";
import { createPinia } from "pinia";
import { expect, it, vi } from "vitest";
import axios from "axios";
import ChatSessionBar from "./ChatSessionBar.vue";
import { useChatStore } from "../stores/chat";

vi.mock("axios", () => ({ default: { get: vi.fn(), delete: vi.fn() } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/utils/swal", () => ({ swalConfirm: vi.fn(), swalRequestError: vi.fn() }));

function rows(...ids: number[]) {
  return { data: { rslt: true, rsltList: ids.map((id) => ({ id, role: "user" })) } };
}
function deferred() {
  let resolve!: (result: ReturnType<typeof rows>) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<ReturnType<typeof rows>>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

it("대화 칩 A→B→A 방문마다 마지막 이력만 표시한다", async () => {
  const oldA = deferred(), oldB = deferred(), current = deferred();
  vi.mocked(axios.get).mockReturnValueOnce(oldA.promise).mockReturnValueOnce(oldB.promise).mockReturnValueOnce(current.promise);
  const pinia = createPinia(), store = useChatStore(pinia);
  store.sessions = [{ id: 11, title: "합성 A" }, { id: 22, title: "합성 B" }];
  const el = document.createElement("div");
  const app = createApp(ChatSessionBar).use(pinia);
  app.mount(el);
  try {
    const buttons = el.querySelectorAll<HTMLButtonElement>(".chat-session-chip");
    buttons[0].click();
    buttons[1].click();
    buttons[0].click();
    current.resolve(rows(303));
    await vi.waitFor(() => expect(store.messages[0]?.id).toBe(303));
    oldA.resolve(rows(101));
    oldB.resolve(rows(202));
    await new Promise((done) => setTimeout(done, 0));
    await nextTick();
    expect(store.messages.map((item) => item.id)).toEqual([303]);
    expect(store.activeSessionId).toBe(11);
    expect(axios.get).toHaveBeenCalledTimes(3);
  } finally {
    app.unmount();
  }
});

it("오류·빈 이력과 삭제·초기화 경계를 기존 계약대로 처리한다", async () => {
  vi.mocked(axios.get).mockReset();
  const first = deferred(), second = deferred(), third = deferred();
  vi.mocked(axios.get).mockReturnValueOnce(first.promise).mockResolvedValueOnce(rows())
    .mockReturnValueOnce(second.promise).mockReturnValueOnce(third.promise);
  vi.mocked(axios.delete).mockResolvedValueOnce({ data: { rslt: true } });
  const store = useChatStore(createPinia());
  const staleError = store.selectSession(11);
  await store.selectSession(22);
  first.reject(new Error("이전 가상 오류"));
  await staleError;
  expect(store.messages).toEqual([]);
  const beforeDelete = store.selectSession(33);
  await store.deleteSession(33);
  second.resolve(rows(33));
  await beforeDelete;
  expect(store.messages).toEqual([]);
  const activeError = store.selectSession(44);
  third.reject(new Error("현재 가상 오류"));
  await expect(activeError).rejects.toThrow("현재 가상 오류");
  const later = deferred();
  vi.mocked(axios.get).mockReturnValueOnce(later.promise);
  const closing = store.selectSession(55);
  store.reset();
  later.resolve(rows(55));
  await closing;
  expect(store.messages).toEqual([]);
});
