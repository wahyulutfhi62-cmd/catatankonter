<script setup lang="ts">
import {
  AlertCircle, Plus, RefreshCw, Search, ShoppingCart, Timer, User, X,
} from '@lucide/vue'
import type { Paginated } from '~/types'

definePageMeta({ middleware: 'permission', permissions: ['shifts:read', 'sales:read'], title: 'Point of Sale' })
useHead({ title: 'Point of Sale — Lokasi' })

const { user, can } = useAuth()
const api = useApi()

const activeShift = ref<any>(null)
const sales = ref<any[]>([])
const meta = ref({ page: 1, pageSize: 10, total: 0, totalPages: 1 })
const loading = ref(true)
const savingShift = ref(false)
const error = ref('')
const shiftError = ref('')
const filters = reactive({ q: '', status: 'completed', location_id: '' })
const accessibleLocations = computed(() => user.value?.locations ?? [])
const selectedLocation = computed(() => filters.location_id || accessibleLocations.value[0]?.id || '')
const selectedLocationName = computed(() => accessibleLocations.value.find((l) => l.id === selectedLocation.value)?.name ?? '')

const hasActiveFilter = computed(() => Boolean(filters.q || filters.status || filters.location_id))

async function loadActiveShift() {
  shiftError.value = ''
  if (!selectedLocation.value) return
  try {
    const response = await api.get<{ id: string; status: string } | null>(
      `/api/shifts/active?location_id=${encodeURIComponent(selectedLocation.value)}`,
    )
    activeShift.value = response ?? null
  } catch {
    activeShift.value = null
  }
}

async function loadSales(page = meta.value.page) {
  loading.value = true
  error.value = ''
  try {
    const response = await api.get<Paginated<any>>('/api/sales', {
      page, pageSize: meta.value.pageSize,
      q: filters.q.trim() || undefined,
      status: filters.status || undefined,
      location_id: filters.location_id || undefined,
    })
    sales.value = response.items
    meta.value = response.meta
  } catch (err) {
    error.value = extractApiError(err, 'Gagal memuat daftar penjualan.').message
  } finally {
    loading.value = false
  }
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(() => filters.q, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => { void loadSales(1) }, 350)
})
watch(() => [filters.status, filters.location_id], async () => {
  await loadSales(1)
  await loadActiveShift()
})
onBeforeUnmount(() => { if (searchTimer) clearTimeout(searchTimer) })

function resetFilters() {
  filters.q = ''
  filters.status = 'completed'
  filters.location_id = ''
  void loadSales(1)
  void loadActiveShift()
}

async function openShift() {
  if (!selectedLocation.value) {
    error.value = 'Pilih lokasi terlebih dahulu.'
    return
  }
  const startingCash = prompt('Masukkan uang tunai awal shift:', '0')
  if (startingCash === null) return
  const amount = Number(startingCash)
  if (!Number.isFinite(amount) || amount < 0) {
    error.value = 'Uang tunai awal tidak valid.'
    return
  }
  savingShift.value = true
  shiftError.value = ''
  try {
    await api.post('/api/shifts', {
      location_id: selectedLocation.value,
      starting_cash: amount,
      notes: 'Buka shift',
    })
    await loadActiveShift()
  } catch (err) {
    shiftError.value = extractApiError(err, 'Gagal membuka shift.').message
  } finally {
    savingShift.value = false
  }
}

async function closeShift() {
  if (!activeShift.value?.id) return
  const notes = prompt('Catatan penutupan shift (opsional):', '')
  if (notes === null) return
  const ok = confirm('Tutup shift ini? Transaksi pada shift yang ditutup tidak dapat di-void.')
  if (!ok) return
  savingShift.value = true
  shiftError.value = ''
  try {
    await api.put(`/api/shifts/${activeShift.value.id}/close`, { notes: notes.trim() || null })
    await loadActiveShift()
  } catch (err) {
    shiftError.value = extractApiError(err, 'Gagal menutup shift.').message
  } finally {
    savingShift.value = false
  }
}

