import type { UserData } from '../types'

export const money = (value: number) => `₱${value.toLocaleString('en-PH')}`

export const STUDENT_ID_PATTERN = /^\d{3}-\d{5}$/

export function formatStudentId(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8)
  if (digits.length > 3) return `${digits.slice(0, 3)}-${digits.slice(3)}`
  return digits
}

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

export const MAX_PRODUCT_IMAGES = 6

export function normalizeProductImages(images?: readonly string[], fallbackImage?: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const push = (raw?: string) => {
    const clean = typeof raw === 'string' ? raw.trim() : ''
    if (!clean || seen.has(clean) || out.length >= MAX_PRODUCT_IMAGES) return
    seen.add(clean)
    out.push(clean)
  }
  if (Array.isArray(images)) {
    for (const img of images) push(img)
  }
  push(fallbackImage)
  return out
}

export function productImagesOf(product?: { image?: string; images?: string[] } | null): string[] {
  if (!product) return []
  return normalizeProductImages(product.images, product.image)
}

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

const MAX_IMAGE_FILE_BYTES = 12 * 1024 * 1024

function renderResizedJpeg(img: HTMLImageElement, maxDimension: number, quality: number): string | null {
  const { naturalWidth: w, naturalHeight: h } = img
  if (!w || !h) return null
  const scale = Math.min(1, maxDimension / Math.max(w, h))
  const targetW = Math.max(1, Math.round(w * scale))
  const targetH = Math.max(1, Math.round(h * scale))
  const canvas = document.createElement('canvas')
  canvas.width = targetW
  canvas.height = targetH
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, targetW, targetH)
  ctx.drawImage(img, 0, 0, targetW, targetH)
  try {
    return canvas.toDataURL('image/jpeg', quality)
  } catch {
    return null
  }
}

export async function readImageFile(
  file: File,
  maxDimension = 720,
  quality = 0.78,
  maxDataUrlChars = 95_000,
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPG, PNG, or WebP).')
  }
  if (file.size > MAX_IMAGE_FILE_BYTES) {
    throw new Error('Image is too large. Please choose a photo under 12 MB.')
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('Could not read the selected image.'))
    }
    reader.onerror = () => reject(new Error('Could not read the selected image.'))
    reader.readAsDataURL(file)
  })

  if (file.type === 'image/svg+xml' && rawDataUrl.length <= maxDataUrlChars) {
    return rawDataUrl
  }
  if (file.type === 'image/gif' && rawDataUrl.length <= maxDataUrlChars) {
    return rawDataUrl
  }

  return new Promise<string>((resolve) => {
    const img = new Image()
    img.onload = () => {
      const { naturalWidth: w, naturalHeight: h } = img
      if (!w || !h) {
        resolve(rawDataUrl)
        return
      }
      const scale = Math.min(1, maxDimension / Math.max(w, h))
      // Keep small PNGs as-is to preserve transparency.
      if (file.type === 'image/png' && scale === 1 && rawDataUrl.length <= maxDataUrlChars) {
        resolve(rawDataUrl)
        return
      }

      let dim = maxDimension
      let q = quality
      let output = renderResizedJpeg(img, dim, q) ?? rawDataUrl
      while (output.length > maxDataUrlChars && (q > 0.45 || dim > 420)) {
        if (q > 0.5) q = Math.max(0.45, Number((q - 0.12).toFixed(2)))
        else dim = Math.max(420, Math.round(dim * 0.78))
        const smaller = renderResizedJpeg(img, dim, q)
        if (!smaller || smaller.length >= output.length) break
        output = smaller
      }
      resolve(output)
    }
    img.onerror = () => resolve(rawDataUrl)
    img.src = rawDataUrl
  })
}

export async function compressDataUrlForSync(dataUrl: string, maxChars: number): Promise<string | null> {
  if (!dataUrl.startsWith('data:image/')) return dataUrl
  if (dataUrl.length <= maxChars) return dataUrl
  return new Promise<string | null>((resolve) => {
    const img = new Image()
    img.onload = () => {
      let dim = 480
      let q = 0.65
      let best: string | null = null
      for (let attempt = 0; attempt < 6; attempt++) {
        const candidate = renderResizedJpeg(img, dim, q)
        if (!candidate) break
        best = candidate
        if (candidate.length <= maxChars) {
          resolve(candidate)
          return
        }
        q = Math.max(0.35, Number((q - 0.1).toFixed(2)))
        dim = Math.max(240, Math.round(dim * 0.8))
      }
      resolve(best && best.length <= maxChars ? best : null)
    }
    img.onerror = () => resolve(null)
    img.src = dataUrl
  })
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
