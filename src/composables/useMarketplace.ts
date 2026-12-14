import { computed, nextTick, reactive, ref, shallowRef, watch } from 'vue'
import type { Router } from 'vue-router'
import type {
  Account,
  AppNotification,
  CartItem,
  GCashPaymentDetails,
  ModalName,
  Order,
  OrderStatus,
  Page,
  PendingIntent,
  Product,
  ProductReport,
  ReportStatus,
  Review,
  RoutePage,
  SafetyReport,
  SafetyReportStatus,
  SortOption,
  UserData,
  UserRole,
  VendorApplication,
} from '../types'
import { CAMPUSES, DEPARTMENTS, createUserData, normalizeProductImages } from '../data/constants'
import { categoryMatchesFilter, normalizeCategory, resolveServerCategoryId } from '../data/categories'
import { checkProductSafety, type ModerationResult } from '../data/moderation'
import { STORAGE_KEY, loadState, saveState } from './persistence'
import { pathFor, safeRedirect } from '../router/paths'
import { api, ApiError, apiEnabled, encodeSafetyReportReason } from '../services/api'
import {
  addLocalSafetyReport,
  adminDataError,
  adminDataStatus,
  adminApplicationsError,
  adminApplicationsStatus,
  apiApplications,
  apiCategories,
  apiMyOrders,
  apiMyProducts,
  apiNotifications,
  apiPayouts,
  apiProducts,
  apiProfile,
  apiReports,
  apiSafetyReports,
  apiStoreOrders,
  apiStoreReviews,
  apiStores,
  apiUsers,
  clearApiAccountCacheForEmail,
  clearProductOverride,
  clearRejectedApplication,
  clearSuspendedSeller,
  ensureSellerStore,
  getApiToken,
  getRejectedApplicationForEmail,
  getSafetyStatusOverlay,
  getSavedApprovedApplications,
  getSuspendedSellerRecord,
  hasApiToken,
  hasOrderOverride,
  isEmailRegisteredLocally,
  isSellerSuspendedRecord,
  isUserRemoved,
  loadAdminApplications,
  loadAdminData,
  loadBuyerData,
  loadCatalog,
  loadSellerData,
  localSafetyReports,
  mergeOrderOverrides,
  purgeApiAccountCache,
  readApiProfileCache,
  recordApprovedApplication,
  recordRejectedApplication,
  recordRemovedUser,
  recordSuspendedSeller,
  refreshAccountStatus,
  safetyReportKey,
  safetyReportsVersion,
  saveApiCollege,
  saveApiProfileCache,
  saveOrderOverride,
  savePendingStoreName,
  saveProductImages,
  saveProductOverride,
  saveSafetyReportStatus,
  setApiSession,
  unreadMessageCount,
} from './apiState'

const loaded = loadState()
const db = reactive(loaded.state)

const rawProducts = computed<Product[]>(() => {
  if (!apiEnabled || !apiProducts.value.length) return db.products
  const ids = new Set(apiProducts.value.map((p) => p.id))
  return [...apiProducts.value, ...db.products.filter((p) => !ids.has(p.id))]
})

const products = computed<Product[]>(() => {
  const allReviews = reviews.value
  if (!allReviews.length) return rawProducts.value
  return rawProducts.value.map((p) => {
    const matching = allReviews.filter(
      (r) =>
        r.productId === p.id ||
        (r.productId === undefined && r.productName && r.productName === p.name && (!r.store || r.store === p.store)),
    )
    if (!matching.length) return p
    const avg = matching.reduce((sum, r) => sum + r.rating, 0) / matching.length
    return { ...p, rating: avg.toFixed(1) }
  })
})

const accounts = computed<Account[]>(() => (apiEnabled ? apiUsers.value : db.accounts))

const vendors = computed<VendorApplication[]>(() => apiEnabled ? apiApplications.value : db.vendors)

const approvedVendors = computed<VendorApplication[]>(() => {
  const result: VendorApplication[] = []
  const seenEmails = new Set<string>()
  const seenAccountIds = new Set<string>()
  const seenStoreNames = new Set<string>()

  const pushUnique = (app: VendorApplication) => {
    const email = app.email ? normalizeEmail(app.email) : ''
    const accId = app.accountId ?? ''
    const storeKey = app.name.trim().toLowerCase()
    if (email && seenEmails.has(email)) return
    if (!email && accId && seenAccountIds.has(accId)) return
    if (!email && !accId && storeKey && seenStoreNames.has(storeKey)) return
    if (email) seenEmails.add(email)
    if (accId) seenAccountIds.add(accId)
    if (storeKey) seenStoreNames.add(storeKey)
    result.push({ ...app, status: 'Approved' })
  }

  for (const app of vendors.value) {
    if (app.status === 'Approved') pushUnique(app)
  }

  if (apiEnabled) {
    for (const saved of getSavedApprovedApplications()) {
      pushUnique(saved)
    }

    const storeByOwner = new Map(apiStores.value.map((s) => [s.ownerId, s]))
    for (const u of apiUsers.value) {
      if (u.sellerStatus !== 'approved') continue
      const owned = u.apiId ? storeByOwner.get(u.apiId) : undefined
      const email = normalizeEmail(u.email)
      if (seenEmails.has(email)) {
        const existing = result.find((item) => normalizeEmail(item.email) === email)
        if (existing && owned?.name) existing.name = owned.name
        continue
      }
      pushUnique({
        id: -(u.apiId ?? result.length + 1) - 1000,
        fromApi: true,
        accountId: u.id,
        applicant: u.name,
        email,
        name: owned?.name || u.storeName || `${u.name}’s Store`,
        type: u.storeType || 'Student-owned store',
        status: 'Approved',
        permit: 'Verified campus seller',
        campus: u.campus || 'Main Campus',
        location: u.campus || 'Main Campus',
        category: 'Campus finds',
        description: '',
        image: u.storeImageUrl,
      })
    }

    for (const s of apiStores.value) {
      if (isUserRemoved(s.ownerId, '')) continue
      const accId = s.ownerId ? `api-${s.ownerId}` : ''
      if (accId && seenAccountIds.has(accId)) continue
      if (seenStoreNames.has(s.name.trim().toLowerCase())) continue
      pushUnique({
        id: -s.id - 100_000,
        fromApi: true,
        accountId: accId || null,
        applicant: s.ownerName || 'Verified seller',
        email: '',
        name: s.name,
        type: 'Student-owned store',
        status: 'Approved',
        permit: 'Verified campus seller',
        campus: 'Main Campus',
        location: 'Main Campus',
        category: 'Campus finds',
        description: '',
      })
    }
  }

  return result
})

const reports = computed<ProductReport[]>(() => {
  if (!apiEnabled || !apiReports.value.length) return db.reports
  const ids = new Set(apiReports.value.map((r) => r.id))
  return [...apiReports.value, ...db.reports.filter((r) => !r.fromApi && !ids.has(r.id))]
})

const safetyReports = computed<SafetyReport[]>(() => {
  void safetyReportsVersion.value
  const merged: SafetyReport[] = []
  const seenIds = new Set<number>()
  const seenKeys = new Set<string>()
  const addReport = (raw: SafetyReport) => {
    const key = safetyReportKey(raw)
    if (seenIds.has(raw.id) || seenKeys.has(key)) return
    seenIds.add(raw.id)
    seenKeys.add(key)
    const overlay = getSafetyStatusOverlay(raw)
    merged.push(
      overlay
        ? {
            ...raw,
            status: overlay.status,
            reviewedAt: overlay.reviewedAt ?? raw.reviewedAt,
            reviewedBy: overlay.reviewedBy ?? raw.reviewedBy,
          }
        : raw,
    )
  }
  for (const r of apiSafetyReports.value) addReport(r)
  for (const r of localSafetyReports.value) addReport(r)
  return merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
})

function reviewDedupKey(r: Review): string {
  const prod = r.productId ? `p:${r.productId}` : `n:${r.productName.trim().toLowerCase()}`
  return `${r.orderId}|${prod}|${r.text.trim().toLowerCase()}`
}

const reviews = computed<Review[]>(() => {
  if (!apiEnabled || !apiStoreReviews.value.length) return db.reviews
  const seenIds = new Set<number>()
  const seenKeys = new Set<string>()
  const merged: Review[] = []
  for (const r of db.reviews) {
    if (seenIds.has(r.id)) continue
    seenIds.add(r.id)
    if (r.orderId) seenKeys.add(reviewDedupKey(r))
    merged.push(r)
  }
  for (const r of apiStoreReviews.value) {
    const key = reviewDedupKey(r)
    if (seenIds.has(r.id) || (r.orderId && seenKeys.has(key))) continue
    seenIds.add(r.id)
    if (r.orderId) seenKeys.add(key)
    merged.push(r)
  }
  return merged
})

const orders = computed<Order[]>(() => {
  const combined: Order[] = []
  const seen = new Set<string>()
  for (const list of [apiMyOrders.value, apiStoreOrders.value, db.orders]) {
    for (const o of list) {
      if (!seen.has(o.id)) {
        seen.add(o.id)
        combined.push(o)
      }
    }
  }
  return combined
})

const routerRef = shallowRef<Router | null>(null)
export function bindRouter(router: Router) {
  routerRef.value = router
}
const route = computed(() => routerRef.value?.currentRoute.value ?? null)
const currentPage = computed<RoutePage>(() => route.value?.meta.page ?? 'marketplace')
const selectedProduct = computed<Product | null>(() =>
  currentPage.value === 'product' ? products.value.find((p) => p.id === Number(route.value?.params.id)) ?? null : null,
)
const mobileMenuOpen = ref(false)
const pendingIntent = ref<PendingIntent | null>(null)
const storageWorking = ref(true)

