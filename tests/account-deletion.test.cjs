const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const { Script } = require('node:vm')
const { webcrypto } = require('node:crypto')
const { buildSync } = require('esbuild')

// Run the real stores and API client in a fresh browser-like context per tab.
const app = new Script(buildSync({
  stdin: {
    contents: "export * from './apiState'; export * from './useMarketplace'; export * from './browserPassword'",
    resolveDir: path.join(__dirname, '../src/composables'),
  },
  define: { 'import.meta.env.VITE_API_URL': '"https://mock.invalid"' },
  bundle: true,
  platform: 'node',
  external: ['vue'],
  write: false,
}).outputFiles[0].text)

const admin = { id: '1', name: 'Admin', email: 'admin@example.test', isAdmin: true }
const buyer = { id: '2', name: 'Buyer', email: 'buyer@example.test', isAdmin: false }
const other = { id: '3', name: 'Other', email: 'other@example.test', isAdmin: false }

function storage() {
  const data = new Map()
  const events = []
  function write(key, value) {
    if ((data.get(key) ?? null) === value) return
    if (value === null) data.delete(key)
    else data.set(key, value)
    events.push({ key, newValue: value })
  }
  return {
    events,
    getItem: key => data.get(key) ?? null,
    setItem: write,
    removeItem: key => write(key, null),
  }
}

function browser() {
  const localStorage = storage()
  const server = { users: [admin, buyer, other], deleteStatus: 204, deletes: [], missingStatus: 404 }
  async function openTab(profile, { sessionStorage = storage(), remember = false } = {}) {
    const module = { exports: {} }
    async function fetch(url, { method }) {
      const route = new URL(url).pathname
      if (method === 'DELETE') {
        server.deletes.push(route)
        if (server.deleteStatus === 200) return Response.json({ success: false, message: 'User still has orders.' })
        if (server.deleteStatus === 204) {
          server.users = server.users.filter(u => route !== '/users/' + u.id)
        }
        return new Response(null, { status: server.deleteStatus })
      }
      // A still-valid token can return old claims after the user row disappears.
      if (route === '/auth/profile') return Response.json(profile)
      if (route === '/users') return Response.json(server.users)
      if (/^\/users\/\d+$/.test(route)) {
        const user = server.users.find(u => route === '/users/' + u.id)
        return user ? Response.json(user) : Response.json(null, { status: server.missingStatus })
      }
      if (route === '/products') {
        return Response.json([{ id: 1, name: 'Book', stock: 1, price: 5, store: { ownerId: 2 } }])
      }
      return Response.json([])
    }
    app.runInNewContext({
      module, require, localStorage, sessionStorage, fetch, Headers, AbortController,
      crypto: webcrypto, btoa, TextEncoder,
      window: { localStorage, addEventListener() {} },
      setTimeout: (...args) => setTimeout(...args).unref(), clearTimeout,
    })
    const state = module.exports
    const store = state.useMarketplace()
    if (profile && !state.getApiToken()) {
      state.setApiSession('token-' + profile.id, profile, { remember })
      await state.loadBuyerData()
      if (profile.isAdmin) await state.loadAdminData(true)
      assert.equal(store.currentAccount.value.email, profile.email)
    }
    return {
      store, state, sessionStorage,
      onStorage({ key, newValue }) {
        state.syncApiStateFromStorage(key, newValue)
        state.syncLocalStateFromStorage(key)
      },
    }
  }
  return { localStorage, server, openTab }
}

test('an old browser removal flag cannot hide a user returned by the API', async () => {
  const { localStorage, openTab } = browser()
  localStorage.setItem('campuscart-removed-users', JSON.stringify({ ids: [2], emails: [buyer.email] }))
  const { store } = await openTab(admin)
  assert.ok(store.accounts.value.some(user => user.email === buyer.email))
})

