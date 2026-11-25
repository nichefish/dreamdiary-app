import { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../navigation/AppNavigator";
import { useAuth } from "../context/AuthContext";
import { getMonthlyJournalDays } from "../api/journalDayApi";
import { colors } from "../theme/colors";
import type { JournalDay } from "../types/journalDay";
import { chapterEntries, dayHasEntries, dreamEntriesFromDay } from "../types/journalDay";
import { isUnauthorizedError } from "../api/client";
import { httpLogContext } from "../utils/httpLogContext";
import { AppMenuButton } from "../components/navigation/AppMenu";

// ─── 통계 집계 유틸 ──────────────────────────────────────────

function currentYearMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

interface MonthStats {
  days: number;
  dreams: number;
  diaries: number;
}

type MonthStatsView =
  | { ym: string; phase: "loading"; stats?: MonthStats }
  | { ym: string; phase: "ready"; stats: MonthStats }
  | { ym: string; phase: "error"; request: number; message: string; stats?: MonthStats };

/**
 * 월별 JournalDay 목록에서 기록 일수·꿈·일기 카운트를 계산한다.
 * 일간 화면과 동일한 기준: 꿈은 journalDreamSectionList[].entries, 일기는 챕터 journalEntryList 의 contentType.
 * 서버가 DREAM 챕터를 journalChapterList 에서 빼고 꿈 섹션으로 옮기므로, 챕터에 남은 JOURNAL_DREAM 엔트리를
 * 더해도 이중 집계되지 않는다.
 * @param monthDays getMonthlyJournalDays 결과 배열
 */
function calcMonthStats(monthDays: JournalDay[]): MonthStats {
  let days = 0, dreams = 0, diaries = 0;
  for (const day of monthDays) {
    // 이 날짜에 엔트리가 하나라도 있으면 기록 일수 +1
    if (!dayHasEntries(day)) continue;
    days++;
    dreams += dreamEntriesFromDay(day).length;
    for (const ch of day.journalChapterList ?? []) {
      for (const entry of chapterEntries(ch)) {
        if (entry.contentType === "JOURNAL_DREAM") dreams++;
        else if (entry.contentType === "JOURNAL_DIARY") diaries++;
      }
    }
  }
  return { days, dreams, diaries };
}

// ─── 메인 화면 ──────────────────────────────────────────────

export function ProfileScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { user, logout, pushStatus, retryPush } = useAuth();
  const [loggingOut, setLoggingOut]     = useState(false);
  const [statsView, setStatsView] = useState<MonthStatsView>({ ym: currentYearMonth(), phase: "loading" });
  const statsRequest = useRef(0);
  const lastStats = useRef<{ ym: string; stats: MonthStats } | null>(null);
  const requestedMonth = useRef<string | null>(null);

  /** 조회 월과 표시를 함께 갱신하고, 월 경계를 넘긴 응답은 새 달의 조회로 이어 간다. */
  const loadStats = useCallback(async function load(ym = currentYearMonth()): Promise<void> {
    const request = ++statsRequest.current;
    requestedMonth.current = ym;
    if (lastStats.current?.ym !== ym) lastStats.current = null;
    const previous = lastStats.current?.stats;
    setStatsView({ ym, phase: "loading", stats: previous });
    let next: MonthStatsView;
    let unauthorized = false;
    try {
      const res = await getMonthlyJournalDays(ym);
      if (request !== statsRequest.current) return;
      next = { ym, phase: "ready", stats: calcMonthStats(res.rsltList ?? []) };
    } catch (e) {
      if (request !== statsRequest.current) return;
      unauthorized = isUnauthorizedError(e);
      if (!unauthorized) console.error("[ProfileScreen] monthly stats load failed", httpLogContext(e));
      if (unauthorized) lastStats.current = null;
      next = { ym, phase: "error", request, stats: unauthorized ? undefined : previous,
        message: e instanceof Error ? e.message : "이번 달 통계를 불러오지 못했습니다." };
    }
    const activeMonth = currentYearMonth();
    if (!unauthorized && activeMonth !== ym) return load(activeMonth);
    if (next.phase === "ready") lastStats.current = { ym, stats: next.stats };
    setStatsView(next);
  }, []);

  // 최초 진입과 탭 복귀에 조회한다. 전경 복귀는 달이 바뀐 경우에만 추가 조회한다.
  useFocusEffect(useCallback(() => {
    void loadStats();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      const ym = currentYearMonth();
      if (requestedMonth.current !== ym) void loadStats(ym);
    });
    return () => {
      statsRequest.current++;
      subscription.remove();
    };
  }, [loadStats]));

  function handleLogout() {
    Alert.alert("로그아웃", "정말 로그아웃 하시겠습니까?", [
      { text: "취소", style: "cancel" },
      {
        text: "로그아웃",
        style: "destructive",
        onPress: async () => {
          setLoggingOut(true);
          try {
            await logout();
          } catch (error) {
            Alert.alert("로그아웃 확인", error instanceof Error ? error.message : "로그아웃을 완료하지 못했습니다.");
          } finally {
            setLoggingOut(false);
          }
        }
      }
    ]);
  }

  const [year, mo] = statsView.ym.split("-");
  const monthLabel = `${year}년 ${Number(mo)}월`;

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.container}>
        {/* 헤더 */}
        <View style={styles.header}>
          {/* 웹 `내 정보` 메뉴는 사이드바 숨김(sidebarVisibleYn=N)이라 햄버거 메뉴에 없다 → 강조 없음 */}
          <View style={styles.kickerRow}>
            <AppMenuButton />
            <Text style={styles.kicker}>DreamDiary</Text>
          </View>
          <Text style={styles.title}>내 정보</Text>
        </View>

        {/* 사용자 정보 카드 */}
        {user && (
          <View style={styles.card}>
            <View style={styles.avatarCircle}>
              <Text style={styles.avatarText}>
                {user.nickname.charAt(0).toUpperCase()}
              </Text>
            </View>
            <Text style={styles.nickname}>{user.nickname}</Text>
            <Text style={styles.username}>@{user.username}</Text>
            {user.email ? (
              <Text style={styles.email}>{user.email}</Text>
            ) : null}
          </View>
        )}

        <Pressable accessibilityRole="button" onPress={() => navigation.navigate("PersonalFiles")} style={styles.statsCard}>
          <Text style={styles.statsTitle}>개인 보관함 ›</Text>
          <Text style={styles.statLabel}>서버의 내 파일을 올리고 휴대폰에 저장합니다.</Text>
        </Pressable>

        {/* 이번 달 통계 카드 */}
        <View style={styles.statsCard}>
          <Text style={styles.statsTitle}>{monthLabel} 기록</Text>
          {statsView.phase === "loading" ? (
            <ActivityIndicator color={colors.accent} style={styles.statsLoading} />
          ) : null}
          {statsView.phase === "error" && (
            <View style={styles.statsError}>
              <Text style={styles.statsErrorText}>{statsView.stats ? "통계 갱신 실패 · 이전 수치" : statsView.message}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  if (statsView.request === statsRequest.current) void loadStats();
                }}
                style={styles.statsRetryButton}
              >
                <Text style={styles.statsRetryButtonText}>다시 시도</Text>
              </Pressable>
            </View>
          )}
          {statsView.stats && (
            <View style={styles.statsRow}>
              <View style={styles.statItem}>
                <Text style={styles.statValue}>{statsView.stats.days}</Text>
                <Text style={styles.statLabel}>기록 일수</Text>
              </View>
              <View style={styles.statDivider} />
              <View style={styles.statItem}>
                <Text style={[styles.statValue, styles.statValueDream]}>{statsView.stats.dreams}</Text>
                <Text style={styles.statLabel}>꿈 기록</Text>
              </View>
              <View style={styles.statDivider} />
              <View style={styles.statItem}>
                <Text style={styles.statValue}>{statsView.stats.diaries}</Text>
                <Text style={styles.statLabel}>일기</Text>
              </View>
            </View>
          )}
        </View>

        {/* 푸시 준비 상태: 알림 규칙은 서버의 고정 정책을 따른다. */}
        <View style={styles.statsCard}>
          <Text style={styles.statsTitle}>Keep 리마인드</Text>
          <Text style={styles.statLabel}>{pushStatus.message}</Text>
          {pushStatus.displayWarning && <Text style={styles.statLabel}>{pushStatus.displayWarning}</Text>}
          {pushStatus.state === "syncing" ? <ActivityIndicator color={colors.accent} /> : null}
          {pushStatus.state === "error" || pushStatus.state === "denied" || pushStatus.displayWarning ? (
            <Pressable accessibilityRole="button" onPress={() => { void retryPush(); }} style={styles.statsRetryButton}>
              <Text style={styles.statsRetryButtonText}>수신 상태 다시 확인</Text>
            </Pressable>
          ) : null}
        </View>

        {/* 로그아웃 버튼 */}
        <Pressable
          accessibilityRole="button"
          onPress={handleLogout}
          disabled={loggingOut}
          style={[styles.logoutButton, loggingOut && styles.logoutButtonDisabled]}
        >
          {loggingOut ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Text style={styles.logoutText}>로그아웃</Text>
          )}
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

