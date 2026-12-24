<script setup lang="ts">
import {
  AlertCircle, ChevronDown, FileText, Info, Loader2, PackagePlus, Plus, Save, Trash2, X,
} from '@lucide/vue'
import type { LocationOption, ReceiptDetail, SupplierRow, VariantOption, VariantOptionsResponse } from '~/types'

const props = defineProps<{ receiptId: string | null }>()
const emit = defineEmits<{ saved: [receipt: ReceiptDetail, mode: 'create' | 'update']; cancel: [] }>()

const api = useApi()

interface ItemForm {
  key: string
  variant_id: string
  batch_code: string
  expiry_date: string
  quantity: number | string
  unit_cost: number | string
  serialsText: string
}

const form = reactive({
  location_id: '',
  supplier_id: '',
  receipt_date: new Date().toISOString().slice(0, 10),
  notes: '',
})
const items = ref<ItemForm[]>([])

const variants = ref<VariantOption[]>([])
const locations = ref<LocationOption[]>([])
const suppliers = ref<SupplierRow[]>([])

const loading = ref(true)
const loadError = ref('')
const saving = ref(false)
const errorMessage = ref('')
const fieldErrors = ref<Record<string, string>>({})
const receiptNumber = ref<string | null>(null)
const receiptStatus = ref<'draft' | 'posted' | null>(null)

let keySequence = 0
const isEdit = computed(() => Boolean(props.receiptId))

const accessibleLocations = computed(() => locations.value.filter((location) => location.accessible !== false))

function newItem(partial: Partial<ItemForm> = {}): ItemForm {
  keySequence += 1
  return {
    key: `item-${keySequence}`,
    variant_id: '',
    batch_code: '',
    expiry_date: '',
    quantity: 1,
    unit_cost: '',
    serialsText: '',
    ...partial,
  }
}

function variantOf(item: ItemForm) {
  return variants.value.find((variant) => variant.id === item.variant_id) ?? null
}

function parseSerials(text: string): string[] {
  return text
    .split(/[\n,;\t]+/)
    .map((serial) => serial.trim().toUpperCase())
    .filter((serial) => serial.length > 0)
}

function serialsOf(item: ItemForm) {
  return parseSerials(item.serialsText)
}

function lineTotal(item: ItemForm): number {
  const quantity = Number(item.quantity)
  const cost = Number(item.unit_cost)
  if (!Number.isFinite(quantity) || !Number.isFinite(cost)) return 0
  return Math.round(quantity * cost * 100) / 100
}

const grandTotal = computed(() => items.value.reduce((sum, item) => sum + lineTotal(item), 0))
const totalQuantity = computed(() => items.value.reduce((sum, item) => sum + (Number.isFinite(Number(item.quantity)) ? Number(item.quantity) : 0), 0))

function itemIssue(item: ItemForm, index: number): string {
  const variant = variantOf(item)
  const serverError = fieldErrors.value[`items.${index}.serial_numbers`]
    || fieldErrors.value[`items.${index}.batch_code`]
    || fieldErrors.value[`items.${index}.variant_id`]
    || fieldErrors.value[`items.${index}.quantity`]
    || fieldErrors.value[`items.${index}.unit_cost`]
    || ''
  if (serverError) return serverError
  if (!variant) return ''
  const quantity = Number(item.quantity)
  if (variant.is_serialized && Number.isInteger(quantity) && quantity > 0) {
    const count = serialsOf(item).length
    if (count !== quantity) return `Wajib ${quantity} nomor seri — saat ini ${count}.`
  }
  if (!variant.is_serialized && item.serialsText.trim()) return 'Produk ini bukan produk berserial; kosongkan nomor seri.'
  if (variant.is_batch_tracked && !item.batch_code.trim()) return 'Kode batch wajib diisi untuk produk dengan pelacakan batch.'
  return ''
}

function addItem() {
  items.value.push(newItem())
}

function removeItem(index: number) {
  items.value.splice(index, 1)
}

function onVariantChange(item: ItemForm) {
  const variant = variantOf(item)
  if (variant && item.unit_cost === '') item.unit_cost = variant.cost_price
}

async function loadOptions() {
  const [optionsResponse, supplierResponse] = await Promise.all([
    api.get<VariantOptionsResponse>('/api/inventory/variants'),
    api.get<{ items: SupplierRow[] }>('/api/suppliers', { status: 'active', pageSize: 100 }),
  ])
  variants.value = optionsResponse.items
  locations.value = optionsResponse.locations
  suppliers.value = supplierResponse.items
}

