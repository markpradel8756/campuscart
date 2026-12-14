import { ref, shallowRef } from 'vue'
import { api, ApiError, apiEnabled } from '../services/api'
import type { ApiCategory, ApiPayout, ApiProfile, ApiStore } from '../services/api'
import type { Account, AppNotification, Order, Product, ProductReport, Review, SellerStatus, VendorApplication } from '../types'
import { isCollege, type College } from '../data/colleges'

export const apiProducts = shallowRef<Product[]>([])
export const apiCategories = shallowRef<ApiCategory[]>([])
export const apiStores = shallowRef<ApiStore[]>([])
export const catalogStatus = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
export const catalogSlow = ref(false)
export const catalogError = ref('')

// Admin & live user/seller data fetched from Render API
export const apiUsers = shallowRef<Account[]>([])
export const apiApplications = shallowRef<VendorApplication[]>([])
export const apiReports = shallowRef<ProductReport[]>([])
export const apiMyProducts = shallowRef<Product[]>([])
export const apiMyOrders = shallowRef<Order[]>([])
export const apiStoreOrders = shallowRef<Order[]>([])
export const apiPayouts = shallowRef<ApiPayout[]>([])
export const apiStoreReviews = shallowRef<Review[]>([])
export const apiNotifications = shallowRef<AppNotification[]>([])

export const adminDataStatus = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
export const adminDataError = ref('')
export const adminApplicationsStatus = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
export const adminApplicationsError = ref('')
let applicationsRequestId = 0

export async function loadCatalog(force = false) {
  if (!apiEnabled) return
  if (!force && (catalogStatus.value === 'loading' || catalogStatus.value === 'ready')) return
  catalogStatus.value = 'loading'
  catalogSlow.value = false
  catalogError.value = ''
  try {
    const [prods, cats, stores] = await Promise.all([
      api.listProducts(() => { catalogSlow.value = true }),
      api.listCategories().catch(() => [] as ApiCategory[]),
      api.listStores().catch(() => [] as ApiStore[]),
    ])
    apiProducts.value = prods
    if (cats.length) apiCategories.value = cats
    if (stores.length) apiStores.value = stores
    catalogStatus.value = 'ready'
  } catch (error) {
    catalogError.value = error instanceof ApiError ? error.message : 'Could not load products. Please try again.'
    catalogStatus.value = 'error'
  }
}

export async function loadAdminApplications(force = false) {
  const activeToken = getApiToken()
  if (!apiEnabled || !activeToken || !apiProfile.value?.isAdmin) return
  if (!force && adminApplicationsStatus.value === 'loading') return

  const requestId = ++applicationsRequestId
  adminApplicationsStatus.value = 'loading'
  adminApplicationsError.value = ''
  try {
    const applications = await api.listApplications(activeToken)
    if (requestId !== applicationsRequestId || activeToken !== getApiToken()) return
    apiApplications.value = applications
    adminApplicationsStatus.value = 'ready'
  } catch (error) {
    if (requestId !== applicationsRequestId || activeToken !== getApiToken()) return
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      apiApplications.value = []
    }
    adminApplicationsError.value = error instanceof Error ? error.message : 'Please try again.'
    adminApplicationsStatus.value = 'error'
  }
}

export async function loadAdminData(force = false) {
  const activeToken = getApiToken()
  if (!apiEnabled || !activeToken) return
  void loadAdminApplications()
  if (!force && adminDataStatus.value === 'loading') return
  adminDataStatus.value = 'loading'
  adminDataError.value = ''
  try {
    const [usersRes, reportsRes, storesRes, productsRes] = await Promise.allSettled([
      api.listUsers(activeToken),
      api.listReports(activeToken),
      api.listStores(),
      api.listProducts(),
    ])

    const errors: string[] = []
    if (usersRes.status === 'fulfilled') apiUsers.value = usersRes.value
    else errors.push(usersRes.reason instanceof Error ? usersRes.reason.message : 'Could not load users.')

    if (reportsRes.status === 'fulfilled') apiReports.value = reportsRes.value
    else errors.push(reportsRes.reason instanceof Error ? reportsRes.reason.message : 'Could not load reports.')

    if (storesRes.status === 'fulfilled') apiStores.value = storesRes.value
    if (productsRes.status === 'fulfilled') {
      apiProducts.value = productsRes.value
      catalogStatus.value = 'ready'
    }

    // Attach owned store names to users list using live stores
    if (apiUsers.value.length && apiStores.value.length) {
      const storeByOwner = new Map(apiStores.value.map((s) => [s.ownerId, s]))
      apiUsers.value = apiUsers.value.map((u) => {
        const owned = u.apiId ? storeByOwner.get(u.apiId) : undefined
        const college = readApiCollege(u.email)
        return {
          ...u,
          college: college ?? u.college,
          storeId: owned?.id ?? u.storeId,
          storeName: owned?.name || u.storeName,
          sellerStatus: owned ? 'approved' : u.sellerStatus,
        }
      })
    } else if (apiUsers.value.length) {
      apiUsers.value = apiUsers.value.map((u) => ({
        ...u,
        college: readApiCollege(u.email) ?? u.college,
      }))
    }

    adminDataError.value = errors.join(' ')
    adminDataStatus.value = errors.length && !apiUsers.value.length ? 'error' : 'ready'
  } catch (error) {
    adminDataError.value = error instanceof Error ? error.message : 'Could not load admin data.'
    adminDataStatus.value = 'error'
  }
}

