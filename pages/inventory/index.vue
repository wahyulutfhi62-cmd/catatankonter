<script setup lang="ts">
import {
  AlertCircle, ArrowRight, Boxes, CircleAlert, CircleDollarSign, History, MapPin, RefreshCw, Search, SlidersHorizontal,
  TriangleAlert, X,
} from '@lucide/vue'
import type { CategoryRow, InventoryRow, InventorySummary, Paginated } from '~/types'

definePageMeta({ middleware: 'permission', permissions: ['inventory:read'], title: 'Stok' })
useHead({ title: 'Stok — Lokasi' })

const { user, can } = useAuth()
const api = useApi()
const toast = useToast()

interface InventoryResponse extends Paginated<InventoryRow> {
  summary: InventorySummary
}

const items = ref<InventoryRow[]>([])
const meta = ref({ page: 1, pageSize: 10, total: 0, totalPages: 1 })
const summary = ref<InventorySummary | null>(null)
const categories = ref<CategoryRow[]>([])
const loading = ref(true)
const error = ref('')

const accessibleLocations = computed(() => user.value?.locations ?? [])

const filters = reactive({
  q: '',
  location_id: '',
  category_id: '',
  stock_status: '',
})

const hasActiveFilter = computed(() => Boolean(filters.q || filters.location_id || filters.category_id || filters.stock_status))

const minModalOpen = ref(false)
const minTarget = ref<InventoryRow | null>(null)

async function load(page = meta.value.page) {
  loading.value = true
  error.value = ''
  try {
    const response = await api.get<InventoryResponse>('/api/inventory', {
      page,
      pageSize: meta.value.pageSize,
      q: filters.q.trim() || undefined,
      location_id: filters.location_id || undefined,
      category_id: filters.category_id || undefined,
      stock_status: filters.stock_status || undefined,
    })
    items.value = response.items
    meta.value = response.meta
    summary.value = response.summary
  } catch (err) {
    error.value = extractApiError(err, 'Gagal memuat data stok.').message
  } finally {
    loading.value = false
  }
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(() => filters.q, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => { void load(1) }, 350)
})
watch(() => [filters.location_id, filters.category_id, filters.stock_status], () => { void load(1) })
onBeforeUnmount(() => { if (searchTimer) clearTimeout(searchTimer) })

function resetFilters() {
  filters.q = ''
  filters.location_id = accessibleLocations.value.length === 1 ? accessibleLocations.value[0]!.id : ''
  filters.category_id = ''
  filters.stock_status = ''
  void load(1)
}

async function loadCategories() {
  try {
    const response = await api.get<{ items: CategoryRow[] }>('/api/categories', { pageSize: 100, status: 'active' })
    categories.value = response.items
  } catch {
    categories.value = []
  }
}

function stockStatus(row: InventoryRow) {
  if (row.qty_on_hand === 0) {
    return row.min_stock > 0
      ? { tone: 'danger' as const, label: 'Habis' }
      : { tone: 'neutral' as const, label: 'Kosong' }
  }
  if (row.min_stock > 0 && row.qty_on_hand <= row.min_stock) return { tone: 'warning' as const, label: 'Menipis' }
  return { tone: 'success' as const, label: 'Aman' }
}

function openMinStock(row: InventoryRow) {
  minTarget.value = row
  minModalOpen.value = true
}

async function handleMinStockSaved(minStock: number) {
  const target = minTarget.value
  minModalOpen.value = false
  toast.success('Stok minimum diperbarui', target ? `${target.product_name} — ${target.variant_name} di ${target.location_name}: ${formatNumber(minStock)} ${target.unit_symbol}` : undefined)
  await load(meta.value.page)
}

