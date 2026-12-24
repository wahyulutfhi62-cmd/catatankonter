<script setup lang="ts">
import {
  AlertCircle, ArrowLeft, ArrowRight, ArrowRightLeft, Info, Loader2, MapPin, Plus, ScanLine, Send, Trash2, X,
} from '@lucide/vue'
import type {
  InventoryRow, LocationOption, Paginated, TransferDetail, VariantOption, VariantOptionsResponse,
} from '~/types'

definePageMeta({ middleware: 'permission', permissions: ['transfers:write'], title: 'Buat Transfer' })
useHead({ title: 'Buat Transfer — Lokasi' })

const router = useRouter()
const api = useApi()
const toast = useToast()

interface SerialChoice {
  serial_id: string
  serial_number: string
}

interface TransferItemForm {
  key: string
  variant_id: string
  quantity: number | string
  serials: SerialChoice[]
}

const form = reactive({
  from_location_id: '',
  to_location_id: '',
  notes: '',
})
const items = ref<TransferItemForm[]>([{ key: 'item-1', variant_id: '', quantity: 1, serials: [] }])
let keySequence = 1

const variants = ref<VariantOption[]>([])
const locations = ref<LocationOption[]>([])
const sourceStocks = ref<InventoryRow[]>([])
const loading = ref(true)
const loadError = ref('')
const stocksLoading = ref(false)
const saving = ref(false)
const errorMessage = ref('')
const fieldErrors = ref<Record<string, string>>({})

const picker = reactive({
  open: false,
  itemKey: '',
  variantId: '',
  variantLabel: '',
  required: 1,
  initial: [] as SerialChoice[],
})

const accessibleLocations = computed(() => locations.value.filter((location) => location.accessible))
const fromLocation = computed(() => locations.value.find((location) => location.id === form.from_location_id) ?? null)
const toLocation = computed(() => locations.value.find((location) => location.id === form.to_location_id) ?? null)
const toLocationOptions = computed(() => locations.value.filter(
  (location) => location.id !== form.from_location_id && (location.accessible || accessibleLocations.value.some((item) => item.id === form.from_location_id)),
))

function variantLabel(variant: VariantOption) {
  return `${variant.product_name} — ${variant.name}`
}

function stockFor(variantId: string) {
  return sourceStocks.value.find((row) => row.id === variantId) ?? null
}

function variantInfo(variantId: string) {
  return variants.value.find((variant) => variant.id === variantId) ?? null
}

function availableVariants(item: TransferItemForm) {
  return variants.value.filter((variant) => {
    const stock = stockFor(variant.id)
    if (!stock || stock.qty_available <= 0) return false
    return !items.value.some((other) => other.key !== item.key && other.variant_id === variant.id)
  })
}

async function fetchSourceStocks(locationId: string) {
  sourceStocks.value = []
  if (!locationId) return
  stocksLoading.value = true
  try {
    const rows: InventoryRow[] = []
    let page = 1
    let totalPages = 1
    do {
      const response = await api.get<Paginated<InventoryRow>>('/api/inventory', { location_id: locationId, page, pageSize: 100 })
      rows.push(...response.items)
      totalPages = response.meta.totalPages
      page += 1
    } while (page <= totalPages)
    sourceStocks.value = rows.filter((row) => row.qty_available > 0)
  } catch (err) {
    toast.error('Gagal memuat stok lokasi asal', extractApiError(err, 'Silakan coba lagi.').message)
  } finally {
    stocksLoading.value = false
  }
}

async function init() {
  loading.value = true
  loadError.value = ''
  try {
    const options = await api.get<VariantOptionsResponse>('/api/inventory/variants')
    variants.value = options.items
    locations.value = options.locations
    if (accessibleLocations.value.length === 1) {
      form.from_location_id = accessibleLocations.value[0]!.id
      await fetchSourceStocks(form.from_location_id)
    }
  } catch (err) {
    loadError.value = extractApiError(err, 'Gagal memuat data untuk formulir transfer.').message
  } finally {
    loading.value = false
  }
}

async function onFromChange() {
  items.value = [{ key: `item-${++keySequence}`, variant_id: '', quantity: 1, serials: [] }]
  if (form.to_location_id === form.from_location_id) form.to_location_id = ''
  errorMessage.value = ''
  fieldErrors.value = {}
  await fetchSourceStocks(form.from_location_id)
}

function addItem() {
  items.value.push({ key: `item-${++keySequence}`, variant_id: '', quantity: 1, serials: [] })
}

