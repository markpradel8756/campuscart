import type {
  Account,
  AppNotification,
  ApplicationStatus,
  CartItem,
  ChatMessage,
  Order,
  OrderStatus,
  Product,
  ProductReport,
  ReportStatus,
  Review,
  SafetyReport,
  SafetyReportStatus,
  SellerStatus,
  VendorApplication,
} from '../types'

import {
  CAMPUS_EMAIL_PATTERN,
  INVALID_CAMPUS_DOMAIN_ERROR,
  STUDENT_ID_PATTERN,
  compressDataUrlForSync,
  formatStudentId,
  normalizeProductImages,
} from '../data/constants'
import { normalizeCategory } from '../data/categories'

const PRODUCT_IMAGES_TAG_RE = /\s*\[cc-images:(\[[\s\S]*?\])\]/
const PRODUCT_CATEGORY_TAG_RE = /\s*\[cc-cat:([^\]]+)\]/
const MAX_EMBED_IMAGES_CHARS = 58_000

function decodeProductDescription(raw: string): { description: string; images: string[]; category: string } {
  let text = raw
  let images: string[] = []
  let category = ''

  const imgMatch = text.match(PRODUCT_IMAGES_TAG_RE)
  if (imgMatch) {
    try {
      const parsed = JSON.parse(imgMatch[1]!) as unknown
      if (Array.isArray(parsed)) {
        images = parsed.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).map((u) => u.trim())
      }
      text = text.replace(PRODUCT_IMAGES_TAG_RE, '')
    } catch {
      // Leave text intact if malformed.
    }
  }

  const catMatch = text.match(PRODUCT_CATEGORY_TAG_RE)
  if (catMatch) {
    category = catMatch[1]!.trim()
    text = text.replace(PRODUCT_CATEGORY_TAG_RE, '')
  }

  return { description: text.trim(), images, category }
}

async function buildSyncableImages(images: string[]): Promise<string[]> {
  if (!images.length) return []
  const urls = images.filter((u) => /^https?:\/\//i.test(u))
  const dataUrls = images.filter((u) => u.startsWith('data:image/'))
  const selected: string[] = []
  let budget = MAX_EMBED_IMAGES_CHARS

  // Always reserve space for compact http(s) URLs first.
  const urlBudget = urls.reduce((sum, u) => sum + u.length + 4, 0)
  const dataBudget = Math.max(0, budget - urlBudget)
  const perDataBudget = dataUrls.length ? Math.max(10_000, Math.floor(dataBudget / dataUrls.length)) : 0

  for (const img of images) {
    if (/^https?:\/\//i.test(img)) {
      if (img.length + 4 <= budget) {
        selected.push(img)
        budget -= img.length + 4
      }
      continue
    }
    if (img.startsWith('data:image/') && budget > 8_000) {
      const target = Math.min(perDataBudget, budget - 4)
      const compact = await compressDataUrlForSync(img, target)
      if (compact && compact.length + 4 <= budget) {
        selected.push(compact)
        budget -= compact.length + 4
      }
    }
  }
  return selected
}

function encodeProductDescription(description: string, images: string[], category?: string): string {
  const base = description.trim()
  const tags: string[] = []
  const cleanCat = category?.trim()
  if (cleanCat) tags.push(`[cc-cat:${normalizeCategory(cleanCat)}]`)
  if (images.length) tags.push(`[cc-images:${JSON.stringify(images)}]`)
  if (!tags.length) return base
  return base ? `${base}\n\n${tags.join(' ')}` : tags.join(' ')
}

const baseUrl = import.meta.env.VITE_API_URL?.trim().replace(/\/+$/, '') ?? ''
export const apiEnabled = baseUrl !== ''

const slowDelay = 5_000
const timeout = 90_000

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
  }
}

export function isDuplicateEmailError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false
  if (error.status === 409) return true
  return /(email|account|user).*(already\s*(exist|registered|in\s*use|taken)|duplicate|unique)|already\s*(exist|registered|in\s*use|taken)|unique\s+constraint/i.test(
    error.message,
  )
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

function listFrom(value: unknown, ...keys: string[]): unknown[] {
  if (Array.isArray(value)) return value
  const obj = record(value)
  if (!obj) return []
  for (const key of keys) {
    if (Array.isArray(obj[key])) return obj[key] as unknown[]
  }
  for (const val of Object.values(obj)) {
    if (Array.isArray(val)) return val as unknown[]
  }
  return obj.id !== undefined ? [obj] : []
}

function string(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function number(value: unknown): number {
  if (typeof value === 'number' || string(value)) return Number(value)
  return NaN
}

interface RequestFeedback {
  onSlow?: () => void
  signal?: AbortSignal
}

interface RequestOptions extends RequestFeedback {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: object
  token?: string
  ignoreSuccessBody?: boolean
  allowEmpty?: boolean
}

async function request(path: string, options: RequestOptions = {}): Promise<unknown> {
  if (!apiEnabled) throw new ApiError('The CampusCart API URL is missing.')

  const controller = new AbortController()
  const abort = () => controller.abort()
  options.signal?.addEventListener('abort', abort, { once: true })
  if (options.signal?.aborted) abort()
  const slowTimer = options.onSlow && setTimeout(options.onSlow, slowDelay)
  const timeoutTimer = setTimeout(abort, timeout)
  const headers = new Headers({ Accept: 'application/json' })
  if (options.body) headers.set('Content-Type', 'application/json')
  if (options.token) headers.set('Authorization', `Bearer ${options.token}`)

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? (options.body ? 'POST' : 'GET'),
      body: options.body ? JSON.stringify(options.body) : undefined,
      credentials: 'omit',
      cache: options.token ? 'no-store' : 'default',
      redirect: 'error',
      headers,
      signal: controller.signal,
    })
    if ([502, 503, 504].includes(response.status)) {
      throw new ApiError('CampusCart may still be starting. Please try again in a moment.', response.status)
    }
    if (response.ok && options.ignoreSuccessBody) return
    const isJson = response.headers.get('content-type')?.includes('application/json')
    if (!response.ok) {
      const error = isJson ? record(await response.json().catch(() => null)) : null
      const details = error?.message ?? error?.error
      const message = Array.isArray(details) ? details.map(string).filter(Boolean).join(' ') : string(details)
      throw new ApiError(
        (response.status < 500 && message) || `CampusCart returned an error (HTTP ${response.status}).`,
        response.status,
      )
    }
    const body = options.allowEmpty ? await response.text() : undefined
    if (body !== undefined && !body.trim()) return null
    if (!isJson) throw new ApiError('CampusCart returned an unexpected response. Please try again.')
    const payload: unknown = body === undefined ? await response.json() : JSON.parse(body)
    const wrapper = record(payload)
    if (options.method === 'DELETE' && (wrapper?.success === false || wrapper?.deleted === false)) {
      throw new ApiError(string(wrapper.message) || 'The server rejected the deletion.')
    }
    if (options.allowEmpty && wrapper?.data === null) return null
    return wrapper?.data ?? payload
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (options.signal?.aborted) throw error
    if (controller.signal.aborted) {
      throw new ApiError('CampusCart took too long to respond. The service may still be starting. Please try again.')
    }
    if (error instanceof SyntaxError) throw new ApiError('CampusCart returned invalid JSON. Please try again.')
    throw new ApiError('Could not reach CampusCart. Check your connection and try again.')
  } finally {
    clearTimeout(timeoutTimer)
    clearTimeout(slowTimer)
    options.signal?.removeEventListener('abort', abort)
  }
}

