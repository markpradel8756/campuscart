<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import { useMarketplace } from '../composables/useMarketplace'
import { CATEGORIES, IMAGE_FALLBACK, PICKUP_LOCATIONS, STORE_TYPES, onImageError, readImageFile } from '../data/constants'
import { ApiError } from '../services/api'

const store = useMarketplace()
const { currentAccount, isGuest, isAdmin, myApplication, rejectedApplication, unsubmittedApplication, unconfirmedPendingApplication, hasApiToken } = store
const needsServerSignIn = computed(() => store.apiEnabled && !hasApiToken.value)

function normalizeSellerStatus(raw?: string | null): 'none' | 'pending' | 'approved' | 'rejected' {
  const s = (raw ?? '').trim().toLowerCase()
  if (s === 'approved' || s === 'accepted' || s === 'active' || s === 'verified') return 'approved'
  if (s === 'rejected' || s === 'declined' || s === 'denied' || s === 'not_approved' || s === 'disapproved' || s === 'refused') return 'rejected'
  if (s === 'pending' || s === 'in_review' || s === 'under_review' || s === 'submitted') return 'pending'
  return 'none'
}

const status = computed<'none' | 'pending' | 'approved' | 'rejected'>(() => {
  const accStatus = normalizeSellerStatus(currentAccount.value?.sellerStatus)
  const appStatus = normalizeSellerStatus(myApplication.value?.status)
  if (accStatus === 'approved' || appStatus === 'approved') return 'approved'
  if (accStatus === 'rejected' || appStatus === 'rejected' || Boolean(rejectedApplication.value)) return 'rejected'
  if ((accStatus === 'pending' && !unconfirmedPendingApplication.value) || appStatus === 'pending') return 'pending'
  return 'none'
})
const rejectedStoreName = computed(() => myApplication.value?.name || rejectedApplication.value?.storeName || '')
const reapplying = ref(false)
const submitting = ref(false)
const checkingStatus = ref(false)
const showForm = computed(() => status.value === 'none' || (status.value === 'rejected' && reapplying.value))

async function checkStatus(manual = false) {
  if (checkingStatus.value || isGuest.value || isAdmin.value) return
  checkingStatus.value = true
  try {
    await store.refreshAccountStatus()
    if (manual) {
      store.showToast(
        status.value === 'approved'
          ? 'Your seller application is approved! Seller tools are unlocked.'
          : status.value === 'rejected'
            ? 'Your application was rejected. You can update your details and reapply.'
            : status.value === 'pending'
              ? 'Status is still pending review.'
              : 'No active seller application found.',
      )
    }
  } finally {
    checkingStatus.value = false
  }
}

function onWindowFocus() {
  if (status.value === 'pending') void checkStatus(false)
}

onMounted(() => {
  if (!isGuest.value && !isAdmin.value) void checkStatus(false)
  window.addEventListener('focus', onWindowFocus)
})

onBeforeUnmount(() => {
  window.removeEventListener('focus', onWindowFocus)
})

const categories = CATEGORIES.filter((c) => c.name !== 'All items').map((c) => c.name)
const form = reactive({
  name: '',
  type: STORE_TYPES[0] as string,
  category: categories[0],
  location: PICKUP_LOCATIONS[0] as string,
  permit: '',
  description: '',
  image: '',
  agree: false,
})
const selectedFileName = ref('')
const uploadingImage = ref(false)
const storeImagePreview = computed(() => form.image.trim() || IMAGE_FALLBACK)
const errors = ref<Record<string, string>>({})
const submitError = ref('')

async function onStorePhotoChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  delete errors.value.image
  uploadingImage.value = true
  try {
    form.image = await readImageFile(file, 480, 0.84)
    selectedFileName.value = file.name
  } catch (error) {
    errors.value.image = error instanceof Error ? error.message : 'Could not load the selected photo.'
  } finally {
    uploadingImage.value = false
  }
}

