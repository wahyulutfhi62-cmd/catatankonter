<script setup lang="ts">
import { AlertCircle, Plus, Search, ShoppingCart, Trash2, User } from '@lucide/vue'
import type { VariantOption } from '~/types'
import { extractApiError } from '~/composables/useApi'

definePageMeta({ middleware: 'permission', permissions: ['sales:create'], title: 'Transaksi Penjualan' })
useHead({ title: 'Transaksi Penjualan — Point of Sale' })

const { user, can } = useAuth()
const api = useApi()
const route = useRoute()

const counterLocations = computed(() => (user.value?.locations ?? []).filter((location) => location.type === 'counter'))
const queryLocation = typeof route.query.location_id === 'string' ? route.query.location_id : ''
const locationId = ref(
  counterLocations.value.some((location) => location.id === queryLocation)
    ? queryLocation
    : (counterLocations.value[0]?.id || ''),
)

interface AvailableSerial {
  id: string
  serial_number: string
}

interface SaleItem {
  variant_id: string
  variant_sku: string
  variant_name: string
  product_name: string
  quantity: number
  serial_ids: string[]
  is_serialized: boolean
  selling_price: number
  available_serials: AvailableSerial[]
  serials_loading: boolean
}

const variants = ref<VariantOption[]>([])
const items = ref<SaleItem[]>([])
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const search = ref('')
const activeShift = ref<any>(null)

const customerName = ref('')
const customerPhone = ref('')
const paymentMethod = ref('cash')

const itemTotal = computed(() => items.value.reduce((s, it) => s + it.quantity * it.selling_price, 0))
const grandTotal = computed(() => Math.round(itemTotal.value * 100) / 100)

async function changeLocation() {
  items.value = []
  error.value = ''
  activeShift.value = null
  await Promise.all([loadVariants(), loadActiveShift()])
}

async function loadVariants() {
  loading.value = true
  try {
    const response = await api.get<{ items: VariantOption[] }>('/api/inventory/variants', {
      location_id: locationId.value,
      active: 'true',
    })
    variants.value = response.items
  } catch (err) {
    error.value = extractApiError(err, 'Gagal memuat daftar produk.').message
  } finally {
    loading.value = false
  }
}

async function loadActiveShift() {
  if (!locationId.value) return
  try {
    const response = await api.get<{ id: string; status: string } | null>(
      `/api/shifts/active?location_id=${encodeURIComponent(locationId.value)}`,
    )
    activeShift.value = response ?? null
  } catch {
    activeShift.value = null
  }
}

const filteredVariants = computed(() => variants.value.filter((v: VariantOption) =>
  v.name.toLowerCase().includes(search.value.toLowerCase()) ||
  v.sku.toLowerCase().includes(search.value.toLowerCase()) ||
  v.product_name.toLowerCase().includes(search.value.toLowerCase())
))

function findItemIndex(variantId: string) {
  return items.value.findIndex((it) => it.variant_id === variantId)
}

async function loadSerials(item: SaleItem) {
  item.serials_loading = true
  try {
    const response = await api.get<{ items: Array<{ id: string; serial_number: string }> }>('/api/inventory/serials', {
      location_id: locationId.value,
      variant_id: item.variant_id,
      status: 'in_stock',
      pageSize: 100,
    })
    item.available_serials = response.items ?? []
  } catch {
    item.available_serials = []
  } finally {
    item.serials_loading = false
  }
}

async function addVariant(variant: VariantOption) {
  if (!locationId.value) { error.value = 'Lokasi tidak tersedia.'; return }
  if (!activeShift.value || activeShift.value.status !== 'open') { error.value = 'Buka shift terlebih dahulu.'; return }
  error.value = ''
  const idx = findItemIndex(variant.id)
  if (idx !== -1) {
    items.value[idx].quantity += 1
  } else {
    const item: SaleItem = {
      variant_id: variant.id, variant_sku: variant.sku, variant_name: variant.name, product_name: variant.product_name,
      quantity: 1, serial_ids: [], is_serialized: variant.is_serialized, selling_price: Number(variant.selling_price),
      available_serials: [], serials_loading: false,
    }
    items.value.push(item)
    if (variant.is_serialized) {
      await loadSerials(items.value[items.value.length - 1]!)
    }
  }
  search.value = ''
}

