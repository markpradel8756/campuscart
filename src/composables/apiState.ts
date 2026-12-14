import { ref, shallowRef } from 'vue'
import { api, ApiError, apiEnabled, isConfiguredAdmin } from '../services/api'
import type { ApiProfile } from '../services/api'
import type { Product } from '../types'
import { isCollege, type College } from '../data/colleges'

export const apiProducts = shallowRef<Product[]>([])
export const catalogStatus = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
export const catalogSlow = ref(false)
export const catalogError = ref('')

export async function loadCatalog() {
  if (!apiEnabled || catalogStatus.value === 'loading' || catalogStatus.value === 'ready') return
  catalogStatus.value = 'loading'
  catalogSlow.value = false
  catalogError.value = ''
  try {
    apiProducts.value = await api.listProducts(() => { catalogSlow.value = true })
    catalogStatus.value = 'ready'
  } catch (error) {
    catalogError.value = error instanceof ApiError ? error.message : 'Could not load products. Please try again.'
    catalogStatus.value = 'error'
  }
}

const tokenKey = 'campuscart-api-token'
const localSessionKey = 'campuscart-api-local-session'
const normalizeEmail = (email: string) => email.trim().toLowerCase()
const collegeKey = (email: string) => `campuscart-api-college:${normalizeEmail(email)}`
const profileKey = (email: string) => `campuscart-api-profile:${normalizeEmail(email)}`
const resetKey = (email: string) => `campuscart-api-reset:${normalizeEmail(email)}`

// The live registration API has no college field, so keep the selection with this browser's account data.
export function saveApiCollege(email: string, college: College) {
  try {
    localStorage.setItem(collegeKey(email), college)
  } catch {
    // Registration still works when browser storage is unavailable.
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

export function saveApiProfileCache(profile: ApiProfile) {
  try {
    localStorage.setItem(profileKey(profile.email), JSON.stringify({
      id: profile.id,
      name: profile.name,
      email: normalizeEmail(profile.email),
      studentNumber: profile.studentNumber,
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
    return {
      id: typeof parsed.id === 'string' && parsed.id ? parsed.id : `local-${normalizeEmail(email)}`,
      name: typeof parsed.name === 'string' && parsed.name ? parsed.name : parsed.email,
      email: normalizeEmail(parsed.email),
      studentNumber: typeof parsed.studentNumber === 'string' ? parsed.studentNumber : '',
      isAdmin: parsed.isAdmin === true || isConfiguredAdmin(parsed.email),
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
  // Deterministic fallback when Web Crypto is unavailable (non-secure context).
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

// The live API does not yet expose password-reset endpoints, so store verified resets per browser.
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
    if (cached) return { ...cached, isAdmin: cached.isAdmin || isConfiguredAdmin(normalized) }
    return {
      id: `local-${normalized}`,
      name: normalized.split('@')[0] || normalized,
      email: normalized,
      studentNumber: '',
      isAdmin: isConfiguredAdmin(normalized),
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
    return {
      id: typeof parsed.id === 'string' && parsed.id ? parsed.id : `local-${normalizeEmail(parsed.email)}`,
      name: typeof parsed.name === 'string' && parsed.name ? parsed.name : parsed.email,
      email: normalizeEmail(parsed.email),
      studentNumber: typeof parsed.studentNumber === 'string' ? parsed.studentNumber : '',
      isAdmin: parsed.isAdmin === true || isConfiguredAdmin(parsed.email),
    }
  } catch {
    return null
  }
}

let token = apiEnabled ? readToken() : ''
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
  token = newToken
  const resolved = profile ? { ...profile, isAdmin: profile.isAdmin || isConfiguredAdmin(profile.email) } : null
  if (resolved) saveApiProfileCache(resolved)
  apiProfile.value = resolved && { ...resolved, college: readApiCollege(resolved.email) }
  sessionStatus.value = 'ready'
  try {
    sessionStorage.removeItem(localSessionKey)
    if (newToken) sessionStorage.setItem(tokenKey, newToken)
    else sessionStorage.removeItem(tokenKey)
  } catch {
    // The active session still works if browser storage is unavailable.
  }
}

export function setLocalApiSession(profile: ApiProfile) {
  token = ''
  const resolved = { ...profile, isAdmin: profile.isAdmin || isConfiguredAdmin(profile.email) }
  saveApiProfileCache(resolved)
  apiProfile.value = { ...resolved, college: readApiCollege(resolved.email) }
  sessionStatus.value = 'ready'
  try {
    sessionStorage.removeItem(tokenKey)
    sessionStorage.setItem(localSessionKey, JSON.stringify(resolved))
  } catch {
    // The active session still works if browser storage is unavailable.
  }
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
