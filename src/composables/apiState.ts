import { ref, shallowRef } from 'vue'
import { api, ApiError, apiEnabled } from '../services/api'
import type { ApiCategory, ApiPayout, ApiProfile, ApiStore } from '../services/api'
import type {
  Account,
  AppNotification,
  GCashPaymentDetails,
  Order,
  OrderStatus,
  Product,
  ProductReport,
  Review,
  SafetyReport,
  SafetyReportStatus,
  SellerStatus,
  VendorApplication,
} from '../types'
import { isCollege, type College } from '../data/colleges'
import { normalizeCategory } from '../data/categories'
import { normalizeProductImages } from '../data/constants'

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
export const apiSafetyReports = shallowRef<SafetyReport[]>([])
export const apiMyProducts = shallowRef<Product[]>([])
export const apiMyOrders = shallowRef<Order[]>([])
export const apiStoreOrders = shallowRef<Order[]>([])
export const apiPayouts = shallowRef<ApiPayout[]>([])
export const apiStoreReviews = shallowRef<Review[]>([])
export const apiNotifications = shallowRef<AppNotification[]>([])
export const unreadMessageCount = ref(0)

export const adminDataStatus = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
export const adminDataError = ref('')
export const adminApplicationsStatus = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
export const adminApplicationsError = ref('')
let applicationsRequestId = 0

export interface RejectedApplicationRecord {
  id: number
  email: string
  storeName: string
  rejectedAt: number
}

interface RejectedApplicationsStore {
  ids: number[]
  byEmail: Record<string, RejectedApplicationRecord>
}

const rejectedAppsKey = 'campuscart-rejected-applications'
const approvedAppsKey = 'campuscart-approved-applications'
const productImagesKey = 'campuscart-product-images'
const productUpdatesKey = 'campuscart-product-updates'
const removedUsersKey = 'campuscart-removed-users'
const orderUpdatesKey = 'campuscart-order-updates'
const safetyReportsKey = 'campuscart-safety-reports'
const safetyStatusesKey = 'campuscart-safety-report-statuses'
const suspendedSellersKey = 'campuscart-suspended-sellers'
export const rejectedAppsVersion = ref(0)
export const approvedAppsVersion = ref(0)
export const safetyReportsVersion = ref(0)
export const suspendedSellersVersion = ref(0)

export interface SuspendedSellerRecord {
  email: string
  apiId?: number
  accountId?: string
  name: string
  reason: string
  suspendedAt: string
}

const VALID_SAFETY_STATUSES = new Set<SafetyReportStatus>(['Pending', 'Under review', 'Action taken', 'Dismissed'])

function readLocalSafetyReports(): SafetyReport[] {
  try {
    const raw = localStorage.getItem(safetyReportsKey)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const out: SafetyReport[] = []
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue
      const r = item as Partial<SafetyReport>
      if (typeof r.id !== 'number' || typeof r.productName !== 'string') continue
      const status = typeof r.status === 'string' && VALID_SAFETY_STATUSES.has(r.status as SafetyReportStatus)
        ? (r.status as SafetyReportStatus)
        : 'Pending'
      out.push({
        id: r.id,
        fromApi: r.fromApi === true,
        action: r.action === 'edit' ? 'edit' : 'create',
        sellerAccountId: typeof r.sellerAccountId === 'string' ? r.sellerAccountId : undefined,
        sellerApiId: typeof r.sellerApiId === 'number' && Number.isSafeInteger(r.sellerApiId) ? r.sellerApiId : undefined,
        sellerName: typeof r.sellerName === 'string' ? r.sellerName : 'Campus seller',
        sellerEmail: typeof r.sellerEmail === 'string' ? r.sellerEmail.trim().toLowerCase() : '',
        sellerStudentId: typeof r.sellerStudentId === 'string' ? r.sellerStudentId : '',
        storeName: typeof r.storeName === 'string' ? r.storeName : 'Campus store',
        productId: typeof r.productId === 'number' && Number.isSafeInteger(r.productId) ? r.productId : undefined,
        productName: r.productName,
        productDescription: typeof r.productDescription === 'string' ? r.productDescription : '',
        productCategory: typeof r.productCategory === 'string' ? r.productCategory : 'Uncategorized',
        productCondition: typeof r.productCondition === 'string' ? r.productCondition : '',
        productPrice: typeof r.productPrice === 'number' && Number.isFinite(r.productPrice) ? r.productPrice : 0,
        productStock: typeof r.productStock === 'number' && Number.isSafeInteger(r.productStock) ? r.productStock : 0,
        categories: Array.isArray(r.categories) ? r.categories.filter((c): c is string => typeof c === 'string') : [],
        matchedKeywords: Array.isArray(r.matchedKeywords) ? r.matchedKeywords.filter((k): k is string => typeof k === 'string') : [],
        reason: typeof r.reason === 'string' ? r.reason : 'Blocked prohibited listing.',
        status,
        createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString(),
        reviewedAt: typeof r.reviewedAt === 'string' ? r.reviewedAt : undefined,
        reviewedBy: typeof r.reviewedBy === 'string' ? r.reviewedBy : undefined,
      })
    }
    return out
  } catch {
    return []
  }
}

export const localSafetyReports = shallowRef<SafetyReport[]>(readLocalSafetyReports())

function writeLocalSafetyReports(list: SafetyReport[]) {
  localSafetyReports.value = list
  try {
    localStorage.setItem(safetyReportsKey, JSON.stringify(list))
  } catch {
    // Ignore storage errors.
  }
  safetyReportsVersion.value++
}

export function addLocalSafetyReport(report: SafetyReport) {
  const current = readLocalSafetyReports()
  const next = [report, ...current.filter((r) => r.id !== report.id)].slice(0, 150)
  writeLocalSafetyReports(next)
}

interface SafetyStatusOverlay {
  status: SafetyReportStatus
  reviewedAt?: string
  reviewedBy?: string
}

function readSafetyStatusOverlays(): Record<string, SafetyStatusOverlay> {
  try {
    const raw = localStorage.getItem(safetyStatusesKey)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: Record<string, SafetyStatusOverlay> = {}
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (!v || typeof v !== 'object') continue
        const obj = v as Partial<SafetyStatusOverlay>
        if (typeof obj.status === 'string' && VALID_SAFETY_STATUSES.has(obj.status as SafetyReportStatus)) {
          out[k] = {
            status: obj.status as SafetyReportStatus,
            reviewedAt: typeof obj.reviewedAt === 'string' ? obj.reviewedAt : undefined,
            reviewedBy: typeof obj.reviewedBy === 'string' ? obj.reviewedBy : undefined,
          }
        }
      }
    }
    return out
  } catch {
    return {}
  }
}

export function safetyReportKey(r: Pick<SafetyReport, 'sellerEmail' | 'productName' | 'createdAt'>): string {
  const minute = r.createdAt ? r.createdAt.slice(0, 16) : ''
  return `${r.sellerEmail.trim().toLowerCase()}|${r.productName.trim().toLowerCase()}|${minute}`
}

export function saveSafetyReportStatus(report: SafetyReport, status: SafetyReportStatus, reviewedBy = 'Admin') {
  const reviewedAt = new Date().toISOString()
  const currentLocal = readLocalSafetyReports()
  const key = safetyReportKey(report)
  let updatedLocal = false
  const nextLocal = currentLocal.map((item) => {
    if (item.id === report.id || safetyReportKey(item) === key) {
      updatedLocal = true
      return { ...item, status, reviewedAt, reviewedBy }
    }
    return item
  })
  if (updatedLocal) writeLocalSafetyReports(nextLocal)

  try {
    const overlays = readSafetyStatusOverlays()
    overlays[String(report.id)] = { status, reviewedAt, reviewedBy }
    overlays[key] = { status, reviewedAt, reviewedBy }
    localStorage.setItem(safetyStatusesKey, JSON.stringify(overlays))
  } catch {
    // Ignore storage errors.
  }

  if (apiSafetyReports.value.length) {
    apiSafetyReports.value = apiSafetyReports.value.map((item) =>
      item.id === report.id || safetyReportKey(item) === key
        ? { ...item, status, reviewedAt, reviewedBy }
        : item,
    )
  }
  safetyReportsVersion.value++
}

export function getSafetyStatusOverlay(report: SafetyReport): SafetyStatusOverlay | null {
  void safetyReportsVersion.value
  const overlays = readSafetyStatusOverlays()
  return overlays[String(report.id)] ?? overlays[safetyReportKey(report)] ?? null
}

