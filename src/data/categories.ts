export interface CategoryOption {
  name: ProductCategoryName
  icon: string
}

export const ALL_ITEMS_CATEGORY = 'All items' as const

export const PRODUCT_CATEGORIES = [
  { name: 'Books & Study Materials', icon: 'book' },
  { name: 'Food & Snacks', icon: 'bag' },
  { name: 'School Supplies & Stationery', icon: 'pencil' },
  { name: 'Electronics & Gadgets', icon: 'headphones' },
  { name: 'Clothing & Apparel', icon: 'shirt' },
  { name: 'Uniforms & Org Merch', icon: 'tag' },
  { name: 'Dorm & Living Essentials', icon: 'lamp' },
  { name: 'Services & Tutoring', icon: 'sparkle' },
  { name: 'Other', icon: 'more' },
] as const

export type ProductCategoryName = (typeof PRODUCT_CATEGORIES)[number]['name']

export const PRODUCT_CATEGORY_NAMES: readonly ProductCategoryName[] = PRODUCT_CATEGORIES.map((c) => c.name)

export const BROWSE_CATEGORIES = [
  { name: ALL_ITEMS_CATEGORY, icon: 'grid' },
  ...PRODUCT_CATEGORIES,
] as const

const LEGACY_CATEGORY_MAP: Record<string, ProductCategoryName> = {
  books: 'Books & Study Materials',
  book: 'Books & Study Materials',
  'books & notes': 'Books & Study Materials',
  'books and notes': 'Books & Study Materials',
  'books & study materials': 'Books & Study Materials',
  'books and study materials': 'Books & Study Materials',
  textbooks: 'Books & Study Materials',
  'study materials': 'Books & Study Materials',

  'food & snacks': 'Food & Snacks',
  'food and snacks': 'Food & Snacks',
  food: 'Food & Snacks',
  snacks: 'Food & Snacks',
  'food & drinks': 'Food & Snacks',
  'food and drinks': 'Food & Snacks',

  'school supplies': 'School Supplies & Stationery',
  'school supplies & stationery': 'School Supplies & Stationery',
  'school supplies and stationery': 'School Supplies & Stationery',
  stationery: 'School Supplies & Stationery',
  supplies: 'School Supplies & Stationery',

  electronics: 'Electronics & Gadgets',
  'electronics & gadgets': 'Electronics & Gadgets',
  'electronics and gadgets': 'Electronics & Gadgets',
  gadgets: 'Electronics & Gadgets',
  tech: 'Electronics & Gadgets',

  'clothing & apparel': 'Clothing & Apparel',
  'clothing and apparel': 'Clothing & Apparel',
  'fashion & accessories': 'Clothing & Apparel',
  'fashion and accessories': 'Clothing & Apparel',
  clothing: 'Clothing & Apparel',
  apparel: 'Clothing & Apparel',
  fashion: 'Clothing & Apparel',

  'uniforms & org merch': 'Uniforms & Org Merch',
  'uniforms and org merch': 'Uniforms & Org Merch',
  uniforms: 'Uniforms & Org Merch',
  uniform: 'Uniforms & Org Merch',
  'org merch': 'Uniforms & Org Merch',
  merch: 'Uniforms & Org Merch',

  'dorm & living essentials': 'Dorm & Living Essentials',
  'dorm and living essentials': 'Dorm & Living Essentials',
  'dorm essentials': 'Dorm & Living Essentials',
  dorm: 'Dorm & Living Essentials',
  'living essentials': 'Dorm & Living Essentials',

  'services & tutoring': 'Services & Tutoring',
  'services and tutoring': 'Services & Tutoring',
  services: 'Services & Tutoring',
  tutoring: 'Services & Tutoring',

  other: 'Other',
  others: 'Other',
  uncategorized: 'Other',
  'campus finds': 'Other',
}

export function normalizeCategory(raw?: string | null): ProductCategoryName {
  const clean = (raw ?? '').trim().replace(/\s+/g, ' ')
  if (!clean) return 'Other'
  const lower = clean.toLowerCase()
  const mapped = LEGACY_CATEGORY_MAP[lower]
  if (mapped) return mapped
  const exact = PRODUCT_CATEGORY_NAMES.find((name) => name.toLowerCase() === lower)
  if (exact) return exact
  if (lower.includes('book') || lower.includes('note') || lower.includes('study')) return 'Books & Study Materials'
  if (lower.includes('food') || lower.includes('snack') || lower.includes('drink')) return 'Food & Snacks'
  if (lower.includes('supply') || lower.includes('stationer')) return 'School Supplies & Stationery'
  if (lower.includes('electr') || lower.includes('gadget') || lower.includes('tech')) return 'Electronics & Gadgets'
  if (lower.includes('uniform') || lower.includes('merch')) return 'Uniforms & Org Merch'
  if (lower.includes('cloth') || lower.includes('apparel') || lower.includes('fashion')) return 'Clothing & Apparel'
  if (lower.includes('dorm') || lower.includes('living')) return 'Dorm & Living Essentials'
  if (lower.includes('service') || lower.includes('tutor')) return 'Services & Tutoring'
  return 'Other'
}

export function categoryMatchesFilter(productCategory: string, selectedFilter: string): boolean {
  if (!selectedFilter || selectedFilter === ALL_ITEMS_CATEGORY) return true
  return normalizeCategory(productCategory) === normalizeCategory(selectedFilter)
}

export function resolveServerCategoryId(
  categoryName: string,
  serverCategories: readonly { id: number; name: string }[],
): number {
  const canonical = normalizeCategory(categoryName)
  if (!serverCategories.length) {
    return canonical === 'Food & Snacks' ? 2 : 1
  }
  const exact = serverCategories.find((c) => c.name.trim().toLowerCase() === canonical.toLowerCase())
  if (exact) return exact.id
  const normalizedMatch = serverCategories.find((c) => normalizeCategory(c.name) === canonical)
  if (normalizedMatch) return normalizedMatch.id
  return serverCategories[0]!.id
}
