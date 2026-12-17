import nodemailer from 'nodemailer'
import {
  CAMPUS_EMAIL_PATTERN,
  EMAIL_PATTERN,
  INVALID_CAMPUS_DOMAIN_ERROR,
  createChallenge,
  getMailConfig,
  normalizeEmail,
  normalizePurpose,
  readJsonBody,
  sendJson,
} from '../_reset.js'

function getEmailCopy(purpose) {
  if (purpose === 'signup') {
    return {
      subject: 'CampusCart — Verify your email address',
      heading: 'Verify your email address',
      intro: 'Enter the 6-digit verification code below to confirm your email and finish creating your CampusCart account.',
      footer: 'If you did not try to create a CampusCart account, you can safely ignore this email.',
      textIntro: 'Your CampusCart email verification code is',
      textFooter: 'If you did not try to create a CampusCart account, you can safely ignore this email.',
    }
  }
  return {
    subject: 'CampusCart — Password reset verification code',
    heading: 'Password reset verification code',
    intro: 'Use this code to reset your browser password for saved finds and your cart. Your CampusCart account password will stay the same.',
    footer: 'If you did not request a password reset on CampusCart, you can safely ignore this email.',
    textIntro: 'Your CampusCart browser password reset code is',
    textFooter: 'Your account password stays the same. If you did not request this code, you can safely ignore this email.',
  }
}

function buildEmailHtml(code, expiresInMinutes, copy) {
  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #1d241f;">
      <p style="font-size: 12px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #168447; margin: 0 0 8px;">CampusCart</p>
      <h1 style="font-size: 22px; margin: 0 0 12px; color: #151b17;">${copy.heading}</h1>
      <p style="font-size: 14px; line-height: 1.6; margin: 0 0 20px; color: #445047;">
        ${copy.intro}
      </p>
      <div style="background: #f3f7f4; border: 1px solid #cfe1d2; border-radius: 12px; padding: 18px; text-align: center; margin: 0 0 20px;">
        <span style="font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 32px; font-weight: 700; letter-spacing: 0.22em; color: #168447;">
          ${code}
        </span>
      </div>
      <p style="font-size: 13px; line-height: 1.5; margin: 0 0 8px; color: #5b665d;">
        This code expires in <strong>${expiresInMinutes} minutes</strong>.
      </p>
      <p style="font-size: 12px; line-height: 1.5; margin: 0; color: #798079;">
        ${copy.footer}
      </p>
    </div>
  `
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return sendJson(res, 405, { message: 'Method not allowed.' })
  }

  const config = getMailConfig()
  if (!config.configured) {
    return sendJson(res, 503, {
      message: 'Email sending is not configured yet. Add SMTP_USER and SMTP_PASS (Gmail App Password) to your Vercel environment variables.',
    })
  }

  const body = await readJsonBody(req)
  if (!body) {
    return sendJson(res, 400, { message: 'Invalid JSON request body.' })
  }

  const email = normalizeEmail(body.email)
  const purpose = normalizePurpose(body.purpose)
  if (!EMAIL_PATTERN.test(email)) {
    return sendJson(res, 400, { message: 'Enter a valid email address.' })
  }
  if (purpose === 'signup' && !CAMPUS_EMAIL_PATTERN.test(email)) {
    return sendJson(res, 400, { message: INVALID_CAMPUS_DOMAIN_ERROR })
  }

  const { code, challengeToken, expiresInMinutes } = createChallenge(email, config.secret, purpose)
  const copy = getEmailCopy(purpose)

  try {
    const transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: {
        user: config.user,
        pass: config.pass,
      },
    })

    await transporter.sendMail({
      from: `"${config.fromName}" <${config.fromEmail}>`,
      to: email,
      subject: copy.subject,
      text: `${copy.textIntro}: ${code}\n\nThis code expires in ${expiresInMinutes} minutes.\n${copy.textFooter}`,
      html: buildEmailHtml(code, expiresInMinutes, copy),
    })
  } catch (error) {
    const errCode = error && typeof error === 'object' ? error.code : undefined
    console.error('Failed to send password reset email:', errCode || error)
    if (errCode === 'EAUTH') {
      return sendJson(res, 502, {
        message: 'Gmail rejected the SMTP login. Check SMTP_USER and your 16-character Gmail App Password in SMTP_PASS.',
      })
    }
    return sendJson(res, 502, {
      message: 'Could not send the verification email right now. Please try again in a moment.',
    })
  }

  return sendJson(res, 200, {
    ok: true,
    challengeToken,
    expiresInMinutes,
  })
}
