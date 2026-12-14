<script setup lang="ts">
import { computed, onMounted, ref, watch, watchEffect } from 'vue'
import { useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import CatalogFeedback from '../components/CatalogFeedback.vue'
import QuantityStepper from '../components/QuantityStepper.vue'
import { useMarketplace } from '../composables/useMarketplace'
import { IMAGE_FALLBACK, initialsOf, money, onImageError, productImagesOf } from '../data/constants'
import { catalogStatus, loadCatalog } from '../composables/apiState'

const props = defineProps<{ id: number }>()
const store = useMarketplace()
const router = useRouter()

// Looked up from the URL, so /product/3 works on refresh and in shared links.
const found = computed(() => store.products.value.find((p) => p.id === props.id) ?? null)
onMounted(() => {
  if (store.apiEnabled && catalogStatus.value === 'idle') void loadCatalog()
})
watchEffect(() => {
  if (store.apiEnabled && found.value) document.title = `${found.value.name} · CampusCart`
})

const INITIAL_REVIEWS = 3
const qty = ref(1)
const selectedStar = ref<number | null>(null)
const visibleReviewCount = ref(INITIAL_REVIEWS)
const activeImageIndex = ref(0)
let touchStartX = 0

watch(() => props.id, () => {
  qty.value = 1
  selectedStar.value = null
  visibleReviewCount.value = INITIAL_REVIEWS
  activeImageIndex.value = 0
})
watch(selectedStar, () => {
  visibleReviewCount.value = INITIAL_REVIEWS
})

const product = computed(() => found.value!)
const galleryImages = computed(() => {
  const imgs = productImagesOf(found.value)
  return imgs.length ? imgs : [IMAGE_FALLBACK]
})
watch(
  () => galleryImages.value.length,
  (len) => {
    if (activeImageIndex.value >= len) activeImageIndex.value = 0
  },
)
const activeImage = computed(() => galleryImages.value[activeImageIndex.value] ?? IMAGE_FALLBACK)

function prevImage() {
  const len = galleryImages.value.length
  if (len <= 1) return
  activeImageIndex.value = (activeImageIndex.value - 1 + len) % len
}

function nextImage() {
  const len = galleryImages.value.length
  if (len <= 1) return
  activeImageIndex.value = (activeImageIndex.value + 1) % len
}

function onGalleryKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    prevImage()
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    nextImage()
  }
}

function onGalleryTouchStart(event: TouchEvent) {
  touchStartX = event.touches[0]?.clientX ?? 0
}

function onGalleryTouchEnd(event: TouchEvent) {
  if (galleryImages.value.length <= 1) return
  const endX = event.changedTouches[0]?.clientX ?? touchStartX
  const delta = endX - touchStartX
  if (Math.abs(delta) < 36) return
  if (delta < 0) nextImage()
  else prevImage()
}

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
const averageRating = computed(() => {
  const list = productReviews.value
  if (!list.length) return product.value.rating || '0.0'
  const avg = list.reduce((sum, r) => sum + r.rating, 0) / list.length
  return avg.toFixed(1)
})
const roundedAverageStars = computed(() => Math.round(Number(averageRating.value) || 0))
const starBreakdown = computed(() => {
  const total = productReviews.value.length
  return [5, 4, 3, 2, 1].map((star) => {
    const count = productReviews.value.filter((r) => r.rating === star).length
    const percent = total ? Math.round((count / total) * 100) : 0
    return { star, count, percent }
  })
})
const filteredReviews = computed(() =>
  selectedStar.value === null
    ? productReviews.value
    : productReviews.value.filter((r) => r.rating === selectedStar.value),
)
const visibleReviews = computed(() => filteredReviews.value.slice(0, visibleReviewCount.value))
const remainingReviews = computed(() => Math.max(0, filteredReviews.value.length - visibleReviews.value.length))

function selectStarFilter(star: number | null) {
  selectedStar.value = selectedStar.value === star ? null : star
}

function showMoreReviews() {
  visibleReviewCount.value += INITIAL_REVIEWS
}

