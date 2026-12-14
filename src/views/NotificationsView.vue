<script setup lang="ts">
import { onMounted } from 'vue'
import type { AppNotification } from '../types'
import AppIcon from '../components/AppIcon.vue'
import { useMarketplace } from '../composables/useMarketplace'

const store = useMarketplace()
const { notifications, unreadCount } = store

onMounted(() => {
  void store.loadBuyerData()
})

const icons: Record<string, string> = { marketplace: 'sparkle', orders: 'package', messages: 'message' }

function open(n: AppNotification) {
  store.markNotificationRead(n)
  store.navigate(n.target)
}
</script>

<template>
  <div>
    <header class="page-head page-head-row">
      <div>
        <span class="eyebrow">Stay in the loop</span>
        <h1>Your notifications</h1>
        <p>A little update from your campus community.</p>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="!unreadCount" @click="store.markAllRead()">
        <AppIcon name="check" :size="14" /> Mark all as read
      </button>
    </header>

    <div v-if="!notifications.length" class="empty-state">
      <div class="empty-icon"><AppIcon name="bell" :size="22" /></div>
      <h3>All caught up</h3>
      <p>Updates about your orders and seller applications will appear here.</p>
    </div>

    <div v-else class="notif-list">
      <button v-for="n in notifications" :key="n.id" type="button" class="notif" :class="{ unread: !n.read }" @click="open(n)">
        <span class="notif-icon"><AppIcon :name="icons[n.target] ?? 'bell'" :size="17" /></span>
        <span class="grow">
          <strong>{{ n.text }}</strong>
          <small>Today · Main Campus</small>
        </span>
        <span v-if="!n.read" class="unread-pip" aria-label="Unread" />
        <AppIcon name="chevron-right" :size="16" />
      </button>
    </div>
  </div>
</template>
