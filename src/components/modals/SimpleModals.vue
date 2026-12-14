<script setup lang="ts">
import { computed, ref } from 'vue'
import BaseModal from '../BaseModal.vue'
import AppIcon from '../AppIcon.vue'
import { useMarketplace } from '../../composables/useMarketplace'
import { IMAGE_FALLBACK, money, onImageError } from '../../data/constants'

const store = useMarketplace()
const { modal } = store

const isApprove = computed(() => modal.vendorAction === 'approve')
const isSellerHandover = computed(() => modal.orderAction === 'seller-handover')
const confirmingOrder = ref(false)

const orderConfirmTotal = computed(() =>
  modal.order ? modal.order.items.reduce((sum, item) => sum + item.qty * item.product.price, 0) : 0,
)
const orderConfirmFirst = computed(() => modal.order?.items[0]?.product ?? null)

function confirmVendor() {
  const v = modal.vendor
  store.closeModal()
  if (v) store.decideApplication(v, isApprove.value ? 'Approved' : 'Rejected')
}

async function confirmOrderAction() {
  const o = modal.order
  if (!o || confirmingOrder.value) return
  confirmingOrder.value = true
  try {
    await store.confirmOrder(o, isSellerHandover.value ? 'seller' : 'buyer')
    store.closeModal()
  } finally {
    confirmingOrder.value = false
  }
}

function closeOrderConfirm() {
  if (confirmingOrder.value) return
  store.closeModal()
}

function viewOrders() {
  store.closeModal()
  store.navigate('orders')
}
</script>

<template>
  <BaseModal :open="modal.name === 'campus'" title="Your campus community" center @close="store.closeModal()">
    <template #header="{ titleId }">
      <div class="success-icon"><AppIcon name="map-pin" :size="26" /></div>
      <h2 :id="titleId">Your campus community</h2>
    </template>
    <p class="modal-desc">Currently browsing Main Campus.</p>
    <button type="button" class="btn btn-primary btn-block" @click="store.closeModal()">Stay on Main Campus</button>
  </BaseModal>

  <BaseModal
    :open="modal.name === 'vendor-confirm'"
    :title="isApprove ? 'Approve this vendor?' : 'Reject this application?'"
    @close="store.closeModal()"
  >
    <template #header="{ titleId }">
      <span class="eyebrow">Vendor approvals</span>
      <h2 :id="titleId">{{ isApprove ? 'Approve this vendor?' : 'Reject this application?' }}</h2>
    </template>
    <div v-if="modal.vendor" class="product-mini">
      <span class="vendor-logo" style="width: 40px; height: 40px"><AppIcon name="store" :size="18" /></span>
      {{ modal.vendor.name }} · {{ modal.vendor.permit }}
    </div>
    <p class="modal-desc">
      {{ isApprove ? 'Approving this application unlocks seller tools for the applicant.' : 'The applicant will be notified that their application was not approved.' }}
    </p>
    <div class="modal-actions">
      <button type="button" class="btn btn-secondary" @click="store.closeModal()">Cancel</button>
      <button type="button" class="btn" :class="isApprove ? 'btn-primary' : 'btn-danger'" @click="confirmVendor">
        {{ isApprove ? 'Approve vendor' : 'Reject application' }}
      </button>
    </div>
  </BaseModal>

  <BaseModal
    :open="modal.name === 'order-confirm'"
    :title="isSellerHandover ? 'Confirm order handover?' : 'Confirm order pickup?'"
    @close="closeOrderConfirm"
  >
    <template #header="{ titleId }">
      <span class="eyebrow">{{ isSellerHandover ? 'Seller confirmation' : 'Buyer confirmation' }}</span>
      <h2 :id="titleId">{{ isSellerHandover ? 'Confirm order handover?' : 'Confirm order pickup?' }}</h2>
    </template>
    <div v-if="modal.order && orderConfirmFirst" class="product-mini">
      <img :src="orderConfirmFirst.image || IMAGE_FALLBACK" :alt="orderConfirmFirst.name" @error="onImageError" />
      <div class="grow">
        <strong>{{ orderConfirmFirst.name }}<template v-if="modal.order.items.length > 1"> +{{ modal.order.items.length - 1 }} more</template></strong>
        <small class="muted" style="display: block; font-weight: 500">
          {{ modal.order.id }} · {{ isSellerHandover ? `Buyer: ${modal.order.buyerName}` : orderConfirmFirst.store }}
        </small>
      </div>
    </div>
    <div v-if="modal.order" class="order-confirm-summary">
      <div><span>Pickup spot</span><strong>{{ modal.order.location }}</strong></div>
      <div><span>Payment</span><strong>{{ modal.order.payment }}</strong></div>
      <div><span>Total</span><strong>{{ money(orderConfirmTotal) }}</strong></div>
    </div>
    <p class="modal-desc" style="margin-top: 14px">
      <template v-if="isSellerHandover">
        Confirm that you’ve handed over this order to the buyer. This updates the order status across both your store and the buyer’s view.
      </template>
      <template v-else>
        Confirm that you’ve received this order from the seller. This updates the order status across both your orders and the seller’s store.
      </template>
    </p>
    <div class="modal-actions">
      <button type="button" class="btn btn-secondary" :disabled="confirmingOrder" @click="closeOrderConfirm">Cancel</button>
      <button type="button" class="btn btn-primary" :disabled="confirmingOrder" @click="confirmOrderAction">
        <AppIcon name="check" :size="15" />
        {{ confirmingOrder ? 'Confirming…' : isSellerHandover ? 'Confirm handover' : 'Confirm pickup' }}
      </button>
    </div>
  </BaseModal>

  <BaseModal :open="modal.name === 'order-success'" title="You’re all set!" center @close="store.closeModal()">
    <template #header="{ titleId }">
      <div class="success-icon"><AppIcon name="check-circle" :size="30" /></div>
      <span class="eyebrow">{{ modal.order?.gcash ? 'GCash payment confirmed' : 'A good find is on its way' }}</span>
      <h2 :id="titleId">You’re all set!</h2>
    </template>
    <p class="modal-desc">
      <template v-if="modal.order?.gcash">
        Your GCash payment has been recorded and your order is placed. Your seller will confirm your campus pickup soon.
      </template>
      <template v-else>
        Your order has been placed. Your seller will confirm your campus pickup soon.
      </template>
    </p>
    <div v-if="modal.order?.gcash" class="gcash-receipt">
      <div><span>Account</span><strong>{{ modal.order.gcash.accountName }}</strong></div>
      <div><span>GCash number</span><strong>{{ modal.order.gcash.mobileNumber }}</strong></div>
      <div v-if="modal.order.gcash.referenceNumber"><span>Reference #</span><strong>{{ modal.order.gcash.referenceNumber }}</strong></div>
    </div>
    <button type="button" class="btn btn-primary btn-block" style="margin-top: 18px" @click="viewOrders">View my orders</button>
  </BaseModal>
</template>
