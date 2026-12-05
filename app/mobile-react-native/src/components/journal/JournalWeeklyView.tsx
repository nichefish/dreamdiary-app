import type { ReactNode } from "react";
import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View
} from "react-native";
import { JournalDatePickerModal } from "./JournalDatePickerModal";
import { JournalDaySection } from "./JournalDaySection";
import { JournalPeriodTagCloudPanel } from "./JournalPeriodTagCloudPanel";
import { useJournalPeriodRefresh } from "../../hooks/useJournalPeriodRefresh";
import { JournalPeriodThreadPanel } from "./JournalPeriodThreadPanel";
import { JournalCopyShareBar } from "./JournalCopyShareBar";
import { buildEntriesCopyText, entriesOfDays } from "../../utils/journalCopy";
import type { UseSelectedJournalDateResult } from "../../hooks/useSelectedJournalDate";
import { useJournalWeek } from "../../hooks/useJournalWeek";
import { colors } from "../../theme/colors";
import { addDays, formatDateDots, getWeekStartDateStr, toDateStr } from "../../utils/date";

export type JournalWeeklyViewProps = {
  /** 날짜 이동 행 왼쪽에 표시하는 일·주·월 보기 선택 컨트롤. */
  modeSelector: ReactNode;
  /** 이 날짜가 속한 주를 보여준다 (YYYY-MM-DD). */
  selectedDate: string;
  setSelectedDate: UseSelectedJournalDateResult["setSelectedDate"];
};

/**
 * 주별(WEEKLY) 저널 조회 뷰. Today 탭 일/주 토글의 '주' 모드 본문.
 * 월요일 시작 7일 주를 단위로 이동하며, 해당 주의 저널 일자를 날짜 순서로 읽는다.
 * 기간 라벨을 누르면 달력 피커(주 모드)가 열려 먼 주로 바로 이동할 수 있다.
 */
