import axios from "axios";
import { isAuthExpiredError } from "@/shared/utils/authError";

// ---- 타입 정의 ----
/** 상태 토글 요청 */
export interface StateTogglePayload {
  id: number | string;
  contentType: string;
  stateKey: string;
  cacheContext?: Record<string, unknown>;
}

/** 라이프사이클 설정 요청 */
export interface LifecycleSetPayload {
  id: number | string;
  contentType: string;
  lifecycleKey: string;
  cacheContext?: Record<string, unknown>;
}

/** 공통 액션 결과 */
export interface AttachableActionResult {
  rslt: boolean;
  message?: string;
  rsltSts?: string;
  rsltObj?: unknown;
}

  // ---- 상태/라이프사이클 ----

  /** 부착 가능 컨텐츠 상태를 토글한다. */
  export async function toggleState(payload: StateTogglePayload): Promise<AttachableActionResult> {
    try {
      const res = await axios.post("/api/states", payload);
      return {
        rslt: res.data?.rslt === true,
        message: res.data?.message as string | undefined,
        rsltSts: res.data?.rsltSts as string | undefined,
        rsltObj: res.data?.rsltObj,
      };
    } catch (e: unknown) {
      if (isAuthExpiredError(e)) throw e;
      return { rslt: false };
    }
  }

  /** 부착 가능 컨텐츠 라이프사이클을 설정한다. */
  export async function setLifecycle(payload: LifecycleSetPayload): Promise<AttachableActionResult> {
    try {
      const res = await axios.put("/api/lifecycles", payload);
      return {
        rslt: res.data?.rslt === true,
        message: res.data?.message as string | undefined,
        rsltObj: res.data?.rsltObj,
      };
    } catch (e: unknown) {
      if (isAuthExpiredError(e)) throw e;
      return { rslt: false };
    }
  }

