<script setup lang="ts">
import {
  AlertCircle, ArrowLeftRight, ArrowRight, Eye, Plus, RefreshCw, Search, X,
} from '@lucide/vue'
import type { Paginated, TransferRow, TransferStatus } from '~/types'

definePageMeta({ middleware: 'permission', permissions: ['transfers:read'], title: 'Transfer Stok' })
useHead({ title: 'Transfer Stok — Lokasi' })

const { user, can } = useAuth()
const api = useApi()

const items = ref<TransferRow[]>([])
const meta = ref({ page: 1, pageSize: 10, total: 0, totalPages: 1 })
const loading = ref(true)
const error = ref('')

const accessibleLocations = computed(() => user.value?.locations ?? [])
const filters = reactive({ q: '', status: '', location_id: '' })
const hasActiveFilter = computed(() => Boolean(filters.q || filters.status || filters.location_id))

async function load(page = meta.value.page) {
  loading.value = true
  error.value = ''
  try {
    const response = await api.get<Paginated<TransferRow>>('/api/transfers', {
      page,
      pageSize: meta.value.pageSize,
      q: filters.q.trim() || undefined,
      status: filters.status || undefined,
      location_id: filters.location_id || undefined,
    })
    items.value = response.items
    meta.value = response.meta
  } catch (err) {
    error.value = extractApiError(err, 'Gagal memuat daftar transfer.').message
  } finally {
    loading.value = false
  }
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(() => filters.q, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => { void load(1) }, 350)
})
watch(() => [filters.status, filters.location_id], () => { void load(1) })
onBeforeUnmount(() => { if (searchTimer) clearTimeout(searchTimer) })

function resetFilters() {
  filters.q = ''
  filters.status = ''
  filters.location_id = ''
  void load(1)
}

function statusMeta(status: TransferStatus) {
  if (status === 'requested') return { tone: 'warning' as const, label: 'Menunggu persetujuan' }
  if (status === 'approved') return { tone: 'info' as const, label: 'Disetujui' }
  if (status === 'in_transit') return { tone: 'brand' as const, label: 'Dalam perjalanan' }
  if (status === 'received') return { tone: 'success' as const, label: 'Diterima' }
  if (status === 'rejected') return { tone: 'danger' as const, label: 'Ditolak' }
  return { tone: 'neutral' as const, label: 'Dibatalkan' }
}

