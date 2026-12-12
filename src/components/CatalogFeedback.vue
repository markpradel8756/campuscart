<script setup lang="ts">
import { catalogError, catalogSlow, catalogStatus, loadCatalog } from '../composables/apiState'
</script>

<template>
  <div v-if="catalogStatus === 'error'" class="empty-state" role="alert">
    <h3>Could not load products</h3>
    <p>{{ catalogError }}</p>
    <button type="button" class="btn btn-primary" @click="loadCatalog()">Try again</button>
  </div>
  <div v-else class="empty-state" role="status">
    <h3>Loading products…</h3>
    <p v-if="catalogSlow">CampusCart may still be starting up. Your products will appear once it’s ready.</p>
  </div>
</template>
