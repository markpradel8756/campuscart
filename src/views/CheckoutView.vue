<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import BaseModal from '../components/BaseModal.vue'
import { useMarketplace } from '../composables/useMarketplace'
import { IMAGE_FALLBACK, PAYMENT_METHODS, money, onImageError } from '../data/constants'

const store = useMarketplace()
const { cart, cartSubtotal, currentAccount } = store

function defaultPickupTime() {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  d.setHours(12, 0, 0, 0)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T12:00`
}

const GCASH_MOBILE_PATTERN = /^09\d{9}$/
const GCASH_REF_PATTERN = /^[A-Za-z0-9-]{8,20}$/

const payment = ref<string>(PAYMENT_METHODS[0])
const location = ref('')
const time = ref(defaultPickupTime())
const locationError = ref('')
const timeError = ref('')
const submitting = ref(false)

const isGCash = computed(() => payment.value === 'GCash')
const gcashModalOpen = ref(false)
const gcashForm = reactive({
  mobileNumber: '',
  accountName: '',
  referenceNumber: '',
})
const gcashErrors = reactive({
  mobileNumber: '',
  accountName: '',
  referenceNumber: '',
})

function resetGCashErrors() {
  gcashErrors.mobileNumber = ''
  gcashErrors.accountName = ''
  gcashErrors.referenceNumber = ''
}

function openGCashModal() {
  resetGCashErrors()
  if (!gcashForm.accountName.trim() && currentAccount.value?.name) {
    gcashForm.accountName = currentAccount.value.name
  }
  gcashModalOpen.value = true
}

function closeGCashModal() {
  if (submitting.value) return
  gcashModalOpen.value = false
}

function onGCashMobileInput(event: Event) {
  const input = event.target as HTMLInputElement
  const digits = input.value.replace(/\D/g, '').slice(0, 11)
  gcashForm.mobileNumber = digits
  if (gcashErrors.mobileNumber && GCASH_MOBILE_PATTERN.test(digits)) {
    gcashErrors.mobileNumber = ''
  }
}

async function submit() {
  if (submitting.value) return
  locationError.value = location.value.trim() ? '' : 'Please enter where you want to meet the seller.'
  timeError.value = time.value ? '' : 'Please choose a preferred pickup time.'
  if (locationError.value || timeError.value) return

  if (isGCash.value) {
    openGCashModal()
    return
  }

  submitting.value = true
  try {
    await store.placeOrder(payment.value, location.value.trim(), time.value)
  } finally {
    submitting.value = false
  }
}

async function submitGCashPayment() {
  if (submitting.value) return
  const mobile = gcashForm.mobileNumber.replace(/\D/g, '')
  const accountName = gcashForm.accountName.trim()
  const referenceNumber = gcashForm.referenceNumber.trim().toUpperCase()

  gcashForm.mobileNumber = mobile
  gcashErrors.mobileNumber = !mobile
    ? 'GCash mobile number is required.'
    : !GCASH_MOBILE_PATTERN.test(mobile)
      ? 'Enter a valid 11-digit Philippine mobile number starting with 09 (e.g. 09171234567).'
      : ''
  gcashErrors.accountName = !accountName
    ? 'GCash account name is required.'
    : accountName.length < 2
      ? 'Enter the full name registered on your GCash account.'
      : ''
  gcashErrors.referenceNumber = !referenceNumber
    ? 'GCash reference number is required.'
    : !GCASH_REF_PATTERN.test(referenceNumber)
      ? 'Enter a valid GCash reference number (8–20 letters or numbers).'
      : ''

  if (gcashErrors.mobileNumber || gcashErrors.accountName || gcashErrors.referenceNumber) return

  submitting.value = true
  try {
    await store.placeOrder(
      `GCash · ${mobile} · Ref ${referenceNumber}`,
      location.value.trim(),
      time.value,
      { mobileNumber: mobile, accountName, referenceNumber },
    )
    gcashModalOpen.value = false
    gcashForm.mobileNumber = ''
    gcashForm.accountName = ''
    gcashForm.referenceNumber = ''
    resetGCashErrors()
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="page">
    <div class="container">
      <button type="button" class="back-link" @click="store.goBack('/cart')">
        <AppIcon name="chevron-left" :size="15" /> Back to cart
      </button>
      <header class="page-head">
        <span class="eyebrow">Checkout</span>
        <h1>A few details, then it’s yours.</h1>
      </header>

      <div v-if="!cart.length" class="empty-state">
        <div class="empty-icon"><AppIcon name="cart" :size="22" /></div>
        <h3>Your cart is waiting for a good find.</h3>
        <p>Add something to your cart to check out.</p>
        <button type="button" class="btn btn-primary" @click="store.navigate('marketplace')">Explore marketplace</button>
      </div>

      <form v-else class="two-col" novalidate @submit.prevent="submit">
        <div class="form-stack">
          <section class="panel panel-pad" aria-labelledby="review-title">
            <h2 id="review-title" class="panel-title">Review your items</h2>
            <hr class="divider" />
            <div class="checkout-items">
              <div v-for="item in cart" :key="item.product.id" class="checkout-item">
                <img :src="item.product.image || IMAGE_FALLBACK" :alt="item.product.name" @error="onImageError" />
                <div class="grow">
                  <strong>{{ item.product.name }}</strong>
                  <small>{{ item.product.store }} · Qty {{ item.qty }} · {{ money(item.product.price) }} each</small>
                </div>
                <span class="line-total">{{ money(item.qty * item.product.price) }}</span>
              </div>
            </div>
          </section>

          <section class="panel panel-pad form-stack" aria-labelledby="pay-title">
            <h2 id="pay-title" class="panel-title">Payment &amp; pickup</h2>
            <fieldset class="fieldset">
              <legend>Payment method</legend>
              <div class="option-grid">
                <label v-for="m in PAYMENT_METHODS" :key="m" class="option-card">
                  <input v-model="payment" type="radio" name="payment" :value="m" />
                  {{ m }}
                  <AppIcon :name="m.startsWith('GCash') ? 'card' : 'wallet'" :size="16" />
                </label>
              </div>
            </fieldset>
            <div class="form-grid">
              <label class="field">
                <span>Pickup location</span>
                <input
                  v-model="location"
                  class="input"
                  type="text"
                  placeholder="e.g. University Library, CCIS lobby, Student Center"
                  required
                  :aria-invalid="!!locationError"
                  aria-describedby="location-error"
                />
                <span v-if="locationError" id="location-error" class="field-error">{{ locationError }}</span>
              </label>
              <label class="field">
                <span>Preferred pickup time</span>
                <input v-model="time" class="input" type="datetime-local" required :aria-invalid="!!timeError" aria-describedby="time-error" />
                <span v-if="timeError" id="time-error" class="field-error">{{ timeError }}</span>
              </label>
            </div>
            <p class="notice" :class="{ 'notice-green': isGCash }">
              <AppIcon name="info" :size="15" />
              <template v-if="isGCash">You’ll enter your GCash mobile number, account name, and reference number in the next step before placing your order.</template>
              <template v-else>Your seller will confirm the pickup schedule after you place your order.</template>
            </p>
          </section>
        </div>

        <aside class="panel panel-pad sticky-col" aria-label="Order summary">
          <h2 class="panel-title">Order summary</h2>
          <hr class="divider" />
          <div class="summary-row"><span>Subtotal</span><strong>{{ money(cartSubtotal) }}</strong></div>
          <div class="summary-row"><span>Platform fee</span><strong>{{ money(0) }}</strong></div>
          <div class="summary-row"><span>Campus pickup</span><strong>Free</strong></div>
          <div class="summary-row"><span>Payment</span><strong>{{ payment }}</strong></div>
          <div class="summary-total"><span>Total</span><span>{{ money(cartSubtotal) }}</span></div>
          <div class="summary-actions">
            <button type="submit" class="btn btn-primary" :disabled="submitting">
              {{ submitting ? 'Placing order…' : isGCash ? 'Continue to GCash payment' : 'Place order' }}
            </button>
          </div>
          <p class="safety"><AppIcon name="shield" :size="14" />Stay on campus. Meet in a public place.</p>
        </aside>
      </form>

      <BaseModal :open="gcashModalOpen" title="GCash payment" @close="closeGCashModal">
        <template #header="{ titleId }">
          <span class="eyebrow">GCash checkout</span>
          <h2 :id="titleId">Complete your GCash payment</h2>
          <p class="modal-desc">Enter your GCash payment details below to verify and submit your order.</p>
        </template>

        <div class="gcash-summary" aria-label="Total payable amount">
          <div>
            <small>Total payable</small>
            <strong>{{ money(cartSubtotal) }}</strong>
          </div>
          <span class="gcash-pill"><AppIcon name="card" :size="14" /> GCash</span>
        </div>

        <form class="form-stack gcash-form" novalidate @submit.prevent="submitGCashPayment">
          <label class="field">
            <span>GCash mobile number</span>
            <input
              :value="gcashForm.mobileNumber"
              class="input"
              type="tel"
              inputmode="numeric"
              maxlength="11"
              autocomplete="tel-national"
              placeholder="09XXXXXXXXX"
              required
              :disabled="submitting"
              :aria-invalid="!!gcashErrors.mobileNumber"
              aria-describedby="gcash-mobile-error"
              @input="onGCashMobileInput"
            />
            <span v-if="gcashErrors.mobileNumber" id="gcash-mobile-error" class="field-error" role="alert">{{ gcashErrors.mobileNumber }}</span>
            <span v-else class="field-hint">11-digit Philippine mobile number starting with 09.</span>
          </label>

          <label class="field">
            <span>GCash account name</span>
            <input
              v-model="gcashForm.accountName"
              class="input"
              type="text"
              autocomplete="name"
              placeholder="e.g. Juan Dela Cruz"
              required
              :disabled="submitting"
              :aria-invalid="!!gcashErrors.accountName"
              aria-describedby="gcash-name-error"
            />
            <span v-if="gcashErrors.accountName" id="gcash-name-error" class="field-error" role="alert">{{ gcashErrors.accountName }}</span>
          </label>

          <label class="field">
            <span>GCash reference number</span>
            <input
              v-model="gcashForm.referenceNumber"
              class="input"
              type="text"
              maxlength="20"
              autocomplete="off"
              placeholder="e.g. 1002345678901"
              required
              :disabled="submitting"
              :aria-invalid="!!gcashErrors.referenceNumber"
              aria-describedby="gcash-ref-error"
            />
            <span v-if="gcashErrors.referenceNumber" id="gcash-ref-error" class="field-error" role="alert">{{ gcashErrors.referenceNumber }}</span>
            <span v-else class="field-hint">Enter the 8–20 character reference number from your GCash receipt.</span>
          </label>

          <div class="modal-actions">
            <button type="button" class="btn btn-secondary" :disabled="submitting" @click="closeGCashModal">Back</button>
            <button type="submit" class="btn btn-primary" :disabled="submitting">
              {{ submitting ? 'Confirming payment…' : `Confirm & pay ${money(cartSubtotal)}` }}
            </button>
          </div>
        </form>
      </BaseModal>
    </div>
  </div>
</template>