async function loadReceipt(id: string) {
  const receipt = await api.get<ReceiptDetail>(`/api/receipts/${id}`)
  receiptNumber.value = receipt.receipt_number
  receiptStatus.value = receipt.status
  form.location_id = receipt.location_id
  form.supplier_id = receipt.supplier_id ?? ''
  form.receipt_date = receipt.receipt_date
  form.notes = receipt.notes ?? ''
  items.value = receipt.items.map((item) => newItem({
    variant_id: item.variant_id,
    batch_code: item.input_batch_code ?? (item.is_batch_tracked ? item.batch_code ?? '' : ''),
    expiry_date: item.expiry_date ?? '',
    quantity: item.quantity,
    unit_cost: item.unit_cost,
    serialsText: item.serial_numbers.join('\n'),
  }))
  return receipt
}

async function init() {
  loading.value = true
  loadError.value = ''
  try {
    await loadOptions()
    if (props.receiptId) {
      const receipt = await loadReceipt(props.receiptId)
      // Varian nonaktif yang sudah tercatat di draft tetap ditampilkan agar baris tidak kosong.
      for (const line of receipt.items) {
        if (!variants.value.some((variant) => variant.id === line.variant_id)) {
          variants.value.push({
            id: line.variant_id, sku: line.variant_sku, name: line.variant_name, cost_price: line.unit_cost,
            selling_price: 0, product_id: '', product_name: line.product_name, product_sku: line.product_sku,
            is_serialized: line.is_serialized, is_batch_tracked: line.is_batch_tracked, category_name: '', unit_symbol: 'unit',
          })
        }
      }
    } else {
      if (accessibleLocations.value.length === 1) form.location_id = accessibleLocations.value[0]!.id
      items.value = [newItem()]
    }
  } catch (err) {
    loadError.value = extractApiError(err, 'Gagal memuat formulir penerimaan.').message
  } finally {
    loading.value = false
  }
}

function validate(): boolean {
  const errors: Record<string, string> = {}
  fieldErrors.value = {}
  if (!form.location_id) errors.location_id = 'Lokasi penerimaan wajib dipilih.'
  if (!form.receipt_date) errors.receipt_date = 'Tanggal terima wajib diisi.'
  items.value.forEach((item, index) => {
    if (!item.variant_id) errors[`items.${index}.variant_id`] = 'Varian wajib dipilih.'
    const quantity = Number(item.quantity)
    if (!Number.isInteger(quantity) || quantity < 1) errors[`items.${index}.quantity`] = 'Jumlah minimal 1.'
    const cost = Number(item.unit_cost)
    if (item.unit_cost === '' || !Number.isFinite(cost) || cost < 0) errors[`items.${index}.unit_cost`] = 'Harga beli wajib diisi.'
    const variant = variantOf(item)
    if (variant?.is_serialized && serialsOf(item).length !== quantity) {
      errors[`items.${index}.serial_numbers`] = `Jumlah nomor seri harus sama dengan jumlah barang (${Number.isFinite(quantity) ? quantity : 0}).`
    }
    if (variant && !variant.is_serialized && item.serialsText.trim()) {
      errors[`items.${index}.serial_numbers`] = 'Produk ini tidak menggunakan nomor seri.'
    }
    if (variant?.is_batch_tracked && !item.batch_code.trim()) {
      errors[`items.${index}.batch_code`] = 'Kode batch wajib diisi.'
    }
  })
  if (items.value.length === 0) errors.items = 'Minimal satu item penerimaan harus diisi.'
  if (Object.keys(errors).length > 0) {
    fieldErrors.value = errors
    errorMessage.value = 'Periksa kembali isian yang ditandai.'
    return false
  }
  return true
}

async function submit() {
  if (saving.value) return
  errorMessage.value = ''
  if (!validate()) return
  saving.value = true
  const payload = {
    location_id: form.location_id,
    supplier_id: form.supplier_id || null,
    receipt_date: form.receipt_date,
    notes: form.notes.trim(),
    items: items.value.map((item) => {
      const variant = variantOf(item)
      return {
        variant_id: item.variant_id,
        batch_code: item.batch_code.trim() || null,
        expiry_date: item.expiry_date || null,
        quantity: Number(item.quantity),
        unit_cost: Number(item.unit_cost),
        serial_numbers: variant?.is_serialized ? serialsOf(item) : [],
      }
    }),
  }
  try {
    const receipt = props.receiptId
      ? await api.put<ReceiptDetail>(`/api/receipts/${props.receiptId}`, payload)
      : await api.post<ReceiptDetail>('/api/receipts', payload)
    emit('saved', receipt, props.receiptId ? 'update' : 'create')
  } catch (error) {
    const info = extractApiError(error, 'Gagal menyimpan penerimaan.')
    errorMessage.value = info.message
    fieldErrors.value = info.fields
  } finally {
    saving.value = false
  }
}

