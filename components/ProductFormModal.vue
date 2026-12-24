<script setup lang="ts">
import { AlertCircle, Loader2, Plus, Trash2 } from '@lucide/vue'
import type { CategoryRow, ProductRow, ProductStatus, UnitRow } from '~/types'

const props = defineProps<{ open: boolean; productId: string | null }>()
const emit = defineEmits<{ close: []; saved: [product: ProductRow, mode: 'create' | 'update'] }>()

const api = useApi()

interface VariantForm {
  key: string
  id?: string
  sku: string
  name: string
  cost_price: number | string
  selling_price: number | string
  is_active: boolean
}

const form = reactive({
  sku: '',
  name: '',
  category_id: '',
  unit_id: '',
  description: '',
  is_serialized: false,
  is_batch_tracked: false,
  status: 'active' as ProductStatus,
  variants: [] as VariantForm[],
})

const categories = ref<CategoryRow[]>([])
const units = ref<UnitRow[]>([])
const loading = ref(false)
const saving = ref(false)
const errorMessage = ref('')
const fieldErrors = ref<Record<string, string>>({})
const stockHistoryLocked = ref(false)
const hasStock = ref(false)
let variantSequence = 0

const isEdit = computed(() => Boolean(props.productId))
const SKU_PATTERN = /^[A-Z0-9][A-Z0-9._/-]*$/
const descriptionLength = computed(() => form.description.length)

function newVariant(seed: Partial<VariantForm> = {}): VariantForm {
  variantSequence += 1
  return { key: `variant-${variantSequence}`, sku: '', name: '', cost_price: 0, selling_price: 0, is_active: true, ...seed }
}

function close() {
  if (saving.value) return
  emit('close')
}

async function loadForm() {
  loading.value = true
  errorMessage.value = ''
  fieldErrors.value = {}
  stockHistoryLocked.value = false
  hasStock.value = false
  Object.assign(form, {
    sku: '', name: '', category_id: '', unit_id: '', description: '',
    is_serialized: false, is_batch_tracked: false, status: 'active', variants: [],
  })

  try {
    const [categoryResponse, unitResponse] = await Promise.all([
      api.get<{ items: CategoryRow[] }>('/api/categories', { pageSize: 100 }),
      api.get<{ items: UnitRow[] }>('/api/units', { pageSize: 100 }),
    ])
    categories.value = categoryResponse.items
    units.value = unitResponse.items

    if (props.productId) {
      const product = await api.get<ProductRow>(`/api/products/${props.productId}`)
      stockHistoryLocked.value = Boolean(product.has_stock_history)
      hasStock.value = Boolean(product.has_stock)
      Object.assign(form, {
        sku: product.sku,
        name: product.name,
        category_id: product.category_id,
        unit_id: product.unit_id,
        description: product.description ?? '',
        is_serialized: product.is_serialized,
        is_batch_tracked: product.is_batch_tracked,
        status: product.status,
        variants: product.variants.map((variant) => newVariant({
          id: variant.id,
          sku: variant.sku,
          name: variant.name,
          cost_price: Number(variant.cost_price),
          selling_price: Number(variant.selling_price),
          is_active: variant.is_active,
        })),
      })
      if (form.variants.length === 0) form.variants = [newVariant({ sku: product.sku })]
    } else {
      const defaultUnit = unitResponse.items.find((unit) => unit.is_active && unit.code === 'PCS')
        ?? unitResponse.items.find((unit) => unit.is_active)
      form.unit_id = defaultUnit?.id ?? ''
      form.variants = [newVariant()]
    }
  } catch (error) {
    errorMessage.value = extractApiError(error, 'Gagal memuat data formulir produk.').message
  } finally {
    loading.value = false
  }
}

watch(
  () => [props.open, props.productId] as const,
  ([open]) => { if (open) void loadForm() },
  { immediate: true },
)

