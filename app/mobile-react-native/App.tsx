import { useEffect, useRef } from "react";
import { NavigationContainer, createNavigationContainerRef } from "@react-navigation/native";
import { StatusBar } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AuthProvider } from "./src/context/AuthContext";
import { AppNavigator, type RootStackParamList } from "./src/navigation/AppNavigator";
import { configureKeepNotifications, clearKeepLocalSchedules } from "./src/notifications/keepPush";
import { ServerConnection } from "./src/components/ServerConnection";
import { bindKeepNotificationTap } from "./src/notifications/keepPushTap";

configureKeepNotifications();

export default function App() {
  return <SafeAreaProvider><ServerConnection><ConnectedApp /></ServerConnection></SafeAreaProvider>;
}

/** 서버 전환마다 인증·내비게이션·알림 탭의 소유권을 새로 구성한다. */
function ConnectedApp() {
  const navigationRef = useRef(createNavigationContainerRef<RootStackParamList>()).current;
  /** Keep 기한 알림은 인증 화면 준비 후 Keep 전수관리의 최신 대상 목록으로 이동한다. */
  const tapRef = useRef<ReturnType<typeof bindKeepNotificationTap> | null>(null);
  useEffect(() => {
    try {
      tapRef.current = bindKeepNotificationTap(navigationRef);
      if (navigationRef.isReady()) tapRef.current.onReady();
    } catch {
      console.warn("[KeepPush] response listener unavailable");
    }
    void clearKeepLocalSchedules().catch(() => console.warn("[KeepPush] local schedule cleanup failed"));
    return () => { tapRef.current?.remove(); tapRef.current = null; };
  }, []);

  return (
      <AuthProvider>
        <NavigationContainer ref={navigationRef} onReady={() => tapRef.current?.onReady()} onStateChange={() => tapRef.current?.flush()}>
          <StatusBar barStyle="light-content" />
          <AppNavigator />
        </NavigationContainer>
      </AuthProvider>
  );
}