function readSuspendedSellersMap(): Record<string, SuspendedSellerRecord> {
  try {
    const raw = localStorage.getItem(suspendedSellersKey)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: Record<string, SuspendedSellerRecord> = {}
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (!v || typeof v !== 'object') continue
        const obj = v as Partial<SuspendedSellerRecord>
        const email = typeof obj.email === 'string' ? obj.email.trim().toLowerCase() : k.trim().toLowerCase()
        if (!email) continue
        out[email] = {
          email,
          apiId: typeof obj.apiId === 'number' && Number.isSafeInteger(obj.apiId) ? obj.apiId : undefined,
          accountId: typeof obj.accountId === 'string' ? obj.accountId : undefined,
          name: typeof obj.name === 'string' ? obj.name : email,
          reason: typeof obj.reason === 'string' ? obj.reason : 'Suspended for a campus safety policy violation.',
          suspendedAt: typeof obj.suspendedAt === 'string' ? obj.suspendedAt : new Date().toISOString(),
        }
      }
    }
    return out
  } catch {
    return {}
  }
}

export function recordSuspendedSeller(input: {
  email: string
  apiId?: number
  accountId?: string
  name?: string
  reason?: string
}) {
  const email = input.email.trim().toLowerCase()
  if (!email) return
  const map = readSuspendedSellersMap()
  map[email] = {
    email,
    apiId: input.apiId,
    accountId: input.accountId,
    name: input.name?.trim() || email,
    reason: input.reason?.trim() || 'Suspended for attempting to list prohibited items.',
    suspendedAt: new Date().toISOString(),
  }
  try {
    localStorage.setItem(suspendedSellersKey, JSON.stringify(map))
  } catch {
    // Ignore storage errors.
  }
  suspendedSellersVersion.value++
}

export function clearSuspendedSeller(email: string, apiId?: number) {
  const normalized = email.trim().toLowerCase()
  const map = readSuspendedSellersMap()
  let changed = false
  if (normalized && normalized in map) {
    delete map[normalized]
    changed = true
  }
  if (apiId) {
    for (const [k, rec] of Object.entries(map)) {
      if (rec.apiId === apiId) {
        delete map[k]
        changed = true
      }
    }
  }
  if (changed) {
    try {
      localStorage.setItem(suspendedSellersKey, JSON.stringify(map))
    } catch {
      // Ignore storage errors.
    }
    suspendedSellersVersion.value++
  }
}

export function getSuspendedSellerRecord(email: string, apiId?: number): SuspendedSellerRecord | null {
  void suspendedSellersVersion.value
  const map = readSuspendedSellersMap()
  const normalized = email.trim().toLowerCase()
  if (normalized && map[normalized]) return map[normalized]!
  if (apiId) {
    return Object.values(map).find((rec) => rec.apiId === apiId) ?? null
  }
  return null
}

export function isSellerSuspendedRecord(email: string, apiId?: number): boolean {
  return getSuspendedSellerRecord(email, apiId) !== null
}

export interface OrderOverride {
  status?: OrderStatus
  buyerConfirmed?: boolean
  sellerConfirmed?: boolean
  reviewed?: boolean
  reviewedProductIds?: number[]
  payment?: string
  paymentStatus?: 'Paid' | 'Pending'
  gcash?: GCashPaymentDetails
  location?: string
  time?: string
}

function readOrderOverrides(): Record<string, OrderOverride> {
  try {
    const raw = localStorage.getItem(orderUpdatesKey)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: Record<string, OrderOverride> = {}
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (v && typeof v === 'object') out[k] = v as OrderOverride
      }
    }
    return out
  } catch {
    return {}
  }
}

export function hasOrderOverride(orderId: string): boolean {
  if (!orderId) return false
  return Boolean(readOrderOverrides()[orderId])
}

export function saveOrderOverride(orderId: string, patch: OrderOverride) {
  if (!orderId) return
  try {
    const map = readOrderOverrides()
    const prev = map[orderId] ?? {}
    const definedPatch: OrderOverride = {}
    if (patch.status !== undefined) definedPatch.status = patch.status
    if (patch.buyerConfirmed !== undefined) definedPatch.buyerConfirmed = patch.buyerConfirmed
    if (patch.sellerConfirmed !== undefined) definedPatch.sellerConfirmed = patch.sellerConfirmed
    if (patch.reviewed !== undefined) definedPatch.reviewed = patch.reviewed
    if (patch.payment !== undefined) definedPatch.payment = patch.payment
    if (patch.paymentStatus !== undefined) definedPatch.paymentStatus = patch.paymentStatus
    if (patch.gcash !== undefined) definedPatch.gcash = patch.gcash
    if (patch.location !== undefined) definedPatch.location = patch.location
    if (patch.time !== undefined) definedPatch.time = patch.time
    const mergedReviewedIds =
      patch.reviewedProductIds || prev.reviewedProductIds
        ? [...new Set([...(prev.reviewedProductIds ?? []), ...(patch.reviewedProductIds ?? [])])]
        : undefined
    map[orderId] = {
      ...prev,
      ...definedPatch,
      ...(mergedReviewedIds ? { reviewedProductIds: mergedReviewedIds } : {}),
    }
    localStorage.setItem(orderUpdatesKey, JSON.stringify(map))
  } catch {
    // Ignore storage errors.
  }
}

function enrichOrderItems(order: Order, imageMap: Record<string, string[]>): Order {
  if (!order.items.length) return order
  const productsById = new Map(apiProducts.value.map((p) => [p.id, p]))
  const productsByName = new Map(apiProducts.value.map((p) => [p.name.trim().toLowerCase(), p]))
  const storesById = new Map(apiStores.value.map((s) => [s.id, s.name]))

  let changed = false
  const items = order.items.map((item) => {
    const prod = item.product
    const matched =
      (prod.id > 0 ? productsById.get(prod.id) : undefined) ??
      productsByName.get(prod.name.trim().toLowerCase())
    const resolvedId = prod.id > 0 ? prod.id : matched?.id ?? 0
    const cachedImages = resolvedId > 0 ? imageMap[String(resolvedId)] : undefined
    const resolvedImage = prod.image || matched?.image || cachedImages?.[0] || ''
    const needsStore = !prod.store || prod.store === 'Campus seller'
    const resolvedStore =
      (needsStore
        ? matched?.store || (prod.storeId ? storesById.get(prod.storeId) : undefined) || (matched?.storeId ? storesById.get(matched.storeId) : undefined)
        : undefined) || prod.store || 'Campus seller'
    const resolvedStoreId = prod.storeId ?? matched?.storeId
    const resolvedStoreOwnerId = prod.storeOwnerId ?? matched?.storeOwnerId
    const resolvedCategory =
      prod.category && prod.category !== 'Uncategorized' ? prod.category : matched?.category || prod.category

    if (
      resolvedId === prod.id &&
      resolvedImage === prod.image &&
      resolvedStore === prod.store &&
      resolvedStoreId === prod.storeId &&
      resolvedStoreOwnerId === prod.storeOwnerId &&
      resolvedCategory === prod.category
    ) {
      return item
    }
    changed = true
    return {
      ...item,
      product: {
        ...prod,
        id: resolvedId,
        image: resolvedImage,
        store: resolvedStore,
        storeId: resolvedStoreId,
        storeOwnerId: resolvedStoreOwnerId,
        category: resolvedCategory,
      },
    }
  })

  return changed ? { ...order, items } : order
}

export function mergeOrderOverrides(list: Order[]): Order[] {
  const map = readOrderOverrides()
  const imageMap = readProductImages()
  return list.map((raw) => {
    const o = enrichOrderItems(raw, imageMap)
    const patch = map[o.id]
    if (!patch) return o
    const buyerConfirmed = Boolean(o.buyerConfirmed || patch.buyerConfirmed)
    const sellerConfirmed = Boolean(o.sellerConfirmed || patch.sellerConfirmed)
    const reviewedProductIds =
      o.reviewedProductIds || patch.reviewedProductIds
        ? [...new Set([...(o.reviewedProductIds ?? []), ...(patch.reviewedProductIds ?? [])])]
        : undefined
    const reviewed = Boolean(o.reviewed || patch.reviewed)
    const status =
      o.status === 'Cancelled' || patch.status === 'Cancelled'
        ? 'Cancelled'
        : o.status === 'Completed' || patch.status === 'Completed' || (buyerConfirmed && sellerConfirmed)
          ? 'Completed'
          : patch.status ?? o.status
    return {
      ...o,
      status,
      buyerConfirmed,
      sellerConfirmed,
      reviewed,
      reviewedProductIds,
      payment: patch.payment || o.payment,
      paymentStatus: patch.paymentStatus || o.paymentStatus,
      gcash: patch.gcash || o.gcash,
      location: patch.location || o.location,
      time: patch.time || o.time,
    }
  })
}