function removeItem(index: number) {
  items.value.splice(index, 1)
}

function onVariantChange(item: TransferItemForm) {
  item.serials = []
  const stock = stockFor(item.variant_id)
  const variant = variantInfo(item.variant_id)
  item.quantity = variant?.is_serialized ? 1 : Math.min(1, stock?.qty_available ?? 1)
}

function onQuantityChange(item: TransferItemForm) {
  const variant = variantInfo(item.variant_id)
  const quantity = Number(item.quantity)
  if (variant?.is_serialized && Number.isInteger(quantity) && quantity > 0 && item.serials.length > quantity) {
    item.serials = item.serials.slice(0, quantity)
  }
}

function openPicker(item: TransferItemForm) {
  const variant = variantInfo(item.variant_id)
  if (!variant) return
  const quantity = Number(item.quantity)
  if (!Number.isInteger(quantity) || quantity < 1) {
    errorMessage.value = 'Isi jumlah barang terlebih dahulu sebelum memilih nomor seri.'
    return
  }
  picker.itemKey = item.key
  picker.variantId = item.variant_id
  picker.variantLabel = variantLabel(variant)
  picker.required = quantity
  picker.initial = [...item.serials]
  picker.open = true
}

function applyPicker(serials: SerialChoice[]) {
  const item = items.value.find((entry) => entry.key === picker.itemKey)
  picker.open = false
  if (!item) return
  // Hanya simpan nomor seri yang masih ada di daftar stok tersedia lokasi asal.
  item.serials = serials
}

function removeSerial(item: TransferItemForm, serialId: string) {
  item.serials = item.serials.filter((serial) => serial.serial_id !== serialId)
}

const totalUnits = computed(() => items.value.reduce((sum, item) => sum + (Number(item.quantity) > 0 ? Number(item.quantity) : 0), 0))

function validate(): boolean {
  const errors: Record<string, string> = {}
  if (!form.from_location_id) errors.from_location_id = 'Lokasi asal wajib dipilih.'
  if (!form.to_location_id) errors.to_location_id = 'Lokasi tujuan wajib dipilih.'
  if (form.from_location_id && form.to_location_id && form.from_location_id === form.to_location_id) {
    errors.to_location_id = 'Lokasi tujuan harus berbeda dari lokasi asal.'
  }
  if (items.value.length === 0) errors.items = 'Minimal satu item transfer harus dipilih.'
  const seen = new Set<string>()
  items.value.forEach((item, index) => {
    if (!item.variant_id) {
      errors[`items.${index}.variant_id`] = 'Varian wajib dipilih.'
      return
    }
    if (seen.has(item.variant_id)) errors[`items.${index}.variant_id`] = 'Varian ini sudah ada di daftar item.'
    seen.add(item.variant_id)
    const stock = stockFor(item.variant_id)
    const quantity = Number(item.quantity)
    if (!Number.isInteger(quantity) || quantity < 1) {
      errors[`items.${index}.quantity`] = 'Jumlah minimal 1.'
    } else if (stock && quantity > stock.qty_available) {
      errors[`items.${index}.quantity`] = `Stok tersedia hanya ${stock.qty_available} ${stock.unit_symbol}.`
    }
    const variant = variantInfo(item.variant_id)
    if (variant?.is_serialized && item.serials.length !== quantity) {
      errors[`items.${index}.serials`] = `Pilih ${Number.isFinite(quantity) ? quantity : 0} nomor seri (baru ${item.serials.length} dipilih).`
    }
  })
  if (Object.keys(errors).length > 0) {
    fieldErrors.value = errors
    errorMessage.value = 'Periksa kembali isian yang ditandai.'
    return false
  }
  fieldErrors.value = {}
  return true
}

async function submit() {
  if (saving.value) return
  errorMessage.value = ''
  if (!validate()) return
  saving.value = true
  try {
    const transfer = await api.post<TransferDetail>('/api/transfers', {
      from_location_id: form.from_location_id,
      to_location_id: form.to_location_id,
      notes: form.notes.trim(),
      items: items.value.map((item) => ({
        variant_id: item.variant_id,
        quantity: Number(item.quantity),
        serial_ids: variantInfo(item.variant_id)?.is_serialized ? item.serials.map((serial) => serial.serial_id) : [],
      })),
    })
    toast.success('Permintaan transfer diajukan', `${transfer.transfer_number} menunggu persetujuan. Stok sudah dipesan.`)
    void router.push(`/transfers/${transfer.id}`)
  } catch (error) {
    const info = extractApiError(error, 'Gagal mengajukan transfer.')
    errorMessage.value = info.message
    fieldErrors.value = info.fields
  } finally {
    saving.value = false
  }
}

