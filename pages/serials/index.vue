<script setup lang="ts">
import { AlertCircle, MapPin, Printer, QrCode, RefreshCw, ScanLine, Search, X } from '@lucide/vue'
import type { Paginated, QrTargetType, SerialRow } from '~/types'

definePageMeta({ middleware: 'permission', permissions: ['inventory:read'], title: 'Nomor Seri' })
useHead({ title: 'Nomor Seri — Lokasi' })

const { user, can } = useAuth()
const api = useApi()

const items = ref<SerialRow[]>([])
const meta = ref({ page: 1, pageSize: 10, total: 0, totalPages: 1 })
const loading = ref(true)
const error = ref('')

const filters = reactive({ q: '', location_id: '', status: '' })
const accessibleLocations = computed(() => user.value?.locations ?? [])
const hasActiveFilter = computed(() => Boolean(filters.q || filters.location_id || filters.status))

const selectedIds = ref<string[]>([])
const qrOpen = ref(false)
const qrItems = ref<Array<{ type: QrTargetType; code: string }>>([])
const qrTitle = ref('Label QR')

const selectableItems = computed(() => items.value.filter((serial) => serial.status === 'in_stock'))
const allSelectedOnPage = computed(() =>
  selectableItems.value.length > 0 && selectableItems.value.every((serial) => selectedIds.value.includes(serial.id)),
)

async function load(page = meta.value.page) {
  loading.value = true
  error.value = ''
  selectedIds.value = []
  try {
    const response = await api.get<Paginated<SerialRow>>('/api/inventory/serials', {
      page,
      pageSize: meta.value.pageSize,
      q: filters.q.trim() || undefined,
      location_id: filters.location_id || undefined,
      status: filters.status || undefined,
    })
    items.value = response.items
    meta.value = response.meta
  } catch (err) {
    error.value = extractApiError(err, 'Gagal memuat daftar nomor seri.').message
  } finally {
    loading.value = false
  }
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(() => filters.q, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => { void load(1) }, 350)
})
watch(() => [filters.location_id, filters.status], () => { void load(1) })
onBeforeUnmount(() => { if (searchTimer) clearTimeout(searchTimer) })

function resetFilters() {
  filters.q = ''
  filters.location_id = accessibleLocations.value.length === 1 ? accessibleLocations.value[0]!.id : ''
  filters.status = ''
  void load(1)
}

function statusMeta(status: SerialRow['status']) {
  if (status === 'in_stock') return { tone: 'success' as const, label: 'Tersedia' }
  if (status === 'reserved') return { tone: 'warning' as const, label: 'Dipesan transfer' }
  if (status === 'in_transit') return { tone: 'info' as const, label: 'Dalam perjalanan' }
  return { tone: 'neutral' as const, label: 'Terjual' }
}

function toggleSerial(serial: SerialRow) {
  if (serial.status !== 'in_stock') return
  selectedIds.value = selectedIds.value.includes(serial.id)
    ? selectedIds.value.filter((id) => id !== serial.id)
    : [...selectedIds.value, serial.id]
}

function toggleAllOnPage() {
  const ids = selectableItems.value.map((serial) => serial.id)
  if (allSelectedOnPage.value) {
    selectedIds.value = selectedIds.value.filter((id) => !ids.includes(id))
  } else {
    selectedIds.value = [...new Set([...selectedIds.value, ...ids])]
  }
}

function openSingleQr(serial: SerialRow) {
  qrItems.value = [{ type: 'serial', code: serial.serial_number }]
  qrTitle.value = `Label QR — ${serial.serial_number}`
  qrOpen.value = true
}

function openBulkQr() {
  const chosen = items.value.filter((serial) => selectedIds.value.includes(serial.id))
  if (chosen.length === 0) return
  qrItems.value = chosen.map((serial) => ({ type: 'serial' as const, code: serial.serial_number }))
  qrTitle.value = `Cetak ${chosen.length} label nomor seri`
  qrOpen.value = true
}