function readApprovedAppsMap(): Record<string, VendorApplication> {
  try {
    const raw = localStorage.getItem(approvedAppsKey)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: Record<string, VendorApplication> = {}
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (!v || typeof v !== 'object') continue
        const app = v as Partial<VendorApplication>
        if (typeof app.id === 'number' && typeof app.name === 'string') {
          out[k] = {
            id: app.id,
            fromApi: app.fromApi,
            accountId: typeof app.accountId === 'string' ? app.accountId : null,
            applicant: typeof app.applicant === 'string' ? app.applicant : 'Campus business',
            email: typeof app.email === 'string' ? app.email.trim().toLowerCase() : '',
            name: app.name,
            type: typeof app.type === 'string' ? app.type : 'Student-owned store',
            status: 'Approved',
            permit: typeof app.permit === 'string' ? app.permit : 'Student seller',
            campus: typeof app.campus === 'string' ? app.campus : 'Main Campus',
            location: typeof app.location === 'string' ? app.location : 'Main Campus',
            category: typeof app.category === 'string' ? app.category : 'Campus finds',
            description: typeof app.description === 'string' ? app.description : '',
            image: typeof app.image === 'string' ? app.image : undefined,
          }
        }
      }
    }
    return out
  } catch {
    return {}
  }
}

function writeApprovedAppsMap(map: Record<string, VendorApplication>) {
  try {
    localStorage.setItem(approvedAppsKey, JSON.stringify(map))
  } catch {
    // Ignore storage errors.
  }
  approvedAppsVersion.value++
}

export function recordApprovedApplication(app: VendorApplication) {
  const email = app.email.trim().toLowerCase()
  const key = email || `id:${app.id}`
  const map = readApprovedAppsMap()
  map[key] = { ...app, email, status: 'Approved' }
  writeApprovedAppsMap(map)
}

export function clearApprovedApplication(email: string) {
  const normalized = email.trim().toLowerCase()
  if (!normalized) return
  const map = readApprovedAppsMap()
  if (normalized in map) {
    delete map[normalized]
    writeApprovedAppsMap(map)
  }
}

export function getSavedApprovedApplications(): VendorApplication[] {
  void approvedAppsVersion.value
  return Object.values(readApprovedAppsMap()).filter((app) => !isUserRemoved(undefined, app.email))
}

interface RemovedUsersStore {
  ids: number[]
  emails: string[]
}

function readRemovedUsers(): RemovedUsersStore {
  try {
    const raw = localStorage.getItem(removedUsersKey)
    if (!raw) return { ids: [], emails: [] }
    const parsed = JSON.parse(raw) as Partial<RemovedUsersStore>
    const ids = Array.isArray(parsed.ids) ? parsed.ids.filter((n): n is number => typeof n === 'number' && Number.isSafeInteger(n)) : []
    const emails = Array.isArray(parsed.emails) ? parsed.emails.filter((e): e is string => typeof e === 'string').map((e) => e.trim().toLowerCase()) : []
    return { ids, emails }
  } catch {
    return { ids: [], emails: [] }
  }
}

function writeRemovedUsers(store: RemovedUsersStore) {
  try {
    localStorage.setItem(removedUsersKey, JSON.stringify(store))
  } catch {
    // Ignore storage errors.
  }
}

export function recordRemovedUser(apiId: number | undefined, email: string) {
  const store = readRemovedUsers()
  if (apiId && Number.isSafeInteger(apiId) && !store.ids.includes(apiId)) store.ids.push(apiId)
  const normalized = email.trim().toLowerCase()
  if (normalized && !store.emails.includes(normalized)) store.emails.push(normalized)
  writeRemovedUsers(store)
  if (normalized) clearApprovedApplication(normalized)
}

export function clearRemovedUser(email: string, apiId?: number) {
  const store = readRemovedUsers()
  const normalized = email.trim().toLowerCase()
  const nextIds = apiId ? store.ids.filter((id) => id !== apiId) : store.ids
  const nextEmails = normalized ? store.emails.filter((e) => e !== normalized) : store.emails
  if (nextIds.length !== store.ids.length || nextEmails.length !== store.emails.length) {
    writeRemovedUsers({ ids: nextIds, emails: nextEmails })
  }
}

export function isUserRemoved(apiId: number | undefined, email: string): boolean {
  const store = readRemovedUsers()
  const normalized = email.trim().toLowerCase()
  return Boolean((apiId && store.ids.includes(apiId)) || (normalized && store.emails.includes(normalized)))
}

function readRejectedStore(): RejectedApplicationsStore {
  try {
    const raw = localStorage.getItem(rejectedAppsKey)
    if (!raw) return { ids: [], byEmail: {} }
    const parsed = JSON.parse(raw) as Partial<RejectedApplicationsStore>
    const ids = Array.isArray(parsed.ids) ? parsed.ids.filter((n): n is number => typeof n === 'number' && Number.isSafeInteger(n)) : []
    const byEmail: Record<string, RejectedApplicationRecord> = {}
    if (parsed.byEmail && typeof parsed.byEmail === 'object') {
      for (const [k, v] of Object.entries(parsed.byEmail)) {
        if (v && typeof v === 'object' && typeof v.id === 'number' && typeof v.email === 'string') {
          byEmail[k.trim().toLowerCase()] = {
            id: v.id,
            email: v.email.trim().toLowerCase(),
            storeName: typeof v.storeName === 'string' ? v.storeName : '',
            rejectedAt: typeof v.rejectedAt === 'number' ? v.rejectedAt : Date.now(),
          }
        }
      }
    }
    return { ids, byEmail }
  } catch {
    return { ids: [], byEmail: {} }
  }
}

function writeRejectedStore(store: RejectedApplicationsStore) {
  try {
    localStorage.setItem(rejectedAppsKey, JSON.stringify(store))
  } catch {
    // Ignore storage errors.
  }
  rejectedAppsVersion.value++
}

export function recordRejectedApplication(app: { id: number; email: string; name: string }) {
  const store = readRejectedStore()
  if (Number.isSafeInteger(app.id) && app.id > 0 && !store.ids.includes(app.id)) {
    store.ids.push(app.id)
  }
  const email = app.email.trim().toLowerCase()
  if (email) {
    const existing = store.byEmail[email]
    if (!existing || app.id >= existing.id) {
      store.byEmail[email] = {
        id: app.id,
        email,
        storeName: app.name,
        rejectedAt: Date.now(),
      }
    }
  }
  writeRejectedStore(store)
}

export function clearRejectedApplication(email: string, approvedAppId?: number) {
  const store = readRejectedStore()
  let changed = false
  const normalized = email.trim().toLowerCase()
  if (normalized && normalized in store.byEmail) {
    delete store.byEmail[normalized]
    changed = true
  }
  if (approvedAppId && store.ids.includes(approvedAppId)) {
    store.ids = store.ids.filter((id) => id !== approvedAppId)
    changed = true
  }
  if (changed) writeRejectedStore(store)
}

export function isApplicationIdRejected(id: number): boolean {
  void rejectedAppsVersion.value
  return readRejectedStore().ids.includes(id)
}

export function getRejectedApplicationForEmail(email: string, activeAppId?: number): RejectedApplicationRecord | null {
  void rejectedAppsVersion.value
  const normalized = email.trim().toLowerCase()
  if (!normalized) return null
  const record = readRejectedStore().byEmail[normalized]
  if (!record) return null
  if (activeAppId && record.id > 0 && activeAppId > record.id) return null
  return record
}

function readProductImages(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(productImagesKey)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: Record<string, string[]> = {}
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string' && v.trim()) {
          out[k] = [v.trim()]
        } else if (Array.isArray(v)) {
          const list = v.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).map((u) => u.trim())
          out[k] = normalizeProductImages(list)
        }
      }
    }
    return out
  } catch {
    return {}
  }
}

function writeProductImagesMap(map: Record<string, string[]>, priorityKey?: string) {
  try {
    localStorage.setItem(productImagesKey, JSON.stringify(map))
    return
  } catch {
    // Storage quota reached — prune oldest non-priority entries and retry.
  }
  const keys = Object.keys(map).filter((k) => k !== priorityKey)
  for (const k of keys) {
    delete map[k]
    try {
      localStorage.setItem(productImagesKey, JSON.stringify(map))
      return
    } catch {
      // Keep pruning until it fits.
    }
  }
}

export function saveProductImages(productId: number, images: string[]) {
  if (!Number.isSafeInteger(productId) || productId <= 0) return
  const map = readProductImages()
  const clean = normalizeProductImages(images)
  const key = String(productId)
  map[key] = clean
  writeProductImagesMap(map, key)
}

export function saveProductImage(productId: number, imageUrl: string) {
  saveProductImages(productId, imageUrl.trim() ? [imageUrl.trim()] : [])
}

export interface ProductOverride {
  name?: string
  description?: string
  price?: number
  stock?: number
  baseServerStock?: number
  category?: string
  categoryId?: number
  condition?: string
  updatedAt?: number
}

const rawServerProductsById = new Map<number, Product>()

