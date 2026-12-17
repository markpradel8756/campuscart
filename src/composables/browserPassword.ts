import { shallowRef } from 'vue'

// Browser passwords unlock saved shopping data only. They never issue an API token.
const passwordKey = (id: string) => `campuscart-browser-password-v1:${id}`
const tabKey = 'campuscart-browser-access'

function readPassword(id: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(passwordKey(id)) ?? 'null')
    if (typeof saved?.salt === 'string' && typeof saved.hash === 'string') {
      return { salt: saved.salt as string, hash: saved.hash as string }
    }
  } catch {
    // Storage may be blocked or contain an incomplete record.
  }
  return null
}

async function deriveHash(password: string, salt: string): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  const hash = await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations: 600_000,
  }, key, 256)
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
}

function readTabAccess(): string | null {
  try {
    const tab = JSON.parse(sessionStorage.getItem(tabKey) ?? 'null')
    if (typeof tab?.id === 'string' && tab.salt && readPassword(tab.id)?.salt === tab.salt) return tab.id
  } catch {
    // A previous tab may not have storage access.
  }
  return null
}

export const browserAccountId = shallowRef(readTabAccess())

export function closeBrowserAccess() {
  browserAccountId.value = null
  try {
    sessionStorage.removeItem(tabKey)
  } catch {
    // In-memory access has already ended.
  }
}

export function syncBrowserAccess(key: string | null) {
  const id = browserAccountId.value
  if (id && (key === null || key === passwordKey(id)) && readTabAccess() !== id) closeBrowserAccess()
}

export function clearBrowserPassword(id: string) {
  if (id === browserAccountId.value) closeBrowserAccess()
  try {
    localStorage.removeItem(passwordKey(id))
  } catch {
    // Account deletion must still complete if storage is unavailable.
  }
}

export function hasBrowserPassword(id: string): boolean {
  return readPassword(id) !== null
}

export async function saveBrowserPassword(id: string, password: string, signal: AbortSignal) {
  const salt = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
  const hash = await deriveHash(password, salt)
  if (signal.aborted) return
  localStorage.setItem(passwordKey(id), JSON.stringify({ salt, hash }))
  if (browserAccountId.value === id) closeBrowserAccess()
}

export async function unlockBrowser(id: string, password: string, signal: AbortSignal): Promise<boolean> {
  const saved = readPassword(id)
  if (!saved || await deriveHash(password, saved.salt) !== saved.hash) return false
  if (signal.aborted || readPassword(id)?.salt !== saved.salt) return false
  sessionStorage.setItem(tabKey, JSON.stringify({ id, salt: saved.salt }))
  browserAccountId.value = id
  return true
}
