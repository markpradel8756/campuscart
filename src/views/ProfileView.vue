<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import BaseModal from '../components/BaseModal.vue'
import { EMAIL_PATTERN, useMarketplace } from '../composables/useMarketplace'
import { CAMPUSES, DEPARTMENTS, IMAGE_FALLBACK, STORE_TYPES, initialsOf, isValidImageUrl, onImageError } from '../data/constants'

const props = defineProps<{ mode: 'profile' | 'store' }>()
const store = useMarketplace()
const { currentAccount, myProducts } = store

const isStore = computed(() => props.mode === 'store')

const fromAccount = () => {
  const a = currentAccount.value
  return {
    name: isStore.value ? a?.storeName ?? '' : a?.name ?? '',
    email: a?.email ?? '',
    campus: a?.campus ?? CAMPUSES[0],
    department: a?.department ?? DEPARTMENTS[0],
    storeType: a?.storeType ?? STORE_TYPES[0],
    payments: a?.storePayments ?? 'Cash on pickup, GCash',
    image: isStore.value ? a?.storeImageUrl ?? '' : a?.avatarUrl ?? '',
    notifications: a?.notificationsOn ?? true,
  }
}

const form = reactive(fromAccount())
watch([() => props.mode, () => currentAccount.value?.id], () => Object.assign(form, fromAccount()))

const imageLoadError = ref(false)
watch(() => form.image, () => {
  imageLoadError.value = false
})
const imagePreviewSrc = computed(() => {
  const url = form.image.trim()
  if (!url || !isValidImageUrl(url) || imageLoadError.value) return IMAGE_FALLBACK
  return url
})
const savedAvatarUrl = computed(() => {
  const url = isStore.value ? currentAccount.value?.storeImageUrl : currentAccount.value?.avatarUrl
  return url && isValidImageUrl(url) ? url.trim() : ''
})

const errors = reactive({ name: '', email: '', payments: '', image: '' })
const deleteModalOpen = ref(false)
const deleteConfirmText = ref('')
const deleting = ref(false)
const canConfirmDelete = computed(() => deleteConfirmText.value.trim().toUpperCase() === 'DELETE')

function openDeleteModal() {
  deleteConfirmText.value = ''
  deleteModalOpen.value = true
}

function closeDeleteModal() {
  if (deleting.value) return
  deleteModalOpen.value = false
  deleteConfirmText.value = ''
}

async function confirmDeleteAccount() {
  if (!canConfirmDelete.value || deleting.value) return
  deleting.value = true
  try {
    await store.deleteCurrentAccount()
    deleteModalOpen.value = false
    deleteConfirmText.value = ''
  } finally {
    deleting.value = false
  }
}

const sellerLabel = computed(() => {
  switch (currentAccount.value?.sellerStatus) {
    case 'approved': return 'Approved seller'
    case 'pending': return 'Seller application pending'
    case 'rejected': return 'Seller application rejected'
    default: return 'Buyer'
  }
})

function save() {
  errors.name = form.name.trim() ? '' : 'This field is required.'
  errors.email = EMAIL_PATTERN.test(form.email.trim()) ? '' : 'Enter a valid email address.'
  errors.payments = isStore.value && !form.payments.trim() ? 'Add at least one payment method.' : ''
  errors.image = form.image.trim() && !isValidImageUrl(form.image) ? 'Enter a valid image URL starting with http:// or https://.' : ''
  if (errors.name || errors.email || errors.payments || errors.image) return
  const cleanImage = form.image.trim()
  const changes = isStore.value
    ? { storeName: form.name.trim(), storeType: form.storeType, storePayments: form.payments.trim(), storeImageUrl: cleanImage || undefined, campus: form.campus, email: form.email, notificationsOn: form.notifications }
    : { name: form.name.trim(), department: form.department, avatarUrl: cleanImage || undefined, campus: form.campus, email: form.email, notificationsOn: form.notifications }
  const error = store.updateAccount(changes)
  if (error) {
    errors.email = error
    return
  }
  store.showToast(isStore.value ? 'Store details saved.' : 'Profile saved.')
}
</script>

