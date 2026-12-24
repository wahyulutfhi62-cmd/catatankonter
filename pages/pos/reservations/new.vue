<script setup lang="ts">
import { AlertCircle, Plus, RefreshCw, Search, ShoppingCart, Timer, Trash2, User, X } from '@lucide/vue'
import type { VariantOption } from '~/types'
import { extractApiError } from '~/composables/useApi'

definePageMeta({ middleware: 'permission', permissions: ['reservations:write'], title: 'Reservasi Baru' })
useHead({ title: 'Reservasi Baru — Point of Sale' })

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

interface ReservationItem {
  variant_id: string
  variant_sku: string
  variant_name: string
  product_name: string
  quantity: number
  serial_id: string | null
  is_serialized: boolean
  selling_price: number
  available_serials: AvailableSerial[]
  serials_loading: boolean
}

const variants = ref<VariantOption[]>([])
const items = ref<ReservationItem[]>([])
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const search = ref('')

const customerName = ref('')
const customerPhone = ref('')
const hours = ref(24)

const itemTotal = computed(() => items.value.reduce((s, it) => s + it.quantity * it.selling_price, 0))
const grandTotal = computed(() => Math.round(itemTotal.value * 100) / 100)

async function changeLocation() {
  items.value = []
  error.value = ''
  await loadVariants()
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

const filteredVariants = computed(() => variants.value.filter((v: VariantOption) =>
  v.name.toLowerCase().includes(search.value.toLowerCase()) ||
  v.sku.toLowerCase().includes(search.value.toLowerCase()) ||
  v.product_name.toLowerCase().includes(search.value.toLowerCase())
))

function findItemIndex(variantId: string) {
  return items.value.findIndex((it) => it.variant_id === variantId)
}

async function loadSerials(item: ReservationItem) {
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
  error.value = ''
  const idx = findItemIndex(variant.id)
  if (idx !== -1) {
    // Produk berserial dipesan satu unit per nomor seri.
    if (items.value[idx]!.is_serialized) {
      search.value = ''
      return
    }
    items.value[idx]!.quantity += 1
  } else {
    const item: ReservationItem = {
      variant_id: variant.id, variant_sku: variant.sku, variant_name: variant.name, product_name: variant.product_name,
      quantity: 1, serial_id: null, is_serialized: variant.is_serialized, selling_price: Number(variant.selling_price),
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
  if (item.is_serialized) return
  const next = item.quantity + delta
  if (next < 1) return
  item.quantity = next
}

function selectSerial(index: number, serialId: string) {
  const item = items.value[index]!
  item.serial_id = item.serial_id === serialId ? null : serialId
}

async function saveReservation() {
  if (!locationId.value) { error.value = 'Lokasi tidak tersedia.'; return }
  if (!customerName.value.trim()) { error.value = 'Nama pelanggan wajib diisi.'; return }
  if (items.value.length === 0) { error.value = 'Minimal satu item harus ditambahkan.'; return }
  const missingSerial = items.value.find((it) => it.is_serialized && !it.serial_id)
  if (missingSerial) {
    error.value = `${missingSerial.product_name} — ${missingSerial.variant_name}: pilih nomor seri terlebih dahulu.`
    return
  }
  saving.value = true
  error.value = ''
  try {
    const reservation = await api.post<any>('/api/reservations', {
      location_id: locationId.value,
      customer_name: customerName.value.trim(),
      customer_phone: customerPhone.value.trim() || null,
      hours: hours.value,
      items: items.value.map((it) => ({
        variant_id: it.variant_id,
        quantity: it.quantity,
        serial_id: it.serial_id || null,
      })),
    })
    await navigateTo(`/pos/reservations/${reservation.id}`)
  } catch (err) {
    error.value = extractApiError(err, 'Gagal membuat reservasi.').message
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
})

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
        <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Reservasi baru</h2>
        <p class="mt-1.5 text-sm text-slate-500">Cadangkan stok selama 24 jam dengan harga terkunci.</p>
      </div>
      <NuxtLink to="/pos/reservations" class="btn-ghost btn-sm" v-if="can('reservations:read')">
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
              aria-label="Lokasi reservasi"
              :disabled="saving"
              @change="changeLocation"
            >
              <option v-for="location in counterLocations" :key="location.id" :value="location.id">{{ location.name }} ({{ location.code }})</option>
            </select>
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
                    <button type="button" class="btn-primary btn-sm" @click="addVariant(variant)">
                      <Plus class="h-3.5 w-3.5" />
                      Tambah
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- Kanan: form pelanggan + ringkasan -->
        <div class="lg:col-span-5 flex flex-col gap-4 h-[calc(100vh-140px)]">
          <div class="sticky top-4 z-10">
            <div class="flex items-center gap-2 mb-3">
              <Timer class="h-5 w-5 shrink-0 text-brand-700" />
              <h3 class="text-lg font-bold text-slate-900">Detail pelanggan</h3>
            </div>
            <div class="space-y-3">
              <div>
                <label class="block text-sm font-medium text-slate-700 mb-1.5">Nama pelanggan</label>
                <input v-model="customerName" type="text" class="input w-full" placeholder="Contoh: Budi Santoso" aria-label="Nama pelanggan">
              </div>
              <div>
                <label class="block text-sm font-medium text-slate-700 mb-1.5">Telepon pelanggan</label>
                <input v-model="customerPhone" type="tel" class="input w-full" placeholder="Contoh: 081234567890" aria-label="Telepon pelanggan">
              </div>
              <div>
                <label class="block text-sm font-medium text-slate-700 mb-1.5">Durasi reservasi</label>
                <select v-model="hours" class="input w-auto min-w-[120px]" aria-label="Durasi reservasi">
                  <option value="1">1 jam</option>
                  <option value="24" selected>24 jam</option>
                </select>
                <p class="mt-1 text-[11px] text-slate-500">Maksimal 24 jam. Harga akan terkunci.</p>
              </div>
            </div>
          </div>

          <div class="flex-1 overflow-y-auto">
            <EmptyState v-if="items.length === 0" :title="'Keranjang kosong'" :description="'Pilih produk dari daftar di kiri untuk mulai reservasi.'">
              <template #icon><ShoppingCart class="h-6 w-6" /></template>
            </EmptyState>

            <div v-else class="divide-y divide-slate-100">
              <div v-for="(item, index) in items" :key="index" class="flex flex-col gap-3 px-4 py-3.5 transition hover:bg-slate-50">
                <div class="flex items-center gap-3">
                  <div class="flex-1">
                    <p class="font-medium text-slate-800">{{ item.product_name }}</p>
                    <p class="text-xs text-slate-500">{{ item.variant_name }} · {{ item.variant_sku }}</p>
                  </div>
                  <div class="flex items-center gap-1.5">
                    <button v-if="!item.is_serialized" type="button" class="btn-ghost btn-sm p-1.5" :disabled="item.quantity <= 1" @click="changeQuantity(index, -1)">
                      <X class="h-3 w-3" />
                    </button>
                    <span class="font-mono text-sm font-semibold text-slate-800 min-w-[32px] text-center">{{ item.quantity }}</span>
                    <button v-if="!item.is_serialized" type="button" class="btn-ghost btn-sm p-1.5" @click="changeQuantity(index, 1)">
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
                  <p class="text-[11px] font-medium text-slate-600">Pilih 1 nomor seri</p>
                  <p v-if="item.serials_loading" class="mt-1 text-[11px] text-slate-400">Memuat nomor seri...</p>
                  <p v-else-if="item.available_serials.length === 0" class="mt-1 text-[11px] text-rose-600">Tidak ada nomor seri tersedia di lokasi ini.</p>
                  <div v-else class="mt-1.5 max-h-32 space-y-1 overflow-y-auto">
                    <label v-for="serial in item.available_serials" :key="serial.id" class="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                      <input
                        type="radio"
                        :name="`serial-${index}`"
                        :checked="item.serial_id === serial.id"
                        @change="selectSerial(index, serial.id)"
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
              <span>Total (terkunci)</span>
              <span>{{ formatRupiah(grandTotal) }}</span>
            </div>
            <button type="button" class="mt-3 w-full btn-primary" :disabled="saving || items.length === 0 || !customerName.trim()" @click="saveReservation">
              <span v-if="saving" class="flex items-center gap-2">
                <span class="relative flex h-4 w-4"><span class="animate-spin h-4 w-4 rounded-full border-2 border-current border-transparent border-t-brand-700"></span></span>
                Membuat reservasi...
              </span>
              <span v-else>Buat reservasi</span>
            </button>
            <p class="mt-2 text-[11px] text-slate-500">Harga dikunci selama durasi reservasi. Stok dicadangkan untuk pelanggan ini.</p>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
