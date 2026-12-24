<script setup lang="ts">
import { AlertCircle, Package, Pencil, Plus, Power, RefreshCw, Search, X } from '@lucide/vue'
import type { CategoryRow, Paginated, ProductRow, ProductStatus } from '~/types'

definePageMeta({ middleware: 'permission', permissions: ['products:read'], title: 'Produk' })
useHead({ title: 'Produk — Lokasi' })

const { can } = useAuth()
const api = useApi()
const toast = useToast()

const items = ref<ProductRow[]>([])
const meta = ref({ page: 1, pageSize: 10, total: 0, totalPages: 1 })
const categories = ref<CategoryRow[]>([])
const loading = ref(true)
const error = ref('')

const filters = reactive({ q: '', category_id: '', status: '' })

const modalOpen = ref(false)
const editingId = ref<string | null>(null)
const confirmTarget = ref<ProductRow | null>(null)
const deactivating = ref(false)

const hasActiveFilter = computed(() => Boolean(filters.q || filters.category_id || filters.status))

function statusMeta(status: ProductStatus) {
  if (status === 'active') return { tone: 'success' as const, label: 'Aktif' }
  if (status === 'discontinued') return { tone: 'warning' as const, label: 'Dihentikan' }
  return { tone: 'neutral' as const, label: 'Nonaktif' }
}

function priceRange(product: ProductRow): string {
  const activeVariants = product.variants.filter((variant) => variant.is_active)
  const list = activeVariants.length > 0 ? activeVariants : product.variants
  if (list.length === 0) return '—'
  const prices = list.map((variant) => Number(variant.selling_price))
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  return min === max ? formatRupiah(min) : `${formatRupiah(min)} – ${formatRupiah(max)}`
}

async function loadCategories() {
  try {
    const response = await api.get<{ items: CategoryRow[] }>('/api/categories', { pageSize: 100 })
    categories.value = response.items
  } catch {
    // Filter kategori opsional; kegagalan di sini tidak menghalangi daftar produk.
  }
}

async function load(page = meta.value.page) {
  loading.value = true
  error.value = ''
  try {
    const response = await api.get<Paginated<ProductRow>>('/api/products', {
      page,
      pageSize: meta.value.pageSize,
      q: filters.q.trim() || undefined,
      category_id: filters.category_id || undefined,
      status: filters.status || undefined,
    })
    items.value = response.items
    meta.value = response.meta
  } catch (err) {
    error.value = extractApiError(err, 'Gagal memuat daftar produk.').message
  } finally {
    loading.value = false
  }
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(() => filters.q, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => { void load(1) }, 350)
})
watch([() => filters.category_id, () => filters.status], () => { void load(1) })
onBeforeUnmount(() => { if (searchTimer) clearTimeout(searchTimer) })

function resetFilters() {
  filters.q = ''
  filters.category_id = ''
  filters.status = ''
  void load(1)
}

function openCreate() {
  editingId.value = null
  modalOpen.value = true
}

function openEdit(product: ProductRow) {
  editingId.value = product.id
  modalOpen.value = true
}

async function handleSaved(product: ProductRow, mode: 'create' | 'update') {
  modalOpen.value = false
  toast.success(mode === 'create' ? 'Produk berhasil ditambahkan' : 'Perubahan produk disimpan', `${product.name} (${product.sku})`)
  await load(mode === 'create' ? 1 : meta.value.page)
}

async function confirmDeactivate() {
  const target = confirmTarget.value
  if (!target || deactivating.value) return
  deactivating.value = true
  try {
    await api.remove<ProductRow>(`/api/products/${target.id}`)
    toast.success('Produk dinonaktifkan', `${target.name} tidak lagi berstatus aktif. Riwayatnya tetap tersimpan.`)
    confirmTarget.value = null
    const nextPage = items.value.length === 1 && meta.value.page > 1 ? meta.value.page - 1 : meta.value.page
    await load(nextPage)
  } catch (err) {
    toast.error('Gagal menonaktifkan produk', extractApiError(err, 'Silakan coba lagi.').message)
  } finally {
    deactivating.value = false
  }
}

