import { computed, nextTick, reactive, ref, shallowRef, toRef, watch } from 'vue'
import type { Router } from 'vue-router'
import type {
  Account,
  CartItem,
  ModalName,
  Order,
  OrderStatus,
  Page,
  PendingIntent,
  Product,
  ProductReport,
  ReportStatus,
  RoutePage,
  SortOption,
  UserData,
  UserRole,
  VendorApplication,
} from '../types'
import { CAMPUSES, DEPARTMENTS, createUserData } from '../data/constants'
import { loadState, saveState } from './persistence'
import { pathFor, safeRedirect } from '../router/paths'
import { api, apiEnabled } from '../services/api'
import { apiProducts, apiProfile, getApiToken, purgeApiAccountCache, setApiSession } from './apiState'

const loaded = loadState()
const db = reactive(loaded.state)

const products = computed<Product[]>(() => {
  if (!apiEnabled || !apiProducts.value.length) return db.products
  const ids = new Set(apiProducts.value.map((p) => p.id))
  return [...apiProducts.value, ...db.products.filter((p) => !ids.has(p.id))]
})
const orders = toRef(db, 'orders')
const reports = toRef(db, 'reports')
const vendors = toRef(db, 'vendors')
const reviews = toRef(db, 'reviews')
const accounts = toRef(db, 'accounts')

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
  vendor: VendorApplication | null
  vendorAction: 'approve' | 'reject'
}

const modal = reactive<ModalState>({ name: null, product: null, order: null, vendor: null, vendorAction: 'approve' })

const toast = ref<{ id: number; message: string } | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | undefined

const nextId = (values: number[]) => values.reduce((m, v) => Math.max(m, v), 0) + 1
const normalizeEmail = (email: string) => email.trim().toLowerCase()
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

// ── Session & roles ──────────────────────────────────────────
function syncApiAccount(profile: typeof apiProfile.value) {
  if (!profile) return
  const email = normalizeEmail(profile.email)
  let acc = db.accounts.find((a) => a.email.toLowerCase() === email)
  if (acc) {
    if (profile.name && profile.name !== email) acc.name = profile.name
    if (profile.studentNumber) acc.studentNumber = profile.studentNumber
    if (profile.college) acc.college = profile.college
    if (profile.isAdmin !== undefined) acc.isAdmin = profile.isAdmin
  } else {
    acc = {
      id: `api-${profile.id}`,
      name: profile.name || email,
      email,
      studentNumber: profile.studentNumber,
      college: profile.college,
      department: DEPARTMENTS[0] as string,
      campus: CAMPUSES[0] as string,
      notificationsOn: true,
      sellerStatus: 'none',
      isAdmin: profile.isAdmin === true,
      storeName: '',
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
const isAdmin = computed(() => currentAccount.value?.isAdmin === true)
const isSignedIn = computed(() => currentAccount.value !== null)
const isGuest = computed(() => !isSignedIn.value)
const isApprovedSeller = computed(() => currentAccount.value?.sellerStatus === 'approved')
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
    return product ? [{ product, qty: Math.min(line.qty, Math.max(product.stock, 1)) }] : []
  }),
)
const savedIds = computed(() => userData.value.saved)
const messages = computed(() => userData.value.messages)
const notifications = computed(() => userData.value.notifications)

// ── Derived data ─────────────────────────────────────────────
const hasActiveFilters = computed(() => filters.condition !== '' || filters.maxPrice !== '')

