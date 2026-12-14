<script setup lang="ts">
import { computed, onMounted, ref, watch, watchEffect } from 'vue'
import { useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import CatalogFeedback from '../components/CatalogFeedback.vue'
import QuantityStepper from '../components/QuantityStepper.vue'
import { useMarketplace } from '../composables/useMarketplace'
import { IMAGE_FALLBACK, initialsOf, money, onImageError } from '../data/constants'
import { catalogStatus, loadCatalog } from '../composables/apiState'

const props = defineProps<{ id: number }>()
const store = useMarketplace()
const router = useRouter()

// Looked up from the URL, so /product/3 works on refresh and in shared links.
const found = computed(() => store.products.value.find((p) => p.id === props.id) ?? null)
onMounted(() => {
  if (store.apiEnabled && catalogStatus.value === 'idle') void loadCatalog()
  if (store.apiEnabled && store.isSignedIn.value) void store.loadBuyerData()
})
watchEffect(() => {
  if (store.apiEnabled && found.value) document.title = `${found.value.name} · CampusCart`
})

const qty = ref(1)
watch(() => props.id, () => (qty.value = 1))

const product = computed(() => found.value!)

const inCart = computed(() => store.cart.value.find((i) => i.product.id === product.value.id)?.qty ?? 0)
const soldOut = computed(() => product.value.stock < 1)
const saved = computed(() => store.savedIds.value.includes(product.value.id))
const initials = computed(() => initialsOf(product.value.store))
const productReviews = computed(() =>
  store.reviews.value.filter(
    (r) =>
      r.productId === product.value.id ||
      (r.productId === undefined && r.productName && r.productName === product.value.name) ||
      (!r.productId && !r.productName && r.store === product.value.store),
  ),
)
const reviewableOrder = computed(() =>
  store.isSignedIn.value ? store.getReviewableOrderForProduct(product.value.id) : null,
)

function writeProductReview() {
  if (!reviewableOrder.value) return
  store.openModal('review', { order: reviewableOrder.value, product: product.value })
}

function addToCart() {
  store.addToCart(product.value, qty.value)
}

function buyNow() {
  store.buyNow(product.value, qty.value)
}

function messageSeller() {
  if (product.value.storeOwnerId) {
    void router.push({
      name: 'messages',
      query: { to: String(product.value.storeOwnerId), store: product.value.store },
    })
  } else {
    store.navigate('messages')
  }
}

function report() {
  if (store.requireAuth({ type: 'report', productId: product.value.id })) store.openModal('report', { product: product.value })
}
</script>

<template>
  <div class="page">
    <div class="container">
      <button type="button" class="back-link" @click="store.goBack('/')">
        <AppIcon name="chevron-left" :size="15" /> Back to marketplace
      </button>

      <CatalogFeedback v-if="!found && store.apiEnabled && catalogStatus === 'loading'" />
      <div v-else-if="!found" class="empty-state">
        <div class="empty-icon"><AppIcon name="search" :size="22" /></div>
        <h3>This find isn’t on CampusCart anymore</h3>
        <p>It may have sold or been removed. There are plenty more on campus.</p>
        <RouterLink to="/" class="btn btn-primary">Show all products</RouterLink>
      </div>

      <div v-else class="detail-grid">
        <div class="detail-media">
          <img :src="product.image || IMAGE_FALLBACK" :alt="product.name" @error="onImageError" />
          <button
            type="button"
            class="save-btn"
            :class="{ saved }"
            :aria-pressed="saved"
            :aria-label="saved ? 'Remove from saved finds' : 'Save this find'"
            @click="store.toggleSaved(product.id)"
          >
            <AppIcon name="heart" :size="17" />
          </button>
        </div>

        <div class="detail-info">
          <span class="eyebrow">{{ product.category }}</span>
          <h1>{{ product.name }}</h1>
          <span v-if="product.condition" class="badge">{{ product.condition }}</span>
          <p class="detail-price">{{ money(product.price) }}</p>
          <p class="detail-desc">
            {{ product.description || 'A great campus find, ready for its next chapter. Well cared for and exactly as pictured. Meet safely on campus for pickup.' }}
          </p>

          <div class="seller-panel">
            <span class="avatar">{{ initials || 'CM' }}</span>
            <div>
              <strong>{{ product.store }}</strong>
              <small><AppIcon name="shield" :size="12" />Verified campus seller</small>
            </div>
            <span v-if="product.rating" class="rating"><AppIcon name="star" :size="13" />{{ product.rating }}</span>
          </div>

          <div class="detail-qty">
            <QuantityStepper v-model="qty" :max="Math.max(1, product.stock)" label="Quantity to add" />
            <span>
              {{ soldOut ? 'Currently unavailable' : `${product.stock} available` }}
              <template v-if="inCart"> · {{ inCart }} in your cart</template>
            </span>
          </div>

          <div class="detail-actions">
            <button type="button" class="btn btn-secondary" :disabled="soldOut" @click="addToCart">
              <AppIcon name="cart" :size="16" /> Add to cart
            </button>
            <button type="button" class="btn btn-primary" :disabled="soldOut" @click="buyNow">Buy now</button>
          </div>

          <div class="detail-links">
            <button type="button" class="link-btn" @click="messageSeller">
              <AppIcon name="message" :size="15" /> Message seller
            </button>
            <button type="button" class="report-link" @click="report">
              <AppIcon name="flag" :size="14" /> Report this listing
            </button>
          </div>

          <div v-if="productReviews.length || reviewableOrder" class="feedback">
            <div class="feedback-head">
              <h3>
                What students are saying
                <span v-if="productReviews.length" class="badge badge-outline">{{ productReviews.length }}</span>
              </h3>
              <button v-if="reviewableOrder" type="button" class="btn btn-secondary btn-sm" @click="writeProductReview">
                <AppIcon name="star" :size="13" /> Write a review
              </button>
            </div>
            <div v-if="productReviews.length" class="feedback-list">
              <blockquote v-for="r in productReviews" :key="r.id">
                <span class="stars" :aria-label="`${r.rating} out of 5 stars`">
                  <AppIcon v-for="n in r.rating" :key="n" name="star" :size="12" />
                </span>
                <p>“{{ r.text }}”</p>
                <cite>— {{ r.author }}<template v-if="r.orderId"> · {{ r.orderId }}</template><template v-if="r.date"> · {{ r.date }}</template></cite>
              </blockquote>
            </div>
            <p v-else class="muted" style="font-size: 12.5px">You completed an order for this item ({{ reviewableOrder?.id }}). Share your review!</p>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
