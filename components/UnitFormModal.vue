<script setup lang="ts">
import { AlertCircle, Loader2 } from '@lucide/vue'
import type { UnitRow } from '~/types'

const props = defineProps<{ open: boolean; unit: UnitRow | null }>()
const emit = defineEmits<{ close: []; saved: [unit: UnitRow, mode: 'create' | 'update'] }>()

const api = useApi()

const form = reactive({
  code: '',
  name: '',
  symbol: '',
  is_active: true,
})

const saving = ref(false)
const errorMessage = ref('')
const fieldErrors = ref<Record<string, string>>({})

const isEdit = computed(() => Boolean(props.unit))
const CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]*$/

watch(
  () => [props.open, props.unit] as const,
  ([open, unit]) => {
    if (!open) return
    errorMessage.value = ''
    fieldErrors.value = {}
    Object.assign(form, {
      code: unit?.code ?? '',
      name: unit?.name ?? '',
      symbol: unit?.symbol ?? '',
      is_active: unit?.is_active ?? true,
    })
  },
  { immediate: true },
)

function close() {
  if (saving.value) return
  emit('close')
}

function onCodeInput(event: Event) {
  form.code = (event.target as HTMLInputElement).value.toUpperCase().replace(/\s+/g, '')
}

function validate(): boolean {
  const errors: Record<string, string> = {}
  const code = form.code.trim().toUpperCase()
  if (!code) errors.code = 'Kode satuan wajib diisi.'
  else if (!CODE_PATTERN.test(code)) errors.code = 'Kode hanya boleh berisi huruf, angka, titik, garis bawah, dan tanda hubung.'
  if (!form.name.trim()) errors.name = 'Nama satuan wajib diisi.'
  if (!form.symbol.trim()) errors.symbol = 'Simbol satuan wajib diisi.'
  fieldErrors.value = errors
  if (Object.keys(errors).length > 0) {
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
  try {
    const payload = {
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      symbol: form.symbol.trim(),
      is_active: form.is_active,
    }
    const unit = isEdit.value
      ? await api.put<UnitRow>(`/api/units/${props.unit!.id}`, payload)
      : await api.post<UnitRow>('/api/units', payload)
    emit('saved', unit, isEdit.value ? 'update' : 'create')
  } catch (error) {
    const info = extractApiError(error, 'Gagal menyimpan satuan.')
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
    :title="isEdit ? 'Ubah satuan' : 'Tambah satuan'"
    description="Satuan dipakai sebagai unit hitung stok dan penjualan produk."
    size="sm"
    :close-disabled="saving"
    @close="close"
  >
    <form id="unit-form" class="space-y-5" novalidate @submit.prevent="submit">
      <div v-if="errorMessage" class="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
        <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
        <p class="leading-relaxed">{{ errorMessage }}</p>
      </div>

      <div>
        <label for="unit-name" class="label">Nama satuan</label>
        <input id="unit-name" v-model="form.name" type="text" maxlength="50" class="input" :class="fieldErrors.name ? 'input-error' : ''" placeholder="Contoh: Pieces" autocomplete="off">
        <p v-if="fieldErrors.name" class="field-error">{{ fieldErrors.name }}</p>
      </div>

      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <label for="unit-code" class="label">Kode satuan</label>
          <input id="unit-code" :value="form.code" type="text" maxlength="30" class="input font-mono uppercase" :class="fieldErrors.code ? 'input-error' : ''" placeholder="PCS" autocomplete="off" @input="onCodeInput">
          <p v-if="fieldErrors.code" class="field-error">{{ fieldErrors.code }}</p>
          <p v-else class="field-hint">Unik, huruf besar.</p>
        </div>
        <div>
          <label for="unit-symbol" class="label">Simbol</label>
          <input id="unit-symbol" v-model="form.symbol" type="text" maxlength="16" class="input" :class="fieldErrors.symbol ? 'input-error' : ''" placeholder="pcs" autocomplete="off">
          <p v-if="fieldErrors.symbol" class="field-error">{{ fieldErrors.symbol }}</p>
          <p v-else class="field-hint">Ditampilkan di stok.</p>
        </div>
      </div>

      <label class="flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 p-4 transition hover:border-brand-300 hover:bg-brand-50/30">
        <input v-model="form.is_active" type="checkbox" class="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-500">
        <span>
          <span class="block text-sm font-semibold text-slate-800">Satuan aktif</span>
          <span class="mt-0.5 block text-xs leading-relaxed text-slate-500">Satuan nonaktif tidak dapat dipilih untuk produk baru.</span>
        </span>
      </label>
      <p v-if="fieldErrors.is_active" class="field-error">{{ fieldErrors.is_active }}</p>
    </form>

    <template #footer>
      <button type="button" class="btn-secondary" :disabled="saving" @click="close">Batal</button>
      <button type="submit" form="unit-form" class="btn-primary" :disabled="saving">
        <Loader2 v-if="saving" class="h-4 w-4 animate-spin" />
        {{ saving ? 'Menyimpan...' : isEdit ? 'Simpan perubahan' : 'Simpan satuan' }}
      </button>
    </template>
  </AppModal>
</template>
