<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import { EMAIL_PATTERN, useMarketplace } from '../composables/useMarketplace'
import { ADMIN_DEMO, CAMPUSES, DEMO_BUYER_PASSWORD, DEPARTMENTS } from '../data/demoData'
import { COLLEGES, isCollege } from '../data/colleges'
import { api, ApiError } from '../services/api'
import {
  clearApiPasswordReset,
  hasApiPasswordReset,
  saveApiCollege,
  saveApiPasswordReset,
  saveApiProfileCache,
  setApiSession,
  setLocalApiSession,
  verifyApiPasswordReset,
} from '../composables/apiState'
import { safeRedirect } from '../router/paths'

/** Sign-in, registration, password reset and demo admin access (/login, /register, /forgot-password, /admin/login). */
const props = defineProps<{ mode: 'login' | 'register' | 'forgot' | 'admin' }>()
const store = useMarketplace()
const { pendingIntent } = store
const route = useRoute()
const router = useRouter()

const loginOpen = computed(() => props.mode === 'login')
const registerOpen = computed(() => props.mode === 'register')
const forgotOpen = computed(() => props.mode === 'forgot')
const adminOpen = computed(() => props.mode === 'admin')
const redirect = computed(() => route.query.redirect)
const root = ref<HTMLElement | null>(null)

/** Switching between auth screens replaces the entry, keeping the destination. */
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

/** "Keep browsing" returns to wherever the visitor came from, through real browser history when possible. */
function keepBrowsing() {
  if ((window.history.state as { back?: string | null } | null)?.back) router.back()
  else router.push('/')
}

function focusFirst() {
  nextTick(() => root.value?.querySelector<HTMLInputElement>('input')?.focus())
}

