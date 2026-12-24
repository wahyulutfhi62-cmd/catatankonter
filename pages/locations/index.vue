<script setup lang="ts">
import { AlertCircle, MapPin, Pencil, Plus, Power, RefreshCw, Search, Store, Users, Warehouse, X } from '@lucide/vue'
import type { LocationRow, Paginated } from '~/types'

definePageMeta({ middleware: 'permission', permissions: ['locations:read'], title: 'Lokasi' })
useHead({ title: 'Lokasi — Lokasi' })

const { can } = useAuth()
const api = useApi()
const toast = useToast()

const items = ref<LocationRow[]>([])
const meta = ref({ page: 1, pageSize: 10, total: 0, totalPages: 1 })
const loading = ref(true)
const error = ref('')

const filters = reactive({ q: '', type: '', status: '' })

const modalOpen = ref(false)
const editing = ref<LocationRow | null>(null)
const confirmTarget = ref<LocationRow | null>(null)
const deactivating = ref(false)

const hasActiveFilter = computed(() => Boolean(filters.q || filters.type || filters.status))

async function load(page = meta.value.page) {
  loading.value = true
  error.value = ''
  try {
    const response = await api.get<Paginated<LocationRow>>('/api/locations', {
      page,
      pageSize: meta.value.pageSize,
      q: filters.q.trim() || undefined,
      type: filters.type || undefined,
      status: filters.status || undefined,
    })
    items.value = response.items
    meta.value = response.meta
  } catch (err) {
    error.value = extractApiError(err, 'Gagal memuat daftar lokasi.').message
  } finally {
    loading.value = false
  }
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(() => filters.q, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => { void load(1) }, 350)
})
watch([() => filters.type, () => filters.status], () => { void load(1) })
onBeforeUnmount(() => { if (searchTimer) clearTimeout(searchTimer) })

function resetFilters() {
  filters.q = ''
  filters.type = ''
  filters.status = ''
  void load(1)
}

function openCreate() {
  editing.value = null
  modalOpen.value = true
}

function openEdit(location: LocationRow) {
  editing.value = location
  modalOpen.value = true
}

async function handleSaved(location: LocationRow, mode: 'create' | 'update') {
  modalOpen.value = false
  toast.success(mode === 'create' ? 'Lokasi berhasil ditambahkan' : 'Perubahan lokasi disimpan', `${location.name} (${location.code})`)
  await load(mode === 'create' ? 1 : meta.value.page)
}

