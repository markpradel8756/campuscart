<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { SafetyReport, SafetyReportStatus } from '../types'
import AppIcon from '../components/AppIcon.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useMarketplace } from '../composables/useMarketplace'
import { money } from '../data/constants'

const store = useMarketplace()
const { safetyReports, openSafetyReports, adminDataStatus, adminDataError } = store

const tabs: ('All' | SafetyReportStatus)[] = ['All', 'Pending', 'Under review', 'Action taken', 'Dismissed']
const activeTab = ref<'All' | SafetyReportStatus>('All')
const query = ref('')

onMounted(() => {
  void store.loadAdminData(true)
})

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  return safetyReports.value.filter((r) => {
    if (activeTab.value !== 'All' && r.status !== activeTab.value) return false
    if (!q) return true
    return (
      r.sellerName.toLowerCase().includes(q) ||
      r.sellerEmail.toLowerCase().includes(q) ||
      r.sellerStudentId.toLowerCase().includes(q) ||
      r.storeName.toLowerCase().includes(q) ||
      r.productName.toLowerCase().includes(q) ||
      r.productDescription.toLowerCase().includes(q) ||
      r.matchedKeywords.some((k) => k.toLowerCase().includes(q)) ||
      r.categories.some((c) => c.toLowerCase().includes(q))
    )
  })
})

