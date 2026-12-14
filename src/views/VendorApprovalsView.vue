<script setup lang="ts">
import { computed, onMounted } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useMarketplace } from '../composables/useMarketplace'

const store = useMarketplace()
const { vendors, adminDataStatus, adminDataError } = store
onMounted(() => {
  void store.loadAdminData(true)
})
const list = computed(() => [...vendors.value].reverse())
</script>

<template>
  <div>
    <header class="page-head page-head-row">
      <div>
        <span class="eyebrow">Seller applications</span>
        <h1>Vendor applications</h1>
        <p>Review campus businesses before they join the marketplace. Decisions update the applicant’s account right away.</p>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="adminDataStatus === 'loading'" @click="store.loadAdminData(true)">
        <AppIcon name="refresh" :size="14" /> {{ adminDataStatus === 'loading' ? 'Refreshing…' : 'Refresh' }}
      </button>
    </header>

    <p v-if="adminDataError" class="form-error" role="alert" style="margin-bottom: 14px">{{ adminDataError }}</p>

    <div v-if="adminDataStatus === 'loading' && !list.length" class="empty-state">
      <h3>Loading applications…</h3>
      <p>Fetching seller applications from the server.</p>
    </div>

    <div v-else-if="!list.length" class="empty-state">
      <div class="empty-icon"><AppIcon name="store" :size="22" /></div>
      <h3>No vendor applications yet</h3>
      <p>New seller applications will appear here for review.</p>
    </div>

    <div v-else class="card-list">
      <article v-for="v in list" :key="v.id" class="vendor-card">
        <div class="vendor-top">
          <span class="vendor-logo"><AppIcon name="store" :size="20" /></span>
          <div>
            <h3>{{ v.name }}</h3>
            <small>{{ v.type }}</small>
          </div>
          <StatusBadge :status="v.status" />
        </div>
        <p class="applicant">Applicant: <b>{{ v.applicant || 'Campus business' }}</b><template v-if="v.email"> · {{ v.email }}</template></p>
        <p v-if="v.description" class="applicant">{{ v.description }}</p>
        <div class="facts">
          <div><small>Permit</small><span>{{ v.permit }}</span></div>
          <div><small>Sells</small><span>{{ v.category }}</span></div>
          <div><small>Location</small><span>{{ v.location }}</span></div>
        </div>
        <div v-if="v.status === 'Pending'" class="card-actions">
          <button type="button" class="btn btn-primary btn-sm" @click="store.openModal('vendor-confirm', { vendor: v, vendorAction: 'approve' })">
            <AppIcon name="check" :size="14" /> Approve vendor
          </button>
          <button type="button" class="btn btn-danger btn-sm" @click="store.openModal('vendor-confirm', { vendor: v, vendorAction: 'reject' })">
            Reject application
          </button>
        </div>
      </article>
    </div>
  </div>
</template>