async function confirmDeactivate() {
  const target = confirmTarget.value
  if (!target || deactivating.value) return
  deactivating.value = true
  try {
    await api.remove<LocationRow>(`/api/locations/${target.id}`)
    toast.success('Lokasi dinonaktifkan', `${target.name} tidak lagi aktif.`)
    confirmTarget.value = null
    const nextPage = items.value.length === 1 && meta.value.page > 1 ? meta.value.page - 1 : meta.value.page
    await load(nextPage)
  } catch (err) {
    toast.error('Gagal menonaktifkan lokasi', extractApiError(err, 'Silakan coba lagi.').message)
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
        <p class="section-eyebrow">Organisasi</p>
        <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Lokasi</h2>
        <p class="mt-1.5 text-sm text-slate-500">Kelola gudang utama dan counter penjualan. Setiap counter memiliki stok, shift, dan kasir yang ditugaskan.</p>
      </div>
      <button v-if="can('locations:write')" type="button" class="btn-primary shrink-0" @click="openCreate">
        <Plus class="h-4 w-4" />
        Tambah lokasi
      </button>
    </div>

    <section class="card overflow-hidden">
      <div class="flex flex-col gap-3 border-b border-slate-100 p-4 sm:p-5 lg:flex-row lg:items-center">
        <div class="relative flex-1 lg:max-w-md">
          <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input v-model="filters.q" type="search" class="input pl-10" placeholder="Cari nama, kode, atau alamat lokasi..." aria-label="Cari lokasi">
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <select v-model="filters.type" class="input sm:w-44" aria-label="Filter jenis lokasi">
            <option value="">Semua jenis</option>
            <option value="warehouse">Gudang utama</option>
            <option value="counter">Counter</option>
          </select>
          <select v-model="filters.status" class="input sm:w-40" aria-label="Filter status">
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
            <p class="text-sm font-semibold text-slate-900">Daftar lokasi belum dapat dimuat</p>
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
            <div class="h-3 w-1/2 rounded bg-slate-100" />
          </div>
          <div class="hidden h-5 w-16 rounded-full bg-slate-100 sm:block" />
        </div>
      </div>

      <EmptyState
        v-else-if="items.length === 0"
        :title="hasActiveFilter ? 'Tidak ada lokasi yang cocok' : 'Belum ada lokasi'"
        :description="hasActiveFilter ? 'Coba ubah kata kunci atau reset filter.' : 'Tambahkan gudang utama dan counter pertama untuk memulai operasional.'"
      >
        <template #icon><MapPin class="h-6 w-6" /></template>
        <template #action>
          <button v-if="hasActiveFilter" type="button" class="btn-secondary" @click="resetFilters">Reset filter</button>
          <button v-else-if="can('locations:write')" type="button" class="btn-primary" @click="openCreate">
            <Plus class="h-4 w-4" />
            Tambah lokasi
          </button>
        </template>
      </EmptyState>

      <div v-else class="overflow-x-auto">
        <table class="min-w-full divide-y divide-slate-100">
          <thead class="bg-slate-50/70">
            <tr>
              <th class="table-th">Lokasi</th>
              <th class="table-th">Jenis</th>
              <th class="table-th">Kontak</th>
              <th class="table-th text-center">Pengguna aktif</th>
              <th class="table-th">Status</th>
              <th v-if="can('locations:write')" class="table-th text-right">Aksi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="location in items" :key="location.id" class="transition hover:bg-slate-50/60">
              <td class="table-td">
                <div class="flex items-start gap-3">
                  <span
                    class="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl"
                    :class="location.type === 'warehouse' ? 'bg-brand-700 text-white' : 'bg-brand-50 text-brand-700'"
                  >
                    <Warehouse v-if="location.type === 'warehouse'" class="h-[18px] w-[18px]" />
                    <Store v-else class="h-[18px] w-[18px]" />
                  </span>
                  <div class="min-w-0">
                    <p class="font-semibold text-slate-900">{{ location.name }}</p>
                    <p class="mt-0.5 font-mono text-[11px] text-slate-500">{{ location.code }}</p>
                    <p class="mt-1 max-w-[300px] text-xs leading-relaxed text-slate-500">{{ location.address || 'Alamat belum diisi' }}</p>
                  </div>
                </div>
              </td>
              <td class="table-td whitespace-nowrap">
                <StatusBadge
                  :tone="location.type === 'warehouse' ? 'brand' : 'warning'"
                  :dot="false"
                  :label="location.type === 'warehouse' ? 'Gudang utama' : 'Counter'"
                />
              </td>
              <td class="table-td whitespace-nowrap text-sm text-slate-600">{{ location.phone || '—' }}</td>
              <td class="table-td whitespace-nowrap text-center">
                <span class="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                  <Users class="h-3.5 w-3.5 text-slate-500" />
                  {{ location.staff_count ?? 0 }}
                </span>
              </td>
              <td class="table-td">
                <StatusBadge :tone="location.is_active ? 'success' : 'neutral'" :label="location.is_active ? 'Aktif' : 'Nonaktif'" />
              </td>
              <td v-if="can('locations:write')" class="table-td">
                <div class="flex items-center justify-end gap-1">
                  <button type="button" class="btn-ghost btn-sm" @click="openEdit(location)">
                    <Pencil class="h-3.5 w-3.5" />
                    Ubah
                  </button>
                  <button
                    v-if="location.is_active"
                    type="button"
                    class="btn-ghost btn-sm text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                    @click="confirmTarget = location"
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

    <LocationFormModal :open="modalOpen" :location="editing" @close="modalOpen = false" @saved="handleSaved" />

    <ConfirmDialog
      :open="Boolean(confirmTarget)"
      title="Nonaktifkan lokasi?"
      :message="`Lokasi “${confirmTarget?.name ?? ''}” akan dinonaktifkan. Lokasi yang masih memiliki pengguna aktif atau merupakan gudang utama aktif tidak dapat dinonaktifkan sampai dipindahkan terlebih dahulu.`"
      confirm-label="Nonaktifkan lokasi"
      tone="danger"
      :loading="deactivating"
      @close="confirmTarget = null"
      @confirm="confirmDeactivate"
    />
  </div>
</template>