onMounted(() => { void load(1) })
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p class="section-eyebrow">Persediaan</p>
        <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Transfer stok</h2>
        <p class="mt-1.5 text-sm text-slate-500">Pindahkan barang antar lokasi dengan alur pengajuan, persetujuan, pengiriman, dan penerimaan yang tercatat.</p>
      </div>
      <NuxtLink v-if="can('transfers:write')" to="/transfers/new" class="btn-primary shrink-0">
        <Plus class="h-4 w-4" />
        Ajukan transfer
      </NuxtLink>
    </div>

    <section class="card overflow-hidden">
      <div class="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:p-5">
        <div class="relative flex-1 sm:max-w-sm">
          <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input v-model="filters.q" type="search" class="input pl-10" placeholder="Cari nomor transfer, lokasi, catatan..." aria-label="Cari transfer">
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <select v-if="accessibleLocations.length > 1" v-model="filters.location_id" class="input w-auto min-w-[160px]" aria-label="Filter lokasi">
            <option value="">Semua lokasi</option>
            <option v-for="location in accessibleLocations" :key="location.id" :value="location.id">{{ location.name }} ({{ location.code }})</option>
          </select>
          <select v-model="filters.status" class="input w-auto min-w-[170px]" aria-label="Filter status">
            <option value="">Semua status</option>
            <option value="requested">Menunggu persetujuan</option>
            <option value="approved">Disetujui</option>
            <option value="in_transit">Dalam perjalanan</option>
            <option value="received">Diterima</option>
            <option value="rejected">Ditolak</option>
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
            <p class="text-sm font-semibold text-slate-900">Daftar transfer belum dapat dimuat</p>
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
        :title="hasActiveFilter ? 'Tidak ada transfer yang cocok' : 'Belum ada transfer stok'"
        :description="hasActiveFilter ? 'Coba ubah kata kunci atau reset filter.' : 'Ajukan transfer untuk memindahkan stok dari gudang ke counter atau antar lokasi.'"
      >
        <template #icon><ArrowLeftRight class="h-6 w-6" /></template>
        <template #action>
          <button v-if="hasActiveFilter" type="button" class="btn-secondary" @click="resetFilters">Reset filter</button>
          <NuxtLink v-else-if="can('transfers:write')" to="/transfers/new" class="btn-primary">
            <Plus class="h-4 w-4" />
            Ajukan transfer
          </NuxtLink>
        </template>
      </EmptyState>

      <div v-else class="overflow-x-auto">
        <table class="min-w-full divide-y divide-slate-100">
          <thead class="bg-slate-50/70">
            <tr>
              <th class="table-th">Dokumen</th>
              <th class="table-th">Rute</th>
              <th class="table-th text-right">Item / unit</th>
              <th class="table-th text-right">Nilai HPP</th>
              <th class="table-th">Status</th>
              <th class="table-th hidden xl:table-cell">Diajukan</th>
              <th class="table-th text-right">Aksi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="transfer in items" :key="transfer.id" class="transition hover:bg-slate-50/60">
              <td class="table-td">
                <NuxtLink :to="`/transfers/${transfer.id}`" class="group inline-flex items-center gap-2">
                  <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl" :class="transfer.status === 'in_transit' || transfer.status === 'approved' ? 'bg-sky-50 text-sky-700' : transfer.status === 'requested' ? 'bg-amber-50 text-amber-700' : transfer.status === 'received' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'">
                    <ArrowLeftRight class="h-[18px] w-[18px]" />
                  </span>
                  <span>
                    <span class="block font-mono text-sm font-semibold text-slate-900 group-hover:text-brand-700">{{ transfer.transfer_number }}</span>
                    <span class="mt-0.5 block max-w-[200px] truncate text-xs text-slate-500">{{ transfer.notes || 'Tanpa catatan' }}</span>
                  </span>
                </NuxtLink>
              </td>
              <td class="table-td">
                <div class="flex flex-wrap items-center gap-1.5 text-sm">
                  <div>
                    <p class="font-medium text-slate-800">{{ transfer.from_name }}</p>
                    <p class="font-mono text-[11px] text-slate-500">{{ transfer.from_code }}</p>
                  </div>
                  <ArrowRight class="h-4 w-4 shrink-0 text-slate-400" />
                  <div>
                    <p class="font-medium text-slate-800">{{ transfer.to_name }}</p>
                    <p class="font-mono text-[11px] text-slate-500">{{ transfer.to_code }}</p>
                  </div>
                </div>
              </td>
              <td class="table-td whitespace-nowrap text-right">
                <p class="text-sm font-semibold text-slate-800">{{ formatNumber(transfer.total_quantity) }} unit</p>
                <p class="mt-0.5 text-xs text-slate-500">{{ formatNumber(transfer.item_count) }} baris</p>
              </td>
              <td class="table-td whitespace-nowrap text-right">
                <span v-if="transfer.total_cost > 0" class="font-semibold text-slate-900">{{ formatRupiah(transfer.total_cost) }}</span>
                <span v-else class="text-xs text-slate-400">Dihitung saat kirim</span>
              </td>
              <td class="table-td">
                <StatusBadge :tone="statusMeta(transfer.status).tone" :label="statusMeta(transfer.status).label" />
                <p v-if="transfer.status === 'rejected' && transfer.rejection_reason" class="mt-1 max-w-[180px] truncate text-[11px] text-rose-600">{{ transfer.rejection_reason }}</p>
              </td>
              <td class="table-td hidden whitespace-nowrap xl:table-cell">
                <p class="text-xs text-slate-600">{{ formatShortDate(transfer.requested_at) }}</p>
                <p class="mt-0.5 text-[11px] text-slate-400">{{ transfer.requested_by_name || 'Sistem' }}</p>
              </td>
              <td class="table-td text-right">
                <NuxtLink :to="`/transfers/${transfer.id}`" class="btn-ghost btn-sm">
                  <Eye class="h-3.5 w-3.5" />
                  Detail
                </NuxtLink>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <AppPagination v-if="!loading && !error" :meta="meta" @update:page="load" />
    </section>
  </div>
</template>
