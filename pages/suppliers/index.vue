<script setup lang="ts">
import { AlertCircle, Mail, Pencil, Phone, Plus, Power, RefreshCw, Search, Truck, UserRound, X } from '@lucide/vue'
import type { Paginated, SupplierRow } from '~/types'

definePageMeta({ middleware: 'permission', permissions: ['suppliers:read'], title: 'Pemasok' })
useHead({ title: 'Pemasok — Lokasi' })

const { can } = useAuth()
const api = useApi()
const toast = useToast()

const items = ref<SupplierRow[]>([])
const meta = ref({ page: 1, pageSize: 10, total: 0, totalPages: 1 })
const loading = ref(true)
const error = ref('')

const filters = reactive({ q: '', status: '' })
const hasActiveFilter = computed(() => Boolean(filters.q || filters.status))

const modalOpen = ref(false)
const editing = ref<SupplierRow | null>(null)
const confirmTarget = ref<SupplierRow | null>(null)
const deactivating = ref(false)

async function load(page = meta.value.page) {
  loading.value = true
  error.value = ''
  try {
    const response = await api.get<Paginated<SupplierRow>>('/api/suppliers', {
      page,
      pageSize: meta.value.pageSize,
      q: filters.q.trim() || undefined,
      status: filters.status || undefined,
    })
    items.value = response.items
    meta.value = response.meta
  } catch (err) {
    error.value = extractApiError(err, 'Gagal memuat daftar pemasok.').message
  } finally {
    loading.value = false
  }
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(() => filters.q, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => { void load(1) }, 350)
})
watch(() => filters.status, () => { void load(1) })
onBeforeUnmount(() => { if (searchTimer) clearTimeout(searchTimer) })

function resetFilters() {
  filters.q = ''
  filters.status = ''
  void load(1)
}

function openCreate() {
  editing.value = null
  modalOpen.value = true
}

function openEdit(supplier: SupplierRow) {
  editing.value = supplier
  modalOpen.value = true
}

async function handleSaved(supplier: SupplierRow, mode: 'create' | 'update') {
  modalOpen.value = false
  toast.success(mode === 'create' ? 'Pemasok berhasil ditambahkan' : 'Perubahan pemasok disimpan', `${supplier.name} (${supplier.code})`)
  await load(mode === 'create' ? 1 : meta.value.page)
}

async function confirmDeactivate() {
  const target = confirmTarget.value
  if (!target || deactivating.value) return
  deactivating.value = true
  try {
    await api.remove<SupplierRow>(`/api/suppliers/${target.id}`)
    toast.success('Pemasok dinonaktifkan', `${target.name} tidak lagi aktif untuk penerimaan baru.`)
    confirmTarget.value = null
    const nextPage = items.value.length === 1 && meta.value.page > 1 ? meta.value.page - 1 : meta.value.page
    await load(nextPage)
  } catch (err) {
    toast.error('Gagal menonaktifkan pemasok', extractApiError(err, 'Silakan coba lagi.').message)
  } finally {
    deactivating.value = false
  }
}

