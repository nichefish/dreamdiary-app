/** 웹 확인창을 호출한 실제 작업 종류. 일반 확인은 action을 생략한다. */
export interface SwalConfirmOptions {
  action?: "modify" | "delete";
}

/** Vue·React 수정·삭제 확인의 대기 시간을 한 경로에서 관리한다. */
const CHANGE_CONFIRM_DELAY_MS = 3000;

/** SweetAlert2의 공개 수명주기 훅으로 확인 버튼을 잠그고, 종료·교체 시 타이머를 정리한다. */
export function createConfirmationCountdown(getConfirmButton: () => HTMLButtonElement | null) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let ready = false;
  /** 창 종료·교체와 Promise 종료가 겹쳐도 같은 타이머를 한 번만 정리한다. */
  const cleanup = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };
  return {
    cleanup,
    hooks: {
      willOpen: () => {
        const button = getConfirmButton();
        if (!button) return;
        const originalLabel = button.textContent;
        const deadline = performance.now() + CHANGE_CONFIRM_DELAY_MS;
        button.disabled = true;
        button.textContent = "3";
        timer = setInterval(() => {
          const remaining = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
          if (remaining > 0) {
            button.textContent = String(remaining);
          } else {
            ready = true;
            button.textContent = originalLabel;
            button.disabled = false;
            cleanup();
          }
        }, 100);
      },
      allowEnterKey: () => ready,
      preConfirm: () => ready ? undefined : false,
      willClose: cleanup,
      didDestroy: cleanup,
    },
  };
}
