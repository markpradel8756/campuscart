<script setup lang="ts">
import { computed, onMounted } from 'vue'
import type { Order, SafetyReport } from '../types'
import AppIcon from '../components/AppIcon.vue'
import StatCard from '../components/StatCard.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useMarketplace } from '../composables/useMarketplace'
import { IMAGE_FALLBACK, money, onImageError } from '../data/constants'

const store = useMarketplace()
const {
  role,
  products,
  orders,
  reports,
  safetyReports,
  openSafetyReports,
  vendors,
  approvedVendors,
  adminDataStatus,
  storeReviews,
  pendingOrders,
  completedOrders,
  lowStockProducts,
  pendingApplications,
  openReports,
  myProducts,
  storeOrders,
  currentAccount,
  isCurrentSellerSuspended,
  currentSellerSuspension,
  storeName,
  accounts,
} = store

onMounted(() => {
  if (role.value === 'Admin') void store.loadAdminData(true)
  else if (role.value === 'Seller') void store.loadSellerData()
})

const approvedCount = computed(() => approvedVendors.value.length)

const recentOrders = computed(() => storeOrders.value.slice(0, 4))
const storeTotal = (id: string) => {
  const o = orders.value.find((x) => x.id === id)
  return o ? o.items.filter((i) => i.product.store === storeName.value).reduce((s, i) => s + i.qty * i.product.price, 0) : 0
}
const firstName = computed(() => currentAccount.value?.name.split(' ')[0] ?? 'there')
const averageRating = computed(() => {
  if (!storeReviews.value.length) return ''
  const avg = storeReviews.value.reduce((s, r) => s + r.rating, 0) / storeReviews.value.length
  return avg.toFixed(1)
})
const pendingVendors = computed(() => vendors.value.filter((v) => v.status === 'Pending'))
const openReportList = computed(() => reports.value.filter((r) => r.status !== 'Resolved').slice(0, 4))
const recentSafetyReports = computed(() => safetyReports.value.slice(0, 5))

function formatSafetyTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

async function toggleSuspendFromDashboard(r: SafetyReport) {
  if (!r.sellerEmail) return
  if (store.isSellerSuspended(r.sellerEmail, r.sellerApiId)) {
    if (!window.confirm(`Reinstate selling privileges for ${r.sellerName} (${r.sellerEmail})?`)) return
    store.unsuspendSellerAccount({ email: r.sellerEmail, apiId: r.sellerApiId, name: r.sellerName })
    return
  }
  if (!window.confirm(`Suspend ${r.sellerName} (${r.sellerEmail}) from selling due to a safety policy violation?`)) return
  await store.suspendSellerAccount({
    email: r.sellerEmail,
    apiId: r.sellerApiId,
    accountId: r.sellerAccountId,
    name: r.sellerName,
    reason: r.reason,
    report: r,
  })
}

const confirmSellerOrder = (o: Order) =>
  store.setOrderStatus(o, 'Confirmed', `Order ${o.id} confirmed. The buyer will be notified.`)
const markSellerReady = (o: Order) =>
  store.setOrderStatus(o, 'Ready for Pickup', `Order ${o.id} is ready for pickup.`)
const openSellerHandoverConfirm = (o: Order) =>
  store.openModal('order-confirm', { order: o, orderAction: 'seller-handover' })
</script>