export function JournalWeeklyView({ selectedDate, setSelectedDate, modeSelector }: JournalWeeklyViewProps) {
  const weekStartDt = getWeekStartDateStr(selectedDate);
  const [pickerVisible, setPickerVisible] = useState(false);
  const { days, loading, refreshing, error, hasAny, load, onRefresh } = useJournalWeek(weekStartDt);
  const periodRefresh = useJournalPeriodRefresh(weekStartDt, onRefresh);
  const copyEntries = !loading && error == null ? entriesOfDays(days) : [];

  const thisWeekStart = getWeekStartDateStr(toDateStr(new Date()));
  const atThisWeek = weekStartDt === thisWeekStart;
  const weekEndDt = addDays(weekStartDt, 6);
  const rangeLabel = `${formatDateDots(weekStartDt)} – ${formatDateDots(weekEndDt)}`;

  /** 같은 주를 고르면 날짜를 보존하고, 다른 주는 그 주의 월요일을 기준으로 삼는다. */
  function selectWeek(resolve: (current: string) => string) {
    setSelectedDate((previous) => {
      const current = getWeekStartDateStr(previous);
      const requested = resolve(current);
      const target = requested > thisWeekStart ? thisWeekStart : requested;
      return target === current ? previous : target;
    });
  }

  function shiftWeek(delta: number) {
    selectWeek((current) => addDays(current, delta * 7));
  }

  function goToThisWeek() {
    if (!atThisWeek) selectWeek(() => thisWeekStart);
  }

  /** 피커에서 고른 주(월요일 시작)로 이동. 이번 주 이후는 이번 주로 수렴. */
  function handlePickWeek(nextWeekStart: string) {
    const normalized = getWeekStartDateStr(nextWeekStart);
    selectWeek(() => normalized);
  }

  return (
    <View style={styles.view}>
      <View style={styles.controlsRow}>
        {modeSelector}
      <View style={styles.weekNav}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="이전 주"
          onPress={() => shiftWeek(-1)}
          style={styles.weekNavButton}
        >
          <Text style={styles.weekNavArrow}>‹</Text>
        </Pressable>

        <View style={styles.weekLabelWrap}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${rangeLabel}, 주 선택`}
            onPress={() => setPickerVisible(true)}
            hitSlop={6}
            style={styles.weekLabelButton}
          >
            <Text style={styles.weekLabel}>{formatDateDots(weekStartDt)}{"\n"}– {weekEndDt.slice(0, 4) === weekStartDt.slice(0, 4) ? formatDateDots(weekEndDt).slice(5) : formatDateDots(weekEndDt)}</Text>
            <Text style={styles.weekLabelCaret}>▾</Text>
          </Pressable>
          {!atThisWeek && (
            <Pressable accessibilityRole="button" onPress={goToThisWeek} hitSlop={6}>
              <Text style={styles.weekTodayHint}>이번 주로</Text>
            </Pressable>
          )}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="다음 주"
          disabled={atThisWeek}
          onPress={() => shiftWeek(1)}
          style={[styles.weekNavButton, atThisWeek && styles.weekNavButtonDisabled]}
        >
          <Text style={[styles.weekNavArrow, atThisWeek && styles.weekNavArrowDisabled]}>›</Text>
        </Pressable>
      </View>
      </View>
    <ScrollView
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing || periodRefresh.refreshing} onRefresh={periodRefresh.onRefresh} tintColor={colors.accent} />
      }
    >
      <JournalPeriodTagCloudPanel refreshRef={periodRefresh.tags} period={{ weekStartDt }} title="이 주의 태그" />
      <JournalPeriodThreadPanel refreshRef={periodRefresh.threads} query={{ viewType: "WEEKLY", weekStartDt }} title="이 주의 스레드" />

      {copyEntries.length > 0 && (
        <JournalCopyShareBar
          label="이 주 기록"
          buildText={() => buildEntriesCopyText(copyEntries)}
          shareTitle={`${rangeLabel} 기록`}
        />
      )}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.accent} />
        </View>
      ) : null}
      {error != null ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => { void load(); }}
            style={styles.retryButton}
          >
            <Text style={styles.retryButtonText}>다시 시도</Text>
          </Pressable>
        </View>
      ) : !loading && !hasAny ? (
        <View style={styles.center}>
          <Text style={styles.emptyText}>이번 주 기록이 없습니다.</Text>
        </View>
      ) : null}
      {hasAny ? (
        <View style={styles.weekList}>
          {days.map((day) => (
            <JournalDaySection key={day.id} day={day} />
          ))}
        </View>
      ) : null}

      <JournalDatePickerModal
        visible={pickerVisible}
        mode="week"
        value={weekStartDt}
        onSelect={handlePickWeek}
        onClose={() => setPickerVisible(false)}
      />
    </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  view: { flex: 1 },
  controlsRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingBottom: 12, gap: 8 },
  container: { flexGrow: 1, padding: 20, paddingTop: 4, gap: 16, paddingBottom: 24 },
  weekNav: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 4
  },
  weekNavButton: {
    paddingHorizontal: 4,
    paddingVertical: 6
  },
  weekNavButtonDisabled: {
    opacity: 0.3
  },
  weekNavArrow: {
    fontSize: 28,
    color: colors.accent,
    lineHeight: 32,
    fontWeight: "300"
  },
  weekNavArrowDisabled: {
    color: colors.muted
  },
  weekLabelWrap: {
    flex: 1,
    alignItems: "center",
    gap: 2
  },
  weekLabelButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4
  },
  weekLabel: {
    textAlign: "center",
    color: colors.text,
    fontSize: 12,
    fontWeight: "700"
  },
  weekLabelCaret: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: "700"
  },
  weekTodayHint: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: "600"
  },
  center: { alignItems: "center", justifyContent: "center", gap: 12, paddingVertical: 48 },
  errorText: { color: "#C0392B", fontSize: 14 },
  retryButton: { paddingHorizontal: 12, paddingVertical: 7 },
  retryButtonText: { color: colors.accent, fontSize: 13, fontWeight: "700" },
  emptyText: { color: colors.secondaryText, fontSize: 16, fontWeight: "600" },
  weekList: { gap: 20 }
});
