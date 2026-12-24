<script setup lang="ts">
import { AlertCircle, ArrowDownLeft, ArrowUpRight, History, RefreshCw, Search, X } from '@lucide/vue'
import type { MovementRow, Paginated, VariantOptionsResponse } from '~/types'

definePageMeta({ middleware: 'permission', permissions: ['inventory:read'], title: 'Kartu Stok' })
useHead({ title: 'Kartu Stok — Lokasi' })

const route = useRoute()
const router = useRouter()
const { user } = useAuth()
const api = useApi()

const items = ref<MovementRow[]>([])
const meta = ref({ page: 1, pageSize: 15, total: 0, totalPages: 1 })
const loading = ref(true)
const error = ref('')

const options = ref<VariantOptionsResponse>({ items: [], locations: [] })

const accessibleLocations = computed(() => options.value.locations.filter((location) => location.accessible))

const filters = reactive({
  q: '',
  location_id: '',
  variant_id: '',
  movement_type: '',
  date_from: '',
  date_to: '',
})

const hasActiveFilter = computed(() => Boolean(
  filters.q || filters.location_id || filters.variant_id || filters.movement_type || filters.date_from || filters.date_to,
))

const activeVariant = computed(() => options.value.items.find((variant) => variant.id === filters.variant_id) ?? null)
const activeLocation = computed(() => options.value.locations.find((location) => location.id === filters.location_id) ?? null)

async function load(page = meta.value.page) {
  loading.value = true
  error.value = ''
  try {
    const response = await api.get<Paginated<MovementRow>>('/api/inventory/movements', {
      page,
      pageSize: meta.value.pageSize,
      q: filters.q.trim() || undefined,
      location_id: filters.location_id || undefined,
      variant_id: filters.variant_id || undefined,
      movement_type: filters.movement_type || undefined,
      date_from: filters.date_from || undefined,
      date_to: filters.date_to || undefined,
    })
    items.value = response.items
    meta.value = response.meta
  } catch (err) {
    error.value = extractApiError(err, 'Gagal memuat kartu stok.').message
  } finally {
    loading.value = false
  }
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(() => filters.q, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => { void load(1) }, 350)
})
watch(() => [filters.location_id, filters.variant_id, filters.movement_type, filters.date_from, filters.date_to], () => { void load(1) })
onBeforeUnmount(() => { if (searchTimer) clearTimeout(searchTimer) })

function clearVariantFilter() {
  filters.variant_id = ''
  void router.replace({ query: {} })
}

function resetFilters() {
  const singleLocation = user.value?.locations.length === 1 ? user.value.locations[0]!.id : ''
  Object.assign(filters, {
    q: '', location_id: singleLocation, variant_id: '', movement_type: '', date_from: '', date_to: '',
  })
  void router.replace({ query: {} })
}

function typeMeta(type: string) {
  if (type === 'receipt') return { tone: 'success' as const, label: 'Penerimaan' }
  if (type === 'transfer_out') return { tone: 'warning' as const, label: 'Transfer keluar' }
  if (type === 'transfer_in') return { tone: 'info' as const, label: 'Transfer masuk' }
  return { tone: 'neutral' as const, label: type }
}

