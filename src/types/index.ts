import type { College } from '../data/colleges'

export type UserRole = 'Buyer' | 'Seller' | 'Admin'

export type Page =
  | 'marketplace'
  | 'cart'
  | 'checkout'
  | 'orders'
  | 'messages'
  | 'notifications'
  | 'profile'
  | 'sell'
  | 'store'
  | 'dashboard'
  | 'products'
  | 'payouts'
  | 'reviews'
  | 'users'
  | 'vendors'
  | 'reports'
  | 'safety'

/** Every screen that has its own URL. */
export type RoutePage = Page | 'product' | 'login' | 'register' | 'forgot-password' | 'not-found'

export interface Product {
  id: number
  name: string
  price: number
  category: string
  categoryId?: number
  condition: string
  store: string
  storeId?: number
  storeOwnerId?: number
  image: string
  images?: string[]
  stock: number
  rating: string
  description?: string
}

export interface CartItem {
  product: Product
  qty: number
  orderItemId?: number
}

/** What is persisted for a cart line; resolved against the live product list. */
export interface CartLine {
  productId: number
  qty: number
}

export type OrderStatus = 'Pending' | 'Confirmed' | 'Ready for Pickup' | 'Completed' | 'Cancelled'

export interface GCashPaymentDetails {
  mobileNumber: string
  accountName: string
  referenceNumber?: string
}

export interface Order {
  id: string
  apiId?: number
  /** Snapshot of each product at the time of purchase. */
  items: CartItem[]
  status: OrderStatus
  payment: string
  paymentStatus?: 'Paid' | 'Pending'
  gcash?: GCashPaymentDetails
  location: string
  time: string
  reviewed?: boolean
  reviewedProductIds?: number[]
  buyerConfirmed?: boolean
  sellerConfirmed?: boolean
  buyerId: string
  buyerName: string
}

export type ReportStatus = 'Pending' | 'Under review' | 'Resolved'

export interface ProductReport {
  id: number
  fromApi?: boolean
  name: string
  reason: string
  status: ReportStatus
  reporter: string
}

export type SafetyReportStatus = 'Pending' | 'Under review' | 'Action taken' | 'Dismissed'

export interface SafetyReport {
  id: number
  fromApi?: boolean
  action: 'create' | 'edit'
  sellerAccountId?: string
  sellerApiId?: number
  sellerName: string
  sellerEmail: string
  sellerStudentId: string
  storeName: string
  productId?: number
  productName: string
  productDescription: string
  productCategory: string
  productCondition: string
  productPrice: number
  productStock: number
  categories: string[]
  matchedKeywords: string[]
  reason: string
  status: SafetyReportStatus
  createdAt: string
  reviewedAt?: string
  reviewedBy?: string
}

export type ApplicationStatus = 'Pending' | 'Approved' | 'Rejected'

/** A seller (vendor) application reviewed by an admin. */
export interface VendorApplication {
  id: number
  fromApi?: boolean
  accountId: string | null
  applicant: string
  email: string
  name: string
  type: string
  status: ApplicationStatus
  permit: string
  campus: string
  location: string
  category: string
  description: string
  image?: string
}

export type SellerStatus = 'none' | 'pending' | 'approved' | 'rejected'

export interface Account {
  id: string
  apiId?: number
  name: string
  email: string
  studentNumber: string
  college?: College
  department: string
  campus: string
  notificationsOn: boolean
  sellerStatus: SellerStatus
  sellerApplicationId?: number
  isAdmin?: boolean
  storeId?: number
  storeName: string
  storeType: string
  storePayments: string
  avatarUrl?: string
  storeImageUrl?: string
}

export interface Review {
  id: number
  orderId: string
  orderItemId?: number
  productId?: number
  store: string
  productName: string
  rating: number
  text: string
  author: string
  date: string
}

export interface AppNotification {
  id: number
  text: string
  target: Page
  read: boolean
}

export interface ChatMessage {
  id: number
  text: string
  fromMe: boolean
  time: string
}

/** Per-account shopping data. */
export interface UserData {
  cart: CartLine[]
  saved: number[]
  messages: ChatMessage[]
  notifications: AppNotification[]
}

export type Session = { kind: 'user'; accountId: string } | null

export type SortOption = 'newest' | 'price-asc' | 'price-desc'

export type ModalName =
  | 'campus'
  | 'report'
  | 'product-editor'
  | 'review'
  | 'vendor-confirm'
  | 'order-confirm'
  | 'order-success'

/** An action a guest tried to take; resumed once after sign-in. */
export type PendingIntent =
  | { type: 'add-to-cart'; productId: number; qty: number }
  | { type: 'buy-now'; productId: number; qty: number }
  | { type: 'save'; productId: number }
  | { type: 'report'; productId: number }

