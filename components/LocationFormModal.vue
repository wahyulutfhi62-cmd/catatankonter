<script setup lang="ts">
import { AlertCircle, Loader2, Store, Warehouse } from '@lucide/vue'
import type { LocationRow, LocationType } from '~/types'

const props = defineProps<{ open: boolean; location: LocationRow | null }>()
const emit = defineEmits<{ close: []; saved: [location: LocationRow, mode: 'create' | 'update'] }>()

const api = useApi()

const form = reactive({
  code: '',
  name: '',
  type: 'counter' as LocationType,
  address: '',
  phone: '',
  is_active: true,
})

const saving = ref(false)
const errorMessage = ref('')
const fieldErrors = ref<Record<string, string>>({})

const isEdit = computed(() => Boolean(props.location))
const CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]*$/

watch(
  () => [props.open, props.location] as const,
  ([open, location]) => {
    if (!open) return
    errorMessage.value = ''
    fieldErrors.value = {}
    Object.assign(form, {
      code: location?.code ?? '',
      name: location?.name ?? '',
      type: location?.type ?? 'counter',
      address: location?.address ?? '',
      phone: location?.phone ?? '',
      is_active: location?.is_active ?? true,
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
  if (!code) errors.code = 'Kode lokasi wajib diisi.'
  else if (!CODE_PATTERN.test(code)) errors.code = 'Kode hanya boleh berisi huruf, angka, titik, garis bawah, dan tanda hubung.'
  if (!form.name.trim()) errors.name = 'Nama lokasi wajib diisi.'
  if (form.type !== 'warehouse' && form.type !== 'counter') errors.type = 'Jenis lokasi tidak valid.'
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
      type: form.type,
      address: form.address.trim() || null,
      phone: form.phone.trim() || null,
      is_active: form.is_active,
    }
    const location = isEdit.value
      ? await api.put<LocationRow>(`/api/locations/${props.location!.id}`, payload)
      : await api.post<LocationRow>('/api/locations', payload)
    emit('saved', location, isEdit.value ? 'update' : 'create')
  } catch (error) {
    const info = extractApiError(error, 'Gagal menyimpan lokasi.')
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
    :title="isEdit ? 'Ubah lokasi' : 'Tambah lokasi'"
    description="Gudang utama menjadi pusat pasokan, sedangkan counter melayani penjualan langsung ke pelanggan."
    size="md"
    :close-disabled="saving"
    @close="close"
  >
    <form id="location-form" class="space-y-5" novalidate @submit.prevent="submit">
      <div v-if="errorMessage" class="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
        <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
        <p class="leading-relaxed">{{ errorMessage }}</p>
      </div>

      <div>
        <span class="label">Jenis lokasi</span>
        <div class="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            class="flex items-start gap-3 rounded-2xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/20"
            :class="form.type === 'warehouse' ? 'border-brand-500 bg-brand-50/60 ring-2 ring-brand-500/15' : 'border-slate-200 hover:border-slate-300'"
            :aria-pressed="form.type === 'warehouse'"
            @click="form.type = 'warehouse'"
          >
            <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl" :class="form.type === 'warehouse' ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-500'">
              <Warehouse class="h-[18px] w-[18px]" />
            </span>
            <span class="min-w-0">
              <span class="block text-sm font-semibold text-slate-900">Gudang utama</span>
              <span class="mt-0.5 block text-xs leading-relaxed text-slate-500">Hanya satu gudang aktif yang diizinkan.</span>
            </span>
          </button>
          <button
            type="button"
            class="flex items-start gap-3 rounded-2xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/20"
            :class="form.type === 'counter' ? 'border-brand-500 bg-brand-50/60 ring-2 ring-brand-500/15' : 'border-slate-200 hover:border-slate-300'"
            :aria-pressed="form.type === 'counter'"
            @click="form.type = 'counter'"
          >
            <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl" :class="form.type === 'counter' ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-500'">
              <Store class="h-[18px] w-[18px]" />
            </span>
            <span class="min-w-0">
              <span class="block text-sm font-semibold text-slate-900">Counter</span>
              <span class="mt-0.5 block text-xs leading-relaxed text-slate-500">Titik penjualan dengan shift dan kasir sendiri.</span>
            </span>
          </button>
        </div>
        <p v-if="fieldErrors.type" class="field-error">{{ fieldErrors.type }}</p>
      </div>

      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <label for="location-name" class="label">Nama lokasi</label>
          <input id="location-name" v-model="form.name" type="text" maxlength="100" class="input" :class="fieldErrors.name ? 'input-error' : ''" placeholder="Contoh: Counter 5" autocomplete="off">
          <p v-if="fieldErrors.name" class="field-error">{{ fieldErrors.name }}</p>
        </div>
        <div>
          <label for="location-code" class="label">Kode lokasi</label>
          <input id="location-code" :value="form.code" type="text" maxlength="30" class="input font-mono uppercase" :class="fieldErrors.code ? 'input-error' : ''" placeholder="CT-05" autocomplete="off" @input="onCodeInput">
          <p v-if="fieldErrors.code" class="field-error">{{ fieldErrors.code }}</p>
          <p v-else class="field-hint">Unik, huruf besar, tanpa spasi.</p>
        </div>
      </div>

      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <label for="location-phone" class="label">Telepon <span class="font-normal text-slate-400">(opsional)</span></label>
          <input id="location-phone" v-model="form.phone" type="tel" maxlength="30" class="input" :class="fieldErrors.phone ? 'input-error' : ''" placeholder="021-5550106" autocomplete="off">
          <p v-if="fieldErrors.phone" class="field-error">{{ fieldErrors.phone }}</p>
        </div>
        <div>
          <label for="location-address" class="label">Alamat <span class="font-normal text-slate-400">(opsional)</span></label>
          <input id="location-address" v-model="form.address" type="text" maxlength="300" class="input" :class="fieldErrors.address ? 'input-error' : ''" placeholder="Nama jalan, nomor, kota" autocomplete="off">
          <p v-if="fieldErrors.address" class="field-error">{{ fieldErrors.address }}</p>
        </div>
      </div>

      <label class="flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 p-4 transition hover:border-brand-300 hover:bg-brand-50/30">
        <input v-model="form.is_active" type="checkbox" class="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-500">
        <span>
          <span class="block text-sm font-semibold text-slate-800">Lokasi aktif</span>
          <span class="mt-0.5 block text-xs leading-relaxed text-slate-500">Lokasi yang masih memiliki pengguna aktif atau menjadi gudang utama aktif tidak dapat dinonaktifkan.</span>
        </span>
      </label>
      <p v-if="fieldErrors.is_active" class="field-error">{{ fieldErrors.is_active }}</p>
    </form>

    <template #footer>
      <button type="button" class="btn-secondary" :disabled="saving" @click="close">Batal</button>
      <button type="submit" form="location-form" class="btn-primary" :disabled="saving">
        <Loader2 v-if="saving" class="h-4 w-4 animate-spin" />
        {{ saving ? 'Menyimpan...' : isEdit ? 'Simpan perubahan' : 'Simpan lokasi' }}
      </button>
    </template>
  </AppModal>
</template>