const filters = reactive({
  search: '',
  category: 'All items',
  condition: '',
  maxPrice: '' as string | number,
  savedOnly: false,
  sort: 'newest' as SortOption,
  panelOpen: false,
})

interface ModalState {
  name: ModalName | null
  product: Product | null
  order: Order | null
  orderAction: 'seller-handover' | 'buyer-pickup'
  vendor: VendorApplication | null
  vendorAction: 'approve' | 'reject'
}

const modal = reactive<ModalState>({ name: null, product: null, order: null, orderAction: 'seller-handover', vendor: null, vendorAction: 'approve' })

const toast = ref<{ id: number; message: string } | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | undefined

const nextId = (values: number[]) => values.reduce((m, v) => Math.max(m, v), 0) + 1
const normalizeEmail = (email: string) => email.trim().toLowerCase()
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function belongsToApplicant(application: VendorApplication, account: Account) {
  return application.accountId === account.id || normalizeEmail(application.email) === normalizeEmail(account.email)
}

// ── Session & roles ──────────────────────────────────────────
function syncApiAccount(profile: typeof apiProfile.value) {
  if (!profile) return
  const email = normalizeEmail(profile.email)
  const numericId = Number(profile.id)
  const existing = db.accounts.find((a) => a.email.toLowerCase() === email)
  const rejectedRecord = getRejectedApplicationForEmail(email, existing?.sellerApplicationId)
  const resolvedSellerStatus =
    profile.isSeller || profile.storeName || profile.sellerStatus === 'approved'
      ? 'approved'
      : profile.sellerStatus === 'rejected' || rejectedRecord
        ? 'rejected'
        : profile.sellerStatus && profile.sellerStatus !== 'none'
          ? profile.sellerStatus
          : undefined

  let acc: Account
  if (existing) {
    acc = existing
    if (Number.isSafeInteger(numericId)) acc.apiId = numericId
    if (profile.name && profile.name !== email) acc.name = profile.name
    if (profile.studentNumber) acc.studentNumber = profile.studentNumber
    if (profile.college) acc.college = profile.college
    acc.isAdmin = profile.isAdmin === true
    if (resolvedSellerStatus) {
      acc.sellerStatus = resolvedSellerStatus
    } else if (existing.sellerStatus !== 'rejected' && db.vendors.some((application) => belongsToApplicant(application, existing))) {
      acc.sellerStatus = 'none'
    }
    if (profile.storeName) acc.storeName = profile.storeName
    if (profile.storeId) acc.storeId = profile.storeId
  } else {
    acc = {
      id: `api-${profile.id}`,
      apiId: Number.isSafeInteger(numericId) ? numericId : undefined,
      name: profile.name || email,
      email,
      studentNumber: profile.studentNumber,
      college: profile.college,
      department: DEPARTMENTS[0] as string,
      campus: CAMPUSES[0] as string,
      notificationsOn: true,
      sellerStatus: resolvedSellerStatus ?? 'none',
      isAdmin: profile.isAdmin === true,
      storeId: profile.storeId,
      storeName: profile.storeName ?? '',
      storeType: 'Student-owned store',
      storePayments: 'Cash on pickup',
    }
    db.accounts.push(acc)
  }

  if (!db.userData[acc.id]) db.userData[acc.id] = createUserData()
}
if (apiEnabled) {
  watch(apiProfile, syncApiAccount, { immediate: true, flush: 'sync' })
}

const currentAccount = computed<Account | null>(() => {
  if (apiEnabled) {
    const profile = apiProfile.value
    if (!profile) return null
    const email = normalizeEmail(profile.email)
    return db.accounts.find((a) => a.email.toLowerCase() === email) ?? null
  }
  const s = db.session
  return s?.kind === 'user' ? db.accounts.find((a) => a.id === s.accountId) ?? null : null
})
const isAdmin = computed(() => (!apiEnabled || hasApiToken.value) && currentAccount.value?.isAdmin === true)
const isSignedIn = computed(() => currentAccount.value !== null)
const isGuest = computed(() => !isSignedIn.value)
const isApprovedSeller = computed(() =>
  currentAccount.value?.sellerStatus === 'approved' || myApplication.value?.status === 'Approved',
)
const role = computed<UserRole>(() => {
  if (isAdmin.value && route.value?.meta.area === 'admin') return 'Admin'
  if (isApprovedSeller.value && route.value?.meta.area === 'seller') return 'Seller'
  return 'Buyer'
})
const storeName = computed(() => currentAccount.value?.storeName ?? '')

const EMPTY_USER: UserData = { cart: [], saved: [], messages: [], notifications: [] }
const userData = computed<UserData>(() => {
  const acc = currentAccount.value
  if (!acc) return EMPTY_USER
  if (!db.userData[acc.id]) db.userData[acc.id] = createUserData()
  return db.userData[acc.id]
})

const cart = computed<CartItem[]>(() =>
  userData.value.cart.flatMap((line) => {
    const product = products.value.find((p) => p.id === line.productId) ?? db.products.find((p) => p.id === line.productId)
    if (!product || product.stock < 1) return []
    return [{ product, qty: Math.min(line.qty, product.stock) }]
  }),
)
const savedIds = computed(() => userData.value.saved)
const messages = computed(() => userData.value.messages)
const notifications = computed<AppNotification[]>(() => {
  if (!apiEnabled || !apiNotifications.value.length) return userData.value.notifications
  const ids = new Set(apiNotifications.value.map((n) => n.id))
  return [...apiNotifications.value, ...userData.value.notifications.filter((n) => !ids.has(n.id))]
})

// ── Derived data ─────────────────────────────────────────────
const hasActiveFilters = computed(() => filters.condition !== '' || filters.maxPrice !== '')

const filteredProducts = computed(() => {
  const query = filters.search.trim().toLowerCase()
  const max = filters.maxPrice === '' ? null : Number(filters.maxPrice)
  const result = products.value.filter((p) => {
    if (query && !p.name.toLowerCase().includes(query) && !p.store.toLowerCase().includes(query) && !p.category.toLowerCase().includes(query)) return false
    if (!categoryMatchesFilter(p.category, filters.category)) return false
    if (filters.condition && p.condition !== filters.condition) return false
    if (max !== null && !Number.isNaN(max) && p.price > max) return false
    if (filters.savedOnly && !savedIds.value.includes(p.id)) return false
    return true
  })
  if (filters.sort === 'price-asc') return [...result].sort((a, b) => a.price - b.price)
  if (filters.sort === 'price-desc') return [...result].sort((a, b) => b.price - a.price)
  return result
})

const cartCount = computed(() => cart.value.reduce((sum, item) => sum + item.qty, 0))
const cartSubtotal = computed(() => cart.value.reduce((sum, item) => sum + item.qty * item.product.price, 0))
const unreadCount = computed(() => notifications.value.filter((n) => !n.read).length)
const hasUnreadMessages = computed(() => {
  if (!isSignedIn.value) return false
  if (unreadMessageCount.value > 0) return true
  if (notifications.value.some((n) => !n.read && (n.target === 'messages' || /\bmessage\b|\bchat\b/i.test(n.text)))) {
    return true
  }
  return false
})

const myProducts = computed(() => {
  if (apiEnabled && apiMyProducts.value.length) return apiMyProducts.value
  const sid = currentAccount.value?.storeId
  return products.value.filter((p) => (sid && p.storeId === sid) || (storeName.value && p.store === storeName.value))
})
const myOrders = computed(() => {
  const accId = currentAccount.value?.id
  const local = db.orders.filter((o) => o.buyerId === accId)
  if (!apiEnabled || !apiMyOrders.value.length) return local
  const ids = new Set(apiMyOrders.value.map((o) => o.id))
  return [...apiMyOrders.value, ...local.filter((o) => !ids.has(o.id))]
})
const storeOrders = computed(() => {
  const local = db.orders.filter((o) => o.items.some((i) => storeName.value && i.product.store === storeName.value))
  if (!apiEnabled || !apiStoreOrders.value.length) return local
  const ids = new Set(apiStoreOrders.value.map((o) => o.id))
  return [...apiStoreOrders.value, ...local.filter((o) => !ids.has(o.id))]
})
const visibleOrders = computed(() => (role.value === 'Admin' ? orders.value : role.value === 'Seller' ? storeOrders.value : myOrders.value))
const storeReviews = computed(() => {
  const localForStore = db.reviews.filter((r) => storeName.value && r.store === storeName.value)
  if (!apiEnabled || !apiStoreReviews.value.length) return localForStore
  const seenIds = new Set<number>()
  const seenKeys = new Set<string>()
  const merged: Review[] = []
  for (const r of localForStore) {
    if (seenIds.has(r.id)) continue
    seenIds.add(r.id)
    if (r.orderId) seenKeys.add(reviewDedupKey(r))
    merged.push(r)
  }
  for (const r of apiStoreReviews.value) {
    const key = reviewDedupKey(r)
    if (seenIds.has(r.id) || (r.orderId && seenKeys.has(key))) continue
    seenIds.add(r.id)
    if (r.orderId) seenKeys.add(key)
    merged.push(r)
  }
  return merged
})