function readProductOverrides(): Record<string, ProductOverride> {
  try {
    const raw = localStorage.getItem(productUpdatesKey)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: Record<string, ProductOverride> = {}
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (!v || typeof v !== 'object') continue
        const obj = v as Record<string, unknown>
        const entry: ProductOverride = {}
        if (typeof obj.name === 'string' && obj.name.trim()) entry.name = obj.name
        if (typeof obj.description === 'string') entry.description = obj.description
        if (typeof obj.price === 'number' && Number.isFinite(obj.price) && obj.price >= 0) entry.price = obj.price
        const rawStock = typeof obj.stock === 'number' ? obj.stock : typeof obj.quantity === 'number' ? obj.quantity : NaN
        if (Number.isSafeInteger(rawStock) && rawStock >= 0) entry.stock = rawStock
        if (typeof obj.baseServerStock === 'number' && Number.isSafeInteger(obj.baseServerStock) && obj.baseServerStock >= 0) {
          entry.baseServerStock = obj.baseServerStock
        }
        if (typeof obj.category === 'string' && obj.category.trim()) entry.category = obj.category
        if (typeof obj.categoryId === 'number' && Number.isSafeInteger(obj.categoryId) && obj.categoryId > 0) {
          entry.categoryId = obj.categoryId
        }
        if (typeof obj.condition === 'string') entry.condition = obj.condition
        if (typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)) entry.updatedAt = obj.updatedAt
        out[k] = entry
      }
    }
    return out
  } catch {
    return {}
  }
}

export function saveProductOverride(productId: number, patch: ProductOverride) {
  if (!Number.isSafeInteger(productId) || productId <= 0) return
  try {
    const map = readProductOverrides()
    const key = String(productId)
    const prev = map[key] ?? {}
    const next: ProductOverride = { ...prev }
    if (patch.name !== undefined) next.name = patch.name
    if (patch.description !== undefined) next.description = patch.description
    if (patch.price !== undefined && Number.isFinite(patch.price) && patch.price >= 0) next.price = patch.price
    if (patch.stock !== undefined && Number.isSafeInteger(patch.stock) && patch.stock >= 0) {
      next.stock = patch.stock
      const knownServerStock = patch.baseServerStock ?? rawServerProductsById.get(productId)?.stock
      if (knownServerStock !== undefined && Number.isSafeInteger(knownServerStock) && knownServerStock >= 0) {
        next.baseServerStock = knownServerStock
      }
    } else if (patch.baseServerStock !== undefined && Number.isSafeInteger(patch.baseServerStock) && patch.baseServerStock >= 0) {
      next.baseServerStock = patch.baseServerStock
    }
    if (patch.category !== undefined) next.category = patch.category
    if (patch.categoryId !== undefined) next.categoryId = patch.categoryId
    if (patch.condition !== undefined) next.condition = patch.condition
    next.updatedAt = Date.now()
    map[key] = next
    localStorage.setItem(productUpdatesKey, JSON.stringify(map))
  } catch {
    // Ignore storage errors.
  }
}

export function clearProductOverride(productId: number) {
  if (!Number.isSafeInteger(productId) || productId <= 0) return
  const key = String(productId)
  rawServerProductsById.delete(productId)
  try {
    const map = readProductOverrides()
    if (key in map) {
      delete map[key]
      localStorage.setItem(productUpdatesKey, JSON.stringify(map))
    }
  } catch {
    // Ignore storage errors.
  }
  try {
    const images = readProductImages()
    if (key in images) {
      delete images[key]
      localStorage.setItem(productImagesKey, JSON.stringify(images))
    }
  } catch {
    // Ignore storage errors.
  }
}

export function mergeProductImages(products: Product[], recordRawServer = false): Product[] {
  const imageMap = readProductImages()
  const overrideMap = readProductOverrides()
  return products.map((raw) => {
    if (recordRawServer) rawServerProductsById.set(raw.id, raw)
    const base = rawServerProductsById.get(raw.id) ?? raw
    const key = String(raw.id)
    const override = overrideMap[key]

    let merged: Product = { ...raw }
    if (override) {
      let resolvedStock = merged.stock
      if (typeof override.stock === 'number' && Number.isSafeInteger(override.stock) && override.stock >= 0) {
        const serverStock = base.stock
        const soldSinceEdit =
          typeof override.baseServerStock === 'number' && override.baseServerStock > serverStock
            ? override.baseServerStock - serverStock
            : 0
        resolvedStock = Math.max(0, override.stock - soldSinceEdit)
      }
      merged = {
        ...merged,
        name: override.name ?? merged.name,
        description: override.description !== undefined ? override.description : merged.description,
        price: typeof override.price === 'number' ? override.price : merged.price,
        stock: resolvedStock,
        category: normalizeCategory(override.category ?? merged.category),
        categoryId: override.categoryId ?? merged.categoryId,
        condition: override.condition !== undefined ? override.condition : merged.condition,
      }
    }

    const apiImages = normalizeProductImages(merged.images, merged.image)
    if (key in imageMap) {
      const cached = imageMap[key]!
      const resolved = cached.length ? cached : []
      return {
        ...merged,
        image: resolved[0] ?? '',
        images: resolved.length ? resolved : undefined,
      }
    }
    if (!apiImages.length) return merged
    return {
      ...merged,
      image: apiImages[0] ?? '',
      images: apiImages,
    }
  })
}

let catalogInFlight: Promise<void> | undefined

export function loadCatalog(force = false, silent = false): Promise<void> {
  if (!apiEnabled) return Promise.resolve()
  if (!force && (catalogStatus.value === 'loading' || catalogStatus.value === 'ready')) return Promise.resolve()
  if (catalogInFlight) return catalogInFlight

  const hadProducts = apiProducts.value.length > 0
  if (!silent && !hadProducts) catalogStatus.value = 'loading'
  if (!silent) {
    catalogSlow.value = false
    catalogError.value = ''
  }

  catalogInFlight = (async () => {
    try {
      const [prods, cats, stores] = await Promise.all([
        api.listProducts(silent ? undefined : () => { catalogSlow.value = true }),
        api.listCategories().catch(() => [] as ApiCategory[]),
        api.listStores().catch(() => [] as ApiStore[]),
      ])
      apiProducts.value = mergeProductImages(prods, true)
      if (cats.length) apiCategories.value = cats
      if (stores.length) apiStores.value = stores
      if (apiMyOrders.value.length) apiMyOrders.value = mergeOrderOverrides(apiMyOrders.value)
      if (apiStoreOrders.value.length) apiStoreOrders.value = mergeOrderOverrides(apiStoreOrders.value)
      catalogStatus.value = 'ready'
      catalogError.value = ''
    } catch (error) {
      if (!silent && !hadProducts) {
        catalogError.value = error instanceof ApiError ? error.message : 'Could not load products. Please try again.'
        catalogStatus.value = 'error'
      }
    }
  })().finally(() => {
    catalogInFlight = undefined
  })

  return catalogInFlight
}

let applicationsInFlight: Promise<void> | undefined

export function loadAdminApplications(force = false, silent = false): Promise<void> {
  const activeToken = getApiToken()
  if (!apiEnabled || !activeToken || !apiProfile.value?.isAdmin) return Promise.resolve()
  if (!force && adminApplicationsStatus.value === 'loading') return Promise.resolve()
  if (silent && applicationsInFlight) return applicationsInFlight

  const requestId = ++applicationsRequestId
  const hadData = apiApplications.value.length > 0 || adminApplicationsStatus.value === 'ready'
  if (!silent) {
    adminApplicationsStatus.value = 'loading'
    adminApplicationsError.value = ''
  }

  const run = (async () => {
    try {
      const applications = (await api.listApplications(activeToken)).filter((app) => !isUserRemoved(undefined, app.email))
      if (requestId !== applicationsRequestId || activeToken !== getApiToken()) return
      const latestIdByEmail = new Map<string, number>()
      for (const app of applications) {
        const email = app.email.trim().toLowerCase()
        if (!email) continue
        const prev = latestIdByEmail.get(email) ?? 0
        if (app.id > prev) latestIdByEmail.set(email, app.id)
      }
      apiApplications.value = applications.map((app) => {
        const email = app.email.trim().toLowerCase()
        const isLatestForEmail = !email || latestIdByEmail.get(email) === app.id
        if (app.status === 'Approved') {
          clearRejectedApplication(app.email, app.id)
          recordApprovedApplication(app)
          return app
        }
        if (app.status === 'Rejected') {
          if (isLatestForEmail) recordRejectedApplication({ id: app.id, email: app.email, name: app.name })
          return app
        }
        if (isApplicationIdRejected(app.id)) {
          return { ...app, status: 'Rejected' as const }
        }
        return app
      })
      adminApplicationsStatus.value = 'ready'
      adminApplicationsError.value = ''
    } catch (error) {
      if (requestId !== applicationsRequestId || activeToken !== getApiToken()) return
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        apiApplications.value = []
      }
      if (!silent || !hadData) {
        adminApplicationsError.value = error instanceof Error ? error.message : 'Please try again.'
        adminApplicationsStatus.value = 'error'
      }
    }
  })().finally(() => {
    if (applicationsInFlight === run) applicationsInFlight = undefined
  })

  applicationsInFlight = run
  return run
}

let adminDataInFlight: Promise<void> | undefined