onMounted(async () => {
  try {
    options.value = await api.get<VariantOptionsResponse>('/api/inventory/variants')
  } catch {
    options.value = { items: [], locations: [] }
  }
  const queryVariant = typeof route.query.variant_id === 'string' ? route.query.variant_id : ''
  const queryLocation = typeof route.query.location_id === 'string' ? route.query.location_id : ''
  filters.variant_id = queryVariant
  if (queryLocation) filters.location_id = queryLocation
  else if (user.value?.locations.length === 1) filters.location_id = user.value.locations[0]!.id
  await load(1)
})
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p class="section-eyebrow">Persediaan</p>
        <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Kartu stok</h2>
        <p class="mt-1.5 text-sm text-slate-500">Riwayat mutasi persediaan: penerimaan barang dan transfer keluar/masuk beserta nilai harga pokoknya.</p>
      </div>
      <NuxtLink to="/inventory" class="btn-secondary shrink-0">
        <ArrowDownLeft class="h-4 w-4" />
        Kembali ke stok
      </NuxtLink>
    </div>

    <div v-if="activeVariant" class="flex flex-col gap-3 rounded-2xl border border-brand-200 bg-brand-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p class="text-[11px] font-bold uppercase tracking-[0.14em] text-brand-700">Kartu stok varian</p>
        <p class="mt-1 text-sm font-semibold text-slate-900">
          {{ activeVariant.product_name }} — {{ activeVariant.name }}
          <span class="font-mono text-xs font-normal text-slate-500">({{ activeVariant.sku }})</span>
          <span v-if="activeLocation" class="font-normal text-slate-600"> · {{ activeLocation.name }}</span>
        </p>
      </div>
      <button type="button" class="btn-secondary btn-sm shrink-0" @click="clearVariantFilter">
        <X class="h-3.5 w-3.5" />
        Hapus filter varian
      </button>
    </div>

    <section class="card overflow-hidden">
      <div class="space-y-3 border-b border-slate-100 p-4 sm:p-5">
        <div class="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div class="relative flex-1 lg:max-w-sm">
            <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input v-model="filters.q" type="search" class="input pl-10" placeholder="Cari no. dokumen, serial, produk..." aria-label="Cari mutasi">
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <select v-if="accessibleLocations.length > 0" v-model="filters.location_id" class="input w-auto min-w-[150px]" aria-label="Filter lokasi">
              <option value="">Semua lokasi</option>
              <option v-for="location in accessibleLocations" :key="location.id" :value="location.id">{{ location.name }} ({{ location.code }})</option>
            </select>
            <select v-model="filters.variant_id" class="input w-auto max-w-[240px]" aria-label="Filter varian">
              <option value="">Semua varian</option>
              <option v-for="variant in options.items" :key="variant.id" :value="variant.id">{{ variant.product_name }} — {{ variant.name }}</option>
            </select>
            <select v-model="filters.movement_type" class="input w-auto min-w-[140px]" aria-label="Filter jenis mutasi">
              <option value="">Semua jenis</option>
              <option value="receipt">Penerimaan</option>
              <option value="transfer_out">Transfer keluar</option>
              <option value="transfer_in">Transfer masuk</option>
            </select>
          </div>
        </div>
        <div class="flex flex-wrap items-end gap-3">
          <div>
            <label for="movement-from" class="label text-xs">Dari tanggal</label>
            <input id="movement-from" v-model="filters.date_from" type="date" class="input w-auto">
          </div>
          <div>
            <label for="movement-to" class="label text-xs">Sampai tanggal</label>
            <input id="movement-to" v-model="filters.date_to" type="date" class="input w-auto">
          </div>
          <button v-if="hasActiveFilter" type="button" class="btn-ghost btn-sm text-slate-500" @click="resetFilters">
            <X class="h-3.5 w-3.5" />
            Reset filter
          </button>
        </div>
      </div>

      <div v-if="error && !loading" class="flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex items-start gap-3">
          <AlertCircle class="mt-0.5 h-5 w-5 shrink-0 text-rose-500" />
          <div>
            <p class="text-sm font-semibold text-slate-900">Kartu stok belum dapat dimuat</p>
            <p class="mt-1 text-sm text-slate-500">{{ error }}</p>
          </div>
        </div>
        <button type="button" class="btn-secondary shrink-0" @click="load(meta.page)">
          <RefreshCw class="h-4 w-4" />
          Coba lagi
        </button>
      </div>

      <div v-else-if="loading" class="overflow-hidden">
        <div v-for="row in 6" :key="row" class="flex animate-pulse items-center gap-4 border-b border-slate-100 px-5 py-5 last:border-0">
          <div class="h-10 w-10 rounded-xl bg-slate-100" />
          <div class="flex-1 space-y-2">
            <div class="h-3.5 w-1/3 rounded bg-slate-100" />
            <div class="h-3 w-1/4 rounded bg-slate-100" />
          </div>
          <div class="hidden h-5 w-20 rounded-full bg-slate-100 sm:block" />
        </div>
      </div>

      <EmptyState
        v-else-if="items.length === 0"
        :title="hasActiveFilter ? 'Tidak ada mutasi yang cocok' : 'Belum ada mutasi stok'"
        :description="hasActiveFilter ? 'Coba ubah kata kunci, rentang tanggal, atau reset filter.' : 'Mutasi tercatat otomatis saat penerimaan diposting atau transfer dikirim/diterima.'"
      >
        <template #icon><History class="h-6 w-6" /></template>
        <template v-if="hasActiveFilter" #action>
          <button type="button" class="btn-secondary" @click="resetFilters">Reset filter</button>
        </template>
      </EmptyState>

      <div v-else class="overflow-x-auto">
        <table class="min-w-full divide-y divide-slate-100">
          <thead class="bg-slate-50/70">
            <tr>
              <th class="table-th">Waktu</th>
              <th class="table-th">Referensi</th>
              <th class="table-th">Produk &amp; varian</th>
              <th class="table-th">Lokasi</th>
              <th class="table-th text-right">Masuk</th>
              <th class="table-th text-right">Keluar</th>
              <th class="table-th text-right">Harga pokok</th>
              <th class="table-th text-right">Nilai mutasi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="movement in items" :key="movement.id" class="transition hover:bg-slate-50/60">
              <td class="table-td whitespace-nowrap">
                <p class="text-sm font-medium text-slate-800">{{ formatDateTime(movement.created_at) }}</p>
                <p v-if="movement.actor_name" class="mt-0.5 text-xs text-slate-500">{{ movement.actor_name }}</p>
              </td>
              <td class="table-td">
                <StatusBadge :tone="typeMeta(movement.movement_type).tone" :label="typeMeta(movement.movement_type).label" :dot="false" />
                <p v-if="movement.reference_number" class="mt-1.5 font-mono text-[11px] font-semibold text-slate-700">{{ movement.reference_number }}</p>
                <p v-if="movement.batch_code" class="mt-0.5 text-[11px] text-slate-500">Batch {{ movement.batch_code }}</p>
                <p v-if="movement.serial_number" class="mt-0.5 font-mono text-[11px] text-slate-500">{{ movement.serial_number }}</p>
                <p v-else-if="movement.notes" class="mt-0.5 max-w-[180px] text-[11px] leading-snug text-slate-500">{{ movement.notes }}</p>
              </td>
              <td class="table-td">
                <p class="max-w-[220px] font-semibold text-slate-900">{{ movement.product_name }}</p>
                <p class="mt-0.5 text-sm text-slate-600">{{ movement.variant_name }}</p>
                <p class="mt-0.5 font-mono text-[11px] text-slate-500">{{ movement.variant_sku }}</p>
              </td>
              <td class="table-td whitespace-nowrap">
                <p class="font-medium text-slate-800">{{ movement.location_name }}</p>
                <p class="font-mono text-[11px] text-slate-500">{{ movement.location_code }}</p>
              </td>
              <td class="table-td whitespace-nowrap text-right">
                <span v-if="movement.quantity_delta > 0" class="inline-flex items-center gap-1 font-bold text-emerald-700">
                  <ArrowDownLeft class="h-3.5 w-3.5" />
                  +{{ formatNumber(movement.quantity_delta) }}
                </span>
                <span v-else class="text-slate-400">—</span>
              </td>
              <td class="table-td whitespace-nowrap text-right">
                <span v-if="movement.quantity_delta < 0" class="inline-flex items-center gap-1 font-bold text-rose-700">
                  <ArrowUpRight class="h-3.5 w-3.5" />
                  {{ formatNumber(Math.abs(movement.quantity_delta)) }}
                </span>
                <span v-else class="text-slate-400">—</span>
              </td>
              <td class="table-td whitespace-nowrap text-right text-slate-700">{{ formatRupiah(movement.unit_cost) }}</td>
              <td class="table-td whitespace-nowrap text-right font-semibold" :class="movement.value_delta < 0 ? 'text-rose-700' : 'text-slate-800'">
                {{ movement.value_delta < 0 ? '−' : '' }}{{ formatRupiah(Math.abs(movement.value_delta)) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <AppPagination v-if="!loading && !error" :meta="meta" @update:page="load" />
    </section>
  </div>
</template>
