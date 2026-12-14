<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import BaseModal from '../BaseModal.vue'
import AppIcon from '../AppIcon.vue'
import { useMarketplace } from '../../composables/useMarketplace'
import {
  CATEGORIES,
  CONDITIONS,
  IMAGE_FALLBACK,
  MAX_PRODUCT_IMAGES,
  isValidImageUrl,
  onImageError,
  productImagesOf,
  readImageFile,
} from '../../data/constants'
import { checkProductSafety, type ModerationResult } from '../../data/moderation'

const store = useMarketplace()
const { modal, apiCategories, isCurrentSellerSuspended, currentSellerSuspension } = store
const open = computed(() => modal.name === 'product-editor')
const editing = computed(() => modal.product)

const categoryOptions = computed(() =>
  apiCategories.value.length
    ? apiCategories.value
    : CATEGORIES.filter((c) => c.name !== 'All items').map((c, i) => ({ id: i + 1, name: c.name })),
)

const form = reactive({
  name: '',
  description: '',
  price: 1 as number | string,
  stock: 1 as number | string,
  category: '',
  condition: 'Like new',
  images: [] as string[],
})
const urlInput = ref('')
const errors = ref<Record<string, string>>({})
const safetyAlert = ref<ModerationResult | null>(null)
const uploadingImage = ref(false)
const saving = ref(false)

const remainingSlots = computed(() => Math.max(0, MAX_PRODUCT_IMAGES - form.images.length))

watch(open, (o) => {
  if (!o) return
  if (store.apiEnabled && !apiCategories.value.length) void store.loadCatalog(true)
  errors.value = {}
  safetyAlert.value = null
  urlInput.value = ''
  uploadingImage.value = false
  saving.value = false
  const p = modal.product
  const defaultCat = categoryOptions.value[0]?.name ?? 'Books'
  Object.assign(
    form,
    p
      ? {
          name: p.name,
          description: p.description ?? '',
          price: p.price,
          stock: Number.isFinite(p.stock) ? Math.max(0, Math.floor(p.stock)) : 0,
          category: p.category || defaultCat,
          condition: p.condition || 'Like new',
          images: productImagesOf(p),
        }
      : {
          name: '',
          description: '',
          price: '',
          stock: 1,
          category: defaultCat,
          condition: 'Like new',
          images: [],
        },
  )
})

watch(categoryOptions, (opts) => {
  if (!open.value || !opts.length) return
  if (!opts.some((c) => c.name === form.category)) {
    form.category = opts[0]!.name
  }
})

function clearImageError() {
  if (errors.value.image) {
    const next = { ...errors.value }
    delete next.image
    errors.value = next
  }
}

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const files = input.files ? Array.from(input.files) : []
  input.value = ''
  if (!files.length) return
  clearImageError()

  if (remainingSlots.value <= 0) {
    errors.value = { ...errors.value, image: `You can add up to ${MAX_PRODUCT_IMAGES} photos per listing.` }
    return
  }

  const batch = files.slice(0, remainingSlots.value)
  const skipped = files.length - batch.length
  uploadingImage.value = true
  const failedMessages: string[] = []
  try {
    for (const file of batch) {
      try {
        const dataUrl = await readImageFile(file, 720, 0.78, 95_000)
        if (!form.images.includes(dataUrl) && form.images.length < MAX_PRODUCT_IMAGES) {
          form.images.push(dataUrl)
        }
      } catch (error) {
        failedMessages.push(error instanceof Error ? error.message : `Could not load ${file.name}.`)
      }
    }
    if (failedMessages.length) {
      errors.value = { ...errors.value, image: failedMessages[0]! }
    } else if (skipped > 0) {
      errors.value = {
        ...errors.value,
        image: `Maximum of ${MAX_PRODUCT_IMAGES} photos reached (${skipped} extra file${skipped === 1 ? '' : 's'} skipped).`,
      }
    }
  } finally {
    uploadingImage.value = false
  }
}

function addImageUrl() {
  clearImageError()
  const raw = urlInput.value.trim()
  if (!raw) {
    errors.value = { ...errors.value, image: 'Paste an image URL (starting with http:// or https://) first.' }
    return
  }
  if (remainingSlots.value <= 0) {
    errors.value = { ...errors.value, image: `You can add up to ${MAX_PRODUCT_IMAGES} photos per listing.` }
    return
  }
  if (!isValidImageUrl(raw)) {
    errors.value = { ...errors.value, image: 'Enter a valid image URL starting with http:// or https://.' }
    return
  }
  if (form.images.includes(raw)) {
    errors.value = { ...errors.value, image: 'That photo URL is already added.' }
    return
  }
  form.images.push(raw)
  urlInput.value = ''
}

function setAsCover(index: number) {
  if (index <= 0 || index >= form.images.length) return
  const [picked] = form.images.splice(index, 1)
  if (picked) form.images.unshift(picked)
}