export function loadAdminData(force = false, silent = false): Promise<void> {
  const activeToken = getApiToken()
  if (!apiEnabled || !activeToken) return Promise.resolve()
  void loadAdminApplications(force, silent)
  if (!force && adminDataStatus.value === 'loading') return Promise.resolve()
  if (silent && adminDataInFlight) return adminDataInFlight

  const hadData = apiUsers.value.length > 0 || adminDataStatus.value === 'ready'
  if (!silent) {
    adminDataStatus.value = 'loading'
    adminDataError.value = ''
  }

  const run = (async () => {
    try {
      const [usersRes, reportsRes, storesRes, productsRes] = await Promise.allSettled([
        api.listUsers(activeToken),
        api.listAdminReports(activeToken),
        api.listStores(),
        api.listProducts(),
      ])

      if (activeToken !== getApiToken()) return

      const errors: string[] = []
      if (usersRes.status === 'fulfilled') apiUsers.value = usersRes.value.filter((u) => !isUserRemoved(u.apiId, u.email))
      else errors.push(usersRes.reason instanceof Error ? usersRes.reason.message : 'Could not load users.')

      if (reportsRes.status === 'fulfilled') {
        apiReports.value = reportsRes.value.productReports
        apiSafetyReports.value = reportsRes.value.safetyReports
      }
      else errors.push(reportsRes.reason instanceof Error ? reportsRes.reason.message : 'Could not load reports.')

      if (storesRes.status === 'fulfilled') apiStores.value = storesRes.value
      if (productsRes.status === 'fulfilled') {
        apiProducts.value = mergeProductImages(productsRes.value, true)
        catalogStatus.value = 'ready'
      }

      // Attach owned store names, colleges, and cached Student IDs to users list
      if (apiUsers.value.length && apiStores.value.length) {
        const storeByOwner = new Map(apiStores.value.map((s) => [s.ownerId, s]))
        apiUsers.value = apiUsers.value.map((u) => {
          const owned = u.apiId ? storeByOwner.get(u.apiId) : undefined
          const college = readApiCollege(u.email)
          const studentNumber = u.studentNumber || readApiStudentNumber(u.email)
          return {
            ...u,
            studentNumber,
            college: college ?? u.college,
            storeId: owned?.id ?? u.storeId,
            storeName: owned?.name || u.storeName,
            sellerStatus: owned ? 'approved' : u.sellerStatus,
          }
        })
      } else if (apiUsers.value.length) {
        apiUsers.value = apiUsers.value.map((u) => ({
          ...u,
          studentNumber: u.studentNumber || readApiStudentNumber(u.email),
          college: readApiCollege(u.email) ?? u.college,
        }))
      }

      if (!silent || !hadData || !errors.length) {
        adminDataError.value = errors.join(' ')
        adminDataStatus.value = errors.length && !apiUsers.value.length ? 'error' : 'ready'
      }
    } catch (error) {
      if (!silent || !hadData) {
        adminDataError.value = error instanceof Error ? error.message : 'Could not load admin data.'
        adminDataStatus.value = 'error'
      }
    }
  })().finally(() => {
    if (adminDataInFlight === run) adminDataInFlight = undefined
  })

  adminDataInFlight = run
  return run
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

function hasRejectionNotification(notifications: AppNotification[]): boolean {
  return notifications.some((n) => {
    const t = n.text.toLowerCase()
    const isSellerRelated = t.includes('seller') || t.includes('store') || t.includes('vendor') || t.includes('application')
    const isRejected =
      t.includes('rejected') ||
      t.includes('declined') ||
      t.includes('denied') ||
      t.includes('not approved') ||
      t.includes('wasn’t approved') ||
      t.includes("wasn't approved")
    return isSellerRelated && isRejected
  })
}

/**
 * Re-fetches the signed-in user's latest role, store, and seller application status from the backend DB.
 * Uses GET /users/:id alongside GET /auth/profile so approvals and rejections take effect even if the JWT payload is stale.
 */
export function refreshAccountStatus(): Promise<void> {
  const activeToken = getApiToken()
  const current = apiProfile.value
  if (!apiEnabled || !activeToken || !current) return Promise.resolve()
  if (statusRefresh) return statusRefresh

  const savedToken = activeToken
  const currentNumId = Number(current.id)
  if (isUserRemoved(Number.isSafeInteger(currentNumId) ? currentNumId : undefined, current.email)) {
    setApiSession('', null)
    return Promise.resolve()
  }

  statusRefresh = (async () => {
    const [profileRes, userRes, storesRes, notifRes] = await Promise.allSettled([
      api.profile(savedToken),
      /^\d+$/.test(current.id) ? api.getUser(current.id, savedToken) : Promise.resolve(null),
      api.listStores(),
      api.getNotifications(savedToken),
    ])

    if (token !== savedToken || !apiProfile.value) return

    const isDeletedOrUnauthorized = (res: PromiseSettledResult<unknown>) =>
      res.status === 'rejected' &&
      res.reason instanceof ApiError &&
      (res.reason.status === 401 || res.reason.status === 404)

    if (isDeletedOrUnauthorized(profileRes) || isDeletedOrUnauthorized(userRes)) {
      setApiSession('', null)
      return
    }

    const freshProfile = profileRes.status === 'fulfilled' ? profileRes.value : null
    const dbUser = userRes.status === 'fulfilled' ? userRes.value : null
    if (storesRes.status === 'fulfilled') apiStores.value = storesRes.value
    if (notifRes.status === 'fulfilled') apiNotifications.value = notifRes.value

    const base = freshProfile ?? apiProfile.value
    const cached = readApiProfileCache(base.email)
    const numericId = Number(base.id)
    const ownedStore = Number.isSafeInteger(numericId)
      ? apiStores.value.find((s) => s.ownerId === numericId)
      : undefined

    const resolvedStoreId = ownedStore?.id ?? dbUser?.storeId ?? base.storeId
    const resolvedStoreName = ownedStore?.name || dbUser?.storeName || base.storeName || undefined

    const notifApproved = hasApprovalNotification(apiNotifications.value)
    const notifRejected = hasRejectionNotification(apiNotifications.value)
    const rejectedRecord = getRejectedApplicationForEmail(base.email)

    const isApproved = Boolean(
      resolvedStoreName ||
      dbUser?.sellerStatus === 'approved' ||
      freshProfile?.isSeller ||
      freshProfile?.sellerStatus === 'approved' ||
      notifApproved,
    )
    const isRejected = Boolean(
      dbUser?.sellerStatus === 'rejected' ||
      freshProfile?.sellerStatus === 'rejected' ||
      notifRejected ||
      rejectedRecord,
    )
    const isPending = Boolean(
      dbUser?.sellerStatus === 'pending' ||
      freshProfile?.sellerStatus === 'pending' ||
      apiProfile.value.sellerStatus === 'pending' ||
      cached?.sellerStatus === 'pending',
    )

    let resolvedSellerStatus: SellerStatus = 'none'
    if (isApproved) {
      resolvedSellerStatus = 'approved'
      clearRejectedApplication(base.email)
    } else if (isRejected) {
      resolvedSellerStatus = 'rejected'
    } else if (isPending) {
      resolvedSellerStatus = 'pending'
    }

    const updated: ApiProfile & { college?: College } = {
      id: base.id,
      email: base.email,
      name: dbUser?.name && dbUser.name !== base.email ? dbUser.name : base.name,
      studentNumber: dbUser?.studentNumber || base.studentNumber || readApiStudentNumber(base.email),
      isAdmin: dbUser?.isAdmin === true || base.isAdmin === true,
      isSeller: resolvedSellerStatus === 'approved',
      sellerStatus: resolvedSellerStatus,
      storeId: resolvedStoreId,
      storeName: resolvedStoreName,
      college: readApiCollege(base.email) ?? apiProfile.value.college,
    }

    saveApiProfileCache(updated)
    apiProfile.value = updated

    if (resolvedSellerStatus === 'approved' && !resolvedStoreId) {
      await ensureSellerStore().catch(() => null)
    }
  })().finally(() => {
    statusRefresh = undefined
  })

  return statusRefresh
}

let storeProvisioning: Promise<ApiStore | null> | undefined

/**
 * Ensures an approved seller has a Store record created on the Render API (POST /stores),
 * since admin approval unlocks the SELLER role without automatically creating a Store row.
 */
export async function ensureSellerStore(preferredName?: string): Promise<ApiStore | null> {
  const activeToken = getApiToken()
  const current = apiProfile.value
  if (!apiEnabled || !activeToken || !current) return null
  if (storeProvisioning) return storeProvisioning

  const savedToken = activeToken
  storeProvisioning = (async () => {
    const numericId = Number(current.id)
    const findOwned = (stores: ApiStore[]) =>
      Number.isSafeInteger(numericId) ? stores.find((s) => s.ownerId === numericId) ?? null : null

    let owned = findOwned(apiStores.value)
    if (!owned) {
      const latestStores = await api.listStores().catch(() => apiStores.value)
      apiStores.value = latestStores
      owned = findOwned(latestStores)
    }

    if (!owned) {
      const pendingName = readPendingStoreName(current.email)
      const fallbackOwner = (current.name && current.name !== current.email ? current.name : current.email.split('@')[0]) || 'Campus'
      const desiredName = preferredName?.trim() || pendingName || current.storeName?.trim() || `${fallbackOwner.trim()}’s Store`

      try {
        owned = await api.createStore(savedToken, desiredName)
      } catch (error) {
        if (error instanceof ApiError && /already\s+(have|has|exists)/i.test(error.message)) {
          const latestStores = await api.listStores().catch(() => apiStores.value)
          apiStores.value = latestStores
          owned = findOwned(latestStores)
        } else {
          throw error
        }
      }

      if (!owned) {
        const latestStores = await api.listStores().catch(() => apiStores.value)
        apiStores.value = latestStores
        owned = findOwned(latestStores)
      } else if (!apiStores.value.some((s) => s.id === owned!.id)) {
        apiStores.value = [owned, ...apiStores.value]
      }
    }

    if (owned && token === savedToken && apiProfile.value) {
      clearPendingStoreName(apiProfile.value.email)
      const nextProfile: ApiProfile & { college?: College } = {
        ...apiProfile.value,
        isSeller: true,
        sellerStatus: 'approved',
        storeId: owned.id,
        storeName: owned.name,
      }
      saveApiProfileCache(nextProfile)
      apiProfile.value = nextProfile
    }

    return owned
  })().finally(() => {
    storeProvisioning = undefined
  })

  return storeProvisioning
}

let buyerDataInFlight: Promise<void> | undefined

export function loadBuyerData(): Promise<void> {
  const activeToken = getApiToken()
  if (!apiEnabled || !activeToken) return Promise.resolve()
  if (buyerDataInFlight) return buyerDataInFlight

  const savedToken = activeToken
  const buyerId = apiProfile.value ? `api-${apiProfile.value.id}` : ''
  buyerDataInFlight = (async () => {
    const [ordersRes] = await Promise.allSettled([
      api.getMyOrders(savedToken, buyerId),
      refreshAccountStatus(),
    ])
    if (savedToken !== getApiToken()) return
    if (ordersRes.status === 'fulfilled') apiMyOrders.value = mergeOrderOverrides(ordersRes.value)
  })().finally(() => {
    buyerDataInFlight = undefined
  })

  return buyerDataInFlight
}

let sellerDataInFlight: Promise<void> | undefined

export function loadSellerData(): Promise<void> {
  const activeToken = getApiToken()
  if (!apiEnabled || !activeToken) return Promise.resolve()
  if (sellerDataInFlight) return sellerDataInFlight

  const savedToken = activeToken
  sellerDataInFlight = (async () => {
    if (apiProfile.value?.isSeller && !apiProfile.value.storeId) {
      await ensureSellerStore().catch(() => null)
    }
    const [myProdsRes, storeOrdersRes, payoutsRes, reviewsRes, catsRes] = await Promise.allSettled([
      api.listMyProducts(savedToken),
      api.getStoreOrders(savedToken),
      api.getPayouts(savedToken),
      api.getStoreReviews(savedToken),
      api.listCategories(),
      refreshAccountStatus(),
    ])
    if (savedToken !== getApiToken()) return
    if (myProdsRes.status === 'fulfilled') apiMyProducts.value = mergeProductImages(myProdsRes.value, true)
    if (storeOrdersRes.status === 'fulfilled') apiStoreOrders.value = mergeOrderOverrides(storeOrdersRes.value)
    if (payoutsRes.status === 'fulfilled') apiPayouts.value = payoutsRes.value
    if (reviewsRes.status === 'fulfilled') apiStoreReviews.value = reviewsRes.value
    if (catsRes.status === 'fulfilled' && catsRes.value.length) apiCategories.value = catsRes.value
  })().finally(() => {
    sellerDataInFlight = undefined
  })

  return sellerDataInFlight
}

let messageCheckInFlight: Promise<void> | undefined
const latestIncomingByPartner = new Map<number, number>()

function seenMessagesKey(email: string) {
  return `campuscart-seen-messages:${normalizeEmail(email)}`
}

function readSeenMessages(email: string): Record<string, number> {
  if (!email.trim()) return {}
  try {
    const raw = localStorage.getItem(seenMessagesKey(email))
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: Record<string, number> = {}
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) out[k] = v
      }
    }
    return out
  } catch {
    return {}
  }
}

