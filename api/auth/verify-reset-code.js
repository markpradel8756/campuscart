import {
  CAMPUS_EMAIL_PATTERN,
  CODE_PATTERN,
  EMAIL_PATTERN,
  INVALID_CAMPUS_DOMAIN_ERROR,
  getMailConfig,
  normalizeEmail,
  normalizePurpose,
  readJsonBody,
  sendJson,
  verifyChallenge,
} from '../_reset.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return sendJson(res, 405, { message: 'Method not allowed.' })
  }

  const config = getMailConfig()
  if (!config.configured) {
    return sendJson(res, 503, {
      message: 'Email verification is not configured on the server yet.',
    })
  }

  const body = await readJsonBody(req)
  if (!body) {
    return sendJson(res, 400, { message: 'Invalid JSON request body.' })
  }

  const email = normalizeEmail(body.email)
  const code = typeof body.code === 'string' ? body.code.trim() : ''
  const challengeToken = typeof body.challengeToken === 'string' ? body.challengeToken.trim() : ''
  const purpose = normalizePurpose(body.purpose)

  if (!EMAIL_PATTERN.test(email)) {
    return sendJson(res, 400, { message: 'Enter a valid email address.' })
  }
  if (purpose === 'signup' && !CAMPUS_EMAIL_PATTERN.test(email)) {
    return sendJson(res, 400, { message: INVALID_CAMPUS_DOMAIN_ERROR })
  }
  if (!CODE_PATTERN.test(code)) {
    return sendJson(res, 400, { message: 'Enter the 6-digit verification code from your email.' })
  }

  const result = verifyChallenge(email, code, challengeToken, config.secret, purpose)
  if (!result.ok) {
    return sendJson(res, 400, { message: result.message })
  }

  return sendJson(res, 200, { verified: true })
}