const pendingApplications = computed(() => vendors.value.filter((v) => v.status === 'Pending').length)
const openReports = computed(() => reports.value.filter((r) => r.status !== 'Resolved').length)
const openSafetyReports = computed(() =>
  safetyReports.value.filter((r) => r.status === 'Pending' || r.status === 'Under review').length,
)
const currentSellerSuspension = computed(() => {
  const acc = currentAccount.value
  if (!acc) return null
  return getSuspendedSellerRecord(acc.email, acc.apiId)
})
const isCurrentSellerSuspended = computed(() => currentSellerSuspension.value !== null)
const pendingOrders = computed(() => storeOrders.value.filter((o) => o.status === 'Pending').length)
const completedOrders = computed(() => storeOrders.value.filter((o) => o.status === 'Completed').length)
const lowStockProducts = computed(() => myProducts.value.filter((p) => p.stock <= 2))
const localApplication = computed(() => {
  const account = currentAccount.value
  if (!account) return null
  return [...db.vendors].reverse().find((application) => belongsToApplicant(application, account)) ?? null
})
const myApplication = computed(() => {
  if (!apiEnabled) return localApplication.value
  const account = currentAccount.value
  if (!account) return null
  return [...apiApplications.value].reverse().find((application) => belongsToApplicant(application, account)) ?? null
})
const rejectedApplication = computed(() => {
  const account = currentAccount.value
  if (!account) return null
  return getRejectedApplicationForEmail(account.email, account.sellerApplicationId)
})
const unsubmittedApplication = computed(() => apiEnabled ? localApplication.value : null)
const unconfirmedPendingApplication = computed(() => {
  const account = currentAccount.value
  return apiEnabled && account?.sellerStatus === 'pending' && !account.sellerApplicationId
    && apiProfile.value?.sellerStatus !== 'pending'
})

// ── Persistence & cross-tab sync ─────────────────────────────
let saveTimer: ReturnType<typeof setTimeout> | undefined
let suppressSave = false
function flushSave() {
  clearTimeout(saveTimer)
  saveTimer = undefined
  if (suppressSave) return
  storageWorking.value = saveState(db)
}
watch(
  db,
  () => {
    if (suppressSave) return
    clearTimeout(saveTimer)
    saveTimer = setTimeout(flushSave, 120)
  },
  { deep: true },
)
window.addEventListener('pagehide', () => saveTimer !== undefined && flushSave())

export function syncLocalStateFromStorage(key: string | null) {
  if (key !== null && key !== STORAGE_KEY) return
  const fresh = loadState().state
  suppressSave = true
  clearTimeout(saveTimer)
  saveTimer = undefined
  try {
    db.products = fresh.products
    db.orders = fresh.orders
    db.reports = fresh.reports
    db.vendors = fresh.vendors
    db.reviews = fresh.reviews
    db.accounts = fresh.accounts
    db.userData = fresh.userData
    if (!apiEnabled && db.session && !fresh.accounts.some((a) => a.id === db.session?.accountId)) {
      db.session = null
    }
    if (apiEnabled && apiProfile.value) syncApiAccount(apiProfile.value)
  } finally {
    void nextTick(() => {
      suppressSave = false
    })
  }
}

// ── Feedback ─────────────────────────────────────────────────
function showToast(message: string) {
  clearTimeout(toastTimer)
  toast.value = { id: Date.now(), message }
  toastTimer = setTimeout(() => (toast.value = null), 4000)
}

function dismissToast() {
  clearTimeout(toastTimer)
  toast.value = null
}

function notify(accountId: string, text: string, target: Page) {
  const data = db.userData[accountId]
  if (!data) return
  data.notifications.unshift({ id: nextId(data.notifications.map((n) => n.id)), text, target, read: false })
}

// ── Navigation & access ──────────────────────────────────────
function push(to: Parameters<Router['push']>[0]) {
  return routerRef.value?.push(to)
}

function replace(to: Parameters<Router['replace']>[0]) {
  return routerRef.value?.replace(to)
}

function navigate(page: Page) {
  mobileMenuOpen.value = false
  push(pathFor(page, role.value))
}

function goBack(fallback: string) {
  const back = (window.history.state as { back?: string | null } | null)?.back
  if (back && back.split('#')[0].split('?')[0] === fallback) routerRef.value?.back()
  else push(fallback)
}

function scrollToBrowse() {
  nextTick(() => document.getElementById('browse')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
}

function explore() {
  mobileMenuOpen.value = false
  if (currentPage.value === 'marketplace') scrollToBrowse()
  else push({ path: '/', hash: '#browse' })
}

function setSellerMode(on: boolean) {
  push(on ? '/seller' : '/')
}

function authLocation(name: 'login' | 'register' | 'forgot-password') {
  const here = route.value
  const keep = here && here.path !== '/' && !['login', 'register', 'forgot-password'].includes(here.meta.page)
  const redirect = keep ? here.fullPath : here?.query.redirect
  return { name, query: typeof redirect === 'string' ? { redirect } : {} }
}

function openProduct(product: Product) {
  mobileMenuOpen.value = false
  push(`/product/${product.id}`)
}

// ── Authentication ───────────────────────────────────────────
function requireAuth(intent: PendingIntent): boolean {
  if (isSignedIn.value) return true
  pendingIntent.value = intent
  push({ name: 'login', query: { redirect: route.value?.fullPath ?? '/' } })
  return false
}

async function finishAuth(message: string, redirect: unknown) {
  const intent = pendingIntent.value
  pendingIntent.value = null
  showToast(message)
  const product = intent ? products.value.find((p) => p.id === intent.productId) : undefined
  const defaultDest = isAdmin.value ? '/admin' : '/'
  await replace(intent?.type === 'buy-now' && product ? '/checkout' : safeRedirect(redirect, defaultDest))
  if (!intent || !product) return
  switch (intent.type) {
    case 'add-to-cart':
      addToCartInternal(product, intent.qty)
      break
    case 'buy-now': {
      const inCart = userData.value.cart.find((l) => l.productId === product.id)?.qty ?? 0
      if (inCart < product.stock) addToCartInternal(product, intent.qty, false)
      break
    }
    case 'save':
      if (!userData.value.saved.includes(product.id)) userData.value.saved.push(product.id)
      break
    case 'report':
      openModal('report', { product })
      break
  }
}

function finishApiLogin(name: string, redirect?: unknown) {
  void finishAuth(`Welcome back, ${name.split(' ')[0]}!`, redirect)
}

function logout() {
  setApiSession('', null)
  db.session = null
  filters.savedOnly = false
  flushSave()
  push('/')
  showToast('You’re signed out.')
}

async function deleteCurrentAccount(): Promise<{ serverDeleted: boolean }> {
  const acc = currentAccount.value
  if (!acc) return { serverDeleted: false }

  let serverDeleted = false
  const activeProfile = apiProfile.value
  const activeToken = getApiToken()
  if (apiEnabled && activeToken && activeProfile && /^\d+$/.test(activeProfile.id)) {
    try {
      await api.deleteUser(activeProfile.id, activeToken)
      serverDeleted = true
    } catch {
      // Backend may restrict DELETE /users/:id; continue purging local account data.
    }
  }

  const email = normalizeEmail(acc.email)
  const storeToDelete = acc.storeName
  const accIdx = db.accounts.findIndex((a) => a.id === acc.id)
  if (accIdx !== -1) db.accounts.splice(accIdx, 1)
  delete db.userData[acc.id]

  for (let i = db.vendors.length - 1; i >= 0; i--) {
    if (db.vendors[i]!.accountId === acc.id) db.vendors.splice(i, 1)
  }
  if (storeToDelete) {
    for (let i = db.products.length - 1; i >= 0; i--) {
      if (db.products[i]!.store === storeToDelete) db.products.splice(i, 1)
    }
  }

  db.session = null
  filters.savedOnly = false
  purgeApiAccountCache(email)
  flushSave()
  await push('/')
  showToast('Your account has been permanently deleted.')
  return { serverDeleted }
}

async function adminDeleteUser(user: Account): Promise<boolean> {
  const email = normalizeEmail(user.email)
  let serverDeleted = false
  if (apiEnabled) {
    const activeToken = getApiToken()
    if (!isAdmin.value || !activeToken) {
      showToast('Sign in as an admin to remove user accounts.')
      return false
    }
    if (user.apiId) {
      try {
        await api.deleteUser(String(user.apiId), activeToken)
        serverDeleted = true
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          showToast(error.message)
          return false
        }
        if (error instanceof ApiError && error.status === 404) {
          serverDeleted = true
        } else {
          // If the user owns products, delete them first and retry server deletion once.
          const ownedProducts = apiProducts.value.filter(
            (p) => p.storeOwnerId === user.apiId || (user.storeId && p.storeId === user.storeId) || (user.storeName && p.store === user.storeName),
          )
          for (const p of ownedProducts) {
            try {
              await api.deleteProduct(activeToken, p.id)
            } catch {
              // Ignore per-product delete failures and continue attempting user removal.
            }
          }
          if (ownedProducts.length) {
            try {
              await api.deleteUser(String(user.apiId), activeToken)
              serverDeleted = true
            } catch {
              // Render backend may still reject DELETE /users/:id when linked records (stores/orders/applications) exist.
            }
          }
        }
      }
      if (!serverDeleted) {
        recordRemovedUser(user.apiId, email)
      }
      apiUsers.value = apiUsers.value.filter((u) => u.apiId !== user.apiId && normalizeEmail(u.email) !== email)
      apiApplications.value = apiApplications.value.filter((a) => normalizeEmail(a.email) !== email)
      if (serverDeleted) {
        apiProducts.value = apiProducts.value.filter(
          (p) => p.storeOwnerId !== user.apiId && !(user.storeId && p.storeId === user.storeId) && !(user.storeName && p.store === user.storeName),
        )
      }
    }
  }
  const removedIds = new Set(
    db.accounts
      .filter((a) => a.id === user.id || normalizeEmail(a.email) === email)
      .map((a) => a.id),
  )
  db.accounts = db.accounts.filter((a) => !removedIds.has(a.id))
  for (const id of removedIds) delete db.userData[id]
  db.vendors = db.vendors.filter((v) => !removedIds.has(v.accountId ?? '') && normalizeEmail(v.email) !== email)
  if (user.storeName) {
    db.products = db.products.filter((p) => p.store !== user.storeName)
  }
  clearApiAccountCacheForEmail(email)
  flushSave()
  showToast(serverDeleted ? `${user.name} was permanently deleted.` : `${user.name} was removed.`)
  return true
}

