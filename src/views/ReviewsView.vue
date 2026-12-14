<script setup lang="ts">
import { computed, onMounted } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import { useMarketplace } from '../composables/useMarketplace'

const store = useMarketplace()
const { storeReviews } = store
onMounted(() => {
  void store.loadSellerData()
})
const summary = computed(() => {
  if (!storeReviews.value.length) return 'No reviews yet'
  const avg = storeReviews.value.reduce((s, r) => s + r.rating, 0) / storeReviews.value.length
  return `${avg.toFixed(1)} average rating · ${storeReviews.value.length} student review${storeReviews.value.length === 1 ? '' : 's'}`
})
</script>

<template>
  <div>
    <header class="page-head">
      <span class="eyebrow">Reviews</span>
      <h1>A little love from campus</h1>
      <p>{{ summary }}</p>
    </header>

    <div v-if="storeReviews.length" class="reviews-grid">
      <article v-for="r in storeReviews" :key="r.id" class="review-card">
        <span class="stars" :aria-label="`${r.rating} out of 5 stars`"><AppIcon v-for="n in r.rating" :key="n" name="star" :size="14" /></span>
        <blockquote>“{{ r.text }}”</blockquote>
        <cite>— {{ r.author }} <span class="badge"><AppIcon name="check" :size="11" />Verified purchase</span></cite>
      </article>
    </div>
    <div v-else class="empty-state">
      <div class="empty-icon"><AppIcon name="star" :size="22" /></div>
      <h3>Your first review is on its way</h3>
      <p>Reviews from students show up here after completed campus pickups.</p>
    </div>
  </div>
</template>