onMounted(async () => {
  await loadSales(1)
  await loadActiveShift()
})
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p class="section-eyebrow">Point of Sale</p>
        <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Kasir</h2>
        <p class="mt-1.5 text-sm text-slate-500">
          Buka shift, catat penjualan, dan kelola reservasi 24 jam di lokasi counter.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <select v-if="accessibleLocations.length > 1" v-model="filters.location_id" class="input w-auto min-w-[170px]" aria-label="Pilih lokasi">
          <option value="">Semua lokasi</option>
          <option v-for="location in accessibleLocations" :key="location.id" :value="location.id">{{ location.name }} ({{ location.code }})</option>
        </select>
        <button v-if="activeShift?.status === 'open' && can('shifts:close')" type="button" class="btn-secondary shrink-0" :disabled="savingShift" @click="closeShift">
          <X class="h-4 w-4" />
          Tutup shift
        </button>
        <button v-else-if="activeShift?.status !== 'open' && can('shifts:open')" type="button" class="btn-primary shrink-0" :disabled="savingShift" @click="openShift">
          <Plus class="h-4 w-4" />
          Buka shift
        </button>
        <NuxtLink v-if="can('sales:create') && activeShift?.status === 'open'" :to="{ path: '/pos/sales/new', query: selectedLocation ? { location_id: selectedLocation } : {} }" class="btn-secondary shrink-0">
          <ShoppingCart class="h-4 w-4" />
          Transaksi baru
        </NuxtLink>
        <NuxtLink v-if="can('reservations:write')" :to="{ path: '/pos/reservations/new', query: selectedLocation ? { location_id: selectedLocation } : {} }" class="btn-secondary shrink-0">
          <Timer class="h-4 w-4" />
          Reservasi 24 jam
        </NuxtLink>
      </div>
    </div>

    <div v-if="shiftError" class="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
      <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
      <p>{{ shiftError }}</p>
    </div>

    <div v-if="activeShift?.status !== 'open'" class="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
      <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
      <p>
        Belum ada shift terbuka{{ selectedLocationName ? ` di ${selectedLocationName}` : '' }}. Buka shift terlebih dahulu untuk melakukan transaksi penjualan. Reservasi 24 jam tetap dapat dibuat tanpa membuka shift.
      </p>
    </div>
    <div v-else class="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
      <ShoppingCart class="mt-0.5 h-4 w-4 shrink-0" />
      <p>Shift sedang terbuka{{ selectedLocationName ? ` di ${selectedLocationName}` : '' }}. Transaksi penjualan dapat dilakukan sampai shift ditutup.</p>
    </div>

    <section class="card overflow-hidden">
      <div class="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:p-5">
        <div class="relative flex-1 sm:max-w-sm">
          <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input v-model="filters.q" type="search" class="input pl-10" placeholder="Cari nomor penjualan, pelanggan..." aria-label="Cari penjualan">
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <select v-model="filters.status" class="input w-auto min-w-[150px]" aria-label="Filter status">
            <option value="completed">Selesai</option>
            <option value="voided">Dibatalkan</option>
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
            <p class="text-sm font-semibold text-slate-900">Daftar penjualan belum dapat dimuat</p>
            <p class="mt-1 text-sm text-slate-500">{{ error }}</p>
          </div>
        </div>
        <button type="button" class="btn-secondary shrink-0" @click="loadSales(meta.page)">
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

      <EmptyState v-else-if="sales.length === 0" :title="hasActiveFilter ? 'Tidak ada penjualan yang cocok' : 'Belum ada penjualan'" :description="hasActiveFilter ? 'Coba ubah kata kunci atau reset filter.' : 'Mulai transaksi penjualan pertama di shift ini.'">
        <template #icon><ShoppingCart class="h-6 w-6" /></template>
        <template #action>
          <button v-if="hasActiveFilter" type="button" class="btn-secondary" @click="resetFilters">Reset filter</button>
          <NuxtLink v-else-if="can('sales:create') && activeShift?.status === 'open'" :to="{ path: '/pos/sales/new', query: selectedLocation ? { location_id: selectedLocation } : {} }" class="btn-primary">
            <Plus class="h-4 w-4" />
            Transaksi baru
          </NuxtLink>
        </template>
      </EmptyState>

      <div v-else class="overflow-x-auto">
        <table class="min-w-full divide-y divide-slate-100">
          <thead class="bg-slate-50/70">
            <tr>
              <th class="table-th">Dokumen</th>
              <th class="table-th">Lokasi</th>
              <th class="table-th text-right">Item / unit</th>
              <th class="table-th text-right">Total</th>
              <th class="table-th">Metode</th>
              <th class="table-th">Status</th>
              <th class="table-th hidden xl:table-cell">Waktu</th>
              <th class="table-th text-right">Aksi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="sale in sales" :key="sale.id" class="transition hover:bg-slate-50/60">
              <td class="table-td">
                <NuxtLink :to="`/pos/sales/${sale.id}`" class="group inline-flex items-center gap-2">
                  <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl" :class="sale.status === 'voided' ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'">
                    <User class="h-[18px] w-[18px]" />
                  </span>
                  <span>
                    <span class="block font-mono text-sm font-semibold text-slate-900 group-hover:text-brand-700">{{ sale.sale_number }}</span>
                    <span class="mt-0.5 block max-w-[200px] truncate text-xs text-slate-500">{{ sale.customer_name || 'Pelanggan Umum' }}</span>
                  </span>
                </NuxtLink>
              </td>
              <td class="table-td">
                <p class="font-medium text-slate-800">{{ sale.location_name }}</p>
                <p class="font-mono text-[11px] text-slate-500">{{ sale.location_code }}</p>
              </td>
              <td class="table-td whitespace-nowrap text-right">
                <p class="text-sm font-semibold text-slate-800">{{ formatNumber(sale.total_quantity) }} unit</p>
                <p class="mt-0.5 text-xs text-slate-500">{{ formatNumber(sale.item_count) }} baris</p>
              </td>
              <td class="table-td whitespace-nowrap text-right">
                <span class="font-semibold text-slate-900">{{ formatRupiah(sale.total_amount) }}</span>
              </td>
              <td class="table-td">
                <span class="text-xs font-medium" :class="sale.payment_method === 'cash' ? 'text-slate-700' : 'text-brand-700'">{{ paymentMethodLabel(sale.payment_method) }}</span>
              </td>
              <td class="table-td">
                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold uppercase" :class="sale.status === 'voided' ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'">
                  {{ sale.status === 'voided' ? 'Dibatalkan' : 'Selesai' }}
                </span>
              </td>
              <td class="table-td hidden whitespace-nowrap xl:table-cell">
                <p class="text-xs text-slate-600">{{ formatShortDate(sale.created_at) }}</p>
              </td>
              <td class="table-td text-right">
                <NuxtLink :to="`/pos/sales/${sale.id}`" class="btn-ghost btn-sm">
                  <User class="h-3.5 w-3.5" />
                  Detail
                </NuxtLink>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <AppPagination v-if="!loading && !error" :meta="meta" @update:page="loadSales" />
    </section>
  </div>
</template>
