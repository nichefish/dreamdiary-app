import { useEffect, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { colors } from "../theme/colors";

/** 명시적인 수정 저장·삭제에 표시할 확인 문구. */
interface ChangeConfirmation {
  action: "modify" | "delete";
  title: string;
  message: string;
}

interface PendingConfirmation extends ChangeConfirmation {
  resolve: (accepted: boolean) => void;
}

interface ChangeConfirmModalProps {
  request: ChangeConfirmation | null;
  remaining: number;
  onShow: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}

/** 모바일 수정·삭제 확인의 대기·단일 결정과 화면 해제 정리를 소유한다. */
export function useChangeConfirmation() {
  const [request, setRequest] = useState<PendingConfirmation | null>(null);
  const [remaining, setRemaining] = useState(3);
  const pendingRef = useRef<PendingConfirmation | null>(null);
  const deadlineRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mountedRef = useRef(true);

  /** 대기 종료·취소·화면 해제에서 같은 타이머를 정리한다. */
  function clearTimer() {
    if (timerRef.current !== null) clearInterval(timerRef.current);
    timerRef.current = null;
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimer();
      const pending = pendingRef.current;
      pendingRef.current = null;
      deadlineRef.current = null;
      pending?.resolve(false);
    };
  }, []);

  /** 대기 중 중복 호출은 새 창을 열지 않고 취소 결과를 돌려준다. */
  function confirm(options: ChangeConfirmation): Promise<boolean> {
    if (!mountedRef.current || pendingRef.current !== null) return Promise.resolve(false);
    return new Promise((resolve) => {
      const next = { ...options, resolve };
      pendingRef.current = next;
      deadlineRef.current = null;
      setRemaining(3);
      setRequest(next);
    });
  }

  /** 표시 전·3초 전 확인과 이전 창의 지연 콜백을 차단한다. */
  function finish(accepted: boolean) {
    const pending = pendingRef.current;
    if (!pending || pending !== request) return;
    if (accepted && (deadlineRef.current === null || performance.now() < deadlineRef.current)) return;
    clearTimer();
    pendingRef.current = null;
    deadlineRef.current = null;
    setRequest(null);
    pending.resolve(accepted);
  }

  /** 실제 네이티브 창이 보인 시점부터 시간을 잰다. 지연된 tick도 경과 시간으로 계산한다. */
  function onShow() {
    if (!request || pendingRef.current !== request || deadlineRef.current !== null) return;
    const deadline = performance.now() + 3000;
    deadlineRef.current = deadline;
    timerRef.current = setInterval(() => {
      if (pendingRef.current !== request) return;
      const seconds = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
      setRemaining(seconds);
      if (seconds === 0) clearTimer();
    }, 100);
  }

  return {
    confirm,
    modalProps: { request, remaining, onShow, onConfirm: () => finish(true), onCancel: () => finish(false) },
  };
}

/** 취소는 즉시 가능하고, 실행 버튼은 3·2·1 뒤 OK로 바뀌는 네이티브 확인창. */
export function ChangeConfirmModal({ request, remaining, onShow, onConfirm, onCancel }: ChangeConfirmModalProps) {
  if (!request) return null;
  const disabled = remaining > 0;
  return (
    <Modal transparent visible animationType="none" onShow={onShow} onRequestClose={onCancel}>
      <View style={styles.overlay}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onCancel} />
        <View style={styles.card} accessibilityViewIsModal>
          <Text accessibilityRole="header" style={styles.title}>{request.title}</Text>
          <ScrollView style={styles.messageArea}><Text style={styles.message}>{request.message}</Text></ScrollView>
          <View style={styles.buttons}>
            <Pressable accessibilityRole="button" accessibilityLabel="취소" onPress={onCancel} style={styles.cancel}>
              <Text style={styles.cancelText}>취소</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={disabled ? `${remaining}초 후 확인 가능` : "OK"}
              accessibilityState={{ disabled }} disabled={disabled} onPress={onConfirm}
              style={[styles.confirm, request.action === "delete" && styles.destructive, disabled && styles.disabled]}>
              <Text style={styles.confirmText}>{disabled ? remaining : "OK"}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24, backgroundColor: "rgba(0,0,0,0.45)" },
  card: { width: "100%", maxWidth: 420, maxHeight: "85%", padding: 20, borderRadius: 16, backgroundColor: colors.background },
  title: { fontSize: 19, fontWeight: "700", color: colors.text, marginBottom: 12 },
  messageArea: { flexShrink: 1 },
  message: { fontSize: 16, lineHeight: 24, color: colors.text },
  buttons: { flexDirection: "row", justifyContent: "flex-end", gap: 12, marginTop: 20 },
  cancel: { minWidth: 72, minHeight: 48, justifyContent: "center", alignItems: "center", borderRadius: 8, backgroundColor: colors.surface },
  cancelText: { fontSize: 16, fontWeight: "600", color: colors.text },
  confirm: { minWidth: 72, minHeight: 48, justifyContent: "center", alignItems: "center", borderRadius: 8, backgroundColor: colors.accent },
  destructive: { backgroundColor: colors.danger },
  disabled: { opacity: 0.4 },
  confirmText: { fontSize: 16, fontWeight: "700", color: colors.onAccent },
});
