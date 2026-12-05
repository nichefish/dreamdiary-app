// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearPreviewView, openJournalEntryPreview, PREVIEW_WAIT_MS, isPreviewId,
  previewPopupName,
  previewStorageKey,
  readPreviewView,
  resolveJournalEntryPreviewWidth,
} from "./journalEntryPreview";

const { post } = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/shared/api/client", () => ({ apiPost: post, unwrapObj: (value: unknown) => value }));

const FIXTURE_PREVIEW_ID = "11111111-2222-3333-4444-555555555555";

describe("journalEntryPreview", () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("미리보기 ID로 localStorage 키를 만든다", () => {
    expect(previewStorageKey(FIXTURE_PREVIEW_ID)).toBe(
      `dreamdiary.journal.entry.preview.${FIXTURE_PREVIEW_ID}`,
    );
  });

  it("콘텐츠 유형별 팝업 창 이름을 소문자로 고정한다", () => {
    expect(previewPopupName("JOURNAL_DIARY")).toBe("journal_entry_preview_journal_diary");
    expect(previewPopupName("JOURNAL_REFLECTION")).toBe("journal_entry_preview_journal_reflection");
  });

  it("목록 본문 셸 폭이 있으면 그 너비를 쓴다", () => {
    const shell = document.createElement("div");
    shell.className = "journal-day-monthly-page";
    const card = document.createElement("div");
    card.className = "card post";
    shell.appendChild(card);
    document.body.appendChild(shell);
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue({
      width: 960,
      height: 0,
      top: 0,
      left: 0,
      bottom: 0,
      right: 0,
      x: 0,
      y: 0,
      toJSON() {
        return {};
      },
    });

    expect(resolveJournalEntryPreviewWidth(document)).toBe(960);
    shell.remove();
  });

  it("저장된 미리보기 JSON을 읽고 깨진 값은 버린다", () => {
    localStorage.setItem(
      previewStorageKey(FIXTURE_PREVIEW_ID),
      JSON.stringify({ expiresAt: Date.now() + 1000, view: { contentType: "JOURNAL_DIARY", markdownContent: "<p>ok</p>" } }),
    );
    expect(readPreviewView(FIXTURE_PREVIEW_ID)?.markdownContent).toBe("<p>ok</p>");

    localStorage.setItem(previewStorageKey(FIXTURE_PREVIEW_ID), "{not-json");
    expect(readPreviewView(FIXTURE_PREVIEW_ID)).toBeNull();
  });

  it("미리보기 ID 형식을 검증한다", () => {
    expect(isPreviewId(FIXTURE_PREVIEW_ID)).toBe(true);
    expect(isPreviewId("short")).toBe(false);
    expect(isPreviewId("../x")).toBe(false);
  });
});

function popupStub() {
  const popup = { closed: false, focus: vi.fn() };
  const keys: string[] = [];
  vi.spyOn(window, "open").mockImplementation((url) => {
    const id = new URL(String(url), "https://fixture.test").searchParams.get("previewId")!;
    keys.push(id);
    return popup as unknown as Window;
  });
  return { popup, keys };
}

const fixtureDraft = { contentType: "JOURNAL_DIARY" as const, title: "합성 제목", content: "raw fixture text" };

function deferredRender() {
  let finish!: (value: { markdownContent: string }) => void;
  const promise = new Promise<{ markdownContent: string }>((done) => { finish = done; });
  return { promise, finish };
}

describe("popup preview handoff", () => {
  afterEach(() => {
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
    post.mockReset();
  });

  it("does not publish after the popup is closed during rendering", async () => {
    const f = popupStub(), pending = deferredRender();
    post.mockReturnValueOnce(pending.promise);
    const result = openJournalEntryPreview(fixtureDraft, "fixture failure");
    f.popup.closed = true;
    pending.finish({ markdownContent: "<p>fixture render</p>" });
    expect(await result).toBe("opened");
    expect(localStorage.getItem(previewStorageKey(f.keys[0]))).toBeNull();
  });

  it("hands rendered content to the other window without the raw draft", async () => {
    vi.useFakeTimers();
    const f = popupStub();
    post.mockResolvedValueOnce({ markdownContent: "<p>fixture render</p>" });
    expect(await openJournalEntryPreview(fixtureDraft, "fixture failure")).toBe("opened");
    expect(post).toHaveBeenCalledWith("/api/journal/entries/preview", { content: fixtureDraft.content });
    const id = f.keys[0];
    expect(localStorage.getItem(previewStorageKey(id))).not.toContain(fixtureDraft.content);
    expect(readPreviewView(id)).toMatchObject({ markdownContent: "<p>fixture render</p>", title: fixtureDraft.title });
    clearPreviewView(id);
    expect(readPreviewView(id)).toBeNull();
  });

  it("drops the first response when that named window is reused", async () => {
    vi.useFakeTimers();
    const f = popupStub(), older = deferredRender(), newer = deferredRender();
    post.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const before = openJournalEntryPreview(fixtureDraft, "fixture failure");
    const after = openJournalEntryPreview({ ...fixtureDraft, title: "새 합성 제목" }, "fixture failure");
    newer.finish({ markdownContent: "<p>new</p>" });
    await after;
    older.finish({ markdownContent: "<p>old</p>" });
    await before;
    expect(localStorage.getItem(previewStorageKey(f.keys[0]))).toBeNull();
    expect(readPreviewView(f.keys[1])?.markdownContent).toBe("<p>new</p>");
  });

  it("does not publish a reply outside the waiting window or sweep other records", async () => {
    vi.useFakeTimers();
    const f = popupStub(), pending = deferredRender();
    const foreignId = "11111111-2222-3333-4444-999999999999";
    localStorage.setItem("non-preview", "preserved");
    localStorage.setItem(previewStorageKey(foreignId), JSON.stringify({
      expiresAt: Date.now() + PREVIEW_WAIT_MS * 2, view: { markdownContent: "<p>other tab</p>" },
    }));
    localStorage.setItem(previewStorageKey(FIXTURE_PREVIEW_ID), JSON.stringify({ content: "legacy fixture" }));
    post.mockReturnValueOnce(pending.promise);
    const result = openJournalEntryPreview(fixtureDraft, "fixture failure");
    vi.advanceTimersByTime(PREVIEW_WAIT_MS);
    pending.finish({ markdownContent: "<p>late</p>" });
    await result;
    expect(localStorage.getItem(previewStorageKey(f.keys[0]))).toBeNull();
    expect(localStorage.getItem(previewStorageKey(FIXTURE_PREVIEW_ID))).toBeNull();
    expect(readPreviewView(foreignId)?.markdownContent).toBe("<p>other tab</p>");
    expect(localStorage.getItem("non-preview")).toBe("preserved");
  });

  it("expires an unconsumed handoff and preserves the normal visible render error", async () => {
    vi.useFakeTimers();
    const f = popupStub();
    post.mockRejectedValueOnce(new Error("합성 렌더 오류"));
    await expect(openJournalEntryPreview(fixtureDraft, "fixture failure")).rejects.toThrow("합성 렌더 오류");
    const id = f.keys[0];
    expect(readPreviewView(id)?.error).toBe("합성 렌더 오류");
    vi.advanceTimersByTime(PREVIEW_WAIT_MS);
    expect(localStorage.getItem(previewStorageKey(id))).toBeNull();
  });
});