<template>
  <div v-if="role === 'Seller'">
    <header class="page-head">
      <span class="eyebrow">Your little business, growing</span>
      <h1>Welcome back, {{ firstName }}.</h1>
      <p>Here’s how your campus store is doing today.</p>
    </header>

    <div v-if="isCurrentSellerSuspended" class="safety-warning-box" role="alert" style="margin-bottom: 18px">
      <div class="safety-warning-head">
        <AppIcon name="alert" :size="18" />
        <strong>Selling privileges suspended</strong>
      </div>
      <p>
        {{ currentSellerSuspension?.reason || 'Your selling privileges have been suspended by an administrator due to a safety policy violation.' }}
        Creating or editing listings is disabled until an administrator reinstates your store.
      </p>
    </div>

    <div class="stat-grid">
      <StatCard label="Total products" :value="myProducts.length" icon="box" :hint="storeName" />
      <StatCard label="Pending orders" :value="pendingOrders" icon="clock" tone="yellow" />
      <StatCard label="Completed orders" :value="completedOrders" icon="check-circle" />
      <StatCard v-if="averageRating" label="Store rating" :value="averageRating" suffix="/ 5" icon="star" tone="yellow" />
      <StatCard v-else label="Store rating" value="New" icon="star" tone="yellow" hint="Ratings appear after reviews" />
    </div>

    <div class="dash-grid">
      <section class="panel" aria-labelledby="recent-title">
        <div class="panel-head">
          <h2 id="recent-title" class="panel-title">Recent orders</h2>
          <button type="button" class="link-btn" @click="store.navigate('orders')">View all <AppIcon name="arrow-right" :size="13" /></button>
        </div>
        <div v-for="o in recentOrders" :key="o.id" class="mini-row mini-row-order">
          <img :src="o.items[0].product.image || IMAGE_FALLBACK" :alt="o.items[0].product.name" @error="onImageError" />
          <div class="grow">
            <strong>{{ o.items[0].product.name }}<template v-if="o.items.length > 1"> +{{ o.items.length - 1 }} more</template></strong>
            <small>{{ o.id }} · {{ money(storeTotal(o.id)) }}</small>
          </div>
          <div class="mini-row-actions">
            <StatusBadge :status="o.status" />
            <button
              v-if="o.status === 'Pending'"
              type="button"
              class="btn btn-primary btn-sm"
              @click="confirmSellerOrder(o)"
            >
              <AppIcon name="check" :size="13" /> Confirm order
            </button>
            <button
              v-else-if="o.status === 'Confirmed'"
              type="button"
              class="btn btn-primary btn-sm"
              @click="markSellerReady(o)"
            >
              <AppIcon name="package" :size="13" /> Mark ready
            </button>
            <button
              v-else-if="o.status === 'Ready for Pickup' || o.status === 'Completed'"
              type="button"
              class="btn btn-sm"
              :class="o.sellerConfirmed ? 'btn-secondary' : 'btn-primary'"
              :disabled="o.sellerConfirmed"
              @click="openSellerHandoverConfirm(o)"
            >
              <AppIcon :name="o.sellerConfirmed ? 'check-circle' : 'check'" :size="13" />
              {{ o.sellerConfirmed ? 'Confirmed' : 'Confirm handover' }}
            </button>
          </div>
        </div>
        <p v-if="!recentOrders.length" class="mini-empty">No orders for your store yet.</p>
      </section>

      <section class="panel" aria-labelledby="low-title">
        <div class="panel-head">
          <h2 id="low-title" class="panel-title">Running a little low</h2>
          <span class="badge badge-yellow">{{ lowStockProducts.length }}</span>
        </div>
        <div v-for="p in lowStockProducts" :key="p.id" class="mini-row">
          <img :src="p.image || IMAGE_FALLBACK" :alt="p.name" @error="onImageError" />
          <div class="grow">
            <strong>{{ p.name }}</strong>
            <small>{{ p.stock === 0 ? 'Out of stock' : `${p.stock} left` }}</small>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" @click="store.openModal('product-editor', { product: p })">Update stock</button>
        </div>
        <p v-if="!myProducts.length" class="mini-empty">
          You haven’t listed anything yet.
          <button type="button" class="link-btn" @click="store.openModal('product-editor')">Add your first product</button>
        </p>
        <p v-else-if="!lowStockProducts.length" class="mini-empty">Everything is well stocked.</p>
      </section>
    </div>
  </div>

  <div v-else>
    <header class="page-head page-head-row">
      <div>
        <span class="eyebrow">A thriving campus community</span>
        <h1>Marketplace overview</h1>
        <p>Here’s what’s happening across CampusCart.</p>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="adminDataStatus === 'loading'" @click="store.loadAdminData(true)">
        <AppIcon name="refresh" :size="14" /> {{ adminDataStatus === 'loading' ? 'Refreshing…' : 'Refresh' }}
      </button>
    </header>

    <div class="stat-grid six">
      <StatCard label="Total users" :value="accounts.length.toLocaleString('en-PH')" icon="users" />
      <StatCard label="Approved vendors" :value="approvedCount" icon="store" />
      <StatCard label="Pending applications" :value="pendingApplications" icon="clock" tone="yellow" />
      <StatCard label="Active products" :value="products.length" icon="box" />
      <StatCard label="Safety reports" :value="openSafetyReports" icon="alert" tone="yellow" :hint="`${openReports} user report${openReports === 1 ? '' : 's'}`" />
      <StatCard label="Total orders" :value="orders.length" icon="package" />
    </div>

    <div class="dash-grid">
      <section class="panel" aria-labelledby="attention-title">
        <div class="panel-head">
          <h2 id="attention-title" class="panel-title">Needs your attention</h2>
        </div>
        <div class="attention-item">
          <span class="attention-icon safety-attention-icon"><AppIcon name="alert" :size="17" /></span>
          <div class="grow">
            <strong>{{ openSafetyReports }} safety violation report{{ openSafetyReports === 1 ? '' : 's' }}</strong>
            <small>Auto-logged blocked listings for drugs, alcohol, vapes, weapons, or hazards.</small>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" @click="store.navigate('safety')">Review safety reports</button>
        </div>
        <div class="attention-item">
          <span class="attention-icon"><AppIcon name="store" :size="17" /></span>
          <div class="grow">
            <strong>{{ pendingApplications }} vendor application{{ pendingApplications === 1 ? '' : 's' }} waiting</strong>
            <small>{{ pendingVendors.map((v) => v.name).join(' · ') || 'All caught up' }}</small>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" @click="store.navigate('vendors')">Review vendor applications</button>
        </div>
        <div class="attention-item">
          <span class="attention-icon"><AppIcon name="flag" :size="17" /></span>
          <div class="grow">
            <strong>{{ openReports }} open product report{{ openReports === 1 ? '' : 's' }}</strong>
            <small>Help keep our campus marketplace safe and trustworthy.</small>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" @click="store.navigate('reports')">Open reports</button>
        </div>
      </section>

      <section class="panel" aria-labelledby="reports-title">
        <div class="panel-head">
          <h2 id="reports-title" class="panel-title">Report summaries</h2>
          <button type="button" class="link-btn" @click="store.navigate('reports')">View all <AppIcon name="arrow-right" :size="13" /></button>
        </div>
        <div v-for="r in openReportList" :key="r.id" class="mini-row">
          <span class="attention-icon"><AppIcon name="flag" :size="16" /></span>
          <div class="grow">
            <strong>{{ r.name }}</strong>
            <small>{{ r.reason }}</small>
          </div>
          <StatusBadge :status="r.status" />
        </div>
        <p v-if="!openReportList.length" class="mini-empty">No open reports. Nice work.</p>
      </section>
    </div>

    <section class="panel dash-safety-panel" aria-labelledby="safety-reports-title">
      <div class="panel-head">
        <div>
          <h2 id="safety-reports-title" class="panel-title">
            Safety Reports
            <span v-if="openSafetyReports" class="badge badge-red" style="margin-left: 6px">{{ openSafetyReports }} open</span>
          </h2>
          <small class="muted">Live feed of blocked prohibited listing attempts (updates automatically).</small>
        </div>
        <button type="button" class="link-btn" @click="store.navigate('safety')">
          Manage all <AppIcon name="arrow-right" :size="13" />
        </button>
      </div>

      <div v-if="recentSafetyReports.length" class="dash-safety-list">
        <article v-for="r in recentSafetyReports" :key="r.id" class="dash-safety-row">
          <div class="dash-safety-main">
            <div class="dash-safety-top">
              <strong>{{ r.productName }}</strong>
              <span class="badge badge-gray">{{ r.action === 'edit' ? 'Edit' : 'Create' }}</span>
              <StatusBadge v-if="store.isSellerSuspended(r.sellerEmail, r.sellerApiId)" status="Suspended" />
              <StatusBadge :status="r.status" />
            </div>
            <p class="dash-safety-seller">
              <strong>{{ r.sellerName }}</strong>
              <template v-if="r.sellerEmail"> · {{ r.sellerEmail }}</template>
              <template v-if="r.sellerStudentId"> · ID {{ r.sellerStudentId }}</template>
              · {{ formatSafetyTime(r.createdAt) }}
            </p>
            <div class="safety-chips">
              <span v-for="cat in r.categories" :key="cat" class="badge badge-red">{{ cat }}</span>
              <span v-for="kw in r.matchedKeywords" :key="kw" class="keyword-chip">{{ kw }}</span>
            </div>
          </div>
          <div class="dash-safety-actions">
            <button
              v-if="r.status === 'Pending'"
              type="button"
              class="btn btn-secondary btn-sm"
              @click="store.setSafetyReportStatus(r, 'Under review')"
            >
              Review
            </button>
            <button
              v-if="r.status !== 'Dismissed' && r.status !== 'Action taken'"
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
              :class="store.isSellerSuspended(r.sellerEmail, r.sellerApiId) ? 'btn-secondary' : 'btn-danger'"
              @click="toggleSuspendFromDashboard(r)"
            >
              {{ store.isSellerSuspended(r.sellerEmail, r.sellerApiId) ? 'Reinstate' : 'Suspend seller' }}
            </button>
          </div>
        </article>
      </div>
      <p v-else class="mini-empty">No safety violation reports logged yet. Campus listings are clean.</p>
    </section>
  </div>
</template>
