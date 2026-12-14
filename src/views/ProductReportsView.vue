<script setup lang="ts">
import { onMounted } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useMarketplace } from '../composables/useMarketplace'

const store = useMarketplace()
const { reports, adminDataStatus, adminDataError } = store
onMounted(() => {
  void store.loadAdminData(true)
})
</script>

<template>
  <div>
    <header class="page-head page-head-row">
      <div>
        <span class="eyebrow">Trust &amp; safety</span>
        <h1>Product reports</h1>
        <p>Help keep our campus marketplace safe and trustworthy.</p>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="adminDataStatus === 'loading'" @click="store.loadAdminData(true)">
        <AppIcon name="refresh" :size="14" /> {{ adminDataStatus === 'loading' ? 'Refreshing…' : 'Refresh' }}
      </button>
    </header>

    <p v-if="adminDataError" class="form-error" role="alert" style="margin-bottom: 14px">{{ adminDataError }}</p>

    <div v-if="adminDataStatus === 'loading' && !reports.length" class="empty-state">
      <h3>Loading reports…</h3>
      <p>Fetching product reports from the server.</p>
    </div>

    <div v-else-if="!reports.length" class="empty-state">
      <div class="empty-icon"><AppIcon name="flag" :size="22" /></div>
      <h3>No product reports</h3>
      <p>Submitted listing reports will appear here.</p>
    </div>

    <div v-else class="card-list">
      <article v-for="r in reports" :key="r.id" class="report-card">
        <div class="report-top">
          <div>
            <h3>{{ r.name }}</h3>
            <span class="report-reason"><AppIcon name="flag" :size="14" />{{ r.reason }}</span>
          </div>
          <StatusBadge :status="r.status" />
        </div>
        <p class="reporter">Reported by {{ r.reporter }} · Main Campus</p>
        <div v-if="r.status !== 'Resolved'" class="card-actions">
          <button v-if="r.status === 'Pending'" type="button" class="btn btn-secondary btn-sm" @click="store.setReportStatus(r, 'Under review')">
            <AppIcon name="eye" :size="14" /> Mark under review
          </button>
          <button type="button" class="btn btn-primary btn-sm" @click="store.setReportStatus(r, 'Resolved')">
            <AppIcon name="check" :size="14" /> Resolve report
          </button>
        </div>
      </article>
    </div>
  </div>
</template>