watch(() => props.receiptId, () => { void init() }, { immediate: true })
</script>

<template>
  <div v-if="loading" class="space-y-4">
    <div class="card animate-pulse space-y-4 p-6">
      <div class="h-4 w-40 rounded bg-slate-100" />
      <div class="grid gap-4 sm:grid-cols-3">
        <div v-for="n in 3" :key="n" class="h-10 rounded-xl bg-slate-100" />
      </div>
    </div>
    <div class="card h-48 animate-pulse" />
  </div>

  <div v-else-if="loadError" class="card flex flex-col items-start gap-4 border-rose-200 p-6 sm:flex-row sm:items-center sm:justify-between">
    <div class="flex items-start gap-3">
      <AlertCircle class="mt-0.5 h-5 w-5 shrink-0 text-rose-500" />
      <div>
        <p class="text-sm font-semibold text-slate-900">Formulir penerimaan belum dapat dimuat</p>
        <p class="mt-1 text-sm text-slate-500">{{ loadError }}</p>
      </div>
    </div>
    <button type="button" class="btn-secondary shrink-0" @click="init">Coba lagi</button>
  </div>

  <form v-else class="space-y-6" novalidate @submit.prevent="submit">
    <div v-if="receiptStatus === 'posted'" class="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-sm text-amber-800">
      <Info class="mt-0.5 h-4 w-4 shrink-0" />
      <p class="leading-relaxed">Penerimaan ini sudah diposting dan stok sudah tercatat. Dokumen yang diposting tidak dapat diubah.</p>
    </div>

    <div v-if="errorMessage" class="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
      <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
      <p class="leading-relaxed">{{ errorMessage }}</p>
    </div>

    <section class="card overflow-visible">
      <div class="flex items-center gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
        <span class="grid h-9 w-9 place-items-center rounded-xl bg-brand-50 text-brand-700"><FileText class="h-4 w-4" /></span>
        <div>
          <h3 class="text-sm font-bold text-slate-900">Informasi dokumen</h3>
          <p class="text-xs text-slate-500">
            <span v-if="receiptNumber">No. {{ receiptNumber }}</span>
            <span v-else>Nomor dokumen dibuat otomatis saat disimpan.</span>
          </p>
        </div>
      </div>
      <div class="grid gap-4 p-5 sm:grid-cols-2 sm:p-6 xl:grid-cols-3">
        <div>
          <label for="receipt-location" class="label">Lokasi penerimaan</label>
          <select id="receipt-location" v-model="form.location_id" class="input" :class="fieldErrors.location_id ? 'input-error' : ''" :disabled="accessibleLocations.length <= 1 && Boolean(form.location_id)">
            <option value="" disabled>Pilih lokasi</option>
            <option v-for="location in accessibleLocations" :key="location.id" :value="location.id">{{ location.name }} ({{ location.code }})</option>
          </select>
          <p v-if="fieldErrors.location_id" class="field-error">{{ fieldErrors.location_id }}</p>
          <p v-else class="field-hint">Stok akan ditambahkan ke lokasi ini setelah diposting.</p>
        </div>
        <div>
          <label for="receipt-date" class="label">Tanggal terima</label>
          <input id="receipt-date" v-model="form.receipt_date" type="date" class="input" :class="fieldErrors.receipt_date ? 'input-error' : ''">
          <p v-if="fieldErrors.receipt_date" class="field-error">{{ fieldErrors.receipt_date }}</p>
          <p v-else class="field-hint">Menentukan urutan FIFO batch.</p>
        </div>
        <div>
          <label for="receipt-supplier" class="label">Pemasok <span class="font-normal text-slate-400">(opsional)</span></label>
          <select id="receipt-supplier" v-model="form.supplier_id" class="input" :class="fieldErrors.supplier_id ? 'input-error' : ''">
            <option value="">Tanpa pemasok</option>
            <option v-for="supplier in suppliers" :key="supplier.id" :value="supplier.id">{{ supplier.name }} ({{ supplier.code }})</option>
          </select>
          <p v-if="fieldErrors.supplier_id" class="field-error">{{ fieldErrors.supplier_id }}</p>
        </div>
        <div class="sm:col-span-2 xl:col-span-3">
          <label for="receipt-notes" class="label">Catatan <span class="font-normal text-slate-400">(opsional)</span></label>
          <textarea id="receipt-notes" v-model="form.notes" rows="2" maxlength="1000" class="input" :class="fieldErrors.notes ? 'input-error' : ''" placeholder="Nomor surat jalan, kondisi barang, atau catatan lain" />
          <p v-if="fieldErrors.notes" class="field-error">{{ fieldErrors.notes }}</p>
        </div>
      </div>
    </section>

    <section class="card">
      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
        <div class="flex items-center gap-3">
          <span class="grid h-9 w-9 place-items-center rounded-xl bg-brand-50 text-brand-700"><PackagePlus class="h-4 w-4" /></span>
          <div>
            <h3 class="text-sm font-bold text-slate-900">Item barang diterima</h3>
            <p class="text-xs text-slate-500">{{ items.length }} baris · {{ formatNumber(totalQuantity) }} unit</p>
          </div>
        </div>
        <button type="button" class="btn-secondary btn-sm" @click="addItem">
          <Plus class="h-3.5 w-3.5" />
          Tambah item
        </button>
      </div>

      <div v-if="fieldErrors.items" class="mx-5 mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{{ fieldErrors.items }}</div>

      <div v-if="items.length === 0" class="px-6 py-10 text-center">
        <p class="text-sm text-slate-500">Belum ada item. Tambahkan minimal satu barang yang diterima.</p>
        <button type="button" class="btn-primary btn-sm mt-4" @click="addItem">
          <Plus class="h-3.5 w-3.5" />
          Tambah item
        </button>
      </div>

      <div v-else class="divide-y divide-slate-100">
        <div v-for="(item, index) in items" :key="item.key" class="p-5 sm:p-6">
          <div class="flex items-start justify-between gap-3">
            <div class="flex items-center gap-2">
              <span class="grid h-7 w-7 place-items-center rounded-lg bg-slate-100 text-xs font-bold text-slate-600">{{ index + 1 }}</span>
              <p class="text-sm font-semibold text-slate-900">
                {{ variantOf(item) ? `${variantOf(item)!.product_name} — ${variantOf(item)!.name}` : 'Pilih varian' }}
              </p>
              <span v-if="variantOf(item)?.is_serialized" class="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700 ring-1 ring-inset ring-violet-600/10">Serial</span>
              <span v-if="variantOf(item)?.is_batch_tracked" class="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-inset ring-sky-600/10">Batch</span>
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
            <div class="lg:col-span-5">
              <label :for="`item-variant-${item.key}`" class="label">Produk &amp; varian</label>
              <select
                :id="`item-variant-${item.key}`"
                v-model="item.variant_id"
                class="input"
                :class="fieldErrors[`items.${index}.variant_id`] ? 'input-error' : ''"
                @change="onVariantChange(item)"
              >
                <option value="" disabled>Pilih varian</option>
                <option v-for="variant in variants" :key="variant.id" :value="variant.id">
                  {{ variant.product_name }} — {{ variant.name }} ({{ variant.sku }})
                </option>
              </select>
              <p v-if="fieldErrors[`items.${index}.variant_id`]" class="field-error">{{ fieldErrors[`items.${index}.variant_id`] }}</p>
              <p v-else-if="variantOf(item)" class="field-hint">Harga beli acuan: {{ formatRupiah(variantOf(item)!.cost_price) }} · Satuan {{ variantOf(item)!.unit_symbol }}</p>
            </div>
            <div class="lg:col-span-2">
              <label :for="`item-qty-${item.key}`" class="label">Jumlah</label>
              <input
                :id="`item-qty-${item.key}`"
                v-model="item.quantity"
                type="number"
                min="1"
                step="1"
                inputmode="numeric"
                class="input"
                :class="fieldErrors[`items.${index}.quantity`] ? 'input-error' : ''"
              >
              <p v-if="fieldErrors[`items.${index}.quantity`]" class="field-error">{{ fieldErrors[`items.${index}.quantity`] }}</p>
            </div>
            <div class="lg:col-span-2">
              <label :for="`item-cost-${item.key}`" class="label">Harga beli / unit</label>
              <input
                :id="`item-cost-${item.key}`"
                v-model="item.unit_cost"
                type="number"
                min="0"
                step="0.01"
                inputmode="decimal"
                class="input"
                :class="fieldErrors[`items.${index}.unit_cost`] ? 'input-error' : ''"
                placeholder="0"
              >
              <p v-if="fieldErrors[`items.${index}.unit_cost`]" class="field-error">{{ fieldErrors[`items.${index}.unit_cost`] }}</p>
            </div>
            <div class="lg:col-span-3">
              <p class="label">Subtotal</p>
              <div class="flex h-[42px] items-center justify-end rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-bold text-slate-900">
                {{ formatRupiah(lineTotal(item)) }}
              </div>
            </div>

            <div class="lg:col-span-4">
              <label :for="`item-batch-${item.key}`" class="label">
                Kode batch
                <span v-if="variantOf(item)?.is_batch_tracked" class="text-rose-600">*</span>
                <span v-else class="font-normal text-slate-400">(opsional)</span>
              </label>
              <input
                :id="`item-batch-${item.key}`"
                v-model="item.batch_code"
                type="text"
                maxlength="60"
                class="input font-mono uppercase"
                :class="fieldErrors[`items.${index}.batch_code`] ? 'input-error' : ''"
                :placeholder="variantOf(item)?.is_batch_tracked ? 'Wajib, mis. BATCH-001' : 'Otomatis bila kosong'"
              >
              <p v-if="fieldErrors[`items.${index}.batch_code`]" class="field-error">{{ fieldErrors[`items.${index}.batch_code`] }}</p>
            </div>
            <div class="lg:col-span-3">
              <label :for="`item-expiry-${item.key}`" class="label">Kedaluwarsa <span class="font-normal text-slate-400">(opsional)</span></label>
              <input
                :id="`item-expiry-${item.key}`"
                v-model="item.expiry_date"
                type="date"
                class="input"
                :class="fieldErrors[`items.${index}.expiry_date`] ? 'input-error' : ''"
              >
              <p v-if="fieldErrors[`items.${index}.expiry_date`]" class="field-error">{{ fieldErrors[`items.${index}.expiry_date`] }}</p>
            </div>
            <div class="lg:col-span-5">
              <label :for="`item-serials-${item.key}`" class="label">
                Nomor seri / IMEI
                <span v-if="variantOf(item)?.is_serialized" class="text-rose-600">*</span>
                <span v-else class="font-normal text-slate-400">(tidak diperlukan)</span>
              </label>
              <textarea
                v-if="variantOf(item)?.is_serialized"
                :id="`item-serials-${item.key}`"
                v-model="item.serialsText"
                rows="3"
                class="input font-mono text-xs"
                :class="fieldErrors[`items.${index}.serial_numbers`] || (itemIssue(item, index) ? 'input-error' : '')"
                placeholder="Satu nomor seri per baris"
              />
              <div v-else class="flex h-[42px] items-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3.5 text-xs text-slate-400">
                {{ variantOf(item) ? 'Varian ini tidak memerlukan nomor seri.' : 'Pilih varian terlebih dahulu.' }}
              </div>
              <p v-if="variantOf(item)?.is_serialized" class="mt-1.5 text-[11px] text-slate-500">
                Diterima: <span class="font-semibold text-slate-700">{{ serialsOf(item).length }}</span> dari {{ variantOf(item)?.is_serialized ? Number(item.quantity) || 0 : 0 }} nomor seri
              </p>
            </div>
          </div>

          <p v-if="itemIssue(item, index) && !fieldErrors[`items.${index}.serial_numbers`]" class="mt-3 flex items-start gap-1.5 text-xs font-medium text-rose-600">
            <AlertCircle class="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {{ itemIssue(item, index) }}
          </p>
        </div>
      </div>
    </section>

    <div class="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div>
        <p class="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Total penerimaan</p>
        <p class="mt-1 text-2xl font-bold tracking-tight text-slate-900">{{ formatRupiah(grandTotal) }}</p>
        <p class="mt-0.5 text-xs text-slate-500">{{ items.length }} baris · {{ formatNumber(totalQuantity) }} unit</p>
      </div>
      <div class="flex flex-col-reverse gap-2 sm:flex-row">
        <button type="button" class="btn-secondary" :disabled="saving" @click="emit('cancel')">
          <X class="h-4 w-4" />
          Batal
        </button>
        <button type="submit" class="btn-primary" :disabled="saving">
          <Loader2 v-if="saving" class="h-4 w-4 animate-spin" />
          <Save v-else class="h-4 w-4" />
          {{ saving ? 'Menyimpan...' : isEdit ? 'Simpan perubahan draft' : 'Simpan sebagai draft' }}
        </button>
      </div>
    </div>
    <p class="flex items-start gap-2 text-xs leading-relaxed text-slate-500">
      <ChevronDown class="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
      Draft belum menambah stok. Setelah disimpan, buka detail penerimaan lalu klik <span class="font-semibold text-slate-700">Posting penerimaan</span> untuk mencatat batch, nomor seri, dan mutasi stok.
    </p>
  </form>
</template>
