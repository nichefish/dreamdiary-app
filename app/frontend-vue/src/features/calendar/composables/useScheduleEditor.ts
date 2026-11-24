import { computed, reactive, ref } from "vue";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { swalAlert, swalConfirm } from "@/shared/utils/swal";
import { useScheduleStore, type ScheduleDetail, type ScheduleForm } from "@/features/calendar/stores/schedule";

/** 편집 흐름이 화면의 모달·날짜 피커·조회 동작과 연결되는 계약. */
interface ScheduleEditorOptions {
  initialDate: string;
  syncEndDate: (value: string) => void;
  closeRegist: () => void;
  reloadActiveView: () => Promise<void>;
}
/** 일정 등록·수정의 상태·검증·저장을 소유하며 DOM 수명은 화면에 위임한다. */
export function useScheduleEditor(options: ScheduleEditorOptions) {
  const scheduleStore = useScheduleStore();
  const { t } = useLocaleStore();

const submitting = ref(false);

const isPrivateRegist = ref(false);

const showEndDate = ref(true);


const registForm = reactive<ScheduleForm>({
  scheduleCd: "",
  vcatnCd: "",
  title: "",
  content: "",
  bgnDt: options.initialDate,
  endDt: options.initialDate,
  privateYn: "N",
  prtcpntList: [],
});


const filteredCodeOptions = computed(() => {
  const excluded = ["HOLYDAY", "CEREMONY", "TLCMMT"];
  if (!isPrivateRegist.value) return scheduleStore.codeOptions;
  return scheduleStore.codeOptions.filter((item) => !excluded.includes(item.code));
});

const isVacationRegist = computed(() => registForm.scheduleCd === scheduleStore.bootstrap.vcatnCd);


function resetRegistForm(isPrivate: boolean, source?: ScheduleDetail) {
  isPrivateRegist.value = isPrivate;
  registForm.id = source?.id;
  registForm.scheduleCd = source?.scheduleCd ?? "";
  registForm.vcatnCd = source?.vcatnCd ?? "";
  registForm.title = source?.title ?? "";
  registForm.content = source?.content ?? "";
  registForm.bgnDt = source?.bgnDt ?? options.initialDate;
  registForm.endDt = source?.endDt ?? source?.bgnDt ?? options.initialDate;
  registForm.privateYn = isPrivate ? "Y" : source?.privateYn ?? "N";
  registForm.prtcpntList = [...(source?.prtcpntList ?? [])];
  showEndDate.value = registForm.scheduleCd !== scheduleStore.holyDayCode;
}


function addParticipant() {
  registForm.prtcpntList.push({ username: "" });
}


function removeParticipant(index: number) {
  registForm.prtcpntList.splice(index, 1);
}


function onScheduleCodeChange() {
  showEndDate.value = registForm.scheduleCd !== scheduleStore.holyDayCode;
  if (!isVacationRegist.value) registForm.vcatnCd = "";
  if (!showEndDate.value) {
    registForm.endDt = registForm.bgnDt;
    // 종료일을 프로그램으로 덮어쓴 경우 flatpickr 표시값도 동기화한다 (재표시 시 불일치 방지).
    options.syncEndDate(registForm.endDt ?? "");
  }
}


async function submitRegist() {
  if (!registForm.scheduleCd || !registForm.title || !registForm.bgnDt) {
    void swalAlert(t("schedule.validate.required"));
    return;
  }
  if (isVacationRegist.value && !registForm.vcatnCd) {
    void swalAlert(t("schedule.validate.vacation-type"));
    return;
  }
  if (showEndDate.value && registForm.endDt && registForm.endDt < registForm.bgnDt) {
    void swalAlert(t("schedule.validate.date-range"));
    return;
  }
  if (!await swalConfirm(registForm.id ? t("schedule.confirm.edit") : t("schedule.confirm.register"), { action: registForm.id ? "modify" : undefined })) return;

  submitting.value = true;
  try {
    const message = await scheduleStore.saveSchedule({
      ...registForm,
      endDt: showEndDate.value ? registForm.endDt : registForm.bgnDt,
      prtcpntList: registForm.prtcpntList.filter((item) => item.username),
    });
    options.closeRegist();
    await swalAlert(message);
    await options.reloadActiveView();
  } catch (error) {
    void swalAlert(error instanceof Error ? error.message : t("schedule.save.failure"));
  } finally {
    submitting.value = false;
  }
}
  return { submitting, isPrivateRegist, showEndDate, registForm, filteredCodeOptions, isVacationRegist, resetRegistForm, addParticipant, removeParticipant, onScheduleCodeChange, submitRegist };
}