for (const status of [409, 404, 200]) {
  test(`failed DELETE (HTTP ${status}) preserves the user's session, listings and admin row`, async () => {
    const { server, openTab, localStorage } = browser()
    server.deleteStatus = status
    const customer = await openTab(buyer)
    const { store } = await openTab(admin)
    const target = store.accounts.value.find(user => user.email === buyer.email)
    localStorage.events.length = 0
    assert.equal(await store.adminDeleteUser(target), false)
    assert.deepEqual(server.deletes, ['/users/2'])
    localStorage.events.slice().forEach(customer.onStorage)
    assert.equal(customer.store.isSignedIn.value, true)
    assert.equal(store.accounts.value.length, 3)
    assert.equal(store.products.value.length, 1)
    await store.loadAdminData(true)
    assert.ok(store.accounts.value.some(user => user.email === buyer.email))
  })
}

test('confirmed deletion signs out only the deleted user in other tabs before polling', async () => {
  const { localStorage, openTab } = browser()
  const removed = await openTab(buyer)
  const unaffected = await openTab(other)
  const { store, state } = await openTab(admin, { remember: true })
  const savedToken = localStorage.getItem('campuscart-api-token-persistent')
  assert.equal(JSON.parse(savedToken).token, state.getApiToken())
  localStorage.events.length = 0
  const target = store.accounts.value.find(user => user.email === buyer.email)
  assert.equal(await store.adminDeleteUser(target), true)
  for (const event of localStorage.events.slice()) {
    removed.onStorage(event)
    unaffected.onStorage(event)
  }
  assert.equal(removed.state.getApiToken(), '')
  assert.equal(removed.store.isSignedIn.value, false)
  assert.equal(removed.sessionStorage.getItem('campuscart-api-token'), null)
  assert.equal(unaffected.store.currentAccount.value.email, other.email)
  assert.equal(store.isAdmin.value, true)
  assert.equal(store.accounts.value.length, 2)
  assert.equal(localStorage.getItem('campuscart-api-token-persistent'), savedToken)
  const reloaded = await openTab(undefined, { sessionStorage: removed.sessionStorage })
  assert.equal(reloaded.state.getApiToken(), '', 'a deleted user tab must not inherit the saved admin token')
  reloaded.onStorage({ key: 'campuscart-api-token-persistent', newValue: savedToken })
  assert.equal(reloaded.state.getApiToken(), '')
})

test('a failed self-deletion leaves the current account signed in', async () => {
  const { server, openTab } = browser()
  server.deleteStatus = 403
  const { store } = await openTab(buyer)
  assert.equal(await store.deleteCurrentAccount(), false)
  assert.deepEqual(server.deletes, ['/users/2'])
  assert.equal(store.currentAccount.value.email, buyer.email)
})

test('successful self-deletion signs the user out in both tabs', async () => {
  const { localStorage, openTab } = browser()
  const first = await openTab(buyer)
  const second = await openTab(buyer)
  localStorage.events.length = 0
  assert.equal(await first.store.deleteCurrentAccount(), true)
  localStorage.events.slice().forEach(second.onStorage)
  assert.equal(first.store.isSignedIn.value, false)
  assert.equal(second.store.isSignedIn.value, false)
  assert.equal(second.state.getApiToken(), '')
})

for (const status of [404, 200]) {
  test(`a missing user (HTTP ${status}) overrides a stale token profile on sync`, async () => {
    const { server, openTab } = browser()
    const { store, state } = await openTab(buyer)
    server.users = [admin, other]
    server.missingStatus = status
    await store.loadBuyerData()
    assert.equal(state.getApiToken(), '')
    assert.equal(store.isSignedIn.value, false)
  })
}

test('a temporary service outage does not sign the buyer out', async () => {
  const { server, openTab } = browser()
  const { store } = await openTab(buyer)
  server.users = [admin, other]
  server.missingStatus = 503
  await store.loadBuyerData()
  assert.equal(store.currentAccount.value.email, buyer.email)
})

