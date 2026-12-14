<script setup lang="ts">
import { computed } from 'vue'
import type { Order, UserRole } from '../types'
import { IMAGE_FALLBACK, money, onImageError } from '../data/constants'
import AppIcon from './AppIcon.vue'
import StatusBadge from './StatusBadge.vue'
import { useMarketplace } from '../composables/useMarketplace'

const props = defineProps<{ order: Order; role: UserRole }>()
const marketplace = useMarketplace()
const emit = defineEmits<{
  cancel: [order: Order]
  confirmPickup: [order: Order]
  confirmHandover: [order: Order]
  review: [order: Order]
  confirm: [order: Order]
  ready: [order: Order]
}>()

const store = computed(() => props.order.items[0]?.product.store ?? 'Campus store')
const total = computed(() => props.order.items.reduce((sum, i) => sum + i.qty * i.product.price, 0))
const isPaid = computed(() => props.order.paymentStatus === 'Paid' || Boolean(props.order.gcash) || props.order.status === 'Completed')
const paymentStatus = computed(() =>
  props.order.gcash || (props.order.paymentStatus === 'Paid' && props.order.payment.toLowerCase().includes('gcash'))
    ? 'Paid via GCash'
    : isPaid.value
      ? 'Paid'
      : 'Payment pending',
)

const pickupTime = computed(() => {
  const d = new Date(props.order.time)
  if (Number.isNaN(d.getTime())) return props.order.time
  const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return `${date} · ${time}`
})

const sellerConfirmed = computed(() => Boolean(props.order.sellerConfirmed))
const buyerConfirmed = computed(() => Boolean(props.order.buyerConfirmed))
const unreviewedCount = computed(() => marketplace.getUnreviewedItems(props.order).length)
const orderFullyReviewed = computed(() => marketplace.isOrderFullyReviewed(props.order))

const confirmation = computed(() => {
  switch (props.order.status) {
    case 'Pending':
      return { seller: 'Waiting for seller confirmation', buyer: 'Order placed by buyer' }
    case 'Confirmed':
      return { seller: 'Confirmed by seller', buyer: 'Waiting for pickup to be ready' }
    case 'Ready for Pickup':
      return {
        seller: sellerConfirmed.value ? 'Handover confirmed by seller' : 'Ready at the pickup point',
        buyer: buyerConfirmed.value ? 'Pickup confirmed by buyer' : 'Waiting for buyer pickup confirmation',
      }
    case 'Completed':
      return {
        seller: sellerConfirmed.value ? 'Handover confirmed by seller' : 'Waiting for seller handover confirmation',
        buyer: buyerConfirmed.value ? 'Pickup confirmed by buyer' : 'Waiting for buyer pickup confirmation',
      }
    default:
      return { seller: 'Order cancelled', buyer: 'No pickup needed' }
  }
})

const isBuyer = computed(() => props.role === 'Buyer')
</script>

<template>
  <article class="order-card">
    <header class="order-head">
      <div>
        <span class="order-id">{{ order.id }}</span>
        <span class="order-store"><AppIcon name="bag" :size="13" />{{ store }}</span>
        <span v-if="!isBuyer" class="order-store"><AppIcon name="user" :size="13" />Buyer: {{ order.buyerName }}</span>
      </div>
      <StatusBadge :status="order.status" />
    </header>

    <div class="order-items">
      <div v-for="item in order.items" :key="item.product.id" class="order-item">
        <img :src="item.product.image || IMAGE_FALLBACK" :alt="item.product.name" @error="onImageError" />
        <div>
          <strong>{{ item.product.name }}</strong>
          <small>Qty {{ item.qty }} · {{ money(item.product.price) }} each</small>
        </div>
        <span class="line-total">{{ money(item.qty * item.product.price) }}</span>
      </div>
    </div>

    <div class="order-details">
      <div class="order-detail">
        <small>Pickup location</small>
        <span><AppIcon name="map-pin" :size="13" />{{ order.location }}</span>
      </div>
      <div class="order-detail">
        <small>Pickup time</small>
        <span><AppIcon name="calendar" :size="13" />{{ pickupTime }}</span>
      </div>
      <div class="order-detail">
        <small>Payment</small>
        <span><AppIcon name="card" :size="13" />{{ order.payment }}</span>
      </div>
      <div class="order-detail">
        <small>Payment status</small>
        <span><AppIcon :name="isPaid ? 'check-circle' : 'clock'" :size="13" />{{ paymentStatus }}</span>
      </div>
    </div>

    <footer class="order-foot">
      <div class="order-confirm">
        <span><b>Seller:</b> {{ confirmation.seller }}</span>
        <span><b>Buyer:</b> {{ confirmation.buyer }}</span>
      </div>
      <div class="order-actions">
        <span v-if="role === 'Admin'" class="order-total">Read-only in admin view ·</span>
        <span class="order-total">Total <strong>{{ money(total) }}</strong></span>
        <template v-if="isBuyer">
          <button v-if="order.status === 'Pending'" type="button" class="btn btn-danger btn-sm" @click="emit('cancel', order)">
            Cancel order
          </button>
          <button
            v-if="order.status === 'Ready for Pickup' || order.status === 'Completed'"
            type="button"
            class="btn btn-sm"
            :class="buyerConfirmed ? 'btn-secondary' : 'btn-primary'"
            :disabled="buyerConfirmed"
            @click="emit('confirmPickup', order)"
          >
            <AppIcon :name="buyerConfirmed ? 'check-circle' : 'check'" :size="14" />
            {{ buyerConfirmed ? 'Pickup confirmed' : 'Confirm pickup' }}
          </button>
          <button
            v-if="order.status === 'Completed' && order.items.length"
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="orderFullyReviewed"
            @click="emit('review', order)"
          >
            <AppIcon name="star" :size="14" />
            {{ orderFullyReviewed ? 'Review submitted' : unreviewedCount > 1 ? `Write a review (${unreviewedCount} items)` : 'Write a review' }}
          </button>
        </template>
        <template v-else-if="role === 'Seller'">
          <button v-if="order.status === 'Pending'" type="button" class="btn btn-primary btn-sm" @click="emit('confirm', order)">
            <AppIcon name="check" :size="14" /> Confirm order
          </button>
          <button v-if="order.status === 'Confirmed'" type="button" class="btn btn-primary btn-sm" @click="emit('ready', order)">
            <AppIcon name="package" :size="14" /> Mark ready for pickup
          </button>
          <button
            v-if="order.status === 'Ready for Pickup' || order.status === 'Completed'"
            type="button"
            class="btn btn-sm"
            :class="sellerConfirmed ? 'btn-secondary' : 'btn-primary'"
            :disabled="sellerConfirmed"
            @click="emit('confirmHandover', order)"
          >
            <AppIcon :name="sellerConfirmed ? 'check-circle' : 'check'" :size="14" />
            {{ sellerConfirmed ? 'Handover confirmed' : 'Confirm handover' }}
          </button>
        </template>
      </div>
    </footer>
  </article>
</template>
