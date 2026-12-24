<script setup lang="ts">
import { AlertCircle, Plus, RefreshCw, Search, Timer, User, X } from '@lucide/vue'
import type { Paginated } from '~/types'

definePageMeta({ middleware: 'permission', permissions: ['reservations:read'], title: 'Reservasi 24 Jam' })
useHead({ title: 'Reservasi 24 Jam — Point of Sale' })

const { user, can } = useAuth()
const api = useApi()

const reservations = ref<any[]>([])
const meta = ref({ page: 1, pageSize: 10, total: 0, totalPages: 1 })
const loading = ref(true)
const error = ref('')
const filters = reactive({ q: '', status: 'active', location_id: '' })
const accessibleLocations = computed(() => user.value?.locations ?? [])
const selectedLocation = computed(() => filters.location_id || accessibleLocations.value[0]?.id || '')

const hasActiveFilter = computed(() => Boolean(filters.q || filters.status || filters.location_id))
let searchTimer: ReturnType<typeof setTimeout> | undefined

async function loadReservations(page = meta.value.page) {
  loading.value = true
  error.value = ''
  try {
    const response = await api.get<Paginated<any>>('/api/reservations', {
      page, pageSize: meta.value.pageSize,
      q: filters.q.trim() || undefined,
      status: filters.status || undefined,
      location_id: filters.location_id || undefined,
    })
    reservations.value = response.items
    meta.value = response.meta
  } catch (err) {
    error.value = extractApiError(err, 'Gagal memuat daftar reservasi.').message
  } finally {
    loading.value = false
  }
}

watch(() => filters.q, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => { void loadReservations(1) }, 350)
})
watch(() => [filters.status, filters.location_id], async () => { await loadReservations(1) })
onBeforeUnmount(() => { if (searchTimer) clearTimeout(searchTimer) })

function resetFilters() {
  filters.q = ''
  filters.status = 'active'
  filters.location_id = ''
  void loadReservations(1)
}

onMounted(async () => { await loadReservations(1) })

function formatShortDate(value: string | null | undefined) {
  if (!value) return '-'
  return new Date(value).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p class="section-eyebrow">Point of Sale</p>
        <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Reservasi 24 jam</h2>
        <p class="mt-1.5 text-sm text-slate-500">Harga dikunci selama 24 jam. Stok dicadangkan saat reservasi dibuat.</p>
      </div>
      <NuxtLink to="/pos/reservations/new" class="btn-primary shrink-0" v-if="can('reservations:write')">
        <Timer class="h-4 w-4" />
        Reservasi baru
      </NuxtLink>
    </div>

    <section class="card overflow-hidden">
      <div class="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:p-5">
        <div class="relative flex-1 sm:max-w-sm">
          <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input v-model="filters.q" type="search" class="input pl-10" placeholder="Cari nomor reservasi, pelanggan..." aria-label="Cari reservasi">
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <select v-model="filters.status" class="input w-auto min-w-[150px]" aria-label="Filter status">
            <option value="active">Aktif</option>
            <option value="completed">Selesai</option>
            <option value="expired">Kedaluwarsa</option>
            <option value="cancelled">Dibatalkan</option>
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
            <p class="text-sm font-semibold text-slate-900">Daftar reservasi belum dapat dimuat</p>
            <p class="mt-1 text-sm text-slate-500">{{ error }}</p>
          </div>
        </div>
        <button type="button" class="btn-secondary shrink-0" @click="loadReservations(meta.page)">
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

      <EmptyState v-else-if="reservations.length === 0" :title="hasActiveFilter ? 'Tidak ada reservasi yang cocok' : 'Belum ada reservasi'" :description="hasActiveFilter ? 'Coba ubah kata kunci atau reset filter.' : 'Buat reservasi pertama untuk cadangkan stok 24 jam.'">
        <template #icon><Timer class="h-6 w-6" /></template>
        <template #action>
          <button v-if="hasActiveFilter" type="button" class="btn-secondary" @click="resetFilters">Reset filter</button>
          <NuxtLink v-else-if="can('reservations:write')" to="/pos/reservations/new" class="btn-primary">
            <Timer class="h-4 w-4" />
            Reservasi baru
          </NuxtLink>
        </template>
      </EmptyState>

      <div v-else class="overflow-x-auto">
        <table class="min-w-full divide-y divide-slate-100">
          <thead class="bg-slate-50/70">
            <tr>
              <th class="table-th">Dokumen</th>
              <th class="table-th">Pelanggan</th>
              <th class="table-th">Lokasi</th>
              <th class="table-th text-right">Item / unit</th>
              <th class="table-th text-right">Total terkunci</th>
              <th class="table-th">Expired</th>
              <th class="table-th">Status</th>
              <th class="table-th text-right">Aksi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="reservation in reservations" :key="reservation.id" class="transition hover:bg-slate-50/60">
              <td class="table-td">
                <NuxtLink :to="`/pos/reservations/${reservation.id}`" class="group inline-flex items-center gap-2">
                  <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl" :class="reservation.status === 'active' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-500'">
                    <Timer class="h-[18px] w-[18px]" />
                  </span>
                  <span>
                    <span class="block font-mono text-sm font-semibold text-slate-900 group-hover:text-brand-700">{{ reservation.reservation_number }}</span>
                    <span class="mt-0.5 block max-w-[200px] truncate text-xs text-slate-500">{{ reservation.customer_name || 'Pelanggan Umum' }}</span>
                  </span>
                </NuxtLink>
              </td>
              <td class="table-td">
                <p class="font-medium text-slate-800">{{ reservation.customer_name || 'Pelanggan Umum' }}</p>
                <p class="font-mono text-[11px] text-slate-500">{{ reservation.customer_phone ?? '-' }}</p>
              </td>
              <td class="table-td">
                <p class="font-medium text-slate-800">{{ reservation.location_name }}</p>
                <p class="font-mono text-[11px] text-slate-500">{{ reservation.location_code }}</p>
              </td>
              <td class="table-td whitespace-nowrap text-right">
                <p class="text-sm font-semibold text-slate-800">{{ formatNumber(reservation.total_quantity) }} unit</p>
                <p class="mt-0.5 text-xs text-slate-500">{{ formatNumber(reservation.item_count) }} baris</p>
              </td>
              <td class="table-td whitespace-nowrap text-right">
                <span class="font-semibold text-slate-900">{{ formatRupiah(reservation.total_amount) }}</span>
                <p class="mt-0.5 text-xs text-slate-500">Harga terkunci</p>
              </td>
              <td class="table-td whitespace-nowrap">
                <p class="text-xs font-semibold" :class="reservation.status === 'active' ? 'text-brand-700' : 'text-slate-600'">{{ formatShortDate(reservation.expires_at) }}</p>
              </td>
              <td class="table-td">
                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold uppercase"
                  :class="reservation.status === 'active' ? 'bg-amber-50 text-amber-700' : reservation.status === 'completed' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'">
                  {{ reservation.status === 'active' ? 'Aktif' : reservation.status === 'completed' ? 'Selesai' : reservation.status === 'expired' ? 'Kedaluwarsa' : 'Dibatalkan' }}
                </span>
              </td>
              <td class="table-td text-right">
                <NuxtLink :to="`/pos/reservations/${reservation.id}`" class="btn-ghost btn-sm">
                  <User class="h-3.5 w-3.5" />
                  Detail
                </NuxtLink>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <AppPagination v-if="!loading && !error" :meta="meta" @update:page="loadReservations" />
    </section>
  </div>
</template>
