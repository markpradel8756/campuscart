import type { UserData } from '../types'

export const money = (value: number) => `₱${value.toLocaleString('en-PH')}`

export const HERO_IMAGE =
  'https://www.carsu.edu.ph/wp-content/uploads/2025/02/CSU-Main-Building-1024x683.jpg'

export const CATEGORIES = [
  { name: 'All items', icon: 'grid' },
  { name: 'Books & Notes', icon: 'book' },
  { name: 'Electronics', icon: 'headphones' },
  { name: 'Fashion & Accessories', icon: 'shirt' },
  { name: 'School Supplies', icon: 'pencil' },
  { name: 'Dorm Essentials', icon: 'lamp' },
  { name: 'Others', icon: 'more' },
] as const

export const CONDITIONS = ['Brand new', 'Like new', 'Good'] as const

export const PICKUP_LOCATIONS = [
  'Student Center · Main entrance',
  'University Library',
  'College of Engineering lobby',
] as const

export const PAYMENT_METHODS = ['Cash on pickup', 'GCash'] as const

export const REPORT_REASONS = [
  'Misleading description',
  'Suspicious or counterfeit item',
  'Prohibited product',
  'Inappropriate content',
] as const

export const DEPARTMENTS = ['College of Engineering', 'College of Business', 'College of Arts & Sciences'] as const
export const CAMPUSES = ['Main Campus', 'City Campus'] as const
export const STORE_TYPES = ['Student-owned store', 'Campus vendor'] as const

export const createUserData = (): UserData => ({
  cart: [],
  saved: [],
  messages: [],
  notifications: [],
})

export const initialsOf = (name: string) =>
  name
    .replace(/[’']s\b/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || 'CC'