const filteredProducts = computed(() => {
  const query = filters.search.trim().toLowerCase()
  const max = filters.maxPrice === '' ? null : Number(filters.maxPrice)
  const result = products.value.filter((p) => {
    if (query && !p.name.toLowerCase().includes(query) && !p.store.toLowerCase().includes(query)) return false
    if (filters.category !== 'All items' && p.category !== filters.category) return false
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

const myProducts = computed(() => products.value.filter((p) => storeName.value && p.store === storeName.value))
const myOrders = computed(() => db.orders.filter((o) => o.buyerId === currentAccount.value?.id))
const storeOrders = computed(() => db.orders.filter((o) => o.items.some((i) => storeName.value && i.product.store === storeName.value)))
const visibleOrders = computed(() => (role.value === 'Admin' ? db.orders : role.value === 'Seller' ? storeOrders.value : myOrders.value))
const storeReviews = computed(() => db.reviews.filter((r) => storeName.value && r.store === storeName.value))

const pendingApplications = computed(() => db.vendors.filter((v) => v.status === 'Pending').length)
const openReports = computed(() => db.reports.filter((r) => r.status !== 'Resolved').length)
const pendingOrders = computed(() => storeOrders.value.filter((o) => o.status === 'Pending').length)
const completedOrders = computed(() => storeOrders.value.filter((o) => o.status === 'Completed').length)
const lowStockProducts = computed(() => myProducts.value.filter((p) => p.stock <= 2))
const myApplication = computed(() => {
  const id = currentAccount.value?.id
  return id ? [...db.vendors].reverse().find((v) => v.accountId === id) ?? null : null
})

// ── Persistence ──────────────────────────────────────────────
let saveTimer: ReturnType<typeof setTimeout> | undefined
function flushSave() {
  clearTimeout(saveTimer)
  saveTimer = undefined
  storageWorking.value = saveState(db)
}
watch(
  db,
  () => {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(flushSave, 120)
  },
  { deep: true },
)
window.addEventListener('pagehide', () => saveTimer !== undefined && flushSave())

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
  await replace(intent?.type === 'buy-now' && product ? '/checkout' : safeRedirect(redirect))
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

function updateAccount(changes: Partial<Account>): string | null {
  const acc = currentAccount.value
  if (!acc) return 'Please sign in first.'
  if (changes.email) {
    const e = normalizeEmail(changes.email)
    if (db.accounts.some((a) => a.id !== acc.id && a.email.toLowerCase() === e)) return 'Another account already uses this email.'
    changes.email = e
  }
  const oldStore = acc.storeName
  Object.assign(acc, changes)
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

function addToCartInternal(product: Product, qty: number, announce = true) {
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
  line.qty = Math.max(1, Math.min(product.stock, qty))
}

function removeFromCart(productId: number) {
  const lines = userData.value.cart
  const index = lines.findIndex((l) => l.productId === productId)
  if (index !== -1) lines.splice(index, 1)
}

function placeOrder(payment: string, location: string, time: string) {
  const acc = currentAccount.value
  if (!acc) return []
  const byStore = new Map<string, CartItem[]>()
  for (const item of cart.value) {
    const group = byStore.get(item.product.store) ?? []
    group.push({ product: { ...item.product }, qty: item.qty })
    byStore.set(item.product.store, group)
  }
  let n = nextId(db.orders.map((o) => Number(o.id.replace(/\D/g, '')) || 0))
  const created: Order[] = [...byStore.values()].map((items) => ({
    id: `CM-${n++}`,
    items,
    status: 'Pending',
    payment,
    location,
    time,
    buyerId: acc.id,
    buyerName: acc.name,
  }))
  db.orders.unshift(...created)
  userData.value.cart.splice(0)
  notify(acc.id, `Your order${created.length > 1 ? 's' : ''} ${created.map((o) => o.id).join(', ')} ${created.length > 1 ? 'were' : 'was'} placed.`, 'orders')
  void Promise.resolve(replace('/orders')).then(() => openModal('order-success'))
  return created
}

const STATUS_NOTES: Partial<Record<OrderStatus, string>> = {
  Confirmed: 'was confirmed by the seller.',
  'Ready for Pickup': 'is ready for pickup.',
  Cancelled: 'was cancelled.',
}

function setOrderStatus(order: Order, status: OrderStatus, message: string) {
  order.status = status
  const note = STATUS_NOTES[status]
  if (note && order.buyerId !== currentAccount.value?.id) notify(order.buyerId, `Your order ${order.id} ${note}`, 'orders')
  showToast(message)
}

function submitReview(order: Order, rating: number, text: string) {
  order.reviewed = true
  const first = order.items[0]?.product
  db.reviews.unshift({
    id: nextId(db.reviews.map((r) => r.id)),
    orderId: order.id,
    store: first?.store ?? 'Campus store',
    productName: first?.name ?? 'Campus item',
    rating,
    text,
    author: currentAccount.value?.name ?? order.buyerName,
    date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
  })
  showToast('Thank you for your review!')
}

// ── Modals ───────────────────────────────────────────────────
function openModal(name: ModalName, payload: Partial<Omit<ModalState, 'name'>> = {}) {
  modal.product = payload.product ?? null
  modal.order = payload.order ?? null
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
}

function submitApplication(data: ApplicationInput) {
  const acc = currentAccount.value
  if (!acc) return
  db.vendors.push({
    id: nextId(db.vendors.map((v) => v.id)),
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
  })
  acc.sellerStatus = 'pending'
  acc.storeType = data.type
  notify(acc.id, `Your seller application for “${data.name.trim()}” was submitted for review.`, 'sell')
  showToast('Application submitted for review.')
}

function decideApplication(app: VendorApplication, status: 'Approved' | 'Rejected') {
  app.status = status
  const acc = app.accountId ? db.accounts.find((a) => a.id === app.accountId) : null
  if (acc) {
    acc.sellerStatus = status === 'Approved' ? 'approved' : 'rejected'
    if (status === 'Approved') acc.storeName = app.name
    notify(acc.id, status === 'Approved' ? `Your store “${app.name}” was approved. Seller tools are unlocked!` : `Your seller application for “${app.name}” wasn’t approved this time.`, 'sell')
  }
  showToast(status === 'Approved' ? `${app.name} was approved.` : `${app.name}'s application was rejected.`)
}

function saveProduct(data: Omit<Product, 'id' | 'store' | 'rating'>, editing: Product | null) {
  if (editing) {
    Object.assign(editing, data)
    showToast('Your listing has been updated.')
  } else {
    db.products.unshift({ ...data, id: nextId(products.value.map((p) => p.id)), store: storeName.value, rating: '' })
    showToast('Your listing is now live on CampusCart.')
  }
}

// ── Reports & messages ───────────────────────────────────────
function addReport(name: string, reason: string) {
  db.reports.push({
    id: nextId(db.reports.map((r) => r.id)),
    name,
    reason,
    status: 'Pending',
    reporter: currentAccount.value?.name ?? 'Campus member',
  })
  showToast('Thank you. Your report was submitted.')
}

function setReportStatus(report: ProductReport, status: ReportStatus) {
  report.status = status
  showToast(status === 'Resolved' ? 'Report resolved.' : 'Report marked under review.')
}

function sendMessage(text: string) {
  const list = userData.value.messages
  list.push({ id: nextId(list.map((m) => m.id)), text, fromMe: true, time: 'Sent · just now' })
}

function markAllRead() {
  notifications.value.forEach((n) => (n.read = true))
}

export function useMarketplace() {
  return {
    apiEnabled, products, cart, orders, reports, vendors, reviews, storeReviews, accounts, notifications, messages, savedIds,
    role, currentPage, selectedProduct, mobileMenuOpen, filters, modal, toast, pendingIntent, storageWorking,
    currentAccount, isSignedIn, isGuest, isAdmin, isApprovedSeller, storeName, myApplication,
    hasActiveFilters, filteredProducts, cartCount, cartSubtotal, unreadCount, pendingApplications, openReports,
    pendingOrders, completedOrders, lowStockProducts, myProducts, myOrders, storeOrders, visibleOrders,
    showToast, dismissToast, navigate, goBack, authLocation, explore, scrollToBrowse, setSellerMode, openProduct, requireAuth,
    finishApiLogin, logout, deleteCurrentAccount, updateAccount, toggleSaved, resetFilters, showAllProducts, addToCart,
    buyNow, updateCartQty, removeFromCart, placeOrder, setOrderStatus, submitReview, openModal, closeModal, submitApplication,
    decideApplication, saveProduct, addReport, setReportStatus, sendMessage, markAllRead,
  }
}