function isEmailAlreadyRegistered(email: string): boolean {
  const normalized = normalizeEmail(email)
  if (!normalized || isUserRemoved(undefined, normalized)) return false
  if (db.accounts.some((a) => normalizeEmail(a.email) === normalized)) return true
  if (apiUsers.value.some((u) => normalizeEmail(u.email) === normalized)) return true
  return isEmailRegisteredLocally(normalized)
}

function updateAccount(changes: Partial<Account>): string | null {
  const acc = currentAccount.value
  if (!acc) return 'Please sign in first.'
  if (changes.email) {
    const e = normalizeEmail(changes.email)
    const taken =
      db.accounts.some((a) => a.id !== acc.id && normalizeEmail(a.email) === e) ||
      apiUsers.value.some((u) => u.id !== acc.id && normalizeEmail(u.email) === e)
    if (taken) return 'Another account already uses this email.'
    changes.email = e
  }
  const oldStore = acc.storeName
  Object.assign(acc, changes)

  if (changes.college) {
    saveApiCollege(acc.email, changes.college)
    if (apiProfile.value && normalizeEmail(apiProfile.value.email) === normalizeEmail(acc.email)) {
      apiProfile.value = { ...apiProfile.value, college: changes.college }
    }
  }

  const activeToken = getApiToken()
  if (apiEnabled && activeToken) {
    if (changes.name) {
      const parts = changes.name.trim().split(/\s+/)
      const firstName = parts[0] || changes.name.trim()
      const lastName = parts.slice(1).join(' ') || firstName
      void api.updateProfile(activeToken, { firstName, lastName }).catch(() => {})
    }
    if (changes.storeName && (changes.storeName !== oldStore || !acc.storeId)) {
      if (!acc.storeId && acc.sellerStatus === 'approved') {
        void ensureSellerStore(changes.storeName).catch(() => {})
      } else {
        void api.updateMyStore(activeToken, { name: changes.storeName }).catch(() => {
          if (acc.sellerStatus === 'approved') void ensureSellerStore(changes.storeName).catch(() => {})
        })
      }
    }
  }

  if (changes.storeName && oldStore && changes.storeName !== oldStore) {
    db.products.forEach((p) => p.store === oldStore && (p.store = changes.storeName!))
    db.vendors.forEach((v) => v.accountId === acc.id && (v.name = changes.storeName!))
  }
  return null
}

// ── Shopping ─────────────────────────────────────────────────
function toggleSaved(id: number) {
  if (!requireAuth({ type: 'save', productId: id })) return
  const saved = userData.value.saved
  const index = saved.indexOf(id)
  if (index === -1) saved.push(id)
  else saved.splice(index, 1)
}

function resetFilters() {
  filters.condition = ''
  filters.maxPrice = ''
}

function showAllProducts() {
  filters.search = ''
  filters.category = 'All items'
  filters.condition = ''
  filters.maxPrice = ''
  filters.savedOnly = false
}

const pendingCartSyncs = new Set<Promise<unknown>>()

function orderItemsSignature(items: CartItem[]): string {
  return items
    .map((i) => `${i.product.id > 0 ? `id:${i.product.id}` : `n:${i.product.name.trim().toLowerCase()}`}:${i.qty}`)
    .sort()
    .join('|')
}

function orderItemsNameSignature(items: CartItem[]): string {
  return items
    .map((i) => `${i.product.name.trim().toLowerCase()}:${i.qty}`)
    .sort()
    .join('|')
}

function reconcileDuplicateLocalOrders() {
  if (!apiEnabled || !db.orders.length) return
  const serverOrders = [...apiMyOrders.value, ...apiStoreOrders.value]
  if (!serverOrders.length) return

  const matchedApiIds = new Set<string>()
  const duplicateLocalIds = new Set<string>()
  let overridesUpdated = false

  for (const localOrder of db.orders) {
    if (!localOrder.id.startsWith('CM-L') || !localOrder.buyerId.startsWith('api-')) continue
    const localNum = localOrder.id.replace(/\D/g, '')
    const localSig = orderItemsSignature(localOrder.items)
    const localNameSig = orderItemsNameSignature(localOrder.items)

    const match = serverOrders.find((apiOrder) => {
      if (matchedApiIds.has(apiOrder.id)) return false
      if (apiOrder.buyerId && localOrder.buyerId && apiOrder.buyerId !== localOrder.buyerId) return false
      const sameItems =
        orderItemsSignature(apiOrder.items) === localSig ||
        orderItemsNameSignature(apiOrder.items) === localNameSig
      if (!sameItems) return false
      const apiNum = apiOrder.id.replace(/\D/g, '')
      if (localNum && apiNum === localNum) return true
      return !hasOrderOverride(apiOrder.id) && apiOrder.status === localOrder.status
    })

    if (!match) continue
    matchedApiIds.add(match.id)
    duplicateLocalIds.add(localOrder.id)

    for (const rev of db.reviews) {
      if (rev.orderId === localOrder.id) rev.orderId = match.id
    }

    saveOrderOverride(match.id, {
      status: localOrder.status !== 'Pending' ? localOrder.status : undefined,
      buyerConfirmed: localOrder.buyerConfirmed || undefined,
      sellerConfirmed: localOrder.sellerConfirmed || undefined,
      reviewed: localOrder.reviewed || undefined,
      reviewedProductIds: localOrder.reviewedProductIds,
      payment: localOrder.payment || undefined,
      paymentStatus: localOrder.paymentStatus,
      gcash: localOrder.gcash,
      location: localOrder.location || undefined,
      time: localOrder.time || undefined,
    })
    overridesUpdated = true
  }

  if (duplicateLocalIds.size) {
    db.orders = db.orders.filter((o) => !duplicateLocalIds.has(o.id))
    flushSave()
  }
  if (overridesUpdated) {
    if (apiMyOrders.value.length) apiMyOrders.value = mergeOrderOverrides(apiMyOrders.value)
    if (apiStoreOrders.value.length) apiStoreOrders.value = mergeOrderOverrides(apiStoreOrders.value)
  }
}

if (apiEnabled) {
  watch([apiMyOrders, apiStoreOrders], reconcileDuplicateLocalOrders, { immediate: true })
}

function addToCartInternal(product: Product, qty: number, announce = true) {
  if (product.stock < 1) {
    showToast(`${product.name} is currently out of stock.`)
    return
  }
  const lines = userData.value.cart
  const existing = lines.find((l) => l.productId === product.id)
  const current = existing?.qty ?? 0
  const nextQty = Math.min(product.stock, current + qty)
  const added = nextQty - current
  if (added <= 0) {
    showToast(`All ${product.stock} available are already in your cart.`)
    return
  }
  if (existing) existing.qty = nextQty
  else lines.push({ productId: product.id, qty: nextQty })

  const activeToken = getApiToken()
  if (apiEnabled && activeToken) {
    const syncReq = api.addToCart(activeToken, product.id, added).catch(() => {})
    pendingCartSyncs.add(syncReq)
    void syncReq.finally(() => pendingCartSyncs.delete(syncReq))
  }
  if (announce) showToast(`Added ${added} × ${product.name} to your cart.`)
}

function addToCart(product: Product, qty = 1) {
  if (!requireAuth({ type: 'add-to-cart', productId: product.id, qty })) return
  addToCartInternal(product, qty)
}

function buyNow(product: Product, qty = 1) {
  if (!requireAuth({ type: 'buy-now', productId: product.id, qty })) return
  const inCart = userData.value.cart.find((l) => l.productId === product.id)?.qty ?? 0
  if (inCart < product.stock) addToCartInternal(product, qty, false)
  push('/checkout')
}

function updateCartQty(productId: number, qty: number) {
  const line = userData.value.cart.find((l) => l.productId === productId)
  const product = products.value.find((p) => p.id === productId) ?? db.products.find((p) => p.id === productId)
  if (!line || !product) return
  if (product.stock < 1) {
    removeFromCart(productId)
    showToast(`${product.name} is currently out of stock.`)
    return
  }
  line.qty = Math.max(1, Math.min(product.stock, qty))
}

function removeFromCart(productId: number) {
  const lines = userData.value.cart
  const index = lines.findIndex((l) => l.productId === productId)
  if (index !== -1) lines.splice(index, 1)
}

