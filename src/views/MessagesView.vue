<script setup lang="ts">
import { nextTick, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import { useMarketplace } from '../composables/useMarketplace'

const store = useMarketplace()
const { messages } = store

const draft = ref('')
const body = ref<HTMLElement | null>(null)

async function send() {
  const text = draft.value.trim()
  if (!text) return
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

    <div v-if="!messages.length" class="empty-state">
      <div class="empty-icon"><AppIcon name="message" :size="22" /></div>
      <h3>No messages yet</h3>
      <p>Start a conversation from any product listing to coordinate campus pickup.</p>
      <button type="button" class="btn btn-primary" @click="store.navigate('marketplace')">Explore marketplace</button>
    </div>

    <div v-else class="panel chat" aria-label="Messages">
      <div ref="body" class="chat-body" aria-live="polite">
        <div v-for="m in messages" :key="m.id" class="bubble" :class="{ me: m.fromMe }">
          {{ m.text }}
          <small>{{ m.time }}</small>
        </div>
      </div>
      <form class="chat-form" @submit.prevent="send">
        <label class="sr-only" for="chat-input">Message</label>
        <input id="chat-input" v-model="draft" class="input" type="text" placeholder="Write a message..." autocomplete="off" />
        <button type="submit" class="btn btn-primary" :disabled="!draft.trim()">
          <AppIcon name="send" :size="15" /> Send
        </button>
      </form>
    </div>
  </div>
</template>