onMounted(init)
</script>

<template>
  <div class="space-y-6">
    <div>
      <NuxtLink to="/transfers" class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition hover:text-brand-700">
        <ArrowLeft class="h-3.5 w-3.5" />
        Kembali ke transfer
      </NuxtLink>
      <p class="section-eyebrow mt-3">Persediaan</p>
      <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Ajukan transfer stok</h2>
      <p class="mt-1.5 text-sm text-slate-500">Pilih lokasi asal dan tujuan, lalu tentukan barang yang dipindahkan. Stok akan dipesan sampai transfer disetujui dan dikirim.</p>
    </div>

    <div v-if="loading" class="space-y-4">
      <div class="card h-40 animate-pulse" />
      <div class="card h-60 animate-pulse" />
    </div>

    <div v-else-if="loadError" class="card flex flex-col items-start gap-4 border-rose-200 p-6 sm:flex-row sm:items-center sm:justify-between">
      <div class="flex items-start gap-3">
        <AlertCircle class="mt-0.5 h-5 w-5 shrink-0 text-rose-500" />
        <div>
          <p class="text-sm font-semibold text-slate-900">Formulir transfer belum dapat dimuat</p>
          <p class="mt-1 text-sm text-slate-500">{{ loadError }}</p>
        </div>
      </div>
      <button type="button" class="btn-secondary shrink-0" @click="init">Coba lagi</button>
    </div>

    <div v-else-if="accessibleLocations.length === 0" class="card p-6">
      <EmptyState
        title="Belum ada lokasi dalam cakupan Anda"
        description="Anda memerlukan akses ke minimal satu lokasi aktif untuk mengajukan transfer stok. Hubungi Super Admin untuk penugasan lokasi."
      >
        <template #icon><MapPin class="h-6 w-6" /></template>
      </EmptyState>
    </div>

    <form v-else class="space-y-6" novalidate @submit.prevent="submit">
      <div v-if="errorMessage" class="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
        <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
        <p class="leading-relaxed">{{ errorMessage }}</p>
      </div>

      <section class="card">
        <div class="flex items-center gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <span class="grid h-9 w-9 place-items-center rounded-xl bg-brand-50 text-brand-700"><ArrowRightLeft class="h-4 w-4" /></span>
          <div>
            <h3 class="text-sm font-bold text-slate-900">Rute transfer</h3>
            <p class="text-xs text-slate-500">Transfer harus melalui persetujuan (bukan oleh pemohon) sebelum barang dikirim.</p>
          </div>
        </div>
        <div class="grid gap-5 p-5 sm:p-6 xl:grid-cols-2">
          <div>
            <label for="transfer-from" class="label">Lokasi asal (stok keluar)</label>
            <select
              id="transfer-from"
              v-model="form.from_location_id"
              class="input"
              :class="fieldErrors.from_location_id ? 'input-error' : ''"
              :disabled="accessibleLocations.length <= 1"
              @change="onFromChange"
            >
              <option value="" disabled>Pilih lokasi asal</option>
              <option v-for="location in accessibleLocations" :key="location.id" :value="location.id">{{ location.name }} ({{ location.code }})</option>
            </select>
            <p v-if="fieldErrors.from_location_id" class="field-error">{{ fieldErrors.from_location_id }}</p>
            <p v-else class="field-hint">Hanya lokasi dalam cakupan akses Anda yang dapat menjadi asal.</p>
          </div>
          <div>
            <label for="transfer-to" class="label">Lokasi tujuan (stok masuk)</label>
            <select
              id="transfer-to"
              v-model="form.to_location_id"
              class="input"
              :class="fieldErrors.to_location_id ? 'input-error' : ''"
              :disabled="!form.from_location_id"
            >
              <option value="" disabled>Pilih lokasi tujuan</option>
              <option v-for="location in toLocationOptions" :key="location.id" :value="location.id">{{ location.name }} ({{ location.code }})</option>
            </select>
            <p v-if="fieldErrors.to_location_id" class="field-error">{{ fieldErrors.to_location_id }}</p>
            <p v-else-if="!form.from_location_id" class="field-hint">Pilih lokasi asal terlebih dahulu.</p>
            <p v-else class="field-hint">Barang akan diterima di lokasi ini setelah dikirim.</p>
          </div>
          <div v-if="fromLocation && toLocation" class="xl:col-span-2">
            <div class="flex flex-col items-start gap-3 rounded-2xl border border-brand-100 bg-brand-50/60 px-4 py-3.5 sm:flex-row sm:items-center">
              <span class="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
                <MapPin class="h-4 w-4 text-brand-700" />
                {{ fromLocation.name }}
                <span class="font-mono text-[11px] font-normal text-slate-500">{{ fromLocation.code }}</span>
              </span>
              <ArrowRight class="hidden h-4 w-4 shrink-0 text-brand-600 sm:block" />
              <span class="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
                <MapPin class="h-4 w-4 text-emerald-700" />
                {{ toLocation.name }}
                <span class="font-mono text-[11px] font-normal text-slate-500">{{ toLocation.code }}</span>
              </span>
            </div>
          </div>
          <div class="xl:col-span-2">
            <label for="transfer-notes" class="label">Catatan <span class="font-normal text-slate-400">(opsional)</span></label>
            <textarea id="transfer-notes" v-model="form.notes" rows="2" maxlength="500" class="input" :class="fieldErrors.notes ? 'input-error' : ''" placeholder="Alasan permintaan, kebutuhan counter, atau info pengiriman" />
            <p v-if="fieldErrors.notes" class="field-error">{{ fieldErrors.notes }}</p>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div class="flex items-center gap-3">
            <span class="grid h-9 w-9 place-items-center rounded-xl bg-brand-50 text-brand-700"><ArrowRightLeft class="h-4 w-4" /></span>
            <div>
              <h3 class="text-sm font-bold text-slate-900">Barang yang ditransfer</h3>
              <p class="text-xs text-slate-500">{{ items.length }} baris · {{ formatNumber(totalUnits) }} unit</p>
            </div>
          </div>
          <button type="button" class="btn-secondary btn-sm" :disabled="!form.from_location_id || stocksLoading" @click="addItem">
            <Plus class="h-3.5 w-3.5" />
            Tambah item
          </button>
        </div>

        <div v-if="!form.from_location_id" class="px-6 py-10 text-center text-sm text-slate-500">
          Pilih lokasi asal untuk melihat varian dengan stok tersedia.
        </div>
        <div v-else-if="stocksLoading" class="flex items-center justify-center gap-2 px-6 py-10 text-sm text-slate-500">
          <Loader2 class="h-4 w-4 animate-spin text-brand-600" />
          Memuat stok tersedia di {{ fromLocation?.name }}...
        </div>
        <div v-else-if="sourceStocks.length === 0" class="px-6 py-10 text-center">
          <p class="text-sm font-semibold text-slate-700">Tidak ada stok tersedia di {{ fromLocation?.name }}</p>
          <p class="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">Transfer hanya dapat dibuat untuk barang dengan stok tersedia (stok fisik dikurangi stok yang sudah dipesan).</p>
        </div>
        <div v-else class="divide-y divide-slate-100">
          <div v-if="fieldErrors.items" class="mx-5 mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{{ fieldErrors.items }}</div>
          <div v-for="(item, index) in items" :key="item.key" class="p-5 sm:p-6">
            <div class="flex items-start justify-between gap-3">
              <div class="flex items-center gap-2">
                <span class="grid h-7 w-7 place-items-center rounded-lg bg-slate-100 text-xs font-bold text-slate-600">{{ index + 1 }}</span>
                <p class="text-sm font-semibold text-slate-900">{{ variantInfo(item.variant_id) ? variantLabel(variantInfo(item.variant_id)!) : 'Pilih varian' }}</p>
              </div>
              <button
                type="button"
                class="icon-btn hover:bg-rose-50 hover:text-rose-600"
                :disabled="items.length === 1"
                :aria-label="`Hapus item ${index + 1}`"
                title="Hapus item"
                @click="removeItem(index)"
              >
                <Trash2 class="h-4 w-4" />
              </button>
            </div>

            <div class="mt-4 grid gap-4 lg:grid-cols-12">
              <div class="lg:col-span-6">
                <label :for="`transfer-variant-${item.key}`" class="label">Varian (stok tersedia di asal)</label>
                <select
                  :id="`transfer-variant-${item.key}`"
                  v-model="item.variant_id"
                  class="input"
                  :class="fieldErrors[`items.${index}.variant_id`] ? 'input-error' : ''"
                  @change="onVariantChange(item)"
                >
                  <option value="" disabled>Pilih varian</option>
                  <option v-for="variant in availableVariants(item)" :key="variant.id" :value="variant.id">
                    {{ variantLabel(variant) }} — tersedia {{ stockFor(variant.id)?.qty_available }} {{ variant.unit_symbol }}
                  </option>
                </select>
                <p v-if="fieldErrors[`items.${index}.variant_id`]" class="field-error">{{ fieldErrors[`items.${index}.variant_id`] }}</p>
                <p v-else-if="variantInfo(item.variant_id)" class="field-hint">
                  {{ variantInfo(item.variant_id)!.sku }} · Tersedia <span class="font-semibold text-slate-700">{{ formatNumber(stockFor(item.variant_id)?.qty_available ?? 0) }} {{ variantInfo(item.variant_id)!.unit_symbol }}</span>
                </p>
              </div>
              <div class="lg:col-span-2">
                <label :for="`transfer-qty-${item.key}`" class="label">Jumlah</label>
                <input
                  :id="`transfer-qty-${item.key}`"
                  v-model="item.quantity"
                  type="number"
                  min="1"
                  :max="stockFor(item.variant_id)?.qty_available"
                  step="1"
                  inputmode="numeric"
                  class="input"
                  :class="fieldErrors[`items.${index}.quantity`] ? 'input-error' : ''"
                  :disabled="!item.variant_id"
                  @input="onQuantityChange(item)"
                >
                <p v-if="fieldErrors[`items.${index}.quantity`]" class="field-error">{{ fieldErrors[`items.${index}.quantity`] }}</p>
              </div>
              <div class="lg:col-span-4">
                <p class="label">Pengambilan batch</p>
                <div class="flex h-[42px] items-center rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs text-slate-600">
                  <template v-if="variantInfo(item.variant_id)?.is_serialized">Mengikuti batch nomor seri terpilih</template>
                  <template v-else-if="item.variant_id">Otomatis FIFO (batch tertua)</template>
                  <template v-else>—</template>
                </div>
              </div>

              <div v-if="variantInfo(item.variant_id)?.is_serialized" class="lg:col-span-12">
                <div class="rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
                  <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p class="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                        <ScanLine class="h-4 w-4 text-violet-600" />
                        Nomor seri yang dikirim
                      </p>
                      <p class="mt-0.5 text-xs" :class="item.serials.length === Number(item.quantity) ? 'text-emerald-700' : 'text-amber-700'">
                        Dipilih {{ item.serials.length }} dari {{ Number(item.quantity) || 0 }} nomor seri
                      </p>
                    </div>
                    <button type="button" class="btn-secondary btn-sm shrink-0" @click="openPicker(item)">
                      <ScanLine class="h-3.5 w-3.5" />
                      {{ item.serials.length > 0 ? 'Ubah pilihan' : 'Pilih nomor seri' }}
                    </button>
                  </div>
                  <div v-if="item.serials.length > 0" class="mt-3 flex flex-wrap gap-1.5">
                    <span
                      v-for="serial in item.serials"
                      :key="serial.serial_id"
                      class="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 font-mono text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200"
                    >
                      {{ serial.serial_number }}
                      <button type="button" class="rounded p-0.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600" :aria-label="`Lepas ${serial.serial_number}`" @click="removeSerial(item, serial.serial_id)">
                        <X class="h-3 w-3" />
                      </button>
                    </span>
                  </div>
                  <p v-if="fieldErrors[`items.${index}.serials`]" class="field-error">{{ fieldErrors[`items.${index}.serials`] }}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div class="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <p class="flex max-w-xl items-start gap-2 text-xs leading-relaxed text-slate-500">
          <Info class="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
          Setelah diajukan, stok dan nomor seri langsung dipesan untuk transfer ini. Transfer dapat dibatalkan selama belum dikirim.
        </p>
        <div class="flex flex-col-reverse gap-2 sm:flex-row">
          <NuxtLink to="/transfers" class="btn-secondary">Batal</NuxtLink>
          <button type="submit" class="btn-primary" :disabled="saving || stocksLoading">
            <Loader2 v-if="saving" class="h-4 w-4 animate-spin" />
            <Send v-else class="h-4 w-4" />
            {{ saving ? 'Mengajukan...' : 'Ajukan transfer' }}
          </button>
        </div>
      </div>
    </form>

    <SerialPickerModal
      :open="picker.open"
      :variant-id="picker.variantId"
      :variant-label="picker.variantLabel"
      :location-id="form.from_location_id"
      :required="picker.required"
      :initial="picker.initial"
      @close="picker.open = false"
      @confirm="applyPicker"
    />
  </div>
</template>