function onProductSkuInput(event: Event) {
  const next = (event.target as HTMLInputElement).value.toUpperCase().replace(/\s+/g, '')
  const previous = form.sku
  form.sku = next
  if (form.variants.length === 1) {
    const variant = form.variants[0]!
    if (!variant.sku || variant.sku === previous) variant.sku = next
  }
}

function addVariant() {
  const base = form.variants[0]
  form.variants.push(newVariant({
    sku: form.sku ? `${form.sku}-` : '',
    cost_price: base?.cost_price ?? 0,
    selling_price: base?.selling_price ?? 0,
  }))
}

function removeVariant(index: number) {
  if (form.variants.length <= 1) return
  form.variants.splice(index, 1)
}

function normalizeSku(value: string) {
  return value.trim().toUpperCase()
}

function validate(): boolean {
  const errors: Record<string, string> = {}
  if (!form.name.trim()) errors.name = 'Nama produk wajib diisi.'
  const productSku = normalizeSku(form.sku)
  if (!productSku) errors.sku = 'SKU produk wajib diisi.'
  else if (!SKU_PATTERN.test(productSku)) errors.sku = 'SKU hanya boleh berisi huruf, angka, titik, garis bawah, garis miring, dan tanda hubung.'
  if (!form.category_id) errors.category_id = 'Kategori wajib dipilih.'
  if (!form.unit_id) errors.unit_id = 'Satuan wajib dipilih.'

  const names = new Set<string>()
  const skus = new Set<string>()
  form.variants.forEach((variant, index) => {
    const name = variant.name.trim()
    const sku = normalizeSku(variant.sku)
    if (!name) errors[`variants.${index}.name`] = 'Nama varian wajib diisi.'
    else if (names.has(name.toLowerCase())) errors[`variants.${index}.name`] = 'Nama varian tidak boleh duplikat.'
    names.add(name.toLowerCase())

    if (!sku) errors[`variants.${index}.sku`] = 'SKU varian wajib diisi.'
    else if (!SKU_PATTERN.test(sku)) errors[`variants.${index}.sku`] = 'Format SKU tidak valid.'
    else if (skus.has(sku)) errors[`variants.${index}.sku`] = 'SKU varian tidak boleh duplikat.'
    skus.add(sku)

    const cost = variant.cost_price === '' || variant.cost_price === null ? Number.NaN : Number(variant.cost_price)
    if (!Number.isFinite(cost) || cost < 0) errors[`variants.${index}.cost_price`] = 'Harga beli tidak valid.'
    const price = variant.selling_price === '' || variant.selling_price === null ? Number.NaN : Number(variant.selling_price)
    if (!Number.isFinite(price) || price < 0) errors[`variants.${index}.selling_price`] = 'Harga jual tidak valid.'
  })

  fieldErrors.value = errors
  if (Object.keys(errors).length > 0) {
    errorMessage.value = 'Periksa kembali isian yang ditandai sebelum menyimpan.'
    return false
  }
  return true
}

