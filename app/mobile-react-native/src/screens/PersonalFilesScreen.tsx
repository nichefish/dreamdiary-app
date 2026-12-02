import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../navigation/AppNavigator";
import { useAuth } from "../context/AuthContext";
import { usePersonalFiles } from "../hooks/usePersonalFiles";
import { colors } from "../theme/colors";

function sizeLabel(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}
function Button({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
    onPress={onPress} style={[styles.button, disabled && styles.disabled]}>
    <Text style={styles.buttonText}>{label}</Text>
  </Pressable>;
}

/** 웹과 같은 사용자별 서버 폴더를 시스템 파일 선택·저장 기능에 연결한다. */
export function PersonalFilesScreen({ navigation }: NativeStackScreenProps<RootStackParamList, "PersonalFiles">) {
  const { user } = useAuth();
  const model = usePersonalFiles(user?.username);
  const locked = model.busy !== null;
  const transferring = model.busy === "upload" || model.busy === "download";
  const progress = model.progress;
  const percent = progress && progress.total > 0 ? Math.min(100, Math.floor(progress.bytes * 100 / progress.total)) : null;
  return <SafeAreaView style={styles.safeArea}>
    <View style={styles.header}>
      <Button label="‹ 뒤로" onPress={() => { model.cancel(); navigation.goBack(); }} />
      <Text style={styles.title} accessibilityRole="header">개인 보관함</Text>
    </View>
    <FlatList data={model.listing?.files ?? []} keyExtractor={(file) => file.name} contentContainerStyle={styles.container}
      ListHeaderComponent={<View style={styles.section}>
        <Text style={styles.note}>현재 서버의 내 파일입니다. 저장할 때 시스템에서 폴더를 선택하세요.</Text>
        <View style={styles.actions}>
          <Button label="새로고침" disabled={locked} onPress={() => { void model.refresh(); }} />
          <Button label="파일 업로드" disabled={locked || !model.listing} onPress={() => { void model.upload(); }} />
        </View>
        {model.listing ? <Text style={styles.note}>{model.listing.files.length}개 · 요청당 최대 {sizeLabel(model.listing.maxRequestBytes)} (폼 데이터 포함)</Text> : null}
        {locked ? <ActivityIndicator color={colors.accent} /> : null}
        {transferring ? <View style={styles.transfer}>
          <Text accessibilityLiveRegion="polite" style={styles.note}>{progress
            ? `${progress.phase === "export" ? "폴더에 저장 중" : progress.phase === "upload" ? "업로드 중" : "다운로드 중"} · ${sizeLabel(progress.bytes)}${percent === null ? "" : ` / ${percent}%`}`
            : "파일·저장 폴더를 선택하거나 전송을 준비하고 있습니다."}</Text>
          <Button label="전송 취소" onPress={model.cancel} />
        </View> : null}
        {model.message ? <Text accessibilityLiveRegion="polite" style={styles.note}>{model.message}</Text> : null}
        {model.error ? <Text accessibilityRole="alert" style={styles.error}>{model.error}</Text> : null}
      </View>}
      ListEmptyComponent={!locked && model.listing ? <Text style={styles.note}>보관한 파일이 없습니다.</Text> : null}
      renderItem={({ item }) => <View style={styles.file}>
        <Text selectable style={styles.name}>{item.name}</Text>
        <Text style={styles.note}>{sizeLabel(item.size)} · {new Date(item.modifiedAt).toLocaleString()}</Text>
        <View style={styles.actions}><Button label="다운로드" disabled={locked} onPress={() => { void model.download(item); }} /></View>
      </View>} />
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  title: { flex: 1, fontSize: 22, fontWeight: "700", color: colors.text },
  container: { padding: 18, gap: 12, paddingBottom: 32 },
  section: { gap: 12, marginBottom: 6 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  button: { minHeight: 44, justifyContent: "center", paddingHorizontal: 16, paddingVertical: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.input },
  buttonText: { color: colors.accent, fontSize: 16, fontWeight: "600" },
  disabled: { opacity: 0.45 },
  note: { color: colors.secondaryText, fontSize: 14, lineHeight: 21 },
  error: { color: colors.danger, fontSize: 14, lineHeight: 21 },
  transfer: { gap: 10, alignItems: "flex-start" },
  file: { padding: 16, gap: 8, borderRadius: 14, backgroundColor: colors.input, borderWidth: 1, borderColor: colors.border },
  name: { color: colors.text, fontSize: 16, fontWeight: "600", flexShrink: 1 }
});