function productFromApi(value: unknown): Product | null {
  const item = record(value)
  const id = number(item?.id)
  const name = string(item?.name)
  const price = number(item?.price)
  const stock = number(item?.stock ?? item?.quantity)
  if (!Number.isSafeInteger(id) || id < 1 || !name || !Number.isFinite(price) || price < 0
    || !Number.isSafeInteger(stock) || stock < 0) {
    return null
  }
  const storeObj = record(item?.store)
  const catObj = record(item?.category)
  const storeId = number(item?.storeId ?? storeObj?.id)
  const storeOwnerId = number(storeObj?.ownerId ?? storeObj?.userId)
  const categoryId = number(item?.categoryId ?? catObj?.id)
  const { description, images: embeddedImages, category: embeddedCategory } = decodeProductDescription(string(item?.description))
  const rawImageArray = [
    ...(Array.isArray(item?.images) ? item.images : []),
    ...(Array.isArray(item?.imageUrls) ? item.imageUrls : []),
  ]
    .map((entry) => (typeof entry === 'string' ? entry : string(record(entry)?.url ?? record(entry)?.imageUrl)))
    .filter(Boolean)
  const directImage = string(item?.imageUrl) || string(item?.image)
  const images = normalizeProductImages([...rawImageArray, ...embeddedImages], directImage)
  const rawCategory = embeddedCategory || string(catObj?.name) || string(item?.category)
  return {
    id,
    name,
    price,
    stock,
    category: normalizeCategory(rawCategory),
    categoryId: Number.isSafeInteger(categoryId) ? categoryId : undefined,
    store: string(storeObj?.name) || string(item?.store) || 'Campus seller',
    storeId: Number.isSafeInteger(storeId) ? storeId : undefined,
    storeOwnerId: Number.isSafeInteger(storeOwnerId) ? storeOwnerId : undefined,
    description,
    condition: string(item?.condition),
    image: images[0] ?? '',
    images: images.length ? images : undefined,
    rating: string(item?.rating) || (typeof item?.rating === 'number' ? String(item.rating) : ''),
  }
}

function extractApplicationStatus(user: Record<string, unknown>): string {
  const direct =
    string(user.sellerStatus ?? user.seller_status) ||
    string(user.applicationStatus ?? user.application_status) ||
    string(user.vendorStatus ?? user.vendor_status)
  if (direct) return direct

  const nested = record(user.sellerApplication ?? user.seller_application ?? user.application ?? user.vendorApplication)
  if (nested) {
    const nestedStatus = string(nested.status)
    if (nestedStatus) return nestedStatus
  }

  const apps = listFrom(user.sellerApplications ?? user.seller_applications ?? user.applications ?? user.storeApplications)
  if (apps.length) {
    const latest = record(apps[apps.length - 1])
    if (latest) {
      const latestStatus = string(latest.status)
      if (latestStatus) return latestStatus
    }
  }
  return ''
}

function normalizeSellerStatus(rawRole: string, rawStatus: string, hasStore: boolean, isSellerFlag = false): SellerStatus {
  const s = rawStatus.trim().toLowerCase()
  const r = rawRole.trim().toUpperCase()
  if (
    hasStore ||
    isSellerFlag ||
    s === 'approved' ||
    s === 'active' ||
    s === 'accepted' ||
    s === 'verified' ||
    r === 'SELLER' ||
    r === 'VENDOR' ||
    r === 'APPROVED_SELLER' ||
    r === 'MERCHANT' ||
    r === 'STORE_OWNER'
  ) {
    return 'approved'
  }
  if (s === 'pending' || s === 'in_review' || s === 'under_review' || s === 'submitted') return 'pending'
  if (s === 'rejected' || s === 'declined' || s === 'denied' || s === 'not_approved' || s === 'disapproved' || s === 'refused') return 'rejected'
  return 'none'
}

function normalizeAppStatus(value: unknown): ApplicationStatus {
  const s = string(value).toUpperCase()
  if (s === 'APPROVED' || s === 'ACCEPTED') return 'Approved'
  if (s === 'REJECTED' || s === 'DECLINED' || s === 'DENIED' || s === 'NOT_APPROVED' || s === 'DISAPPROVED' || s === 'REFUSED') return 'Rejected'
  return 'Pending'
}

function normalizeReportStatus(value: unknown): ReportStatus {
  const s = string(value).toUpperCase()
  if (s === 'RESOLVED' || s === 'CLOSED' || s === 'DISMISSED') return 'Resolved'
  if (s === 'UNDER_REVIEW' || s === 'REVIEWING' || s === 'IN_REVIEW') return 'Under review'
  return 'Pending'
}