const blank = () => ({ name: '', studentNumber: '', college: '', department: DEPARTMENTS[0] as string, campus: CAMPUSES[0] as string, email: '', password: '' })
const login = reactive({ email: '', password: '' })
const reg = reactive(blank())
const admin = reactive({ email: ADMIN_DEMO.email, password: ADMIN_DEMO.password })
const forgotState = reactive({
  step: 'email' as 'email' | 'verify' | 'reset',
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
const liveNames = reactive({ firstName: '', lastName: '' })
let activeRequest: AbortController | undefined
onBeforeUnmount(() => activeRequest?.abort())

function prefillFromQuery() {
  const queryEmail = typeof route.query.email === 'string' ? route.query.email.trim() : ''
  if (!queryEmail) return
  if (props.mode === 'login') login.email = queryEmail
  if (props.mode === 'forgot') forgotState.email = queryEmail
}

onMounted(() => {
  prefillFromQuery()
  focusFirst()
})

function resetForgotFlow(keepEmail = '') {
  forgotState.step = 'email'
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

function useDemoAccount() {
  login.email = 'jamie.delacruz@university.edu.ph'
  login.password = DEMO_BUYER_PASSWORD
}

async function submitLogin() {
  if (submitting.value) return
  const e: Record<string, string> = {}
  if (!EMAIL_PATTERN.test(login.email.trim())) e.email = 'Enter a valid email address.'
  if (!login.password) e.password = 'Enter your password.'
  else if (!store.apiEnabled && login.password.length < 6) e.password = 'Password must be at least 6 characters.'
  errors.value = e
  formError.value = ''
  if (Object.keys(e).length) return
  if (store.apiEnabled) {
    const email = login.email.trim().toLowerCase()
    if (hasApiPasswordReset(email)) {
      const profile = await verifyApiPasswordReset(email, login.password)
      if (!profile) {
        formError.value = 'Invalid email or password.'
        return
      }
      setLocalApiSession(profile)
      login.password = ''
      showLoginPassword.value = false
      router.replace(safeRedirect(redirect.value))
      return
    }
    await submitToApi(async (options) => {
      const token = await api.login(email, login.password, options)
      const profile = await api.profile(token, options)
      if (options.signal.aborted) return
      setApiSession(token, profile)
      login.password = ''
      showLoginPassword.value = false
      router.replace(safeRedirect(redirect.value))
    })
    return
  }
  formError.value = store.login(login.email, login.password, redirect.value) ?? ''
}

async function submitRegister() {
  if (submitting.value) return
  const e: Record<string, string> = {}
  const college = isCollege(reg.college) ? reg.college : undefined
  if (store.apiEnabled) {
    if (!liveNames.firstName.trim()) e.firstName = 'First name is required.'
    if (!liveNames.lastName.trim()) e.lastName = 'Last name is required.'
  } else if (!reg.name.trim()) e.name = 'Full name is required.'
  if (!reg.studentNumber.trim()) e.studentNumber = 'Student ID is required.'
  if (!college) e.college = 'Select your college.'
  if (!EMAIL_PATTERN.test(reg.email.trim())) e.email = 'Enter a valid email address.'
  if (!reg.password) e.password = 'Enter a password.'
  else if (!store.apiEnabled && reg.password.length < 6) e.password = 'Password must be at least 6 characters.'
  errors.value = e
  formError.value = ''
  if (!college || Object.keys(e).length) return
  if (store.apiEnabled) {
    await submitToApi(async (options) => {
      const email = reg.email.trim().toLowerCase()
      await api.register({
        firstName: liveNames.firstName.trim(),
        lastName: liveNames.lastName.trim(),
        studentNumber: reg.studentNumber.trim(),
        email,
        password: reg.password,
      }, options)
      if (options.signal.aborted) return
      clearApiPasswordReset(email)
      saveApiProfileCache({
        id: `local-${email}`,
        name: `${liveNames.firstName.trim()} ${liveNames.lastName.trim()}`.trim() || email,
        email,
        studentNumber: reg.studentNumber.trim(),
      })
      saveApiCollege(email, college)
      reg.password = ''
      store.showToast('Account created. Sign in to continue.')
      switchTo('login', { email })
    })
    return
  }
  formError.value = store.register({ ...reg, college }, redirect.value) ?? ''
  if (!formError.value) Object.assign(reg, blank())
}

function submitAdmin() {
  formError.value = store.adminLogin(admin.email, admin.password, redirect.value) ?? ''
}

function forgot() {
  switchTo('forgot-password', login.email.trim() ? { email: login.email.trim() } : undefined)
}

async function submitForgotEmail() {
  if (submitting.value) return
  const email = forgotState.email.trim().toLowerCase()
  const e: Record<string, string> = {}
  if (!EMAIL_PATTERN.test(email)) e.email = 'Enter a valid email address.'
  else if (email === ADMIN_DEMO.email || email.endsWith('@campuscart.demo')) e.email = 'Admin password cannot be reset here.'
  else if (!store.apiEnabled) {
    const accountErr = store.canResetPassword(email)
    if (accountErr) e.email = accountErr
  }
  errors.value = e
  formError.value = ''
  if (Object.keys(e).length) return

  await submitToApi(async (options) => {
    const result = await api.sendPasswordResetCode(email, options)
    if (options.signal.aborted) return
    forgotState.email = email
    forgotState.challengeToken = result.challengeToken
    forgotState.expiresInMinutes = result.expiresInMinutes
    forgotState.code = ''
    forgotState.step = 'verify'
    store.showToast('Verification code sent. Check your Gmail inbox.')
    focusFirst()
  })
}

async function resendForgotCode() {
  if (submitting.value) return
  errors.value = {}
  formError.value = ''
  await submitToApi(async (options) => {
    const result = await api.sendPasswordResetCode(forgotState.email, options)
    if (options.signal.aborted) return
    forgotState.challengeToken = result.challengeToken
    forgotState.expiresInMinutes = result.expiresInMinutes
    forgotState.code = ''
    store.showToast('A new verification code was sent to your email.')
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
    await api.verifyPasswordResetCode(forgotState.email, entered, forgotState.challengeToken, options)
    if (options.signal.aborted) return
    forgotState.newPassword = ''
    forgotState.confirmPassword = ''
    showResetPassword.value = false
    showConfirmPassword.value = false
    forgotState.step = 'reset'
    focusFirst()
  })
}

async function submitForgotReset() {
  const e: Record<string, string> = {}
  if (!forgotState.newPassword) e.newPassword = 'Enter a new password.'
  else if (forgotState.newPassword.length < 6) e.newPassword = 'Password must be at least 6 characters.'
  if (!forgotState.confirmPassword) e.confirmPassword = 'Confirm your new password.'
  else if (forgotState.newPassword !== forgotState.confirmPassword) e.confirmPassword = 'Passwords do not match.'
  errors.value = e
  formError.value = ''
  if (Object.keys(e).length) return

  if (store.apiEnabled) {
    const saved = await saveApiPasswordReset(forgotState.email, forgotState.newPassword)
    if (!saved) {
      formError.value = 'Could not save the new password in this browser. Check storage settings and try again.'
      return
    }
  } else {
    const err = store.resetPassword(forgotState.email, forgotState.newPassword)
    if (err) {
      formError.value = err
      return
    }
  }

  const resetEmail = forgotState.email
  resetForgotFlow()
  store.showToast('Password updated. Sign in with your new password.')
  switchTo('login', { email: resetEmail })
}
</script>

<template>
  <div ref="root" class="auth-page">
  <section v-if="loginOpen" class="auth-card panel" aria-labelledby="auth-title">
    <div>
      <span class="eyebrow">Welcome to the community</span>
      <h1 id="auth-title">Welcome back.</h1>
      <p class="modal-desc">{{ intentHint || (store.apiEnabled ? 'Sign in to your CampusCart account.' : 'Sign in with a demo account. This is a simulated login.') }}</p>
    </div>
    <form class="form-stack" novalidate :aria-busy="submitting" @submit.prevent="submitLogin">
      <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      <label class="field">
        <span>Email (school or personal)</span>
        <input v-model="login.email" class="input" type="email" placeholder="you@university.edu.ph" required autocomplete="email" :aria-invalid="!!errors.email" :disabled="submitting" />
        <span v-if="errors.email" class="field-error">{{ errors.email }}</span>
      </label>
      <div class="field">
        <label class="field-label" for="login-password">Password</label>
        <div class="password-input">
          <input
            id="login-password"
            v-model="login.password"
            class="input"
            :type="showLoginPassword ? 'text' : 'password'"
            :minlength="store.apiEnabled ? undefined : 6"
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
      <button type="button" class="link-btn" style="align-self: flex-end" :disabled="submitting" @click="forgot">Forgot password?</button>
      <button type="submit" class="btn btn-primary btn-block" :disabled="submitting">{{ submitting ? 'Signing in…' : store.apiEnabled ? 'Sign in' : 'Sign in to demo' }}</button>
      <p v-if="slow" class="notice" role="status">CampusCart may still be starting up. Keep this page open while we wait.</p>
      <div v-if="!store.apiEnabled" class="demo-hint">
        <span>Demo buyer &amp; seller: <code>jamie.delacruz@university.edu.ph</code> / <code>{{ DEMO_BUYER_PASSWORD }}</code></span>
        <button type="button" class="link-btn" @click="useDemoAccount">Use it</button>
      </div>
      <p v-if="!store.apiEnabled" class="notice"><AppIcon name="info" :size="15" />No real authentication, verification, or emails. Please use mock details.</p>
    </form>
    <p class="modal-switch">
      New around here? <button type="button" class="link-btn" @click="switchTo('register')">Create an account</button>
    </p>
  </section>

  <section v-else-if="registerOpen" class="auth-card panel wide" aria-labelledby="auth-title">
    <div>
      <span class="eyebrow">Join the community</span>
      <h1 id="auth-title">Your campus. Your people.</h1>
      <p class="modal-desc">{{ store.apiEnabled ? 'Create your CampusCart account.' : intentHint ? intentHint.replace('Sign in', 'Create an account') : 'New accounts start as buyers. You can apply to sell any time.' }}</p>
    </div>
    <form novalidate :aria-busy="submitting" @submit.prevent="submitRegister">
      <p v-if="formError" class="form-error" role="alert" style="margin-bottom: 14px">{{ formError }}</p>
      <fieldset class="form-grid" :disabled="submitting">
        <template v-if="store.apiEnabled">
          <label class="field">
            <span>First name</span>
            <input v-model="liveNames.firstName" class="input" required autocomplete="given-name" :aria-invalid="!!errors.firstName" />
            <span v-if="errors.firstName" class="field-error">{{ errors.firstName }}</span>
          </label>
          <label class="field">
            <span>Last name</span>
            <input v-model="liveNames.lastName" class="input" required autocomplete="family-name" :aria-invalid="!!errors.lastName" />
            <span v-if="errors.lastName" class="field-error">{{ errors.lastName }}</span>
          </label>
        </template>
        <label v-else class="field span-2">
          <span>Full name</span>
          <input v-model="reg.name" class="input" type="text" required autocomplete="name" :aria-invalid="!!errors.name" />
          <span v-if="errors.name" class="field-error">{{ errors.name }}</span>
        </label>
        <label class="field">
          <span>Student ID</span>
          <input v-model="reg.studentNumber" class="input" type="text" placeholder="XXX-XXXXX" required :aria-invalid="!!errors.studentNumber" />
          <span v-if="errors.studentNumber" class="field-error">{{ errors.studentNumber }}</span>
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
        <label v-if="!store.apiEnabled" class="field">
          <span>Department</span>
          <select v-model="reg.department" class="select">
            <option v-for="d in DEPARTMENTS" :key="d">{{ d }}</option>
          </select>
        </label>
        <label v-if="!store.apiEnabled" class="field">
          <span>Campus</span>
          <select v-model="reg.campus" class="select">
            <option v-for="c in CAMPUSES" :key="c">{{ c }}</option>
          </select>
        </label>
        <label class="field span-2">
          <span>Email (school or personal)</span>
          <input v-model="reg.email" class="input" type="email" placeholder="you@gmail.com" required autocomplete="email" :aria-invalid="!!errors.email" />
          <span v-if="errors.email" class="field-error">{{ errors.email }}</span>
        </label>
        <div class="field span-2">
          <label class="field-label" for="register-password">Password</label>
          <div class="password-input">
            <input
              id="register-password"
              v-model="reg.password"
              class="input"
              :type="showRegisterPassword ? 'text' : 'password'"
              :minlength="store.apiEnabled ? undefined : 6"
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
          <span v-if="!store.apiEnabled" class="field-hint">At least 6 characters. Demo only: stored in this browser, never sent anywhere.</span>
        </div>
      </fieldset>
      <p v-if="!store.apiEnabled" class="notice" style="margin-top: 16px"><AppIcon name="info" :size="15" />No real authentication, verification, or emails. Please use mock details. New accounts are buyers; admin access isn’t available through sign-up.</p>
      <p v-if="slow" class="notice" role="status">CampusCart may still be starting up. Keep this page open while we wait.</p>
      <button type="submit" class="btn btn-primary btn-block" style="margin-top: 16px" :disabled="submitting">{{ submitting ? 'Creating account…' : store.apiEnabled ? 'Create account' : 'Create demo account' }}</button>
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
        <template v-if="forgotState.step === 'email'">Enter your account email to get a verification code.</template>
        <template v-else-if="forgotState.step === 'verify'">Enter the 6-digit verification code for <strong>{{ forgotState.email }}</strong>.</template>
        <template v-else>Choose a new password for <strong>{{ forgotState.email }}</strong>.</template>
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
        <span>Email (school or personal)</span>
        <input v-model="forgotState.email" class="input" type="email" placeholder="you@gmail.com" required autocomplete="email" :aria-invalid="!!errors.email" :disabled="submitting" />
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
        <button type="button" class="link-btn" :disabled="submitting" @click="resendForgotCode">Resend code</button>
      </div>
      <button type="submit" class="btn btn-primary btn-block" :disabled="submitting">{{ submitting ? 'Verifying…' : 'Verify code' }}</button>
    </form>

    <form v-else class="form-stack" novalidate @submit.prevent="submitForgotReset">
      <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      <div class="field">
        <label class="field-label" for="reset-new-password">New password</label>
        <div class="password-input">
          <input
            id="reset-new-password"
            v-model="forgotState.newPassword"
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
      <button type="submit" class="btn btn-primary btn-block">Save new password</button>
      <p class="notice"><AppIcon name="info" :size="15" />Your new password is saved in this browser so you can sign in right away.</p>
    </form>

    <p class="modal-switch">
      Remembered your password? <button type="button" class="link-btn" @click="switchTo('login', forgotState.email ? { email: forgotState.email } : undefined)">Sign in</button>
    </p>
  </section>

  <section v-else-if="adminOpen" class="auth-card panel" aria-labelledby="auth-title">
    <div>
      <span class="eyebrow">Separate from public sign-in</span>
      <h1 id="auth-title">Demo admin access</h1>
      <p class="modal-desc">Review seller applications, reports and listings. This entry exists only for the prototype.</p>
    </div>
    <form class="form-stack" novalidate @submit.prevent="submitAdmin">
      <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      <label class="field">
        <span>Admin email</span>
        <input v-model="admin.email" class="input" type="email" autocomplete="off" />
      </label>
      <label class="field">
        <span>Admin password</span>
        <input v-model="admin.password" class="input" type="password" autocomplete="off" />
      </label>
      <p v-if="store.currentAccount.value" class="notice notice-green"><AppIcon name="info" :size="15" />You’re signed in as {{ store.currentAccount.value.name }}. Entering the demo admin signs you out of that account.</p>
      <p class="notice"><AppIcon name="shield" :size="15" />Demo-only administrative access. Credentials are prefilled ({{ ADMIN_DEMO.email }} / {{ ADMIN_DEMO.password }}) and nothing is protected for real.</p>
      <button type="submit" class="btn btn-primary btn-block">Enter demo admin</button>
    </form>
  </section>
    <p class="auth-back"><button type="button" class="link-btn" @click="keepBrowsing"><AppIcon name="chevron-left" :size="14" />Keep browsing</button></p>
  </div>
</template>