function countFor(tab: 'All' | SafetyReportStatus): number {
  if (tab === 'All') return safetyReports.value.length
  return safetyReports.value.filter((r) => r.status === tab).length
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function sellerSuspended(r: SafetyReport): boolean {
  return store.isSellerSuspended(r.sellerEmail, r.sellerApiId)
}

async function toggleSuspend(r: SafetyReport) {
  if (!r.sellerEmail) {
    store.showToast('No seller email is linked to this report.')
    return
  }
  if (sellerSuspended(r)) {
    if (!window.confirm(`Reinstate selling privileges for ${r.sellerName} (${r.sellerEmail})?`)) return
    store.unsuspendSellerAccount({ email: r.sellerEmail, apiId: r.sellerApiId, name: r.sellerName })
    return
  }
  if (
    !window.confirm(
      `Suspend ${r.sellerName} (${r.sellerEmail}) from creating or editing listings due to a safety policy violation?`,
    )
  ) {
    return
  }
  await store.suspendSellerAccount({
    email: r.sellerEmail,
    apiId: r.sellerApiId,
    accountId: r.sellerAccountId,
    name: r.sellerName,
    reason: r.reason,
    report: r,
  })
}
</script>

<template>
  <div>
    <header class="page-head page-head-row">
      <div>
        <span class="eyebrow">Automated safety moderation</span>
        <h1>Safety reports</h1>
        <p>
          {{ openSafetyReports }} open safety violation{{ openSafetyReports === 1 ? '' : 's' }} · Blocked listing attempts appear here live.
        </p>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="adminDataStatus === 'loading'" @click="store.loadAdminData(true)">
        <AppIcon name="refresh" :size="14" /> {{ adminDataStatus === 'loading' ? 'Refreshing…' : 'Refresh' }}
      </button>
    </header>

    <p v-if="adminDataError" class="form-error" role="alert" style="margin-bottom: 14px">{{ adminDataError }}</p>

    <div class="tabs" role="tablist" aria-label="Filter safety reports by status">
      <button
        v-for="tab in tabs"
        :key="tab"
        type="button"
        role="tab"
        class="tab"
        :class="{ active: activeTab === tab }"
        :aria-selected="activeTab === tab"
        @click="activeTab = tab"
      >
        {{ tab }} <span class="tab-count">{{ countFor(tab) }}</span>
      </button>
    </div>

    <label class="search-inline">
      <span class="sr-only">Search safety reports</span>
      <AppIcon name="search" :size="16" />
      <input
        v-model="query"
        class="input"
        type="search"
        placeholder="Search by seller, email, Student ID, product, or matched keyword..."
      />
    </label>

    <div v-if="!filtered.length" class="empty-state">
      <div class="empty-icon"><AppIcon name="shield" :size="22" /></div>
      <h3>{{ safetyReports.length ? 'No matching safety reports' : 'No safety violations logged' }}</h3>
      <p>
        {{
          safetyReports.length
            ? 'Try clearing your search or switching to another status tab.'
            : 'Blocked listing attempts for drugs, alcohol, vapes/tobacco, weapons, or dangerous items will appear here automatically.'
        }}
      </p>
    </div>

    <div v-else class="card-list">
      <article v-for="r in filtered" :key="r.id" class="safety-report-card">
        <header class="safety-report-head">
          <div class="safety-report-title">
            <span class="safety-alert-icon" aria-hidden="true"><AppIcon name="alert" :size="17" /></span>
            <div>
              <h3>{{ r.productName }}</h3>
              <small>
                {{ r.action === 'edit' ? 'Blocked Edit Product' : 'Blocked Create Product' }} · {{ formatTimestamp(r.createdAt) }}
              </small>
            </div>
          </div>
          <div class="safety-report-badges">
            <StatusBadge v-if="sellerSuspended(r)" status="Suspended" />
            <StatusBadge :status="r.status" />
          </div>
        </header>

        <div class="safety-meta-grid">
          <div class="safety-meta-box">
            <small>Seller</small>
            <strong>{{ r.sellerName }}</strong>
            <span>{{ r.sellerEmail || 'Email unavailable' }}</span>
          </div>
          <div class="safety-meta-box">
            <small>Student ID &amp; Store</small>
            <strong>{{ r.sellerStudentId || 'Not provided' }}</strong>
            <span>{{ r.storeName }}</span>
          </div>
          <div class="safety-meta-box">
            <small>Attempted Listing</small>
            <strong>{{ money(r.productPrice) }} · Stock {{ r.productStock }}</strong>
            <span>{{ r.productCategory }}<template v-if="r.productCondition"> · {{ r.productCondition }}</template></span>
          </div>
        </div>

        <p v-if="r.productDescription" class="safety-desc">
          <strong>Attempted description:</strong> “{{ r.productDescription }}”
        </p>

        <div class="safety-matches">
          <div v-if="r.categories.length" class="safety-match-group">
            <small>Triggered rules</small>
            <div class="safety-chips">
              <span v-for="cat in r.categories" :key="cat" class="badge badge-red">{{ cat }}</span>
            </div>
          </div>
          <div v-if="r.matchedKeywords.length" class="safety-match-group">
            <small>Matched keywords</small>
            <div class="safety-chips">
              <span v-for="kw in r.matchedKeywords" :key="kw" class="keyword-chip">{{ kw }}</span>
            </div>
          </div>
        </div>

        <p v-if="r.reviewedAt" class="safety-reviewed-note">
          Last updated by {{ r.reviewedBy || 'Admin' }} on {{ formatTimestamp(r.reviewedAt) }}.
        </p>

        <div class="safety-actions">
          <button
            v-if="r.status === 'Pending'"
            type="button"
            class="btn btn-secondary btn-sm"
            @click="store.setSafetyReportStatus(r, 'Under review')"
          >
            <AppIcon name="eye" :size="14" /> Mark under review
          </button>
          <button
            v-if="r.status !== 'Action taken'"
            type="button"
            class="btn btn-primary btn-sm"
            @click="store.setSafetyReportStatus(r, 'Action taken')"
          >
            <AppIcon name="check" :size="14" /> Mark action taken
          </button>
          <button
            v-if="r.status !== 'Dismissed'"
            type="button"
            class="btn btn-secondary btn-sm"
            @click="store.setSafetyReportStatus(r, 'Dismissed')"
          >
            Dismiss
          </button>
          <button
            v-if="r.sellerEmail"
            type="button"
            class="btn btn-sm"
            :class="sellerSuspended(r) ? 'btn-secondary' : 'btn-danger'"
            @click="toggleSuspend(r)"
          >
            <AppIcon :name="sellerSuspended(r) ? 'check-circle' : 'alert'" :size="14" />
            {{ sellerSuspended(r) ? 'Reinstate seller' : 'Suspend seller' }}
          </button>
        </div>
      </article>
    </div>
  </div>
</template>
