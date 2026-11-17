import { ref } from "vue";
import { defineStore } from "pinia";
import axios from "axios";
import { assertAuthenticatedBeforeModal } from "@/shared/auth/sessionPing";
import { isAuthExpiredError } from "@/shared/utils/authError";
import { useLocaleStore } from "@/shared/i18n/stores/locale";

/** TEXT_CLASS_CD 코드 항목 */
export interface TextClassOption {
  code: string;
  codeName: string;
  description: string;
}

/** 태그클라우드 크기 고정 상태. AUTO=빈도 산출, MIN=ts-1 고정, MAX=ts-9 고정. */
export type CloudSizeLock = "AUTO" | "MIN" | "MAX";

/** 태그 프로필 폼 모델 */
export interface TagProfileModel {
  id: string;
  categoryProfileId: string;
  tagId: string;
  tagCategoryId: string;
  contentType: string;
  contentTypeLabel: string;
  ctgr: string;
  name: string;
  categoryTextClassCd: string;
  textClassCd: string;
  /** 클라우드 크기 고정 상태 (AUTO/MIN/MAX). */
  cloudSizeLock: CloudSizeLock;
  content: string;
}


export const useTagProfileModalStore = defineStore("tagProfileModal", () => {
  const { t } = useLocaleStore();
  // ---- 태그 프로필 모달 ----

  /** 태그 프로필 모달 오픈 여부 */
  const tagProfileOpen = ref(false);
  /** 태그 프로필 로딩 여부 */
  const tagProfileLoading = ref(false);
  /** TEXT_CLASS_CD 코드 목록 */
  const tagProfileTextClassOptions = ref<TextClassOption[]>([]);
  /** 태그 프로필 폼 모델 */
  const tagProfileModel = ref<TagProfileModel>({
    id: "", categoryProfileId: "", tagId: "", tagCategoryId: "",
    contentType: "", contentTypeLabel: "", ctgr: "", name: "",
    categoryTextClassCd: "", textClassCd: "", cloudSizeLock: "AUTO", content: "",
  });

  /**
   * 태그 프로필 모달을 연다.
   * @param payload - 열 때 채울 모델 데이터
   */
  async function openTagProfile(payload: Partial<TagProfileModel>): Promise<void> {
    if (!await assertAuthenticatedBeforeModal()) return;
    tagProfileModel.value = {
      id: String(payload.id ?? ""),
      categoryProfileId: String(payload.categoryProfileId ?? ""),
      tagId: String(payload.tagId ?? ""),
      tagCategoryId: String(payload.tagCategoryId ?? ""),
      contentType: String(payload.contentType ?? ""),
      contentTypeLabel: String(payload.contentTypeLabel ?? ""),
      ctgr: String(payload.ctgr ?? ""),
      name: String(payload.name ?? ""),
      categoryTextClassCd: String(payload.categoryTextClassCd ?? ""),
      textClassCd: String(payload.textClassCd ?? ""),
      cloudSizeLock: payload.cloudSizeLock === "MIN" || payload.cloudSizeLock === "MAX" ? payload.cloudSizeLock : "AUTO",
      content: String(payload.content ?? ""),
    };
    tagProfileOpen.value = true;
  }

  /** 태그 프로필 모달을 닫는다. */
  function closeTagProfile(): void {
    tagProfileOpen.value = false;
  }

  /**
   * TEXT_CLASS_CD 코드 목록을 로드한다 (최초 1회).
   */
  async function loadTagProfileTextClassOptions(): Promise<void> {
    if (tagProfileTextClassOptions.value.length > 0) return;
    try {
      const res = await axios.get("/api/code/items", { params: { groupCode: "TEXT_CLASS_CD" } });
      if (res.data?.rslt && Array.isArray(res.data.rsltList)) {
        tagProfileTextClassOptions.value = (res.data.rsltList as Record<string, unknown>[]).map((item) => ({
          code: String(item.code ?? ""),
          codeName: String(item.codeName ?? ""),
          description: String(item.description ?? ""),
        }));
      }
    } catch (e: unknown) {
      if (isAuthExpiredError(e)) throw e;
      console.error("[attachableModal] TEXT_CLASS_CD 로드 실패");
    }
  }

  /**
   * 태그 프로필을 저장한다. 성공 여부와 메시지를 반환한다.
   */
  async function saveTagProfile(): Promise<{ rslt: boolean; message?: string }> {
    const m = tagProfileModel.value;
    if (!m.tagId) return { rslt: false, message: t("attachable.tag.profile.tag-id.missing") };
    try {
      const fd = new FormData();
      if (m.id) fd.append("id", m.id);
      if (m.categoryProfileId) fd.append("categoryProfileId", m.categoryProfileId);
      fd.append("tagId", m.tagId);
      if (m.tagCategoryId) fd.append("tagCategoryId", m.tagCategoryId);
      fd.append("contentType", m.contentType);
      fd.append("categoryTextClassCd", m.categoryTextClassCd);
      fd.append("textClassCd", m.textClassCd);
      fd.append("cloudSizeLock", m.cloudSizeLock);
      fd.append("content", m.content);
      const res = await axios.post(`/api/tags/${m.tagId}/profile`, fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      return { rslt: res.data?.rslt === true, message: res.data?.message as string | undefined };
    } catch (e: unknown) {
      if (isAuthExpiredError(e)) throw e;
      return { rslt: false };
    }
  }

  /**
   * 태그 프로필을 삭제한다. 성공 여부와 메시지를 반환한다.
   */
  async function deleteTagProfile(): Promise<{ rslt: boolean; message?: string }> {
    const m = tagProfileModel.value;
    if (!m.tagId) return { rslt: false, message: t("attachable.tag.profile.tag-id.missing") };
    try {
      const res = await axios.delete(`/api/tags/${m.tagId}/profile`, {
        params: { contentType: m.contentType },
      });
      return { rslt: res.data?.rslt === true, message: res.data?.message as string | undefined };
    } catch (e: unknown) {
      if (isAuthExpiredError(e)) throw e;
      return { rslt: false };
    }
  }
  return {
    // 태그 프로필 모달
    tagProfileOpen,
    tagProfileLoading,
    tagProfileTextClassOptions,
    tagProfileModel,
    openTagProfile,
    closeTagProfile,
    loadTagProfileTextClassOptions,
    saveTagProfile,
    deleteTagProfile,
  };
});
