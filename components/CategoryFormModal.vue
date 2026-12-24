<script setup lang="ts">
import { AlertCircle, Loader2 } from '@lucide/vue'
import type { CategoryRow } from '~/types'

const props = defineProps<{ open: boolean; category: CategoryRow | null }>()
const emit = defineEmits<{ close: []; saved: [category: CategoryRow, mode: 'create' | 'update'] }>()

const api = useApi()

const form = reactive({
  code: '',
  name: '',
  description: '',
  is_active: true,
})

const saving = ref(false)
const errorMessage = ref('')
const fieldErrors = ref<Record<string, string>>({})

const isEdit = computed(() => Boolean(props.category))
const CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]*$/

watch(
  () => [props.open, props.category] as const,
  ([open, category]) => {
    if (!open) return
    errorMessage.value = ''
    fieldErrors.value = {}
    Object.assign(form, {
      code: category?.code ?? '',
      name: category?.name ?? '',
      description: category?.description ?? '',
      is_active: category?.is_active ?? true,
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
  if (!code) errors.code = 'Kode kategori wajib diisi.'
  else if (!CODE_PATTERN.test(code)) errors.code = 'Kode hanya boleh berisi huruf, angka, titik, garis bawah, dan tanda hubung.'
  if (!form.name.trim()) errors.name = 'Nama kategori wajib diisi.'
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
      description: form.description.trim() || null,
      is_active: form.is_active,
    }
    const category = isEdit.value
      ? await api.put<CategoryRow>(`/api/categories/${props.category!.id}`, payload)
      : await api.post<CategoryRow>('/api/categories', payload)
    emit('saved', category, isEdit.value ? 'update' : 'create')
  } catch (error) {
    const info = extractApiError(error, 'Gagal menyimpan kategori.')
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
    :title="isEdit ? 'Ubah kategori' : 'Tambah kategori'"
    description="Kategori membantu mengelompokkan produk agar mudah dicari dan dilaporkan."
    size="sm"
    :close-disabled="saving"
    @close="close"
  >
    <form id="category-form" class="space-y-5" novalidate @submit.prevent="submit">
      <div v-if="errorMessage" class="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
        <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
        <p class="leading-relaxed">{{ errorMessage }}</p>
      </div>

      <div>
        <label for="category-name" class="label">Nama kategori</label>
        <input id="category-name" v-model="form.name" type="text" maxlength="80" class="input" :class="fieldErrors.name ? 'input-error' : ''" placeholder="Contoh: Aksesori HP" autocomplete="off">
        <p v-if="fieldErrors.name" class="field-error">{{ fieldErrors.name }}</p>
      </div>

      <div>
        <label for="category-code" class="label">Kode kategori</label>
        <input id="category-code" :value="form.code" type="text" maxlength="30" class="input font-mono uppercase" :class="fieldErrors.code ? 'input-error' : ''" placeholder="ACC" autocomplete="off" @input="onCodeInput">
        <p v-if="fieldErrors.code" class="field-error">{{ fieldErrors.code }}</p>
        <p v-else class="field-hint">Kode unik, huruf besar, tanpa spasi.</p>
      </div>

      <div>
        <div class="flex items-center justify-between">
          <label for="category-description" class="label">Deskripsi <span class="font-normal text-slate-400">(opsional)</span></label>
          <span class="text-[11px] text-slate-400">{{ form.description.length }}/500</span>
        </div>
        <textarea id="category-description" v-model="form.description" rows="3" maxlength="500" class="input resize-y" placeholder="Keterangan singkat tentang kategori ini." />
      </div>

      <label class="flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 p-4 transition hover:border-brand-300 hover:bg-brand-50/30">
        <input v-model="form.is_active" type="checkbox" class="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-500">
        <span>
          <span class="block text-sm font-semibold text-slate-800">Kategori aktif</span>
          <span class="mt-0.5 block text-xs leading-relaxed text-slate-500">Kategori nonaktif tidak dapat dipilih untuk produk baru.</span>
        </span>
      </label>
      <p v-if="fieldErrors.is_active" class="field-error">{{ fieldErrors.is_active }}</p>
    </form>

    <template #footer>
      <button type="button" class="btn-secondary" :disabled="saving" @click="close">Batal</button>
      <button type="submit" form="category-form" class="btn-primary" :disabled="saving">
        <Loader2 v-if="saving" class="h-4 w-4 animate-spin" />
        {{ saving ? 'Menyimpan...' : isEdit ? 'Simpan perubahan' : 'Simpan kategori' }}
      </button>
    </template>
  </AppModal>
</template>
