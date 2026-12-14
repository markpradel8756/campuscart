<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import type { ChatMessage } from '../types'
import AppIcon from '../components/AppIcon.vue'
import { useMarketplace } from '../composables/useMarketplace'
import { api, ApiError } from '../services/api'
import { getApiToken } from '../composables/apiState'
import { initialsOf } from '../data/constants'

const store = useMarketplace()
const route = useRoute()
const { currentAccount, apiStores } = store

const draft = ref('')
const sending = ref(false)
const loading = ref(false)
const body = ref<HTMLElement | null>(null)
const liveMessages = ref<ChatMessage[]>([])

const activeReceiverId = ref<number | null>(null)
const activeLabel = ref('')

const contacts = computed(() =>
  apiStores.value
    .filter((s) => s.ownerId && s.ownerId !== currentAccount.value?.apiId)
    .map((s) => ({ id: s.ownerId, name: s.name, subtitle: s.ownerName || 'Campus seller' })),
)

async function loadThread(otherId: number) {
  const token = getApiToken()
  const myId = currentAccount.value?.apiId ?? 0
  if (!token || !otherId) return
  loading.value = true
  try {
    liveMessages.value = await api.getConversation(token, otherId, myId)
    await nextTick()
    body.value?.scrollTo({ top: body.value.scrollHeight })
  } catch {
    liveMessages.value = []
  } finally {
    loading.value = false
  }
}

function selectContact(id: number, name: string) {
  activeReceiverId.value = id
  activeLabel.value = name
  void loadThread(id)
}

function initFromQuery() {
  const toParam = Number(route.query.to)
  const storeParam = typeof route.query.store === 'string' ? route.query.store : ''
  if (Number.isSafeInteger(toParam) && toParam > 0) {
    selectContact(toParam, storeParam || 'Campus seller')
  } else if (contacts.value.length && !activeReceiverId.value) {
    const first = contacts.value[0]!
    selectContact(first.id, first.name)
  }
}

onMounted(async () => {
  if (!apiStores.value.length) await store.loadCatalog()
  initFromQuery()
})

watch(() => route.query.to, initFromQuery)

const displayedMessages = computed(() =>
  activeReceiverId.value ? liveMessages.value : store.messages.value,
)

async function send() {
  const text = draft.value.trim()
  if (!text || sending.value) return
  const token = getApiToken()
  if (activeReceiverId.value && token) {
    sending.value = true
    try {
      await api.sendMessage(token, activeReceiverId.value, text)
      draft.value = ''
      await loadThread(activeReceiverId.value)
    } catch (error) {
      store.showToast(error instanceof ApiError ? error.message : 'Could not send message.')
    } finally {
      sending.value = false
    }
    return
  }
  store.sendMessage(text)
  draft.value = ''
  await nextTick()
  body.value?.scrollTo({ top: body.value.scrollHeight, behavior: 'smooth' })
}
</script>

<template>
  <div>
    <header class="page-head">
      <span class="eyebrow">Make a campus connection</span>
      <h1>Messages</h1>
    </header>

    <div v-if="!contacts.length && !activeReceiverId && !displayedMessages.length" class="empty-state">
      <div class="empty-icon"><AppIcon name="message" :size="22" /></div>
      <h3>No conversations yet</h3>
      <p>Open any product listing and click “Message seller” to coordinate your campus pickup.</p>
      <button type="button" class="btn btn-primary" @click="store.navigate('marketplace')">Explore marketplace</button>
    </div>

    <div v-else class="messages-grid">
      <aside class="panel convo-list" aria-label="Conversations">
        <button
          v-for="c in contacts"
          :key="c.id"
          type="button"
          class="convo"
          :aria-current="activeReceiverId === c.id ? 'true' : undefined"
          @click="selectContact(c.id, c.name)"
        >
          <span class="avatar">{{ initialsOf(c.name) }}</span>
          <span>
            <strong>{{ c.name }}</strong>
            <small>{{ c.subtitle }}</small>
          </span>
        </button>
        <p v-if="!contacts.length && activeLabel" class="mini-empty">Chatting with {{ activeLabel }}</p>
      </aside>

      <section class="panel chat" :aria-label="`Chat with ${activeLabel || 'seller'}`">
        <header v-if="activeLabel" class="chat-head">
          <span class="avatar">{{ initialsOf(activeLabel) }}</span>
          <div>
            <strong>{{ activeLabel }}</strong>
            <small>Campus marketplace · Pickup questions</small>
          </div>
        </header>
        <div ref="body" class="chat-body" aria-live="polite">
          <p v-if="loading" class="mini-empty">Loading messages…</p>
          <p v-else-if="!displayedMessages.length" class="mini-empty">No messages yet. Say hi to coordinate pickup!</p>
          <div v-for="m in displayedMessages" :key="m.id" class="bubble" :class="{ me: m.fromMe }">
            {{ m.text }}
            <small v-if="m.time">{{ m.time }}</small>
          </div>
        </div>
        <form class="chat-form" @submit.prevent="send">
          <label class="sr-only" for="chat-input">Message</label>
          <input id="chat-input" v-model="draft" class="input" type="text" placeholder="Write a message..." autocomplete="off" :disabled="sending" />
          <button type="submit" class="btn btn-primary" :disabled="!draft.trim() || sending">
            <AppIcon name="send" :size="15" /> {{ sending ? 'Sending…' : 'Send' }}
          </button>
        </form>
      </section>
    </div>
  </div>
</template>
