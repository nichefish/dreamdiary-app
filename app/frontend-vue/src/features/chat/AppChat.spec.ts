/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, nextTick, type App } from "vue";
import { createPinia } from "pinia";
import axios from "axios";
import AppChat from "./AppChat.vue";
import { useChatStore } from "./stores/chat";

vi.mock("axios", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/shared/auth/stores/auth", () => ({ useAuthStore: () => ({ isAuthenticated: true }) }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({
  t: (key: string) => key === "chat.empty.seed.1" ? "FIXTURE_SEED_QUESTION" : key,
}) }));
vi.mock("./components/ChatHeader.vue", () => ({ default: { template: "<span />" } }));
vi.mock("./components/ChatSessionBar.vue", () => ({ default: { template: "<span />" } }));
vi.mock("./components/ChatMessageRow.vue", () => ({ default: { template: "<span />" } }));
vi.mock("./components/ChatPendingRow.vue", () => ({ default: { template: "<span />" } }));

const FIXTURE_TEXT = "FIXTURE_TYPED_QUESTION";
const FIXTURE_LATER = "FIXTURE_LATER_QUESTION";
const FIXTURE_SOCKET_ERROR = "FIXTURE_SOCKET_FAILURE";
const FIXTURE_CONNECTION_ERROR = "Chat connection is not ready yet.";
const FIXTURE_SESSION_ID = 41;
let socket: FixtureSocket;
class FixtureSocket {
  static OPEN = 1;
  readyState = FixtureSocket.OPEN;
  failWrites = false;
  onclose?: () => void;
  onerror?: () => void;
  frames: string[] = [];
  constructor() { socket = this; }
  send(frame: string): void {
    if (this.failWrites) throw new Error(FIXTURE_SOCKET_ERROR);
    this.frames.push(frame);
  }
  close(): void { this.readyState = 3; }
}

let app: App;
let root: HTMLDivElement;
let chat: ReturnType<typeof useChatStore>;
beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal("WebSocket", FixtureSocket);
  vi.mocked(axios.get).mockResolvedValue({ data: { rslt: true, rsltList: [], rsltObj: {} } });
  root = document.createElement("div"); document.body.append(root);
  const pinia = createPinia();
  chat = useChatStore(pinia);
  chat.isOpen = true;
  chat.activeSessionId = FIXTURE_SESSION_ID;
  app = createApp(AppChat).use(pinia);
  app.mount(root);
  await vi.waitFor(() => expect(chat.isInitialized).toBe(true));
});

afterEach(() => { socket.failWrites = false; app.unmount(); root.remove(); vi.unstubAllGlobals(); });

function input() { return root.querySelector("textarea")!; }
function type(text: string) {
  input().value = text;
  input().dispatchEvent(new Event("input", { bubbles: true }));
}
function enter() { input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); }
function button() { return root.querySelector<HTMLButtonElement>(".chat-send-btn")!; }
function frames() { return socket.frames.filter(f => f.includes("/send\n")); }
async function settle() { await new Promise(resolve => setTimeout(resolve, 0)); await nextTick(); }

it("연결 전 입력을 보존하고 연결만 되면 자동 전송하지 않으며 다시 눌러 한 번 전송한다", async () => {
  socket.readyState = 0;
  type("  " + FIXTURE_TEXT + "  "); enter();
  await vi.waitFor(() => expect(root.textContent).toContain(FIXTURE_CONNECTION_ERROR));
  expect(input().value).toBe("  " + FIXTURE_TEXT + "  ");
  expect(frames()).toHaveLength(0);
  socket.readyState = FixtureSocket.OPEN;
  await settle();
  expect(frames()).toHaveLength(0);
  button().click();
  await vi.waitFor(() => expect(input().value).toBe(""));
  expect(frames()).toHaveLength(1);
  expect(frames()[0]).toContain("\n\n" + FIXTURE_TEXT + "\0");
});

it("응답 대기 중 Enter는 다음 질문을 지우지 않고 중단은 기존대로 동작한다", async () => {
  chat.isWaitingResponse = true;
  type(FIXTURE_LATER); enter();
  await settle();
  expect(input().value).toBe(FIXTURE_LATER);
  expect(frames()).toHaveLength(0);
  button().click();
  expect(socket.frames.some(f => f.includes("/cancel\n"))).toBe(true);
  expect(input().value).toBe(FIXTURE_LATER);
});

it.each([false, true])("세션 준비 뒤 전송은 보내는 동안 다시 입력한 값을 지우지 않는다 (%s)", async returnToSameText => {
  chat.activeSessionId = null;
  let finish!: (value: any) => void;
  vi.mocked(axios.post).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  type(FIXTURE_TEXT); enter();
  await vi.waitFor(() => expect(axios.post).toHaveBeenCalledWith("/chat/sessions", {}));
  expect(input().value).toBe(FIXTURE_TEXT);
  type(FIXTURE_LATER);
  if (returnToSameText) type(FIXTURE_TEXT);
  enter();
  await settle();
  expect(axios.post).toHaveBeenCalledTimes(1);
  finish({ data: { rslt: true, rsltObj: { id: FIXTURE_SESSION_ID } } });
  await vi.waitFor(() => expect(frames()).toHaveLength(1));
  await settle();
  expect(input().value).toBe(returnToSameText ? FIXTURE_TEXT : FIXTURE_LATER);
});