function removePhoto(index: number) {
  if (index < 0 || index >= form.images.length) return
  form.images.splice(index, 1)
  clearImageError()
}

function clearAllPhotos() {
  form.images.splice(0)
  urlInput.value = ''
  clearImageError()
}

function clearSafetyAlert() {
  if (safetyAlert.value) safetyAlert.value = null
}

async function save() {
  if (uploadingImage.value || saving.value) return
  if (isCurrentSellerSuspended.value) {
    store.showToast('Your selling privileges are currently suspended due to a safety policy violation.')
    return
  }
  const e: Record<string, string> = {}
  const rawPrice = String(form.price).trim()
  const rawStock = String(form.stock).trim()
  const price = rawPrice === '' ? NaN : Number(rawPrice)
  const stock = rawStock === '' ? NaN : Number(rawStock)
  if (!form.name.trim()) e.name = 'Product name is required.'
  if (rawPrice === '' || !Number.isFinite(price) || price < 1) e.price = 'Price must be at least ₱1.'
  if (rawStock === '' || !Number.isInteger(stock) || stock < 0) e.stock = 'Stock must be a whole number (0 or more).'

  // If the seller typed a valid URL and hit Save without clicking "Add URL", include it automatically.
  const pendingUrl = urlInput.value.trim()
  if (pendingUrl) {
    if (!isValidImageUrl(pendingUrl)) {
      e.image = 'Enter a valid image URL starting with http:// or https://.'
    } else if (!form.images.includes(pendingUrl) && form.images.length < MAX_PRODUCT_IMAGES) {
      form.images.push(pendingUrl)
      urlInput.value = ''
    }
  }

  errors.value = e
  if (Object.keys(e).length) return

  const moderation = checkProductSafety({
    name: form.name.trim(),
    description: form.description.trim(),
    category: form.category,
    condition: form.condition,
  })
  if (moderation.blocked) {
    safetyAlert.value = moderation
    store.logSafetyViolation(
      {
        action: editing.value ? 'edit' : 'create',
        productId: editing.value?.id,
        name: form.name.trim(),
        description: form.description.trim(),
        category: form.category,
        condition: form.condition,
        price,
        stock,
      },
      moderation,
    )
    store.showToast('Listing blocked: violates CampusCart safety rules. This attempt has been reported to admins.')
    return
  }

  safetyAlert.value = null
  const catObj = categoryOptions.value.find((c) => c.name === form.category)
  saving.value = true
  try {
    const cleanImages = [...form.images]
    const ok = await store.saveProduct(
      {
        name: form.name.trim(),
        description: form.description.trim(),
        price,
        stock,
        category: form.category,
        categoryId: catObj?.id,
        condition: form.condition,
        image: cleanImages[0] ?? '',
        images: cleanImages.length ? cleanImages : undefined,
      },
      editing.value,
    )
    if (ok) store.closeModal()
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <BaseModal :open="open" :title="editing ? 'Edit your find.' : 'List a campus find.'" wide @close="store.closeModal()">
    <template #header="{ titleId }">
      <span class="eyebrow">{{ editing ? 'Update listing' : 'New listing' }}</span>
      <h2 :id="titleId">{{ editing ? 'Edit your find.' : 'List a campus find.' }}</h2>
    </template>
    <form novalidate @submit.prevent="save">
      <div v-if="isCurrentSellerSuspended" class="safety-warning-box" role="alert">
        <div class="safety-warning-head">
          <AppIcon name="alert" :size="18" />
          <strong>Selling privileges suspended</strong>
        </div>
        <p>
          {{ currentSellerSuspension?.reason || 'Your account has been suspended from creating or editing listings due to a campus safety policy violation.' }}
          Please contact a CampusCart administrator to request a review.
        </p>
      </div>

      <div v-else-if="safetyAlert" class="safety-warning-box" role="alert">
        <div class="safety-warning-head">
          <AppIcon name="alert" :size="18" />
          <strong>Listing blocked — Safety policy violation</strong>
        </div>
        <p>
          This listing violates CampusCart safety rules (prohibited items such as drugs, alcohol, tobacco/vapes, weapons, or dangerous goods are not allowed) and cannot be saved or published.
        </p>
        <div class="safety-chips">
          <span v-for="cat in safetyAlert.categories" :key="cat" class="badge badge-red">{{ cat }}</span>
          <span v-for="kw in safetyAlert.matchedKeywords" :key="kw" class="keyword-chip">{{ kw }}</span>
        </div>
        <small>This attempt has been automatically logged to CampusCart administrators for safety review.</small>
      </div>

      <div class="form-grid">
        <label class="field span-2">
          <span>Product name</span>
          <input
            v-model="form.name"
            class="input"
            type="text"
            required
            :disabled="isCurrentSellerSuspended"
            :aria-invalid="!!errors.name || !!safetyAlert"
            @input="clearSafetyAlert(); errors.name && delete errors.name"
          />
          <span v-if="errors.name" class="field-error">{{ errors.name }}</span>
        </label>
        <label class="field span-2">
          <span>Description</span>
          <textarea
            v-model="form.description"
            class="textarea"
            placeholder="Condition, details, or pickup notes..."
            :disabled="isCurrentSellerSuspended"
            :aria-invalid="!!safetyAlert"
            @input="clearSafetyAlert"
          />
        </label>
        <label class="field">
          <span>Price (₱)</span>
          <input v-model="form.price" class="input" type="number" min="1" required inputmode="numeric" :aria-invalid="!!errors.price" />
          <span v-if="errors.price" class="field-error">{{ errors.price }}</span>
        </label>
        <label class="field">
          <span>Stock</span>
          <input
            v-model="form.stock"
            class="input"
            type="number"
            min="0"
            step="1"
            required
            inputmode="numeric"
            :aria-invalid="!!errors.stock"
            @input="errors.stock && delete errors.stock"
          />
          <span v-if="errors.stock" class="field-error" role="alert">{{ errors.stock }}</span>
        </label>
        <label class="field">
          <span>Category</span>
          <select v-model="form.category" class="select">
            <option v-for="c in categoryOptions" :key="c.id" :value="c.name">{{ c.name }}</option>
          </select>
        </label>
        <label class="field">
          <span>Condition</span>
          <select v-model="form.condition" class="select">
            <option v-for="c in CONDITIONS" :key="c">{{ c }}</option>
          </select>
        </label>
        <div class="field span-2">
          <div class="photo-field-head">
            <span class="field-label">Product photos (optional)</span>
            <span class="photo-counter">{{ form.images.length }} / {{ MAX_PRODUCT_IMAGES }}</span>
          </div>
          <div class="photo-uploader">
            <div class="photo-upload-controls">
              <label
                class="file-upload-btn btn btn-secondary btn-sm"
                :class="{ disabled: uploadingImage || remainingSlots === 0 }"
              >
                <AppIcon name="image" :size="14" />
                <span>{{ uploadingImage ? 'Compressing photos…' : 'Upload from device' }}</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  aria-label="Upload product photos from device"
                  :disabled="uploadingImage || remainingSlots === 0"
                  @change="onFileChange"
                />
              </label>
              <button
                v-if="form.images.length"
                type="button"
                class="btn btn-danger btn-sm"
                :disabled="uploadingImage"
                @click="clearAllPhotos"
              >
                Remove all
              </button>
            </div>

            <div class="photo-url-row">
              <input
                v-model="urlInput"
                class="input"
                type="url"
                inputmode="url"
                placeholder="Or paste an image URL (https://...)"
                aria-label="Paste product image URL"
                :disabled="uploadingImage || remainingSlots === 0"
                @input="clearImageError"
                @keydown.enter.prevent="addImageUrl"
              />
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="uploadingImage || remainingSlots === 0"
                @click="addImageUrl"
              >
                <AppIcon name="plus" :size="14" /> Add URL
              </button>
            </div>

            <small class="photo-hint">
              Add up to {{ MAX_PRODUCT_IMAGES }} photos from your phone/PC or via image URLs. Phone photos are automatically resized for fast loading.
            </small>

            <div v-if="form.images.length" class="photo-grid">
              <div v-for="(src, idx) in form.images" :key="`${idx}-${src.slice(0, 48)}`" class="photo-tile">
                <img :src="src || IMAGE_FALLBACK" :alt="`Product photo ${idx + 1}`" @error="onImageError" />
                <span v-if="idx === 0" class="photo-cover-badge">Cover</span>
                <div class="photo-tile-actions">
                  <button
                    v-if="idx > 0"
                    type="button"
                    class="photo-tile-btn"
                    title="Set as cover photo"
                    aria-label="Set as cover photo"
                    @click="setAsCover(idx)"
                  >
                    <AppIcon name="star" :size="12" />
                  </button>
                  <button
                    type="button"
                    class="photo-tile-btn danger"
                    title="Remove photo"
                    aria-label="Remove photo"
                    @click="removePhoto(idx)"
                  >
                    <AppIcon name="x" :size="12" />
                  </button>
                </div>
              </div>
            </div>
          </div>
          <span v-if="errors.image" class="field-error" role="alert">{{ errors.image }}</span>
        </div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" :disabled="saving" @click="store.closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary" :disabled="uploadingImage || saving || isCurrentSellerSuspended">
          {{ isCurrentSellerSuspended ? 'Account suspended' : uploadingImage ? 'Compressing photos…' : saving ? 'Publishing…' : 'Save & publish' }}
        </button>
      </div>
    </form>
  </BaseModal>
</template>
