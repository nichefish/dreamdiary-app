/**
 * 계정 신청 Pinia 스토어
 * - 승인관리 목록 조회/승인/반려
 * - 신청 폼 제출
 *
 * @author nichefish
 */
import { ref } from "vue";
import { defineStore } from "pinia";
import axios from "axios";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { swalConfirm, swalAlert, swalFire } from "@/shared/utils/swal";
import { isAuthExpiredError } from "@/shared/utils/authError";

/** 계정 신청 행 DTO */
export interface SignupRequestRow {
  id: number;
  username: string;
  nickname: string;
  email: string;
  status: string;
  createdAt: string;
}

export const useUserSignupStore = defineStore("userSignup", () => {
  const { t } = useLocaleStore();
  /** 승인 대기 목록 */
  const pendingList = ref<SignupRequestRow[]>([]);
  /** 최근 신청 목록 */
  const recentList = ref<SignupRequestRow[]>([]);
  const loading = ref(false);
  let approvalRequest = 0;
  let activeApprovalRequest: Promise<void> | undefined;
  /** 승인관리 목록 조회 실패 메시지 */
  const listError = ref<string | null>(null);
  /** 신청 폼 제출 진행 상태 */
  const submitting = ref(false);

  /**
   * 승인관리 목록 조회 — GET /api/user/signup-requests
   */
  function fetchApprovalList(): Promise<void> {
    const request = ++approvalRequest;
    const current = fetchApprovalSnapshot(request).finally(() => {
      if (activeApprovalRequest === current) activeApprovalRequest = undefined;
    });
    activeApprovalRequest = current;
    return current;
  }

  /** 배지 및 탭 진입의 동시에 진행 중인 조회를 공유한다. */
  function ensureApprovalList(): Promise<void> {
    return activeApprovalRequest ?? fetchApprovalList();
  }

  async function fetchApprovalSnapshot(request: number): Promise<void> {
    loading.value = true;
    listError.value = null;
    try {
      const res = await axios.get("/api/user/signup-requests");
      if (request !== approvalRequest) return;
      if (res.data?.rslt === false) {
        listError.value = t("user.signup.approval.list.load.failure");
        return;
      }
      const obj = res.data?.rsltObj as
        | { pendingList?: SignupRequestRow[]; recentList?: SignupRequestRow[] }
        | null;
      pendingList.value = obj?.pendingList ?? [];
      recentList.value = obj?.recentList ?? [];
    } catch (e) {
      if (request !== approvalRequest) return;
      console.error("[userSignup] fetchApprovalList 실패", e);
      listError.value = t("user.signup.approval.list.load.failure");
    } finally {
      if (request === approvalRequest) loading.value = false;
    }
  }

  /** 승인·반려 전 스냅샷은 확정된 상태를 복구할 수 없다. */
  function invalidateApprovalSnapshot(): void {
    ++approvalRequest;
    activeApprovalRequest = undefined;
    loading.value = false;
    listError.value = null;
  }

  /** 응답을 확인하지 못한 쓰기는 결과를 단정하거나 다시 보내지 않는다. */
  function reportUnconfirmedDecision(error: unknown, action: "approval" | "rejection"): void {
    if (isAuthExpiredError(error)) return;
    console.warn("[userSignup] decision result unconfirmed", { action });
    void swalAlert(t("user.signup.approval.action.uncertain"));
  }

  /**
   * 계정 신청 승인 — POST /api/user/signup-requests/{id}/approval
   *
   * @param id 신청 식별자
   */
  async function approve(id: number): Promise<boolean> {
    const confirmed = await swalConfirm(t("common.confirm.cf"));
    if (!confirmed) return false;
    try {
      const res = await axios.post(`/api/user/signup-requests/${id}/approval`);
      if (res.data?.rslt) {
        invalidateApprovalSnapshot();
        pendingList.value = pendingList.value.filter((r) => r.id !== id);
        const target = recentList.value.find((r) => r.id === id);
        if (target) target.status = "APPROVED";
        return true;
      }
      void swalFire({ icon: "error", text: res.data?.message || t("common.result.failure") });
      return false;
    } catch (e) {
      reportUnconfirmedDecision(e, "approval");
      return false;
    }
  }

  /**
   * 계정 신청 반려 — POST /api/user/signup-requests/{id}/rejection
   *
   * @param id 신청 식별자
   */
  async function reject(id: number): Promise<boolean> {
    const confirmed = await swalConfirm(t("user.signup.approval.reject.confirm"));
    if (!confirmed) return false;
    try {
      const res = await axios.post(`/api/user/signup-requests/${id}/rejection`);
      if (res.data?.rslt) {
        invalidateApprovalSnapshot();
        pendingList.value = pendingList.value.filter((r) => r.id !== id);
        const target = recentList.value.find((r) => r.id === id);
        if (target) target.status = "REJECTED";
        return true;
      }
      void swalFire({ icon: "error", text: res.data?.message || t("common.result.failure") });
      return false;
    } catch (e) {
      reportUnconfirmedDecision(e, "rejection");
      return false;
    }
  }

  /**
   * 계정 신청 폼 제출 — POST /api/user/signup-requests (multipart/form-data)
   *
   * @param formData 신청 폼 데이터
   */
  async function submitSignup(
    formData: FormData,
  ): Promise<{ ok: boolean; message: string }> {
    submitting.value = true;
    try {
      const res = await axios.post("/api/user/signup-requests", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      return { ok: !!res.data?.rslt, message: res.data?.message ?? "" };
    } catch (e: unknown) {
      const msg =
        (e as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        t("common.result.exception");
      return { ok: false, message: msg };
    } finally {
      submitting.value = false;
    }
  }

  return {
    pendingList,
    recentList,
    loading,
    listError,
    submitting,
    fetchApprovalList,
    ensureApprovalList,
    approve,
    reject,
    submitSignup,
  };
});
