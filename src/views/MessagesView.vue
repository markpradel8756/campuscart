<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import type { ChatMessage } from '../types'
import AppIcon from '../components/AppIcon.vue'
import { useMarketplace } from '../composables/useMarketplace'
import { useLiveSync } from '../composables/useLiveSync'
import { api, ApiError } from '../services/api'
import { getApiToken, markConversationRead } from '../composables/apiState'
import { initialsOf } from '../data/constants'

const store = useMarketplace()
const route = useRoute()
const { currentAccount, apiStores } = store

const draft = ref('')
const sending = ref(false)
const loading = ref(false)
const hasUnreadBelow = ref(false)
const body = ref<HTMLElement | null>(null)
const liveMessages = ref<ChatMessage[]>([])

const activeReceiverId = ref<number | null>(null)
const activeLabel = ref('')
let threadRequestId = 0

const contacts = computed(() =>
  apiStores.value
    .filter((s) => s.ownerId && s.ownerId !== currentAccount.value?.apiId)
    .map((s) => ({ id: s.ownerId, name: s.name, subtitle: s.ownerName || 'Campus seller' })),
)

function isNearBottom(): boolean {
  const el = body.value
  if (!el) return true
  return el.scrollHeight - el.scrollTop - el.clientHeight < 80
}

function scrollToBottom(smooth = false) {
  hasUnreadBelow.value = false
  const el = body.value
  if (!el) return
  el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
}

function onChatScroll() {
  if (hasUnreadBelow.value && isNearBottom()) {
    hasUnreadBelow.value = false
  }
}

async function loadThread(otherId: number, options: { silent?: boolean; forceScroll?: boolean } = {}) {
  const token = getApiToken()
  const myId = currentAccount.value?.apiId ?? 0
  if (!token || !otherId) return

  const reqId = ++threadRequestId
  const wasNearBottom = isNearBottom()
  const prevScrollTop = body.value?.scrollTop ?? 0
  const prevCount = liveMessages.value.length
  const prevLastId = liveMessages.value[liveMessages.value.length - 1]?.id

  if (!options.silent) {
    loading.value = true
    hasUnreadBelow.value = false
  }

  try {
    const incoming = await api.getConversation(token, otherId, myId)
    if (reqId !== threadRequestId || activeReceiverId.value !== otherId) return

    const maxIncomingId = incoming.reduce((max, m) => (!m.fromMe && m.id > max ? m.id : max), 0)
    if (maxIncomingId > 0) markConversationRead(otherId, maxIncomingId)

    const incomingLastId = incoming[incoming.length - 1]?.id
    const changed = incoming.length !== prevCount || incomingLastId !== prevLastId
    if (options.silent && !changed) return

    liveMessages.value = incoming
    await nextTick()

    if (!options.silent || options.forceScroll || wasNearBottom) {
      scrollToBottom(Boolean(options.forceScroll))
    } else if (body.value) {
      body.value.scrollTop = prevScrollTop
      if (incoming.length > prevCount) hasUnreadBelow.value = true
    }
  } catch {
    if (!options.silent && reqId === threadRequestId) {
      liveMessages.value = []
    }
  } finally {
    if (!options.silent && reqId === threadRequestId) {
      loading.value = false
    }
  }
}

function selectContact(id: number, name: string) {
  const isSwitch = activeReceiverId.value !== id
  activeReceiverId.value = id
  activeLabel.value = name
  if (isSwitch) liveMessages.value = []
  void loadThread(id, { silent: !isSwitch })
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
  for (const n of store.notifications.value) {
    if (!n.read && (n.target === 'messages' || /\bmessage\b|\bchat\b/i.test(n.text))) {
      store.markNotificationRead(n)
    }
  }
  if (!apiStores.value.length) await store.loadCatalog()
  initFromQuery()
})

watch(() => route.query.to, initFromQuery)

// Fast silent background polling (2.5s) for active chat threads; cleans up automatically on unmount.
useLiveSync(
  async () => {
    if (activeReceiverId.value && getApiToken()) {
      await loadThread(activeReceiverId.value, { silent: true })
    }
  },
  2500,
  {
    minFocusGapMs: 1000,
    enabled: () => Boolean(activeReceiverId.value && getApiToken()),
  },
)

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
      await loadThread(activeReceiverId.value, { silent: true, forceScroll: true })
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
  scrollToBottom(true)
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
        <div class="chat-body-wrap">
          <div ref="body" class="chat-body" aria-live="polite" @scroll.passive="onChatScroll">
            <p v-if="loading && !displayedMessages.length" class="mini-empty">Loading messages…</p>
            <p v-else-if="!displayedMessages.length" class="mini-empty">No messages yet. Say hi to coordinate pickup!</p>
            <div v-for="m in displayedMessages" :key="m.id" class="bubble" :class="{ me: m.fromMe }">
              {{ m.text }}
              <small v-if="m.time">{{ m.time }}</small>
            </div>
          </div>
          <button v-if="hasUnreadBelow" type="button" class="chat-new-pill" @click="scrollToBottom(true)">
            New messages ↓
          </button>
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
