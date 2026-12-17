<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { Account } from '../types'
import AppIcon from '../components/AppIcon.vue'
import { useMarketplace } from '../composables/useMarketplace'
import { initialsOf } from '../data/constants'

const store = useMarketplace()
const { accounts, adminDataStatus, adminDataError, currentAccount } = store
const query = ref('')
const deletingId = ref<string | null>(null)

onMounted(() => {
  void store.loadAdminData(true)
})

const users = computed(() => {
  const q = query.value.trim().toLowerCase()
  return accounts.value.filter(
    (u) =>
      !q ||
      u.name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.studentNumber.toLowerCase().includes(q),
  )
})

const roleLabel = (u: Account) => {
  if (u.isAdmin) return 'Admin'
  if (u.sellerStatus === 'approved') return u.storeName ? `Seller · ${u.storeName}` : 'Seller'
  if (u.sellerStatus === 'pending') return 'Buyer · Applied'
  return 'Buyer'
}

const roleBadgeClass = (u: Account) => {
  if (u.isAdmin) return ''
  if (u.sellerStatus === 'approved') return 'badge-yellow'
  return 'badge-gray'
}

const shortDept = (d: string) => d.replace('College of ', '')

async function removeUser(u: Account) {
  if (deletingId.value) return
  if (u.email.toLowerCase() === currentAccount.value?.email.toLowerCase()) {
    store.showToast('Use Profile & settings to delete your own account.')
    return
  }
  if (!window.confirm(`Permanently delete ${u.name} (${u.email})?`)) return
  deletingId.value = u.id
  try {
    await store.adminDeleteUser(u)
  } finally {
    deletingId.value = null
  }
}

async function toggleSuspendUser(u: Account) {
  if (store.isSellerSuspended(u.email, u.apiId)) {
    if (!window.confirm(`Reinstate selling privileges for ${u.name} (${u.email})?`)) return
    store.unsuspendSellerAccount({ email: u.email, apiId: u.apiId, name: u.name })
    return
  }
  if (!window.confirm(`Suspend ${u.name} (${u.email}) from creating or editing listings?`)) return
  await store.suspendSellerAccount({
    email: u.email,
    apiId: u.apiId,
    accountId: u.id,
    name: u.name,
    reason: 'Suspended by administrator.',
  })
}
</script>

<template>
  <div>
    <header class="page-head page-head-row">
      <div>
        <span class="eyebrow">Campus community</span>
        <h1>Campus users</h1>
        <p>{{ accounts.length }} registered user{{ accounts.length === 1 ? '' : 's' }} in the database.</p>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="adminDataStatus === 'loading'" @click="store.loadAdminData(true)">
        <AppIcon name="refresh" :size="14" /> {{ adminDataStatus === 'loading' ? 'Refreshing…' : 'Refresh' }}
      </button>
    </header>

    <p v-if="adminDataError" class="form-error" role="alert" style="margin-bottom: 14px">{{ adminDataError }}</p>

    <label class="search-inline">
      <span class="sr-only">Search students</span>
      <AppIcon name="search" :size="16" />
      <input v-model="query" class="input" type="search" placeholder="Search users by name, email, or Student ID..." />
    </label>

    <div v-if="adminDataStatus === 'loading' && !accounts.length" class="empty-state">
      <h3>Loading users…</h3>
      <p>Fetching registered accounts from the server.</p>
    </div>

    <div v-else class="panel table-panel">
      <table class="data-table">
        <thead>
          <tr>
            <th scope="col">Student</th>
            <th scope="col">Student ID</th>
            <th scope="col">College / Campus</th>
            <th scope="col">Role</th>
            <th scope="col" class="th-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="u in users" :key="u.id">
            <td>
              <div class="user-row">
                <span class="avatar">{{ initialsOf(u.name) }}</span>
                <div>
                  <strong>{{ u.name }}</strong>
                  <small>{{ u.email }}</small>
                </div>
              </div>
            </td>
            <td data-label="Student ID">{{ u.studentNumber || '—' }}</td>
            <td data-label="College / Campus">{{ u.college ? `${u.college} · ${u.campus}` : `${shortDept(u.department)} · ${u.campus}` }}</td>
            <td data-label="Role"><span class="badge" :class="roleBadgeClass(u)">{{ roleLabel(u) }}</span></td>
            <td>
              <div class="table-actions">
                <span v-if="store.isSellerSuspended(u.email, u.apiId)" class="badge badge-red">Suspended</span>
                <span v-else class="verified"><AppIcon name="check-circle" :size="14" />Active</span>
                <template v-if="!u.isAdmin && u.email.toLowerCase() !== currentAccount?.email.toLowerCase()">
                  <template v-if="u.sellerStatus === 'approved' || store.isSellerSuspended(u.email, u.apiId)">
                    <span class="muted" aria-hidden="true">·</span>
                    <button type="button" class="link-btn" @click="toggleSuspendUser(u)">
                      {{ store.isSellerSuspended(u.email, u.apiId) ? 'Reinstate' : 'Suspend' }}
                    </button>
                  </template>
                  <span class="muted" aria-hidden="true">·</span>
                  <button type="button" class="link-btn" style="color: var(--red)" :disabled="!!deletingId" @click="removeUser(u)">
                    {{ deletingId === u.id ? 'Removing…' : 'Remove' }}
                  </button>
                </template>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="!users.length" class="mini-empty">
        {{ query ? `No users match “${query}”.` : 'No users found yet.' }}
      </p>
    </div>
  </div>
</template>
