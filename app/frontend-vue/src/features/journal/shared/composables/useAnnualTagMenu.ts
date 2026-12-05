import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { useTagProfileAction } from "@/features/attachable/composables/useTagProfileAction";
import { useTagContextMenuStore } from "@/shared/ui/tag/tagContextMenu";

/** 결산 본문·리뷰 태그가 소유하는 프로필 타입. */
export type AnnualTagProfileType = "JOURNAL_ANNUAL" | "JOURNAL_ANNUAL_REVIEW";

/** 결산 인라인 태그의 설정 메뉴를 원래 콘텐츠 타입으로 연다. */
export function useAnnualTagMenu() {
  const { t } = useLocaleStore();
  const menu = useTagContextMenuStore();
  const { tagProfileAction } = useTagProfileAction();

  /** 태그 식별자가 있는 결산·리뷰의 프로필 설정 항목을 구성한다. */
  function openAnnualTagMenu(
    event: MouseEvent,
    tag: { id?: number | string; tagId?: number | string; name: string; ctgr?: string | null },
    contentType: AnnualTagProfileType,
  ): void {
    const tagId = tag.id ?? tag.tagId;
    if (tagId == null || String(tagId).trim() === "") {
      console.warn("[annualTagMenu] menu blocked: tag ID is missing", { contentType });
      return;
    }
    const payload = { tagId, name: tag.name, ctgr: tag.ctgr ?? "", contentType };
    const label = t(contentType === "JOURNAL_ANNUAL" ? "journal.annual" : "journal.annual.review");
    menu.open(event, payload, [tagProfileAction(payload, label)]);
  }

  return { openAnnualTagMenu };
}
