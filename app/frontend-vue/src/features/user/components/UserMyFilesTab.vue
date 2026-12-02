<template>
  <section class="personal-files" :aria-busy="uploading || loading">
    <p class="text-muted mb-3">{{ t("personal-files.description") }}</p>
    <div v-if="listing" class="small text-muted mb-4">
      {{ t("personal-files.folder") }}: <code>{{ listing.folder }}</code>
      <span v-if="listing.maxRequestBytes > 0" class="ms-3">{{ t("personal-files.limit") }}: {{ formatSize(listing.maxRequestBytes) }}</span>
    </div>
    <form class="d-flex gap-2 flex-wrap align-items-center mb-4" @submit.prevent="upload">
      <input ref="picker" type="file" class="form-control form-control-sm personal-files-picker" :disabled="uploading"
        :aria-label="t('personal-files.choose')" @change="choose" />
      <button class="btn btn-sm btn-primary" type="submit" :disabled="!selected || uploading || !listing">
        <span v-if="uploading" class="spinner-border spinner-border-sm me-2"></span>{{ t("personal-files.upload") }}
      </button>
      <button class="btn btn-sm btn-light-primary" type="button" :disabled="loading || uploading" @click="reload">
        {{ t("personal-files.refresh") }}
      </button>
    </form>
    <div v-if="uploading" class="mb-4" role="status">
      <progress class="w-100" max="100" :value="progress"></progress>
      <span>{{ progress }}% · {{ t("personal-files.uploading") }}</span>
    </div>
    <div v-if="notice" class="alert alert-success" role="status">{{ notice }}</div>
    <div v-if="failure || uploadUncertain" class="alert" :class="failure ? 'alert-danger' : 'alert-warning'" role="alert">
      <div v-if="uploadUncertain">{{ t("personal-files.upload.uncertain") }}</div>
      <div v-if="failure">{{ failure }}</div>
      <button type="button" class="btn btn-sm btn-light ms-2" :disabled="loading || uploading" @click="reload">{{ t("personal-files.refresh") }}</button>
    </div>
    <div v-if="loading" class="text-muted mb-3" role="status">{{ t("common.loading") }}</div>
    <div v-if="listing" class="table-responsive">
      <table class="table align-middle gy-3">
        <caption class="visually-hidden">{{ t("user.my.tab.files") }}</caption>
        <thead><tr><th>{{ t("personal-files.name") }}</th><th>{{ t("personal-files.size") }}</th><th>{{ t("personal-files.modified") }}</th><th></th></tr></thead>
        <tbody>
          <tr v-for="file in listing.files" :key="file.name" class="personal-file-row">
            <th scope="row" class="personal-files-name fw-normal">{{ file.name }}</th>
            <td class="text-nowrap"><span class="personal-files-mobile-label">{{ t("personal-files.size") }}: </span>{{ formatSize(file.size) }}</td>
            <td class="text-nowrap"><span class="personal-files-mobile-label">{{ t("personal-files.modified") }}: </span>{{ new Date(file.modifiedAt).toLocaleString() }}</td>
            <td><a class="btn btn-sm btn-light-primary text-nowrap" :href="downloadUrl(file.name)">{{ t("personal-files.download") }}</a></td>
          </tr>
          <tr v-if="!listing.files.length && !failure && !uploadUncertain && !loading"><td colspan="4" class="text-muted">{{ t("personal-files.empty") }}</td></tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue";
import axios from "axios";
import { useAuthStore } from "@/shared/auth/stores/auth";
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { apiGet, apiPost, unwrapObj } from "@/shared/api/client";
import { isAuthExpiredError } from "@/shared/utils/authError";
import { getAjaxResponseMessage, swalRequestError } from "@/shared/utils/swal";

interface PersonalFile { name: string; size: number; modifiedAt: string }
interface Listing { folder: string; maxRequestBytes: number; files: PersonalFile[] }
const auth = useAuthStore();
const { t } = useLocaleStore();
const listing = ref<Listing | null>(null), selected = ref<File | null>(null);
const picker = ref<HTMLInputElement | null>(null);
const loading = ref(false), uploading = ref(false), progress = ref(0);
const failure = ref(""), notice = ref("");
/** 이전 업로드의 결과는 그 뒤 시작해 성공한 목록 조회로만 확인한다. */
const uploadUncertain = ref(false);
let generation = 0, listSequence = 0, uncertainAfterSequence = 0;
let controller = new AbortController();

