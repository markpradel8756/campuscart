<script setup lang="ts">
import { computed } from 'vue'
import type { Product } from '../types'
import { IMAGE_FALLBACK, money, onImageError, productImagesOf } from '../data/constants'
import AppIcon from './AppIcon.vue'

const props = defineProps<{ product: Product; saved: boolean; readOnly?: boolean }>()
const emit = defineEmits<{ open: [product: Product]; toggleSave: [id: number] }>()

const images = computed(() => productImagesOf(props.product))
const coverImage = computed(() => images.value[0] || IMAGE_FALLBACK)
</script>

<template>
  <article class="product-card">
    <button
      v-if="!readOnly"
      type="button"
      class="save-btn"
      :class="{ saved }"
      :aria-pressed="saved"
      :aria-label="saved ? `Remove ${product.name} from saved finds` : `Save ${product.name}`"
      @click="emit('toggleSave', product.id)"
    >
      <AppIcon name="heart" :size="15" />
    </button>
    <button type="button" class="product-card-open" :aria-label="`View ${product.name}, ${money(product.price)}`" @click="emit('open', product)">
      <div class="product-media">
        <img :src="coverImage" :alt="product.name" loading="lazy" @error="onImageError" />
        <span v-if="product.condition" class="badge">{{ product.condition }}</span>
        <span v-if="images.length > 1" class="photo-count-badge" :aria-label="`${images.length} photos`">
          <AppIcon name="image" :size="11" /> {{ images.length }}
        </span>
      </div>
      <div class="product-body">
        <span class="product-cat">{{ product.category }}</span>
        <h3 class="product-name">{{ product.name }}</h3>
        <div class="product-meta">
          <span class="product-price">{{ money(product.price) }}</span>
          <span class="stock" :class="{ low: product.stock <= 1 }">{{ product.stock === 0 ? 'Out of stock' : product.stock === 1 ? '1 left' : 'In stock' }}</span>
        </div>
        <div class="product-foot">
          <span class="product-store"><AppIcon name="bag" :size="12" /><span>{{ product.store }}</span></span>
          <span v-if="product.rating" class="rating"><AppIcon name="star" :size="11" />{{ product.rating }}</span>
        </div>
      </div>
    </button>
  </article>
</template>
