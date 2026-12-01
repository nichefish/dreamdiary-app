<template>
  <!--begin::계정 신청 승인관리-->
  <div class="user-signup-approval-vue">

    <!--begin::로딩-->
    <div v-if="store.loading" class="d-flex justify-content-center py-10">
      <span class="spinner-border text-primary" role="status"></span>
    </div>
    <!--end::로딩-->

    <template v-else>
      <div v-if="store.listError" class="alert alert-danger mb-5 py-3 fs-7">{{ store.listError }}</div>
      <!--begin::승인 대기 목록-->
      <div class="card post mb-5">
        <div class="card-header">
          <h3 class="card-title">{{ t('user.signup.approval.pending.title') }}</h3>
        </div>
        <div class="card-body">
          <table class="table align-middle table-row-dashed fs-small gy-3 table-fixed mb-0">
            <thead>
              <tr class="text-start fw-bolder fs-7 text-uppercase gs-0 text-muted">
                <th class="text-center w-10">{{ t('user.signup.approval.col.id') }}</th>
                <th class="text-center w-25">{{ t('user.signup.approval.col.name-username') }}</th>
                <th class="text-center w-25">{{ t('user.admin.list.col.email') }}</th>
                <th class="text-center w-15">{{ t('user.list.column.requested-at') }}</th>
                <th class="text-center w-25">{{ t('user.list.column.action') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="!store.listError && !store.pendingList.length">
                <td colspan="5" class="text-center text-muted py-6 fs-7">{{ t('user.signup.approval.pending.empty') }}</td>
              </tr>
              <tr v-for="req in store.pendingList" :key="'p-' + req.id">
                <td class="text-center">{{ req.id }}</td>
                <td class="text-start">{{ req.nickname || '-' }} ({{ req.username || '-' }})</td>
                <td class="text-start">{{ req.email || '-' }}</td>
                <td class="text-center">{{ req.createdAt || '-' }}</td>
                <td class="text-center">
                  <button type="button" class="btn btn-sm btn-primary me-2" @click="store.approve(req.id)">{{ t('user.list.action.approve') }}</button>
                  <button type="button" class="btn btn-sm btn-light-danger" @click="store.reject(req.id)">{{ t('user.list.action.reject') }}</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <!--end::승인 대기 목록-->

      <!--begin::최근 신청 목록-->
      <div class="card post">
        <div class="card-header">
          <h3 class="card-title">{{ t('user.signup.approval.recent.title') }}</h3>
        </div>
        <div class="card-body">
          <table class="table align-middle table-row-dashed fs-small gy-3 table-fixed mb-0">
            <thead>
              <tr class="text-start fw-bolder fs-7 text-uppercase gs-0 text-muted">
                <th class="text-center w-10">{{ t('user.signup.approval.col.id') }}</th>
                <th class="text-center w-25">{{ t('user.signup.approval.col.name-username') }}</th>
                <th class="text-center w-25">{{ t('user.admin.list.col.email') }}</th>
                <th class="text-center w-15">{{ t('user.list.column.requested-at') }}</th>
                <th class="text-center w-25">{{ t('common.status') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="!store.listError && !store.recentList.length">
                <td colspan="5" class="text-center text-muted py-6 fs-7">{{ t('user.signup.approval.recent.empty') }}</td>
              </tr>
              <tr v-for="req in store.recentList" :key="'r-' + req.id">
                <td class="text-center">{{ req.id }}</td>
                <td class="text-start">{{ req.nickname || '-' }} ({{ req.username || '-' }})</td>
                <td class="text-start">{{ req.email || '-' }}</td>
                <td class="text-center">{{ req.createdAt || '-' }}</td>
                <td class="text-center">
                  <span :class="statusBadge(req.status)">{{ req.status || '-' }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <!--end::최근 신청 목록-->
    </template>

  </div>
  <!--end::계정 신청 승인관리-->
</template>

<script setup lang="ts">
import { useLocaleStore } from "@/shared/i18n/stores/locale";
import { onMounted } from "vue";
import { useUserSignupStore } from "@/features/user/stores/userSignup";

const store = useUserSignupStore();
const { t } = useLocaleStore();

onMounted(() => {
  void store.ensureApprovalList();
});

/** 상태별 뱃지 CSS 클래스 */
function statusBadge(status: string): string {
  if (status === "APPROVED") return "badge badge-light-success";
  if (status === "REJECTED") return "badge badge-light-danger";
  return "badge badge-light-warning";
}
</script>