function clearStorePhoto() {
  form.image = ''
  selectedFileName.value = ''
  delete errors.value.image
}

watch(unsubmittedApplication, (draft) => {
  if (!draft) return
  form.name = draft.name
  form.type = draft.type
  form.category = categories.find((category) => category === draft.category) ?? categories[0]
  form.location = draft.location
  form.permit = draft.permit === 'Student seller · Not required' ? '' : draft.permit
  form.description = draft.description
  form.image = draft.image ?? ''
}, { immediate: true })

function startReapply() {
  form.name = rejectedStoreName.value || form.name
  form.image = myApplication.value?.image || currentAccount.value?.storeImageUrl || form.image
  form.agree = false
  errors.value = {}
  submitError.value = ''
  reapplying.value = true
}

function cancelPendingApplication() {
  if (!window.confirm('Cancel your pending seller application? You can apply again anytime.')) return
  store.cancelApplication()
  reapplying.value = false
}

async function submit() {
  if (submitting.value || uploadingImage.value) return
  submitError.value = ''
  const e: Record<string, string> = {}
  if (form.name.trim().length < 3) e.name = 'Give your store a name (at least 3 characters).'
  if (form.description.trim().length < 10) e.description = 'Tell us a little about what you’ll sell (at least 10 characters).'
  if (form.type === 'Campus vendor' && !form.permit.trim()) e.permit = 'Campus vendors need a business permit number.'
  if (!form.agree) e.agree = 'Please agree to the campus selling guidelines.'
  errors.value = e
  if (Object.keys(e).length) return
  submitting.value = true
  try {
    await store.submitApplication(form)
    reapplying.value = false
    window.scrollTo({ top: 0, behavior: 'smooth' })
  } catch (error) {
    submitError.value = error instanceof ApiError
      ? error.message
      : 'Could not submit the application. Please try again.'
  } finally {
    submitting.value = false
  }
}

const steps = computed(() => [
  { title: 'Application submitted', text: 'We have your store details.', state: 'done' },
  {
    title: 'Admin review',
    text:
      status.value === 'pending'
        ? 'A campus admin is reviewing your application.'
        : status.value === 'rejected'
          ? 'Your application was rejected by a campus admin.'
          : 'Approved by campus admin.',
    state: status.value === 'pending' ? 'current' : status.value === 'rejected' ? 'rejected' : 'done',
  },
  {
    title: 'Seller tools unlocked',
    text:
      status.value === 'rejected'
        ? 'Update your details and apply again to unlock seller tools.'
        : 'List finds, manage stock and orders.',
    state: status.value === 'approved' ? 'done' : '',
  },
])
</script>

