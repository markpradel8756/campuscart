<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import { EMAIL_PATTERN, useMarketplace } from '../composables/useMarketplace'
import { ADMIN_DEMO, CAMPUSES, DEMO_BUYER_PASSWORD, DEPARTMENTS } from '../data/demoData'
import { COLLEGES, isCollege } from '../data/colleges'
import { api, ApiError } from '../services/api'
import { saveApiCollege, setApiSession } from '../composables/apiState'
import { safeRedirect } from '../router/paths'

/** Sign-in, registration and demo admin access, each at its own URL (/login, /register, /admin/login). */
const props = defineProps<{ mode: 'login' | 'register' | 'admin' }>()
const store = useMarketplace()
const { pendingIntent } = store
const route = useRoute()
const router = useRouter()

const loginOpen = computed(() => props.mode === 'login')
const registerOpen = computed(() => props.mode === 'register')
const adminOpen = computed(() => props.mode === 'admin')
const redirect = computed(() => route.query.redirect)
const root = ref<HTMLElement | null>(null)

/** Switching between sign-in and sign-up replaces the entry, keeping the destination. */
function switchTo(name: 'login' | 'register') {
  router.replace({ name, query: route.query })
}

/** "Keep browsing" returns to wherever the visitor came from, through real browser history when possible. */
function keepBrowsing() {
  if ((window.history.state as { back?: string | null } | null)?.back) router.back()
  else router.push('/')
}

function focusFirst() {
  nextTick(() => root.value?.querySelector<HTMLInputElement>('input')?.focus())
}
onMounted(focusFirst)

const blank = () => ({ name: '', studentNumber: '', college: '', department: DEPARTMENTS[0] as string, campus: CAMPUSES[0] as string, email: '', password: '' })
const login = reactive({ email: '', password: '' })
const reg = reactive(blank())
const admin = reactive({ email: ADMIN_DEMO.email, password: ADMIN_DEMO.password })
const errors = ref<Record<string, string>>({})
const formError = ref('')
const submitting = ref(false)
const slow = ref(false)
const showLoginPassword = ref(false)
const showRegisterPassword = ref(false)
const liveNames = reactive({ firstName: '', lastName: '' })
let activeRequest: AbortController | undefined
onBeforeUnmount(() => activeRequest?.abort())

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
  () => {
    focusFirst()
    errors.value = {}
    formError.value = ''
    login.password = ''
    reg.password = ''
    showLoginPassword.value = false
    showRegisterPassword.value = false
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
    await submitToApi(async (options) => {
      const token = await api.login(login.email.trim().toLowerCase(), login.password, options)
      const profile = await api.profile(token, options)
      if (options.signal.aborted) return
      setApiSession(token, profile)
      login.password = ''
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
      saveApiCollege(email, college)
      reg.password = ''
      store.showToast('Account created. Sign in to continue.')
      switchTo('login')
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
  store.showToast('Demo only: password reset emails aren’t sent in this prototype.')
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
      <button v-if="!store.apiEnabled" type="button" class="link-btn" style="align-self: flex-end" @click="forgot">Forgot password?</button>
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