onMounted(() => { void load(1) })
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p class="section-eyebrow">Persediaan</p>
        <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Pemasok</h2>
        <p class="mt-1.5 text-sm text-slate-500">Kelola data pemasok yang digunakan pada dokumen penerimaan barang.</p>
      </div>
      <button v-if="can('suppliers:write')" type="button" class="btn-primary shrink-0" @click="openCreate">
        <Plus class="h-4 w-4" />
        Tambah pemasok
      </button>
    </div>

    <section class="card overflow-hidden">
      <div class="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:p-5">
        <div class="relative flex-1 sm:max-w-md">
          <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input v-model="filters.q" type="search" class="input pl-10" placeholder="Cari nama, kode, kontak, atau telepon..." aria-label="Cari pemasok">
        </div>
        <div class="flex items-center gap-3">
          <select v-model="filters.status" class="input sm:w-44" aria-label="Filter status">
            <option value="">Semua status</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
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
            <p class="text-sm font-semibold text-slate-900">Daftar pemasok belum dapat dimuat</p>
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
          <div class="hidden h-5 w-16 rounded-full bg-slate-100 sm:block" />
        </div>
      </div>

      <EmptyState
        v-else-if="items.length === 0"
        :title="hasActiveFilter ? 'Tidak ada pemasok yang cocok' : 'Belum ada pemasok'"
        :description="hasActiveFilter ? 'Coba ubah kata kunci atau reset filter.' : 'Tambahkan pemasok pertama untuk mulai mencatat penerimaan barang.'"
      >
        <template #icon><Truck class="h-6 w-6" /></template>
        <template #action>
          <button v-if="hasActiveFilter" type="button" class="btn-secondary" @click="resetFilters">Reset filter</button>
          <button v-else-if="can('suppliers:write')" type="button" class="btn-primary" @click="openCreate">
            <Plus class="h-4 w-4" />
            Tambah pemasok
          </button>
        </template>
      </EmptyState>

      <div v-else class="overflow-x-auto">
        <table class="min-w-full divide-y divide-slate-100">
          <thead class="bg-slate-50/70">
            <tr>
              <th class="table-th">Pemasok</th>
              <th class="table-th">Kontak</th>
              <th class="table-th hidden lg:table-cell">Alamat</th>
              <th class="table-th text-right">Dokumen terima</th>
              <th class="table-th">Status</th>
              <th v-if="can('suppliers:write')" class="table-th text-right">Aksi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="supplier in items" :key="supplier.id" class="transition hover:bg-slate-50/60">
              <td class="table-td">
                <div class="flex items-center gap-3">
                  <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
                    <Truck class="h-[18px] w-[18px]" />
                  </span>
                  <div class="min-w-0">
                    <p class="max-w-[240px] truncate font-semibold text-slate-900">{{ supplier.name }}</p>
                    <p class="mt-0.5 font-mono text-[11px] text-slate-500">{{ supplier.code }}</p>
                  </div>
                </div>
              </td>
              <td class="table-td">
                <p v-if="supplier.contact_person" class="flex items-center gap-1.5 text-sm font-medium text-slate-800">
                  <UserRound class="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  {{ supplier.contact_person }}
                </p>
                <p v-if="supplier.phone" class="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
                  <Phone class="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  {{ supplier.phone }}
                </p>
                <p v-if="supplier.email" class="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
                  <Mail class="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  {{ supplier.email }}
                </p>
                <p v-if="!supplier.contact_person && !supplier.phone && !supplier.email" class="text-xs text-slate-400">Belum ada kontak</p>
              </td>
              <td class="table-td hidden lg:table-cell">
                <p class="max-w-[240px] text-sm leading-relaxed text-slate-600">{{ supplier.address || '—' }}</p>
                <p v-if="supplier.notes" class="mt-1 max-w-[240px] truncate text-xs text-slate-400">{{ supplier.notes }}</p>
              </td>
              <td class="table-td whitespace-nowrap text-right">
                <span class="text-sm font-semibold text-slate-800">{{ formatNumber(supplier.receipt_count ?? 0) }}</span>
                <span class="ml-1 text-xs text-slate-500">dokumen</span>
              </td>
              <td class="table-td">
                <StatusBadge :tone="supplier.is_active ? 'success' : 'neutral'" :label="supplier.is_active ? 'Aktif' : 'Nonaktif'" />
              </td>
              <td v-if="can('suppliers:write')" class="table-td text-right">
                <div class="flex items-center justify-end gap-1">
                  <button type="button" class="icon-btn" :aria-label="`Ubah pemasok ${supplier.name}`" title="Ubah" @click="openEdit(supplier)">
                    <Pencil class="h-4 w-4" />
                  </button>
                  <button
                    v-if="supplier.is_active"
                    type="button"
                    class="icon-btn hover:bg-rose-50 hover:text-rose-600"
                    :aria-label="`Nonaktifkan pemasok ${supplier.name}`"
                    title="Nonaktifkan"
                    @click="confirmTarget = supplier"
                  >
                    <Power class="h-4 w-4" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <AppPagination v-if="!loading && !error" :meta="meta" @update:page="load" />
    </section>

    <SupplierFormModal :open="modalOpen" :supplier="editing" @close="modalOpen = false" @saved="handleSaved" />

    <ConfirmDialog
      :open="Boolean(confirmTarget)"
      title="Nonaktifkan pemasok?"
      :message="`Pemasok ${confirmTarget?.name ?? ''} tidak akan muncul di formulir penerimaan baru. Riwayat penerimaan tetap tersimpan dan pemasok dapat diaktifkan kembali kapan saja.`"
      confirm-label="Ya, nonaktifkan"
      tone="danger"
      :loading="deactivating"
      @confirm="confirmDeactivate"
      @close="confirmTarget = null"
    />
  </div>
</template>