function normalizeOrderStatus(value: unknown): OrderStatus {
  const s = string(value).toUpperCase()
  if (s.includes('CANCEL')) return 'Cancelled'
  if (s.includes('COMPLET') || s === 'DELIVERED' || s === 'CONFIRMED_BY_BUYER') return 'Completed'
  if (s.includes('READY')) return 'Ready for Pickup'
  if (s.includes('CONFIRM') || s === 'PROCESSING' || s === 'PAID') return 'Confirmed'
  return 'Pending'
}

function userFromApi(value: unknown): Account | null {
  const user = record(value)
  if (!user) return null
  const rawId = user.id ?? user.userId ?? user.sub
  const email = string(user.email).toLowerCase()
  if (!email || (typeof rawId !== 'number' && !string(rawId))) return null
  const apiId = number(rawId)
  const first = string(user.firstName ?? user.first_name)
  const last = string(user.lastName ?? user.last_name)
  const name = [first, last].filter(Boolean).join(' ') || string(user.name) || email
  const roleStr = string(user.role).toUpperCase()
  const roles = Array.isArray(user.roles) ? user.roles.map((r) => string(r).toUpperCase()) : []
  const storeObj = record(user.store) ?? (Array.isArray(user.stores) ? record(user.stores[0]) : undefined)
  const storeId = number(storeObj?.id)
  const storeName = string(storeObj?.name ?? user.storeName)
  const isAdmin =
    roleStr === 'ADMIN' ||
    roleStr === 'SUPER_ADMIN' ||
    roles.includes('ADMIN') ||
    user.isAdmin === true
  const sellerStatus = normalizeSellerStatus(
    roleStr,
    extractApplicationStatus(user),
    Boolean(storeName),
    user.isSeller === true || user.isApprovedSeller === true || roles.includes('SELLER') || roles.includes('VENDOR'),
  )
  return {
    id: `api-${rawId}`,
    apiId: Number.isSafeInteger(apiId) ? apiId : undefined,
    name,
    email,
    studentNumber: string(user.studentNumber ?? user.student_number ?? user.studentId ?? user.student_id),
    department: string(user.department) || 'Campus Member',
    campus: string(record(user.campus)?.name ?? user.campus) || 'Main Campus',
    notificationsOn: true,
    sellerStatus,
    isAdmin,
    storeId: Number.isSafeInteger(storeId) ? storeId : undefined,
    storeName,
    storeType: 'Student-owned store',
    storePayments: 'Cash on pickup',
  }
}

function applicationFromApi(value: unknown): VendorApplication | null {
  const app = record(value)
  if (!app) return null
  const id = number(app.id ?? app.applicationId)
  if (!Number.isSafeInteger(id) || id <= 0) return null
  const userObj = record(app.user) ?? record(app.applicant)
  const first = string(userObj?.firstName ?? userObj?.first_name)
  const last = string(userObj?.lastName ?? userObj?.last_name)
  const applicant = [first, last].filter(Boolean).join(' ') || string(userObj?.name) || string(app.applicantName) || 'Campus student'
  const email = string(userObj?.email ?? app.email).toLowerCase()
  const userId = app.userId ?? userObj?.id
  const reason = string(app.reason ?? app.description)
  const storeName = string(app.storeName ?? app.name) || `${applicant}’s Store`
  return {
    id,
    fromApi: true,
    accountId: userId !== undefined && userId !== null ? `api-${userId}` : null,
    applicant,
    email,
    name: storeName,
    type: string(app.type) || 'Student-owned store',
    status: normalizeAppStatus(app.status),
    permit: string(app.permit) || 'Student seller',
    campus: string(app.campus) || 'Main Campus',
    location: string(app.location) || 'Main Campus',
    category: string(app.category) || 'Campus finds',
    description: reason,
    image: string(app.imageUrl ?? app.image) || undefined,
  }
}

const SAFETY_REPORT_PREFIX = '[SAFETY_VIOLATION]'

export function encodeSafetyReportReason(report: Omit<SafetyReport, 'id' | 'status' | 'fromApi'>): string {
  const payload = {
    a: report.action,
    sa: report.sellerAccountId ?? '',
    si: report.sellerApiId ?? 0,
    sn: report.sellerName.slice(0, 80),
    se: report.sellerEmail.slice(0, 120),
    sid: report.sellerStudentId.slice(0, 24),
    st: report.storeName.slice(0, 80),
    pi: report.productId ?? 0,
    pn: report.productName.slice(0, 120),
    pd: report.productDescription.slice(0, 240),
    pc: report.productCategory.slice(0, 60),
    pco: report.productCondition.slice(0, 40),
    pp: report.productPrice,
    ps: report.productStock,
    cats: report.categories.slice(0, 5),
    kw: report.matchedKeywords.slice(0, 8),
    r: report.reason.slice(0, 240),
    ts: report.createdAt,
  }
  return `${SAFETY_REPORT_PREFIX}${JSON.stringify(payload)}`
}

