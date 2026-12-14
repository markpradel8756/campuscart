<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import BaseModal from '../BaseModal.vue'
import AppIcon from '../AppIcon.vue'
import { useMarketplace } from '../../composables/useMarketplace'
import { CATEGORIES, CONDITIONS, IMAGE_FALLBACK, onImageError, readImageFile } from '../../data/constants'

const store = useMarketplace()
const { modal, apiCategories } = store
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
  image: '',
})
const errors = ref<Record<string, string>>({})
const selectedFileName = ref('')
const uploadingImage = ref(false)
const saving = ref(false)

const previewSrc = computed(() => form.image.trim() || IMAGE_FALLBACK)

watch(open, (o) => {
  if (!o) return
  if (store.apiEnabled && !apiCategories.value.length) void store.loadCatalog(true)
  errors.value = {}
  selectedFileName.value = ''
  uploadingImage.value = false
  saving.value = false
  const p = modal.product
  const defaultCat = categoryOptions.value[0]?.name ?? 'Books'
  Object.assign(form, p
    ? { name: p.name, description: p.description ?? '', price: p.price, stock: p.stock, category: p.category || defaultCat, condition: p.condition || 'Like new', image: p.image }
    : { name: '', description: '', price: '', stock: 1, category: defaultCat, condition: 'Like new', image: '' })
})

watch(categoryOptions, (opts) => {
  if (!open.value || !opts.length) return
  if (!opts.some((c) => c.name === form.category)) {
    form.category = opts[0]!.name
  }
})

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  delete errors.value.image
  uploadingImage.value = true
  try {
    form.image = await readImageFile(file, 800, 0.82)
    selectedFileName.value = file.name
  } catch (error) {
    errors.value.image = error instanceof Error ? error.message : 'Could not load the selected photo.'
  } finally {
    uploadingImage.value = false
  }
}

function clearImage() {
  form.image = ''
  selectedFileName.value = ''
  delete errors.value.image
}

async function save() {
  if (uploadingImage.value || saving.value) return
  const e: Record<string, string> = {}
  const price = Number(form.price)
  const stock = Number(form.stock)
  if (!form.name.trim()) e.name = 'Product name is required.'
  if (form.price === '' || !Number.isFinite(price) || price < 1) e.price = 'Price must be at least ₱1.'
  if (form.stock === '' || !Number.isInteger(stock) || stock < 0) e.stock = 'Stock must be 0 or more.'
  errors.value = e
  if (Object.keys(e).length) return
  const catObj = categoryOptions.value.find((c) => c.name === form.category)
  saving.value = true
  try {
    const ok = await store.saveProduct(
      {
        name: form.name.trim(),
        description: form.description.trim(),
        price,
        stock,
        category: form.category,
        categoryId: catObj?.id,
        condition: form.condition,
        image: form.image.trim(),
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
      <div class="form-grid">
        <label class="field span-2">
          <span>Product name</span>
          <input v-model="form.name" class="input" type="text" required :aria-invalid="!!errors.name" />
          <span v-if="errors.name" class="field-error">{{ errors.name }}</span>
        </label>
        <label class="field span-2">
          <span>Description</span>
          <textarea v-model="form.description" class="textarea" placeholder="Condition, details, or pickup notes..." />
        </label>
        <label class="field">
          <span>Price (₱)</span>
          <input v-model="form.price" class="input" type="number" min="1" required inputmode="numeric" :aria-invalid="!!errors.price" />
          <span v-if="errors.price" class="field-error">{{ errors.price }}</span>
        </label>
        <label class="field">
          <span>Stock</span>
          <input v-model="form.stock" class="input" type="number" min="0" required inputmode="numeric" :aria-invalid="!!errors.stock" />
          <span v-if="errors.stock" class="field-error">{{ errors.stock }}</span>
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
          <span class="field-label">Product photo (optional)</span>
          <div class="image-preview-box">
            <img :src="previewSrc" alt="Product thumbnail preview" @error="onImageError" />
            <div class="image-preview-meta">
              <strong>{{ selectedFileName || (form.image ? 'Photo selected' : 'No photo selected') }}</strong>
              <small>{{ form.image ? 'Preview of your listing photo.' : 'Upload a photo from your phone or computer (JPG, PNG, WebP).' }}</small>
              <div class="image-upload-actions">
                <label class="file-upload-btn btn btn-secondary btn-sm">
                  <AppIcon name="image" :size="14" />
                  <span>{{ uploadingImage ? 'Processing…' : form.image ? 'Change photo' : 'Choose from device' }}</span>
                  <input type="file" accept="image/*" aria-label="Upload product photo from device" :disabled="uploadingImage" @change="onFileChange" />
                </label>
                <button v-if="form.image" type="button" class="btn btn-danger btn-sm" :disabled="uploadingImage" @click="clearImage">Remove</button>
              </div>
            </div>
          </div>
          <span v-if="errors.image" class="field-error">{{ errors.image }}</span>
        </div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" :disabled="saving" @click="store.closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary" :disabled="uploadingImage || saving">
          {{ uploadingImage ? 'Processing photo…' : saving ? 'Publishing…' : 'Save & publish' }}
        </button>
      </div>
    </form>
  </BaseModal>
</template>
