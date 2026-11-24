import Swal from "sweetalert2";
import { createConfirmationCountdown, type SwalConfirmOptions } from "../../../../frontend-shared/confirmationCountdown";

/**
 * 확인 다이얼로그. 사용자가 확인하면 true 반환.
 * Vue {@code shared/utils/swal.ts} 의 swalConfirm 과 동일.
 */
export async function swalConfirm(text: string, options: SwalConfirmOptions = {}): Promise<boolean> {
  const countdown = options.action ? createConfirmationCountdown(() => Swal.getConfirmButton()) : undefined;
  try {
    const result = await Swal.fire({ text, showCancelButton: true, ...countdown?.hooks });
    return result.isConfirmed === true;
  } finally {
    countdown?.cleanup();
  }
}