test('restoring a saved token checks the user record before showing a signed-in account', async () => {
  const { server, openTab } = browser()
  const first = await openTab(buyer)
  const id = first.store.savedAccountId(buyer.email)
  await first.state.saveBrowserPassword(id, 'browser password', new AbortController().signal)
  server.users = [admin, other]
  const reloaded = await openTab(buyer, { sessionStorage: first.sessionStorage })
  assert.ok(reloaded.state.getApiToken())
  await reloaded.state.restoreApiSession()
  assert.equal(reloaded.store.isSignedIn.value, false)
  assert.equal(reloaded.state.getApiToken(), '')
  assert.equal(reloaded.state.hasBrowserPassword(id), false)
  assert.equal(reloaded.store.savedAccountId(buyer.email), undefined)
})

test('an old browser-only password reset session cannot sign in without a token', async () => {
  const session = storage()
  session.setItem('campuscart-api-local-session', JSON.stringify(buyer))
  const { store, state } = await browser().openTab(undefined, { sessionStorage: session })
  await state.restoreApiSession()
  assert.equal(store.isSignedIn.value, false)
})

test('a browser password opens saved finds without restoring account or admin privileges', async () => {
  const { openTab } = browser()
  const { store, state, sessionStorage } = await openTab(admin)
  store.toggleSaved(1)
  store.logout()
  const id = store.savedAccountId(admin.email)
  assert.equal(id, 'api-1')
  const { signal } = new AbortController()
  await state.saveBrowserPassword(id, 'browser password', signal)
  assert.equal(await state.unlockBrowser(id, 'wrong password', signal), false)
  assert.equal(store.browserAccount.value, null)
  assert.equal(await state.unlockBrowser(id, 'browser password', signal), true)
  assert.equal(store.savedIds.value.includes(1), true)
  assert.equal(store.browserAccount.value.id, id)
  assert.equal(store.isSignedIn.value, false)
  assert.equal(store.isAdmin.value, false)
  assert.equal(store.currentAccount.value, null)
  assert.equal(state.getApiToken(), '')

  const reloaded = await openTab(undefined, { sessionStorage })
  assert.equal(reloaded.store.browserAccount.value.id, id)
  assert.equal(reloaded.store.isSignedIn.value, false)
  reloaded.store.logout()
  assert.equal(reloaded.store.browserAccount.value, null)
  const afterLogout = await openTab(undefined, { sessionStorage })
  assert.equal(afterLogout.store.browserAccount.value, null)
})

test('deletion clears a browser password and ends local access in other tabs', async () => {
  const { openTab, localStorage } = browser()
  const local = await openTab(buyer)
  local.store.logout()
  const id = local.store.savedAccountId(buyer.email)
  const { signal } = new AbortController()
  await local.state.saveBrowserPassword(id, 'browser password', signal)
  await local.state.unlockBrowser(id, 'browser password', signal)
  assert.equal(local.store.browserAccount.value.id, id)
  const online = await openTab(admin)
  const target = online.store.accounts.value.find(user => user.email === buyer.email)
  localStorage.events.length = 0
  assert.equal(await online.store.adminDeleteUser(target), true)
  localStorage.events.slice().forEach(local.onStorage)
  assert.equal(local.store.browserAccount.value, null)
  assert.equal(local.store.savedAccountId(buyer.email), undefined)
  assert.equal(await local.state.unlockBrowser(id, 'browser password', signal), false)
})

test('the reset code must match the email and cannot be used for signup', async () => {
  const { createChallenge, verifyChallenge } = await import('../api/_reset.js')
  const secret = 'unit-test'
  const { code, challengeToken } = createChallenge(buyer.email, secret, 'reset')
  assert.equal(verifyChallenge(buyer.email, code, challengeToken, secret, 'reset').ok, true)
  assert.equal(verifyChallenge(other.email, code, challengeToken, secret, 'reset').ok, false)
  assert.equal(verifyChallenge(buyer.email, '000000', challengeToken, secret, 'reset').ok, false)
  assert.equal(verifyChallenge(buyer.email, code, challengeToken, secret, 'signup').ok, false)
})