function safetyReportFromApiRow(value: unknown): SafetyReport | null {
  const rep = record(value)
  if (!rep) return null
  const reasonRaw = string(rep.reason)
  if (!reasonRaw.startsWith(SAFETY_REPORT_PREFIX)) return null
  const id = number(rep.id ?? rep.reportId)
  if (!Number.isSafeInteger(id)) return null
  try {
    const parsed = record(JSON.parse(reasonRaw.slice(SAFETY_REPORT_PREFIX.length)))
    if (!parsed) return null
    const reporterObj = record(rep.reporter) ?? record(rep.user)
    const fallbackName = [string(reporterObj?.firstName), string(reporterObj?.lastName)].filter(Boolean).join(' ')
      || string(reporterObj?.name)
      || 'Campus seller'
    const rawStatus = string(rep.status).toUpperCase()
    const status: SafetyReportStatus =
      rawStatus === 'RESOLVED' || rawStatus === 'CLOSED'
        ? 'Action taken'
        : rawStatus === 'DISMISSED'
          ? 'Dismissed'
          : rawStatus === 'UNDER_REVIEW' || rawStatus === 'IN_REVIEW'
            ? 'Under review'
            : 'Pending'
    const sellerApiId = number(parsed.si)
    const productId = number(parsed.pi)
    const price = number(parsed.pp)
    const stock = number(parsed.ps)
    return {
      id,
      fromApi: true,
      action: parsed.a === 'edit' ? 'edit' : 'create',
      sellerAccountId: string(parsed.sa) || undefined,
      sellerApiId: Number.isSafeInteger(sellerApiId) && sellerApiId > 0 ? sellerApiId : undefined,
      sellerName: string(parsed.sn) || fallbackName,
      sellerEmail: string(parsed.se).toLowerCase() || string(reporterObj?.email).toLowerCase(),
      sellerStudentId: string(parsed.sid),
      storeName: string(parsed.st) || 'Campus store',
      productId: Number.isSafeInteger(productId) && productId > 0 ? productId : undefined,
      productName: string(parsed.pn) || 'Attempted listing',
      productDescription: string(parsed.pd),
      productCategory: string(parsed.pc) || 'Uncategorized',
      productCondition: string(parsed.pco),
      productPrice: Number.isFinite(price) && price >= 0 ? price : 0,
      productStock: Number.isSafeInteger(stock) && stock >= 0 ? stock : 0,
      categories: Array.isArray(parsed.cats) ? parsed.cats.map(string).filter(Boolean) : [],
      matchedKeywords: Array.isArray(parsed.kw) ? parsed.kw.map(string).filter(Boolean) : [],
      reason: string(parsed.r) || 'Attempted to list a prohibited item.',
      status,
      createdAt: string(parsed.ts) || string(rep.createdAt) || new Date().toISOString(),
    }
  } catch {
    return null
  }
}

function reportFromApi(value: unknown): ProductReport | null {
  const rep = record(value)
  if (!rep) return null
  if (string(rep.reason).startsWith(SAFETY_REPORT_PREFIX)) return null
  const id = number(rep.id ?? rep.reportId)
  if (!Number.isSafeInteger(id)) return null
  const prod = record(rep.product)
  const reporterObj = record(rep.reporter) ?? record(rep.user)
  const reporterName = [string(reporterObj?.firstName), string(reporterObj?.lastName)].filter(Boolean).join(' ')
    || string(reporterObj?.name)
    || string(reporterObj?.email)
    || string(rep.reporter)
    || 'Campus member'
  return {
    id,
    fromApi: true,
    name: string(prod?.name) || string(rep.productName) || `Product #${rep.productId ?? id}`,
    reason: string(rep.reason) || 'Reported listing',
    status: normalizeReportStatus(rep.status),
    reporter: reporterName,
  }
}

function orderFromApi(value: unknown, fallbackBuyerId = ''): Order | null {
  const o = record(value)
  if (!o) return null
  const rawId = number(o.id)
  if (!Number.isSafeInteger(rawId)) return null
  const rawItems = listFrom(o.items ?? o.orderItems ?? o.order_items)
  const items: CartItem[] = rawItems.flatMap((entry) => {
    const line = record(entry)
    if (!line) return []
    const prodObj = record(line.product)
    const fallbackId = number(line.productId ?? line.product_id ?? prodObj?.id)
    const fallbackPrice = number(line.price ?? line.unitPrice ?? line.unit_price ?? prodObj?.price)
    const fallbackStock = number(prodObj?.stock)
    const prod = productFromApi(line.product) ?? {
      id: Number.isSafeInteger(fallbackId) && fallbackId > 0 ? fallbackId : 0,
      name: string(line.productName ?? line.product_name ?? prodObj?.name) || `Item #${Number.isSafeInteger(fallbackId) ? fallbackId : ''}`,
      price: Number.isFinite(fallbackPrice) && fallbackPrice >= 0 ? fallbackPrice : 0,
      category: string(record(prodObj?.category)?.name ?? prodObj?.category) || 'Uncategorized',
      condition: string(prodObj?.condition),
      store: string(record(o.store)?.name ?? record(prodObj?.store)?.name ?? line.storeName) || 'Campus seller',
      image: string(prodObj?.imageUrl ?? prodObj?.image),
      stock: Number.isSafeInteger(fallbackStock) && fallbackStock >= 0 ? fallbackStock : 1,
      rating: '',
    }
    const qty = Math.max(1, Math.floor(number(line.quantity ?? line.qty) || 1))
    const orderItemId = number(line.id)
    return [{ product: prod, qty, orderItemId: Number.isSafeInteger(orderItemId) ? orderItemId : undefined }]
  })
  const buyerObj = record(o.buyer) ?? record(o.user)
  const buyerName = [string(buyerObj?.firstName), string(buyerObj?.lastName)].filter(Boolean).join(' ')
    || string(buyerObj?.name)
    || string(buyerObj?.email)
    || 'Campus buyer'
  const buyerIdRaw = o.buyerId ?? o.userId ?? buyerObj?.id
  const delivery = record(o.delivery)
  const status = normalizeOrderStatus(delivery?.status ?? o.status)
  const rawDeliveryStatus = string(delivery?.status ?? o.status).toUpperCase()
  const buyerConfirmed =
    delivery?.buyerConfirmed === true ||
    delivery?.buyer_confirmed === true ||
    delivery?.confirmedByBuyer === true ||
    o.buyerConfirmed === true ||
    rawDeliveryStatus === 'CONFIRMED_BY_BUYER' ||
    status === 'Completed'
  const sellerConfirmed =
    delivery?.sellerConfirmed === true ||
    delivery?.seller_confirmed === true ||
    delivery?.confirmedBySeller === true ||
    o.sellerConfirmed === true ||
    rawDeliveryStatus === 'CONFIRMED_BY_SELLER' ||
    status === 'Completed'
  return {
    id: `CM-${rawId}`,
    apiId: rawId,
    items,
    status,
    payment: string(record(o.payment)?.method ?? o.paymentMethod ?? o.payment) || 'Cash on pickup',
    location: string(delivery?.location ?? o.pickupLocation ?? o.location) || 'Main Campus',
    time: string(delivery?.pickupTime ?? o.pickupTime ?? o.createdAt) || new Date().toISOString(),
    reviewed: o.reviewed === true,
    buyerConfirmed,
    sellerConfirmed,
    buyerId: buyerIdRaw !== undefined && buyerIdRaw !== null ? `api-${buyerIdRaw}` : fallbackBuyerId,
    buyerName,
  }
}