async function placeOrder(payment: string, location: string, time: string, gcash?: GCashPaymentDetails) {
  const acc = currentAccount.value
  if (!acc) return []

  const paymentStatus: 'Paid' | 'Pending' = gcash ? 'Paid' : 'Pending'
  const cartSnapshot: CartItem[] = cart.value.map((item) => ({ product: { ...item.product }, qty: item.qty }))
  const activeToken = getApiToken()

  if (apiEnabled && activeToken) {
    if (pendingCartSyncs.size) {
      await Promise.allSettled([...pendingCartSyncs])
    }
    const beforeIds = new Set(apiMyOrders.value.map((o) => o.id))

    const runApiCheckout = async (): Promise<Order[]> => {
      const fromCheckout = await api.checkout(activeToken, acc.id)
      if (fromCheckout.length) return fromCheckout
      // Checkout succeeded (2xx) with a message-only body — fetch /orders/my-orders to retrieve the created order(s).
      const latest = await api.getMyOrders(activeToken, acc.id).catch(() => [] as Order[])
      const newlyCreated = latest.filter((o) => !beforeIds.has(o.id))
      if (newlyCreated.length) return newlyCreated
      if (latest.length) return [latest[0]!]
      return []
    }

    let apiCreated: Order[] = []
    let checkoutSucceeded = false
    try {
      apiCreated = await runApiCheckout()
      checkoutSucceeded = true
    } catch (error) {
      if (error instanceof ApiError && /cart.*empty|empty.*cart|no items/i.test(error.message) && cartSnapshot.length) {
        try {
          for (const item of cartSnapshot) {
            await api.addToCart(activeToken, item.product.id, item.qty)
          }
          apiCreated = await runApiCheckout()
          checkoutSucceeded = true
        } catch {
          // Fall back to local order creation if backend cart/checkout still fails.
        }
      }
    }

    if (checkoutSucceeded && apiCreated.length) {
      const enriched = apiCreated.map((created) => {
        if (gcash && created.apiId) {
          void api
            .submitPayment(
              activeToken,
              created.apiId,
              'GCASH',
              gcash.referenceNumber
                ? `${gcash.mobileNumber} | ${gcash.accountName} | Ref: ${gcash.referenceNumber}`
                : `${gcash.mobileNumber} | ${gcash.accountName}`,
            )
            .catch(() => {})
        }
        const items = created.items.length
          ? created.items.map((line) => {
              const snap =
                cartSnapshot.find((c) => line.product.id > 0 && c.product.id === line.product.id) ??
                cartSnapshot.find((c) => c.product.name.trim().toLowerCase() === line.product.name.trim().toLowerCase())
              if (!snap) return line
              return {
                ...line,
                product: {
                  ...line.product,
                  id: line.product.id > 0 ? line.product.id : snap.product.id,
                  store: !line.product.store || line.product.store === 'Campus seller' ? snap.product.store : line.product.store,
                  storeId: line.product.storeId ?? snap.product.storeId,
                  storeOwnerId: line.product.storeOwnerId ?? snap.product.storeOwnerId,
                  image: line.product.image || snap.product.image,
                },
              }
            })
          : cartSnapshot
        const next: Order = {
          ...created,
          items,
          payment,
          paymentStatus,
          gcash,
          location,
          time,
        }
        saveOrderOverride(next.id, { payment, paymentStatus, gcash, location, time })
        return next
      })

      const createdIds = new Set(enriched.map((o) => o.id))
      apiMyOrders.value = mergeOrderOverrides([
        ...enriched,
        ...apiMyOrders.value.filter((o) => !createdIds.has(o.id)),
      ])
      userData.value.cart.splice(0)
      void loadBuyerData()
      void loadCatalog(true, true)
      if (isApprovedSeller.value) void loadSellerData()
      void Promise.resolve(replace('/orders')).then(() => openModal('order-success', { order: enriched[0] }))
      return enriched
    }

    if (checkoutSucceeded) {
      // Server accepted checkout (2xx) but /orders/my-orders hasn't returned the row yet — avoid creating a duplicate local order.
      userData.value.cart.splice(0)
      await loadBuyerData()
      void loadCatalog(true, true)
      if (isApprovedSeller.value) void loadSellerData()
      const newest = apiMyOrders.value.find((o) => !beforeIds.has(o.id)) ?? apiMyOrders.value[0]
      if (newest) {
        saveOrderOverride(newest.id, { payment, paymentStatus, gcash, location, time })
        apiMyOrders.value = mergeOrderOverrides(apiMyOrders.value)
      }
      void Promise.resolve(replace('/orders')).then(() => openModal('order-success', { order: newest ?? null }))
      return newest ? [newest] : []
    }
  }

  const byStore = new Map<string, CartItem[]>()
  for (const item of cartSnapshot) {
    const group = byStore.get(item.product.store) ?? []
    group.push({ product: { ...item.product }, qty: item.qty })
    byStore.set(item.product.store, group)
  }
  let n = nextId(orders.value.map((o) => Number(o.id.replace(/\D/g, '')) || 0))
  const idPrefix = apiEnabled ? 'CM-L' : 'CM-'
  const created: Order[] = [...byStore.values()].map((items) => ({
    id: `${idPrefix}${n++}`,
    items,
    status: 'Pending',
    payment,
    paymentStatus,
    gcash,
    location,
    time,
    buyerId: acc.id,
    buyerName: acc.name,
  }))
  db.orders.unshift(...created)
  for (const item of cartSnapshot) {
    const localProd = db.products.find((p) => p.id === item.product.id)
    if (localProd) localProd.stock = Math.max(0, localProd.stock - item.qty)
    const apiProd = apiProducts.value.find((p) => p.id === item.product.id)
    if (apiProd) {
      const nextStock = Math.max(0, apiProd.stock - item.qty)
      saveProductOverride(apiProd.id, { stock: nextStock })
      apiProducts.value = apiProducts.value.map((p) => (p.id === apiProd.id ? { ...p, stock: nextStock } : p))
      if (apiMyProducts.value.some((p) => p.id === apiProd.id)) {
        apiMyProducts.value = apiMyProducts.value.map((p) => (p.id === apiProd.id ? { ...p, stock: nextStock } : p))
      }
    }
  }
  userData.value.cart.splice(0)
  flushSave()
  notify(acc.id, `Your order${created.length > 1 ? 's' : ''} ${created.map((o) => o.id).join(', ')} ${created.length > 1 ? 'were' : 'was'} placed.`, 'orders')
  void Promise.resolve(replace('/orders')).then(() => openModal('order-success', { order: created[0] }))
  return created
}

const STATUS_NOTES: Partial<Record<OrderStatus, string>> = {
  Confirmed: 'was confirmed by the seller.',
  'Ready for Pickup': 'is ready for pickup.',
  Completed: 'was marked completed.',
  Cancelled: 'was cancelled.',
}

function patchOrderEverywhere(orderId: string, patch: Partial<Order>) {
  if (apiMyOrders.value.some((o) => o.id === orderId)) {
    apiMyOrders.value = apiMyOrders.value.map((o) => (o.id === orderId ? { ...o, ...patch } : o))
  }
  if (apiStoreOrders.value.some((o) => o.id === orderId)) {
    apiStoreOrders.value = apiStoreOrders.value.map((o) => (o.id === orderId ? { ...o, ...patch } : o))
  }
  for (const o of db.orders) {
    if (o.id === orderId) Object.assign(o, patch)
  }
  saveOrderOverride(orderId, {
    status: patch.status,
    buyerConfirmed: patch.buyerConfirmed,
    sellerConfirmed: patch.sellerConfirmed,
    reviewed: patch.reviewed,
    reviewedProductIds: patch.reviewedProductIds,
    paymentStatus: patch.paymentStatus,
  })
}

async function setOrderStatus(order: Order, status: OrderStatus, message: string) {
  const activeToken = getApiToken()
  if (apiEnabled && activeToken && order.apiId) {
    try {
      if (status === 'Cancelled') await api.cancelOrder(activeToken, order.apiId, 'Cancelled by buyer')
      else if (status === 'Ready for Pickup') await api.markOrderReady(activeToken, order.apiId)
      else if (status === 'Completed') await api.confirmOrderBuyer(activeToken, order.apiId)
    } catch {
      // Keep local update if backend rejects transition.
    }
  }
  const patch: Partial<Order> = { status }
  if (status === 'Completed') {
    patch.buyerConfirmed = true
    patch.paymentStatus = 'Paid'
  }
  Object.assign(order, patch)
  patchOrderEverywhere(order.id, patch)
  const note = STATUS_NOTES[status]
  if (note && order.buyerId !== currentAccount.value?.id) notify(order.buyerId, `Your order ${order.id} ${note}`, 'orders')
  flushSave()
  if (apiEnabled && activeToken) {
    void loadBuyerData()
    if (isApprovedSeller.value) void loadSellerData()
  }
  showToast(message)
}

async function confirmOrder(order: Order, actor: 'buyer' | 'seller') {
  if (actor === 'seller' && order.sellerConfirmed) return
  if (actor === 'buyer' && order.buyerConfirmed) return

  const activeToken = getApiToken()
  if (apiEnabled && activeToken && order.apiId) {
    try {
      if (actor === 'seller') await api.confirmOrderSeller(activeToken, order.apiId)
      else await api.confirmOrderBuyer(activeToken, order.apiId)
    } catch {
      // Keep synced local confirmation update if backend rejects transition.
    }
  }

  const patch: Partial<Order> = {
    status: 'Completed',
    paymentStatus: 'Paid',
    ...(actor === 'seller' ? { sellerConfirmed: true } : { buyerConfirmed: true }),
  }
  Object.assign(order, patch)
  patchOrderEverywhere(order.id, patch)

  if (actor === 'seller' && order.buyerId !== currentAccount.value?.id) {
    notify(order.buyerId, `Your order ${order.id} handover was confirmed by the seller.`, 'orders')
  }
  flushSave()
  if (apiEnabled && activeToken) {
    void loadBuyerData()
    if (isApprovedSeller.value) void loadSellerData()
  }
  showToast(
    actor === 'seller'
      ? `Handover confirmed for order ${order.id}. The buyer has been notified.`
      : `Pickup confirmed for order ${order.id}. Enjoy your campus find!`,
  )
}