function recomputeUnreadMessageCount() {
  const email = apiProfile.value?.email
  if (!email) {
    unreadMessageCount.value = 0
    return
  }
  const seen = readSeenMessages(email)
  let unread = 0
  for (const [partnerId, latestIncomingId] of latestIncomingByPartner.entries()) {
    if (latestIncomingId > (seen[String(partnerId)] ?? 0)) unread++
  }
  unreadMessageCount.value = unread
}

export function markConversationRead(otherUserId: number, latestIncomingId: number) {
  const email = apiProfile.value?.email
  if (!email || !Number.isSafeInteger(otherUserId) || otherUserId <= 0) return
  if (Number.isSafeInteger(latestIncomingId) && latestIncomingId > 0) {
    const prevLatest = latestIncomingByPartner.get(otherUserId) ?? 0
    if (latestIncomingId > prevLatest) latestIncomingByPartner.set(otherUserId, latestIncomingId)
    const seen = readSeenMessages(email)
    const prevSeen = seen[String(otherUserId)] ?? 0
    if (latestIncomingId > prevSeen) {
      seen[String(otherUserId)] = latestIncomingId
      try {
        localStorage.setItem(seenMessagesKey(email), JSON.stringify(seen))
      } catch {
        // Ignore storage errors.
      }
    }
  }
  recomputeUnreadMessageCount()
}

export function checkUnreadMessages(): Promise<void> {
  const activeToken = getApiToken()
  const profile = apiProfile.value
  const myId = Number(profile?.id)
  if (!apiEnabled || !activeToken || !profile || !Number.isSafeInteger(myId) || myId <= 0) {
    unreadMessageCount.value = 0
    return Promise.resolve()
  }
  if (messageCheckInFlight) return messageCheckInFlight

  const savedToken = activeToken
  const partnerIds = new Set<number>()
  for (const s of apiStores.value) {
    if (s.ownerId && s.ownerId !== myId) partnerIds.add(s.ownerId)
  }
  for (const o of apiStoreOrders.value) {
    const buyerNum = Number(o.buyerId.replace(/^api-/, ''))
    if (Number.isSafeInteger(buyerNum) && buyerNum > 0 && buyerNum !== myId) partnerIds.add(buyerNum)
  }
  const targets = [...partnerIds].slice(0, 8)
  if (!targets.length) {
    recomputeUnreadMessageCount()
    return Promise.resolve()
  }

  messageCheckInFlight = (async () => {
    const results = await Promise.allSettled(
      targets.map(async (otherId) => ({
        otherId,
        msgs: await api.getConversation(savedToken, otherId, myId),
      })),
    )
    if (savedToken !== getApiToken()) return
    for (const res of results) {
      if (res.status !== 'fulfilled') continue
      const { otherId, msgs } = res.value
      let maxIncoming = 0
      for (const m of msgs) {
        if (!m.fromMe && m.id > maxIncoming) maxIncoming = m.id
      }
      if (maxIncoming > 0) latestIncomingByPartner.set(otherId, maxIncoming)
    }
    recomputeUnreadMessageCount()
  })().finally(() => {
    messageCheckInFlight = undefined
  })

  return messageCheckInFlight
}

/**
 * Syncs reactive API state immediately when another browser tab updates shared localStorage keys.
 */
