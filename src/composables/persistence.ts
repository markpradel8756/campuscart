import type {
  Account,
  AppNotification,
  CartItem,
  ChatMessage,
  Order,
  Page,
  Product,
  ProductReport,
  Review,
  Session,
  UserData,
  VendorApplication,
} from '../types'
import { createUserData } from '../data/constants'
import { isCollege } from '../data/colleges'

export const STORAGE_KEY = 'campuscart-state'
const LEGACY_KEYS = ['campus-market-demo', 'campuscart-demo']
const VERSION = 5

export interface PersistedState {
  products: Product[]
  orders: Order[]
  reports: ProductReport[]
  vendors: VendorApplication[]
  reviews: Review[]
  accounts: Account[]
  userData: Record<string, UserData>
  session: Session
}

export type LoadResult = { state: PersistedState; notice: string | null }

export function createEmptyState(): PersistedState {
  return {
    products: [],
    orders: [],
    reports: [],
    vendors: [],
    reviews: [],
    accounts: [],
    userData: {},
    session: null,
  }
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const oneOf = <T extends string>(v: unknown, list: readonly T[]): v is T => isStr(v) && (list as readonly string[]).includes(v)
const str = (v: unknown, fallback = '') => (isStr(v) ? v : fallback)

const PAGES: Page[] = ['marketplace', 'cart', 'checkout', 'orders', 'messages', 'notifications', 'profile', 'sell', 'store', 'dashboard', 'products', 'payouts', 'reviews', 'users', 'vendors', 'reports', 'safety']
const ORDER_STATUSES = ['Pending', 'Confirmed', 'Ready for Pickup', 'Completed', 'Cancelled'] as const
const REPORT_STATUSES = ['Pending', 'Under review', 'Resolved'] as const
const APP_STATUSES = ['Pending', 'Approved', 'Rejected'] as const
const SELLER_STATUSES = ['none', 'pending', 'approved', 'rejected'] as const

function list<T>(v: unknown, parse: (x: unknown) => T | null): T[] | null {
  if (!Array.isArray(v)) return null
  return v.map(parse).filter((x): x is T => x !== null)
}

const parseProduct = (v: unknown): Product | null => {
  if (
    !isObj(v) ||
    !isNum(v.id) ||
    !isStr(v.name) ||
    !isNum(v.price) ||
    !isStr(v.category) ||
    !isStr(v.condition) ||
    !isStr(v.store) ||
    !isStr(v.image)
  ) {
    return null
  }
  const rawStock = isNum(v.stock) ? v.stock : isNum(v.quantity) ? v.quantity : NaN
  if (!Number.isFinite(rawStock)) return null
  const parsedImages = list(v.images, (img) => (isStr(img) && img.trim() ? img.trim() : null))
  const images = parsedImages?.length ? parsedImages : v.image.trim() ? [v.image.trim()] : undefined
  return {
    id: v.id,
    name: v.name,
    price: v.price,
    category: v.category,
    condition: v.condition,
    store: v.store,
    image: v.image.trim() || images?.[0] || '',
    images,
    stock: Math.max(0, Math.floor(rawStock)),
    rating: str(v.rating),
    description: isStr(v.description) ? v.description : undefined,
  }
}

const parseCartItem = (v: unknown): CartItem | null => {
  if (!isObj(v) || !isNum(v.qty)) return null
  const product = parseProduct(v.product)
  return product ? { product, qty: Math.max(1, Math.floor(v.qty)) } : null
}

const parseOrder = (v: unknown): Order | null => {
  if (!isObj(v) || !isStr(v.id) || !oneOf(v.status, ORDER_STATUSES) || !isStr(v.buyerId)) return null
  const items = list(v.items, parseCartItem)
  if (!items?.length) return null
  const rawGcash = isObj(v.gcash) ? v.gcash : null
  const gcash = rawGcash && isStr(rawGcash.mobileNumber) && isStr(rawGcash.accountName)
    ? {
        mobileNumber: rawGcash.mobileNumber,
        accountName: rawGcash.accountName,
        ...(isStr(rawGcash.referenceNumber) && rawGcash.referenceNumber
          ? { referenceNumber: rawGcash.referenceNumber }
          : {}),
      }
    : undefined
  return {
    id: v.id,
    items,
    status: v.status,
    payment: str(v.payment, 'Cash on pickup'),
    paymentStatus: v.paymentStatus === 'Paid' || v.paymentStatus === 'Pending' ? v.paymentStatus : undefined,
    gcash,
    location: str(v.location),
    time: str(v.time),
    reviewed: v.reviewed === true,
    reviewedProductIds: list(v.reviewedProductIds, (n) => (isNum(n) ? Math.floor(n) : null)) ?? undefined,
    buyerConfirmed: v.buyerConfirmed === true,
    sellerConfirmed: v.sellerConfirmed === true,
    buyerId: v.buyerId,
    buyerName: str(v.buyerName, 'Campus buyer'),
  }
}

const parseReport = (v: unknown): ProductReport | null =>
  isObj(v) && isNum(v.id) && isStr(v.name) && isStr(v.reason) && oneOf(v.status, REPORT_STATUSES)
    ? { id: v.id, name: v.name, reason: v.reason, status: v.status, reporter: str(v.reporter, 'Campus member') }
    : null

const parseVendor = (v: unknown): VendorApplication | null =>
  isObj(v) && isNum(v.id) && isStr(v.name) && oneOf(v.status, APP_STATUSES)
    ? {
        id: v.id,
        accountId: isStr(v.accountId) ? v.accountId : null,
        applicant: str(v.applicant),
        email: str(v.email),
        name: v.name,
        type: str(v.type, 'Student-owned store'),
        status: v.status,
        permit: str(v.permit, 'Not required'),
        campus: str(v.campus, 'Main Campus'),
        location: str(v.location),
        category: str(v.category, 'Others'),
        description: str(v.description),
        image: isStr(v.image) ? v.image : undefined,
      }
    : null

const parseReview = (v: unknown): Review | null =>
  isObj(v) && isNum(v.id) && isStr(v.orderId) && isStr(v.store) && isNum(v.rating) && isStr(v.text)
    ? {
        id: v.id,
        orderId: v.orderId,
        orderItemId: isNum(v.orderItemId) ? Math.floor(v.orderItemId) : undefined,
        productId: isNum(v.productId) ? Math.floor(v.productId) : undefined,
        store: v.store,
        productName: str(v.productName),
        rating: Math.max(1, Math.min(5, Math.round(v.rating))),
        text: v.text,
        author: str(v.author, 'Campus buyer'),
        date: str(v.date),
      }
    : null

const parseAccount = (v: unknown): Account | null =>
  isObj(v) && isStr(v.id) && isStr(v.name) && isStr(v.email)
    ? {
        id: v.id,
        name: v.name,
        email: v.email,
        studentNumber: str(v.studentNumber),
        department: str(v.department, 'College of Engineering'),
        college: isCollege(v.college) ? v.college : undefined,
        campus: str(v.campus, 'Main Campus'),
        notificationsOn: v.notificationsOn !== false,
        sellerStatus: oneOf(v.sellerStatus, SELLER_STATUSES) ? v.sellerStatus : 'none',
        sellerApplicationId: isNum(v.sellerApplicationId) && Number.isSafeInteger(v.sellerApplicationId) && v.sellerApplicationId > 0
          ? v.sellerApplicationId
          : undefined,
        isAdmin: v.isAdmin === true,
        storeName: str(v.storeName),
        storeType: str(v.storeType, 'Student-owned store'),
        storePayments: str(v.storePayments, 'Cash on pickup'),
        avatarUrl: isStr(v.avatarUrl) ? v.avatarUrl : undefined,
        storeImageUrl: isStr(v.storeImageUrl) ? v.storeImageUrl : undefined,
      }
    : null

const parseNotification = (v: unknown): AppNotification | null =>
  isObj(v) && isNum(v.id) && isStr(v.text) && oneOf(v.target, PAGES) ? { id: v.id, text: v.text, target: v.target, read: v.read === true } : null

const parseMessage = (v: unknown): ChatMessage | null =>
  isObj(v) && isNum(v.id) && isStr(v.text) ? { id: v.id, text: v.text, fromMe: v.fromMe === true, time: str(v.time) } : null

const parseUserData = (v: unknown): UserData | null => {
  if (!isObj(v)) return null
  return {
    cart: list(v.cart, (c) => (isObj(c) && isNum(c.productId) && isNum(c.qty) ? { productId: c.productId, qty: Math.max(1, Math.floor(c.qty)) } : null)) ?? [],
    saved: list(v.saved, (n) => (isNum(n) ? n : null)) ?? [],
    messages: list(v.messages, parseMessage) ?? [],
    notifications: list(v.notifications, parseNotification) ?? [],
  }
}

export function loadState(): LoadResult {
  const empty = createEmptyState()
  let raw: string | null = null
  try {
    LEGACY_KEYS.forEach((k) => window.localStorage.removeItem(k))
    raw = window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return { state: empty, notice: null }
  }
  if (!raw) return { state: empty, notice: null }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { state: empty, notice: null }
  }
  if (!isObj(parsed) || parsed.version !== VERSION || !isObj(parsed.data)) {
    return { state: empty, notice: null }
  }

  const d = parsed.data
  const accounts = list(d.accounts, parseAccount) ?? []
  const state: PersistedState = {
    products: list(d.products, parseProduct) ?? [],
    orders: list(d.orders, parseOrder) ?? [],
    reports: list(d.reports, parseReport) ?? [],
    vendors: list(d.vendors, parseVendor) ?? [],
    reviews: list(d.reviews, parseReview) ?? [],
    accounts,
    userData: {},
    session: null,
  }

  const savedUserData = isObj(d.userData) ? d.userData : {}
  for (const acc of state.accounts) {
    state.userData[acc.id] = parseUserData(savedUserData[acc.id]) ?? createUserData()
  }

  const s = d.session
  if (isObj(s) && s.kind === 'user' && isStr(s.accountId) && state.accounts.some((a) => a.id === s.accountId)) {
    state.session = { kind: 'user', accountId: s.accountId }
  }
  return { state, notice: null }
}

/** Returns false when storage is unavailable or full. */
export function saveState(state: PersistedState): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: VERSION, data: state }))
    return true
  } catch {
    return false
  }
}