let localReviewSeq = 0
function createUniqueReviewId(): number {
  const maxExisting = reviews.value.reduce((m, r) => Math.max(m, r.id), 0)
  localReviewSeq = (localReviewSeq + 1) % 1000
  return Math.max(Date.now() * 1000 + localReviewSeq, maxExisting + 1)
}

function isOrderItemReviewed(order: Order, productId: number): boolean {
  if (order.reviewedProductIds?.includes(productId)) return true
  if (order.reviewed && !order.reviewedProductIds?.length) return true
  const matchedItem = order.items.find((item) => item.product.id === productId)
  return reviews.value.some((r) => {
    if (r.orderId !== order.id) return false
    if (r.productId !== undefined) return r.productId === productId
    if (!matchedItem || order.items.length !== 1) return false
    const nameMatches = !r.productName || r.productName === matchedItem.product.name
    const storeMatches = !r.store || r.store === matchedItem.product.store
    return nameMatches && storeMatches
  })
}

function getUnreviewedItems(order: Order): CartItem[] {
  if (order.status !== 'Completed') return []
  return order.items.filter((item) => !isOrderItemReviewed(order, item.product.id))
}

function isOrderFullyReviewed(order: Order): boolean {
  if (!order.items.length) return Boolean(order.reviewed) || reviews.value.some((r) => r.orderId === order.id)
  return order.items.every((item) => isOrderItemReviewed(order, item.product.id))
}

function getReviewableOrderForProduct(productId: number): Order | null {
  return (
    myOrders.value.find(
      (o) =>
        o.status === 'Completed' &&
        o.items.some((item) => item.product.id === productId) &&
        !isOrderItemReviewed(o, productId),
    ) ?? null
  )
}

async function submitReview(order: Order, rating: number, text: string, targetProductId?: number): Promise<boolean> {
  if (order.status !== 'Completed') {
    showToast('You can review an order once it is completed.')
    return false
  }
  let liveOrder = orders.value.find((o) => o.id === order.id) ?? order
  if (targetProductId !== undefined && isOrderItemReviewed(liveOrder, targetProductId)) {
    const anotherOrder = getReviewableOrderForProduct(targetProductId)
    if (anotherOrder) liveOrder = anotherOrder
  }

  const unreviewed = getUnreviewedItems(liveOrder)
  const targetItem =
    (targetProductId !== undefined
      ? unreviewed.find((item) => item.product.id === targetProductId) ??
        liveOrder.items.find((item) => item.product.id === targetProductId)
      : undefined) ??
    unreviewed[0] ??
    liveOrder.items[0]
  if (!targetItem) return false

  let serverReviewId: number | null = null
  const activeToken = getApiToken()
  if (apiEnabled && activeToken && targetItem.orderItemId) {
    try {
      serverReviewId = await api.createReview(activeToken, targetItem.orderItemId, rating, text)
    } catch {
      // Continue saving review locally if backend rejects repeat purchase reviews.
    }
  }

  const existingIds = new Set(reviews.value.map((r) => r.id))
  const reviewId = serverReviewId && !existingIds.has(serverReviewId) ? serverReviewId : createUniqueReviewId()
  const newReview: Review = {
    id: reviewId,
    orderId: liveOrder.id,
    orderItemId: targetItem.orderItemId,
    productId: targetItem.product.id,
    store: targetItem.product.store || 'Campus store',
    productName: targetItem.product.name || 'Campus item',
    rating,
    text,
    author: currentAccount.value?.name ?? liveOrder.buyerName,
    date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
  }

  db.reviews.unshift(newReview)

  const reviewedProductIds = [...new Set([...(liveOrder.reviewedProductIds ?? []), targetItem.product.id])]
  const fullyReviewed = liveOrder.items.every((item) => reviewedProductIds.includes(item.product.id))
  const patch: Partial<Order> = { reviewed: fullyReviewed, reviewedProductIds }
  Object.assign(liveOrder, patch)
  if (liveOrder !== order) Object.assign(order, patch)
  patchOrderEverywhere(liveOrder.id, patch)
  flushSave()

  if (apiEnabled && activeToken) {
    void loadBuyerData()
    if (isApprovedSeller.value) void loadSellerData()
  }
  showToast('Thank you for your review!')
  return true
}

// ── Modals ───────────────────────────────────────────────────
function openModal(name: ModalName, payload: Partial<Omit<ModalState, 'name'>> = {}) {
  modal.product = payload.product ?? null
  modal.order = payload.order ?? null
  modal.orderAction = payload.orderAction ?? 'seller-handover'
  modal.vendor = payload.vendor ?? null
  modal.vendorAction = payload.vendorAction ?? 'approve'
  modal.name = name
}

function closeModal() {
  modal.name = null
}

// ── Seller applications & products ───────────────────────────
interface ApplicationInput {
  name: string
  type: string
  category: string
  location: string
  permit: string
  description: string
  image?: string
}

async function submitApplication(data: ApplicationInput) {
  const acc = currentAccount.value
  if (!acc || isAdmin.value) throw new ApiError('Sign in with an applicant account to submit a seller application.')

  const image = data.image?.trim() || undefined
  if (apiEnabled) {
    const activeToken = getApiToken()
    if (!activeToken) {
      throw new ApiError('Sign in with an account registered on the CampusCart server to submit your application.')
    }
    const details = `${data.type} · ${data.category} · ${data.location}`
    const permit = data.permit.trim()
    const reason = `${data.name.trim()} (${details}): ${data.description.trim()}${permit ? ` · Permit: ${permit}` : ''}`
    acc.sellerApplicationId = await api.applySeller(activeToken, reason)
    db.vendors = db.vendors.filter((application) => !belongsToApplicant(application, acc))
  } else {
    db.vendors.push({
      id: nextId(vendors.value.map((v) => v.id)),
      fromApi: false,
      accountId: acc.id,
      applicant: acc.name,
      email: acc.email,
      name: data.name.trim(),
      type: data.type,
      status: 'Pending',
      permit: data.permit.trim() || 'Student seller · Not required',
      campus: acc.campus,
      location: data.location,
      category: data.category,
      description: data.description.trim(),
      image,
    })
  }

  clearRejectedApplication(acc.email)
  savePendingStoreName(acc.email, data.name.trim())
  acc.sellerStatus = 'pending'
  acc.storeType = data.type
  if (image) acc.storeImageUrl = image
  if (apiProfile.value && normalizeEmail(apiProfile.value.email) === normalizeEmail(acc.email)) {
    const updated = { ...apiProfile.value, isSeller: false, sellerStatus: 'pending' as const }
    saveApiProfileCache(updated)
    apiProfile.value = updated
  }
  notify(acc.id, `Your seller application for “${data.name.trim()}” was submitted for review.`, 'sell')
  flushSave()
  if (currentAccount.value === acc) showToast('Application submitted for review.')
}

function cancelApplication() {
  const acc = currentAccount.value
  if (!acc || acc.sellerStatus === 'approved') return
  const email = normalizeEmail(acc.email)
  acc.sellerStatus = 'none'
  acc.sellerApplicationId = undefined
  if (!acc.storeId) acc.storeName = ''
  clearRejectedApplication(email)
  for (let i = db.vendors.length - 1; i >= 0; i--) {
    const v = db.vendors[i]!
    if (v.status === 'Pending' && (v.accountId === acc.id || (v.email && v.email.toLowerCase() === email))) {
      db.vendors.splice(i, 1)
    }
  }
  if (apiProfile.value && normalizeEmail(apiProfile.value.email) === email && apiProfile.value.sellerStatus !== 'approved') {
    const updated = { ...apiProfile.value, sellerStatus: 'none' as const }
    saveApiProfileCache(updated)
    apiProfile.value = updated
  }
  flushSave()
  showToast('Your seller application has been cancelled.')
}