onMounted(() => {
  if (accessibleLocations.value.length === 1) filters.location_id = accessibleLocations.value[0]!.id
  void load(1)
})
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p class="section-eyebrow">Persediaan</p>
        <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Nomor seri &amp; IMEI</h2>
        <p class="mt-1.5 text-sm text-slate-500">Telusuri unit berserial, statusnya, dan cetak label QR untuk ditempel pada barang.</p>
      </div>
      <button
        v-if="can('qr:generate')"
        type="button"
        class="btn-primary shrink-0"
        :disabled="selectedIds.length === 0"
        @click="openBulkQr"
      >
        <Printer class="h-4 w-4" />
        Cetak label{{ selectedIds.length > 0 ? ` (${selectedIds.length})` : '' }}
      </button>
    </div>

    <section class="card overflow-hidden">
      <div class="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:p-5">
        <div class="relative flex-1 sm:max-w-md">
          <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input v-model="filters.q" type="search" class="input pl-10" placeholder="Cari nomor seri, produk, atau SKU..." aria-label="Cari nomor seri">
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <select v-if="accessibleLocations.length > 1" v-model="filters.location_id" class="input w-auto min-w-[150px]" aria-label="Filter lokasi">
            <option value="">Semua lokasi</option>
            <option v-for="location in accessibleLocations" :key="location.id" :value="location.id">{{ location.name }} ({{ location.code }})</option>
          </select>
          <select v-model="filters.status" class="input w-auto min-w-[150px]" aria-label="Filter status">
            <option value="">Semua status</option>
            <option value="in_stock">Tersedia</option>
            <option value="reserved">Dipesan transfer</option>
            <option value="in_transit">Dalam perjalanan</option>
            <option value="sold">Terjual</option>
          </select>
          <button v-if="hasActiveFilter" type="button" class="btn-ghost btn-sm text-slate-500" @click="resetFilters">
            <X class="h-3.5 w-3.5" />
            Reset
          </button>
        </div>
      </div>

      <div v-if="filters.status === 'in_transit'" class="border-b border-sky-100 bg-sky-50/70 px-5 py-3 text-xs text-sky-800">
        Nomor seri dalam perjalanan belum terikat ke lokasi mana pun, sehingga hanya terlihat oleh pengguna dengan akses semua lokasi (tanpa filter lokasi).
      </div>

      <div v-if="error && !loading" class="flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex items-start gap-3">
          <AlertCircle class="mt-0.5 h-5 w-5 shrink-0 text-rose-500" />
          <div>
            <p class="text-sm font-semibold text-slate-900">Daftar nomor seri belum dapat dimuat</p>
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
        :title="hasActiveFilter ? 'Tidak ada nomor seri yang cocok' : 'Belum ada nomor seri'"
        :description="hasActiveFilter ? 'Coba ubah kata kunci atau reset filter.' : 'Nomor seri tercatat saat penerimaan barang berserial diposting.'"
      >
        <template #icon><ScanLine class="h-6 w-6" /></template>
        <template v-if="hasActiveFilter" #action>
          <button type="button" class="btn-secondary" @click="resetFilters">Reset filter</button>
        </template>
      </EmptyState>

      <div v-else class="overflow-x-auto">
        <table class="min-w-full divide-y divide-slate-100">
          <thead class="bg-slate-50/70">
            <tr>
              <th v-if="can('qr:generate')" class="table-th w-10 pr-0">
                <input
                  type="checkbox"
                  class="h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-500"
                  :checked="allSelectedOnPage"
                  :disabled="selectableItems.length === 0"
                  aria-label="Pilih semua nomor seri tersedia di halaman ini"
                  @change="toggleAllOnPage"
                >
              </th>
              <th class="table-th">Nomor seri / IMEI</th>
              <th class="table-th">Produk &amp; varian</th>
              <th class="table-th">Lokasi</th>
              <th class="table-th">Status</th>
              <th class="table-th hidden xl:table-cell">Batch</th>
              <th class="table-th hidden lg:table-cell">Diterima</th>
              <th v-if="can('qr:read')" class="table-th text-right">Aksi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="serial in items" :key="serial.id" class="transition hover:bg-slate-50/60">
              <td v-if="can('qr:generate')" class="table-td w-10 pr-0">
                <input
                  type="checkbox"
                  class="h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-40"
                  :checked="selectedIds.includes(serial.id)"
                  :disabled="serial.status !== 'in_stock'"
                  :aria-label="`Pilih nomor seri ${serial.serial_number}`"
                  @change="toggleSerial(serial)"
                >
              </td>
              <td class="table-td">
                <p class="font-mono text-sm font-semibold tracking-wide text-slate-900">{{ serial.serial_number }}</p>
                <p v-if="serial.reserved_transfer_number" class="mt-1 text-[11px] text-amber-700">{{ serial.reserved_transfer_number }}</p>
              </td>
              <td class="table-td">
                <p class="max-w-[220px] font-semibold text-slate-900">{{ serial.product_name }}</p>
                <p class="mt-0.5 text-sm text-slate-600">{{ serial.variant_name }}</p>
                <p class="mt-0.5 font-mono text-[11px] text-slate-500">{{ serial.variant_sku }}</p>
              </td>
              <td class="table-td whitespace-nowrap">
                <div v-if="serial.location_name" class="flex items-center gap-2">
                  <MapPin class="h-4 w-4 shrink-0 text-slate-400" />
                  <div>
                    <p class="font-medium text-slate-800">{{ serial.location_name }}</p>
                    <p class="font-mono text-[11px] text-slate-500">{{ serial.location_code }}</p>
                  </div>
                </div>
                <span v-else class="text-xs text-slate-500">Dalam perjalanan</span>
              </td>
              <td class="table-td">
                <StatusBadge :tone="statusMeta(serial.status).tone" :label="statusMeta(serial.status).label" />
              </td>
              <td class="table-td hidden whitespace-nowrap text-xs text-slate-600 xl:table-cell">
                <span v-if="serial.batch_code" class="font-mono">{{ serial.batch_code }}</span>
                <span v-else class="text-slate-400">—</span>
                <p v-if="serial.expiry_date" class="mt-0.5 text-[11px] text-slate-400">Exp {{ formatShortDate(serial.expiry_date) }}</p>
              </td>
              <td class="table-td hidden whitespace-nowrap text-xs text-slate-500 lg:table-cell">{{ formatDateTime(serial.received_at) }}</td>
              <td v-if="can('qr:read')" class="table-td text-right">
                <button type="button" class="btn-ghost btn-sm" @click="openSingleQr(serial)">
                  <QrCode class="h-3.5 w-3.5" />
                  QR
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <AppPagination v-if="!loading && !error" :meta="meta" @update:page="load" />
    </section>

    <QrLabelModal :open="qrOpen" :items="qrItems" :title="qrTitle" @close="qrOpen = false" />
  </div>
</template>
