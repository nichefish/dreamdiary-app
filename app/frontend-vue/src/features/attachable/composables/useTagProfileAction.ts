import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { useTagProfileModalStore } from "@/features/attachable/stores/tagProfileModal";
import type { TagContextMenuAction, TagContextMenuPayload } from "@/shared/ui/tag/tagContextMenu";

/**
 * 태그 컨텍스트 메뉴의 「태그 설정」 항목.
 * <pre>
 *  저널·Keep·게시판이 같은 동작을 쓴다 -- contentType 별 프로필을 조회해 프로필 모달을 연다.
 *  편집은 정상적으로 읽은 기존 또는 신규 프로필에서만 제공한다. 조회 실패는 모달에서 다시 시도한다.
 *  태그 프로필은 attachable 소유라 이 액션도 여기에 둔다.
 * </pre>
 */
export function useTagProfileAction() {
  const { t } = useLocaleStore();
  const tagProfileStore = useTagProfileModalStore();

  /**
   * 「태그 설정」 메뉴 항목을 만든다.
   *
   * @param payload 대상 태그
   * @param contentTypeLabel 프로필 모달에 표시할 콘텐츠 타입 이름. 없으면 contentType 원문.
   */
  function tagProfileAction(
    payload: TagContextMenuPayload,
    contentTypeLabel?: string,
  ): TagContextMenuAction {
    return {
      label: t("journal.tag.settings"),
      icon: "bi-sliders2",
      variant: "configure",
      run: () => {
        void tagProfileStore.openTagProfileWithLookup({
          tagId: String(payload.tagId), name: payload.name, ctgr: payload.ctgr,
          contentType: payload.contentType, contentTypeLabel: contentTypeLabel ?? payload.contentType,
        });
      },
    };
  }

  return { tagProfileAction };
}