async function decideApplication(app: VendorApplication, status: 'Approved' | 'Rejected') {
  const appEmail = app.email ? normalizeEmail(app.email) : ''
  if (apiEnabled && status === 'Approved') {
    const activeToken = getApiToken()
    if (!isAdmin.value || !activeToken || !app.fromApi) {
      showToast('Refresh the server applications list before approving.')
      return
    }
    try {
      await api.approveApplication(activeToken, app.id)
      clearRejectedApplication(appEmail, app.id)
      recordApprovedApplication({ ...app, status: 'Approved' })
      if (apiApplications.value.some((item) => item.id === app.id)) {
        apiApplications.value = apiApplications.value.map((item) =>
          item.id === app.id ? { ...item, status: 'Approved' } : item,
        )
      }
      const localAcc =
        (app.accountId ? db.accounts.find((a) => a.id === app.accountId) : undefined) ??
        (appEmail ? db.accounts.find((a) => a.email.toLowerCase() === appEmail) : undefined) ??
        null
      if (localAcc) {
        localAcc.sellerStatus = 'approved'
        if (!localAcc.storeName) localAcc.storeName = app.name
      }
      if (appEmail) {
        const cached = readApiProfileCache(appEmail)
        if (cached) saveApiProfileCache({ ...cached, isSeller: true, sellerStatus: 'approved', storeName: cached.storeName || app.name })
      }
      flushSave()
      if (getApiToken() === activeToken) {
        showToast(`${app.name} was approved.`)
        await Promise.allSettled([loadAdminApplications(true, true), loadAdminData(true, true)])
      }
    } catch (error) {
      showToast(error instanceof ApiError ? error.message : 'Could not approve application.')
    }
    return
  }

  if (apiEnabled && status === 'Rejected' && app.fromApi) {
    const activeToken = getApiToken()
    if (!isAdmin.value || !activeToken) {
      showToast('Refresh the server applications list before rejecting.')
      return
    }
    try {
      await api.rejectApplication(activeToken, app.id)
    } catch (error) {
      showToast(error instanceof ApiError ? error.message : 'Could not reject application.')
      return
    }
  }

  if (status === 'Rejected') {
    recordRejectedApplication({ id: app.id, email: appEmail, name: app.name })
  } else {
    clearRejectedApplication(appEmail, app.id)
  }

  app.status = status
  if (apiApplications.value.some((item) => item.id === app.id)) {
    apiApplications.value = apiApplications.value.map((item) =>
      item.id === app.id ? { ...item, status } : item,
    )
  }

  const acc =
    (app.accountId ? db.accounts.find((a) => a.id === app.accountId) : undefined) ??
    (appEmail ? db.accounts.find((a) => a.email.toLowerCase() === appEmail) : undefined) ??
    null
  const nextSellerStatus = status === 'Approved' ? 'approved' : 'rejected'
  if (acc) {
    acc.sellerStatus = nextSellerStatus
    if (status === 'Approved' && !acc.storeName) acc.storeName = app.name
    saveApiProfileCache({
      id: acc.apiId ? String(acc.apiId) : acc.id,
      name: acc.name,
      email: acc.email,
      studentNumber: acc.studentNumber,
      isAdmin: acc.isAdmin === true,
      isSeller: status === 'Approved',
      sellerStatus: nextSellerStatus,
      storeId: acc.storeId,
      storeName: acc.storeName || undefined,
    })
    notify(
      acc.id,
      status === 'Approved'
        ? `Your store “${app.name}” was approved. Seller tools are unlocked!`
        : `Your seller application for “${app.name}” was rejected. You can update your details and reapply.`,
      'sell',
    )
  } else if (appEmail) {
    const cached = readApiProfileCache(appEmail)
    saveApiProfileCache({
      id: cached?.id ?? (app.accountId?.replace(/^api-/, '') || `local-${appEmail}`),
      name: cached?.name || app.applicant || appEmail,
      email: appEmail,
      studentNumber: cached?.studentNumber ?? '',
      isAdmin: cached?.isAdmin === true,
      isSeller: status === 'Approved',
      sellerStatus: nextSellerStatus,
      storeId: cached?.storeId,
      storeName: status === 'Approved' ? cached?.storeName || app.name : cached?.storeName,
    })
  }
  for (const v of db.vendors) {
    if (v.id === app.id || (appEmail && v.email.toLowerCase() === appEmail)) {
      v.status = status
    }
  }
  if (apiProfile.value && appEmail && normalizeEmail(apiProfile.value.email) === appEmail) {
    apiProfile.value = {
      ...apiProfile.value,
      isSeller: status === 'Approved',
      sellerStatus: nextSellerStatus,
      storeName: status === 'Approved' ? apiProfile.value.storeName || app.name : apiProfile.value.storeName,
    }
  }
  flushSave()
  showToast(status === 'Approved' ? `${app.name} was approved.` : `${app.name}'s application was rejected.`)
}

let safetyReportSeq = 0

function logSafetyViolation(
  attempt: {
    action: 'create' | 'edit'
    productId?: number
    name: string
    description: string
    category: string
    condition: string
    price: number
    stock: number
  },
  moderation: ModerationResult,
): SafetyReport {
  const acc = currentAccount.value
  const sellerEmail = acc?.email ? normalizeEmail(acc.email) : ''
  const sellerName = acc?.name || sellerEmail || 'Campus seller'
  const sellerStudentId = acc?.studentNumber || ''
  const sellerStore = acc?.storeName || storeName.value || 'Campus store'
  const createdAt = new Date().toISOString()

  safetyReportSeq = (safetyReportSeq + 1) % 1000
  const id = Date.now() * 1000 + safetyReportSeq
  const report: SafetyReport = {
    id,
    fromApi: false,
    action: attempt.action,
    sellerAccountId: acc?.id,
    sellerApiId: acc?.apiId,
    sellerName,
    sellerEmail,
    sellerStudentId,
    storeName: sellerStore,
    productId: attempt.productId,
    productName: attempt.name.trim() || 'Untitled listing',
    productDescription: attempt.description.trim(),
    productCategory: attempt.category || 'Uncategorized',
    productCondition: attempt.condition || '',
    productPrice: Number.isFinite(attempt.price) ? attempt.price : 0,
    productStock: Number.isSafeInteger(attempt.stock) && attempt.stock >= 0 ? attempt.stock : 0,
    categories: moderation.categories,
    matchedKeywords: moderation.matchedKeywords,
    reason: moderation.reason,
    status: 'Pending',
    createdAt,
  }

  addLocalSafetyReport(report)

  // Also sync via the backend reports endpoint so admins on other devices receive it live.
  const activeToken = getApiToken()
  if (apiEnabled && activeToken) {
    const anchorProductId =
      (attempt.productId && attempt.productId > 0 ? attempt.productId : undefined) ??
      apiMyProducts.value[0]?.id ??
      apiProducts.value[0]?.id
    if (anchorProductId) {
      const encoded = encodeSafetyReportReason({
        action: report.action,
        sellerAccountId: report.sellerAccountId,
        sellerApiId: report.sellerApiId,
        sellerName: report.sellerName,
        sellerEmail: report.sellerEmail,
        sellerStudentId: report.sellerStudentId,
        storeName: report.storeName,
        productId: report.productId,
        productName: report.productName,
        productDescription: report.productDescription,
        productCategory: report.productCategory,
        productCondition: report.productCondition,
        productPrice: report.productPrice,
        productStock: report.productStock,
        categories: report.categories,
        matchedKeywords: report.matchedKeywords,
        reason: report.reason,
        createdAt: report.createdAt,
      })
      void api.reportProduct(activeToken, anchorProductId, encoded).catch(() => {})
    }
  }

  return report
}

async function setSafetyReportStatus(report: SafetyReport, status: SafetyReportStatus) {
  const reviewer = currentAccount.value?.name || 'Admin'
  saveSafetyReportStatus(report, status, reviewer)
  const activeToken = getApiToken()
  if (apiEnabled && activeToken && report.fromApi && (status === 'Action taken' || status === 'Dismissed')) {
    try {
      await api.resolveReport(activeToken, report.id)
      void loadAdminData(true, true)
    } catch {
      // Local status overlay already persisted.
    }
  }
  const label =
    status === 'Under review'
      ? 'Safety report marked under review.'
      : status === 'Action taken'
        ? 'Safety report marked as action taken.'
        : status === 'Dismissed'
          ? 'Safety report dismissed.'
          : 'Safety report reopened.'
  showToast(label)
}

function isSellerSuspended(email: string, apiId?: number): boolean {
  return isSellerSuspendedRecord(email, apiId)
}

async function suspendSellerAccount(target: {
  email: string
  apiId?: number
  accountId?: string
  name?: string
  reason?: string
  report?: SafetyReport
}) {
  if (!target.email.trim()) return
  recordSuspendedSeller({
    email: target.email,
    apiId: target.apiId,
    accountId: target.accountId,
    name: target.name,
    reason: target.reason,
  })
  if (target.report) {
    await setSafetyReportStatus(target.report, 'Action taken')
  }
  const matchedAcc = db.accounts.find((a) => normalizeEmail(a.email) === normalizeEmail(target.email))
  if (matchedAcc) {
    notify(
      matchedAcc.id,
      'Your seller privileges have been suspended by an administrator due to a safety policy violation.',
      'dashboard',
    )
    flushSave()
  }
  showToast(`${target.name || target.email} has been suspended from selling.`)
}

function unsuspendSellerAccount(target: { email: string; apiId?: number; name?: string }) {
  clearSuspendedSeller(target.email, target.apiId)
  const matchedAcc = db.accounts.find((a) => normalizeEmail(a.email) === normalizeEmail(target.email))
  if (matchedAcc) {
    notify(matchedAcc.id, 'Your seller privileges have been reinstated by an administrator.', 'dashboard')
    flushSave()
  }
  showToast(`${target.name || target.email}'s selling privileges were reinstated.`)
}