export function syncApiStateFromStorage(key: string | null) {
  if (key === null || key === rejectedAppsKey) {
    rejectedAppsVersion.value++
    if (apiApplications.value.length) {
      apiApplications.value = apiApplications.value.map((app) =>
        app.status === 'Pending' && isApplicationIdRejected(app.id) ? { ...app, status: 'Rejected' } : app,
      )
    }
    if (apiProfile.value && !apiProfile.value.isSeller) {
      const rejected = getRejectedApplicationForEmail(apiProfile.value.email)
      if (rejected && apiProfile.value.sellerStatus !== 'rejected') {
        apiProfile.value = { ...apiProfile.value, sellerStatus: 'rejected' }
      }
    }
  }

  if (key === null || key === approvedAppsKey) {
    approvedAppsVersion.value++
    if (apiProfile.value) {
      const email = normalizeEmail(apiProfile.value.email)
      const approved = getSavedApprovedApplications().find((app) => normalizeEmail(app.email) === email)
      if (approved && apiProfile.value.sellerStatus !== 'approved') {
        apiProfile.value = {
          ...apiProfile.value,
          isSeller: true,
          sellerStatus: 'approved',
          storeName: apiProfile.value.storeName || approved.name,
        }
      }
    }
  }

  if (key === null || key === orderUpdatesKey) {
    if (apiMyOrders.value.length) apiMyOrders.value = mergeOrderOverrides(apiMyOrders.value)
    if (apiStoreOrders.value.length) apiStoreOrders.value = mergeOrderOverrides(apiStoreOrders.value)
  }

  if (key === null || key === productImagesKey || key === productUpdatesKey) {
    if (apiProducts.value.length) apiProducts.value = mergeProductImages(apiProducts.value)
    if (apiMyProducts.value.length) apiMyProducts.value = mergeProductImages(apiMyProducts.value)
    if (apiMyOrders.value.length) apiMyOrders.value = mergeOrderOverrides(apiMyOrders.value)
    if (apiStoreOrders.value.length) apiStoreOrders.value = mergeOrderOverrides(apiStoreOrders.value)
  }

  if (key === null || key === removedUsersKey) {
    if (apiUsers.value.length) {
      apiUsers.value = apiUsers.value.filter((u) => !isUserRemoved(u.apiId, u.email))
    }
    if (apiApplications.value.length) {
      apiApplications.value = apiApplications.value.filter((app) => !isUserRemoved(undefined, app.email))
    }
    if (apiProfile.value) {
      const currentNumId = Number(apiProfile.value.id)
      if (isUserRemoved(Number.isSafeInteger(currentNumId) ? currentNumId : undefined, apiProfile.value.email)) {
        setApiSession('', null)
      }
    }
  }

  if (key === null || key === safetyReportsKey || key === safetyStatusesKey) {
    localSafetyReports.value = readLocalSafetyReports()
    safetyReportsVersion.value++
  }

  if (key === null || key === suspendedSellersKey) {
    suspendedSellersVersion.value++
  }

  if (apiProfile.value && (key === null || key === seenMessagesKey(apiProfile.value.email))) {
    recomputeUnreadMessageCount()
  }

  if (
    apiProfile.value &&
    (key === null ||
      key === profileKey(apiProfile.value.email) ||
      key === collegeKey(apiProfile.value.email) ||
      key === studentNumberKey(apiProfile.value.email))
  ) {
    const cached = readApiProfileCache(apiProfile.value.email)
    const nextCollege = readApiCollege(apiProfile.value.email) ?? apiProfile.value.college
    const nextStudentNumber = cached?.studentNumber || readApiStudentNumber(apiProfile.value.email) || apiProfile.value.studentNumber
    const nextSellerStatus = cached?.sellerStatus ?? apiProfile.value.sellerStatus
    const nextStoreName = cached?.storeName || apiProfile.value.storeName
    const nextStoreId = cached?.storeId ?? apiProfile.value.storeId
    if (
      nextCollege !== apiProfile.value.college ||
      nextStudentNumber !== apiProfile.value.studentNumber ||
      nextSellerStatus !== apiProfile.value.sellerStatus ||
      nextStoreName !== apiProfile.value.storeName ||
      nextStoreId !== apiProfile.value.storeId
    ) {
      apiProfile.value = {
        ...apiProfile.value,
        college: nextCollege,
        studentNumber: nextStudentNumber,
        sellerStatus: nextSellerStatus,
        isSeller: nextSellerStatus === 'approved',
        storeName: nextStoreName,
        storeId: nextStoreId,
      }
    }
  }
  if (key === null || key === persistentTokenKey || key === persistentLocalSessionKey) {
    const nextToken = readPersistentToken()
    const nextLocal = readPersistentLocalSession()
    if (sessionPersistent && !nextToken && !nextLocal) {
      setApiSession('', null)
    } else if (!token && !apiProfile.value) {
      if (nextToken) {
        token = nextToken.token
        sessionPersistent = true
        sessionExpiresAt = nextToken.expiresAt
        hasApiToken.value = true
        sessionStatus.value = 'idle'
        void restoreApiSession()
      } else if (nextLocal) {
        sessionPersistent = true
        sessionExpiresAt = nextLocal.expiresAt
        apiProfile.value = { ...nextLocal.profile, college: readApiCollege(nextLocal.profile.email) }
        sessionStatus.value = 'ready'
      }
    }
  }
}

const REMEMBER_SESSION_MS = 7 * 24 * 60 * 60 * 1000
const tokenKey = 'campuscart-api-token'
const localSessionKey = 'campuscart-api-local-session'
const persistentTokenKey = 'campuscart-api-token-persistent'
const persistentLocalSessionKey = 'campuscart-api-local-session-persistent'
const registeredEmailsKey = 'campuscart-registered-emails'
const normalizeEmail = (email: string) => email.trim().toLowerCase()
const collegeKey = (email: string) => `campuscart-api-college:${normalizeEmail(email)}`
const studentNumberKey = (email: string) => `campuscart-api-student-id:${normalizeEmail(email)}`
const profileKey = (email: string) => `campuscart-api-profile:${normalizeEmail(email)}`
const resetKey = (email: string) => `campuscart-api-reset:${normalizeEmail(email)}`
const pendingStoreNameKey = (email: string) => `campuscart-pending-store-name:${normalizeEmail(email)}`

export function saveApiStudentNumber(email: string, studentNumber: string) {
  const clean = studentNumber.trim()
  if (!email.trim() || !clean) return
  try {
    localStorage.setItem(studentNumberKey(email), clean)
  } catch {
    // Ignore storage errors.
  }
}

function readApiStudentNumber(email: string): string {
  if (!email.trim()) return ''
  try {
    return localStorage.getItem(studentNumberKey(email))?.trim() ?? ''
  } catch {
    return ''
  }
}

export function savePendingStoreName(email: string, name: string) {
  const clean = name.trim()
  if (!email.trim() || !clean) return
  try {
    localStorage.setItem(pendingStoreNameKey(email), clean)
  } catch {
    // Ignore storage errors.
  }
}

export function readPendingStoreName(email: string): string {
  if (!email.trim()) return ''
  try {
    return localStorage.getItem(pendingStoreNameKey(email))?.trim() ?? ''
  } catch {
    return ''
  }
}

export function clearPendingStoreName(email: string) {
  if (!email.trim()) return
  try {
    localStorage.removeItem(pendingStoreNameKey(email))
  } catch {
    // Ignore storage errors.
  }
}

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

export function readApiProfileCache(email: string): ApiProfile | null {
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

interface StoredTokenSession {
  token: string
  persistent: boolean
  expiresAt: number | null
}

interface StoredLocalSession {
  profile: ApiProfile
  persistent: boolean
  expiresAt: number | null
}

function parseProfileObject(parsed: Partial<ApiProfile> | null | undefined): ApiProfile | null {
  if (!parsed || typeof parsed.email !== 'string' || !parsed.email.trim()) return null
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
}

function clearPersistentSessions() {
  try {
    localStorage.removeItem(persistentTokenKey)
    localStorage.removeItem(persistentLocalSessionKey)
  } catch {
    // Ignore storage errors.
  }
}

function clearTabSessions() {
  try {
    sessionStorage.removeItem(tokenKey)
    sessionStorage.removeItem(localSessionKey)
  } catch {
    // Ignore storage errors.
  }
}

function readPersistentToken(): StoredTokenSession | null {
  try {
    const raw = localStorage.getItem(persistentTokenKey)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { token?: unknown; expiresAt?: unknown }
    if (
      typeof parsed?.token === 'string' &&
      parsed.token.trim() &&
      typeof parsed?.expiresAt === 'number' &&
      Number.isFinite(parsed.expiresAt) &&
      parsed.expiresAt > Date.now()
    ) {
      return { token: parsed.token, persistent: true, expiresAt: parsed.expiresAt }
    }
    localStorage.removeItem(persistentTokenKey)
    return null
  } catch {
    try {
      localStorage.removeItem(persistentTokenKey)
    } catch {
      // Ignore storage errors.
    }
    return null
  }
}

function readTokenSession(): StoredTokenSession {
  try {
    const tabToken = sessionStorage.getItem(tokenKey)
    if (tabToken) return { token: tabToken, persistent: false, expiresAt: null }
  } catch {
    // Ignore storage errors.
  }
  return readPersistentToken() ?? { token: '', persistent: false, expiresAt: null }
}

function readPersistentLocalSession(): StoredLocalSession | null {
  try {
    const raw = localStorage.getItem(persistentLocalSessionKey)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { profile?: Partial<ApiProfile>; expiresAt?: unknown }
    const profile = parseProfileObject(parsed?.profile)
    if (
      profile &&
      typeof parsed?.expiresAt === 'number' &&
      Number.isFinite(parsed.expiresAt) &&
      parsed.expiresAt > Date.now()
    ) {
      return { profile, persistent: true, expiresAt: parsed.expiresAt }
    }
    localStorage.removeItem(persistentLocalSessionKey)
    return null
  } catch {
    try {
      localStorage.removeItem(persistentLocalSessionKey)
    } catch {
      // Ignore storage errors.
    }
    return null
  }
}

function readLocalSession(): StoredLocalSession | null {
  try {
    const raw = sessionStorage.getItem(localSessionKey)
    if (raw) {
      const profile = parseProfileObject(JSON.parse(raw) as Partial<ApiProfile>)
      if (profile) return { profile, persistent: false, expiresAt: null }
    }
  } catch {
    // Ignore storage errors.
  }
  return readPersistentLocalSession()
}

const initialTokenSession = apiEnabled
  ? readTokenSession()
  : { token: '', persistent: false, expiresAt: null as number | null }
const initialLocalSession = apiEnabled && !initialTokenSession.token ? readLocalSession() : null

let token = initialTokenSession.token
let sessionPersistent = initialTokenSession.token
  ? initialTokenSession.persistent
  : Boolean(initialLocalSession?.persistent)
let sessionExpiresAt: number | null = initialTokenSession.token
  ? initialTokenSession.expiresAt
  : initialLocalSession?.expiresAt ?? null

export const hasApiToken = ref(Boolean(token))
export const apiProfile = shallowRef<(ApiProfile & { college?: College }) | null>(
  initialLocalSession
    ? { ...initialLocalSession.profile, college: readApiCollege(initialLocalSession.profile.email) }
    : null,
)
export const sessionStatus = ref<'idle' | 'loading' | 'ready' | 'error'>(token ? 'idle' : 'ready')
let restoration: Promise<void> | undefined

export function enforceSessionExpiry(): boolean {
  if (sessionPersistent && sessionExpiresAt !== null && Date.now() >= sessionExpiresAt) {
    setApiSession('', null)
    return true
  }
  return false
}

export function getApiToken(): string {
  if (enforceSessionExpiry()) return ''
  return token
}

function readRegisteredEmails(): string[] {
  try {
    const raw = localStorage.getItem(registeredEmailsKey)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed)
      ? parsed.filter((e): e is string => typeof e === 'string').map(normalizeEmail).filter(Boolean)
      : []
  } catch {
    return []
  }
}

