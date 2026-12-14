<script setup lang="ts">
import { computed, onMounted } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useMarketplace } from '../composables/useMarketplace'
import { onImageError } from '../data/constants'

const store = useMarketplace()
const { vendors, approvedVendors, adminApplicationsStatus, adminApplicationsError, adminDataStatus } = store

function refreshAll() {
  void store.loadAdminApplications(true)
  void store.loadAdminData(true)
}

onMounted(() => {
  refreshAll()
})

const ordered = computed(() => (store.apiEnabled ? vendors.value : [...vendors.value].reverse()))
const pendingList = computed(() => ordered.value.filter((v) => v.status === 'Pending'))
const approvedList = computed(() => approvedVendors.value)
const rejectedList = computed(() => ordered.value.filter((v) => v.status === 'Rejected'))
const isRefreshing = computed(() => adminApplicationsStatus.value === 'loading' || adminDataStatus.value === 'loading')
const hasAny = computed(() => pendingList.value.length > 0 || approvedList.value.length > 0 || rejectedList.value.length > 0)
</script>

<template>
  <div>
    <header class="page-head page-head-row">
      <div>
        <span class="eyebrow">Seller applications</span>
        <h1>Vendor applications</h1>
        <p>Review campus businesses before they join the marketplace. Decisions update the applicant’s account right away.</p>
      </div>
      <button v-if="store.apiEnabled" type="button" class="btn btn-secondary btn-sm" :disabled="isRefreshing" @click="refreshAll">
        <AppIcon name="refresh" :size="14" /> {{ isRefreshing ? 'Refreshing…' : 'Refresh' }}
      </button>
    </header>

    <p v-if="adminApplicationsError" class="form-error" role="alert" style="margin-bottom: 14px">
      Could not load seller applications. {{ adminApplicationsError }}
    </p>

    <div v-if="isRefreshing && !hasAny" class="empty-state">
      <h3>Loading applications…</h3>
      <p>Fetching seller applications and approved stores from the server.</p>
    </div>

    <div v-else class="vendor-sections">
      <!-- Pending section -->
      <section class="vendor-section" aria-labelledby="pending-vendors-title">
        <div class="vendor-section-head">
          <h2 id="pending-vendors-title">Pending applications</h2>
          <span class="badge badge-yellow">{{ pendingList.length }}</span>
        </div>

        <div v-if="!pendingList.length" class="panel vendor-section-empty">
          <AppIcon name="clock" :size="18" />
          <span>No pending applications right now. You’re all caught up.</span>
        </div>

        <div v-else class="card-list">
          <article v-for="v in pendingList" :key="`pending-${v.id}`" class="vendor-card">
            <div class="vendor-top">
              <span class="vendor-logo">
                <img v-if="v.image" :src="v.image" :alt="v.name" class="vendor-logo-img" @error="onImageError" />
                <AppIcon v-else name="store" :size="20" />
              </span>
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
            <div class="card-actions">
              <button type="button" class="btn btn-primary btn-sm" @click="store.openModal('vendor-confirm', { vendor: v, vendorAction: 'approve' })">
                <AppIcon name="check" :size="14" /> Approve vendor
              </button>
              <button type="button" class="btn btn-danger btn-sm" @click="store.openModal('vendor-confirm', { vendor: v, vendorAction: 'reject' })">
                Reject application
              </button>
            </div>
          </article>
        </div>
      </section>

      <!-- Approved section -->
      <section class="vendor-section" aria-labelledby="approved-vendors-title">
        <div class="vendor-section-head">
          <h2 id="approved-vendors-title">Approved stores</h2>
          <span class="badge">{{ approvedList.length }}</span>
        </div>

        <div v-if="!approvedList.length" class="panel vendor-section-empty">
          <AppIcon name="store" :size="18" />
          <span>No approved stores yet. Approved vendors will stay listed here.</span>
        </div>

        <div v-else class="card-list">
          <article v-for="v in approvedList" :key="`approved-${v.id}-${v.email}`" class="vendor-card">
            <div class="vendor-top">
              <span class="vendor-logo">
                <img v-if="v.image" :src="v.image" :alt="v.name" class="vendor-logo-img" @error="onImageError" />
                <AppIcon v-else name="store" :size="20" />
              </span>
              <div>
                <h3>{{ v.name }}</h3>
                <small>{{ v.type }}</small>
              </div>
              <StatusBadge status="Approved" />
            </div>
            <p class="applicant">Seller: <b>{{ v.applicant || 'Campus business' }}</b><template v-if="v.email"> · {{ v.email }}</template></p>
            <p v-if="v.description" class="applicant">{{ v.description }}</p>
            <div class="facts">
              <div><small>Permit</small><span>{{ v.permit }}</span></div>
              <div><small>Sells</small><span>{{ v.category }}</span></div>
              <div><small>Location</small><span>{{ v.location }}</span></div>
            </div>
          </article>
        </div>
      </section>

      <!-- Rejected section -->
      <section v-if="rejectedList.length" class="vendor-section" aria-labelledby="rejected-vendors-title">
        <div class="vendor-section-head">
          <h2 id="rejected-vendors-title">Rejected applications</h2>
          <span class="badge badge-red">{{ rejectedList.length }}</span>
        </div>

        <div class="card-list">
          <article v-for="v in rejectedList" :key="`rejected-${v.id}`" class="vendor-card">
            <div class="vendor-top">
              <span class="vendor-logo">
                <img v-if="v.image" :src="v.image" :alt="v.name" class="vendor-logo-img" @error="onImageError" />
                <AppIcon v-else name="store" :size="20" />
              </span>
              <div>
                <h3>{{ v.name }}</h3>
                <small>{{ v.type }}</small>
              </div>
              <StatusBadge status="Rejected" />
            </div>
            <p class="applicant">Applicant: <b>{{ v.applicant || 'Campus business' }}</b><template v-if="v.email"> · {{ v.email }}</template></p>
            <p v-if="v.description" class="applicant">{{ v.description }}</p>
            <div class="facts">
              <div><small>Permit</small><span>{{ v.permit }}</span></div>
              <div><small>Sells</small><span>{{ v.category }}</span></div>
              <div><small>Location</small><span>{{ v.location }}</span></div>
            </div>
          </article>
        </div>
      </section>
    </div>
  </div>
</template>