export interface ApiProfile {
  id: string
  name: string
  email: string
  studentNumber: string
  isAdmin?: boolean
  isSeller?: boolean
  sellerStatus?: SellerStatus
  storeName?: string
  storeId?: number
}

export interface ApiCategory {
  id: number
  name: string
}

export interface ApiStore {
  id: number
  name: string
  ownerId: number
  ownerName: string
}

export interface ApiPayout {
  id: number
  amount: number
  status: string
  date: string
}

export interface ApiRegistration {
  firstName: string
  lastName: string
  email: string
  studentNumber: string
  password: string
}

async function requestAppApi(path: string, body: object, options: RequestFeedback = {}): Promise<Record<string, unknown>> {
  const controller = new AbortController()
  const abort = () => controller.abort()
  options.signal?.addEventListener('abort', abort, { once: true })
  if (options.signal?.aborted) abort()
  const slowTimer = options.onSlow && setTimeout(options.onSlow, slowDelay)
  const timeoutTimer = setTimeout(abort, 30_000)

  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    const isJson = response.headers.get('content-type')?.includes('application/json')
    const payload = isJson ? record(await response.json()) : undefined
    if (!response.ok) {
      const msg = string(payload?.message) || string(payload?.error)
      throw new ApiError(msg || `Email verification service returned an error (HTTP ${response.status}).`, response.status)
    }
    if (!payload) throw new ApiError('Unexpected response from the email verification service.')
    return payload
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (options.signal?.aborted) throw error
    if (controller.signal.aborted) throw new ApiError('Sending the verification email took too long. Please try again.')
    throw new ApiError('Could not reach the email verification service. Please try again.')
  } finally {
    clearTimeout(timeoutTimer)
    clearTimeout(slowTimer)
    options.signal?.removeEventListener('abort', abort)
  }
}

