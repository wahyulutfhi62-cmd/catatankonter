<script setup lang="ts">
import { AlertCircle, Loader2 } from '@lucide/vue'
import type { InventoryRow } from '~/types'

const props = defineProps<{ open: boolean; row: InventoryRow | null }>()
const emit = defineEmits<{ close: []; saved: [minStock: number] }>()

const api = useApi()
const value = ref<number | string>(0)
const saving = ref(false)
const errorMessage = ref('')
const fieldErrors = ref<Record<string, string>>({})

watch(
  () => [props.open, props.row] as const,
  ([open, row]) => {
    if (!open) return
    value.value = row?.min_stock ?? 0
    errorMessage.value = ''
    fieldErrors.value = {}
  },
  { immediate: true },
)

function close() {
  if (saving.value) return
  emit('close')
}

async function submit() {
  if (saving.value || !props.row) return
  errorMessage.value = ''
  fieldErrors.value = {}
  const numeric = Number(value.value)
  if (value.value === '' || !Number.isFinite(numeric) || !Number.isInteger(numeric) || numeric < 0) {
    fieldErrors.value = { min_stock: 'Stok minimum harus bilangan bulat 0 atau lebih.' }
    errorMessage.value = 'Periksa kembali isian yang ditandai.'
    return
  }
  saving.value = true
  try {
    const response = await api.put<{ min_stock: number }>('/api/inventory/min-stock', {
      location_id: props.row.location_id,
      variant_id: props.row.id,
      min_stock: numeric,
    })
    emit('saved', response.min_stock)
  } catch (error) {
    const info = extractApiError(error, 'Gagal menyimpan stok minimum.')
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
    title="Atur stok minimum"
    description="Sistem menandai stok menipis bila stok fisik berada di bawah atau sama dengan batas minimum."
    size="sm"
    :close-disabled="saving"
    @close="close"
  >
    <form id="min-stock-form" class="space-y-5" novalidate @submit.prevent="submit">
      <div v-if="row" class="rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3.5">
        <p class="text-sm font-semibold text-slate-900">{{ row.product_name }} — {{ row.variant_name }}</p>
        <p class="mt-0.5 font-mono text-[11px] text-slate-500">{{ row.variant_sku }} · {{ row.location_name }}</p>
        <p class="mt-2 text-xs text-slate-500">Stok fisik saat ini <span class="font-semibold text-slate-700">{{ formatNumber(row.qty_on_hand) }} {{ row.unit_symbol }}</span>.</p>
      </div>

      <div v-if="errorMessage" class="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
        <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
        <p class="leading-relaxed">{{ errorMessage }}</p>
      </div>

      <div>
        <label for="min-stock-value" class="label">Stok minimum ({{ row?.unit_symbol ?? 'unit' }})</label>
        <input
          id="min-stock-value"
          v-model="value"
          type="number"
          min="0"
          step="1"
          inputmode="numeric"
          class="input"
          :class="fieldErrors.min_stock ? 'input-error' : ''"
        >
        <p v-if="fieldErrors.min_stock" class="field-error">{{ fieldErrors.min_stock }}</p>
        <p v-else class="field-hint">Isi 0 bila lokasi ini tidak perlu peringatan stok menipis.</p>
      </div>
    </form>

    <template #footer>
      <button type="button" class="btn-secondary" :disabled="saving" @click="close">Batal</button>
      <button type="submit" form="min-stock-form" class="btn-primary" :disabled="saving">
        <Loader2 v-if="saving" class="h-4 w-4 animate-spin" />
        {{ saving ? 'Menyimpan...' : 'Simpan stok minimum' }}
      </button>
    </template>
  </AppModal>
</template>