function showFewerReviews() {
  visibleReviewCount.value = INITIAL_REVIEWS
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
        <div class="detail-gallery">
          <div
            class="detail-media"
            :tabindex="galleryImages.length > 1 ? 0 : undefined"
            :aria-label="galleryImages.length > 1 ? `Product photos (${activeImageIndex + 1} of ${galleryImages.length})` : product.name"
            @keydown="onGalleryKeydown"
            @touchstart.passive="onGalleryTouchStart"
            @touchend.passive="onGalleryTouchEnd"
          >
            <img :src="activeImage" :alt="`${product.name} — photo ${activeImageIndex + 1}`" @error="onImageError" />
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
            <template v-if="galleryImages.length > 1">
              <button type="button" class="gallery-nav prev" aria-label="Previous photo" @click="prevImage">
                <AppIcon name="chevron-left" :size="18" />
              </button>
              <button type="button" class="gallery-nav next" aria-label="Next photo" @click="nextImage">
                <AppIcon name="chevron-right" :size="18" />
              </button>
              <span class="gallery-counter" aria-live="polite">{{ activeImageIndex + 1 }} / {{ galleryImages.length }}</span>
            </template>
          </div>

          <div v-if="galleryImages.length > 1" class="detail-thumbs" role="tablist" aria-label="Product photo thumbnails">
            <button
              v-for="(src, idx) in galleryImages"
              :key="`thumb-${idx}-${src.slice(0, 32)}`"
              type="button"
              role="tab"
              class="detail-thumb"
              :class="{ active: idx === activeImageIndex }"
              :aria-selected="idx === activeImageIndex"
              :aria-label="`View photo ${idx + 1} of ${galleryImages.length}`"
              @click="activeImageIndex = idx"
            >
              <img :src="src || IMAGE_FALLBACK" :alt="`${product.name} thumbnail ${idx + 1}`" @error="onImageError" />
            </button>
          </div>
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

          <div v-if="productReviews.length" class="feedback">
            <div class="feedback-head">
              <h3>
                What students are saying
                <span class="badge badge-outline">{{ productReviews.length }}</span>
              </h3>
            </div>

            <div class="rating-breakdown" aria-label="Rating breakdown">
              <div class="rating-summary">
                <strong>{{ averageRating }}</strong>
                <span class="stars" :aria-label="`${averageRating} out of 5 stars`">
                  <AppIcon
                    v-for="n in 5"
                    :key="n"
                    name="star"
                    :size="14"
                    :class="{ 'star-empty': n > roundedAverageStars }"
                  />
                </span>
                <small>{{ productReviews.length }} review{{ productReviews.length === 1 ? '' : 's' }}</small>
              </div>
              <div class="rating-bars">
                <button
                  v-for="row in starBreakdown"
                  :key="row.star"
                  type="button"
                  class="rating-bar-row"
                  :class="{ active: selectedStar === row.star }"
                  :aria-pressed="selectedStar === row.star"
                  :aria-label="`Filter by ${row.star} star reviews (${row.count})`"
                  @click="selectStarFilter(row.star)"
                >
                  <span class="rating-bar-label">
                    {{ row.star }} <AppIcon name="star" :size="11" />
                  </span>
                  <span class="rating-bar-track" aria-hidden="true">
                    <span class="rating-bar-fill" :style="{ width: `${row.percent}%` }" />
                  </span>
                  <span class="rating-bar-count">{{ row.count }}</span>
                </button>
              </div>
            </div>

            <div class="rating-filters" role="group" aria-label="Filter reviews by star rating">
              <button
                type="button"
                class="rating-filter-pill"
                :class="{ active: selectedStar === null }"
                :aria-pressed="selectedStar === null"
                @click="selectedStar = null"
              >
                All ({{ productReviews.length }})
              </button>
              <button
                v-for="row in starBreakdown"
                :key="`pill-${row.star}`"
                type="button"
                class="rating-filter-pill"
                :class="{ active: selectedStar === row.star }"
                :aria-pressed="selectedStar === row.star"
                @click="selectStarFilter(row.star)"
              >
                {{ row.star }} ★ ({{ row.count }})
              </button>
            </div>

            <div v-if="visibleReviews.length" class="feedback-list">
              <blockquote v-for="r in visibleReviews" :key="r.id">
                <span class="stars" :aria-label="`${r.rating} out of 5 stars`">
                  <AppIcon v-for="n in r.rating" :key="n" name="star" :size="12" />
                </span>
                <p>“{{ r.text }}”</p>
                <cite>— {{ r.author }}<template v-if="r.orderId"> · {{ r.orderId }}</template><template v-if="r.date"> · {{ r.date }}</template></cite>
              </blockquote>
            </div>
            <div v-else class="feedback-empty">
              <p>No {{ selectedStar }}-star reviews yet.</p>
              <button type="button" class="link-btn" @click="selectedStar = null">Show all reviews</button>
            </div>

            <div v-if="filteredReviews.length > INITIAL_REVIEWS" class="feedback-more">
              <span class="feedback-count">Showing {{ visibleReviews.length }} of {{ filteredReviews.length }}</span>
              <div class="feedback-more-actions">
                <button v-if="remainingReviews > 0" type="button" class="btn btn-secondary btn-sm" @click="showMoreReviews">
                  Show more reviews ({{ remainingReviews }} more)
                </button>
                <button v-if="visibleReviewCount > INITIAL_REVIEWS" type="button" class="btn btn-ghost btn-sm" @click="showFewerReviews">
                  Show fewer
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
