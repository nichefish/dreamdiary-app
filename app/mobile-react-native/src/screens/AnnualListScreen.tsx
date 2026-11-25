import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { getJournalAnnualList, getJournalAnnualTotal } from "../api/journalAnnualApi";
import { isUnauthorizedError } from "../api/client";
import { httpLogContext } from "../utils/httpLogContext";
import type { RootStackParamList } from "../navigation/AppNavigator";
import { MENU_URL } from "../navigation/appMenu";
import { colors } from "../theme/colors";
import { displayTagsOf } from "../types/journalDay";
import type { JournalAnnual } from "../types/journalAnnual";
import { htmlToPlainText } from "../utils/journalCopy";
import { MenuScreenHeader } from "../components/navigation/AppMenu";
import { JournalTagChips } from "../components/journal/JournalTagChips";

type Props = NativeStackScreenProps<RootStackParamList, "AnnualList">;

/** 결산 제목 — 웹과 같이 제목이 없으면 `YYYY년 결산` */
export function annualTitle(annual: Pick<JournalAnnual, "title" | "yy"> | null, fallbackYy?: number): string {
  const title = annual?.title?.trim();
  if (title) return title;
  const yy = annual?.yy ?? fallbackYy;
  return yy != null ? `${yy}년 결산` : "결산";
}

/** 꿈 집계 줄 — 웹 `꿈 (N일 / M회)` */
export function dreamStatLabel(annual: Pick<JournalAnnual, "dreamDayCnt" | "dreamCnt">): string {
  return `${annual.dreamDayCnt ?? 0}일 / ${annual.dreamCnt ?? 0}회`;
}

function AnnualCard({ annual, onPress }: { annual: JournalAnnual; onPress: () => void }) {
  const preview = htmlToPlainText(annual.markdownContent || annual.content).replace(/\s+/g, " ").trim();
  const tags = displayTagsOf(annual.tag);
  const completed = annual.dreamComptYn === "Y";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="결산 상세 열기"
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.cardHead}>
        <Text style={styles.cardTitle} numberOfLines={1}>
          📅 {annualTitle(annual)}
        </Text>
        <Text style={styles.cardMore}>상세 ›</Text>
      </View>
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>꿈</Text>
        <Text style={styles.statValue}>{dreamStatLabel(annual)}</Text>
        {completed ? (
          <Text style={styles.completed} accessibilityLabel="꿈 기록을 완료했습니다.">
            🌙✓ 완료
          </Text>
        ) : null}
      </View>
      {preview ? (
        <Text style={styles.preview} numberOfLines={4}>
          {preview}
        </Text>
      ) : null}
      {tags.length > 0 ? <JournalTagChips tags={tags} variant="day" pressable={false} /> : null}
    </Pressable>
  );
}

/**
 * 저널 결산 (햄버거 메뉴 `저널 > 저널 결산`) — 웹 결산 목록(JournalAnnualList)의 읽기 부분.
 * - 총 꿈 기록: GET /api/journal/annual/total (`N일 / M회`)
 * - 연도별 결산: GET /api/journal/annuals (서버 순서), 카드를 누르면 결산 상세(AnnualDetail)
 * - 읽기 전용: 결산 등록·전체 갱신·리뷰 등록 없음.
 */
