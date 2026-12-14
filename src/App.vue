<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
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
import { useMarketplace } from './composables/useMarketplace'
import { loadCatalog, restoreApiSession, sessionStatus } from './composables/apiState'
import { SIDEBAR_NAV } from './data/navigation'
import { safeRedirect } from './router/paths'

const store = useMarketplace()
const router = useRouter()
const { role, currentPage, modal, mobileMenuOpen, pendingApplications, openReports, pendingOrders } = store

const sidebarItems = computed(() => (role.value === 'Buyer' ? [] : SIDEBAR_NAV[role.value]))
const sidebarCounts = computed<Partial<Record<Page, number>>>(() =>
  role.value === 'Admin'
    ? { vendors: pendingApplications.value, reports: openReports.value }
    : { orders: pendingOrders.value },
)
const activePage = computed(() => currentPage.value as Page)
onMounted(() => {
  if (store.apiEnabled) {
    void loadCatalog()
    void restoreApiSession()
  }
})

async function retrySession() {
  await restoreApiSession()
  const route = router.currentRoute.value
  if (store.isSignedIn.value && ['login', 'register', 'forgot-password'].includes(route.meta.page)) {
    await router.replace(safeRedirect(route.query.redirect))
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
