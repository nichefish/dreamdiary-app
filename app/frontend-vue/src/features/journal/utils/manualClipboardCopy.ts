import { swalFire } from "@/shared/utils/swal";

/** 브라우저가 자동 복사를 제공하지 않을 때만 동일한 텍스트를 한시적으로 선택하게 한다. */
export async function showManualCopy(text: string, t: (key: string) => string): Promise<void> {
  const content = document.createElement("div");
  const hint = document.createElement("p");
  hint.textContent = t("journal.entry.copy-manual.hint");
  const plainText = document.createElement("pre");
  plainText.textContent = text;
  plainText.tabIndex = 0;
  plainText.setAttribute("aria-label", t("journal.entry.copy-manual.text"));
  Object.assign(plainText.style, {
    whiteSpace: "pre-wrap", overflowWrap: "anywhere", overflowY: "auto",
    maxHeight: "40vh", textAlign: "start", userSelect: "text",
  });
  plainText.style.setProperty("-webkit-user-select", "text");
  content.append(hint, plainText);
  await swalFire({
    /** Bootstrap 상세 모달 내부에서 열면 해당 모달의 키보드 포커스 범위 안에 둔다. */
    target: document.activeElement?.closest<HTMLElement>(".modal.show") ?? document.body,
    titleText: t("journal.entry.copy-manual.title"),
    html: content,
    confirmButtonText: t("common.close"),
    focusConfirm: false,
    returnFocus: true,
    didOpen: () => {
      plainText.focus();
      const selection = window.getSelection();
      if (!selection) return;
      const range = document.createRange();
      range.selectNodeContents(plainText);
      selection.removeAllRanges();
      selection.addRange(range);
    },
    didDestroy: () => { plainText.textContent = ""; },
  });
}

/** 사용자가 명시적으로 시작한 복사에만 클립보드 쓰기를 요청한다. */
export async function tryWriteClipboard(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