export function recordRegisteredEmail(email: string) {
  const normalized = normalizeEmail(email)
  if (!normalized) return
  try {
    const list = readRegisteredEmails()
    if (!list.includes(normalized)) {
      list.push(normalized)
      localStorage.setItem(registeredEmailsKey, JSON.stringify(list))
    }
  } catch {
    // Ignore storage errors.
  }
}

export function clearRegisteredEmail(email: string) {
  const normalized = normalizeEmail(email)
  if (!normalized) return
  try {
    const list = readRegisteredEmails()
    const next = list.filter((e) => e !== normalized)
    if (next.length !== list.length) {
      localStorage.setItem(registeredEmailsKey, JSON.stringify(next))
    }
  } catch {
    // Ignore storage errors.
  }
}

export function isEmailRegisteredLocally(email: string): boolean {
  const normalized = normalizeEmail(email)
  if (!normalized || isUserRemoved(undefined, normalized)) return false
  if (readRegisteredEmails().includes(normalized)) return true
  if (hasApiPasswordReset(normalized)) return true
  if (readApiProfileCache(normalized)) return true
  return false
}

export function clearApiAccountCacheForEmail(email: string) {
  try {
    localStorage.removeItem(collegeKey(email))
    localStorage.removeItem(studentNumberKey(email))
    localStorage.removeItem(profileKey(email))
    localStorage.removeItem(resetKey(email))
    localStorage.removeItem(pendingStoreNameKey(email))
  } catch {
    // Ignore storage errors.
  }
  clearRegisteredEmail(email)
  clearRejectedApplication(email)
  clearApprovedApplication(email)
}

export function purgeApiAccountCache(email: string) {
  clearApiAccountCacheForEmail(email)
  setApiSession('', null)
}

export interface SessionPersistOptions {
  remember?: boolean
  expiresAt?: number
}

export function setApiSession(newToken: string, profile: ApiProfile | null, options?: SessionPersistOptions) {
  if (token !== newToken || !profile?.isAdmin) clearAdminApplications()
  token = newToken
  hasApiToken.value = Boolean(newToken)

  if (!newToken || !profile) {
    sessionPersistent = false
    sessionExpiresAt = null
    apiProfile.value = null
    sessionStatus.value = 'ready'
    apiUsers.value = []
    apiReports.value = []
    apiSafetyReports.value = []
    apiMyProducts.value = []
    apiMyOrders.value = []
    apiStoreOrders.value = []
    apiPayouts.value = []
    apiStoreReviews.value = []
    apiNotifications.value = []
    latestIncomingByPartner.clear()
    unreadMessageCount.value = 0
    adminDataStatus.value = 'idle'
    adminDataError.value = ''
    clearTabSessions()
    clearPersistentSessions()
    return
  }

  const remember = options?.remember ?? sessionPersistent
  const expiresAt = remember
    ? options?.expiresAt ??
      (sessionPersistent && sessionExpiresAt && sessionExpiresAt > Date.now()
        ? sessionExpiresAt
        : Date.now() + REMEMBER_SESSION_MS)
    : null
  sessionPersistent = remember
  sessionExpiresAt = expiresAt

  const cached = readApiProfileCache(profile.email)
  const rejectedRecord = getRejectedApplicationForEmail(profile.email)
  let sellerStatus = profile.sellerStatus
  if (profile.isSeller || profile.storeName || sellerStatus === 'approved') {
    sellerStatus = 'approved'
    clearRejectedApplication(profile.email)
  } else if (sellerStatus === 'rejected' || rejectedRecord) {
    sellerStatus = 'rejected'
  } else if (!sellerStatus || sellerStatus === 'none') {
    if (cached?.sellerStatus && cached.sellerStatus !== 'none') {
      sellerStatus = cached.sellerStatus
    }
  }
  const resolvedProfile: ApiProfile = {
    ...profile,
    studentNumber: profile.studentNumber || cached?.studentNumber || readApiStudentNumber(profile.email),
    isSeller: sellerStatus === 'approved',
    sellerStatus,
    storeName: profile.storeName || (sellerStatus === 'approved' ? cached?.storeName : undefined),
    storeId: profile.storeId ?? (sellerStatus === 'approved' ? cached?.storeId : undefined),
  }
  saveApiProfileCache(resolvedProfile)
  recordRegisteredEmail(resolvedProfile.email)
  apiProfile.value = { ...resolvedProfile, college: readApiCollege(resolvedProfile.email) }
  sessionStatus.value = 'ready'

  try {
    if (remember && expiresAt) {
      clearTabSessions()
      localStorage.removeItem(persistentLocalSessionKey)
      localStorage.setItem(persistentTokenKey, JSON.stringify({ token: newToken, expiresAt }))
    } else {
      clearPersistentSessions()
      sessionStorage.removeItem(localSessionKey)
      sessionStorage.setItem(tokenKey, newToken)
    }
  } catch {
    // Ignore storage errors.
  }

  void loadBuyerData()
  void checkUnreadMessages()
  if (resolvedProfile.isAdmin) void loadAdminData(true)
  if (resolvedProfile.isSeller) void loadSellerData()
}

export function setLocalApiSession(profile: ApiProfile, options?: SessionPersistOptions) {
  clearAdminApplications()
  token = ''
  hasApiToken.value = false

  const remember = options?.remember ?? false
  const expiresAt = remember ? options?.expiresAt ?? Date.now() + REMEMBER_SESSION_MS : null
  sessionPersistent = remember
  sessionExpiresAt = expiresAt

  saveApiProfileCache(profile)
  recordRegisteredEmail(profile.email)
  apiProfile.value = { ...profile, college: readApiCollege(profile.email) }
  sessionStatus.value = 'ready'
  try {
    if (remember && expiresAt) {
      clearTabSessions()
      localStorage.removeItem(persistentTokenKey)
      localStorage.setItem(persistentLocalSessionKey, JSON.stringify({ profile, expiresAt }))
    } else {
      clearPersistentSessions()
      sessionStorage.removeItem(tokenKey)
      sessionStorage.setItem(localSessionKey, JSON.stringify(profile))
    }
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
  if (enforceSessionExpiry()) return
  if (!token || sessionStatus.value === 'ready') return
  if (restoration) return restoration
  const savedToken = token
  const savedPersistent = sessionPersistent
  const savedExpiresAt = sessionExpiresAt
  sessionStatus.value = 'loading'
  restoration = api.profile(savedToken).then(
    (profile) => {
      if (token === savedToken) {
        setApiSession(savedToken, profile, {
          remember: savedPersistent,
          expiresAt: savedExpiresAt ?? undefined,
        })
      }
    },
    (error: unknown) => {
      if (token !== savedToken) return
      if (error instanceof ApiError && (error.status === 401 || error.status === 404)) setApiSession('', null)
      else sessionStatus.value = 'error'
    },
  ).finally(() => { restoration = undefined })
  return restoration
}
