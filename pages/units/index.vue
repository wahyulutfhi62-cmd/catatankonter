<script setup lang="ts">
import { AlertCircle, Pencil, Plus, Power, RefreshCw, Ruler, Search, X } from '@lucide/vue'
import type { Paginated, UnitRow } from '~/types'

definePageMeta({ middleware: 'permission', permissions: ['units:read'], title: 'Satuan' })
useHead({ title: 'Satuan — Lokasi' })

const { can } = useAuth()
const api = useApi()
const toast = useToast()

const items = ref<UnitRow[]>([])
const meta = ref({ page: 1, pageSize: 10, total: 0, totalPages: 1 })
const loading = ref(true)
const error = ref('')

const filters = reactive({ q: '', status: '' })

const modalOpen = ref(false)
const editing = ref<UnitRow | null>(null)
const confirmTarget = ref<UnitRow | null>(null)
const deactivating = ref(false)

const hasActiveFilter = computed(() => Boolean(filters.q || filters.status))

async function load(page = meta.value.page) {
  loading.value = true
  error.value = ''
  try {
    const response = await api.get<Paginated<UnitRow>>('/api/units', {
      page,
      pageSize: meta.value.pageSize,
      q: filters.q.trim() || undefined,
      status: filters.status || undefined,
    })
    items.value = response.items
    meta.value = response.meta
  } catch (err) {
    error.value = extractApiError(err, 'Gagal memuat daftar satuan.').message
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

function openEdit(unit: UnitRow) {
  editing.value = unit
  modalOpen.value = true
}

async function handleSaved(unit: UnitRow, mode: 'create' | 'update') {
  modalOpen.value = false
  toast.success(mode === 'create' ? 'Satuan berhasil ditambahkan' : 'Perubahan satuan disimpan', `${unit.name} (${unit.symbol})`)
  await load(mode === 'create' ? 1 : meta.value.page)
}

async function confirmDeactivate() {
  const target = confirmTarget.value
  if (!target || deactivating.value) return
  deactivating.value = true
  try {
    await api.remove<UnitRow>(`/api/units/${target.id}`)
    toast.success('Satuan dinonaktifkan', `${target.name} tidak lagi aktif.`)
    confirmTarget.value = null
    const nextPage = items.value.length === 1 && meta.value.page > 1 ? meta.value.page - 1 : meta.value.page
    await load(nextPage)
  } catch (err) {
    toast.error('Gagal menonaktifkan satuan', extractApiError(err, 'Silakan coba lagi.').message)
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
        <p class="section-eyebrow">Katalog</p>
        <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Satuan</h2>
        <p class="mt-1.5 text-sm text-slate-500">Atur satuan pengukuran produk seperti unit, pieces, atau box yang dipakai di stok dan transaksi.</p>
      </div>
      <button v-if="can('units:write')" type="button" class="btn-primary shrink-0" @click="openCreate">
        <Plus class="h-4 w-4" />
        Tambah satuan
      </button>
    </div>

    <section class="card overflow-hidden">
      <div class="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:p-5">
        <div class="relative flex-1 sm:max-w-md">
          <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input v-model="filters.q" type="search" class="input pl-10" placeholder="Cari nama, kode, atau simbol satuan..." aria-label="Cari satuan">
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
            <p class="text-sm font-semibold text-slate-900">Daftar satuan belum dapat dimuat</p>
            <p class="mt-1 text-sm text-slate-500">{{ error }}</p>
          </div>
        </div>
        <button type="button" class="btn-secondary shrink-0" @click="load(meta.page)">
          <RefreshCw class="h-4 w-4" />
          Coba lagi
        </button>
      </div>

      <div v-else-if="loading" class="overflow-hidden">
        <div v-for="row in 4" :key="row" class="flex animate-pulse items-center gap-4 border-b border-slate-100 px-5 py-5 last:border-0">
          <div class="h-10 w-10 rounded-xl bg-slate-100" />
          <div class="flex-1 space-y-2">
            <div class="h-3.5 w-1/4 rounded bg-slate-100" />
            <div class="h-3 w-1/6 rounded bg-slate-100" />
          </div>
          <div class="hidden h-5 w-16 rounded-full bg-slate-100 sm:block" />
        </div>
      </div>

      <EmptyState
        v-else-if="items.length === 0"
        :title="hasActiveFilter ? 'Tidak ada satuan yang cocok' : 'Belum ada satuan'"
        :description="hasActiveFilter ? 'Coba ubah kata kunci atau reset filter.' : 'Tambahkan satuan pertama agar produk dapat diukur dengan benar.'"
      >
        <template #icon><Ruler class="h-6 w-6" /></template>
        <template #action>
          <button v-if="hasActiveFilter" type="button" class="btn-secondary" @click="resetFilters">Reset filter</button>
          <button v-else-if="can('units:write')" type="button" class="btn-primary" @click="openCreate">
            <Plus class="h-4 w-4" />
            Tambah satuan
          </button>
        </template>
      </EmptyState>

      <div v-else class="overflow-x-auto">
        <table class="min-w-full divide-y divide-slate-100">
          <thead class="bg-slate-50/70">
            <tr>
              <th class="table-th">Satuan</th>
              <th class="table-th">Simbol</th>
              <th class="table-th text-center">Produk</th>
              <th class="table-th">Status</th>
              <th class="table-th hidden xl:table-cell">Diperbarui</th>
              <th v-if="can('units:write')" class="table-th text-right">Aksi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="unit in items" :key="unit.id" class="transition hover:bg-slate-50/60">
              <td class="table-td">
                <div class="flex items-center gap-3">
                  <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-700">
                    <Ruler class="h-[18px] w-[18px]" />
                  </span>
                  <div class="min-w-0">
                    <p class="font-semibold text-slate-900">{{ unit.name }}</p>
                    <p class="mt-0.5 font-mono text-[11px] text-slate-500">{{ unit.code }}</p>
                  </div>
                </div>
              </td>
              <td class="table-td">
                <span class="inline-flex rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-semibold text-slate-700">{{ unit.symbol }}</span>
              </td>
              <td class="table-td whitespace-nowrap text-center">
                <span class="inline-flex min-w-8 items-center justify-center rounded-lg bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">{{ unit.product_count }}</span>
              </td>
              <td class="table-td">
                <StatusBadge :tone="unit.is_active ? 'success' : 'neutral'" :label="unit.is_active ? 'Aktif' : 'Nonaktif'" />
              </td>
              <td class="table-td hidden whitespace-nowrap text-xs text-slate-500 xl:table-cell">{{ formatDateTime(unit.updated_at) }}</td>
              <td v-if="can('units:write')" class="table-td">
                <div class="flex items-center justify-end gap-1">
                  <button type="button" class="btn-ghost btn-sm" @click="openEdit(unit)">
                    <Pencil class="h-3.5 w-3.5" />
                    Ubah
                  </button>
                  <button
                    v-if="unit.is_active"
                    type="button"
                    class="btn-ghost btn-sm text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                    @click="confirmTarget = unit"
                  >
                    <Power class="h-3.5 w-3.5" />
                    Nonaktifkan
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <AppPagination v-if="!loading && !error" :meta="meta" @update:page="load" />
    </section>

    <UnitFormModal :open="modalOpen" :unit="editing" @close="modalOpen = false" @saved="handleSaved" />

    <ConfirmDialog
      :open="Boolean(confirmTarget)"
      title="Nonaktifkan satuan?"
      :message="`Satuan “${confirmTarget?.name ?? ''}” akan dinonaktifkan dan tidak dapat dipilih untuk produk baru. Satuan yang masih dipakai produk aktif tidak dapat dinonaktifkan.`"
      confirm-label="Nonaktifkan satuan"
      tone="danger"
      :loading="deactivating"
      @close="confirmTarget = null"
      @confirm="confirmDeactivate"
    />
  </div>
</template>