/** 소유자를 URL에 넘기지 않고 같은 출처의 인증 쿠키로 다운로드한다. */
function downloadUrl(name: string): string { return `/api/my/files/download?name=${encodeURIComponent(name)}`; }
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}
function choose(event: Event) {
  selected.value = (event.target as HTMLInputElement).files?.[0] ?? null;
  failure.value = ""; notice.value = "";
}
function isCurrent(owner: number): boolean { return owner === generation && auth.isAuthenticated; }
function report(error: unknown, key: string) {
  if (isAuthExpiredError(error) || axios.isCancel(error)) return;
  failure.value = getAjaxResponseMessage(error) ?? t(key);
  void swalRequestError(error, t(key));
}

/** 현재 방문·사용자의 최신 조회만 반영한다. 오류는 직전 정상 목록을 유지한다. */
async function reload() {
  if (!auth.isAuthenticated) return;
  const owner = generation, sequence = ++listSequence;
  loading.value = true; failure.value = "";
  try {
    const result = unwrapObj(await apiGet<Listing>("/api/my/files", { signal: controller.signal }), t("personal-files.list.failure"));
    if (isCurrent(owner) && sequence === listSequence) {
      listing.value = result;
      if (sequence > uncertainAfterSequence) uploadUncertain.value = false;
    }
  } catch (error) { if (isCurrent(owner) && sequence === listSequence) report(error, "personal-files.list.failure"); }
  finally { if (isCurrent(owner) && sequence === listSequence) loading.value = false; }
}

/** 응답 유실 시 자동 재전송하지 않으며 목록 조회만으로 등록 여부를 확인한다. */
async function upload() {
  if (uploading.value || !selected.value || !listing.value || !auth.isAuthenticated) return;
  const file = selected.value;
  if (listing.value.maxRequestBytes > 0 && file.size >= listing.value.maxRequestBytes) {
    failure.value = t("personal-files.size.exceeded"); return;
  }
  const owner = generation;
  uploading.value = true; progress.value = 0; notice.value = ""; failure.value = "";
  const form = new FormData(); form.append("file", file);
  try {
    unwrapObj(await apiPost("/api/my/files", form, {
      signal: controller.signal, timeout: 0, headers: { "X-Requested-With": "XMLHttpRequest" },
      onUploadProgress(event) { if (isCurrent(owner) && event.total) progress.value = Math.min(100, Math.round(event.loaded / event.total * 100)); },
    }), t("personal-files.upload.failure"));
    if (!isCurrent(owner)) return;
    selected.value = null; if (picker.value) picker.value.value = "";
    notice.value = t("personal-files.upload.success");
    await reload();
  } catch (error) {
    if (!isCurrent(owner) || axios.isCancel(error) || isAuthExpiredError(error)) return;
    if (axios.isAxiosError(error) && !error.response) {
      // 서버가 파일을 게시했을 수 있으므로 사용자가 목록을 확인한 뒤 파일을 다시 고르게 한다.
      selected.value = null; if (picker.value) picker.value.value = "";
      uncertainAfterSequence = listSequence;
      uploadUncertain.value = true;
    } else {
      report(error, "personal-files.upload.failure");
    }
  } finally { if (isCurrent(owner)) uploading.value = false; }
}

/** 계정 변경은 진행 중 요청과 선택 파일까지 폐기해 이전 계정의 목록을 새 계정에 노출하지 않는다. */
watch([() => auth.isAuthenticated, () => auth.user?.username], () => {
  generation++; controller.abort(); controller = new AbortController();
  listing.value = null; selected.value = null; if (picker.value) picker.value.value = "";
  loading.value = false; uploading.value = false; failure.value = ""; notice.value = "";
  uploadUncertain.value = false; uncertainAfterSequence = listSequence;
  if (auth.isAuthenticated) void reload();
}, { immediate: true, flush: "sync" });
onBeforeUnmount(() => { generation++; controller.abort(); });
</script>

<style scoped>
.personal-files-picker { width: min(100%, 28rem); }
.personal-files-name { min-width: 10rem; max-width: 25rem; overflow-wrap: anywhere; }
.personal-files-mobile-label { display: none; }
@media (max-width: 575px) {
  .personal-files table, .personal-files tbody { display: block; width: 100%; }
  .personal-files thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .personal-file-row {
    display: grid; grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas: "name name" "size action" "modified action";
    gap: .5rem .75rem; padding: 1rem 0; border-bottom: 1px solid var(--bs-border-color);
  }
  .personal-file-row > th, .personal-file-row > td { padding: 0; border: 0; }
  .personal-files-name { grid-area: name; min-width: 0; max-width: none; }
  .personal-file-row > td:nth-child(2) { grid-area: size; }
  .personal-file-row > td:nth-child(3) { grid-area: modified; white-space: normal !important; }
  .personal-file-row > td:last-child { grid-area: action; align-self: center; }
  .personal-file-row a { min-height: 44px; display: inline-flex; align-items: center; }
  .personal-files-mobile-label { display: inline; }
}
</style>
