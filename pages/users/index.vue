<script setup lang="ts">
import { AlertCircle, MapPin, Pencil, Plus, Power, RefreshCw, Search, ShieldCheck, Users, X } from '@lucide/vue'
import type { LocationRow, Paginated, RoleRow, UserRow } from '~/types'

definePageMeta({ middleware: 'permission', permissions: ['users:read'], title: 'Pengguna' })
useHead({ title: 'Pengguna — Lokasi' })

const auth = useAuth()
const { can, user: currentUser } = auth
const api = useApi()
const toast = useToast()

const items = ref<UserRow[]>([])
const meta = ref({ page: 1, pageSize: 10, total: 0, totalPages: 1 })
const loading = ref(true)
const error = ref('')

const roles = ref<RoleRow[]>([])
const locations = ref<LocationRow[]>([])

const filters = reactive({ q: '', role_id: '', status: '' })

const modalOpen = ref(false)
const editing = ref<UserRow | null>(null)
const confirmTarget = ref<UserRow | null>(null)
const deactivating = ref(false)

const hasActiveFilter = computed(() => Boolean(filters.q || filters.role_id || filters.status))
const canWrite = computed(() => can('users:write'))

function roleTone(code: string): 'brand' | 'info' | 'warning' | 'neutral' {
  if (code === 'super_admin') return 'brand'
  if (code === 'warehouse_admin') return 'info'
  if (code === 'supervisor') return 'warning'
  return 'neutral'
}

async function load(page = meta.value.page) {
  loading.value = true
  error.value = ''
  try {
    const response = await api.get<Paginated<UserRow>>('/api/users', {
      page,
      pageSize: meta.value.pageSize,
      q: filters.q.trim() || undefined,
      role_id: filters.role_id || undefined,
      status: filters.status || undefined,
    })
    items.value = response.items
    meta.value = response.meta
  } catch (err) {
    error.value = extractApiError(err, 'Gagal memuat daftar pengguna.').message
  } finally {
    loading.value = false
  }
}

async function loadReferences() {
  const [rolesResult, locationsResult] = await Promise.allSettled([
    api.get<{ items: RoleRow[] }>('/api/roles'),
    api.get<Paginated<LocationRow>>('/api/locations', { pageSize: 100, status: 'active' }),
  ])
  if (rolesResult.status === 'fulfilled') roles.value = rolesResult.value.items
  if (locationsResult.status === 'fulfilled') locations.value = locationsResult.value.items
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(() => filters.q, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => { void load(1) }, 350)
})
watch([() => filters.role_id, () => filters.status], () => { void load(1) })
onBeforeUnmount(() => { if (searchTimer) clearTimeout(searchTimer) })

function resetFilters() {
  filters.q = ''
  filters.role_id = ''
  filters.status = ''
  void load(1)
}

function openCreate() {
  editing.value = null
  modalOpen.value = true
}

function openEdit(user: UserRow) {
  editing.value = user
  modalOpen.value = true
}

async function handleSaved(user: UserRow, mode: 'create' | 'update') {
  modalOpen.value = false
  toast.success(mode === 'create' ? 'Pengguna berhasil ditambahkan' : 'Perubahan pengguna disimpan', `${user.name} (${user.email})`)
  if (mode === 'update' && currentUser.value && user.id === currentUser.value.id) {
    await auth.fetchSession(true)
    if (!auth.can('users:read')) {
      await navigateTo('/403')
      return
    }
    toast.info('Sesi diperbarui', 'Perubahan pada akun Anda langsung berlaku.')
  }
  await load(mode === 'create' ? 1 : meta.value.page)
}

