<script setup lang="ts">
import { AlertCircle, Loader2 } from '@lucide/vue'
import type { SupplierRow } from '~/types'

const props = defineProps<{ open: boolean; supplier: SupplierRow | null }>()
const emit = defineEmits<{ close: []; saved: [supplier: SupplierRow, mode: 'create' | 'update'] }>()

const api = useApi()

const form = reactive({
  code: '',
  name: '',
  contact_person: '',
  phone: '',
  email: '',
  address: '',
  notes: '',
  is_active: true,
})

const saving = ref(false)
const errorMessage = ref('')
const fieldErrors = ref<Record<string, string>>({})

const isEdit = computed(() => Boolean(props.supplier))

watch(
  () => [props.open, props.supplier] as const,
  ([open, supplier]) => {
    if (!open) return
    form.code = supplier?.code ?? ''
    form.name = supplier?.name ?? ''
    form.contact_person = supplier?.contact_person ?? ''
    form.phone = supplier?.phone ?? ''
    form.email = supplier?.email ?? ''
    form.address = supplier?.address ?? ''
    form.notes = supplier?.notes ?? ''
    form.is_active = supplier?.is_active ?? true
    errorMessage.value = ''
    fieldErrors.value = {}
  },
  { immediate: true },
)

function close() {
  if (saving.value) return
  emit('close')
}

function validate(): boolean {
  const errors: Record<string, string> = {}
  if (!form.code.trim()) errors.code = 'Kode pemasok wajib diisi.'
  else if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(form.code.trim())) errors.code = 'Kode hanya boleh berisi huruf, angka, titik, garis bawah, dan tanda hubung.'
  if (!form.name.trim()) errors.name = 'Nama pemasok wajib diisi.'
  if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errors.email = 'Format email tidak valid.'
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
  const payload = {
    code: form.code.trim().toUpperCase(),
    name: form.name.trim(),
    contact_person: form.contact_person.trim(),
    phone: form.phone.trim(),
    email: form.email.trim(),
    address: form.address.trim(),
    notes: form.notes.trim(),
    is_active: form.is_active,
  }
  try {
    if (props.supplier) {
      const updated = await api.put<SupplierRow>(`/api/suppliers/${props.supplier.id}`, payload)
      emit('saved', updated, 'update')
    } else {
      const created = await api.post<SupplierRow>('/api/suppliers', payload)
      emit('saved', created, 'create')
    }
  } catch (error) {
    const info = extractApiError(error, 'Gagal menyimpan pemasok.')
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
    :title="isEdit ? 'Ubah pemasok' : 'Tambah pemasok'"
    :description="isEdit ? 'Perbarui data kontak dan status pemasok.' : 'Lengkapi data pemasok untuk kebutuhan penerimaan barang.'"
    size="lg"
    :close-disabled="saving"
    @close="close"
  >
    <form id="supplier-form" class="space-y-5" novalidate @submit.prevent="submit">
      <div v-if="errorMessage" class="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
        <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
        <p class="leading-relaxed">{{ errorMessage }}</p>
      </div>

      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <label for="supplier-code" class="label">Kode pemasok</label>
          <input id="supplier-code" v-model="form.code" type="text" maxlength="30" class="input font-mono uppercase" :class="fieldErrors.code ? 'input-error' : ''" placeholder="SUP-004" autocomplete="off">
          <p v-if="fieldErrors.code" class="field-error">{{ fieldErrors.code }}</p>
        </div>
        <div>
          <label for="supplier-name" class="label">Nama pemasok</label>
          <input id="supplier-name" v-model="form.name" type="text" maxlength="120" class="input" :class="fieldErrors.name ? 'input-error' : ''" placeholder="PT Sumber Makmur">
          <p v-if="fieldErrors.name" class="field-error">{{ fieldErrors.name }}</p>
        </div>
        <div>
          <label for="supplier-contact" class="label">Nama kontak <span class="font-normal text-slate-400">(opsional)</span></label>
          <input id="supplier-contact" v-model="form.contact_person" type="text" maxlength="100" class="input" :class="fieldErrors.contact_person ? 'input-error' : ''" placeholder="Nama PIC">
          <p v-if="fieldErrors.contact_person" class="field-error">{{ fieldErrors.contact_person }}</p>
        </div>
        <div>
          <label for="supplier-phone" class="label">Telepon <span class="font-normal text-slate-400">(opsional)</span></label>
          <input id="supplier-phone" v-model="form.phone" type="tel" maxlength="30" class="input" :class="fieldErrors.phone ? 'input-error' : ''" placeholder="021-5550000">
          <p v-if="fieldErrors.phone" class="field-error">{{ fieldErrors.phone }}</p>
        </div>
        <div class="sm:col-span-2">
          <label for="supplier-email" class="label">Email <span class="font-normal text-slate-400">(opsional)</span></label>
          <input id="supplier-email" v-model="form.email" type="email" maxlength="150" class="input" :class="fieldErrors.email ? 'input-error' : ''" placeholder="sales@pemasok.co.id" autocomplete="off">
          <p v-if="fieldErrors.email" class="field-error">{{ fieldErrors.email }}</p>
        </div>
        <div class="sm:col-span-2">
          <label for="supplier-address" class="label">Alamat <span class="font-normal text-slate-400">(opsional)</span></label>
          <textarea id="supplier-address" v-model="form.address" rows="2" maxlength="300" class="input" :class="fieldErrors.address ? 'input-error' : ''" placeholder="Alamat kantor atau gudang pemasok" />
          <p v-if="fieldErrors.address" class="field-error">{{ fieldErrors.address }}</p>
        </div>
        <div class="sm:col-span-2">
          <label for="supplier-notes" class="label">Catatan <span class="font-normal text-slate-400">(opsional)</span></label>
          <textarea id="supplier-notes" v-model="form.notes" rows="2" maxlength="500" class="input" :class="fieldErrors.notes ? 'input-error' : ''" placeholder="Ketentuan pembayaran, kategori barang, atau info lain" />
          <p v-if="fieldErrors.notes" class="field-error">{{ fieldErrors.notes }}</p>
        </div>
      </div>

      <label class="flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50/60 px-4 py-3.5">
        <input v-model="form.is_active" type="checkbox" class="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-500">
        <span>
          <span class="block text-sm font-semibold text-slate-800">Pemasok aktif</span>
          <span class="mt-0.5 block text-xs text-slate-500">Pemasok nonaktif tidak muncul saat membuat penerimaan baru, tetapi riwayatnya tetap tersimpan.</span>
        </span>
      </label>
      <p v-if="fieldErrors.is_active" class="field-error">{{ fieldErrors.is_active }}</p>
    </form>

    <template #footer>
      <button type="button" class="btn-secondary" :disabled="saving" @click="close">Batal</button>
      <button type="submit" form="supplier-form" class="btn-primary" :disabled="saving">
        <Loader2 v-if="saving" class="h-4 w-4 animate-spin" />
        {{ saving ? 'Menyimpan...' : isEdit ? 'Simpan perubahan' : 'Tambah pemasok' }}
      </button>
    </template>
  </AppModal>
</template>
