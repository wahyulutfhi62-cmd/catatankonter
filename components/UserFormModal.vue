<script setup lang="ts">
import { AlertCircle, Eye, EyeOff, Loader2, Plus, Trash2 } from '@lucide/vue'
import type { LocationRow, Paginated, RoleRow, UserRow } from '~/types'

const props = defineProps<{
  open: boolean
  user: UserRow | null
  roles: RoleRow[]
  locations: LocationRow[]
}>()
const emit = defineEmits<{ close: []; saved: [user: UserRow, mode: 'create' | 'update'] }>()

const api = useApi()
const { user: currentUser } = useAuth()

interface AssignmentForm {
  key: string
  role_id: string
  location_id: string
  is_primary: boolean
}

const form = reactive({
  name: '',
  email: '',
  phone: '',
  password: '',
  is_active: true,
  assignments: [] as AssignmentForm[],
})

const saving = ref(false)
const errorMessage = ref('')
const fieldErrors = ref<Record<string, string>>({})
const showPassword = ref(false)
let assignmentSequence = 0

const isEdit = computed(() => Boolean(props.user))
const editingSelf = computed(() => Boolean(props.user && currentUser.value && props.user.id === currentUser.value.id))

function newAssignment(seed: Partial<AssignmentForm> = {}): AssignmentForm {
  assignmentSequence += 1
  return { key: `assignment-${assignmentSequence}`, role_id: '', location_id: '', is_primary: false, ...seed }
}

function roleByCode(code: string) {
  return props.roles.find((role) => role.code === code)
}

function roleFor(assignment: AssignmentForm): RoleRow | undefined {
  return props.roles.find((role) => role.id === assignment.role_id)
}

function requiresLocation(assignment: AssignmentForm): boolean {
  const role = roleFor(assignment)
  if (!role) return false
  return role.code !== 'super_admin'
}

function needsLocation(assignment: AssignmentForm): boolean {
  return roleFor(assignment)?.code === 'counter_staff'
}

watch(
  () => [props.open, props.user, props.roles, props.locations] as const,
  ([open, user]) => {
    if (!open) return
    errorMessage.value = ''
    fieldErrors.value = {}
    showPassword.value = false
    const assignments: AssignmentForm[] = (user?.assignments ?? []).map((assignment) => newAssignment({
      role_id: assignment.role_id,
      location_id: assignment.location_id ?? '',
      is_primary: assignment.is_primary,
    }))
    if (assignments.length === 0) {
      const fallbackRole = roleByCode('counter_staff') ?? props.roles[0]
      assignments.push(newAssignment({ role_id: fallbackRole?.id ?? '', is_primary: true }))
    }
    if (!assignments.some((assignment) => assignment.is_primary)) assignments[0]!.is_primary = true

    Object.assign(form, {
      name: user?.name ?? '',
      email: user?.email ?? '',
      phone: user?.phone ?? '',
      password: '',
      is_active: user?.is_active ?? true,
      assignments,
    })
  },
  { immediate: true },
)

function close() {
  if (saving.value) return
  emit('close')
}

function onRoleChange(assignment: AssignmentForm) {
  const role = roleFor(assignment)
  if (role?.code === 'super_admin') assignment.location_id = ''
  if (assignment.role_id && form.assignments.length === 1) assignment.is_primary = true
}

function addAssignment() {
  form.assignments.push(newAssignment({ is_primary: false }))
}

function removeAssignment(index: number) {
  if (form.assignments.length <= 1) return
  const wasPrimary = form.assignments[index]?.is_primary
  form.assignments.splice(index, 1)
  if (wasPrimary && form.assignments.length > 0) form.assignments[0]!.is_primary = true
}

function setPrimary(index: number) {
  form.assignments.forEach((assignment, assignmentIndex) => {
    assignment.is_primary = assignmentIndex === index
  })
}

