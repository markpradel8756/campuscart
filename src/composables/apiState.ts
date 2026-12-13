import { ref, shallowRef } from 'vue'
import { api, ApiError, apiEnabled } from '../services/api'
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
const collegeKey = (email: string) => `campuscart-api-college:${email.trim().toLowerCase()}`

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

function readToken() {
  try {
    return sessionStorage.getItem(tokenKey) ?? ''
  } catch {
    return ''
  }
}

let token = apiEnabled ? readToken() : ''
export const apiProfile = shallowRef<(ApiProfile & { college?: College }) | null>(null)
export const sessionStatus = ref<'idle' | 'loading' | 'ready' | 'error'>(token ? 'idle' : 'ready')
let restoration: Promise<void> | undefined

export function setApiSession(newToken: string, profile: ApiProfile | null) {
  token = newToken
  apiProfile.value = profile && { ...profile, college: readApiCollege(profile.email) }
  sessionStatus.value = 'ready'
  try {
    if (newToken) sessionStorage.setItem(tokenKey, newToken)
    else sessionStorage.removeItem(tokenKey)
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
