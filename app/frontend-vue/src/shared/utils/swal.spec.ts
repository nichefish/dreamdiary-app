/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AxiosError } from "axios";
import { AuthExpiredError } from "./authError";
import { swalAjaxResult, swalRequestError } from "./swal";

const { fire, copy } = vi.hoisted(() => ({ fire: vi.fn(), copy: vi.fn() }));
vi.mock("sweetalert2/dist/sweetalert2.js", () => ({ default: { fire, getContainer: () => null } }));
vi.mock("@/shared/i18n/stores/locale", () => ({ useLocaleStore: () => ({ t: (key: string) => key }) }));
const FIXTURE_TRACE_ID = "11111111-2222-4333-8444-555555555555";
const FIXTURE_MESSAGE = "FIXTURE_SAFE_MESSAGE";
const FIXTURE_PRIVATE_BODY = "FIXTURE_PRIVATE_BODY";
const FIXTURE_PRIVATE_URL = "/fixture?private=FIXTURE_PRIVATE_QUERY";
const FIXTURE_UNSAFE_MESSAGE = '<img src="fixture" onerror="FIXTURE_SCRIPT()">';

/** 구조화된 응답과 Axios 경계로 복사 정보에 요청 데이터가 포함되지 않는지 검증한다. */
function response(status = 500, errorCode = "INTERNAL_ERROR") {
  return {
    status, statusText: "", headers: { "x-trace-id": FIXTURE_TRACE_ID },
    data: { rslt: false, message: FIXTURE_MESSAGE, errorCode, traceId: FIXTURE_TRACE_ID },
    config: { url: FIXTURE_PRIVATE_URL, data: FIXTURE_PRIVATE_BODY, headers: {} } as never,
  };
}
function error(status = 500, errorCode = "INTERNAL_ERROR") {
  const res = response(status, errorCode);
  return new AxiosError("FIXTURE_INTERNAL_MESSAGE", "ERR_BAD_RESPONSE", res.config, {}, res);
}
function content(): HTMLElement { return fire.mock.calls.at(-1)![0].html as HTMLElement; }

