<script setup lang="ts">
import { computed, onMounted } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import StatCard from '../components/StatCard.vue'
import { useMarketplace } from '../composables/useMarketplace'
import { money } from '../data/constants'

const store = useMarketplace()
const { storeName, storeOrders, apiPayouts } = store

onMounted(() => {
  void store.loadSellerData()
})

const orderAmount = (items: (typeof storeOrders.value)[number]['items']) =>
  items.filter((i) => i.product.store === storeName.value).reduce((s, i) => s + i.qty * i.product.price, 0)

const completedPayouts = computed(() => {
  if (apiPayouts.value.length) {
    return apiPayouts.value.map((p) => ({ id: `PAY-${p.id}`, date: p.date, amount: p.amount }))
  }
  return storeOrders.value
    .filter((o) => o.status === 'Completed')
    .map((o) => ({ id: o.id, date: o.time, amount: orderAmount(o.items) }))
})

const earned = computed(() => completedPayouts.value.reduce((s, p) => s + p.amount, 0))
const pending = computed(() =>
  storeOrders.value
    .filter((o) => o.status === 'Ready for Pickup' || o.status === 'Confirmed')
    .reduce((s, o) => s + orderAmount(o.items), 0),
)
</script>

<template>
  <div>
    <header class="page-head">
      <span class="eyebrow">Earnings</span>
      <h1>Your payouts</h1>
      <p>A clear view of what you’ve earned from completed campus orders.</p>
    </header>

    <div class="stat-grid three">
      <StatCard label="Total earned" :value="money(earned)" icon="wallet" />
      <StatCard label="Pending payout" :value="money(pending)" icon="clock" tone="yellow" />
      <StatCard label="Platform fees" :value="money(0)" icon="tag" />
    </div>

    <section class="panel table-panel" style="margin-top: 18px" aria-labelledby="payout-title">
      <div class="panel-head"><h2 id="payout-title" class="panel-title">Payout history</h2></div>
      <table v-if="completedPayouts.length" class="data-table">
        <thead>
          <tr>
            <th scope="col">Order</th>
            <th scope="col">Gross</th>
            <th scope="col">Fees</th>
            <th scope="col">Amount</th>
            <th scope="col" class="th-right">Status</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in completedPayouts" :key="p.id">
            <td><strong>{{ p.id }}</strong></td>
            <td data-label="Gross">{{ money(p.amount) }}</td>
            <td data-label="Fees">{{ money(0) }}</td>
            <td data-label="Amount"><span class="payout-row-amount">{{ money(p.amount) }}</span></td>
            <td><div class="table-actions"><span class="badge">Paid</span></div></td>
          </tr>
        </tbody>
      </table>
      <p v-else class="mini-empty"><AppIcon name="wallet" :size="18" style="margin: 0 auto 6px" />No payouts yet. Completed orders appear here.</p>
    </section>
  </div>
</template>
