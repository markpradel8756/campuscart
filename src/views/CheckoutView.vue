<script setup lang="ts">
import { ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import { useMarketplace } from '../composables/useMarketplace'
import { PAYMENT_METHODS, money } from '../data/constants'

const store = useMarketplace()
const { cart, cartSubtotal } = store

function defaultPickupTime() {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  d.setHours(12, 0, 0, 0)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T12:00`
}

const payment = ref<string>(PAYMENT_METHODS[0])
const location = ref('')
const time = ref(defaultPickupTime())
const locationError = ref('')
const timeError = ref('')
const submitting = ref(false)

async function submit() {
  if (submitting.value) return
  locationError.value = location.value.trim() ? '' : 'Please enter where you want to meet the seller.'
  timeError.value = time.value ? '' : 'Please choose a preferred pickup time.'
  if (locationError.value || timeError.value) return
  submitting.value = true
  try {
    await store.placeOrder(payment.value, location.value.trim(), time.value)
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
                <img v-if="item.product.image" :src="item.product.image" :alt="item.product.name" />
                <span v-else class="vendor-logo" style="width: 48px; height: 48px"><AppIcon name="box" :size="18" /></span>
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
            <p class="notice"><AppIcon name="info" :size="15" />Your seller will confirm the pickup schedule after you place your order.</p>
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
            <button type="submit" class="btn btn-primary" :disabled="submitting">{{ submitting ? 'Placing order…' : 'Place order' }}</button>
          </div>
          <p class="safety"><AppIcon name="shield" :size="14" />Stay on campus. Meet in a public place.</p>
        </aside>
      </form>
    </div>
  </div>
</template>
