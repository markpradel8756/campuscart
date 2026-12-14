import type { Product } from '../types'

const baseUrl = import.meta.env.VITE_API_URL?.trim().replace(/\/+$/, '') ?? ''
export const apiEnabled = baseUrl !== ''

const configuredAdminEmails = new Set(
  (import.meta.env.VITE_ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
)
export const isConfiguredAdmin = (email: string) => configuredAdminEmails.has(email.trim().toLowerCase())

const slowDelay = 5_000
const timeout = 90_000

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
  }
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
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
      redirect: 'error',
      headers,
      signal: controller.signal,
    })
    if ([502, 503, 504].includes(response.status)) {
      throw new ApiError('CampusCart may still be starting. Please try again in a moment.', response.status)
    }
    if (response.ok && options.ignoreSuccessBody) return
    // Only parse JSON responses. A Render error or startup page can be HTML.
    const isJson = response.headers.get('content-type')?.includes('application/json')
    const payload: unknown = isJson ? await response.json() : undefined
    if (!response.ok) {
      const error = record(payload)
      const details = error?.message ?? error?.error
      const message = Array.isArray(details) ? details.map(string).filter(Boolean).join(' ') : string(details)
      throw new ApiError(
        (response.status < 500 && message) || `CampusCart returned an error (HTTP ${response.status}).`,
        response.status,
      )
    }
    if (!isJson) throw new ApiError('CampusCart returned an unexpected response. Please try again.')
    return record(payload)?.data ?? payload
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

function productFromApi(value: unknown): Product {
  const item = record(value)
  const id = number(item?.id)
  const name = string(item?.name)
  const price = number(item?.price)
  const stock = number(item?.stock)
  if (!Number.isSafeInteger(id) || id < 1 || !name || !Number.isFinite(price) || price < 0
    || !Number.isSafeInteger(stock) || stock < 0) {
    throw new ApiError('The API returned a product with an invalid ID, name, price, or stock.')
  }
  return {
    id, name, price, stock,
    category: string(record(item?.category)?.name) || string(item?.category) || 'Uncategorized',
    store: string(record(item?.store)?.name) || string(item?.store) || 'Campus seller',
    description: string(item?.description),
    condition: string(item?.condition),
    image: string(item?.imageUrl) || string(item?.image),
    rating: string(item?.rating) || (typeof item?.rating === 'number' ? String(item.rating) : ''),
  }
}

export interface ApiProfile {
  id: string
  name: string
  email: string
  studentNumber: string
  isAdmin?: boolean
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
  async listProducts(onSlow: () => void): Promise<Product[]> {
    const payload = await request('/products', { onSlow })
    const items = Array.isArray(payload) ? payload : record(payload)?.products
    if (!Array.isArray(items)) throw new ApiError('The API returned an unexpected product list format.')
    return items.map(productFromApi)
  },
  async login(email: string, password: string, options: RequestFeedback): Promise<string> {
    const payload = record(await request('/auth/login', { ...options, body: { email, password } }))
    const token = string(payload?.access_token) || string(payload?.accessToken) || string(payload?.token)
    if (!token) throw new ApiError('Sign-in returned an unexpected response. The API did not provide a token.')
    return token
  },
  async register(input: ApiRegistration, options: RequestFeedback): Promise<void> {
    await request('/auth/register', { ...options, body: input, ignoreSuccessBody: true })
  },
  async profile(token: string, options?: RequestFeedback): Promise<ApiProfile> {
    const payload = record(await request('/auth/profile', { ...options, token }))
    const user = record(payload?.user) ?? payload
    const id = user?.id ?? user?.userId ?? user?.sub
    const email = string(user?.email)
    if (!email || (typeof id !== 'number' && !string(id))) {
      throw new ApiError('The API returned an unexpected account profile format.')
    }
    const name = [string(user?.firstName), string(user?.lastName)].filter(Boolean).join(' ')
    const roleStr = string(user?.role).toUpperCase()
    const roles = Array.isArray(user?.roles) ? user.roles.map((r) => string(r).toUpperCase()) : []
    return {
      id: String(id),
      email,
      name: name || string(user?.name) || email,
      studentNumber: string(user?.studentNumber),
      isAdmin:
        roleStr === 'ADMIN' ||
        roleStr === 'SUPER_ADMIN' ||
        roles.includes('ADMIN') ||
        user?.isAdmin === true ||
        isConfiguredAdmin(email),
    }
  },
  async deleteUser(id: string, token: string, options?: RequestFeedback): Promise<void> {
    await request(`/users/${encodeURIComponent(id)}`, {
      ...options,
      method: 'DELETE',
      token,
      ignoreSuccessBody: true,
    })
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
  sendPasswordResetCode(email: string, options?: RequestFeedback) {
    return api.sendVerificationCode(email, 'reset', options)
  },
  verifyPasswordResetCode(email: string, code: string, challengeToken: string, options?: RequestFeedback) {
    return api.verifyEmailCode(email, code, challengeToken, 'reset', options)
  },
}
