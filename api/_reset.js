import crypto from 'node:crypto'

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
export const CAMPUS_EMAIL_PATTERN = /^[a-z0-9._%+-]+@carsu\.edu\.ph$/
export const INVALID_CAMPUS_DOMAIN_ERROR = 'Invalid email domain. Please use your @carsu.edu.ph email address only.'
export const CODE_PATTERN = /^\d{6}$/
export const CODE_TTL_MINUTES = 10
const CODE_TTL_MS = CODE_TTL_MINUTES * 60 * 1000

export function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

export function getMailConfig() {
  const user = (process.env.SMTP_USER || process.env.GMAIL_USER || '').trim()
  const pass = (process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '')
  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim()
  const port = Number(process.env.SMTP_PORT || 465)
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE !== 'false' : port === 465
  const fromName = (process.env.SMTP_FROM_NAME || 'CampusCart').trim()
  const fromEmail = (process.env.SMTP_FROM || user).trim()
  const secret = (process.env.RESET_SECRET || (pass ? `campuscart-reset:${user}:${pass}` : '')).trim()

  return {
    configured: Boolean(user && pass && secret),
    user,
    pass,
    host,
    port: Number.isFinite(port) && port > 0 ? port : 465,
    secure,
    fromName,
    fromEmail,
    secret,
  }
}

export const VALID_PURPOSES = new Set(['reset', 'signup'])

export function normalizePurpose(value) {
  return typeof value === 'string' && VALID_PURPOSES.has(value) ? value : 'reset'
}

function signChallenge(purpose, email, code, expiresAt, nonce, secret) {
  return crypto
    .createHmac('sha256', secret)
    .update(`${purpose}:${email}:${code}:${expiresAt}:${nonce}`)
    .digest('hex')
}

export function createChallenge(email, secret, purpose = 'reset') {
  const normalizedPurpose = normalizePurpose(purpose)
  const code = String(crypto.randomInt(100000, 1000000))
  const expiresAt = Date.now() + CODE_TTL_MS
  const nonce = crypto.randomBytes(16).toString('hex')
  const sig = signChallenge(normalizedPurpose, email, code, expiresAt, nonce, secret)
  const challengeToken = Buffer.from(
    JSON.stringify({ purpose: normalizedPurpose, email, expiresAt, nonce, sig }),
    'utf8',
  ).toString('base64url')

  return { code, challengeToken, expiresAt, expiresInMinutes: CODE_TTL_MINUTES }
}

export function verifyChallenge(email, code, challengeToken, secret, expectedPurpose = 'reset') {
  if (typeof challengeToken !== 'string' || !challengeToken.trim()) {
    return { ok: false, message: 'Verification session is missing. Please request a new code.' }
  }

  let payload
  try {
    payload = JSON.parse(Buffer.from(challengeToken, 'base64url').toString('utf8'))
  } catch {
    return { ok: false, message: 'Verification session is invalid. Please request a new code.' }
  }

  const normalizedPurpose = normalizePurpose(expectedPurpose)
  const payloadPurpose = typeof payload?.purpose === 'string' ? payload.purpose : 'reset'

  if (
    !payload ||
    typeof payload.email !== 'string' ||
    typeof payload.expiresAt !== 'number' ||
    typeof payload.nonce !== 'string' ||
    typeof payload.sig !== 'string' ||
    !/^[0-9a-f]{64}$/i.test(payload.sig)
  ) {
    return { ok: false, message: 'Verification session is invalid. Please request a new code.' }
  }

  if (payloadPurpose !== normalizedPurpose) {
    return { ok: false, message: 'This verification code cannot be used for this action. Please request a new code.' }
  }

  if (payload.email !== email) {
    return { ok: false, message: 'This code was issued for a different email address.' }
  }

  if (Date.now() > payload.expiresAt) {
    return { ok: false, message: 'This verification code has expired. Please request a new code.' }
  }

  const expected = signChallenge(normalizedPurpose, email, code, payload.expiresAt, payload.nonce, secret)
  const actualBuf = Buffer.from(payload.sig, 'hex')
  const expectedBuf = Buffer.from(expected, 'hex')

  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return { ok: false, message: 'Incorrect verification code. Check your email and try again.' }
  }

  return { ok: true }
}

export async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body)
    } catch {
      return null
    }
  }

  const chunks = []
  let total = 0
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
    total += buf.length
    if (total > 32 * 1024) return null
    chunks.push(buf)
  }
  if (!chunks.length) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return null
  }
}

export function sendJson(res, status, data) {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    res.setHeader('Cache-Control', 'no-store')
    return res.status(status).json(data)
  }
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(data))
}
