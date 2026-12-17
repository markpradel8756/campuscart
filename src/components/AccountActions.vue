<script setup lang="ts">
import AppIcon from './AppIcon.vue'
import ModeSwitch from './ModeSwitch.vue'
import { useMarketplace } from '../composables/useMarketplace'

const store = useMarketplace()
const { role, isAdmin, isSignedIn, isApprovedSeller, currentAccount, browserAccount } = store
</script>

<template>
  <div class="subbar-right">
    <span v-if="browserAccount">Browser only · {{ browserAccount.name.split(' ')[0] }}</span>
    <template v-else-if="isAdmin">
      <RouterLink v-if="role !== 'Admin'" to="/admin" class="subbar-link">
        <AppIcon name="shield" :size="14" /><span>Admin dashboard</span>
      </RouterLink>
      <RouterLink v-else to="/" class="subbar-link">
        <AppIcon name="home" :size="14" /><span>Back to marketplace</span>
      </RouterLink>
    </template>
    <template v-else>
      <ModeSwitch v-if="isApprovedSeller" />
      <button v-else type="button" class="subbar-link" @click="store.navigate('sell')">
        <AppIcon name="store" :size="14" />
        <span>{{ currentAccount?.sellerStatus === 'pending' ? 'Seller application pending' : 'Become a seller' }}</span>
      </button>
    </template>
    <template v-if="isSignedIn || browserAccount">
      <span class="v-divider" aria-hidden="true" />
      <button type="button" class="subbar-link" @click="store.logout()">
        <AppIcon name="logout" :size="14" /><span>Log out</span>
      </button>
    </template>
  </div>
</template>