onMounted(() => {
  const route = useRoute()
  const initialStatus = route.query.stock_status
  if (initialStatus === 'in_stock' || initialStatus === 'low' || initialStatus === 'out') filters.stock_status = initialStatus
  if (accessibleLocations.value.length === 1) filters.location_id = accessibleLocations.value[0]!.id
  void loadCategories()
  void load(1)
})
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p class="section-eyebrow">Persediaan</p>
        <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Stok per lokasi</h2>
        <p class="mt-1.5 text-sm text-slate-500">Pantau stok fisik, stok dipesan, dan nilai persediaan berdasarkan harga pokok (FIFO) di setiap lokasi dalam cakupan Anda.</p>
      </div>
      <NuxtLink to="/inventory/movements" class="btn-secondary shrink-0">
        <History class="h-4 w-4" />
        Kartu stok
      </NuxtLink>
    </div>

    <!-- Ringkasan -->
    <div v-if="summary" class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <div class="card p-5">
        <div class="flex items-start justify-between gap-3">
          <p class="text-sm font-medium text-slate-500">Unit di tangan</p>
          <span class="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700"><Boxes class="h-[18px] w-[18px]" /></span>
        </div>
        <p class="mt-4 text-2xl font-bold tracking-tight text-slate-900">{{ formatNumber(summary.total_on_hand) }}</p>
        <p class="mt-1.5 text-xs text-slate-500">{{ formatNumber(summary.total_reserved) }} dipesan · {{ formatNumber(summary.total_available ?? 0) }} tersedia</p>
      </div>
      <div class="card p-5">
        <div class="flex items-start justify-between gap-3">
          <p class="text-sm font-medium text-slate-500">Nilai stok (HPP)</p>
          <span class="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><CircleDollarSign class="h-[18px] w-[18px]" /></span>
        </div>
        <p class="mt-4 text-2xl font-bold tracking-tight text-slate-900">{{ formatRupiah(summary.total_value) }}</p>
        <p class="mt-1.5 text-xs text-slate-500">Berdasarkan sisa batch × harga beli</p>
      </div>
      <div class="card p-5">
        <div class="flex items-start justify-between gap-3">
          <p class="text-sm font-medium text-slate-500">Stok menipis</p>
          <span class="grid h-10 w-10 place-items-center rounded-xl bg-amber-50 text-amber-700"><TriangleAlert class="h-[18px] w-[18px]" /></span>
        </div>
        <p class="mt-4 text-2xl font-bold tracking-tight text-slate-900">{{ formatNumber(summary.low_stock_count) }}</p>
        <p class="mt-1.5 text-xs text-slate-500">Stok fisik ≤ batas minimum</p>
      </div>
      <div class="card p-5">
        <div class="flex items-start justify-between gap-3">
          <p class="text-sm font-medium text-slate-500">Stok habis</p>
          <span class="grid h-10 w-10 place-items-center rounded-xl bg-rose-50 text-rose-600"><CircleAlert class="h-[18px] w-[18px]" /></span>
        </div>
        <p class="mt-4 text-2xl font-bold tracking-tight text-slate-900">{{ formatNumber(summary.out_of_stock_count) }}</p>
        <p class="mt-1.5 text-xs text-slate-500">Stok 0 dengan batas minimum terisi</p>
      </div>
    </div>

    <section class="card overflow-hidden">
      <div class="flex flex-col gap-3 border-b border-slate-100 p-4 xl:flex-row xl:items-center xl:p-5">
        <div class="relative flex-1 xl:max-w-sm">
          <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input v-model="filters.q" type="search" class="input pl-10" placeholder="Cari produk, varian, atau SKU..." aria-label="Cari stok">
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <select v-if="accessibleLocations.length > 1" v-model="filters.location_id" class="input w-auto min-w-[160px]" aria-label="Filter lokasi">
            <option value="">Semua lokasi</option>
            <option v-for="location in accessibleLocations" :key="location.id" :value="location.id">{{ location.name }} ({{ location.code }})</option>
          </select>
          <select v-model="filters.category_id" class="input w-auto min-w-[150px]" aria-label="Filter kategori">
            <option value="">Semua kategori</option>
            <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
          </select>
          <select v-model="filters.stock_status" class="input w-auto min-w-[140px]" aria-label="Filter status stok">
            <option value="">Semua status</option>
            <option value="in_stock">Ada stok</option>
            <option value="low">Menipis</option>
            <option value="out">Habis</option>
          </select>
          <button v-if="hasActiveFilter" type="button" class="btn-ghost btn-sm text-slate-500" @click="resetFilters">
            <X class="h-3.5 w-3.5" />
            Reset
          </button>
        </div>
      </div>

      <div v-if="error && !loading" class="flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex items-start gap-3">
          <AlertCircle class="mt-0.5 h-5 w-5 shrink-0 text-rose-500" />
          <div>
            <p class="text-sm font-semibold text-slate-900">Data stok belum dapat dimuat</p>
            <p class="mt-1 text-sm text-slate-500">{{ error }}</p>
          </div>
        </div>
        <button type="button" class="btn-secondary shrink-0" @click="load(meta.page)">
          <RefreshCw class="h-4 w-4" />
          Coba lagi
        </button>
      </div>

      <div v-else-if="loading" class="overflow-hidden">
        <div v-for="row in 5" :key="row" class="flex animate-pulse items-center gap-4 border-b border-slate-100 px-5 py-5 last:border-0">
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
        :title="hasActiveFilter ? 'Tidak ada stok yang cocok' : 'Belum ada data stok'"
        :description="hasActiveFilter ? 'Coba ubah kata kunci atau reset filter.' : 'Stok akan muncul setelah penerimaan barang diposting.'"
      >
        <template #icon><Boxes class="h-6 w-6" /></template>
        <template #action>
          <button v-if="hasActiveFilter" type="button" class="btn-secondary" @click="resetFilters">Reset filter</button>
          <NuxtLink v-else-if="can('receipts:read')" to="/receipts" class="btn-primary">
            Lihat penerimaan
            <ArrowRight class="h-4 w-4" />
          </NuxtLink>
        </template>
      </EmptyState>

      <div v-else class="overflow-x-auto">
        <table class="min-w-full divide-y divide-slate-100">
          <thead class="bg-slate-50/70">
            <tr>
              <th class="table-th">Produk &amp; varian</th>
              <th class="table-th">Lokasi</th>
              <th class="table-th text-right">Stok fisik</th>
              <th class="table-th text-right">Dipesan</th>
              <th class="table-th text-right">Tersedia</th>
              <th class="table-th text-right">Min. stok</th>
              <th class="table-th text-right">Nilai stok</th>
              <th class="table-th">Status</th>
              <th class="table-th text-right">Aksi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="row in items" :key="`${row.id}:${row.location_id}`" class="transition hover:bg-slate-50/60">
              <td class="table-td">
                <div class="min-w-[220px]">
                  <p class="font-semibold text-slate-900">{{ row.product_name }}</p>
                  <p class="mt-0.5 text-sm text-slate-600">{{ row.variant_name }}</p>
                  <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span class="font-mono text-[11px] text-slate-500">{{ row.variant_sku }}</span>
                    <span v-if="row.is_serialized" class="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700 ring-1 ring-inset ring-violet-600/10">Serial</span>
                    <span v-if="row.is_batch_tracked" class="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-inset ring-sky-600/10">Batch</span>
                    <span v-if="row.product_status !== 'active' || !row.variant_active" class="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">Nonaktif</span>
                  </div>
                </div>
              </td>
              <td class="table-td">
                <div class="flex items-center gap-2 whitespace-nowrap">
                  <MapPin class="h-4 w-4 shrink-0 text-slate-400" />
                  <div>
                    <p class="font-medium text-slate-800">{{ row.location_name }}</p>
                    <p class="font-mono text-[11px] text-slate-500">{{ row.location_code }}</p>
                  </div>
                </div>
              </td>
              <td class="table-td whitespace-nowrap text-right">
                <span class="text-base font-bold text-slate-900">{{ formatNumber(row.qty_on_hand) }}</span>
                <span class="ml-1 text-xs text-slate-500">{{ row.unit_symbol }}</span>
              </td>
              <td class="table-td whitespace-nowrap text-right">
                <span v-if="row.qty_reserved > 0" class="font-semibold text-amber-700">{{ formatNumber(row.qty_reserved) }}</span>
                <span v-else class="text-slate-400">—</span>
              </td>
              <td class="table-td whitespace-nowrap text-right font-semibold text-slate-800">{{ formatNumber(row.qty_available) }}</td>
              <td class="table-td whitespace-nowrap text-right">
                <span class="inline-flex items-center justify-end gap-1.5">
                  <span :class="row.min_stock > 0 ? 'font-semibold text-slate-800' : 'text-slate-400'">{{ formatNumber(row.min_stock) }}</span>
                  <button
                    v-if="can('inventory:write')"
                    type="button"
                    class="icon-btn h-7 w-7"
                    :aria-label="`Atur stok minimum ${row.product_name} di ${row.location_name}`"
                    title="Atur stok minimum"
                    @click="openMinStock(row)"
                  >
                    <SlidersHorizontal class="h-3.5 w-3.5" />
                  </button>
                </span>
              </td>
              <td class="table-td whitespace-nowrap text-right font-medium text-slate-800">{{ formatRupiah(row.stock_value) }}</td>
              <td class="table-td">
                <StatusBadge :tone="stockStatus(row).tone" :label="stockStatus(row).label" />
              </td>
              <td class="table-td text-right">
                <NuxtLink
                  :to="{ path: '/inventory/movements', query: { variant_id: row.id, location_id: row.location_id } }"
                  class="btn-ghost btn-sm"
                >
                  <History class="h-3.5 w-3.5" />
                  Kartu stok
                </NuxtLink>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <AppPagination v-if="!loading && !error" :meta="meta" @update:page="load" />
    </section>

    <MinStockModal :open="minModalOpen" :row="minTarget" @close="minModalOpen = false" @saved="handleMinStockSaved" />
  </div>
</template>
