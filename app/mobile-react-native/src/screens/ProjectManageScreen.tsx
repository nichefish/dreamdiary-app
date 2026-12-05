import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { usePreventRemove } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../navigation/AppNavigator";
import { useProjectManage } from "../hooks/useProjectManage";
import { ChangeConfirmModal, useChangeConfirmation } from "../components/ChangeConfirmModal";
import { KeepLifecycleBadge } from "../components/keep/KeepBadges";
import { colorFromTextClass } from "../components/journal/journalTagStyle";
import { keepLifecycleMeta, keepProjectLifecycleKeyOf, keepProjectPrefixLabel, keepProjectTitle, type KeepProject } from "../types/prospectiveKeep";
import { filterProjects, PROJECT_LIFECYCLES, type ProjectLifecycleScope, type ProjectPrefixScope } from "../utils/projectManage";
import { colors } from "../theme/colors";

type Model = ReturnType<typeof useProjectManage>;
type ButtonProps = { label: string; onPress?: () => void; disabled?: boolean; selected?: boolean; danger?: boolean; accessibilityLabel?: string };

/** 프로젝트 화면의 버튼·선택 칩은 기존 앱 색상과 최소 터치 영역을 함께 사용한다. */
function Button({ label, onPress, disabled, selected, danger, accessibilityLabel }: ButtonProps) {
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}
    accessibilityState={{ disabled: !!disabled, selected: !!selected }} disabled={disabled} onPress={onPress}
    style={[styles.button, selected && styles.selected, disabled && styles.disabled]}>
    <Text style={[styles.buttonText, danger && styles.danger, selected && styles.selectedText]}>{label}</Text>
  </Pressable>;
}

/** 등록·수정이 이름·설명·말머리와 입력 보존 계약을 공유한다. */
function ProjectForm({ model, onSave }: { model: Model; onSave: () => void }) {
  const draft = model.draft;
  if (!draft) return null;
  const originalPrefix = draft.original?.prefix;
  const originalPrefixId = draft.original?.prefixId ?? originalPrefix?.id;
  const inactive = !model.prefixError && originalPrefixId != null && !model.prefixes.some((p) => p.id === originalPrefixId);
  const missing = draft.id != null && !model.projects.some((project) => project.id === draft.id);
  const saveDisabled = model.busy || model.needsReview || model.prefixError || !model.listKnown || missing;
  return <View style={styles.form}>
    <Text style={styles.sectionTitle} accessibilityRole="header">{draft.id == null ? "프로젝트 추가" : "프로젝트 수정"}</Text>
    {missing && model.listKnown ? <Text style={styles.error}>편집하던 프로젝트가 현재 목록에 없습니다. 입력을 확인하고 취소한 뒤 목록을 다시 조회하세요.</Text> : null}
    <Text style={styles.label}>이름 · 필수</Text>
    <TextInput accessibilityLabel="프로젝트 이름" value={draft.title} maxLength={200}
      editable={!model.busy} onChangeText={(title) => model.changeDraft({ title })}
      placeholder="프로젝트 이름" placeholderTextColor={colors.muted} style={styles.input} />
    <Text style={styles.note}>{draft.title.length}/200</Text>
    <Text style={styles.label}>말머리</Text>
    <View style={styles.wrap}>
      <Button label="말머리 없음" selected={draft.prefixId == null} disabled={model.busy || model.prefixError}
        onPress={() => model.changeDraft({ prefixId: null })} />
      {inactive ? <Button label={`[${originalPrefix?.name ?? originalPrefixId}] (미사용)`}
        disabled selected={draft.prefixId === originalPrefixId} /> : null}
      {model.prefixes.map((prefix) => <Button key={prefix.id} label={`[${prefix.name}]`}
        selected={draft.prefixId === prefix.id} disabled={model.busy || model.prefixError}
        onPress={() => model.changeDraft({ prefixId: prefix.id })} />)}
    </View>
    {model.prefixError ? <Text style={styles.error}>말머리를 불러오지 못했습니다. 현재 선택과 입력을 유지합니다. 목록을 다시 조회한 뒤 저장하세요.</Text> : null}
    <Text style={styles.label}>설명 · 선택</Text>
    <TextInput accessibilityLabel="프로젝트 설명" value={draft.description ?? ""} multiline textAlignVertical="top"
      editable={!model.busy} onChangeText={(description) => model.changeDraft({ description })}
      placeholder="이 프로젝트의 맥락" placeholderTextColor={colors.muted} style={[styles.input, styles.descriptionInput]} />
    <View style={styles.actions}>
      <Button label="취소" accessibilityLabel="프로젝트 편집 취소" disabled={model.busy} onPress={model.cancelDraft} />
      <Button label="저장" accessibilityLabel="프로젝트 저장" selected disabled={saveDisabled} onPress={onSave} />
    </View>
    {model.message ? <Text accessibilityRole="alert" style={styles.error}>{model.message}</Text> : null}
  </View>;
}