async function saveProduct(data: Omit<Product, 'id' | 'store' | 'rating'>, editing: Product | null): Promise<boolean> {
  if (isCurrentSellerSuspended.value) {
    showToast('Your selling privileges are currently suspended due to a safety policy violation.')
    return false
  }

  const cleanStock = Math.max(0, Math.floor(Number(data.stock)))
  const cleanPrice = Number(data.price)
  const moderation = checkProductSafety({
    name: data.name,
    description: data.description,
    category: data.category,
    condition: data.condition,
  })
  if (moderation.blocked) {
    logSafetyViolation(
      {
        action: editing ? 'edit' : 'create',
        productId: editing?.id,
        name: data.name,
        description: data.description ?? '',
        category: data.category,
        condition: data.condition,
        price: Number.isFinite(cleanPrice) ? cleanPrice : 0,
        stock: Number.isFinite(cleanStock) ? cleanStock : 0,
      },
      moderation,
    )
    showToast('Listing blocked: violates CampusCart safety rules. This attempt has been reported to admins.')
    return false
  }

  const normalizedImages = normalizeProductImages(data.images, data.image)
  const canonicalCategory = normalizeCategory(data.category)
  const cleanData = {
    ...data,
    category: canonicalCategory,
    price: Number.isFinite(cleanPrice) ? cleanPrice : 0,
    stock: Number.isFinite(cleanStock) ? cleanStock : 0,
    image: normalizedImages[0] ?? '',
    images: normalizedImages.length ? normalizedImages : undefined,
  }
  if (editing) {
    const activeToken = getApiToken()
    const serverCatId = resolveServerCategoryId(canonicalCategory, apiCategories.value)
    let updatedFromServer: Product | null = null
    if (apiEnabled && activeToken) {
      try {
        updatedFromServer = await api.updateProduct(activeToken, editing.id, {
          name: cleanData.name,
          description: cleanData.description ?? '',
          price: cleanData.price,
          stock: cleanData.stock,
          category: canonicalCategory,
          categoryId: serverCatId,
          images: normalizedImages,
        })
      } catch {
        // Keep persistent local override if backend does not support product editing yet.
      }
    }

    const patch: Partial<Product> = {
      ...cleanData,
      category: canonicalCategory,
      categoryId: serverCatId,
      stock: cleanData.stock,
    }
    Object.assign(editing, patch)
    const localTarget = db.products.find((p) => p.id === editing.id)
    if (localTarget) Object.assign(localTarget, patch)

    saveProductImages(editing.id, normalizedImages)
    saveProductOverride(editing.id, {
      name: cleanData.name,
      description: cleanData.description ?? '',
      price: cleanData.price,
      stock: cleanData.stock,
      baseServerStock: updatedFromServer?.stock,
      category: canonicalCategory,
      categoryId: serverCatId,
      condition: cleanData.condition,
    })

    if (apiProducts.value.some((p) => p.id === editing.id)) {
      apiProducts.value = apiProducts.value.map((p) => (p.id === editing.id ? { ...p, ...patch } : p))
    }
    if (apiMyProducts.value.some((p) => p.id === editing.id)) {
      apiMyProducts.value = apiMyProducts.value.map((p) => (p.id === editing.id ? { ...p, ...patch } : p))
    }
    flushSave()
    showToast('Your listing has been updated.')
    return true
  }

  const activeToken = getApiToken()
  if (apiEnabled && activeToken) {
    if (!apiCategories.value.length) {
      const liveCats = await api.listCategories().catch(() => [])
      if (liveCats.length) apiCategories.value = liveCats
    }
    const catId = resolveServerCategoryId(canonicalCategory, apiCategories.value)
    const payload = {
      name: cleanData.name,
      description: cleanData.description || `${cleanData.condition ? `${cleanData.condition} · ` : ''}${cleanData.name}`,
      price: cleanData.price,
      stock: cleanData.stock,
      category: canonicalCategory,
      categoryId: catId,
      images: normalizedImages,
    }
    const publishCreated = (created: Product | null) => {
      if (created) {
        const resolvedStore =
          created.store && created.store !== 'Campus seller'
            ? created.store
            : currentAccount.value?.storeName || created.store || 'Campus seller'
        const finalImages = normalizedImages.length
          ? normalizedImages
          : normalizeProductImages(created.images, created.image)
        const withImage: Product = {
          ...created,
          store: resolvedStore,
          category: canonicalCategory,
          categoryId: catId,
          condition: created.condition || cleanData.condition,
          image: finalImages[0] ?? '',
          images: finalImages.length ? finalImages : undefined,
        }
        saveProductImages(withImage.id, finalImages)
        saveProductOverride(withImage.id, {
          category: canonicalCategory,
          categoryId: catId,
          condition: withImage.condition,
        })
        apiProducts.value = [withImage, ...apiProducts.value.filter((p) => p.id !== withImage.id)]
        apiMyProducts.value = [withImage, ...apiMyProducts.value.filter((p) => p.id !== withImage.id)]
      }
      void loadCatalog(true, true)
      void loadSellerData()
      showToast('Your listing is now live on CampusCart.')
      return true
    }

    if (!currentAccount.value?.storeId) {
      await ensureSellerStore(currentAccount.value?.storeName || undefined).catch(() => null)
    }

    try {
      const created = await api.createProduct(activeToken, payload)
      return publishCreated(created)
    } catch (error) {
      if (error instanceof ApiError && /create a store|store first|no store/i.test(error.message)) {
        try {
          await ensureSellerStore(currentAccount.value?.storeName || undefined)
          const retried = await api.createProduct(activeToken, payload)
          return publishCreated(retried)
        } catch (retryError) {
          if (retryError instanceof ApiError && retryError.status === 403) {
            showToast('Your seller approval is active. Please sign out and sign back in once to finish setting up your store.')
          } else {
            showToast(retryError instanceof ApiError ? retryError.message : 'Could not publish listing.')
          }
          return false
        }
      }
      if (error instanceof ApiError && error.status === 403) {
        showToast('Your seller approval is active. Please sign out and sign back in once to publish products.')
      } else {
        showToast(error instanceof ApiError ? error.message : 'Could not publish listing.')
      }
      return false
    }
  }

  const newId = nextId(products.value.map((p) => p.id))
  saveProductImages(newId, normalizedImages)
  db.products.unshift({ ...cleanData, id: newId, store: storeName.value, rating: '' })
  flushSave()
  showToast('Your listing is now live on CampusCart.')
  return true
}

async function deleteProduct(product: Product) {
  const activeToken = getApiToken()
  if (apiEnabled && activeToken) {
    try {
      await api.deleteProduct(activeToken, product.id)
      clearProductOverride(product.id)
      apiProducts.value = apiProducts.value.filter((p) => p.id !== product.id)
      apiMyProducts.value = apiMyProducts.value.filter((p) => p.id !== product.id)
      void loadCatalog(true, true)
      if (isApprovedSeller.value) void loadSellerData()
      if (isAdmin.value) void loadAdminData(true, true)
      showToast(`${product.name} was deleted.`)
      return
    } catch (error) {
      showToast(error instanceof ApiError ? error.message : 'Could not delete product.')
      return
    }
  }
  clearProductOverride(product.id)
  const idx = db.products.findIndex((p) => p.id === product.id)
  if (idx !== -1) db.products.splice(idx, 1)
  flushSave()
  showToast(`${product.name} was deleted.`)
}

// ── Reports & messages ───────────────────────────────────────
async function addReport(product: Product, reason: string) {
  const activeToken = getApiToken()
  if (apiEnabled && activeToken) {
    try {
      await api.reportProduct(activeToken, product.id, reason)
    } catch {
      // Keep local report fallback if backend fails.
    }
  }
  db.reports.push({
    id: nextId(reports.value.map((r) => r.id)),
    name: product.name,
    reason,
    status: 'Pending',
    reporter: currentAccount.value?.name ?? 'Campus member',
  })
  showToast('Thank you. Your report was submitted.')
}

async function setReportStatus(report: ProductReport, status: ReportStatus) {
  const activeToken = getApiToken()
  if (apiEnabled && activeToken && report.fromApi && status === 'Resolved') {
    try {
      await api.resolveReport(activeToken, report.id)
      void loadAdminData(true, true)
    } catch (error) {
      showToast(error instanceof ApiError ? error.message : 'Could not resolve report.')
      return
    }
  }
  report.status = status
  if (apiReports.value.some((r) => r.id === report.id)) {
    apiReports.value = apiReports.value.map((r) => (r.id === report.id ? { ...r, status } : r))
  }
  showToast(status === 'Resolved' ? 'Report resolved.' : 'Report marked under review.')
}

function sendMessage(text: string) {
  const list = userData.value.messages
  list.push({ id: nextId(list.map((m) => m.id)), text, fromMe: true, time: 'Sent · just now' })
}

function markNotificationRead(n: AppNotification) {
  n.read = true
  const activeToken = getApiToken()
  if (apiEnabled && activeToken) {
    void api.markNotificationRead(activeToken, n.id).catch(() => {})
  }
}

function markAllRead() {
  notifications.value.forEach((n) => {
    if (!n.read) markNotificationRead(n)
  })
}

export function useMarketplace() {
  return {
    apiEnabled, apiCategories, apiStores, apiPayouts, adminDataStatus, adminDataError,
    adminApplicationsStatus, adminApplicationsError, hasApiToken,
    products, cart, orders, reports, safetyReports, vendors, approvedVendors, reviews, storeReviews, accounts, notifications, messages, savedIds,
    role, currentPage, selectedProduct, mobileMenuOpen, filters, modal, toast, pendingIntent, storageWorking,
    currentAccount, isSignedIn, isGuest, isAdmin, isApprovedSeller, isCurrentSellerSuspended, currentSellerSuspension, storeName, myApplication, rejectedApplication, unsubmittedApplication, unconfirmedPendingApplication,
    hasActiveFilters, filteredProducts, cartCount, cartSubtotal, unreadCount, hasUnreadMessages, pendingApplications, openReports, openSafetyReports,
    pendingOrders, completedOrders, lowStockProducts, myProducts, myOrders, storeOrders, visibleOrders,
    loadCatalog, loadAdminApplications, loadAdminData, loadBuyerData, loadSellerData, refreshAccountStatus,
    showToast, dismissToast, navigate, goBack, authLocation, explore, scrollToBrowse, setSellerMode, openProduct, requireAuth,
    finishApiLogin, logout, deleteCurrentAccount, adminDeleteUser, isEmailAlreadyRegistered, updateAccount, toggleSaved, resetFilters, showAllProducts, addToCart,
    buyNow, updateCartQty, removeFromCart, placeOrder, setOrderStatus, confirmOrder, isOrderItemReviewed, getUnreviewedItems, isOrderFullyReviewed, getReviewableOrderForProduct, submitReview, openModal, closeModal, submitApplication,
    cancelApplication, decideApplication, saveProduct, deleteProduct, addReport, setReportStatus, logSafetyViolation, setSafetyReportStatus, isSellerSuspended, suspendSellerAccount, unsuspendSellerAccount, sendMessage, markNotificationRead, markAllRead,
  }
}
