import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import * as SecureStore from "expo-secure-store";
import { cancelServerRequests } from "../api/client";
import { selectApiServer, SERVER_OPTIONS, type ServerProfile } from "../config/env";
import { keepPushRegistration } from "../notifications/keepPush";
import { colors } from "../theme/colors";

const PROFILE_KEY = "dreamdiary.serverProfile";

/** 접속·인증과 독립된 서버 선택. 선택을 저장한 뒤 이전 요청과 화면 소유권을 종료한다. */
export function ServerConnection({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<ServerProfile>("local");
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = useRef(false);
  const selectionRevision = useRef(0);
  const option = SERVER_OPTIONS.find((item) => item.id === profile)!;

  useEffect(() => {
    let mounted = true;
    const revision = selectionRevision.current;
    void SecureStore.getItemAsync(PROFILE_KEY).then((stored) => {
      if (!mounted || revision !== selectionRevision.current) return;
      if (stored !== null && stored !== "local" && stored !== "ide") throw new Error("invalid profile");
      const next = stored ?? "local";
      selectApiServer(next);
      setProfile(next);
      setReady(true);
    }).catch(() => {
      if (!mounted || revision !== selectionRevision.current) return;
      console.warn("[Server] saved selection unavailable");
      setError("저장된 서버 선택을 읽지 못했습니다. 접속할 서버를 선택해 주세요.");
    });
    return () => { mounted = false; };
  }, []);

  async function choose(next: ServerProfile) {
    if (locked.current) return;
    if (ready && next === profile) { setOpen(false); return; }
    locked.current = true;
    ++selectionRevision.current;
    setBusy(true);
    setError(null);
    try {
      await SecureStore.setItemAsync(PROFILE_KEY, next);
      keepPushRegistration.setOwner(null);
      selectApiServer(next);
      cancelServerRequests();
      setProfile(next);
      setReady(true);
      setOpen(false);
      console.info("[Server] switch completed; previous remote push registration retained");
    } catch {
      console.warn("[Server] selection save failed");
      setError("서버 선택을 저장하지 못했습니다. 다시 선택해 주세요.");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function confirm(next: ServerProfile) {
    if (!ready || next === profile) { void choose(next); return; }
    Alert.alert("접속 서버 변경", "현재 화면과 미저장 편집을 초기화하고 선택한 서버에서 인증을 다시 확인합니다. 전송 중인 저장은 처리됐을 수 있으니 전환 후 결과를 확인하세요. 기존 서버의 푸시 등록은 남을 수 있어 중복 알림이 올 수 있습니다.", [
      { text: "취소", style: "cancel" },
      { text: "변경", onPress: () => { void choose(next); } }
    ]);
  }

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" />
      <SafeAreaView edges={["top", "left", "right"]} style={styles.bar}>
        <Text style={styles.barLabel}>{option.label} · {option.port}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="접속 서버 변경" onPress={() => setOpen(true)}>
          <Text style={styles.barAction}>서버 변경</Text>
        </Pressable>
      </SafeAreaView>
      {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      <SafeAreaProvider style={styles.content}>
        {ready ? <Fragment key={profile}>{children}</Fragment> : <View style={styles.loading}>
          {error ? <Text style={styles.label}>서버를 선택하면 접속을 시작합니다.</Text> : <ActivityIndicator color={colors.accent} />}
        </View>}
      </SafeAreaProvider>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => { if (!busy) setOpen(false); }}>
        <View style={styles.overlay}>
          <SafeAreaView edges={["left", "right", "bottom"]} style={styles.dialog}>
            <ScrollView contentContainerStyle={styles.dialogContent}>
            <Text style={styles.title}>접속 서버</Text>
            <Text style={styles.label}>선택한 서버로 접속합니다. 마지막 선택은 앱을 다시 열어도 유지됩니다.</Text>
            {SERVER_OPTIONS.map((item) => <Pressable key={item.id} accessibilityRole="button"
              accessibilityState={{ selected: ready && profile === item.id, disabled: busy }} disabled={busy}
              style={styles.option} onPress={() => confirm(item.id)}>
              <Text style={styles.action}>{ready && profile === item.id ? "✓ " : ""}{item.label} · {item.port}</Text>
              <Text style={styles.url}>{item.url}</Text>
            </Pressable>)}
            <Text style={styles.label}>전환 시 미저장 편집이 초기화됩니다. 기존 서버의 푸시 등록이 남으면 중복 알림이 올 수 있습니다.</Text>
            {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
            {busy ? <ActivityIndicator color={colors.accent} /> : <Pressable accessibilityRole="button" onPress={() => setOpen(false)}>
              <Text style={styles.action}>닫기</Text>
            </Pressable>}
            </ScrollView>
          </SafeAreaView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  bar: { backgroundColor: colors.text, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 20, paddingBottom: 8, gap: 12 },
  barLabel: { color: colors.onDark, fontSize: 13, flexShrink: 1 },
  barAction: { color: colors.onDark, fontSize: 15, fontWeight: "700", paddingVertical: 12, minHeight: 44 },
  content: { flex: 1 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  label: { color: colors.secondaryText, fontSize: 13, lineHeight: 20 },
  action: { color: colors.accent, fontSize: 15, fontWeight: "700", paddingVertical: 8 },
  error: { color: colors.text, padding: 12 },
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "center", padding: 24 },
  dialog: { backgroundColor: colors.background, maxHeight: "90%", padding: 24, borderRadius: 12 },
  dialogContent: { gap: 12 },
  title: { color: colors.text, fontSize: 20, fontWeight: "800" },
  option: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 12 },
  url: { color: colors.secondaryText, fontSize: 12 }
});
