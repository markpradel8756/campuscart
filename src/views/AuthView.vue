<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import { EMAIL_PATTERN, useMarketplace } from '../composables/useMarketplace'
import { COLLEGES, isCollege } from '../data/colleges'
import {
  CAMPUS_EMAIL_PATTERN,
  INVALID_CAMPUS_DOMAIN_ERROR,
  STUDENT_ID_PATTERN,
  formatStudentId,
} from '../data/constants'
import { api, ApiError, isDuplicateEmailError } from '../services/api'
import { clearBrowserPassword, hasBrowserPassword, saveBrowserPassword, unlockBrowser } from '../composables/browserPassword'
import {
  recordRegisteredEmail,
  saveApiCollege,
  saveApiProfileCache,
  saveApiStudentNumber,
  sessionProfile,
  setApiSession,
} from '../composables/apiState'

/** Sign-in, registration, and account recovery (/login, /register, /forgot-password). */
const props = defineProps<{ mode: 'login' | 'register' | 'forgot' }>()
const store = useMarketplace()
const { pendingIntent } = store
const route = useRoute()
const router = useRouter()

const loginOpen = computed(() => props.mode === 'login')
const registerOpen = computed(() => props.mode === 'register')
const forgotOpen = computed(() => props.mode === 'forgot')
const redirect = computed(() => route.query.redirect)
const root = ref<HTMLElement | null>(null)

function switchTo(name: 'login' | 'register' | 'forgot-password', extraQuery?: Record<string, string>) {
  const query: Record<string, string> = {}
  if (typeof route.query.redirect === 'string' && route.query.redirect) query.redirect = route.query.redirect
  if (extraQuery) {
    for (const [k, v] of Object.entries(extraQuery)) {
      if (v) query[k] = v
    }
  }
  router.replace({ name, query })
}

function keepBrowsing() {
  if ((window.history.state as { back?: string | null } | null)?.back) router.back()
  else router.push('/')
}

function focusFirst() {
  nextTick(() => root.value?.querySelector<HTMLInputElement>('input')?.focus())
}

const login = reactive({ email: '', password: '', remember: false })
const browserLogin = ref(false)
const browserLoginId = computed(() => {
  const id = store.savedAccountId(login.email)
  return id && hasBrowserPassword(id) ? id : undefined
})
const reg = reactive({ firstName: '', lastName: '', studentNumber: '', college: '', email: '', password: '' })
const regVerify = reactive({
  step: 'details' as 'details' | 'verify',
  email: '',
  code: '',
  challengeToken: '',
  expiresInMinutes: 10,
})
const forgotState = reactive({
  step: 'email' as 'email' | 'verify' | 'reset',
  accountId: '',
  email: '',
  code: '',
  challengeToken: '',
  expiresInMinutes: 10,
  newPassword: '',
  confirmPassword: '',
})
const errors = ref<Record<string, string>>({})
const formError = ref('')
const submitting = ref(false)
const slow = ref(false)
const showLoginPassword = ref(false)
const showRegisterPassword = ref(false)
const showResetPassword = ref(false)
const showConfirmPassword = ref(false)
let activeRequest: AbortController | undefined
onBeforeUnmount(() => activeRequest?.abort())

function prefillFromQuery() {
  browserLogin.value = props.mode === 'login' && route.query.browser === '1'
  const queryEmail = typeof route.query.email === 'string' ? route.query.email.trim() : ''
  if (!queryEmail) return
  if (props.mode === 'login') login.email = queryEmail
  if (props.mode === 'forgot') forgotState.email = queryEmail
}

onMounted(() => {
  prefillFromQuery()
  focusFirst()
})

function resetRegisterVerify() {
  regVerify.step = 'details'
  regVerify.email = ''
  regVerify.code = ''
  regVerify.challengeToken = ''
  regVerify.expiresInMinutes = 10
}

function resetForgotFlow(keepEmail = '') {
  forgotState.step = 'email'
  forgotState.accountId = ''
  forgotState.email = keepEmail
  forgotState.code = ''
  forgotState.challengeToken = ''
  forgotState.expiresInMinutes = 10
  forgotState.newPassword = ''
  forgotState.confirmPassword = ''
  showResetPassword.value = false
  showConfirmPassword.value = false
}