async function confirmDeactivate() {
  const target = confirmTarget.value
  if (!target || deactivating.value) return
  deactivating.value = true
  try {
    await api.put<UserRow>(`/api/users/${target.id}`, {
      name: target.name,
      email: target.email,
      phone: target.phone,
      is_active: false,
      assignments: target.assignments.map((assignment) => ({
        role_id: assignment.role_id,
        location_id: assignment.location_id,
        is_primary: assignment.is_primary,
      })),
    })
    toast.success('Pengguna dinonaktifkan', `${target.name} tidak dapat lagi masuk dan seluruh sesinya telah dicabut.`)
    confirmTarget.value = null
    const nextPage = items.value.length === 1 && meta.value.page > 1 ? meta.value.page - 1 : meta.value.page
    await load(nextPage)
  } catch (err) {
    toast.error('Gagal menonaktifkan pengguna', extractApiError(err, 'Silakan coba lagi.').message)
  } finally {
    deactivating.value = false
  }
}

onMounted(() => {
  void loadReferences()
  void load(1)
})
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p class="section-eyebrow">Organisasi</p>
        <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Pengguna</h2>
        <p class="mt-1.5 text-sm text-slate-500">Kelola akun, role, dan cakupan lokasi. Setiap perubahan role atau lokasi langsung berlaku pada sesi aktif pengguna.</p>
      </div>
      <button v-if="canWrite" type="button" class="btn-primary shrink-0" @click="openCreate">
        <Plus class="h-4 w-4" />
        Tambah pengguna
      </button>
    </div>

    <section class="card overflow-hidden">
      <div class="flex flex-col gap-3 border-b border-slate-100 p-4 sm:p-5 lg:flex-row lg:items-center">
        <div class="relative flex-1 lg:max-w-md">
          <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input v-model="filters.q" type="search" class="input pl-10" placeholder="Cari nama, email, atau telepon..." aria-label="Cari pengguna">
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <select v-model="filters.role_id" class="input sm:w-52" aria-label="Filter role">
            <option value="">Semua role</option>
            <option v-for="role in roles" :key="role.id" :value="role.id">{{ role.name }}</option>
          </select>
          <select v-model="filters.status" class="input sm:w-40" aria-label="Filter status">
            <option value="">Semua status</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
          </select>
          <button v-if="hasActiveFilter" type="button" class="btn-ghost btn-sm text-slate-500" @click="resetFilters">
            <X class="h-3.5 w-3.5" />
            Reset
          </button>
        </div>
      </div>

      <div v-if="error && !loading" class="flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex items-start gap-3">
          <AlertCircle class="mt-0.5 h-5 w-5 shrink-0 text-rose-500" />
          <div>
            <p class="text-sm font-semibold text-slate-900">Daftar pengguna belum dapat dimuat</p>
            <p class="mt-1 text-sm text-slate-500">{{ error }}</p>
          </div>
        </div>
        <button type="button" class="btn-secondary shrink-0" @click="load(meta.page)">
          <RefreshCw class="h-4 w-4" />
          Coba lagi
        </button>
      </div>

      <div v-else-if="loading" class="overflow-hidden">
        <div v-for="row in 5" :key="row" class="flex animate-pulse items-center gap-4 border-b border-slate-100 px-5 py-5 last:border-0">
          <div class="h-10 w-10 rounded-full bg-slate-100" />
          <div class="flex-1 space-y-2">
            <div class="h-3.5 w-1/4 rounded bg-slate-100" />
            <div class="h-3 w-1/3 rounded bg-slate-100" />
          </div>
          <div class="hidden h-5 w-24 rounded-full bg-slate-100 sm:block" />
        </div>
      </div>

      <EmptyState
        v-else-if="items.length === 0"
        :title="hasActiveFilter ? 'Tidak ada pengguna yang cocok' : 'Belum ada pengguna'"
        :description="hasActiveFilter ? 'Coba ubah kata kunci atau reset filter.' : 'Tambahkan akun pengguna dan tugaskan role agar mereka dapat masuk ke aplikasi.'"
      >
        <template #icon><Users class="h-6 w-6" /></template>
        <template #action>
          <button v-if="hasActiveFilter" type="button" class="btn-secondary" @click="resetFilters">Reset filter</button>
          <button v-else-if="canWrite" type="button" class="btn-primary" @click="openCreate">
            <Plus class="h-4 w-4" />
            Tambah pengguna
          </button>
        </template>
      </EmptyState>

      <div v-else class="overflow-x-auto">
        <table class="min-w-full divide-y divide-slate-100">
          <thead class="bg-slate-50/70">
            <tr>
              <th class="table-th">Pengguna</th>
              <th class="table-th">Role &amp; lokasi</th>
              <th class="table-th">Status</th>
              <th class="table-th hidden xl:table-cell">Terakhir masuk</th>
              <th v-if="canWrite" class="table-th text-right">Aksi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="user in items" :key="user.id" class="align-top transition hover:bg-slate-50/60">
              <td class="table-td">
                <div class="flex items-start gap-3">
                  <span class="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-700 text-xs font-bold uppercase text-white">
                    {{ user.name.slice(0, 2) }}
                  </span>
                  <div class="min-w-0">
                    <p class="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                      {{ user.name }}
                      <span v-if="user.id === currentUser?.id" class="rounded-md bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold text-brand-700">Anda</span>
                    </p>
                    <p class="mt-0.5 text-xs text-slate-500">{{ user.email }}</p>
                    <p v-if="user.phone" class="mt-0.5 text-xs text-slate-400">{{ user.phone }}</p>
                  </div>
                </div>
              </td>
              <td class="table-td">
                <div class="flex max-w-[340px] flex-col gap-1.5">
                  <div
                    v-for="assignment in user.assignments"
                    :key="`${assignment.role_id}-${assignment.location_id ?? 'all'}`"
                    class="flex flex-wrap items-center gap-1.5"
                  >
                    <StatusBadge :tone="roleTone(assignment.role_code)" :dot="false" :label="assignment.role_name" />
                    <span class="inline-flex items-center gap-1 text-xs text-slate-500">
                      <MapPin class="h-3 w-3 text-slate-400" />
                      {{ assignment.location_name ? `${assignment.location_code} · ${assignment.location_name}` : 'Semua lokasi' }}
                    </span>
                    <span v-if="assignment.is_primary" class="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
                      <ShieldCheck class="h-2.5 w-2.5" />
                      Utama
                    </span>
                  </div>
                </div>
              </td>
              <td class="table-td">
                <StatusBadge :tone="user.is_active ? 'success' : 'neutral'" :label="user.is_active ? 'Aktif' : 'Nonaktif'" />
              </td>
              <td class="table-td hidden whitespace-nowrap text-xs text-slate-500 xl:table-cell">{{ user.last_login_at ? formatDateTime(user.last_login_at) : 'Belum pernah' }}</td>
              <td v-if="canWrite" class="table-td">
                <div class="flex items-center justify-end gap-1">
                  <button type="button" class="btn-ghost btn-sm" @click="openEdit(user)">
                    <Pencil class="h-3.5 w-3.5" />
                    Ubah
                  </button>
                  <button
                    v-if="user.is_active && user.id !== currentUser?.id"
                    type="button"
                    class="btn-ghost btn-sm text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                    @click="confirmTarget = user"
                  >
                    <Power class="h-3.5 w-3.5" />
                    Nonaktifkan
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <AppPagination v-if="!loading && !error" :meta="meta" @update:page="load" />
    </section>

    <UserFormModal
      :open="modalOpen"
      :user="editing"
      :roles="roles"
      :locations="locations"
      @close="modalOpen = false"
      @saved="handleSaved"
    />

    <ConfirmDialog
      :open="Boolean(confirmTarget)"
      title="Nonaktifkan pengguna?"
      :message="`Akun “${confirmTarget?.name ?? ''}” akan dinonaktifkan, seluruh sesi aktifnya dicabut, dan ia tidak dapat masuk lagi sampai diaktifkan kembali.`"
      confirm-label="Nonaktifkan pengguna"
      tone="danger"
      :loading="deactivating"
      @close="confirmTarget = null"
      @confirm="confirmDeactivate"
    />
  </div>
</template>
