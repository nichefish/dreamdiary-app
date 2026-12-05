import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { colors } from "../../theme/colors";
import { htmlToPlainText } from "../../utils/journalCopy";
import type { RootStackParamList } from "../../navigation/AppNavigator";
import type { DisplayTag, JournalChapter, JournalEntry } from "../../types/journalDay";
import { chapterEntries, chapterHeaderLabel, displayTagsOf } from "../../types/journalDay";
import { JournalTagChips, JournalThreadChips } from "./JournalTagChips";

type Nav = NativeStackNavigationProp<RootStackParamList>;

function EntryCard({ entry, isDream, dayTags }: { entry: JournalEntry; isDream: boolean; dayTags?: DisplayTag[] }) {
  const navigation = useNavigation<Nav>();
  const previewText = htmlToPlainText(entry.content).replace(/\s+/g, " ").trim();
  const preview = previewText.slice(0, 160);
  const hasMore = previewText.length > 160;
  const tags = displayTagsOf(entry.tag);

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => navigation.navigate("EntryDetail", { entry, isDream, dayTags })}
      style={[styles.entryCard, isDream && styles.entryCardDream]}
    >
      {entry.title ? (
        <Text style={[styles.entryTitle, isDream && styles.entryTitleDream]} numberOfLines={1}>
          {entry.title}
        </Text>
      ) : null}
      <Text style={[styles.entryContent, isDream && styles.entryContentDream]} numberOfLines={4}>
        {preview || "(내용 없음)"}
      </Text>
      {hasMore && (
        <Text style={[styles.entryMore, isDream && styles.entryMoreDream]}>더 보기 →</Text>
      )}
      {tags.length > 0 && (
        <View style={styles.entryTags}>
          <JournalTagChips tags={tags} variant={isDream ? "dream" : "diary"} />
        </View>
      )}
      {(entry.threadList?.length ?? 0) > 0 && (
        <View style={styles.entryTags}>
          <JournalThreadChips threads={entry.threadList} />
        </View>
      )}
    </Pressable>
  );
}

function ChapterSection({ chapter, dayTags }: { chapter: JournalChapter; dayTags?: DisplayTag[] }) {
  const allEntries = chapterEntries(chapter).map((e) => ({
    entry: e,
    isDream: e.contentType === "JOURNAL_DREAM"
  }));
  if (allEntries.length === 0) return null;

  const label = chapterHeaderLabel(chapter);

  return (
    <View style={styles.chapterSection}>
      <Text style={styles.chapterLabel}>{label}</Text>
      {allEntries.map(({ entry, isDream }) => (
        <EntryCard key={entry.id} entry={entry} isDream={isDream} dayTags={dayTags} />
      ))}
    </View>
  );
}

export type JournalDayListProps = {
  loading: boolean;
  error: string | null;
  /** 오류 상태에서만 제공하는 선택적인 재조회 동작. */
  onRetry?: () => void;
  hasAny: boolean;
  chapters: JournalChapter[];
  topDreams: JournalEntry[];
  /** 빈 목록 문구 */
  emptyText: string;
  /** 빈 목록 보조 힌트 (선택) */
  emptyHint?: string;
  /** 조회로 확인된 빈 상태에서 제공하는 추가 조작. 표시 조건은 호출자가 확정한다. */
  emptyAction?: ReactNode;
  /** center 영역 paddingVertical — 탭/스택 레이아웃 차이 보정 */
  centerPaddingVertical?: number;
  /** 이 목록이 속한 일자의 태그 — 엔트리 상세로 넘겨 "일자 태그" 행으로 보여준다 */
  dayTags?: DisplayTag[];
};

/**
 * DAILY API 결과의 로딩·오류·빈 상태·챕터/엔트리 목록.
 * TodayScreen 공통 렌더 축.
 */
export function JournalDayList({
  loading,
  error,
  onRetry,
  hasAny,
  chapters,
  topDreams,
  emptyText,
  emptyHint,
  emptyAction,
  centerPaddingVertical = 48,
  dayTags
}: JournalDayListProps) {
  if (loading && !hasAny) {
    return (
      <View style={[styles.center, { paddingVertical: centerPaddingVertical }]}>
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  const failure = error != null ? (
    <View style={hasAny ? styles.content : [styles.center, { paddingVertical: centerPaddingVertical }]}>
      <Text style={styles.errorText}>{error}</Text>
      {hasAny && <Text style={styles.errorText}>이전에 불러온 이 날의 기록을 표시합니다.</Text>}
      {onRetry && (
        <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retryButton}>
          <Text style={styles.retryButtonText}>다시 시도</Text>
        </Pressable>
      )}
    </View>
  ) : null;

  if (!hasAny && failure) return failure;

  if (!hasAny) {
    return (
      <View style={[styles.center, { paddingVertical: centerPaddingVertical }]}>
        <Text style={styles.emptyText}>{emptyText}</Text>
        {emptyHint != null && <Text style={styles.emptyHint}>{emptyHint}</Text>}
        {emptyAction}
      </View>
    );
  }

  return (
    <View style={styles.content}>
      {failure}
      {chapters.map((ch) => (
        <ChapterSection key={ch.id} chapter={ch} dayTags={dayTags} />
      ))}
      {topDreams.map((e) => (
        <EntryCard key={e.id} entry={e} isDream dayTags={dayTags} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8 },
  errorText: { color: "#C0392B", fontSize: 14 },
  retryButton: { paddingHorizontal: 12, paddingVertical: 7 },
  retryButtonText: { color: colors.accent, fontSize: 13, fontWeight: "700" },
  emptyText: { color: colors.secondaryText, fontSize: 16, fontWeight: "600" },
  emptyHint: { color: colors.muted, fontSize: 13 },
  content: { gap: 16 },
  chapterSection: { gap: 8 },
  chapterLabel: {
    color: colors.secondaryText,
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.3
  },
  entryCard: {
    backgroundColor: colors.surface,
    borderRadius: 10,
    padding: 14,
    gap: 4,
    borderLeftWidth: 3,
    borderLeftColor: colors.border
  },
  entryCardDream: {
    backgroundColor: "#F5EEF8",
    borderLeftColor: "#8E44AD"
  },
  entryTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "700"
  },
  entryTitleDream: { color: "#5B2C6F" },
  entryContent: {
    color: colors.secondaryText,
    fontSize: 14,
    lineHeight: 20
  },
  entryContentDream: { color: "#6C3483" },
  entryMore: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: "600",
    marginTop: 2
  },
  entryMoreDream: { color: "#8E44AD" },
  entryTags: { marginTop: 6 }
});