describe("공통 오류 코드·추적 정보 표시", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fire.mockResolvedValue({ isConfirmed: true }); copy.mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText: copy } });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("서버 코드·HTTP 상태·추적 ID를 표시하고 진단 식별자만 복사한다", async () => {
    await swalRequestError(error());
    expect(content().textContent).toContain(FIXTURE_MESSAGE);
    expect(content().textContent).toContain("INTERNAL_ERROR");
    expect(content().textContent).toContain("500");
    expect(content().textContent).toContain(FIXTURE_TRACE_ID);
    content().querySelector("button")!.click();
    await vi.waitFor(() => expect(copy).toHaveBeenCalled());
    expect(copy.mock.calls[0][0]).toBe(`errorCode: INTERNAL_ERROR\nhttpStatus: 500\ntraceId: ${FIXTURE_TRACE_ID}`);
    expect(copy.mock.calls[0][0]).not.toContain(FIXTURE_MESSAGE);
    expect(copy.mock.calls[0][0]).not.toContain(FIXTURE_PRIVATE_BODY);
    expect(copy.mock.calls[0][0]).not.toContain(FIXTURE_PRIVATE_URL);
  });

  it("200 저장 실패도 실제 상태와 리플렉션 코드로 표시한다", async () => {
    await swalAjaxResult({ rslt: false, message: FIXTURE_MESSAGE, response: response(200, "REFLECTION_SAVE_FAILED") });
    expect(content().textContent).toContain("REFLECTION_SAVE_FAILED");
    expect(content().textContent).toContain("200");
    expect(fire.mock.calls[0][0].icon).toBe("error");
  });

  it.each([["ECONNABORTED", "CLIENT_TIMEOUT"], ["ETIMEDOUT", "CLIENT_TIMEOUT"], ["ERR_NETWORK", "CLIENT_NETWORK_ERROR"]])(
    "응답 없는 %s는 %s로 구분하고 추적 ID를 만들지 않는다", async (source, expected) => {
      await swalRequestError(new AxiosError("FIXTURE_ERROR", source));
      expect(content().textContent).toContain(expected);
      expect(content().textContent).toContain("error.no-response");
      expect(content().textContent).not.toContain(FIXTURE_TRACE_ID);
    },
  );

  it("서버 코드가 없는 프록시 응답은 HTTP_ERROR로 표시한다", async () => {
    const res = response(502); res.data = "FIXTURE_PROXY_PAGE" as never;
    await swalRequestError(new AxiosError("FIXTURE_ERROR", "ERR_BAD_RESPONSE", res.config, {}, res));
    expect(content().textContent).toContain("HTTP_ERROR");
    expect(content().textContent).toContain("502");
    expect(content().textContent).not.toContain("FIXTURE_PROXY_PAGE");
  });

  it("동적 메시지는 HTML로 해석하지 않는다", async () => {
    const res = response(); res.data.message = FIXTURE_UNSAFE_MESSAGE;
    await swalRequestError(new AxiosError("FIXTURE_ERROR", "ERR_BAD_RESPONSE", res.config, {}, res));
    expect(content().querySelector("img")).toBeNull();
    expect(content().textContent).toContain(FIXTURE_UNSAFE_MESSAGE);
  });

  it("복사 실패는 같은 오류창에서 안내하고 창을 추가로 열지 않는다", async () => {
    copy.mockRejectedValueOnce(new Error("FIXTURE_CLIPBOARD_ERROR"));
    await swalRequestError(error()); content().querySelector("button")!.click();
    await vi.waitFor(() => expect(content().querySelector("button")!.textContent).toBe("error.copy-failure"));
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it("인증 만료는 기존 전역 안내만 남긴다", async () => {
    await swalRequestError(new AuthExpiredError()); expect(fire).not.toHaveBeenCalled();
  });

  it("AUTH_EXPIRED 응답 문구도 일반 오류창으로 중복 표시하지 않는다", async () => {
    const res = response(401); res.data.message = "AUTH_EXPIRED";
    await swalRequestError(new AxiosError("FIXTURE_ERROR", "ERR_BAD_REQUEST", res.config, {}, res));
    expect(fire).not.toHaveBeenCalled();
  });

  it("응답 본문의 추적 ID를 사용할 수 있고 헤더가 있으면 헤더를 우선한다", async () => {
    const res = response(); res.headers = {} as never;
    await swalRequestError(new AxiosError("FIXTURE_ERROR", "ERR_BAD_RESPONSE", res.config, {}, res));
    expect(content().textContent).toContain(FIXTURE_TRACE_ID);
    res.headers = { "x-trace-id": FIXTURE_TRACE_ID }; res.data.traceId = "FIXTURE_STALE_TRACE_ID";
    await swalRequestError(new AxiosError("FIXTURE_ERROR", "ERR_BAD_RESPONSE", res.config, {}, res));
    expect(content().textContent).not.toContain("FIXTURE_STALE_TRACE_ID");
  });

  it("비 Axios 오류의 내부 메시지는 노출하지 않는다", async () => {
    await swalRequestError(new Error(FIXTURE_PRIVATE_BODY));
    expect(content().textContent).toContain("CLIENT_REQUEST_FAILED");
    expect(content().textContent).not.toContain(FIXTURE_PRIVATE_BODY);
  });

  it("취소된 요청을 네트워크 장애로 표시하지 않는다", async () => {
    await swalRequestError(new AxiosError("FIXTURE_CANCELED", "ERR_CANCELED", undefined, {}));
    expect(content().textContent).toContain("CLIENT_REQUEST_FAILED");
    expect(content().textContent).not.toContain("CLIENT_NETWORK_ERROR");
  });

  it("성공 알림은 기존 메시지와 아이콘을 유지한다", async () => {
    await swalAjaxResult({ rslt: true, message: FIXTURE_MESSAGE });
    expect(fire.mock.calls[0][0]).toMatchObject({ text: FIXTURE_MESSAGE, icon: "success" });
    expect(fire.mock.calls[0][0].html).toBeUndefined();
  });
});
