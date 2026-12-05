import { Platform } from "react-native";

const fallbackBaseUrl = Platform.OS === "android" ? "http://10.0.2.2:8081" : "http://localhost:8081";
const configuredUrl = new URL(process.env.EXPO_PUBLIC_API_BASE_URL ?? fallbackBaseUrl);

export type ServerProfile = "local" | "ide";

/** 빌드 환경의 호스트를 공유하며 상시 서버와 IDE 서버를 명시적으로 선택한다. */
export const SERVER_OPTIONS = ([
  { id: "local", label: "상시 서버", port: "8081" },
  { id: "ide", label: "IDE 서버", port: "18081" }
] as const).map((option) => {
  const url = new URL(configuredUrl.origin);
  url.port = option.port;
  return { ...option, url: url.origin };
});

export let API_BASE_URL = SERVER_OPTIONS[0].url;
let apiGeneration = 0;

/** 서버 전환 전 비동기 작업의 유효성을 판별하는 세대 번호. */
export function getApiGeneration(): number { return apiGeneration; }

/** 인증과 화면을 다시 구성하기 전에 현재 API·에디터 주소를 함께 확정한다. */
export function selectApiServer(profile: ServerProfile): void {
  API_BASE_URL = SERVER_OPTIONS.find((option) => option.id === profile)!.url;
  ++apiGeneration;
  console.info("[Server] selected", { profile, generation: apiGeneration });
}

function isLocalhostUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === "localhost" || host === "127.0.0.1";
  } catch {
    return false;
  }
}

/**
 * 개발 중 localhost API URL 사용 시 플랫폼별 안내 문구.
 * null 이면 추가 안내 불필요.
 */
export function getApiBaseUrlDevHint(): string | null {
  if (!isLocalhostUrl(API_BASE_URL)) return null;

  if (Platform.OS === "android") {
    return "Android 에뮬레이터: EXPO_PUBLIC_API_BASE_URL의 호스트를 10.0.2.2로 지정하세요. 서버 포트는 앱에서 선택합니다.";
  }
  if (Platform.OS === "ios") {
    return "iOS 시뮬레이터는 localhost 가 동작할 수 있습니다. 실기기는 PC IP 를 사용하세요.";
  }
  return "실기기에서는 PC 의 LAN IP 로 EXPO_PUBLIC_API_BASE_URL 을 설정하세요.";
}