let statusRefresh: Promise<void> | undefined

function hasApprovalNotification(notifications: AppNotification[]): boolean {
  return notifications.some((n) => {
    const t = n.text.toLowerCase()
    const isSellerRelated = t.includes('seller') || t.includes('store') || t.includes('vendor') || t.includes('application')
    const isApproved = t.includes('approved') && !t.includes('not approved') && !t.includes('wasn’t approved') && !t.includes("wasn't approved") && !t.includes('rejected')
    return isSellerRelated && isApproved
  })
}

/**
 * Re-fetches the signed-in user's latest role, store, and seller application status from the backend DB.
 * Uses GET /users/:id alongside GET /auth/profile so approvals take effect even if the JWT payload is stale.
 */
export function refreshAccountStatus(): Promise<void> {
  const activeToken = getApiToken()
  const current = apiProfile.value
  if (!apiEnabled || !activeToken || !current) return Promise.resolve()
  if (statusRefresh) return statusRefresh

  const savedToken = activeToken
  statusRefresh = (async () => {
    const [profileRes, userRes, storesRes, notifRes] = await Promise.allSettled([
      api.profile(savedToken),
      /^\d+$/.test(current.id) ? api.getUser(current.id, savedToken) : Promise.resolve(null),
      api.listStores(),
      api.getNotifications(savedToken),
    ])

    if (token !== savedToken || !apiProfile.value) return

    const freshProfile = profileRes.status === 'fulfilled' ? profileRes.value : null
    const dbUser = userRes.status === 'fulfilled' ? userRes.value : null
    if (storesRes.status === 'fulfilled') apiStores.value = storesRes.value
    if (notifRes.status === 'fulfilled') apiNotifications.value = notifRes.value

    const base = freshProfile ?? apiProfile.value
    const numericId = Number(base.id)
    const ownedStore = Number.isSafeInteger(numericId)
      ? apiStores.value.find((s) => s.ownerId === numericId)
      : undefined

    const resolvedStoreId = ownedStore?.id ?? dbUser?.storeId ?? base.storeId
    const resolvedStoreName = ownedStore?.name || dbUser?.storeName || base.storeName || undefined

    const notifApproved = hasApprovalNotification(apiNotifications.value)
    let resolvedSellerStatus: SellerStatus | undefined =
      dbUser?.sellerStatus && dbUser.sellerStatus !== 'none'
        ? dbUser.sellerStatus
        : freshProfile?.sellerStatus && freshProfile.sellerStatus !== 'none'
          ? freshProfile.sellerStatus
          : base.sellerStatus

    if (
      resolvedStoreName ||
      dbUser?.sellerStatus === 'approved' ||
      freshProfile?.isSeller ||
      freshProfile?.sellerStatus === 'approved' ||
      notifApproved
    ) {
      resolvedSellerStatus = 'approved'
    }

    const updated: ApiProfile & { college?: College } = {
      id: base.id,
      email: base.email,
      name: dbUser?.name && dbUser.name !== base.email ? dbUser.name : base.name,
      studentNumber: dbUser?.studentNumber || base.studentNumber,
      isAdmin: dbUser?.isAdmin === true || base.isAdmin === true,
      isSeller: resolvedSellerStatus === 'approved',
      sellerStatus: resolvedSellerStatus,
      storeId: resolvedStoreId,
      storeName: resolvedStoreName,
      college: readApiCollege(base.email) ?? apiProfile.value.college,
    }

    saveApiProfileCache(updated)
    apiProfile.value = updated
  })().finally(() => {
    statusRefresh = undefined
  })

  return statusRefresh
}

export async function loadBuyerData() {
  const activeToken = getApiToken()
  if (!apiEnabled || !activeToken) return
  const buyerId = apiProfile.value ? `api-${apiProfile.value.id}` : ''
  const [ordersRes] = await Promise.allSettled([
    api.getMyOrders(activeToken, buyerId),
    refreshAccountStatus(),
  ])
  if (ordersRes.status === 'fulfilled') apiMyOrders.value = ordersRes.value
}

