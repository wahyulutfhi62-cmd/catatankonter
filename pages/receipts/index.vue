<script setup lang="ts">
import {
  AlertCircle, ArrowRight, Eye, PackagePlus, Pencil, Plus, RefreshCw, Search, Trash2, X,
} from '@lucide/vue'
import type { Paginated, ReceiptRow } from '~/types'

definePageMeta({ middleware: 'permission', permissions: ['receipts:read'], title: 'Penerimaan Barang' })
useHead({ title: 'Penerimaan Barang — Lokasi' })

const router = useRouter()
const { user, can } = useAuth()
const api = useApi()
const toast = useToast()

const items = ref<ReceiptRow[]>([])
const meta = ref({ page: 1, pageSize: 10, total: 0, totalPages: 1 })
const loading = ref(true)
const error = ref('')

const accessibleLocations = computed(() => user.value?.locations ?? [])
const filters = reactive({ q: '', status: '', location_id: '' })
const hasActiveFilter = computed(() => Boolean(filters.q || filters.status || filters.location_id))

const deleteTarget = ref<ReceiptRow | null>(null)
const deleting = ref(false)

async function load(page = meta.value.page) {
  loading.value = true
  error.value = ''
  try {
    const response = await api.get<Paginated<ReceiptRow>>('/api/receipts', {
      page,
      pageSize: meta.value.pageSize,
      q: filters.q.trim() || undefined,
      status: filters.status || undefined,
      location_id: filters.location_id || undefined,
    })
    items.value = response.items
    meta.value = response.meta
  } catch (err) {
    error.value = extractApiError(err, 'Gagal memuat daftar penerimaan.').message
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

async function confirmDelete() {
  const target = deleteTarget.value
  if (!target || deleting.value) return
  deleting.value = true
  try {
    await api.remove(`/api/receipts/${target.id}`)
    toast.success('Draft penerimaan dihapus', `${target.receipt_number} telah dihapus.`)
    deleteTarget.value = null
    const nextPage = items.value.length === 1 && meta.value.page > 1 ? meta.value.page - 1 : meta.value.page
    await load(nextPage)
  } catch (err) {
    toast.error('Gagal menghapus draft', extractApiError(err, 'Silakan coba lagi.').message)
  } finally {
    deleting.value = false
  }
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
        <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Penerimaan barang</h2>
        <p class="mt-1.5 text-sm text-slate-500">Catat barang masuk dari pemasok. Penerimaan berstatus draft belum menambah stok sampai diposting.</p>
      </div>
      <NuxtLink v-if="can('receipts:write')" to="/receipts/new" class="btn-primary shrink-0">
        <Plus class="h-4 w-4" />
        Buat penerimaan
      </NuxtLink>
    </div>

    <section class="card overflow-hidden">
      <div class="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:p-5">
        <div class="relative flex-1 sm:max-w-sm">
          <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input v-model="filters.q" type="search" class="input pl-10" placeholder="Cari nomor dokumen, pemasok, catatan..." aria-label="Cari penerimaan">
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <select v-if="accessibleLocations.length > 1" v-model="filters.location_id" class="input w-auto min-w-[160px]" aria-label="Filter lokasi">
            <option value="">Semua lokasi</option>
            <option v-for="location in accessibleLocations" :key="location.id" :value="location.id">{{ location.name }} ({{ location.code }})</option>
          </select>
          <select v-model="filters.status" class="input w-auto min-w-[140px]" aria-label="Filter status">
            <option value="">Semua status</option>
            <option value="draft">Draft</option>
            <option value="posted">Diposting</option>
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
            <p class="text-sm font-semibold text-slate-900">Daftar penerimaan belum dapat dimuat</p>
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
        :title="hasActiveFilter ? 'Tidak ada penerimaan yang cocok' : 'Belum ada penerimaan barang'"
        :description="hasActiveFilter ? 'Coba ubah kata kunci atau reset filter.' : 'Buat dokumen penerimaan pertama untuk mencatat barang masuk ke gudang atau counter.'"
      >
        <template #icon><PackagePlus class="h-6 w-6" /></template>
        <template #action>
          <button v-if="hasActiveFilter" type="button" class="btn-secondary" @click="resetFilters">Reset filter</button>
          <NuxtLink v-else-if="can('receipts:write')" to="/receipts/new" class="btn-primary">
            <Plus class="h-4 w-4" />
            Buat penerimaan
          </NuxtLink>
        </template>
      </EmptyState>

      <div v-else class="overflow-x-auto">
        <table class="min-w-full divide-y divide-slate-100">
          <thead class="bg-slate-50/70">
            <tr>
              <th class="table-th">Dokumen</th>
              <th class="table-th">Tanggal</th>
              <th class="table-th">Lokasi</th>
              <th class="table-th">Pemasok</th>
              <th class="table-th text-right">Item / unit</th>
              <th class="table-th text-right">Total</th>
              <th class="table-th">Status</th>
              <th class="table-th text-right">Aksi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="receipt in items" :key="receipt.id" class="transition hover:bg-slate-50/60">
              <td class="table-td">
                <NuxtLink :to="`/receipts/${receipt.id}`" class="group inline-flex items-center gap-2">
                  <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl" :class="receipt.status === 'posted' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'">
                    <PackagePlus class="h-[18px] w-[18px]" />
                  </span>
                  <span>
                    <span class="block font-mono text-sm font-semibold text-slate-900 group-hover:text-brand-700">{{ receipt.receipt_number }}</span>
                    <span class="mt-0.5 block max-w-[220px] truncate text-xs text-slate-500">{{ receipt.notes || 'Tanpa catatan' }}</span>
                  </span>
                </NuxtLink>
              </td>
              <td class="table-td whitespace-nowrap text-sm text-slate-700">{{ formatShortDate(receipt.receipt_date) }}</td>
              <td class="table-td whitespace-nowrap">
                <p class="font-medium text-slate-800">{{ receipt.location_name }}</p>
                <p class="font-mono text-[11px] text-slate-500">{{ receipt.location_code }}</p>
              </td>
              <td class="table-td">
                <p v-if="receipt.supplier_name" class="max-w-[200px] truncate text-sm font-medium text-slate-800">{{ receipt.supplier_name }}</p>
                <p v-if="receipt.supplier_code" class="mt-0.5 font-mono text-[11px] text-slate-500">{{ receipt.supplier_code }}</p>
                <span v-if="!receipt.supplier_name" class="text-xs text-slate-400">Tanpa pemasok</span>
              </td>
              <td class="table-td whitespace-nowrap text-right">
                <p class="text-sm font-semibold text-slate-800">{{ formatNumber(receipt.total_quantity) }} unit</p>
                <p class="mt-0.5 text-xs text-slate-500">{{ formatNumber(receipt.item_count) }} baris</p>
              </td>
              <td class="table-td whitespace-nowrap text-right font-semibold text-slate-900">{{ formatRupiah(receipt.total_cost) }}</td>
              <td class="table-td">
                <StatusBadge :tone="receipt.status === 'posted' ? 'success' : 'warning'" :label="receipt.status === 'posted' ? 'Diposting' : 'Draft'" />
              </td>
              <td class="table-td text-right">
                <div class="flex items-center justify-end gap-1">
                  <NuxtLink :to="`/receipts/${receipt.id}`" class="icon-btn" :aria-label="`Lihat penerimaan ${receipt.receipt_number}`" title="Lihat detail">
                    <Eye class="h-4 w-4" />
                  </NuxtLink>
                  <template v-if="receipt.status === 'draft' && can('receipts:write')">
                    <button type="button" class="icon-btn" :aria-label="`Ubah draft ${receipt.receipt_number}`" title="Ubah draft" @click="router.push(`/receipts/${receipt.id}/edit`)">
                      <Pencil class="h-4 w-4" />
                    </button>
                    <button type="button" class="icon-btn hover:bg-rose-50 hover:text-rose-600" :aria-label="`Hapus draft ${receipt.receipt_number}`" title="Hapus draft" @click="deleteTarget = receipt">
                      <Trash2 class="h-4 w-4" />
                    </button>
                  </template>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <AppPagination v-if="!loading && !error" :meta="meta" @update:page="load" />
    </section>

    <ConfirmDialog
      :open="Boolean(deleteTarget)"
      title="Hapus draft penerimaan?"
      :message="`Draft ${deleteTarget?.receipt_number ?? ''} akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.`"
      confirm-label="Ya, hapus draft"
      tone="danger"
      :loading="deleting"
      @confirm="confirmDelete"
      @close="deleteTarget = null"
    />
  </div>
</template>