// ─── 스타일 ─────────────────────────────────────────────────

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  container: { padding: 24, gap: 20 },
  // 헤더
  header: { gap: 2, marginBottom: 4 },
  kickerRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 4 },
  kicker: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.5,
    textTransform: "uppercase"
  },
  title: { color: colors.text, fontSize: 26, fontWeight: "800" },
  // 사용자 정보 카드
  card: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 24,
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border
  },
  avatarCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8
  },
  avatarText: { color: colors.onAccent, fontSize: 28, fontWeight: "700" },
  nickname: { color: colors.text, fontSize: 20, fontWeight: "700" },
  username: { color: colors.muted, fontSize: 14 },
  email: { color: colors.secondaryText, fontSize: 13, marginTop: 2 },
  // 이번 달 통계 카드
  statsCard: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 20,
    gap: 16,
    borderWidth: 1,
    borderColor: colors.border
  },
  statsTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "700"
  },
  statsLoading: { paddingVertical: 12 },
  statsError: { alignItems: "center", gap: 8, paddingVertical: 4 },
  statsErrorText: { color: "#C0392B", fontSize: 13, textAlign: "center" },
  statsRetryButton: { paddingHorizontal: 12, paddingVertical: 7 },
  statsRetryButtonText: { color: colors.accent, fontSize: 13, fontWeight: "700" },
  statsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around"
  },
  statItem: {
    flex: 1,
    alignItems: "center",
    gap: 4
  },
  statValue: {
    color: colors.text,
    fontSize: 28,
    fontWeight: "800"
  },
  statValueDream: { color: "#8E44AD" },
  statLabel: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "600"
  },
  statDivider: {
    width: 1,
    height: 40,
    backgroundColor: colors.border
  },
  // 로그아웃 버튼
  logoutButton: {
    backgroundColor: "#C0392B",
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center"
  },
  logoutButtonDisabled: { opacity: 0.6 },
  logoutText: { color: "#fff", fontSize: 16, fontWeight: "700" }
});
