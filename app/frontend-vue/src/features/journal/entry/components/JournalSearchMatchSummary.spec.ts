/** @vitest-environment happy-dom */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, ref, type App, type Ref } from "vue";
import JournalSearchMatchSummary from "./JournalSearchMatchSummary.vue";
import type { JournalSearchMatch } from "@/features/journal/stores/journal";

const { locale } = vi.hoisted(() => ({ locale: { t: (key: string) => key } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => locale }));
const FIXTURE_QUERY = "도서관에서";
const FIXTURE_NEXT_QUERY = "FIXTURE_NEXT_QUERY";
const FIXTURE_TOKEN = "도서";
const FIXTURE_LITERAL = '<img src=x onerror="FIXTURE_BAD">';
const FIXTURE_MATCH: JournalSearchMatch = {
  keywords: [{ value: FIXTURE_QUERY, fields: ["TITLE", "REFLECTION"] }],
  snippets: [
    { field: "TITLE", snippets: [{ segments: [{ text: FIXTURE_LITERAL, matched: false }, { text: FIXTURE_TOKEN, matched: true }] }] },
    { field: "REFLECTION", snippets: [] },
  ],
};

describe("검색 응답의 매칭 근거 표시", () => {
  let app: App | undefined;
  let root: HTMLDivElement | undefined;
  afterEach(() => { app?.unmount(); root?.remove(); });

  /** 서버 응답 prop을 실제 SFC에 전달해 텍스트와 강조 요소를 검사한다. */
  async function mount(match: Ref<JournalSearchMatch | null>) {
    root = document.createElement("div"); document.body.append(root);
    app = createApp({ render: () => h(JournalSearchMatchSummary, { match: match.value }) });
    app.mount(root); await nextTick();
  }

  it("응답의 키워드·필드를 표시하고 문자 HTML은 요소로 해석하지 않는다", async () => {
    await mount(ref(FIXTURE_MATCH));
    expect(root!.textContent).toContain(FIXTURE_QUERY);
    expect(root!.textContent).toContain(FIXTURE_LITERAL);
    expect(root!.querySelector("img")).toBeNull();
    expect(root!.querySelectorAll("mark")).toHaveLength(1);
    expect(root!.querySelector("mark")!.textContent).toBe(FIXTURE_TOKEN);
    expect(root!.textContent).toContain("journal.entry.search.match.field.title");
    expect(root!.textContent).toContain("journal.entry.search.match.field.reflection");
    expect(root!.textContent).toContain("journal.entry.search.match.snippet-unavailable");
  });

  it("표시 자료가 없으면 영역을 없애고 새 응답을 받으면 전체 근거를 교체한다", async () => {
    const match = ref<JournalSearchMatch | null>(FIXTURE_MATCH);
    await mount(match);
    match.value = null; await nextTick();
    expect(root!.querySelector(".journal-search-match")).toBeNull();
    match.value = { keywords: [{ value: FIXTURE_NEXT_QUERY, fields: ["CONTENT"] }], snippets: [{ field: "CONTENT", snippets: [] }] };
    await nextTick();
    expect(root!.textContent).not.toContain(FIXTURE_QUERY);
    expect(root!.textContent).toContain(FIXTURE_NEXT_QUERY);
    expect(root!.textContent).toContain("journal.entry.search.match.field.content");
  });
});