async function submitToApi(action: (options: { signal: AbortSignal; onSlow: () => void }) => Promise<void>) {
  const controller = new AbortController()
  activeRequest = controller
  submitting.value = true
  slow.value = false
  try {
    await action({ signal: controller.signal, onSlow: () => { slow.value = true } })
  } catch (error) {
    if (!controller.signal.aborted) {
      formError.value = error instanceof ApiError ? error.message : 'Something went wrong. Please try again.'
    }
  } finally {
    activeRequest = undefined
    submitting.value = false
    slow.value = false
  }
}

watch(
  () => props.mode,
  (mode) => {
    errors.value = {}
    formError.value = ''
    login.password = ''
    reg.password = ''
    showLoginPassword.value = false
    showRegisterPassword.value = false
    if (mode === 'register') resetRegisterVerify()
    if (mode === 'forgot') resetForgotFlow()
    prefillFromQuery()
    focusFirst()
  },
)

const intentHint = computed(() => {
  const i = pendingIntent.value
  if (!i) return redirect.value ? 'Sign in to continue. We’ll take you right back.' : ''
  switch (i.type) {
    case 'add-to-cart': return 'Sign in to add this find to your cart. We’ll add it right after.'
    case 'buy-now': return 'Sign in to check out. We’ll take you straight to checkout.'
    case 'save': return 'Sign in to save finds. We’ll save this one for you.'
    case 'report': return 'Sign in to report a listing.'
    default: return ''
  }
})

async function submitLogin() {
  if (submitting.value) return
  const e: Record<string, string> = {}
  if (!EMAIL_PATTERN.test(login.email.trim())) e.email = 'Enter a valid email address.'
  if (!login.password) e.password = 'Enter your password.'
  errors.value = e
  formError.value = ''
  if (Object.keys(e).length) return

  const email = login.email.trim().toLowerCase()
  await submitToApi(async (options) => {
    if (browserLogin.value) {
      const id = browserLoginId.value
      if (!id || !(await unlockBrowser(id, login.password, options.signal))) {
        if (!options.signal.aborted) formError.value = 'Check the browser password or request another reset.'
        return
      }
      login.password = ''
      showLoginPassword.value = false
      store.finishBrowserLogin(redirect.value)
      return
    }
    const token = await api.login(email, login.password, options)
    const profile = await sessionProfile(token, options)
    if (options.signal.aborted) return
    setApiSession(token, profile, { remember: login.remember })
    login.password = ''
    showLoginPassword.value = false
    store.finishApiLogin(profile.name, redirect.value)
  })
}

function onStudentIdInput(event: Event) {
  const input = event.target as HTMLInputElement
  const formatted = formatStudentId(input.value)
  reg.studentNumber = formatted
  if (input.value !== formatted) input.value = formatted
  if (errors.value.studentNumber && STUDENT_ID_PATTERN.test(formatted)) {
    const next = { ...errors.value }
    delete next.studentNumber
    errors.value = next
  }
}

function onStudentIdKeydown(event: KeyboardEvent) {
  if (event.key !== 'Backspace') return
  const input = event.target as HTMLInputElement
  const pos = input.selectionStart
  const end = input.selectionEnd
  // If caret is immediately after the auto-inserted dash, delete the digit before it so backspace never gets stuck.
  if (pos === 4 && end === 4 && input.value[3] === '-') {
    event.preventDefault()
    const nextRaw = input.value.slice(0, 2) + input.value.slice(4)
    const formatted = formatStudentId(nextRaw)
    reg.studentNumber = formatted
    input.value = formatted
    nextTick(() => input.setSelectionRange(2, 2))
  }
}

const DUPLICATE_EMAIL_ERROR = 'This email is already registered. Please sign in or use a different email.'