/** Keep에서 여는 사용자 Project 관리. 필터와 편집은 로컬 상태이고 데이터 변경은 기존 서버 계약을 따른다. */
export function ProjectManageScreen({ navigation }: NativeStackScreenProps<RootStackParamList, "ProjectManage">) {
  const model = useProjectManage();
  const confirmation = useChangeConfirmation();
  const [prefixScope, setPrefixScope] = useState<ProjectPrefixScope>("ALL");
  const [lifecycleScope, setLifecycleScope] = useState<ProjectLifecycleScope>("ALL");
  const [actionId, setActionId] = useState<number | null>(null);
  const filtersActive = prefixScope !== "ALL" || lifecycleScope !== "ALL";
  const visible = useMemo(() => filterProjects(model.projects, prefixScope, lifecycleScope), [model.projects, prefixScope, lifecycleScope]);
  const locked = model.busy || model.needsReview || !model.listKnown;
  const rowLocked = locked || model.draft !== null;

  useEffect(() => {
    if (!model.loading && !model.prefixError && typeof prefixScope === "number" && !model.prefixes.some((p) => p.id === prefixScope)) {
      setPrefixScope("ALL");
    }
  }, [model.prefixes, model.prefixError, model.loading, prefixScope]);

  usePreventRemove(model.dirty || model.busy, ({ data }) => {
    if (model.busyRef.current) return;
    Alert.alert("변경 내용 버리기", "저장하지 않은 프로젝트 변경 내용을 버리고 나갈까요?", [
      { text: "계속 편집", style: "cancel" },
      { text: "버리기", style: "destructive", onPress: () => { model.cancelDraft(); navigation.dispatch(data.action); } }
    ]);
  });

  function selectPrefix(value: ProjectPrefixScope) { setActionId(null); setPrefixScope(value); }
  function selectLifecycle(value: ProjectLifecycleScope) { setActionId(null); setLifecycleScope(value); }
  const save = () => { void model.submit(confirmation.confirm); };
  const form = <ProjectForm model={model} onSave={save} />;

  function renderProject(project: KeepProject, index: number) {
    const lifecycle = keepProjectLifecycleKeyOf(project);
    const prefix = keepProjectPrefixLabel(project);
    const editing = model.draft?.id === project.id;
    const expanded = actionId === project.id;
    return <View style={[styles.card, editing && styles.editing]}>
      <View style={styles.row}>
        <View style={styles.grow}>
          <Text style={styles.projectTitle}>
            {prefix ? <Text style={{ color: colorFromTextClass(project.prefix?.textClass) ?? colors.accent }}>{prefix}</Text> : null}
            {prefix ? " " : ""}{project.title?.trim() || `Project #${project.id}`}
          </Text>
          <View style={styles.metadata}>
            <KeepLifecycleBadge lifecycleKey={lifecycle} />
            <Text style={styles.note}>{model.countsKnown ? `Keep ${model.keepCounts[project.id] ?? 0}건` : "Keep 건수 미확인"}</Text>
          </View>
        </View>
        <Button label="⋯" accessibilityLabel={`${keepProjectTitle(project)} 관리 메뉴`} selected={expanded}
          disabled={rowLocked} onPress={() => setActionId(expanded ? null : project.id)} />
      </View>
      {project.description?.trim() ? <Text style={styles.description} numberOfLines={3}>{project.description}</Text> : null}
      <View style={styles.actions}>
        <Button label="↑" accessibilityLabel={`${keepProjectTitle(project)} 위로 이동`} disabled={rowLocked || filtersActive || index === 0}
          onPress={() => { void model.move(project, -1, filtersActive); }} />
        <Button label="↓" accessibilityLabel={`${keepProjectTitle(project)} 아래로 이동`} disabled={rowLocked || filtersActive || index === model.projects.length - 1}
          onPress={() => { void model.move(project, 1, filtersActive); }} />
      </View>
      {expanded ? <View style={styles.menu}>
        <View style={styles.wrap}>
          <Button label="수정" accessibilityLabel={`${keepProjectTitle(project)} 수정`} disabled={rowLocked}
            onPress={() => { setActionId(null); void model.beginEdit(project); }} />
          <Button label="삭제" accessibilityLabel={`${keepProjectTitle(project)} 삭제`} disabled={rowLocked} danger
            onPress={() => { setActionId(null); void model.remove(project, confirmation.confirm); }} />
        </View>
        <Text style={styles.label}>상태 변경</Text>
        <View style={styles.wrap}>{PROJECT_LIFECYCLES.map((key) => <Button key={key} label={keepLifecycleMeta(key).label}
          selected={lifecycle === key} disabled={rowLocked || lifecycle === key}
          onPress={() => { setActionId(null); void model.changeLifecycle(project, key); }} />)}</View>
      </View> : null}
      {editing ? form : null}
    </View>;
  }

  return <SafeAreaView style={styles.safeArea}>
    <View style={styles.header}>
      <Button label="‹ 뒤로" accessibilityLabel="뒤로 가기" disabled={model.busy} onPress={() => navigation.goBack()} />
      <Text style={styles.heading} accessibilityRole="header">프로젝트 관리</Text>
    </View>
    <KeyboardAvoidingView style={styles.grow} behavior="padding">
      <FlatList data={model.loading ? [] : visible} keyExtractor={(project) => String(project.id)}
        contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={model.busy && !model.loading} onRefresh={() => { void model.reload(); }} />}
        ListHeaderComponent={<View style={styles.listHeader}>
          <View style={styles.row}>
            <Text style={[styles.note, styles.grow]}>{model.listKnown ? `${visible.length} / ${model.projects.length}개 프로젝트` : "프로젝트 목록 미확인"}</Text>
            <Button label="+ 프로젝트 추가" disabled={rowLocked} onPress={() => { setActionId(null); model.beginNew(); }} />
          </View>
          {model.message ? <Text accessibilityRole="alert" style={model.needsReview ? styles.error : styles.note}>{model.message}</Text> : null}
          {model.readError ? <Text accessibilityRole="alert" style={styles.error}>{model.readError}</Text> : null}
          {model.prefixError ? <Text style={styles.error}>말머리 조회 실패 · 기존 입력은 유지됩니다.</Text> : null}
          {!model.countsKnown && !model.loading ? <Text style={styles.note}>연결 Keep 건수를 불러오지 못했습니다. 삭제 전 다시 확인합니다.</Text> : null}
          <Button label={model.needsReview ? "목록 다시 조회" : "새로고침"} disabled={model.busy} onPress={() => { void model.reload(); }} />
          <Text style={styles.label}>말머리</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Button label="전체" selected={prefixScope === "ALL"} onPress={() => selectPrefix("ALL")} />
            {model.prefixes.map((prefix) => <Button key={prefix.id} label={`[${prefix.name}]`} selected={prefixScope === prefix.id}
              onPress={() => selectPrefix(prefix.id)} />)}
            <Button label="말머리 없음" selected={prefixScope === "NONE"} onPress={() => selectPrefix("NONE")} />
          </ScrollView>
          <Text style={styles.label}>상태</Text>
          <View style={styles.wrap}>
            <Button label="전체 상태" selected={lifecycleScope === "ALL"} onPress={() => selectLifecycle("ALL")} />
            {PROJECT_LIFECYCLES.map((key) => <Button key={key} label={keepLifecycleMeta(key).label}
              selected={lifecycleScope === key} onPress={() => selectLifecycle(key)} />)}
          </View>
          {filtersActive ? <Text style={styles.note}>순서 이동은 말머리·상태를 모두 전체로 선택하면 사용할 수 있습니다.</Text> : null}
          {model.draft?.id == null || !model.projects.some((p) => p.id === model.draft?.id) ? form : !visible.some((p) => p.id === model.draft?.id) ? <View style={styles.notice}>
            <Text style={styles.note}>필터 밖의 프로젝트를 편집 중입니다. 입력은 유지됩니다.</Text>
            <Button label="편집 대상 보기" onPress={() => { selectPrefix("ALL"); selectLifecycle("ALL"); }} />
          </View> : null}
        </View>}
        ListEmptyComponent={model.loading ? <ActivityIndicator color={colors.accent} style={styles.empty} /> :
          <Text style={[styles.note, styles.empty]}>{model.readError ? "목록을 다시 조회해 주세요." : filtersActive ? "조건에 맞는 프로젝트가 없습니다." : "프로젝트가 없습니다. 새 프로젝트를 추가하세요."}</Text>}
        renderItem={({ item, index }) => renderProject(item, index)} />
    </KeyboardAvoidingView>
    <ChangeConfirmModal {...confirmation.modalProps} />
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  grow: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
  heading: { flex: 1, fontSize: 20, fontWeight: "800", color: colors.text },
  container: { padding: 16, gap: 12, paddingBottom: 32 },
  listHeader: { gap: 10, marginBottom: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chips: { gap: 8 },
  button: { minWidth: 44, maxWidth: "100%", minHeight: 44, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 9,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.input, justifyContent: "center", alignItems: "center" },
  buttonText: { fontSize: 14, fontWeight: "600", color: colors.accent },
  selected: { backgroundColor: colors.accent, borderColor: colors.accent },
  selectedText: { color: colors.onAccent },
  disabled: { opacity: 0.45 },
  danger: { color: colors.danger },
  card: { borderRadius: 12, backgroundColor: colors.input, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 10 },
  editing: { borderColor: colors.accent, borderWidth: 2 },
  projectTitle: { color: colors.text, fontSize: 17, lineHeight: 24, fontWeight: "700" },
  metadata: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 6 },
  description: { color: colors.secondaryText, fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  menu: { gap: 10, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12 },
  form: { padding: 14, backgroundColor: colors.surface, borderRadius: 10, gap: 10 },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: "700" },
  label: { color: colors.text, fontSize: 14, fontWeight: "700" },
  note: { color: colors.secondaryText, fontSize: 13, lineHeight: 20 },
  error: { color: colors.danger, fontSize: 14, lineHeight: 21 },
  input: { color: colors.text, fontSize: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.input,
    borderRadius: 8, paddingHorizontal: 12, paddingVertical: 11 },
  descriptionInput: { minHeight: 100 },
  notice: { gap: 8, padding: 12, backgroundColor: colors.surface, borderRadius: 8 },
  empty: { paddingVertical: 28, textAlign: "center" },
});