<template>
  <div>
    <header class="page-head">
      <span class="eyebrow">Less clutter. More possibilities.</span>
      <h1>Become a campus seller</h1>
      <p>Someone on campus needs what you don’t. Apply once, and a campus admin reviews your store.</p>
    </header>

    <div class="sell-layout">
      <div>
        <!-- Guest -->
        <section v-if="isGuest" class="panel guest-panel">
          <div class="empty-icon"><AppIcon name="store" :size="22" /></div>
          <h2 class="panel-title">Sign in to apply</h2>
          <p class="muted" style="margin: 6px 0 18px; font-size: 13px">Seller applications are linked to your CampusCart account.</p>
          <RouterLink :to="{ name: 'login', query: { redirect: '/sell' } }" class="btn btn-primary">Sign in</RouterLink>
          <RouterLink :to="{ name: 'register', query: { redirect: '/sell' } }" class="btn btn-secondary">Create an account</RouterLink>
        </section>

        <section v-else-if="isAdmin" class="panel guest-panel">
          <h2 class="panel-title">Admin account</h2>
          <p class="muted" style="margin: 6px 0 18px; font-size: 13px">Review applications from the admin workspace instead.</p>
          <button type="button" class="btn btn-primary" @click="store.navigate('vendors')">Open seller applications</button>
        </section>

        <!-- Application form -->
        <form v-else-if="showForm" class="panel panel-pad" novalidate @submit.prevent="submit">
          <h2 class="panel-title">Your store application</h2>
          <p class="muted" style="font-size: 12.5px; margin: 4px 0 18px">Applying as {{ currentAccount?.name }} · {{ currentAccount?.email }}</p>
          <p v-if="unsubmittedApplication" class="notice">Your previous application is available below as a draft.</p>
          <p v-else-if="unconfirmedPendingApplication" class="notice">
            This browser saved a pending status without an application ID. Submit the form to confirm your application with the server.
          </p>
          <p v-if="needsServerSignIn" class="form-error" role="status">
            Sign out and sign in with an account registered on the CampusCart server, such as a campus email account, to submit an application.
          </p>
          <div class="form-grid">
            <label class="field span-2">
              <span>Store name</span>
              <input v-model="form.name" class="input" type="text" placeholder="e.g. Campus Study Finds" required :aria-invalid="!!errors.name" />
              <span v-if="errors.name" class="field-error">{{ errors.name }}</span>
            </label>
            <label class="field">
              <span>Store type</span>
              <select v-model="form.type" class="select">
                <option v-for="t in STORE_TYPES" :key="t">{{ t }}</option>
              </select>
            </label>
            <label class="field">
              <span>Main category</span>
              <select v-model="form.category" class="select">
                <option v-for="c in categories" :key="c">{{ c }}</option>
              </select>
            </label>
            <label class="field">
              <span>Usual pickup spot</span>
              <select v-model="form.location" class="select">
                <option v-for="l in PICKUP_LOCATIONS" :key="l">{{ l }}</option>
              </select>
            </label>
            <label class="field">
              <span>Business permit {{ form.type === 'Campus vendor' ? '' : '(optional)' }}</span>
              <input v-model="form.permit" class="input" type="text" placeholder="BUS-2026-0000" :aria-invalid="!!errors.permit" />
              <span v-if="errors.permit" class="field-error">{{ errors.permit }}</span>
            </label>
            <label class="field span-2">
              <span>What will you sell?</span>
              <textarea v-model="form.description" class="textarea" placeholder="Pre-loved textbooks, notes, and calculators..." :aria-invalid="!!errors.description" />
              <span v-if="errors.description" class="field-error">{{ errors.description }}</span>
            </label>
            <div class="field span-2">
              <span class="field-label">Store logo / photo (optional)</span>
              <div class="image-preview-box">
                <img :src="storeImagePreview" alt="Store photo preview" @error="onImageError" />
                <div class="image-preview-meta">
                  <strong>{{ selectedFileName || (form.image ? 'Photo selected' : 'No photo selected') }}</strong>
                  <small>{{ form.image ? 'Preview of your store photo.' : 'Upload a photo from your phone or computer (JPG, PNG, WebP).' }}</small>
                  <div class="image-upload-actions">
                    <label class="file-upload-btn btn btn-secondary btn-sm">
                      <AppIcon name="image" :size="14" />
                      <span>{{ uploadingImage ? 'Processing…' : form.image ? 'Change photo' : 'Choose from device' }}</span>
                      <input type="file" accept="image/*" aria-label="Upload store photo from device" :disabled="uploadingImage" @change="onStorePhotoChange" />
                    </label>
                    <button v-if="form.image" type="button" class="btn btn-danger btn-sm" :disabled="uploadingImage" @click="clearStorePhoto">Remove</button>
                  </div>
                </div>
              </div>
              <span v-if="errors.image" class="field-error">{{ errors.image }}</span>
            </div>
            <label class="check-row span-2">
              <input v-model="form.agree" type="checkbox" :aria-invalid="!!errors.agree" />
              I’ll meet buyers in public campus spots and list items honestly.
            </label>
            <span v-if="errors.agree" class="field-error span-2">{{ errors.agree }}</span>
          </div>
          <p v-if="submitError" class="form-error" role="alert">{{ submitError }}</p>
          <div class="form-actions" style="margin-top: 18px">
            <button v-if="reapplying" type="button" class="btn btn-secondary" @click="reapplying = false">Cancel</button>
            <span v-else />
            <button type="submit" class="btn btn-primary" :disabled="submitting || needsServerSignIn">{{ submitting ? 'Submitting…' : 'Submit application' }}</button>
          </div>
        </form>

        <!-- Status -->
        <section v-else class="panel panel-pad status-card" aria-live="polite">
          <div class="status-hero">
            <span class="success-icon" :class="status">
              <AppIcon :name="status === 'approved' ? 'check-circle' : status === 'pending' ? 'clock' : 'alert'" :size="24" />
            </span>
            <div>
              <span class="badge" :class="status === 'approved' ? '' : status === 'pending' ? 'badge-yellow' : 'badge-red'">
                {{ status === 'approved' ? 'Approved' : status === 'pending' ? 'Pending review' : 'Rejected' }}
              </span>
              <h2 style="margin-top: 8px">
                {{ status === 'approved' ? 'Your store is open!' : status === 'pending' ? 'Your application is in review.' : 'Your application was rejected.' }}
              </h2>
              <p v-if="status === 'approved'">{{ currentAccount?.storeName }} is approved. Your seller tools are unlocked, and you can still shop as usual.</p>
              <p v-else-if="status === 'pending'">{{ myApplication?.name || 'Your application' }} is waiting for a campus admin. You can keep shopping while you wait.</p>
              <p v-else>
                <template v-if="rejectedStoreName">Your application for <strong>{{ rejectedStoreName }}</strong> was rejected by a campus admin. </template>
                <template v-else>Your seller application was rejected by a campus admin. </template>
                Review your store details and apply again when you’re ready.
              </p>
              <p v-if="status === 'pending' && currentAccount?.sellerApplicationId">
                Application #{{ currentAccount.sellerApplicationId }}
              </p>
            </div>
          </div>
          <ol class="steps">
            <li v-for="(s, i) in steps" :key="s.title" :class="s.state">
              <span class="step-dot">
                <AppIcon v-if="s.state === 'done'" name="check" :size="13" />
                <AppIcon v-else-if="s.state === 'rejected'" name="x" :size="13" />
                <template v-else>{{ i + 1 }}</template>
              </span>
              <span><strong>{{ s.title }}</strong><small>{{ s.text }}</small></span>
            </li>
          </ol>
          <div class="card-actions">
            <button v-if="status === 'approved'" type="button" class="btn btn-primary" @click="store.setSellerMode(true)">Go to seller dashboard</button>
            <button v-if="status === 'pending'" type="button" class="btn btn-primary" :disabled="checkingStatus" @click="checkStatus(true)">
              <AppIcon name="refresh" :size="14" /> {{ checkingStatus ? 'Checking…' : 'Check status' }}
            </button>
            <button v-if="status === 'pending'" type="button" class="btn btn-danger" @click="cancelPendingApplication">
              <AppIcon name="x" :size="14" /> Cancel application
            </button>
            <button v-if="status === 'rejected'" type="button" class="btn btn-primary" @click="startReapply">Apply again</button>
            <button type="button" class="btn btn-secondary" @click="store.navigate('marketplace')">Keep shopping</button>
          </div>
        </section>
      </div>

      <aside class="panel panel-pad">
        <h2 class="panel-title">Why sell on campus?</h2>
        <ul class="perk-list">
          <li><AppIcon name="walk" :size="15" />No shipping. Meet buyers a short walk away.</li>
          <li><AppIcon name="tag" :size="15" />₱0 platform fees for campus sellers.</li>
          <li><AppIcon name="leaf" :size="15" />Give pre-loved finds a new beginning.</li>
          <li><AppIcon name="shield" :size="15" />Every store is reviewed by a campus admin.</li>
        </ul>
      </aside>
    </div>
  </div>
</template>