function onRegisterEmailInput() {
  if (errors.value.email) {
    const next = { ...errors.value }
    delete next.email
    errors.value = next
  }
  if (formError.value === DUPLICATE_EMAIL_ERROR || formError.value === INVALID_CAMPUS_DOMAIN_ERROR) {
    formError.value = ''
  }
}

function showRegisterEmailError(email: string, message: string, markRegistered = false) {
  if (markRegistered) recordRegisteredEmail(email)
  resetRegisterVerify()
  reg.email = email
  formError.value = ''
  errors.value = { ...errors.value, email: message }
  nextTick(() => root.value?.querySelector<HTMLInputElement>('#register-email')?.focus())
}

function showDuplicateEmailError(email: string) {
  showRegisterEmailError(email, DUPLICATE_EMAIL_ERROR, true)
}

async function submitRegisterDetails() {
  if (submitting.value) return
  const e: Record<string, string> = {}
  const college = isCollege(reg.college) ? reg.college : undefined
  const email = reg.email.trim().toLowerCase()
  const studentNumber = formatStudentId(reg.studentNumber)
  reg.email = email
  reg.studentNumber = studentNumber
  if (!reg.firstName.trim()) e.firstName = 'First name is required.'
  if (!reg.lastName.trim()) e.lastName = 'Last name is required.'
  if (!studentNumber || !STUDENT_ID_PATTERN.test(studentNumber)) {
    e.studentNumber = 'Student ID is required in the format XXX-XXXXX (e.g. 123-45678).'
  }
  if (!college) e.college = 'Select your college.'
  if (!EMAIL_PATTERN.test(email)) e.email = 'Enter a valid email address.'
  else if (!CAMPUS_EMAIL_PATTERN.test(email)) e.email = INVALID_CAMPUS_DOMAIN_ERROR
  else if (store.isEmailAlreadyRegistered(email)) e.email = DUPLICATE_EMAIL_ERROR
  if (!reg.password) e.password = 'Enter a password.'
  else if (reg.password.length < 6) e.password = 'Password must be at least 6 characters.'
  errors.value = e
  formError.value = ''
  if (!college || Object.keys(e).length) return

  await submitToApi(async (options) => {
    const result = await api.sendVerificationCode(email, 'signup', options)
    if (options.signal.aborted) return
    reg.email = email
    regVerify.email = email
    regVerify.challengeToken = result.challengeToken
    regVerify.expiresInMinutes = result.expiresInMinutes
    regVerify.code = ''
    regVerify.step = 'verify'
    store.showToast('Verification code sent. Check your email inbox.')
    focusFirst()
  })
}

async function resendRegisterCode() {
  if (submitting.value) return
  errors.value = {}
  formError.value = ''
  await submitToApi(async (options) => {
    const result = await api.sendVerificationCode(regVerify.email, 'signup', options)
    if (options.signal.aborted) return
    regVerify.challengeToken = result.challengeToken
    regVerify.expiresInMinutes = result.expiresInMinutes
    regVerify.code = ''
    store.showToast('A new verification code was sent to your email.')
    focusFirst()
  })
}

function editRegisterDetails() {
  if (submitting.value) return
  resetRegisterVerify()
  errors.value = {}
  formError.value = ''
  focusFirst()
}

