<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { Page } from './types'
import AppHeader from './components/AppHeader.vue'
import AppFooter from './components/AppFooter.vue'
import DashboardSidebar from './components/DashboardSidebar.vue'
import MobileNavigation from './components/MobileNavigation.vue'
import ToastNotification from './components/ToastNotification.vue'
import ReportModal from './components/modals/ReportModal.vue'
import ProductEditorModal from './components/modals/ProductEditorModal.vue'
import ReviewModal from './components/modals/ReviewModal.vue'
import SimpleModals from './components/modals/SimpleModals.vue'
import { syncLocalStateFromStorage, useMarketplace } from './composables/useMarketplace'
import {
  checkUnreadMessages,
  enforceSessionExpiry,
  hasApiToken,
  loadAdminApplications,
  loadAdminData,
  loadBuyerData,
  loadCatalog,
  loadSellerData,
  refreshAccountStatus,
  restoreApiSession,
  sessionStatus,
  syncApiStateFromStorage,
} from './composables/apiState'
import { useLiveSync } from './composables/useLiveSync'
import { SIDEBAR_NAV } from './data/navigation'
import { safeRedirect } from './router/paths'

const store = useMarketplace()
const router = useRouter()
const { role, currentPage, modal, mobileMenuOpen, pendingApplications, openReports, openSafetyReports, pendingOrders } = store

const sidebarItems = computed(() => (role.value === 'Buyer' ? [] : SIDEBAR_NAV[role.value]))
const sidebarCounts = computed<Partial<Record<Page, number>>>(() =>
  role.value === 'Admin'
    ? { vendors: pendingApplications.value, safety: openSafetyReports.value, reports: openReports.value }
    : { orders: pendingOrders.value },
)
const activePage = computed(() => currentPage.value as Page)

function onStorageEvent(event: StorageEvent) {
  syncApiStateFromStorage(event.key, event.newValue)
  syncLocalStateFromStorage(event.key)
}

watch([store.isSignedIn, store.browserAccount], ([signedIn, browserAccount]) => {
  if (signedIn || browserAccount) return
  store.closeModal()
  mobileMenuOpen.value = false
  store.filters.savedOnly = false
  const { access } = router.currentRoute.value.meta
  if (access === 'buyer' || access === 'seller' || access === 'admin') void router.replace('/')
})

async function pollLiveAppData() {
  if (!store.apiEnabled) return
  if (enforceSessionExpiry()) return
  const page = currentPage.value
  const signedInWithApi = hasApiToken.value

  // Public catalog refresh when viewing storefront/product screens
  if (page === 'marketplace' || page === 'product' || page === 'cart' || page === 'checkout') {
    void loadCatalog(true, true)
  }

  if (!signedInWithApi) return

  void checkUnreadMessages()

  // Admin workspace: keep users, seller applications, reports, products, and orders fresh silently
  if (role.value === 'Admin') {
    await Promise.allSettled([
      loadAdminData(true, true),
      loadAdminApplications(true, true),
      page === 'orders' ? loadBuyerData() : refreshAccountStatus(),
    ])
    return
  }

  // Seller workspace: keep store orders, confirmations, products, reviews, payouts, and profile fresh silently
  if (role.value === 'Seller') {
    await loadSellerData()
    return
  }

  // Buyer / Sell / Orders / Notifications / Profile: keep orders, confirmations, application status, and notifications fresh
  if (page === 'sell' || page === 'profile') {
    await refreshAccountStatus()
  } else {
    await loadBuyerData()
  }
}

// Silent background polling every 6 seconds for live orders, applications, admin queues, and catalog
useLiveSync(pollLiveAppData, 6000, {
  minFocusGapMs: 1500,
  enabled: () => store.apiEnabled,
})

onMounted(() => {
  window.addEventListener('storage', onStorageEvent)
  if (store.apiEnabled) {
    void loadCatalog()
    void restoreApiSession()
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('storage', onStorageEvent)
})

async function retrySession() {
  await restoreApiSession()
  const route = router.currentRoute.value
  if (store.isSignedIn.value && ['login', 'register', 'forgot-password'].includes(route.meta.page)) {
    const fallback = store.isAdmin.value ? '/admin' : '/'
    await router.replace(safeRedirect(route.query.redirect, fallback))
  }
}

// Lock page scroll while a modal or the mobile drawer is open.
watch(
  () => modal.name !== null || mobileMenuOpen.value,
  (locked) => (document.body.style.overflow = locked ? 'hidden' : ''),
)
</script>

<template>
  <a href="#main" class="sr-only">Skip to content</a>
  <AppHeader />
  <div v-if="sessionStatus === 'loading'" class="container notice" role="status">
    Restoring your session. This may take a moment if CampusCart is starting up.
  </div>
  <div v-else-if="sessionStatus === 'error'" class="container notice" role="alert">
    Could not restore your session.
    <button type="button" class="link-btn" @click="retrySession()">Try again</button>
  </div>

  <RouterView v-slot="{ Component, route }">
    <main id="main" class="app-main" :class="{ 'workspace-wrap': route.meta.layout === 'workspace' }">
      <div v-if="route.meta.layout === 'workspace'" class="workspace">
        <DashboardSidebar
          :items="sidebarItems"
          :active="activePage"
          :label="role === 'Admin' ? 'Admin workspace' : 'Seller workspace'"
          :counts="sidebarCounts"
          @navigate="store.navigate"
        />
        <div class="workspace-main">
          <component :is="Component" :key="route.fullPath" />
        </div>
      </div>

      <component :is="Component" v-else-if="route.meta.layout === 'full'" :key="route.path" />

      <div v-else class="page">
        <div class="container">
          <component :is="Component" :key="route.path" />
        </div>
      </div>
    </main>
  </RouterView>

  <AppFooter />
  <MobileNavigation />

  <ReportModal />
  <ProductEditorModal />
  <ReviewModal />
  <SimpleModals />
  <ToastNotification />
</template>
