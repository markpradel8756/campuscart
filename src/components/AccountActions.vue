<script setup lang="ts">
import AppIcon from './AppIcon.vue'
import ModeSwitch from './ModeSwitch.vue'
import { useMarketplace } from '../composables/useMarketplace'

const store = useMarketplace()
const { isAdmin, isApprovedSeller, currentAccount } = store
</script>

<template>
  <div class="subbar-right">
    <template v-if="isAdmin">
      <button type="button" class="subbar-link" @click="store.navigate('dashboard')">
        <AppIcon name="shield" :size="14" /><span>Admin dashboard</span>
      </button>
    </template>
    <template v-else>
      <ModeSwitch v-if="isApprovedSeller" />
      <button v-else type="button" class="subbar-link" @click="store.navigate('sell')">
        <AppIcon name="store" :size="14" />
        <span>{{ currentAccount?.sellerStatus === 'pending' ? 'Seller application pending' : 'Become a seller' }}</span>
      </button>
    </template>
  </div>
</template>