async function submitRegisterVerify() {
  if (submitting.value) return
  const college = isCollege(reg.college) ? reg.college : undefined
  const studentNumber = formatStudentId(reg.studentNumber)
  reg.studentNumber = studentNumber
  if (!college || !STUDENT_ID_PATTERN.test(studentNumber)) {
    editRegisterDetails()
    if (!STUDENT_ID_PATTERN.test(studentNumber)) {
      errors.value = { studentNumber: 'Student ID is required in the format XXX-XXXXX (e.g. 123-45678).' }
    }
    return
  }
  const entered = regVerify.code.trim()
  const e: Record<string, string> = {}
  if (!entered) e.code = 'Enter the 6-digit verification code from your email.'
  else if (!/^\d{6}$/.test(entered)) e.code = 'Verification code must be 6 digits.'
  errors.value = e
  formError.value = ''
  if (Object.keys(e).length) return

  await submitToApi(async (options) => {
    const email = regVerify.email.trim().toLowerCase()
    if (!CAMPUS_EMAIL_PATTERN.test(email)) {
      showRegisterEmailError(email, INVALID_CAMPUS_DOMAIN_ERROR)
      return
    }
    if (store.isEmailAlreadyRegistered(email)) {
      showDuplicateEmailError(email)
      return
    }
    await api.verifyEmailCode(email, entered, regVerify.challengeToken, 'signup', options)
    if (options.signal.aborted) return

    try {
      await api.register({
        firstName: reg.firstName.trim(),
        lastName: reg.lastName.trim(),
        studentNumber,
        email,
        password: reg.password,
      }, options)
    } catch (error) {
      if (isDuplicateEmailError(error)) {
        showDuplicateEmailError(email)
        return
      }
      if (
        error instanceof ApiError &&
        error.status === 400 &&
        /campus email|invalid email domain/i.test(error.message)
      ) {
        showRegisterEmailError(email, INVALID_CAMPUS_DOMAIN_ERROR)
        return
      }
      throw error
    }
    if (options.signal.aborted) return
    recordRegisteredEmail(email)
    saveApiProfileCache({
      id: `user-${email}`,
      name: `${reg.firstName.trim()} ${reg.lastName.trim()}`.trim() || email,
      email,
      studentNumber,
    })
    saveApiStudentNumber(email, studentNumber)
    saveApiCollege(email, college)
    reg.password = ''
    resetRegisterVerify()
    store.showToast('Email verified and account created. Sign in to continue.')
    switchTo('login', { email })
  })
}

function forgot() {
  switchTo('forgot-password', login.email.trim() ? { email: login.email.trim() } : undefined)
}

async function submitForgotEmail() {
  if (submitting.value) return
  const email = forgotState.email.trim().toLowerCase()
  const accountId = store.savedAccountId(email)
  const e: Record<string, string> = {}
  if (!EMAIL_PATTERN.test(email)) e.email = 'Enter a valid email address.'
  else if (!accountId) e.email = 'No saved profile for this email. Use the browser where you previously signed in.'
  errors.value = e
  formError.value = ''
  if (!accountId || Object.keys(e).length) return

  await submitToApi(async (options) => {
    const result = await api.sendVerificationCode(email, 'reset', options)
    if (options.signal.aborted) return
    forgotState.email = email
    forgotState.accountId = accountId
    forgotState.challengeToken = result.challengeToken
    forgotState.expiresInMinutes = result.expiresInMinutes
    forgotState.code = ''
    forgotState.step = 'verify'
    store.showToast('Verification code sent. Check your inbox.')
    focusFirst()
  })
}

function changeForgotEmail() {
  if (submitting.value) return
  const current = forgotState.email
  resetForgotFlow(current)
  errors.value = {}
  formError.value = ''
  focusFirst()
}

async function submitForgotVerify() {
  if (submitting.value) return
  const entered = forgotState.code.trim()
  const e: Record<string, string> = {}
  if (!entered) e.code = 'Enter the 6-digit verification code from your email.'
  else if (!/^\d{6}$/.test(entered)) e.code = 'Verification code must be 6 digits.'
  errors.value = e
  formError.value = ''
  if (Object.keys(e).length) return

  await submitToApi(async (options) => {
    await api.verifyEmailCode(forgotState.email, entered, forgotState.challengeToken, 'reset', options)
    if (options.signal.aborted) return
    forgotState.code = ''
    forgotState.challengeToken = ''
    forgotState.newPassword = ''
    forgotState.confirmPassword = ''
    showResetPassword.value = false
    showConfirmPassword.value = false
    forgotState.step = 'reset'
    focusFirst()
  })
}

