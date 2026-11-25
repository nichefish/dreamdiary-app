import { useEffect, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../navigation/AppNavigator";
import { getJournalEntryThreads } from "../api/journalThreadApi";
import { isUnauthorizedError } from "../api/client";
import { httpLogContext } from "../utils/httpLogContext";
import { colors } from "../theme/colors";
import { displayTagsOf, type JournalThreadEntry } from "../types/journalDay";
import { JournalTagChips, JournalThreadChips } from "../components/journal/JournalTagChips";
import { copyTextToClipboard, shareText } from "../components/journal/JournalCopyShareBar";
import { buildEntryCopyText, htmlToPlainText } from "../utils/journalCopy";

type Props = NativeStackScreenProps<RootStackParamList, "EntryDetail">;

const CONTENT_TYPE_LABELS: Record<string, string> = {
  JOURNAL_DREAM: "꿈",
  JOURNAL_DIARY: "일기",
  JOURNAL_NOTE: "노트"
};

export function EntryDetailScreen({ route, navigation }: Props) {
  const { entry, isDream, dayTags = [], loadThreads = false } = route.params;
  const entryTags = displayTagsOf(entry.tag);
  // 소속 스레드: 기본은 파라미터의 entry.threadList. 스레드 글 목록에서 들어오면(loadThreads) 서버에서 다시 읽는다
  // (스레드 소속 엔트리 API 응답에는 threadList 가 비어 오기 때문 — 그 전까지는 진입한 스레드만 보인다).
  const [membership, setMembership] = useState<{ id: number; list?: JournalThreadEntry[]; failed?: boolean } | null>(null);
  const retryThreads = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!loadThreads || entry.id == null) return;
    const id = entry.id;
    let alive = true;
    let pending = false;
    let failed = false;
    setMembership(null);
    async function readMembership() {
      if (!alive || pending) return;
      pending = true;
      try {
        const list = await getJournalEntryThreads(id);
        if (!alive) return;
        failed = false;
        setMembership({ id, list });
      } catch (e) {
        if (!alive) return;
        failed = !isUnauthorizedError(e);
        if (!failed) {
          setMembership(null);
          return;
        }
        console.warn("[EntryDetailScreen] entry threads load failed", httpLogContext(e));
        setMembership({ id, failed });
      } finally {
        pending = false;
      }
    }
    retryThreads.current = () => { if (failed) void readMembership(); };
    void readMembership();
    return () => {
      alive = false;
      retryThreads.current = null;
    };
  }, [entry.id, loadThreads]);
  const currentMembership = loadThreads && membership?.id === entry.id ? membership : null;
  const threadList = currentMembership?.list ?? entry.threadList ?? [];
  const threadsFailed = currentMembership?.failed === true;
  const hasThreads = threadList.some((t) => t != null && !!t.threadTitle?.trim());
  const hasMeta = entryTags.length > 0 || hasThreads || threadsFailed || dayTags.length > 0;
  const body = htmlToPlainText(entry.content);
  const reflections = (entry.reflectionList ?? []).filter((reflection) => reflection != null);
  const typeLabel = CONTENT_TYPE_LABELS[entry.contentType] ?? entry.contentType;
  // stdrdDt가 있으면 "YYYY.MM.DD" 형태로 변환해 날짜 표시
  const dateLabel = entry.stdrdDt ? entry.stdrdDt.replace(/-/g, ".") : null;

  return (
    <SafeAreaView style={[styles.safeArea, isDream && styles.safeAreaDream]}>
      {/* 커스텀 헤더 */}
      <View style={[styles.header, isDream && styles.headerDream]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="뒤로 가기"
          onPress={() => navigation.goBack()}
          style={styles.backButton}
        >
          <Text style={[styles.backArrow, isDream && styles.backArrowDream]}>‹</Text>
          <Text style={[styles.backLabel, isDream && styles.backLabelDream]}>뒤로</Text>
        </Pressable>

        <View style={styles.typeBadgeWrap}>
          <View style={[styles.typeBadge, isDream && styles.typeBadgeDream]}>
            <Text style={[styles.typeBadgeText, isDream && styles.typeBadgeTextDream]}>
              {typeLabel}
            </Text>
          </View>
        </View>

        {/* 복사·공유 (웹 엔트리 복사 포맷: 날짜 (요일) + 본문 + 해석) */}
        <View style={styles.headerActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="엔트리 복사"
            onPress={() => { void copyTextToClipboard(buildEntryCopyText(entry)); }}
            hitSlop={6}
            style={[styles.headerAction, isDream && styles.headerActionDream]}
          >
            <Text style={[styles.headerActionText, isDream && styles.headerActionTextDream]}>복사</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="엔트리 공유·내보내기"
            onPress={() => { void shareText(buildEntryCopyText(entry), `${dateLabel ?? ""} ${typeLabel}`.trim()); }}
            hitSlop={6}
            style={[styles.headerAction, isDream && styles.headerActionDream]}
          >
            <Text style={[styles.headerActionText, isDream && styles.headerActionTextDream]}>공유</Text>
          </Pressable>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.container}>
        {/* 기록 날짜 (stdrdDt가 있을 때만 표시) */}
        {dateLabel != null && (
          <Text style={[styles.dateLabel, isDream && styles.dateLabelDream]}>{dateLabel}</Text>
        )}

        {/* 제목 */}
        {entry.title ? (
          <Text style={[styles.title, isDream && styles.titleDream]}>{entry.title}</Text>
        ) : null}

        {/* 본문 */}
        <Text style={[styles.body, isDream && styles.bodyDream]}>
          {body.trim() ? body : "(내용 없음)"}
        </Text>

        {/* 서버가 채운 해석은 본문 아래, 태그·스레드 위에 응답 순서대로 읽기 전용 표시한다. */}
        {reflections.length > 0 && (
          <View style={styles.reflections}>
            <Text accessibilityRole="header" style={[styles.metaLabel, isDream && styles.metaLabelDream]}>해석</Text>
            {reflections.map((reflection) => (
              <View key={reflection.id} style={styles.reflection}>
                {reflection.title ? (
                  <Text style={[styles.reflectionTitle, isDream && styles.titleDream]}>{reflection.title}</Text>
                ) : null}
                <Text style={[styles.body, isDream && styles.bodyDream]}>
                  {htmlToPlainText(reflection.markdownContent || reflection.content) || "(내용 없음)"}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* 태그·스레드 (웹 엔트리 상세와 같이 본문 아래) */}
        {hasMeta && (
          <View style={[styles.meta, isDream && styles.metaDream]}>
            {entryTags.length > 0 && (
              <View style={styles.metaRow}>
                <Text style={[styles.metaLabel, isDream && styles.metaLabelDream]}>
                  {isDream ? "꿈 태그" : "태그"}
                </Text>
                <JournalTagChips tags={entryTags} variant={isDream ? "dream" : "diary"} />
              </View>
            )}
            {(hasThreads || threadsFailed) && (
              <View style={styles.metaRow}>
                <Text style={[styles.metaLabel, isDream && styles.metaLabelDream]}>스레드</Text>
                {hasThreads && <JournalThreadChips threads={threadList} />}
                {threadsFailed && (
                  <Pressable accessibilityRole="button" accessibilityLabel="소속 스레드 다시 시도" onPress={() => retryThreads.current?.()}>
                    <Text style={[styles.metaLabel, isDream && styles.metaLabelDream]}>소속 스레드를 불러오지 못했습니다 · 다시 시도</Text>
                  </Pressable>
                )}
              </View>
            )}
            {dayTags.length > 0 && (
              <View style={styles.metaRow}>
                <Text style={[styles.metaLabel, isDream && styles.metaLabelDream]}>일자 태그</Text>
                <JournalTagChips tags={dayTags} variant="day" />
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

// ─── 스타일 ─────────────────────────────────────────────────

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  safeAreaDream: { backgroundColor: "#F5EEF8" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.background
  },
  headerDream: { backgroundColor: "#F5EEF8", borderBottomColor: "#D7BDE2" },
  backButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingRight: 12
  },
  backArrow: { fontSize: 28, color: colors.accent, lineHeight: 32, fontWeight: "300" },
  backArrowDream: { color: "#8E44AD" },
  backLabel: { color: colors.accent, fontSize: 16, fontWeight: "600" },
  backLabelDream: { color: "#8E44AD" },
  typeBadgeWrap: { flex: 1 },
  typeBadge: {
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border
  },
  typeBadgeDream: { backgroundColor: "#E8DAEF", borderColor: "#C39BD3" },
  typeBadgeText: { color: colors.secondaryText, fontSize: 12, fontWeight: "700" },
  typeBadgeTextDream: { color: "#6C3483" },
  headerActions: { flexDirection: "row", gap: 6 },
  headerAction: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 4
  },
  headerActionDream: { borderColor: "#C39BD3" },
  headerActionText: { color: colors.accent, fontSize: 13, fontWeight: "700" },
  headerActionTextDream: { color: "#8E44AD" },
  // 본문
  container: { padding: 24, gap: 12, flexGrow: 1 },
  dateLabel: { color: colors.muted, fontSize: 12, fontWeight: "500" },
  dateLabelDream: { color: "#9B59B6" },
  title: { color: colors.text, fontSize: 22, fontWeight: "800", lineHeight: 30 },
  titleDream: { color: "#4A235A" },
  body: { color: colors.secondaryText, fontSize: 16, lineHeight: 26 },
  bodyDream: { color: "#6C3483" },
  // 해석
  reflections: { gap: 8 },
  reflection: { gap: 4 },
  reflectionTitle: { color: colors.text, fontSize: 15, fontWeight: "700" },
  // 태그·스레드
  meta: {
    marginTop: 8,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 12
  },
  metaDream: { borderTopColor: "#D7BDE2" },
  metaRow: { gap: 6 },
  metaLabel: { color: colors.muted, fontSize: 11.5, fontWeight: "700" },
  metaLabelDream: { color: "#9B59B6" }
});