export async function loadSellerData() {
  const activeToken = getApiToken()
  if (!apiEnabled || !activeToken) return
  const [myProdsRes, storeOrdersRes, payoutsRes, reviewsRes, catsRes] = await Promise.allSettled([
    api.listMyProducts(activeToken),
    api.getStoreOrders(activeToken),
    api.getPayouts(activeToken),
    api.getStoreReviews(activeToken),
    api.listCategories(),
  ])
  if (myProdsRes.status === 'fulfilled') apiMyProducts.value = myProdsRes.value
  if (storeOrdersRes.status === 'fulfilled') apiStoreOrders.value = storeOrdersRes.value
  if (payoutsRes.status === 'fulfilled') apiPayouts.value = payoutsRes.value
  if (reviewsRes.status === 'fulfilled') apiStoreReviews.value = reviewsRes.value
  if (catsRes.status === 'fulfilled' && catsRes.value.length) apiCategories.value = catsRes.value
}

const tokenKey = 'campuscart-api-token'
const localSessionKey = 'campuscart-api-local-session'
const normalizeEmail = (email: string) => email.trim().toLowerCase()
const collegeKey = (email: string) => `campuscart-api-college:${normalizeEmail(email)}`
const profileKey = (email: string) => `campuscart-api-profile:${normalizeEmail(email)}`
const resetKey = (email: string) => `campuscart-api-reset:${normalizeEmail(email)}`

export function saveApiCollege(email: string, college: College) {
  try {
    localStorage.setItem(collegeKey(email), college)
  } catch {
    // Ignore storage errors.
  }
}

function readApiCollege(email: string): College | undefined {
  try {
    const college = localStorage.getItem(collegeKey(email))
    return isCollege(college) ? college : undefined
  } catch {
    return undefined
  }
}

const SELLER_STATUS_VALUES = new Set<SellerStatus>(['none', 'pending', 'approved', 'rejected'])
const asSellerStatus = (v: unknown): SellerStatus | undefined =>
  typeof v === 'string' && SELLER_STATUS_VALUES.has(v as SellerStatus) ? (v as SellerStatus) : undefined

export function saveApiProfileCache(profile: ApiProfile) {
  try {
    localStorage.setItem(profileKey(profile.email), JSON.stringify({
      id: profile.id,
      name: profile.name,
      email: normalizeEmail(profile.email),
      studentNumber: profile.studentNumber,
      isAdmin: profile.isAdmin === true,
      isSeller: profile.isSeller === true,
      sellerStatus: profile.sellerStatus,
      storeName: profile.storeName,
      storeId: profile.storeId,
    }))
  } catch {
    // Ignore storage errors.
  }
}

function readApiProfileCache(email: string): ApiProfile | null {
  try {
    const raw = localStorage.getItem(profileKey(email))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<ApiProfile>
    if (!parsed || typeof parsed.email !== 'string') return null
    const sellerStatus = asSellerStatus(parsed.sellerStatus) ?? (parsed.isSeller === true ? 'approved' : undefined)
    return {
      id: typeof parsed.id === 'string' && parsed.id ? parsed.id : `local-${normalizeEmail(email)}`,
      name: typeof parsed.name === 'string' && parsed.name ? parsed.name : parsed.email,
      email: normalizeEmail(parsed.email),
      studentNumber: typeof parsed.studentNumber === 'string' ? parsed.studentNumber : '',
      isAdmin: parsed.isAdmin === true,
      isSeller: parsed.isSeller === true || sellerStatus === 'approved',
      sellerStatus,
      storeName: typeof parsed.storeName === 'string' ? parsed.storeName : undefined,
      storeId: typeof parsed.storeId === 'number' ? parsed.storeId : undefined,
    }
  } catch {
    return null
  }
}