export function AnnualListScreen({ navigation }: Props) {
  const [list, setList] = useState<JournalAnnual[]>([]);
  const [total, setTotal] = useState<JournalAnnual | null>(null);
  const [totalLoading, setTotalLoading] = useState(true);
  const [totalFailed, setTotalFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);
  const totalSeqRef = useRef(0);
  const refreshSeqRef = useRef(0);

  /** 집계의 단독 재시도와 전체 갱신에서 같은 최신 조회 기준을 사용한다. */
  const loadTotal = useCallback(async () => {
    const seq = ++totalSeqRef.current;
    const isCurrent = () => seq === totalSeqRef.current;
    setTotalLoading(true);
    setTotalFailed(false);
    try {
      const aggregate = await getJournalAnnualTotal();
      if (isCurrent()) setTotal(aggregate);
    } catch (e) {
      if (!isCurrent()) return;
      const unauthorized = isUnauthorizedError(e);
      if (!unauthorized) console.warn("[AnnualListScreen] annual total load failed", httpLogContext(e));
      setTotal(null);
      setTotalFailed(!unauthorized);
    } finally {
      if (isCurrent()) setTotalLoading(false);
    }
  }, []);

  const loadList = useCallback(async (silent = false) => {
    const seq = ++seqRef.current;
    const isCurrent = () => seq === seqRef.current;
    if (!silent) setLoading(true);
    setError(null);

    try {
      const rows = await getJournalAnnualList();
      if (isCurrent()) setList(rows);
    } catch (e) {
      if (!isCurrent()) return;
      if (isUnauthorizedError(e)) setList([]);
      else console.error("[AnnualListScreen] annual list load failed", httpLogContext(e));
      setError("결산 목록을 불러오지 못했습니다.");
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, []);

  /** 전체 갱신 표시는 목록 전용 재시도와 독립적으로 두 요청의 완료를 기다린다. */
  const load = useCallback(async (silent = false) => {
    const seq = ++refreshSeqRef.current;
    await Promise.allSettled([loadList(silent), loadTotal()]);
    if (seq === refreshSeqRef.current) setRefreshing(false);
  }, [loadList, loadTotal]);

  useEffect(() => {
    void load();
    return () => { ++seqRef.current; ++totalSeqRef.current; ++refreshSeqRef.current; };
  }, [load]);

  function onRefresh() {
    setRefreshing(true);
    void load(true);
  }

  return (
    <SafeAreaView edges={["top", "left", "right", "bottom"]} style={styles.safeArea}>
      <MenuScreenHeader title="저널 결산" currentUrl={MENU_URL.JOURNAL_ANNUAL} />
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View style={styles.totalCard}>
          <Text style={styles.totalLabel}>총 꿈 기록</Text>
          {totalFailed ? (
            <View style={styles.totalError}>
              <Text style={styles.errorText}>총 꿈 기록을 불러오지 못했습니다.</Text>
              <Pressable accessibilityRole="button" onPress={() => { void loadTotal(); }} style={styles.retryButton}>
                <Text style={styles.retryText}>총계 다시 시도</Text>
              </Pressable>
            </View>
          ) : (
            <Text style={styles.totalValue}>{totalLoading ? "…" : total ? dreamStatLabel(total) : "-"}</Text>
          )}
        </View>

        {loading && !refreshing ? (
          <ActivityIndicator style={styles.loader} color={colors.accent} />
        ) : null}
        {error != null ? (
          <View style={styles.stateBox}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={() => { void loadList(); }} style={styles.retryButton}>
              <Text style={styles.retryText}>다시 시도</Text>
            </Pressable>
          </View>
        ) : !loading && list.length === 0 ? (
          <View style={styles.stateBox}>
            <Text style={styles.emptyText}>결산 데이터가 없습니다.</Text>
          </View>
        ) : null}
        {list.map((annual, index) => {
          const yy = annual.yy;
          return (
            <AnnualCard
              key={yy ?? annual.id ?? `i${index}`}
              annual={annual}
              onPress={() => {
                if (yy == null) return;
                navigation.push("AnnualDetail", { yy, title: annualTitle(annual) });
              }}
            />
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  container: { padding: 16, gap: 12, paddingBottom: 32 },
  totalCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12
  },
  totalLabel: { color: colors.secondaryText, fontSize: 14, fontWeight: "700" },
  totalValue: { color: colors.accent, fontSize: 15, fontWeight: "800" },
  totalError: { flex: 1, alignItems: "flex-start", gap: 6 },
  card: {
    backgroundColor: colors.input,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 14,
    gap: 8
  },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardTitle: { flex: 1, fontSize: 17, fontWeight: "800", color: colors.text },
  cardMore: { fontSize: 12.5, color: colors.accent, fontWeight: "600" },
  statRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  statLabel: { fontSize: 13, fontWeight: "700", color: colors.secondaryText },
  statValue: { fontSize: 13.5, fontWeight: "700", color: colors.text },
  completed: { fontSize: 12, fontWeight: "700", color: "#2F855A" },
  preview: { fontSize: 13.5, lineHeight: 20, color: colors.text },
  loader: { marginTop: 32 },
  stateBox: { alignItems: "center", gap: 10, paddingVertical: 32 },
  errorText: { color: "#C0392B", fontSize: 14, textAlign: "center" },
  emptyText: { color: colors.secondaryText, fontSize: 14 },
  retryButton: {
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 6
  },
  retryText: { color: colors.accent, fontWeight: "700" },
  pressed: { opacity: 0.7 }
});