function validate(): boolean {
  const errors: Record<string, string> = {}
  if (!form.name.trim()) errors.name = 'Nama wajib diisi.'
  const email = form.email.trim().toLowerCase()
  if (!email) errors.email = 'Email wajib diisi.'
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Format email tidak valid.'
  if (!isEdit.value) {
    if (!form.password) errors.password = 'Kata sandi wajib diisi.'
    else if (form.password.length < 8) errors.password = 'Kata sandi minimal 8 karakter.'
  } else if (form.password && form.password.length < 8) {
    errors.password = 'Kata sandi minimal 8 karakter.'
  }

  const seen = new Set<string>()
  form.assignments.forEach((assignment, index) => {
    if (!assignment.role_id) errors[`assignments.${index}.role_id`] = 'Role wajib dipilih.'
    const role = roleFor(assignment)
    if (role?.code === 'counter_staff' && !assignment.location_id) {
      errors[`assignments.${index}.location_id`] = 'Karyawan Counter wajib memiliki lokasi.'
    }
    const key = `${assignment.role_id}:${assignment.location_id || 'all'}`
    if (assignment.role_id && seen.has(key)) {
      errors[`assignments.${index}.role_id`] = 'Role dan lokasi yang sama sudah ditugaskan.'
    }
    seen.add(key)
  })
  if (editingSelf.value && !form.is_active) errors.is_active = 'Anda tidak dapat menonaktifkan akun sendiri.'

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
    const assignments = form.assignments.map((assignment) => ({
      role_id: assignment.role_id,
      location_id: assignment.location_id || null,
      is_primary: assignment.is_primary,
    }))
    const base = {
      name: form.name.trim(),
      email: form.email.trim().toLowerCase(),
      phone: form.phone.trim() || null,
      is_active: form.is_active,
      assignments,
    }
    const user = isEdit.value
      ? await api.put<UserRow>(`/api/users/${props.user!.id}`, { ...base, ...(form.password ? { password: form.password } : {}) })
      : await api.post<UserRow>('/api/users', { ...base, password: form.password })
    emit('saved', user, isEdit.value ? 'update' : 'create')
  } catch (error) {
    const info = extractApiError(error, 'Gagal menyimpan pengguna.')
    errorMessage.value = info.message
    fieldErrors.value = { ...info.fields }
    if (info.fields.assignments && !Object.keys(info.fields).some((key) => key.startsWith('assignments.'))) {
      errorMessage.value = `${info.message} ${info.fields.assignments}`.trim()
    }
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <AppModal
    :open="open"
    :title="isEdit ? 'Ubah pengguna' : 'Tambah pengguna'"
    description="Atur identitas, kata sandi, role, dan cakupan lokasi yang dapat diakses pengguna."
    size="lg"
    :close-disabled="saving"
    @close="close"
  >
    <form id="user-form" class="space-y-7" novalidate @submit.prevent="submit">
      <div v-if="errorMessage" class="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-sm text-rose-700" role="alert">
        <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
        <p class="leading-relaxed">{{ errorMessage }}</p>
      </div>

      <!-- Identitas -->
      <section>
        <div class="flex items-center gap-2">
          <span class="grid h-6 w-6 place-items-center rounded-lg bg-brand-100 text-[11px] font-bold text-brand-800">1</span>
          <h3 class="text-sm font-bold text-slate-900">Informasi akun</h3>
        </div>
        <div class="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label for="user-name" class="label">Nama lengkap</label>
            <input id="user-name" v-model="form.name" type="text" maxlength="100" class="input" :class="fieldErrors.name ? 'input-error' : ''" placeholder="Contoh: Budi Santoso" autocomplete="off">
            <p v-if="fieldErrors.name" class="field-error">{{ fieldErrors.name }}</p>
          </div>
          <div>
            <label for="user-email" class="label">Email</label>
            <input id="user-email" v-model="form.email" type="email" maxlength="150" class="input" :class="fieldErrors.email ? 'input-error' : ''" placeholder="nama@lokasi.local" autocomplete="off" inputmode="email">
            <p v-if="fieldErrors.email" class="field-error">{{ fieldErrors.email }}</p>
            <p v-else class="field-hint">Dipakai untuk masuk ke aplikasi.</p>
          </div>
          <div>
            <label for="user-phone" class="label">Telepon <span class="font-normal text-slate-400">(opsional)</span></label>
            <input id="user-phone" v-model="form.phone" type="tel" maxlength="30" class="input" :class="fieldErrors.phone ? 'input-error' : ''" placeholder="0812-xxxx-xxxx" autocomplete="off">
            <p v-if="fieldErrors.phone" class="field-error">{{ fieldErrors.phone }}</p>
          </div>
          <div>
            <label for="user-password" class="label">
              Kata sandi
              <span v-if="isEdit" class="font-normal text-slate-400">(kosongkan jika tidak diubah)</span>
            </label>
            <div class="relative">
              <input
                id="user-password"
                v-model="form.password"
                :type="showPassword ? 'text' : 'password'"
                maxlength="128"
                class="input pr-11"
                :class="fieldErrors.password ? 'input-error' : ''"
                :placeholder="isEdit ? 'Minimal 8 karakter' : 'Minimal 8 karakter'"
                autocomplete="new-password"
              >
              <button
                type="button"
                class="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                :aria-label="showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'"
                @click="showPassword = !showPassword"
              >
                <EyeOff v-if="showPassword" class="h-4 w-4" />
                <Eye v-else class="h-4 w-4" />
              </button>
            </div>
            <p v-if="fieldErrors.password" class="field-error">{{ fieldErrors.password }}</p>
            <p v-else-if="isEdit" class="field-hint">Mengganti kata sandi akan mencabut semua sesi pengguna tersebut (kecuali akun Anda sendiri).</p>
          </div>
        </div>

        <label class="mt-4 flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 p-4 transition hover:border-brand-300 hover:bg-brand-50/30">
          <input v-model="form.is_active" type="checkbox" class="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-500" :disabled="editingSelf">
          <span>
            <span class="block text-sm font-semibold text-slate-800">Akun aktif</span>
            <span class="mt-0.5 block text-xs leading-relaxed text-slate-500">
              {{ editingSelf ? 'Anda tidak dapat menonaktifkan akun sendiri.' : 'Akun nonaktif tidak dapat masuk dan seluruh sesinya dicabut.' }}
            </span>
          </span>
        </label>
        <p v-if="fieldErrors.is_active" class="field-error">{{ fieldErrors.is_active }}</p>
      </section>

      <!-- Role & lokasi -->
      <section>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="flex items-center gap-2">
              <span class="grid h-6 w-6 place-items-center rounded-lg bg-brand-100 text-[11px] font-bold text-brand-800">2</span>
              <h3 class="text-sm font-bold text-slate-900">Role &amp; cakupan lokasi</h3>
            </div>
            <p class="mt-1.5 pl-8 text-xs leading-relaxed text-slate-500">Satu pengguna dapat memiliki lebih dari satu role. Role utama menentukan tampilan ruang kerja.</p>
          </div>
          <button type="button" class="btn-secondary btn-sm" @click="addAssignment">
            <Plus class="h-3.5 w-3.5" />
            Tambah penugasan
          </button>
        </div>

        <p v-if="fieldErrors.assignments" class="field-error">{{ fieldErrors.assignments }}</p>

        <div class="mt-4 space-y-3">
          <div v-for="(assignment, index) in form.assignments" :key="assignment.key" class="rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
            <div class="mb-3 flex items-center justify-between gap-3">
              <p class="text-xs font-bold uppercase tracking-[0.12em] text-slate-500">Penugasan {{ index + 1 }}</p>
              <div class="flex items-center gap-3">
                <label class="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
                  <input type="radio" name="primary-assignment" class="h-4 w-4 border-slate-300 text-brand-700 focus:ring-brand-500" :checked="assignment.is_primary" @change="setPrimary(index)">
                  Role utama
                </label>
                <button
                  v-if="form.assignments.length > 1"
                  type="button"
                  class="grid h-8 w-8 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                  :aria-label="`Hapus penugasan ${index + 1}`"
                  @click="removeAssignment(index)"
                >
                  <Trash2 class="h-4 w-4" />
                </button>
              </div>
            </div>

            <div class="grid gap-3 sm:grid-cols-2">
              <div>
                <label :for="`assignment-role-${assignment.key}`" class="label text-xs">Role</label>
                <select
                  :id="`assignment-role-${assignment.key}`"
                  v-model="assignment.role_id"
                  class="input"
                  :class="fieldErrors[`assignments.${index}.role_id`] ? 'input-error' : ''"
                  @change="onRoleChange(assignment)"
                >
                  <option value="" disabled>Pilih role</option>
                  <option v-for="role in roles" :key="role.id" :value="role.id">{{ role.name }}</option>
                </select>
                <p v-if="fieldErrors[`assignments.${index}.role_id`]" class="field-error">{{ fieldErrors[`assignments.${index}.role_id`] }}</p>
                <p v-else-if="roleFor(assignment)?.description" class="field-hint">{{ roleFor(assignment)?.description }}</p>
              </div>
              <div>
                <label :for="`assignment-location-${assignment.key}`" class="label text-xs">
                  Lokasi
                  <span v-if="!requiresLocation(assignment)" class="font-normal text-slate-400">(semua lokasi)</span>
                </label>
                <select
                  v-if="requiresLocation(assignment)"
                  :id="`assignment-location-${assignment.key}`"
                  v-model="assignment.location_id"
                  class="input"
                  :class="fieldErrors[`assignments.${index}.location_id`] ? 'input-error' : ''"
                >
                  <option value="">{{ needsLocation(assignment) ? 'Pilih lokasi counter' : 'Semua lokasi' }}</option>
                  <option v-for="location in locations" :key="location.id" :value="location.id">
                    {{ location.code }} — {{ location.name }}
                  </option>
                </select>
                <div v-else class="flex h-[42px] items-center rounded-xl border border-dashed border-slate-200 bg-white px-3.5 text-sm text-slate-500">
                  Super Admin selalu mengakses semua lokasi
                </div>
                <p v-if="fieldErrors[`assignments.${index}.location_id`]" class="field-error">{{ fieldErrors[`assignments.${index}.location_id`] }}</p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </form>

    <template #footer>
      <button type="button" class="btn-secondary" :disabled="saving" @click="close">Batal</button>
      <button type="submit" form="user-form" class="btn-primary" :disabled="saving">
        <Loader2 v-if="saving" class="h-4 w-4 animate-spin" />
        {{ saving ? 'Menyimpan...' : isEdit ? 'Simpan perubahan' : 'Simpan pengguna' }}
      </button>
    </template>
  </AppModal>
</template>
