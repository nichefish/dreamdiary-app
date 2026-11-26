// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, h, type App } from "vue";
import ProspectiveKeepPrefixMenu from "./ProspectiveKeepPrefixMenu.vue";
import type { JournalPrefixDto } from "@/features/journal/stores/journal";
import type { PersonalPrefixOption } from "@/features/attachable/stores/personalPrefixOptions";

/** 메뉴 마운트 입력 (컴포넌트 props와 같은 형태). */
interface MenuProps {
  prefix: JournalPrefixDto | null;
  options: PersonalPrefixOption[];
}

vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));

/** 가상 말머리 선택지. */
const FIXTURE_OPTIONS = [
  { id: 1, name: "샘플A", textClass: "text-primary", activeYn: "Y" as const },
  { id: 2, name: "샘플B", textClass: "text-success", activeYn: "Y" as const },
];
/** 선택지에서 빠진 비활성 가상 말머리. */
const FIXTURE_INACTIVE = { id: 9, name: "샘플비활성", textClass: "text-muted", activeYn: "N" as const };

let app: App | null = null;
let container: HTMLElement | null = null;

/** 메뉴를 마운트하고 change 이벤트 수신 함수를 돌려준다. */
function mountMenu(props: MenuProps): { root: HTMLElement; onChange: ReturnType<typeof vi.fn> } {
  const onChange = vi.fn();
  container = document.createElement("div");
  document.body.appendChild(container);
  app = createApp({ render: () => h(ProspectiveKeepPrefixMenu, { ...props, onChange }) });
  app.mount(container);
  return { root: container, onChange };
}

/** 서브메뉴 항목 링크를 표시 순서대로 돌려준다. */
function itemLinks(root: HTMLElement): HTMLAnchorElement[] {
  return Array.from(root.querySelectorAll<HTMLAnchorElement>(".menu-sub .menu-link"));
}

/** 가상 말머리로 서브메뉴의 표시·선택·이벤트 계약을 확인한다. */
describe("Keep 말머리 변경 서브메뉴", () => {
  afterEach(() => {
    app?.unmount();
    container?.remove();
    app = null;
    container = null;
  });

  it("선택지와 비활성 현재 말머리가 모두 없으면 렌더링하지 않는다", () => {
    const { root } = mountMenu({ prefix: null, options: [] });
    expect(root.querySelector(".menu-item")).toBeNull();
  });

  it("말머리 없음과 활성 선택지를 표시하고 현재 말머리에 체크를 둔다", () => {
    const { root } = mountMenu({ prefix: FIXTURE_OPTIONS[1], options: FIXTURE_OPTIONS });
    const links = itemLinks(root);
    expect(links.map((link) => link.textContent?.trim())).toEqual(["prospective.keep.prefix.none", "[샘플A]", "[샘플B]"]);
    expect(links[2].classList.contains("active")).toBe(true);
    expect(links[2].querySelector(".bi-check2")).not.toBeNull();
    expect(links[0].querySelector(".bi-check2")).toBeNull();
  });

  it("다른 말머리와 말머리 없음을 고르면 해당 ID를 알리고 현재 말머리 재선택은 알리지 않는다", () => {
    const { root, onChange } = mountMenu({ prefix: FIXTURE_OPTIONS[0], options: FIXTURE_OPTIONS });
    const links = itemLinks(root);
    links[1].click();
    expect(onChange).not.toHaveBeenCalled();
    links[2].click();
    links[0].click();
    expect(onChange.mock.calls).toEqual([[2], [null]]);
  });

  it("선택지에 없는 비활성 현재 말머리는 체크된 고를 수 없는 항목으로만 표시한다", () => {
    const { root, onChange } = mountMenu({ prefix: FIXTURE_INACTIVE, options: [] });
    const links = itemLinks(root);
    expect(links).toHaveLength(2);
    const inactive = links[1];
    expect(inactive.classList.contains("disabled")).toBe(true);
    expect(inactive.querySelector(".bi-check2")).not.toBeNull();
    expect(inactive.textContent).toContain("[샘플비활성]");
    expect(inactive.textContent).toContain("status.unuse");
    inactive.click();
    expect(onChange).not.toHaveBeenCalled();
    links[0].click();
    expect(onChange.mock.calls).toEqual([[null]]);
  });
});