async function submit() {
  if (saving.value || loading.value) return
  errorMessage.value = ''
  if (!validate()) return

  saving.value = true
  try {
    const payload = {
      sku: normalizeSku(form.sku),
      name: form.name.trim(),
      category_id: form.category_id,
      unit_id: form.unit_id,
      description: form.description.trim() || null,
      is_serialized: form.is_serialized,
      is_batch_tracked: form.is_batch_tracked,
      status: form.status,
      variants: form.variants.map((variant) => ({
        ...(variant.id ? { id: variant.id } : {}),
        sku: normalizeSku(variant.sku),
        name: variant.name.trim(),
        cost_price: Math.round(Number(variant.cost_price) * 100) / 100,
        selling_price: Math.round(Number(variant.selling_price) * 100) / 100,
        is_active: variant.is_active,
      })),
    }
    const product = isEdit.value
      ? await api.put<ProductRow>(`/api/products/${props.productId}`, payload)
      : await api.post<ProductRow>('/api/products', payload)
    emit('saved', product, isEdit.value ? 'update' : 'create')
  } catch (error) {
    const info = extractApiError(error, 'Gagal menyimpan produk.')
    errorMessage.value = info.message
    fieldErrors.value = info.fields
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <AppModal
    :open="open"
    :title="isEdit ? 'Ubah produk' : 'Tambah produk'"
    description="Kelola informasi produk, varian, serta harga beli dan harga jual."
    size="xl"
    :close-disabled="saving"
    @close="close"
  >
    <div v-if="loading" class="animate-pulse space-y-5">
      <div class="grid gap-4 sm:grid-cols-2">
        <div v-for="index in 6" :key="index" class="h-16 rounded-xl bg-slate-100" :class="index === 1 || index === 2 ? 'sm:col-span-2' : ''" />
      </div>
      <div class="h-40 rounded-2xl bg-slate-100" />
    </div>

    <form v-else id="product-form" class="space-y-7" novalidate @submit.prevent="submit">
      <div v-if="errorMessage" class="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-sm text-rose-700" role="alert">
        <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
        <p class="leading-relaxed">{{ errorMessage }}</p>
      </div>

      <!-- Informasi produk -->
      <section>
        <div class="flex items-center gap-2">
          <span class="grid h-6 w-6 place-items-center rounded-lg bg-brand-100 text-[11px] font-bold text-brand-800">1</span>
          <h3 class="text-sm font-bold text-slate-900">Informasi produk</h3>
        </div>
        <div class="mt-4 grid gap-4 sm:grid-cols-2">
          <div class="sm:col-span-2">
            <label for="product-name" class="label">Nama produk</label>
            <input id="product-name" v-model="form.name" type="text" maxlength="150" class="input" :class="fieldErrors.name ? 'input-error' : ''" placeholder="Contoh: Samsung Galaxy A56 5G" autocomplete="off">
            <p v-if="fieldErrors.name" class="field-error">{{ fieldErrors.name }}</p>
          </div>

          <div>
            <label for="product-sku" class="label">SKU produk</label>
            <input id="product-sku" :value="form.sku" type="text" maxlength="60" class="input font-mono uppercase" :class="fieldErrors.sku ? 'input-error' : ''" placeholder="HP-SAM-A56" autocomplete="off" @input="onProductSkuInput">
            <p v-if="fieldErrors.sku" class="field-error">{{ fieldErrors.sku }}</p>
            <p v-else class="field-hint">Kode unik produk. Gunakan huruf besar tanpa spasi.</p>
          </div>

          <div>
            <label for="product-status" class="label">Status produk</label>
            <select id="product-status" v-model="form.status" class="input" :class="fieldErrors.status ? 'input-error' : ''">
              <option value="active">Aktif — dapat dijual</option>
              <option value="inactive" :disabled="isEdit && hasStock && form.status !== 'inactive'">Nonaktif — disembunyikan</option>
              <option value="discontinued">Dihentikan — tidak diproduksi lagi</option>
            </select>
            <p v-if="fieldErrors.status" class="field-error">{{ fieldErrors.status }}</p>
            <p v-else-if="isEdit && hasStock" class="field-hint">Produk yang masih memiliki stok tidak dapat dinonaktifkan.</p>
          </div>

          <div>
            <label for="product-category" class="label">Kategori</label>
            <select id="product-category" v-model="form.category_id" class="input" :class="fieldErrors.category_id ? 'input-error' : ''">
              <option value="" disabled>Pilih kategori</option>
              <option v-for="category in categories" :key="category.id" :value="category.id" :disabled="!category.is_active && form.category_id !== category.id">
                {{ category.name }}{{ !category.is_active ? ' (Nonaktif)' : '' }}
              </option>
            </select>
            <p v-if="fieldErrors.category_id" class="field-error">{{ fieldErrors.category_id }}</p>
          </div>

          <div>
            <label for="product-unit" class="label">Satuan</label>
            <select id="product-unit" v-model="form.unit_id" class="input" :class="fieldErrors.unit_id ? 'input-error' : ''">
              <option value="" disabled>Pilih satuan</option>
              <option v-for="unit in units" :key="unit.id" :value="unit.id" :disabled="!unit.is_active && form.unit_id !== unit.id">
                {{ unit.name }} ({{ unit.symbol }}){{ !unit.is_active ? ' — Nonaktif' : '' }}
              </option>
            </select>
            <p v-if="fieldErrors.unit_id" class="field-error">{{ fieldErrors.unit_id }}</p>
          </div>

          <div class="sm:col-span-2">
            <div class="flex items-center justify-between">
              <label for="product-description" class="label">Deskripsi <span class="font-normal text-slate-400">(opsional)</span></label>
              <span class="text-[11px] text-slate-400">{{ descriptionLength }}/1000</span>
            </div>
            <textarea id="product-description" v-model="form.description" rows="3" maxlength="1000" class="input resize-y" placeholder="Spesifikasi singkat atau catatan produk." />
          </div>

          <div class="sm:col-span-1">
            <label
              class="flex items-start gap-3 rounded-2xl border border-slate-200 p-4 transition"
              :class="stockHistoryLocked ? 'cursor-not-allowed bg-slate-50' : 'cursor-pointer hover:border-brand-300 hover:bg-brand-50/30'"
            >
              <input v-model="form.is_serialized" type="checkbox" :disabled="stockHistoryLocked" class="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50">
              <span>
                <span class="block text-sm font-semibold" :class="stockHistoryLocked ? 'text-slate-500' : 'text-slate-800'">Wajib IMEI / serial per unit</span>
                <span class="mt-0.5 block text-xs leading-relaxed text-slate-500">
                  {{ stockHistoryLocked ? 'Terkunci karena produk sudah memiliki riwayat persediaan.' : 'Untuk smartphone, SIM, dan perangkat dengan identitas unik.' }}
                </span>
              </span>
            </label>
            <p v-if="fieldErrors.is_serialized" class="field-error">{{ fieldErrors.is_serialized }}</p>
          </div>

          <div class="sm:col-span-1">
            <label
              class="flex items-start gap-3 rounded-2xl border border-slate-200 p-4 transition"
              :class="stockHistoryLocked ? 'cursor-not-allowed bg-slate-50' : 'cursor-pointer hover:border-brand-300 hover:bg-brand-50/30'"
            >
              <input v-model="form.is_batch_tracked" type="checkbox" :disabled="stockHistoryLocked" class="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50">
              <span>
                <span class="block text-sm font-semibold" :class="stockHistoryLocked ? 'text-slate-500' : 'text-slate-800'">Lacak batch &amp; kedaluwarsa</span>
                <span class="mt-0.5 block text-xs leading-relaxed text-slate-500">
                  {{ stockHistoryLocked ? 'Terkunci karena produk sudah memiliki riwayat persediaan.' : 'Untuk voucher, kartu perdana, atau barang dengan masa berlaku.' }}
                </span>
              </span>
            </label>
            <p v-if="fieldErrors.is_batch_tracked" class="field-error">{{ fieldErrors.is_batch_tracked }}</p>
          </div>
        </div>
      </section>

      <!-- Varian & harga -->
      <section>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="flex items-center gap-2">
              <span class="grid h-6 w-6 place-items-center rounded-lg bg-brand-100 text-[11px] font-bold text-brand-800">2</span>
              <h3 class="text-sm font-bold text-slate-900">Varian &amp; harga</h3>
            </div>
            <p class="mt-1.5 pl-8 text-xs leading-relaxed text-slate-500">Stok dan harga dicatat per varian. Produk tanpa variasi cukup memakai satu varian.</p>
          </div>
          <button type="button" class="btn-secondary btn-sm" @click="addVariant">
            <Plus class="h-3.5 w-3.5" />
            Tambah varian
          </button>
        </div>

        <p v-if="fieldErrors.variants" class="field-error">{{ fieldErrors.variants }}</p>

        <div class="mt-4 space-y-3">
          <div v-for="(variant, index) in form.variants" :key="variant.key" class="rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
            <div class="mb-3 flex items-center justify-between gap-3">
              <p class="text-xs font-bold uppercase tracking-[0.12em] text-slate-500">Varian {{ index + 1 }}</p>
              <div class="flex items-center gap-3">
                <label class="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
                  <input v-model="variant.is_active" type="checkbox" class="h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-500">
                  Aktif
                </label>
                <button
                  v-if="form.variants.length > 1"
                  type="button"
                  class="grid h-8 w-8 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                  :aria-label="`Hapus varian ${index + 1}`"
                  @click="removeVariant(index)"
                >
                  <Trash2 class="h-4 w-4" />
                </button>
              </div>
            </div>

            <div class="grid gap-3 md:grid-cols-12">
              <div class="md:col-span-4">
                <label :for="`variant-name-${variant.key}`" class="label text-xs">Nama varian</label>
                <input :id="`variant-name-${variant.key}`" v-model="variant.name" type="text" maxlength="80" class="input" :class="fieldErrors[`variants.${index}.name`] ? 'input-error' : ''" placeholder="Contoh: 8GB / 256GB">
                <p v-if="fieldErrors[`variants.${index}.name`]" class="field-error">{{ fieldErrors[`variants.${index}.name`] }}</p>
              </div>
              <div class="md:col-span-4">
                <label :for="`variant-sku-${variant.key}`" class="label text-xs">SKU varian</label>
                <input :id="`variant-sku-${variant.key}`" v-model="variant.sku" type="text" maxlength="60" class="input font-mono uppercase" :class="fieldErrors[`variants.${index}.sku`] ? 'input-error' : ''" placeholder="HP-SAM-A56-8-256">
                <p v-if="fieldErrors[`variants.${index}.sku`]" class="field-error">{{ fieldErrors[`variants.${index}.sku`] }}</p>
              </div>
              <div class="md:col-span-2">
                <label :for="`variant-cost-${variant.key}`" class="label text-xs">Harga beli</label>
                <div class="relative">
                  <span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">Rp</span>
                  <input :id="`variant-cost-${variant.key}`" v-model.number="variant.cost_price" type="number" min="0" step="100" class="input pl-9" :class="fieldErrors[`variants.${index}.cost_price`] ? 'input-error' : ''" placeholder="0">
                </div>
                <p v-if="fieldErrors[`variants.${index}.cost_price`]" class="field-error">{{ fieldErrors[`variants.${index}.cost_price`] }}</p>
              </div>
              <div class="md:col-span-2">
                <label :for="`variant-price-${variant.key}`" class="label text-xs">Harga jual</label>
                <div class="relative">
                  <span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">Rp</span>
                  <input :id="`variant-price-${variant.key}`" v-model.number="variant.selling_price" type="number" min="0" step="100" class="input pl-9" :class="fieldErrors[`variants.${index}.selling_price`] ? 'input-error' : ''" placeholder="0">
                </div>
                <p v-if="fieldErrors[`variants.${index}.selling_price`]" class="field-error">{{ fieldErrors[`variants.${index}.selling_price`] }}</p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </form>

    <template #footer>
      <button type="button" class="btn-secondary" :disabled="saving" @click="close">Batal</button>
      <button type="submit" form="product-form" class="btn-primary" :disabled="loading || saving">
        <Loader2 v-if="saving" class="h-4 w-4 animate-spin" />
        {{ saving ? 'Menyimpan...' : isEdit ? 'Simpan perubahan' : 'Simpan produk' }}
      </button>
    </template>
  </AppModal>
</template>