async function hashPassword(email: string, password: string): Promise<string> {
  const input = `${normalizeEmail(email)}:${password}`
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(input)
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  }
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`
}

export async function saveApiPasswordReset(email: string, newPassword: string): Promise<boolean> {
  try {
    const hash = await hashPassword(email, newPassword)
    localStorage.setItem(resetKey(email), hash)
    return true
  } catch {
    return false
  }
}

export function clearApiPasswordReset(email: string) {
  try {
    localStorage.removeItem(resetKey(email))
  } catch {
    // Ignore storage errors.
  }
}

export function hasApiPasswordReset(email: string): boolean {
  try {
    return localStorage.getItem(resetKey(email)) !== null
  } catch {
    return false
  }
}

export async function verifyApiPasswordReset(email: string, password: string): Promise<ApiProfile | null> {
  try {
    const saved = localStorage.getItem(resetKey(email))
    if (!saved) return null
    const hash = await hashPassword(email, password)
    if (hash !== saved) return null
    const normalized = normalizeEmail(email)
    const cached = readApiProfileCache(normalized)
    if (cached) return cached
    return {
      id: `local-${normalized}`,
      name: normalized.split('@')[0] || normalized,
      email: normalized,
      studentNumber: '',
      isAdmin: false,
    }
  } catch {
    return null
  }
}

function readToken() {
  try {
    return sessionStorage.getItem(tokenKey) ?? ''
  } catch {
    return ''
  }
}

function readLocalSession(): ApiProfile | null {
  try {
    const raw = sessionStorage.getItem(localSessionKey)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<ApiProfile>
    if (!parsed || typeof parsed.email !== 'string') return null
    const sellerStatus = asSellerStatus(parsed.sellerStatus) ?? (parsed.isSeller === true ? 'approved' : undefined)
    return {
      id: typeof parsed.id === 'string' && parsed.id ? parsed.id : `local-${normalizeEmail(parsed.email)}`,
      name: typeof parsed.name === 'string' && parsed.name ? parsed.name : parsed.email,
      email: normalizeEmail(parsed.email),
      studentNumber: typeof parsed.studentNumber === 'string' ? parsed.studentNumber : '',
      isAdmin: parsed.isAdmin === true,
      isSeller: parsed.isSeller === true || sellerStatus === 'approved',
      sellerStatus,
      storeName: typeof parsed.storeName === 'string' ? parsed.storeName : undefined,
      storeId: typeof parsed.storeId === 'number' ? parsed.storeId : undefined,
    }
  } catch {
    return null
  }
}

let token = apiEnabled ? readToken() : ''
export const hasApiToken = ref(Boolean(token))
const initialLocalProfile = apiEnabled && !token ? readLocalSession() : null
export const apiProfile = shallowRef<(ApiProfile & { college?: College }) | null>(
  initialLocalProfile ? { ...initialLocalProfile, college: readApiCollege(initialLocalProfile.email) } : null,
)
export const sessionStatus = ref<'idle' | 'loading' | 'ready' | 'error'>(token ? 'idle' : 'ready')
let restoration: Promise<void> | undefined

export function getApiToken(): string {
  return token
}

export function purgeApiAccountCache(email: string) {
  try {
    localStorage.removeItem(collegeKey(email))
    localStorage.removeItem(profileKey(email))
    localStorage.removeItem(resetKey(email))
  } catch {
    // Ignore storage errors.
  }
  setApiSession('', null)
}

export function setApiSession(newToken: string, profile: ApiProfile | null) {
  if (token !== newToken || !profile?.isAdmin) clearAdminApplications()
  token = newToken
  hasApiToken.value = Boolean(newToken)
  if (profile) saveApiProfileCache(profile)
  apiProfile.value = profile && { ...profile, college: readApiCollege(profile.email) }
  sessionStatus.value = 'ready'
  if (!profile) {
    apiUsers.value = []
    apiReports.value = []
    apiMyProducts.value = []
    apiMyOrders.value = []
    apiStoreOrders.value = []
    apiPayouts.value = []
    apiStoreReviews.value = []
    apiNotifications.value = []
    adminDataStatus.value = 'idle'
    adminDataError.value = ''
  }
  try {
    sessionStorage.removeItem(localSessionKey)
    if (newToken) sessionStorage.setItem(tokenKey, newToken)
    else sessionStorage.removeItem(tokenKey)
  } catch {
    // Ignore storage errors.
  }
  if (newToken && profile) {
    void loadBuyerData()
    if (profile.isAdmin) void loadAdminData(true)
    if (profile.isSeller) void loadSellerData()
  }
}

export function setLocalApiSession(profile: ApiProfile) {
  clearAdminApplications()
  token = ''
  hasApiToken.value = false
  saveApiProfileCache(profile)
  apiProfile.value = { ...profile, college: readApiCollege(profile.email) }
  sessionStatus.value = 'ready'
  try {
    sessionStorage.removeItem(tokenKey)
    sessionStorage.setItem(localSessionKey, JSON.stringify(profile))
  } catch {
    // Ignore storage errors.
  }
}

function clearAdminApplications() {
  applicationsRequestId++
  apiApplications.value = []
  adminApplicationsStatus.value = 'idle'
  adminApplicationsError.value = ''
}

export function restoreApiSession(): Promise<void> | undefined {
  if (!token || sessionStatus.value === 'ready') return
  if (restoration) return restoration
  const savedToken = token
  sessionStatus.value = 'loading'
  restoration = api.profile(savedToken).then(
    (profile) => {
      if (token === savedToken) setApiSession(savedToken, profile)
    },
    (error: unknown) => {
      if (token !== savedToken) return
      if (error instanceof ApiError && error.status === 401) setApiSession('', null)
      else sessionStatus.value = 'error'
    },
  ).finally(() => { restoration = undefined })
  return restoration
}