<template>
  <div v-if="currentAccount">
    <header class="page-head">
      <span class="eyebrow">{{ isStore ? 'My store' : 'Your account' }}</span>
      <h1>{{ isStore ? 'Your campus store' : 'Profile & settings' }}</h1>
    </header>

    <div class="profile-grid">
      <aside class="panel profile-card">
        <span class="avatar" aria-hidden="true">
          <img
            v-if="savedAvatarUrl"
            :src="savedAvatarUrl"
            :alt="isStore ? currentAccount.storeName : currentAccount.name"
            class="avatar-img"
            @error="onImageError"
          />
          <AppIcon v-else-if="isStore" name="store" :size="28" />
          <template v-else>{{ initialsOf(currentAccount.name) }}</template>
        </span>
        <h2>{{ isStore ? currentAccount.storeName : currentAccount.name }}</h2>
        <p>{{ currentAccount.email }}</p>
        <span class="badge"><AppIcon name="shield" :size="11" />{{ isStore ? 'Approved vendor' : 'Verified student' }}</span>
        <div class="profile-facts">
          <div v-if="currentAccount.studentNumber"><AppIcon name="tag" :size="15" />{{ currentAccount.studentNumber }}</div>
          <div v-if="currentAccount.college"><AppIcon name="book" :size="15" />College {{ currentAccount.college }}</div>
          <div><AppIcon name="book" :size="15" />{{ currentAccount.department }}</div>
          <div><AppIcon name="map-pin" :size="15" />{{ currentAccount.campus }}</div>
          <div v-if="isStore"><AppIcon name="box" :size="15" />{{ myProducts.length }} listing{{ myProducts.length === 1 ? '' : 's' }}</div>
          <div v-else><AppIcon name="store" :size="15" />{{ sellerLabel }}</div>
        </div>
        <button
          v-if="!isStore && currentAccount.sellerStatus !== 'approved'"
          type="button"
          class="btn btn-secondary btn-block"
          style="margin-top: 16px"
          @click="store.navigate('sell')"
        >
          {{ currentAccount.sellerStatus === 'pending' ? 'View application' : currentAccount.sellerStatus === 'rejected' ? 'Application rejected · Reapply' : 'Become a seller' }}
        </button>
      </aside>

      <form class="panel panel-pad" novalidate @submit.prevent="save">
        <div class="form-grid">
          <label class="field span-2">
            <span>{{ isStore ? 'Store name' : 'Full name' }}</span>
            <input v-model="form.name" class="input" type="text" required :aria-invalid="!!errors.name" />
            <span v-if="errors.name" class="field-error">{{ errors.name }}</span>
          </label>
          <label class="field">
            <span>Email (school or personal)</span>
            <input v-model="form.email" class="input" type="email" required :aria-invalid="!!errors.email" />
            <span v-if="errors.email" class="field-error">{{ errors.email }}</span>
          </label>
          <label class="field">
            <span>Student ID</span>
            <input class="input" type="text" :value="currentAccount.studentNumber || 'Not provided'" readonly />
          </label>
          <label class="field">
            <span>Campus</span>
            <select v-model="form.campus" class="select">
              <option v-for="c in CAMPUSES" :key="c">{{ c }}</option>
            </select>
          </label>
          <label v-if="!isStore" class="field">
            <span>Department</span>
            <select v-model="form.department" class="select">
              <option v-for="d in DEPARTMENTS" :key="d">{{ d }}</option>
            </select>
          </label>
          <label v-else class="field">
            <span>Store type</span>
            <select v-model="form.storeType" class="select">
              <option v-for="t in STORE_TYPES" :key="t">{{ t }}</option>
            </select>
          </label>
          <label v-if="isStore" class="field span-2">
            <span>Accepted payment methods</span>
            <input v-model="form.payments" class="input" type="text" :aria-invalid="!!errors.payments" />
            <span v-if="errors.payments" class="field-error">{{ errors.payments }}</span>
          </label>
          <div class="field span-2">
            <label class="field">
              <span>{{ isStore ? 'Store logo URL (optional)' : 'Profile photo URL (optional)' }}</span>
              <div class="url-input-row">
                <input
                  v-model="form.image"
                  class="input"
                  type="url"
                  inputmode="url"
                  placeholder="https://example.com/photo.jpg"
                  :aria-invalid="!!errors.image"
                />
                <button v-if="form.image" type="button" class="btn btn-secondary btn-sm" @click="form.image = ''">Clear</button>
              </div>
              <span v-if="errors.image" class="field-error">{{ errors.image }}</span>
            </label>
            <div class="image-preview-box">
              <img :src="imagePreviewSrc" :alt="isStore ? 'Store logo preview' : 'Profile photo preview'" @error="imageLoadError = true" />
              <div class="image-preview-meta">
                <strong>{{ form.image.trim() ? (imageLoadError ? 'Fallback placeholder shown' : 'Live image preview') : 'No image URL entered' }}</strong>
                <small>
                  <template v-if="form.image.trim() && !isValidImageUrl(form.image)">Enter a direct URL starting with http:// or https://.</template>
                  <template v-else-if="imageLoadError">Could not load this image link. Showing the fallback placeholder instead.</template>
                  <template v-else-if="form.image.trim()">This image will be displayed on your {{ isStore ? 'store' : 'profile' }}.</template>
                  <template v-else>Paste a direct image link (JPG, PNG, or WebP) to preview it here.</template>
                </small>
              </div>
            </div>
          </div>
          <label class="check-row span-2">
            <input v-model="form.notifications" type="checkbox" />
            Email and pickup notifications
          </label>
        </div>

        <div class="form-actions">
          <button type="button" class="btn btn-secondary" @click="store.logout()">
            <AppIcon name="logout" :size="15" /> Sign out
          </button>
          <button type="submit" class="btn btn-primary">Save changes</button>
        </div>
      </form>
    </div>

    <section class="panel panel-pad danger-zone" aria-labelledby="danger-zone-title">
      <div>
        <span class="eyebrow danger-eyebrow">Danger zone</span>
        <h2 id="danger-zone-title" class="panel-title">Delete account</h2>
        <p class="danger-desc">
          Permanently remove your CampusCart account ({{ currentAccount.email }}), cart, saved finds, messages<template v-if="currentAccount.storeName || currentAccount.sellerStatus === 'approved'">, and your campus store listings</template>. This action cannot be undone.
        </p>
      </div>
      <button type="button" class="btn btn-danger" @click="openDeleteModal">
        <AppIcon name="trash" :size="15" /> Delete my account
      </button>
    </section>

    <BaseModal :open="deleteModalOpen" title="Delete your account?" @close="closeDeleteModal">
      <template #header="{ titleId }">
        <span class="eyebrow danger-eyebrow">Permanent action</span>
        <h2 :id="titleId">Delete your account?</h2>
        <p class="modal-desc">
          This will permanently delete <strong>{{ currentAccount.email }}</strong>
          <template v-if="currentAccount.storeName"> and store <strong>{{ currentAccount.storeName }}</strong></template>, along with your saved items, cart, messages, notifications, and listings.
        </p>
      </template>
      <form class="form-stack" @submit.prevent="confirmDeleteAccount">
        <label class="field">
          <span>Type <strong>DELETE</strong> to confirm</span>
          <input
            v-model="deleteConfirmText"
            class="input"
            type="text"
            placeholder="DELETE"
            autocomplete="off"
            :disabled="deleting"
          />
        </label>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" :disabled="deleting" @click="closeDeleteModal">Cancel</button>
          <button type="submit" class="btn btn-danger" :disabled="!canConfirmDelete || deleting">
            <AppIcon name="trash" :size="15" /> {{ deleting ? 'Deleting account…' : 'Permanently delete' }}
          </button>
        </div>
      </form>
    </BaseModal>
  </div>
</template>