async function submitForgotReset() {
  if (submitting.value || forgotState.step !== 'reset') return
  const e: Record<string, string> = {}
  if (!forgotState.newPassword) e.newPassword = 'Enter a new password.'
  else if (forgotState.newPassword.length < 6) e.newPassword = 'Password must be at least 6 characters.'
  if (!forgotState.confirmPassword) e.confirmPassword = 'Confirm your new password.'
  else if (forgotState.newPassword !== forgotState.confirmPassword) e.confirmPassword = 'Passwords do not match.'
  errors.value = e
  formError.value = ''
  if (Object.keys(e).length) return

  await submitToApi(async ({ signal }) => {
    const { email, accountId, newPassword } = forgotState
    if (!accountId || store.savedAccountId(email) !== accountId) {
      formError.value = 'This saved profile is no longer available.'
      return
    }
    try {
      await saveBrowserPassword(accountId, newPassword, signal)
    } catch {
      formError.value = 'Could not save the password. Check that this browser allows site storage.'
      return
    }
    if (signal.aborted) return
    if (store.savedAccountId(email) !== accountId) {
      clearBrowserPassword(accountId)
      formError.value = 'This saved profile is no longer available.'
      return
    }
    resetForgotFlow()
    store.showToast('Browser password updated. Sign in to open your saved finds and cart.')
    switchTo('login', { email, browser: '1' })
  })
}
</script>

