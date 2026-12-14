import type { UserData } from '../types'

export const money = (value: number) => `₱${value.toLocaleString('en-PH')}`

export const HERO_IMAGE =
  'https://www.carsu.edu.ph/wp-content/uploads/2025/02/CSU-Main-Building-1024x683.jpg'

export const IMAGE_FALLBACK =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" fill="none">' +
      '<rect width="240" height="240" fill="#f4f8f1"/>' +
      '<rect x="66" y="74" width="108" height="92" rx="14" stroke="#9eb3a2" stroke-width="5" fill="#ffffff"/>' +
      '<circle cx="98" cy="104" r="9" fill="#9eb3a2"/>' +
      '<path d="M78 150l28-26 22 20 15-14 20 20" stroke="#9eb3a2" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>',
  )

export function isValidImageUrl(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return true
  if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,/i.test(trimmed)) return true
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function onImageError(event: Event) {
  const img = event.target as HTMLImageElement | null
  if (!img || img.src === IMAGE_FALLBACK) return
  img.src = IMAGE_FALLBACK
}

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