export const api = {
  async listProducts(onSlow?: () => void): Promise<Product[]> {
    const payload = await request('/products', { onSlow })
    const items = listFrom(payload, 'products', 'items')
    return items.map(productFromApi).filter((p): p is Product => p !== null)
  },
  async listCategories(): Promise<ApiCategory[]> {
    const payload = await request('/categories')
    return listFrom(payload, 'categories', 'items')
      .map((item) => {
        const obj = record(item)
        const id = number(obj?.id)
        const name = string(obj?.name)
        return Number.isSafeInteger(id) && name ? { id, name } : null
      })
      .filter((c): c is ApiCategory => c !== null)
  },
  async listStores(): Promise<ApiStore[]> {
    const payload = await request('/stores')
    return listFrom(payload, 'stores', 'items')
      .map((item) => {
        const obj = record(item)
        const id = number(obj?.id)
        const name = string(obj?.name)
        const ownerId = number(obj?.ownerId ?? record(obj?.owner)?.id)
        const owner = record(obj?.owner)
        const ownerName = [string(owner?.firstName), string(owner?.lastName)].filter(Boolean).join(' ')
        return Number.isSafeInteger(id) && name
          ? { id, name, ownerId: Number.isSafeInteger(ownerId) ? ownerId : 0, ownerName }
          : null
      })
      .filter((s): s is ApiStore => s !== null)
  },
  async login(email: string, password: string, options: RequestFeedback): Promise<string> {
    const payload = record(await request('/auth/login', { ...options, body: { email, password } }))
    const token = string(payload?.access_token) || string(payload?.accessToken) || string(payload?.token)
    if (!token) throw new ApiError('Sign-in returned an unexpected response. The API did not provide a token.')
    return token
  },
  async register(input: ApiRegistration, options: RequestFeedback): Promise<void> {
    const email = input.email.trim().toLowerCase()
    if (!CAMPUS_EMAIL_PATTERN.test(email)) {
      throw new ApiError(INVALID_CAMPUS_DOMAIN_ERROR, 400)
    }
    const studentNumber = formatStudentId(input.studentNumber)
    if (!STUDENT_ID_PATTERN.test(studentNumber)) {
      throw new ApiError('Student ID is required in the format XXX-XXXXX (e.g. 123-45678).', 400)
    }
    await request('/auth/register', { ...options, body: { ...input, email, studentNumber }, ignoreSuccessBody: true })
  },
  async profile(token: string, options?: RequestFeedback): Promise<ApiProfile> {
    const payload = record(await request('/auth/profile', { ...options, token, allowEmpty: true }))
    if (!payload || payload.user === null) throw new ApiError('This session is no longer valid.', 401)
    const user = record(payload?.user) ?? payload
    const id = user?.id ?? user?.userId ?? user?.sub
    const email = string(user?.email)
    if (!email || (typeof id !== 'number' && !string(id))) {
      throw new ApiError('The API returned an unexpected account profile format.')
    }
    const name = [string(user?.firstName ?? user?.first_name), string(user?.lastName ?? user?.last_name)].filter(Boolean).join(' ')
    const roleStr = string(user?.role).toUpperCase()
    const roles = Array.isArray(user?.roles) ? user.roles.map((r) => string(r).toUpperCase()) : []
    const storeObj = record(user?.store) ?? (Array.isArray(user?.stores) ? record(user.stores[0]) : undefined)
    const storeId = number(storeObj?.id)
    const storeName = string(storeObj?.name ?? user?.storeName)
    const sellerStatus = normalizeSellerStatus(
      roleStr,
      user ? extractApplicationStatus(user) : '',
      Boolean(storeName),
      user?.isSeller === true || user?.isApprovedSeller === true || roles.includes('SELLER') || roles.includes('VENDOR'),
    )
    return {
      id: String(id),
      email,
      name: name || string(user?.name) || email,
      studentNumber: string(user?.studentNumber ?? user?.student_number ?? user?.studentId ?? user?.student_id),
      isAdmin:
        roleStr === 'ADMIN' ||
        roleStr === 'SUPER_ADMIN' ||
        roles.includes('ADMIN') ||
        user?.isAdmin === true,
      isSeller: sellerStatus === 'approved',
      sellerStatus,
      storeName: storeName || undefined,
      storeId: Number.isSafeInteger(storeId) ? storeId : undefined,
    }
  },
  async getUser(id: string, token: string, options?: RequestFeedback): Promise<Account | null> {
    const payload = await request(`/users/${encodeURIComponent(id)}`, { ...options, token, allowEmpty: true })
    if (payload === null || record(payload)?.user === null) return null
    const user = userFromApi(record(payload)?.user ?? payload)
    if (!user) throw new ApiError('The API returned an unexpected user record.')
    return user
  },
  async sessionUser(id: string, token: string, options?: RequestFeedback): Promise<Account | null> {
    try {
      const user = await api.getUser(id, token, options)
      if (!user || user.id !== `api-${id}`) throw new ApiError('This account is no longer available.', 404)
      return user
    } catch (error) {
      // Some roles can read their own profile but cannot access the user directory.
      if (error instanceof ApiError && error.status === 403) return null
      throw error
    }
  },
  async sessionProfile(token: string, options?: RequestFeedback): Promise<ApiProfile> {
    const profile = await api.profile(token, options)
    // A token can still contain a profile after its user row has been deleted.
    await api.sessionUser(profile.id, token, options)
    return profile
  },
  async updateProfile(token: string, input: { firstName: string; lastName: string }): Promise<void> {
    await request('/users/profile', { method: 'PATCH', token, body: input, ignoreSuccessBody: true })
  },
  async listUsers(token: string): Promise<Account[]> {
    const payload = await request('/users', { token })
    return listFrom(payload, 'users', 'items')
      .map(userFromApi)
      .filter((u): u is Account => u !== null)
  },
  async deleteUser(id: string, token: string, options?: RequestFeedback): Promise<void> {
    const result = await request(`/users/${encodeURIComponent(id)}`, {
      ...options,
      method: 'DELETE',
      token,
      allowEmpty: true,
    })
    const response = record(result)
    if (result === false || response?.success === false || response?.deleted === false) {
      throw new ApiError(string(response?.message) || 'The server did not delete the account.')
    }
  },
  async applySeller(token: string, reason: string): Promise<number> {
    const application = record(await request('/stores/apply', { method: 'POST', token, body: { reason } }))
    const id = number(application?.id)
    if (!Number.isSafeInteger(id) || id <= 0 || string(application?.status).toUpperCase() !== 'PENDING') {
      throw new ApiError('The server did not return a pending application ID. Your submission could not be confirmed.')
    }
    return id
  },
  async listApplications(token: string): Promise<VendorApplication[]> {
    const payload = await request('/stores/applications', { token })
    const response = record(payload)
    const rows = Array.isArray(payload) ? payload : [
      response?.applications, response?.sellerApplications, response?.storeApplications, response?.items,
    ].find(Array.isArray)
    if (!rows) throw new ApiError('The server returned an unexpected application list.')
    return rows.map((row) => {
      const application = applicationFromApi(row)
      if (!application) throw new ApiError('The server returned a seller application without a valid ID.')
      return application
    })
  },
  async approveApplication(token: string, id: number): Promise<void> {
    await request(`/stores/applications/${id}/approve`, { method: 'PATCH', token, ignoreSuccessBody: true })
  },
  async rejectApplication(token: string, id: number): Promise<boolean> {
    try {
      await request(`/stores/applications/${id}/reject`, { method: 'PATCH', token, ignoreSuccessBody: true })
      return true
    } catch (error) {
      if (error instanceof ApiError && (error.status === 404 || error.status === 405)) {
        return false
      }
      throw error
    }
  },
  async createStore(token: string, name: string): Promise<ApiStore | null> {
    const payload = await request('/stores', { method: 'POST', token, body: { name } })
    const obj = record(payload)
    const id = number(obj?.id)
    const storeName = string(obj?.name) || name
    const ownerId = number(obj?.ownerId ?? record(obj?.owner)?.id)
    return Number.isSafeInteger(id)
      ? { id, name: storeName, ownerId: Number.isSafeInteger(ownerId) ? ownerId : 0, ownerName: '' }
      : null
  },
  async updateMyStore(token: string, body: { name: string }): Promise<void> {
    await request('/stores/my-store', { method: 'PATCH', token, body, ignoreSuccessBody: true })
  },
  async getPayouts(token: string): Promise<ApiPayout[]> {
    const payload = await request('/stores/payouts', { token })
    return listFrom(payload, 'payouts', 'items')
      .map((item) => {
        const obj = record(item)
        const id = number(obj?.id)
        const amount = number(obj?.amount)
        if (!Number.isSafeInteger(id) || !Number.isFinite(amount)) return null
        return {
          id,
          amount,
          status: string(obj?.status) || 'Paid',
          date: string(obj?.createdAt ?? obj?.date) || '',
        }
      })
      .filter((p): p is ApiPayout => p !== null)
  },
  async listMyProducts(token: string): Promise<Product[]> {
    const payload = await request('/products/my-products', { token })
    return listFrom(payload, 'products', 'items')
      .map(productFromApi)
      .filter((p): p is Product => p !== null)
  },
  async createProduct(
    token: string,
    input: { name: string; description: string; price: number; stock: number; categoryId: number; category?: string; images?: string[] },
  ): Promise<Product | null> {
    const cleanImages = normalizeProductImages(input.images)
    const canonicalCat = input.category ? normalizeCategory(input.category) : undefined
    const baseBody = {
      name: input.name,
      price: input.price,
      stock: input.stock,
      categoryId: input.categoryId,
    }
    const postWithDescription = async (desc: string): Promise<Product | null> => {
      const payload = await request('/products', {
        method: 'POST',
        token,
        body: { ...baseBody, description: desc },
      })
      const item = record(payload)?.product ?? payload
      return productFromApi(item)
    }

    if (!cleanImages.length) {
      return postWithDescription(encodeProductDescription(input.description, [], canonicalCat))
    }

    const syncImages = await buildSyncableImages(cleanImages)
    if (syncImages.length) {
      try {
        return await postWithDescription(encodeProductDescription(input.description, syncImages, canonicalCat))
      } catch (error) {
        if (!(error instanceof ApiError) || (error.status !== 413 && error.status !== 400 && error.status !== 500)) {
          throw error
        }
      }
    }

    const httpOnly = cleanImages.filter((u) => /^https?:\/\//i.test(u))
    if (httpOnly.length && httpOnly.length !== syncImages.length) {
      try {
        return await postWithDescription(encodeProductDescription(input.description, httpOnly, canonicalCat))
      } catch (error) {
        if (!(error instanceof ApiError) || (error.status !== 413 && error.status !== 400 && error.status !== 500)) {
          throw error
        }
      }
    }

    return postWithDescription(encodeProductDescription(input.description, [], canonicalCat))
  },
  async updateProduct(
    token: string,
    id: number,
    input: {
      name: string
      description: string
      price: number
      stock: number
      category?: string
      categoryId?: number
      images?: string[]
    },
  ): Promise<Product | null> {
    const cleanImages = normalizeProductImages(input.images)
    const canonicalCat = input.category ? normalizeCategory(input.category) : undefined
    const syncImages = cleanImages.length ? await buildSyncableImages(cleanImages) : []
    const body = {
      name: input.name,
      description: encodeProductDescription(input.description, syncImages, canonicalCat),
      price: input.price,
      stock: input.stock,
      ...(input.categoryId ? { categoryId: input.categoryId } : {}),
    }
    try {
      const payload = await request(`/products/${id}`, { method: 'PATCH', token, body })
      const item = record(payload)?.product ?? payload
      return productFromApi(item)
    } catch (error) {
      if (error instanceof ApiError && (error.status === 404 || error.status === 405)) {
        return null
      }
      if (error instanceof ApiError && (error.status === 413 || error.status === 400) && syncImages.length) {
        try {
          const payload = await request(`/products/${id}`, {
            method: 'PATCH',
            token,
            body: { ...body, description: encodeProductDescription(input.description, [], canonicalCat) },
          })
          const item = record(payload)?.product ?? payload
          return productFromApi(item)
        } catch (retryError) {
          if (retryError instanceof ApiError && (retryError.status === 404 || retryError.status === 405)) {
            return null
          }
          throw retryError
        }
      }
      throw error
    }
  },
  async deleteProduct(token: string, id: number): Promise<void> {
    await request(`/products/${id}`, { method: 'DELETE', token, ignoreSuccessBody: true })
  },
  async reportProduct(token: string, productId: number, reason: string): Promise<void> {
    await request('/products/report', { method: 'POST', token, body: { productId, reason }, ignoreSuccessBody: true })
  },
  async listReports(token: string): Promise<ProductReport[]> {
    const payload = await request('/products/admin/reports', { token })
    return listFrom(payload, 'reports', 'items')
      .map(reportFromApi)
      .filter((r): r is ProductReport => r !== null)
  },
  async listAdminReports(token: string): Promise<{ productReports: ProductReport[]; safetyReports: SafetyReport[] }> {
    const payload = await request('/products/admin/reports', { token })
    const rows = listFrom(payload, 'reports', 'items')
    const productReports = rows.map(reportFromApi).filter((r): r is ProductReport => r !== null)
    const safetyReports = rows.map(safetyReportFromApiRow).filter((r): r is SafetyReport => r !== null)
    return { productReports, safetyReports }
  },
  async resolveReport(token: string, id: number): Promise<void> {
    await request(`/products/admin/reports/${id}/resolve`, { method: 'PATCH', token, ignoreSuccessBody: true })
  },
  async getCart(token: string): Promise<{ productId: number; qty: number }[]> {
    const payload = await request('/cart', { token })
    const items = listFrom(payload, 'items', 'cartItems', 'cart')
    return items
      .map((item) => {
        const obj = record(item)
        const productId = number(obj?.productId ?? record(obj?.product)?.id)
        const qty = number(obj?.quantity ?? obj?.qty)
        return Number.isSafeInteger(productId) && productId > 0 && Number.isFinite(qty) && qty > 0
          ? { productId, qty: Math.floor(qty) }
          : null
      })
      .filter((l): l is { productId: number; qty: number } => l !== null)
  },
  async addToCart(token: string, productId: number, quantity: number): Promise<void> {
    await request('/cart/add', { method: 'POST', token, body: { productId, quantity }, ignoreSuccessBody: true })
  },
  async checkout(token: string, buyerId = ''): Promise<Order[]> {
    const payload = await request('/orders/checkout', { method: 'POST', token, body: { acceptedPolicy: true } })
    if (Array.isArray(payload)) {
      return payload.map((entry) => orderFromApi(entry, buyerId)).filter((o): o is Order => o !== null)
    }
    const obj = record(payload)
    if (!obj) return []
    if (Array.isArray(obj.orders)) {
      return obj.orders.map((entry) => orderFromApi(entry, buyerId)).filter((o): o is Order => o !== null)
    }
    if (obj.order) {
      const wrapped = orderFromApi(obj.order, buyerId)
      if (wrapped) return [wrapped]
    }
    const single = orderFromApi(obj, buyerId)
    return single ? [single] : []
  },
  async submitPayment(token: string, orderId: number, method: string, paymentDetails: string): Promise<void> {
    await request('/payments/checkout', {
      method: 'POST',
      token,
      body: { orderId, method, paymentDetails },
      ignoreSuccessBody: true,
    })
  },
  async getMyOrders(token: string, buyerId = ''): Promise<Order[]> {
    const payload = await request('/orders/my-orders', { token })
    return listFrom(payload, 'orders', 'items')
      .map((item) => orderFromApi(item, buyerId))
      .filter((o): o is Order => o !== null)
  },
  async getStoreOrders(token: string): Promise<Order[]> {
    const payload = await request('/orders/store-orders', { token })
    return listFrom(payload, 'orders', 'items')
      .map((item) => orderFromApi(item))
      .filter((o): o is Order => o !== null)
  },
  async cancelOrder(token: string, orderId: number, reason: string): Promise<void> {
    await request(`/orders/${orderId}/cancel`, { method: 'PATCH', token, body: { reason }, ignoreSuccessBody: true })
  },
  async markOrderReady(token: string, orderId: number): Promise<void> {
    await request(`/deliveries/${orderId}/ready`, { method: 'PATCH', token, ignoreSuccessBody: true })
  },
  async confirmOrderBuyer(token: string, orderId: number): Promise<void> {
    await request(`/deliveries/${orderId}/confirm-buyer`, { method: 'PATCH', token, ignoreSuccessBody: true })
  },
  async confirmOrderSeller(token: string, orderId: number): Promise<void> {
    await request(`/deliveries/${orderId}/confirm-seller`, { method: 'PATCH', token, ignoreSuccessBody: true })
  },
  async getStoreReviews(token: string): Promise<Review[]> {
    const payload = await request('/reviews/my-store-reviews', { token })
    return listFrom(payload, 'reviews', 'items')
      .map((item): Review | null => {
        const r = record(item)
        const id = number(r?.id)
        const rating = number(r?.rating)
        const text = string(r?.comment ?? r?.text)
        if (!Number.isSafeInteger(id) || !text) return null
        const userObj = record(r?.user) ?? record(r?.reviewer)
        const prodObj = record(r?.product) ?? record(record(r?.orderItem)?.product)
        const productId = number(r?.productId ?? prodObj?.id)
        const orderItemId = number(r?.orderItemId ?? record(r?.orderItem)?.id)
        const rawOrderId = r?.orderId ?? record(r?.orderItem)?.orderId
        const rawOrderStr = string(rawOrderId)
        const orderId =
          typeof rawOrderId === 'number' && Number.isSafeInteger(rawOrderId)
            ? `CM-${rawOrderId}`
            : /^\d+$/.test(rawOrderStr)
              ? `CM-${rawOrderStr}`
              : rawOrderStr
        const author = [string(userObj?.firstName), string(userObj?.lastName)].filter(Boolean).join(' ')
          || string(userObj?.name)
          || 'Campus buyer'
        return {
          id,
          orderId,
          orderItemId: Number.isSafeInteger(orderItemId) ? orderItemId : undefined,
          productId: Number.isSafeInteger(productId) ? productId : undefined,
          store: string(record(r?.store)?.name) || string(record(prodObj?.store)?.name),
          productName: string(prodObj?.name) || string(r?.productName),
          rating: Number.isFinite(rating) ? Math.max(1, Math.min(5, Math.round(rating))) : 5,
          text,
          author,
          date: string(r?.createdAt),
        }
      })
      .filter((r): r is Review => r !== null)
  },
  async createReview(token: string, orderItemId: number, rating: number, comment: string): Promise<number | null> {
    const payload = await request('/reviews', { method: 'POST', token, body: { orderItemId, rating, comment } })
    const obj = record(record(payload)?.review ?? payload)
    const id = number(obj?.id)
    return Number.isSafeInteger(id) && id > 0 ? id : null
  },
  async getNotifications(token: string): Promise<AppNotification[]> {
    const payload = await request('/users/me/notifications', { token })
    return listFrom(payload, 'notifications', 'items')
      .map((item) => {
        const n = record(item)
        const id = number(n?.id)
        const text = string(n?.message ?? n?.text ?? n?.content)
        if (!Number.isSafeInteger(id) || !text) return null
        return {
          id,
          text,
          target: 'orders' as AppNotification['target'],
          read: n?.isRead === true || n?.read === true,
        }
      })
      .filter((n): n is AppNotification => n !== null)
  },
  async markNotificationRead(token: string, id: number): Promise<void> {
    await request(`/users/notifications/${id}/read`, { method: 'PATCH', token, ignoreSuccessBody: true })
  },
  async sendMessage(token: string, receiverId: number, content: string): Promise<void> {
    await request('/messages', { method: 'POST', token, body: { receiverId, content }, ignoreSuccessBody: true })
  },
  async getConversation(token: string, otherId: number, myId: number): Promise<ChatMessage[]> {
    const payload = await request(`/messages/${otherId}`, { token })
    return listFrom(payload, 'messages', 'items')
      .map((item) => {
        const m = record(item)
        const id = number(m?.id)
        const text = string(m?.content ?? m?.text)
        if (!Number.isSafeInteger(id) || !text) return null
        const senderId = number(m?.senderId)
        return {
          id,
          text,
          fromMe: senderId === myId,
          time: string(m?.createdAt) ? new Date(string(m?.createdAt)).toLocaleString() : '',
        }
      })
      .filter((m): m is ChatMessage => m !== null)
  },
  async sendVerificationCode(
    email: string,
    purpose: 'reset' | 'signup' = 'reset',
    options?: RequestFeedback,
  ): Promise<{ challengeToken: string; expiresInMinutes: number }> {
    const payload = await requestAppApi('/api/auth/send-reset-code', { email, purpose }, options)
    const challengeToken = string(payload.challengeToken)
    if (!challengeToken) throw new ApiError('Email service did not return a verification session.')
    const expiresInMinutes = number(payload.expiresInMinutes)
    return {
      challengeToken,
      expiresInMinutes: Number.isFinite(expiresInMinutes) && expiresInMinutes > 0 ? expiresInMinutes : 10,
    }
  },
  async verifyEmailCode(
    email: string,
    code: string,
    challengeToken: string,
    purpose: 'reset' | 'signup' = 'reset',
    options?: RequestFeedback,
  ): Promise<void> {
    const payload = await requestAppApi('/api/auth/verify-reset-code', { email, code, challengeToken, purpose }, options)
    if (payload.verified !== true) throw new ApiError('Verification failed. Please try again.')
  },
}