onMounted(() => {
  void loadCategories()
  void load(1)
})
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p class="section-eyebrow">Katalog</p>
        <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Produk</h2>
        <p class="mt-1.5 text-sm text-slate-500">Kelola produk, varian, harga beli, dan harga jual. Stok akan dicatat per varian pada tahap persediaan.</p>
      </div>
      <button v-if="can('products:write')" type="button" class="btn-primary shrink-0" @click="openCreate">
        <Plus class="h-4 w-4" />
        Tambah produk
      </button>
    </div>

    <section class="card overflow-hidden">
      <!-- Toolbar -->
      <div class="flex flex-col gap-3 border-b border-slate-100 p-4 sm:p-5 lg:flex-row lg:items-center">
        <div class="relative flex-1 lg:max-w-md">
          <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input v-model="filters.q" type="search" class="input pl-10" placeholder="Cari nama, SKU produk, atau SKU varian..." aria-label="Cari produk">
        </div>
        <div class="grid gap-3 sm:grid-cols-2 lg:flex lg:items-center">
          <select v-model="filters.category_id" class="input lg:w-48" aria-label="Filter kategori">
            <option value="">Semua kategori</option>
            <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
          </select>
          <select v-model="filters.status" class="input lg:w-40" aria-label="Filter status">
            <option value="">Semua status</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
            <option value="discontinued">Dihentikan</option>
          </select>
          <button v-if="hasActiveFilter" type="button" class="btn-ghost btn-sm justify-center text-slate-500" @click="resetFilters">
            <X class="h-3.5 w-3.5" />
            Reset filter
          </button>
        </div>
      </div>

      <!-- Error -->
      <div v-if="error && !loading" class="flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex items-start gap-3">
          <AlertCircle class="mt-0.5 h-5 w-5 shrink-0 text-rose-500" />
          <div>
            <p class="text-sm font-semibold text-slate-900">Daftar produk belum dapat dimuat</p>
            <p class="mt-1 text-sm text-slate-500">{{ error }}</p>
          </div>
        </div>
        <button type="button" class="btn-secondary shrink-0" @click="load(meta.page)">
          <RefreshCw class="h-4 w-4" />
          Coba lagi
        </button>
      </div>

      <!-- Loading -->
      <div v-else-if="loading" class="overflow-hidden">
        <div class="hidden border-b border-slate-100 bg-slate-50/70 px-5 py-3 sm:grid sm:grid-cols-12 sm:gap-4">
          <div v-for="index in 12" :key="index" class="h-3 rounded bg-slate-200/70" :class="index === 1 ? 'col-span-4' : 'col-span-2'" />
        </div>
        <div v-for="row in 5" :key="row" class="grid animate-pulse grid-cols-12 items-center gap-4 border-b border-slate-100 px-5 py-5 last:border-0">
          <div class="col-span-12 flex items-center gap-3 sm:col-span-4">
            <div class="h-10 w-10 rounded-xl bg-slate-100" />
            <div class="flex-1 space-y-2">
              <div class="h-3.5 w-2/3 rounded bg-slate-100" />
              <div class="h-3 w-1/3 rounded bg-slate-100" />
            </div>
          </div>
          <div class="col-span-4 h-3 rounded bg-slate-100" />
          <div class="col-span-4 h-3 rounded bg-slate-100" />
          <div class="col-span-4 h-5 w-16 rounded-full bg-slate-100 sm:col-span-2" />
        </div>
      </div>

      <!-- Empty -->
      <EmptyState
        v-else-if="items.length === 0"
        :title="hasActiveFilter ? 'Tidak ada produk yang cocok' : 'Belum ada produk'"
        :description="hasActiveFilter ? 'Coba ubah kata kunci atau reset filter untuk melihat produk lainnya.' : 'Mulai dengan menambahkan produk pertama beserta varian dan harganya.'"
      >
        <template #icon><Package class="h-6 w-6" /></template>
        <template #action>
          <button v-if="hasActiveFilter" type="button" class="btn-secondary" @click="resetFilters">Reset filter</button>
          <button v-else-if="can('products:write')" type="button" class="btn-primary" @click="openCreate">
            <Plus class="h-4 w-4" />
            Tambah produk
          </button>
        </template>
      </EmptyState>

      <!-- Tabel -->
      <div v-else class="overflow-x-auto">
        <table class="min-w-full divide-y divide-slate-100">
          <thead class="bg-slate-50/70">
            <tr>
              <th class="table-th">Produk</th>
              <th class="table-th">Kategori</th>
              <th class="table-th">Varian &amp; harga jual</th>
              <th class="table-th">Status</th>
              <th class="table-th hidden xl:table-cell">Diperbarui</th>
              <th v-if="can('products:write')" class="table-th text-right">Aksi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="product in items" :key="product.id" class="align-top transition hover:bg-slate-50/60">
              <td class="table-td">
                <div class="flex items-start gap-3">
                  <span class="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
                    <Package class="h-[18px] w-[18px]" />
                  </span>
                  <div class="min-w-0">
                    <p class="max-w-[280px] font-semibold text-slate-900">{{ product.name }}</p>
                    <p class="mt-0.5 font-mono text-[11px] text-slate-500">{{ product.sku }}</p>
                    <div v-if="product.is_serialized || product.is_batch_tracked" class="mt-2 flex flex-wrap gap-1.5">
                      <span v-if="product.is_serialized" class="rounded-md bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700">IMEI / Serial</span>
                      <span v-if="product.is_batch_tracked" class="rounded-md bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">Batch &amp; Expiry</span>
                    </div>
                  </div>
                </div>
              </td>
              <td class="table-td whitespace-nowrap">
                <p class="text-slate-700">{{ product.category_name }}</p>
                <p class="mt-0.5 text-[11px] text-slate-400">{{ product.category_code }} · {{ product.unit_symbol }}</p>
              </td>
              <td class="table-td">
                <p class="whitespace-nowrap font-semibold text-slate-800">{{ priceRange(product) }}</p>
                <div class="mt-1.5 flex flex-wrap gap-1.5">
                  <span
                    v-for="variant in product.variants"
                    :key="variant.id"
                    class="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium"
                    :class="variant.is_active ? 'bg-slate-100 text-slate-600' : 'bg-slate-50 text-slate-400 line-through'"
                  >
                    {{ variant.name }}
                  </span>
                </div>
              </td>
              <td class="table-td">
                <StatusBadge :tone="statusMeta(product.status).tone" :label="statusMeta(product.status).label" />
              </td>
              <td class="table-td hidden whitespace-nowrap text-xs text-slate-500 xl:table-cell">{{ formatDateTime(product.updated_at) }}</td>
              <td v-if="can('products:write')" class="table-td">
                <div class="flex items-center justify-end gap-1">
                  <button type="button" class="btn-ghost btn-sm" @click="openEdit(product)">
                    <Pencil class="h-3.5 w-3.5" />
                    Ubah
                  </button>
                  <button
                    v-if="product.status !== 'inactive'"
                    type="button"
                    class="btn-ghost btn-sm text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                    @click="confirmTarget = product"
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

    <ProductFormModal :open="modalOpen" :product-id="editingId" @close="modalOpen = false" @saved="handleSaved" />

    <ConfirmDialog
      :open="Boolean(confirmTarget)"
      title="Nonaktifkan produk?"
      :message="`Produk “${confirmTarget?.name ?? ''}” akan ditandai nonaktif dan tidak dapat dipilih untuk transaksi baru. Riwayat dan variannya tetap tersimpan, dan Anda dapat mengaktifkannya kembali lewat menu Ubah.`"
      confirm-label="Nonaktifkan produk"
      tone="danger"
      :loading="deactivating"
      @close="confirmTarget = null"
      @confirm="confirmDeactivate"
    />
  </div>
</template>
