/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import axios from "axios";
import { useAnnualTagMenu } from "./useAnnualTagMenu";
import { useTagContextMenuStore } from "@/shared/ui/tag/tagContextMenu";
import { useTagProfileModalStore } from "@/features/attachable/stores/tagProfileModal";

vi.mock("axios", () => ({ default: { get: vi.fn() } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
vi.mock("@/shared/auth/sessionPing", () => ({ assertAuthenticatedBeforeModal: vi.fn().mockResolvedValue(true) }));

const FIXTURE_TAG = { tagId: 17, name: "가상 태그", ctgr: "가상 분류" };
const FIXTURE_PROFILE = "가상 프로필";

/** 같은 태그도 결산·리뷰 각각의 프로필 타입과 표시 이름을 유지한다. */
describe("결산 인라인 태그 설정", () => {
  beforeEach(() => { setActivePinia(createPinia()); vi.clearAllMocks(); });

  it.each([
    ["JOURNAL_ANNUAL", "journal.annual"],
    ["JOURNAL_ANNUAL_REVIEW", "journal.annual.review"],
  ] as const)("%s는 설정 한 항목으로 해당 타입 프로필을 조회한다", async (contentType, label) => {
    vi.mocked(axios.get).mockResolvedValue({ data: { rslt: true, rsltObj: { content: FIXTURE_PROFILE } } });
    const profile = useTagProfileModalStore();
    useAnnualTagMenu().openAnnualTagMenu(new MouseEvent("click"), FIXTURE_TAG, contentType);
    const menu = useTagContextMenuStore();
    expect(menu.visible).toBe(true);
    expect(menu.payload.contentType).toBe(contentType);
    expect(menu.actions).toHaveLength(1);
    expect(menu.actions[0].variant).toBe("configure");
    menu.actions[0].run();
    await vi.waitFor(() => expect(profile.tagProfileOpen).toBe(true));
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(axios.get).toHaveBeenCalledWith(`/api/tags/${FIXTURE_TAG.tagId}/profile`, { params: { contentType } });
    expect(profile.tagProfileModel).toMatchObject({
      tagId: String(FIXTURE_TAG.tagId), name: FIXTURE_TAG.name, ctgr: FIXTURE_TAG.ctgr,
      contentType, contentTypeLabel: label, content: FIXTURE_PROFILE,
    });
  });

  it("태그 식별자가 없으면 메뉴와 API 요청을 차단한다", () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    useAnnualTagMenu().openAnnualTagMenu(new MouseEvent("click"), { name: FIXTURE_TAG.name }, "JOURNAL_ANNUAL");
    expect(useTagContextMenuStore().visible).toBe(false);
    expect(axios.get).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalled();
    warning.mockRestore();
  });
});