function removeItem(index: number) {
  items.value.splice(index, 1)
}

function changeQuantity(index: number, delta: number) {
  const item = items.value[index]!
  const next = item.quantity + delta
  if (next < 1) return
  item.quantity = next
  // Serialized: jumlah nomor seri yang dipilih harus sama dengan quantity.
  if (item.is_serialized && item.serial_ids.length > next) {
    item.serial_ids = item.serial_ids.slice(0, next)
  }
}

function toggleSerial(index: number, serialId: string) {
  const item = items.value[index]!
  const pos = item.serial_ids.indexOf(serialId)
  if (pos !== -1) {
    item.serial_ids.splice(pos, 1)
    return
  }
  if (item.serial_ids.length >= item.quantity) {
    error.value = `Pilih tepat ${item.quantity} nomor seri untuk ${item.product_name}.`
    return
  }
  item.serial_ids.push(serialId)
  error.value = ''
}

async function saveSale() {
  if (!locationId.value) { error.value = 'Lokasi tidak tersedia.'; return }
  if (!activeShift.value || activeShift.value.status !== 'open') { error.value = 'Shift tidak aktif. Buka shift terlebih dahulu.'; return }
  if (items.value.length === 0) { error.value = 'Minimal satu item harus ditambahkan.'; return }
  const missingSerial = items.value.find((it) => it.is_serialized && it.serial_ids.length !== it.quantity)
  if (missingSerial) {
    error.value = `${missingSerial.product_name} — ${missingSerial.variant_name}: pilih ${missingSerial.quantity} nomor seri (saat ini ${missingSerial.serial_ids.length}).`
    return
  }
  saving.value = true
  error.value = ''
  try {
    const payload = {
      shift_id: activeShift.value.id,
      location_id: locationId.value,
      customer_name: customerName.value.trim() || null,
      customer_phone: customerPhone.value.trim() || null,
      payment_method: paymentMethod.value,
      items: items.value.map((it) => ({ variant_id: it.variant_id, quantity: it.quantity, serial_ids: it.serial_ids })),
    }
    const sale = await api.post<any>('/api/sales', payload)
    await navigateTo(`/pos/sales/${sale.id}`)
  } catch (err) {
    error.value = extractApiError(err, 'Gagal menyimpan penjualan.').message
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  if (!locationId.value) {
    loading.value = false
    error.value = 'Tidak ada lokasi counter yang dapat diakses untuk akun ini.'
    return
  }
  await loadVariants()
  await loadActiveShift()
})
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p class="section-eyebrow">Point of Sale</p>
        <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Transaksi penjualan</h2>
        <p class="mt-1.5 text-sm text-slate-500">Pilih produk, masukkan jumlah, lalu simpan transaksi tanpa diskon.</p>
      </div>
      <NuxtLink to="/pos" class="btn-ghost btn-sm" v-if="can('sales:read')">
        <X class="h-3.5 w-3.5" />
        Kembali ke daftar
      </NuxtLink>
    </div>

    <section class="card overflow-hidden">
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <!-- Kiri: daftar produk -->
        <div class="lg:col-span-7 flex flex-col gap-4">
          <div class="flex flex-wrap items-center gap-2">
            <div class="relative flex-1 min-w-[200px]">
              <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input v-model="search" type="search" class="input pl-10" placeholder="Cari produk atau SKU..." aria-label="Cari produk">
            </div>
            <select
              v-if="counterLocations.length > 1"
              v-model="locationId"
              class="input w-auto min-w-[170px]"
              aria-label="Lokasi transaksi"
              :disabled="saving"
              @change="changeLocation"
            >
              <option v-for="location in counterLocations" :key="location.id" :value="location.id">{{ location.name }} ({{ location.code }})</option>
            </select>
            <span
              v-if="can('shifts:read')"
              class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase"
              :class="activeShift?.status === 'open' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'"
            >
              {{ activeShift?.status === 'open' ? 'Shift aktif' : 'Shift belum dibuka' }}
            </span>
          </div>
          <div v-if="activeShift?.status !== 'open' && !loading" class="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <AlertCircle class="h-4 w-4 shrink-0" />
            <span>Shift belum dibuka di lokasi ini. Penjualan tidak dapat disimpan sebelum shift dibuka.</span>
            <NuxtLink v-if="can('shifts:open')" to="/pos" class="font-semibold underline">Buka shift di halaman Kasir</NuxtLink>
          </div>
          <div v-if="error" class="p-3 rounded bg-rose-50 border border-rose-100 text-sm text-rose-800">{{ error }}</div>

          <div v-if="loading" class="flex-1 overflow-hidden">
            <div v-for="row in 6" :key="row" class="flex animate-pulse items-center gap-4 border-b border-slate-100 px-5 py-5 last:border-0">
              <div class="h-10 w-10 rounded-xl bg-slate-100" />
              <div class="flex-1 space-y-2">
                <div class="h-3.5 w-1/2 rounded bg-slate-100" />
                <div class="h-3 w-1/3 rounded bg-slate-100" />
                <div class="h-3 w-1/6 rounded bg-slate-100" />
              </div>
              <div class="hidden h-5 w-20 rounded-full bg-slate-100 sm:block" />
            </div>
          </div>

          <EmptyState v-else-if="filteredVariants.length === 0" :title="'Tidak ada produk yang cocok'" :description="'Coba ubah kata kunci pencarian.'">
            <template #icon><ShoppingCart class="h-6 w-6" /></template>
          </EmptyState>
          <div v-else class="flex-1 overflow-y-auto max-h-[600px]">
            <table class="min-w-full divide-y divide-slate-100">
              <thead class="bg-slate-50/70">
                <tr>
                  <th class="table-th">Produk</th>
                  <th class="table-th text-right">Harga jual</th>
                  <th class="table-th text-right">Aksi</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                <tr v-for="variant in filteredVariants" :key="variant.id" class="transition hover:bg-slate-50/60">
                  <td class="table-td">
                    <div class="flex flex-wrap items-center gap-2">
                      <div>
                        <p class="font-medium text-slate-800">{{ variant.product_name }}</p>
                        <p class="text-xs text-slate-500">{{ variant.name }} · SKU {{ variant.sku }}</p>
                      </div>
                      <span v-if="variant.is_serialized" class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-700 text-[10px] font-semibold">
                        Serialized
                      </span>
                    </div>
                  </td>
                  <td class="table-td whitespace-nowrap text-right">
                    <span class="font-semibold text-slate-900">{{ formatRupiah(variant.selling_price) }}</span>
                  </td>
                  <td class="table-td text-right">
                    <button type="button" class="btn-primary btn-sm" :disabled="activeShift?.status !== 'open'" @click="addVariant(variant)">
                      <Plus class="h-3.5 w-3.5" />
                      Tambah
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- Kanan: keranjang -->
        <div class="lg:col-span-5 flex flex-col gap-4 h-[calc(100vh-140px)]">
          <div class="sticky top-4 z-10">
            <div class="flex items-center gap-2 mb-3">
              <ShoppingCart class="h-5 w-5 shrink-0 text-brand-700" />
              <h3 class="text-lg font-bold text-slate-900">Keranjang</h3>
            </div>
            <div v-if="activeShift?.status === 'open'" class="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-100">
              <span class="text-emerald-600 shrink-0">Shift aktif</span>
              <span class="ml-auto text-sm text-slate-600">{{ activeShift.location_name }}</span>
            </div>
            <div v-else class="flex items-center gap-2 px-3 py-2 rounded-lg bg-rose-50 border border-rose-100">
              <span class="text-rose-600 shrink-0">Shift belum dibuka</span>
            </div>
          </div>

          <div class="flex-1 overflow-y-auto">
            <EmptyState v-if="items.length === 0" :title="'Keranjang kosong'" :description="'Pilih produk dari daftar di kiri untuk mulai transaksi.'">
              <template #icon><ShoppingCart class="h-6 w-6" /></template>
            </EmptyState>

            <div v-else class="divide-y divide-slate-100">
              <div v-for="(item, index) in items" :key="index" class="flex flex-col gap-3 px-4 py-3.5 transition hover:bg-slate-50">
                <div class="flex items-center gap-3">
                  <div class="flex-1">
                    <p class="font-medium text-slate-800">{{ item.product_name }}</p>
                    <p class="text-xs text-slate-500">{{ item.variant_name }} · {{ item.variant_sku }}</p>
                    <p v-if="item.is_serialized" class="text-[11px] text-slate-400 mt-0.5">Pilih {{ item.quantity }} nomor seri</p>
                  </div>
                  <div class="flex items-center gap-1.5">
                    <button type="button" class="btn-ghost btn-sm p-1.5" :disabled="item.quantity <= 1" @click="changeQuantity(index, -1)">
                      <X class="h-3 w-3" />
                    </button>
                    <span class="font-mono text-sm font-semibold text-slate-800 min-w-[32px] text-center">{{ item.quantity }}</span>
                    <button type="button" class="btn-ghost btn-sm p-1.5" @click="changeQuantity(index, 1)">
                      <Plus class="h-3 w-3" />
                    </button>
                    <button type="button" class="ml-2 btn-ghost btn-sm p-1.5 text-rose-600 hover:bg-rose-50" @click="removeItem(index)">
                      <Trash2 class="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div class="mt-2 flex items-baseline gap-2">
                  <span class="text-sm font-semibold text-slate-700">{{ formatRupiah(item.selling_price) }}</span>
                  <span class="ml-auto font-mono text-sm font-semibold text-slate-900">{{ formatRupiah(item.quantity * item.selling_price) }}</span>
                </div>
                <div v-if="item.is_serialized" class="mt-2 p-2 rounded bg-slate-50 border border-slate-100">
                  <p class="text-[11px] font-medium text-slate-600">Nomor seri ({{ item.serial_ids.length }}/{{ item.quantity }} dipilih)</p>
                  <p v-if="item.serials_loading" class="mt-1 text-[11px] text-slate-400">Memuat nomor seri...</p>
                  <p v-else-if="item.available_serials.length === 0" class="mt-1 text-[11px] text-rose-600">Tidak ada nomor seri tersedia di lokasi ini.</p>
                  <div v-else class="mt-1.5 max-h-32 space-y-1 overflow-y-auto">
                    <label v-for="serial in item.available_serials" :key="serial.id" class="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        :checked="item.serial_ids.includes(serial.id)"
                        :disabled="!item.serial_ids.includes(serial.id) && item.serial_ids.length >= item.quantity"
                        @change="toggleSerial(index, serial.id)"
                      >
                      <span class="font-mono">{{ serial.serial_number }}</span>
                    </label>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="border-t border-slate-100 p-4 bg-slate-50">
            <div class="flex justify-between mb-1">
              <span class="text-sm text-slate-600">Subtotal</span>
              <span class="font-mono text-sm font-semibold text-slate-900">{{ formatRupiah(itemTotal) }}</span>
            </div>
            <div class="flex justify-between text-lg font-bold text-slate-900">
              <span>Total</span>
              <span>{{ formatRupiah(grandTotal) }}</span>
            </div>
            <div class="mt-3 grid grid-cols-2 gap-3">
              <select v-model="paymentMethod" class="input" aria-label="Metode pembayaran">
                <option value="cash">Tunai</option>
                <option value="card">Kartu</option>
                <option value="ewallet">E-Wallet</option>
                <option value="transfer">Transfer</option>
              </select>
              <button type="button" class="btn-primary" :disabled="saving || items.length === 0 || activeShift?.status !== 'open'" @click="saveSale">
                <span v-if="saving" class="flex items-center gap-2">
                  <span class="relative flex h-4 w-4"><span class="animate-spin h-4 w-4 rounded-full border-2 border-current border-transparent border-t-brand-700"></span></span>
                  Menyimpan...
                </span>
                <span v-else>Simpan transaksi</span>
              </button>
            </div>
            <p class="mt-2 text-[11px] text-slate-500">Tanpa diskon. Harga berlaku pada saat transaksi.</p>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