it("정상 사용자 전송과 시드 클릭은 기존 전송 내용을 유지한다", async () => {
  type(FIXTURE_TEXT); enter();
  await vi.waitFor(() => expect(input().value).toBe(""));
  expect(frames()).toHaveLength(1);
  button().click(); await nextTick();
  type(FIXTURE_LATER);
  root.querySelector<HTMLButtonElement>(".chat-empty-seed")!.click();
  await vi.waitFor(() => expect(frames()).toHaveLength(2));
  expect(frames()[1]).toContain("FIXTURE_SEED_QUESTION");
  expect(input().value).toBe("");
});

it.each(["pending", "idle", "error"])("실제로 끊어진 소켓은 대기만 종료하고 확정 메시지·입력을 보존한다 (%s)", async mode => {
  const FIXTURE_COMMITTED = "FIXTURE_CONFIRMED_MESSAGE";
  const FIXTURE_PARTIAL = "FIXTURE_UNCONFIRMED_FRAGMENT";
  chat.messages = [{ id: 31, role: "ASSISTANT", content: FIXTURE_COMMITTED }];
  if (mode !== "idle") {
    chat.isWaitingResponse = true;
    chat.responsePhase = "GENERATING";
    chat.streamingContent = FIXTURE_PARTIAL;
  }
  type(FIXTURE_LATER); await nextTick();
  if (mode === "error") socket.onerror?.();
  socket.readyState = 3;
  socket.onclose?.(); await settle();
  expect(chat.isWaitingResponse).toBe(false);
  expect(chat.responsePhase).toBeNull();
  expect(chat.streamingContent).toBe("");
  expect(chat.messages.map(message => message.content)).toEqual([FIXTURE_COMMITTED]);
  expect(input().value).toBe(FIXTURE_LATER);
  expect(frames()).toHaveLength(0);
  if (mode === "pending") expect(root.querySelector(".chat-error")?.textContent).toContain("chat.error.response-interrupted");
  if (mode === "idle") expect(root.querySelector(".chat-error")).toBeNull();
  if (mode === "error") expect(root.querySelector(".chat-error")?.textContent).toContain("Unable to connect");
});

it("의도적으로 초기화한 소켓의 늦은 종료는 새 연결의 대기를 끄지 않는다", async () => {
  const old = socket;
  chat.isWaitingResponse = true;
  old.close = () => { old.onclose?.(); };
  chat.reset();
  expect(chat.lastError).toBe("");
  await chat.initialize();
  chat.isConnected = true;
  chat.isWaitingResponse = true;
  old.onclose?.(); await settle();
  expect(chat.isWaitingResponse).toBe(true);
  expect(chat.isConnected).toBe(true);
  expect(chat.lastError).toBe("");
});

it("세션 준비 실패에서도 입력을 보존하고 실패를 표시한다", async () => {
  chat.activeSessionId = null;
  vi.mocked(axios.post).mockRejectedValueOnce(new Error("FIXTURE_SESSION_FAILURE"));
  type(FIXTURE_TEXT); enter();
  await vi.waitFor(() => expect(root.textContent).toContain("chat.error.init-failure"));
  expect(input().value).toBe(FIXTURE_TEXT);
  expect(chat.isWaitingResponse).toBe(false);
  expect(frames()).toHaveLength(0);
});

it("소켓 쓰기가 실패하면 준비 중 표시를 되돌리고 입력을 보존한다", async () => {
  socket.failWrites = true;
  type(FIXTURE_TEXT); enter();
  await settle();
  expect(input().value).toBe(FIXTURE_TEXT);
  expect(chat.isWaitingResponse).toBe(false);
  expect(root.textContent).toContain(FIXTURE_CONNECTION_ERROR);
  expect(frames()).toHaveLength(0);
});

it("keeps the real chat launcher and its connection state", async () => {
  const launcher = root.querySelector<HTMLButtonElement>(".app-chat-engage-btn")!;
  expect(launcher).not.toBeNull();
  const bullet = launcher.querySelector(".bullet")!;
  chat.isConnected = false;
  await nextTick();
  expect(bullet.classList.contains("bg-secondary")).toBe(true);
  chat.isConnected = true;
  await nextTick();
  expect(bullet.classList.contains("bg-success")).toBe(true);
  launcher.click();
  await vi.waitFor(() => expect(root.querySelector(".app-chat-drawer")).toBeNull());
  launcher.click();
  await vi.waitFor(() => expect(root.querySelector(".app-chat-drawer")).not.toBeNull());
});
