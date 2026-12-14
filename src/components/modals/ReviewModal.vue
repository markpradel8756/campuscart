<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import BaseModal from '../BaseModal.vue'
import AppIcon from '../AppIcon.vue'
import { useMarketplace } from '../../composables/useMarketplace'
import { IMAGE_FALLBACK, onImageError } from '../../data/constants'

const store = useMarketplace()
const { modal } = store
const open = computed(() => modal.name === 'review')

const rating = ref(5)
const text = ref('')
const error = ref('')
const submitting = ref(false)
const selectedProductId = ref<number | undefined>(undefined)

const liveOrder = computed(() =>
  modal.order ? store.orders.value.find((o) => o.id === modal.order!.id) ?? modal.order : null,
)
const unreviewedItems = computed(() => (liveOrder.value ? store.getUnreviewedItems(liveOrder.value) : []))
const activeItem = computed(() => {
  if (!liveOrder.value) return null
  return (
    (selectedProductId.value !== undefined
      ? liveOrder.value.items.find((i) => i.product.id === selectedProductId.value)
      : undefined) ??
    unreviewedItems.value[0] ??
    liveOrder.value.items[0] ??
    null
  )
})

function resetForm() {
  rating.value = 5
  text.value = ''
  error.value = ''
  submitting.value = false
  const preferredId = modal.product?.id
  const matchPreferred = preferredId !== undefined && unreviewedItems.value.some((i) => i.product.id === preferredId)
  selectedProductId.value = matchPreferred
    ? preferredId
    : unreviewedItems.value[0]?.product.id ?? liveOrder.value?.items[0]?.product.id
}

watch([open, () => liveOrder.value?.id, () => modal.product?.id], () => {
  resetForm()
})

function close() {
  if (submitting.value) return
  resetForm()
  store.closeModal()
}

async function submit() {
  if (submitting.value) return
  const cleanText = text.value.trim()
  if (!cleanText) {
    error.value = 'Please share a few words about your find.'
    return
  }
  if (!liveOrder.value || !activeItem.value) return
  error.value = ''
  submitting.value = true
  try {
    const ok = await store.submitReview(liveOrder.value, rating.value, cleanText, activeItem.value.product.id)
    if (ok) {
      resetForm()
      store.closeModal()
    }
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <BaseModal :open="open" title="How was your campus find?" @close="close">
    <template #header="{ titleId }">
      <span class="eyebrow">Leave a review</span>
      <h2 :id="titleId">How was your campus find?</h2>
      <p class="modal-desc">Your experience helps other students shop with confidence.</p>
    </template>
    <div v-if="liveOrder && activeItem" class="product-mini">
      <img :src="activeItem.product.image || IMAGE_FALLBACK" :alt="activeItem.product.name" @error="onImageError" />
      <div class="grow">
        <strong>{{ activeItem.product.name }}</strong>
        <small class="muted" style="display: block; font-weight: 500">Order {{ liveOrder.id }}</small>
      </div>
    </div>
    <form class="form-stack" novalidate @submit.prevent="submit">
      <label v-if="unreviewedItems.length > 1" class="field">
        <span>Item to review</span>
        <select v-model="selectedProductId" class="select" :disabled="submitting">
          <option v-for="item in unreviewedItems" :key="item.product.id" :value="item.product.id">
            {{ item.product.name }}
          </option>
        </select>
      </label>
      <fieldset class="fieldset" :disabled="submitting">
        <legend>Your rating</legend>
        <div class="star-input">
          <button
            v-for="n in 5"
            :key="n"
            type="button"
            :class="{ on: n <= rating }"
            :aria-label="`${n} star${n > 1 ? 's' : ''}`"
            :aria-pressed="n <= rating"
            @click="rating = n"
          >
            <AppIcon name="star" :size="22" />
          </button>
        </div>
      </fieldset>
      <label class="field">
        <span>Your review</span>
        <textarea
          v-model="text"
          class="textarea"
          required
          placeholder="What did you love about this find?"
          :disabled="submitting"
          :aria-invalid="!!error"
          @input="error && text.trim() && (error = '')"
        />
        <span v-if="error" class="field-error" role="alert">{{ error }}</span>
      </label>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" :disabled="submitting" @click="close">Cancel</button>
        <button type="submit" class="btn btn-primary" :disabled="submitting">
          {{ submitting ? 'Submitting…' : 'Submit review' }}
        </button>
      </div>
    </form>
  </BaseModal>
</template>