<template>
  <div ref="root" class="auth-page">
    <section v-if="loginOpen" class="auth-card panel" aria-labelledby="auth-title">
      <div>
        <span class="eyebrow">Welcome to the community</span>
        <h1 id="auth-title">Welcome back.</h1>
        <p v-if="browserLogin" class="modal-desc">Open your saved finds and cart on this browser. For full account access, use your original CampusCart password.</p>
        <p v-else class="modal-desc">{{ intentHint || 'Sign in to your CampusCart account.' }}</p>
      </div>
      <form class="form-stack" novalidate :aria-busy="submitting" @submit.prevent="submitLogin">
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
        <label class="field">
          <span>Email</span>
          <input v-model="login.email" class="input" type="email" placeholder="you@gmail.com" required autocomplete="email" :aria-invalid="!!errors.email" :disabled="submitting" />
          <span v-if="errors.email" class="field-error">{{ errors.email }}</span>
        </label>
        <div class="field">
          <label class="field-label" for="login-password">{{ browserLogin ? 'Browser password' : 'Password' }}</label>
          <div class="password-input">
            <input
              id="login-password"
              v-model="login.password"
              class="input"
              :type="showLoginPassword ? 'text' : 'password'"
              required
              autocomplete="current-password"
              :aria-invalid="!!errors.password"
              :disabled="submitting"
            />
            <button
              type="button"
              class="password-toggle"
              :aria-label="showLoginPassword ? 'Hide password' : 'Show password'"
              :aria-pressed="showLoginPassword"
              :disabled="submitting"
              @click="showLoginPassword = !showLoginPassword"
            >
              <AppIcon :name="showLoginPassword ? 'eye-off' : 'eye'" :size="17" />
            </button>
          </div>
          <span v-if="errors.password" class="field-error">{{ errors.password }}</span>
        </div>
        <label v-if="browserLoginId || browserLogin" class="remember-check">
          <input v-model="browserLogin" type="checkbox" :disabled="submitting" @change="login.password = ''; formError = ''" />
          <span>Use my browser password</span>
        </label>
        <div class="auth-options">
          <label v-if="!browserLogin" class="remember-check">
            <input v-model="login.remember" type="checkbox" :disabled="submitting" />
            <span>Keep me signed in for 7 days</span>
          </label>
          <button type="button" class="link-btn" :disabled="submitting" @click="forgot">Forgot password?</button>
        </div>
        <button type="submit" class="btn btn-primary btn-block" :disabled="submitting">{{ submitting ? 'Signing in…' : 'Sign in' }}</button>
        <p v-if="slow" class="notice" role="status">CampusCart may still be starting up. Keep this page open while we wait.</p>
      </form>
      <p class="modal-switch">
        New around here? <button type="button" class="link-btn" @click="switchTo('register')">Create an account</button>
      </p>
    </section>

    <section v-else-if="registerOpen" class="auth-card panel wide" aria-labelledby="auth-title">
      <div>
        <span class="eyebrow">Join the community</span>
        <h1 id="auth-title">{{ regVerify.step === 'details' ? 'Your campus. Your people.' : 'Verify your email.' }}</h1>
        <p class="modal-desc">
          <template v-if="regVerify.step === 'details'">{{ intentHint ? intentHint.replace('Sign in', 'Create an account') : 'Create your CampusCart account.' }}</template>
          <template v-else>Enter the 6-digit verification code sent to <strong>{{ regVerify.email }}</strong> to finish signing up.</template>
        </p>
      </div>

      <ol class="auth-steps two-steps" aria-label="Sign up steps">
        <li :class="{ active: regVerify.step === 'details', done: regVerify.step === 'verify' }">
          <span>1</span>Account details
        </li>
        <li :class="{ active: regVerify.step === 'verify' }">
          <span>2</span>Verify email
        </li>
      </ol>

      <form v-if="regVerify.step === 'details'" novalidate :aria-busy="submitting" @submit.prevent="submitRegisterDetails">
        <p v-if="formError" class="form-error" role="alert" style="margin-bottom: 14px">{{ formError }}</p>
        <fieldset class="form-grid" :disabled="submitting">
          <label class="field">
            <span>First name</span>
            <input v-model="reg.firstName" class="input" required autocomplete="given-name" :aria-invalid="!!errors.firstName" />
            <span v-if="errors.firstName" class="field-error">{{ errors.firstName }}</span>
          </label>
          <label class="field">
            <span>Last name</span>
            <input v-model="reg.lastName" class="input" required autocomplete="family-name" :aria-invalid="!!errors.lastName" />
            <span v-if="errors.lastName" class="field-error">{{ errors.lastName }}</span>
          </label>
          <label class="field">
            <span>Student ID</span>
            <input
              :value="reg.studentNumber"
              class="input student-id-input"
              type="text"
              inputmode="numeric"
              maxlength="9"
              pattern="\d{3}-\d{5}"
              placeholder="123-45678"
              autocomplete="off"
              required
              :aria-invalid="!!errors.studentNumber"
              :aria-describedby="errors.studentNumber ? 'register-student-id-error' : 'register-student-id-hint'"
              @input="onStudentIdInput"
              @keydown="onStudentIdKeydown"
            />
            <span v-if="errors.studentNumber" id="register-student-id-error" class="field-error" role="alert">{{ errors.studentNumber }}</span>
            <span v-else id="register-student-id-hint" class="field-hint">Format: XXX-XXXXX (3 digits, dash, 5 digits)</span>
          </label>
          <div class="field">
            <label class="field-label" for="register-college">College</label>
            <select
              id="register-college"
              v-model="reg.college"
              class="select"
              name="college"
              required
              :aria-invalid="!!errors.college"
              :aria-describedby="errors.college ? 'register-college-error' : undefined"
            >
              <option disabled value="">Select your college</option>
              <option v-for="college in COLLEGES" :key="college" :value="college">{{ college }}</option>
            </select>
            <span v-if="errors.college" id="register-college-error" class="field-error">{{ errors.college }}</span>
          </div>
          <label class="field span-2">
            <span>Email</span>
            <input
              id="register-email"
              v-model="reg.email"
              class="input"
              type="email"
              placeholder="you@carsu.edu.ph"
              required
              autocomplete="email"
              :aria-invalid="!!errors.email"
              :aria-describedby="errors.email ? 'register-email-error' : 'register-email-hint'"
              @input="onRegisterEmailInput"
            />
            <span v-if="errors.email" id="register-email-error" class="field-error" role="alert">{{ errors.email }}</span>
            <span v-else id="register-email-hint" class="field-hint">Use your @carsu.edu.ph email. We’ll send a 6-digit verification code to confirm it.</span>
          </label>
          <div class="field span-2">
            <label class="field-label" for="register-password">Password</label>
            <div class="password-input">
              <input
                id="register-password"
                v-model="reg.password"
                class="input"
                :type="showRegisterPassword ? 'text' : 'password'"
                minlength="6"
                required
                autocomplete="new-password"
                :aria-invalid="!!errors.password"
              />
              <button
                type="button"
                class="password-toggle"
                :aria-label="showRegisterPassword ? 'Hide password' : 'Show password'"
                :aria-pressed="showRegisterPassword"
                @click="showRegisterPassword = !showRegisterPassword"
              >
                <AppIcon :name="showRegisterPassword ? 'eye-off' : 'eye'" :size="17" />
              </button>
            </div>
            <span v-if="errors.password" class="field-error">{{ errors.password }}</span>
            <span class="field-hint">At least 6 characters.</span>
          </div>
        </fieldset>
        <p v-if="slow" class="notice" role="status" style="margin-top: 14px">CampusCart may still be starting up. Keep this page open while we wait.</p>
        <button type="submit" class="btn btn-primary btn-block" style="margin-top: 16px" :disabled="submitting">{{ submitting ? 'Sending verification code…' : 'Continue & verify email' }}</button>
      </form>

      <form v-else class="form-stack" novalidate :aria-busy="submitting" @submit.prevent="submitRegisterVerify">
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
        <p class="notice notice-green" role="status">
          <AppIcon name="mail" :size="15" />
          We emailed a 6-digit verification code to {{ regVerify.email }}. Check your inbox (and Spam folder). Expires in {{ regVerify.expiresInMinutes }} minutes.
        </p>
        <label class="field">
          <span>6-digit verification code</span>
          <input
            v-model="regVerify.code"
            class="input"
            type="text"
            inputmode="numeric"
            maxlength="6"
            placeholder="000000"
            autocomplete="one-time-code"
            required
            :aria-invalid="!!errors.code"
            :disabled="submitting"
          />
          <span v-if="errors.code" class="field-error">{{ errors.code }}</span>
        </label>
        <div class="forgot-actions">
          <button type="button" class="link-btn" :disabled="submitting" @click="editRegisterDetails">Edit details</button>
          <button type="button" class="link-btn" :disabled="submitting" @click="resendRegisterCode">Resend code</button>
        </div>
        <p v-if="slow" class="notice" role="status">CampusCart may still be starting up. Keep this page open while we wait.</p>
        <button type="submit" class="btn btn-primary btn-block" :disabled="submitting">{{ submitting ? 'Verifying & creating account…' : 'Verify & create account' }}</button>
      </form>
      <p class="modal-switch">
        Already part of the community? <button type="button" class="link-btn" @click="switchTo('login')">Sign in</button>
      </p>
    </section>

    <section v-else-if="forgotOpen" class="auth-card panel" aria-labelledby="auth-title">
      <div>
        <span class="eyebrow">Account recovery</span>
        <h1 id="auth-title">
          {{ forgotState.step === 'email' ? 'Reset your password.' : forgotState.step === 'verify' ? 'Verify your email.' : 'Set a new password.' }}
        </h1>
        <p class="modal-desc">
          <template v-if="forgotState.step === 'email'">Enter your email to get a 6-digit verification code. This resets access to the cart and saved finds on this browser. Your CampusCart account password stays the same.</template>
          <template v-else-if="forgotState.step === 'verify'">Enter the 6-digit verification code sent to <strong>{{ forgotState.email }}</strong>.</template>
          <template v-else>Choose a browser password for <strong>{{ forgotState.email }}</strong>. It works only on this browser.</template>
        </p>
      </div>

      <ol class="auth-steps" aria-label="Password reset steps">
        <li :class="{ active: forgotState.step === 'email', done: forgotState.step !== 'email' }">
          <span>1</span>Email
        </li>
        <li :class="{ active: forgotState.step === 'verify', done: forgotState.step === 'reset' }">
          <span>2</span>Verify
        </li>
        <li :class="{ active: forgotState.step === 'reset' }">
          <span>3</span>Password
        </li>
      </ol>

      <form v-if="forgotState.step === 'email'" class="form-stack" novalidate :aria-busy="submitting" @submit.prevent="submitForgotEmail">
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
        <label class="field">
          <span>Email</span>
          <input v-model="forgotState.email" class="input" type="email" placeholder="you@carsu.edu.ph" required autocomplete="email" :aria-invalid="!!errors.email" :disabled="submitting" />
          <span v-if="errors.email" class="field-error">{{ errors.email }}</span>
        </label>
        <button type="submit" class="btn btn-primary btn-block" :disabled="submitting">{{ submitting ? 'Sending code…' : 'Send verification code' }}</button>
      </form>

      <form v-else-if="forgotState.step === 'verify'" class="form-stack" novalidate :aria-busy="submitting" @submit.prevent="submitForgotVerify">
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
        <p class="notice notice-green" role="status">
          <AppIcon name="mail" :size="15" />
          We emailed a 6-digit code to {{ forgotState.email }}. Check your inbox (and Spam folder). Expires in {{ forgotState.expiresInMinutes }} minutes.
        </p>
        <label class="field">
          <span>6-digit verification code</span>
          <input
            v-model="forgotState.code"
            class="input"
            type="text"
            inputmode="numeric"
            maxlength="6"
            placeholder="000000"
            autocomplete="one-time-code"
            required
            :aria-invalid="!!errors.code"
            :disabled="submitting"
          />
          <span v-if="errors.code" class="field-error">{{ errors.code }}</span>
        </label>
        <div class="forgot-actions">
          <button type="button" class="link-btn" :disabled="submitting" @click="changeForgotEmail">Change email</button>
          <button type="button" class="link-btn" :disabled="submitting" @click="submitForgotEmail">Resend code</button>
        </div>
        <button type="submit" class="btn btn-primary btn-block" :disabled="submitting">{{ submitting ? 'Verifying…' : 'Verify code' }}</button>
      </form>

      <form v-else class="form-stack" novalidate :aria-busy="submitting" @submit.prevent="submitForgotReset">
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
        <div class="field">
          <label class="field-label" for="reset-new-password">New password</label>
          <div class="password-input">
            <input
              id="reset-new-password"
              v-model="forgotState.newPassword"
              :disabled="submitting"
              class="input"
              :type="showResetPassword ? 'text' : 'password'"
              minlength="6"
              required
              autocomplete="new-password"
              :aria-invalid="!!errors.newPassword"
            />
            <button
              type="button"
              class="password-toggle"
              :aria-label="showResetPassword ? 'Hide password' : 'Show password'"
              :aria-pressed="showResetPassword"
              @click="showResetPassword = !showResetPassword"
            >
              <AppIcon :name="showResetPassword ? 'eye-off' : 'eye'" :size="17" />
            </button>
          </div>
          <span v-if="errors.newPassword" class="field-error">{{ errors.newPassword }}</span>
          <span class="field-hint">At least 6 characters.</span>
        </div>
        <div class="field">
          <label class="field-label" for="reset-confirm-password">Confirm new password</label>
          <div class="password-input">
            <input
              id="reset-confirm-password"
              v-model="forgotState.confirmPassword"
              :disabled="submitting"
              class="input"
              :type="showConfirmPassword ? 'text' : 'password'"
              minlength="6"
              required
              autocomplete="new-password"
              :aria-invalid="!!errors.confirmPassword"
            />
            <button
              type="button"
              class="password-toggle"
              :aria-label="showConfirmPassword ? 'Hide password' : 'Show password'"
              :aria-pressed="showConfirmPassword"
              @click="showConfirmPassword = !showConfirmPassword"
            >
              <AppIcon :name="showConfirmPassword ? 'eye-off' : 'eye'" :size="17" />
            </button>
          </div>
          <span v-if="errors.confirmPassword" class="field-error">{{ errors.confirmPassword }}</span>
        </div>
        <button type="submit" class="btn btn-primary btn-block" :disabled="submitting">{{ submitting ? 'Saving…' : 'Save new password' }}</button>
      </form>

      <p class="modal-switch">
        Remembered your password? <button type="button" class="link-btn" @click="switchTo('login', forgotState.email ? { email: forgotState.email } : undefined)">Sign in</button>
      </p>
    </section>

    <p class="auth-back"><button type="button" class="link-btn" @click="keepBrowsing"><AppIcon name="chevron-left" :size="14" />Keep browsing</button></p>
  </div>
</template>
