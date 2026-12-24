<script setup lang="ts">
import {
  ArrowLeftRight, ArrowRight, ArrowUpRight, Boxes, CircleDollarSign, MapPin, Package, RefreshCw, ScanLine, ShieldCheck, Store,
  Tags, TriangleAlert, Users, Warehouse,
} from '@lucide/vue'
import type { DashboardData } from '~/types'

definePageMeta({ middleware: 'permission', permissions: ['dashboard:read'], title: 'Dashboard' })
useHead({ title: 'Dashboard — Lokasi' })

const { user, can } = useAuth()
const api = useApi()

const data = ref<DashboardData | null>(null)
const loading = ref(true)
const error = ref('')

const todayLabel = computed(() => new Intl.DateTimeFormat('id-ID', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
}).format(new Date()))

const firstName = computed(() => user.value?.name?.split(/\s+/)[0] ?? 'Pengguna')

const greeting = computed(() => {
  const hour = new Date().getHours()
  if (hour < 11) return 'Selamat pagi'
  if (hour < 15) return 'Selamat siang'
  if (hour < 18) return 'Selamat sore'
  return 'Selamat malam'
})

const statCards = computed(() => {
  const current = data.value
  if (!current) return []
  return [
    {
      label: 'Produk aktif',
      value: formatNumber(current.stats.productsActive),
      note: `${formatNumber(current.stats.productsTotal)} total · ${formatNumber(current.stats.productsInactive)} nonaktif`,
      icon: Package,
      iconClass: 'bg-brand-50 text-brand-700',
      to: can('products:read') ? '/products' : null,
    },
    {
      label: 'Kategori aktif',
      value: formatNumber(current.stats.categoriesActive),
      note: `${formatNumber(current.stats.unitsActive)} satuan aktif`,
      icon: Tags,
      iconClass: 'bg-sky-50 text-sky-700',
      to: can('categories:read') ? '/categories' : null,
    },
    {
      label: 'Lokasi aktif',
      value: formatNumber(current.stats.locationsTotal),
      note: `${formatNumber(current.stats.warehouses)} gudang · ${formatNumber(current.stats.counters)} counter`,
      icon: MapPin,
      iconClass: 'bg-amber-50 text-amber-700',
      to: can('locations:read') ? '/locations' : null,
    },
    {
      label: 'Perangkat berserial',
      value: formatNumber(current.stats.productsSerialized),
      note: 'Produk wajib IMEI/serial per unit',
      icon: ScanLine,
      iconClass: 'bg-violet-50 text-violet-700',
      to: can('products:read') ? '/products' : null,
    },
  ]
})

const inventoryCards = computed(() => {
  const inventory = data.value?.inventory
  if (!inventory) return []
  return [
    {
      label: 'Nilai stok (HPP)',
      value: formatRupiah(inventory.total_value),
      note: 'Sisa batch × harga beli (FIFO)',
      icon: CircleDollarSign,
      iconClass: 'bg-emerald-50 text-emerald-700',
      to: '/inventory',
    },
    {
      label: 'Unit di tangan',
      value: formatNumber(inventory.total_on_hand),
      note: `${formatNumber(inventory.total_reserved)} dipesan untuk transfer`,
      icon: Boxes,
      iconClass: 'bg-brand-50 text-brand-700',
      to: '/inventory',
    },
    {
      label: 'Stok menipis / habis',
      value: `${formatNumber(inventory.low_stock_count)} / ${formatNumber(inventory.out_of_stock_count)}`,
      note: 'Varian di bawah atau sama dengan batas minimum',
      icon: TriangleAlert,
      iconClass: 'bg-amber-50 text-amber-700',
      to: '/inventory?stock_status=low',
    },
    {
      label: 'Transfer berjalan',
      value: formatNumber(inventory.pending_transfers ?? 0),
      note: 'Menunggu persetujuan, disetujui, atau dalam perjalanan',
      icon: ArrowLeftRight,
      iconClass: 'bg-sky-50 text-sky-700',
      to: can('transfers:read') ? '/transfers' : null,
    },
  ]
})

const maxRoleTotal = computed(() => Math.max(1, ...(data.value?.roleSummary.map((role) => role.total) ?? [1])))

const scopeDescription = computed(() => {
  if (!user.value) return ''
  if (user.value.allLocations) return 'Seluruh lokasi aktif'
  if (user.value.locations.length === 0) return 'Belum ada lokasi aktif yang ditugaskan'
  return user.value.locations.map((location) => location.name).join(', ')
})

async function load() {
  loading.value = true
  error.value = ''
  try {
    data.value = await api.get<DashboardData>('/api/dashboard')
  } catch (err) {
    error.value = extractApiError(err, 'Gagal memuat ringkasan dashboard.').message
  } finally {
    loading.value = false
  }
}

function statusMeta(status: string) {
  if (status === 'active') return { tone: 'success' as const, label: 'Aktif' }
  if (status === 'discontinued') return { tone: 'warning' as const, label: 'Dihentikan' }
  return { tone: 'neutral' as const, label: 'Nonaktif' }
}

onMounted(load)
</script>

<template>
  <div class="space-y-6">
    <!-- Hero -->
    <section class="relative overflow-hidden rounded-3xl bg-brand-950 px-6 py-7 text-white shadow-lift sm:px-8 sm:py-8">
      <div class="pointer-events-none absolute inset-0" style="background-image: radial-gradient(ellipse 55% 90% at 100% 0%, rgba(79,175,159,0.4), transparent 60%), radial-gradient(ellipse 40% 60% at 85% 110%, rgba(255,195,74,0.18), transparent 65%);" />
      <div class="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div class="max-w-2xl">
          <p class="text-[11px] font-bold uppercase tracking-[0.2em] text-accent-300">{{ todayLabel }}</p>
          <h2 class="mt-3 text-2xl font-bold leading-tight tracking-tight sm:text-3xl">
            {{ greeting }}, {{ firstName }}.
          </h2>
          <p class="mt-2 max-w-xl text-sm leading-relaxed text-brand-100/70">
            Berikut ringkasan katalog, persediaan, dan akses ruang kerja Anda. Data ditampilkan sesuai role dan cakupan lokasi yang ditugaskan.
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-brand-50">
            <ShieldCheck class="h-3.5 w-3.5 text-accent-300" />
            {{ user?.roleName }}
          </span>
          <NuxtLink v-if="can('products:read')" to="/products" class="inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-2 text-xs font-semibold text-brand-950 transition hover:bg-brand-50">
            Lihat katalog
            <ArrowUpRight class="h-3.5 w-3.5" />
          </NuxtLink>
        </div>
      </div>
    </section>

    <!-- Error -->
    <div v-if="error && !loading" class="card flex flex-col items-start gap-4 border-rose-200 p-6 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p class="font-semibold text-slate-900">Dashboard belum dapat dimuat</p>
        <p class="mt-1 text-sm text-slate-500">{{ error }}</p>
      </div>
      <button type="button" class="btn-secondary shrink-0" @click="load">
        <RefreshCw class="h-4 w-4" />
        Coba lagi
      </button>
    </div>

    <!-- Skeleton -->
    <template v-if="loading">
      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div v-for="index in 4" :key="index" class="card animate-pulse p-5">
          <div class="flex items-center justify-between">
            <div class="h-3 w-24 rounded bg-slate-100" />
            <div class="h-10 w-10 rounded-xl bg-slate-100" />
          </div>
          <div class="mt-5 h-8 w-20 rounded bg-slate-100" />
          <div class="mt-2 h-3 w-32 rounded bg-slate-100" />
        </div>
      </div>
      <div class="grid gap-6 xl:grid-cols-3">
        <div class="card h-72 animate-pulse xl:col-span-2" />
        <div class="card h-72 animate-pulse" />
      </div>
    </template>

    <template v-else-if="data">
      <!-- Statistik -->
      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <component
          :is="card.to ? 'NuxtLink' : 'div'"
          v-for="card in statCards"
          :key="card.label"
          :to="card.to || undefined"
          class="card group relative overflow-hidden p-5 transition"
          :class="card.to ? 'hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lift' : ''"
        >
          <div class="flex items-start justify-between gap-3">
            <p class="text-sm font-medium text-slate-500">{{ card.label }}</p>
            <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl" :class="card.iconClass">
              <component :is="card.icon" class="h-[18px] w-[18px]" />
            </span>
          </div>
          <p class="mt-4 text-3xl font-bold tracking-tight text-slate-900">{{ card.value }}</p>
          <p class="mt-1.5 text-xs leading-relaxed text-slate-500">{{ card.note }}</p>
        </component>
      </div>

      <!-- Persediaan -->
      <section v-if="data.inventory && can('inventory:read')" class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="text-base font-bold tracking-tight text-slate-900">Ringkasan persediaan</h3>
            <p class="mt-0.5 text-xs text-slate-500">Stok dan nilai persediaan pada lokasi dalam cakupan Anda</p>
          </div>
          <NuxtLink to="/inventory" class="btn-secondary btn-sm">
            Lihat stok
            <ArrowRight class="h-3.5 w-3.5" />
          </NuxtLink>
        </div>
        <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <component
            :is="card.to ? 'NuxtLink' : 'div'"
            v-for="card in inventoryCards"
            :key="card.label"
            :to="card.to || undefined"
            class="card group relative overflow-hidden p-5 transition"
            :class="card.to ? 'hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lift' : ''"
          >
            <div class="flex items-start justify-between gap-3">
              <p class="text-sm font-medium text-slate-500">{{ card.label }}</p>
              <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl" :class="card.iconClass">
                <component :is="card.icon" class="h-[18px] w-[18px]" />
              </span>
            </div>
            <p class="mt-4 text-2xl font-bold tracking-tight text-slate-900">{{ card.value }}</p>
            <p class="mt-1.5 text-xs leading-relaxed text-slate-500">{{ card.note }}</p>
          </component>
        </div>
      </section>

      <div class="grid gap-6 xl:grid-cols-3">
        <!-- Lokasi -->
        <section class="card xl:col-span-2">
          <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
            <div>
              <h3 class="text-base font-bold tracking-tight text-slate-900">Jaringan lokasi</h3>
              <p class="mt-0.5 text-xs text-slate-500">{{ data.scope.allLocations ? 'Seluruh lokasi aktif' : 'Lokasi dalam cakupan akses Anda' }} · {{ data.locations.length }} lokasi</p>
            </div>
            <NuxtLink v-if="can('locations:write')" to="/locations" class="btn-secondary btn-sm">
              Kelola lokasi
              <ArrowRight class="h-3.5 w-3.5" />
            </NuxtLink>
          </div>

          <div v-if="data.locations.length === 0" class="p-2">
            <EmptyState title="Belum ada lokasi yang dapat diakses" description="Minta Super Admin menugaskan akun Anda ke lokasi yang sesuai." />
          </div>
          <div v-else class="grid gap-3 p-5 sm:grid-cols-2 sm:p-6">
            <div v-for="location in data.locations" :key="location.id" class="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4">
              <div class="flex items-start justify-between gap-2">
                <span class="grid h-10 w-10 place-items-center rounded-xl" :class="location.type === 'warehouse' ? 'bg-brand-700 text-white' : 'bg-white text-brand-700 ring-1 ring-slate-200'">
                  <Warehouse v-if="location.type === 'warehouse'" class="h-[18px] w-[18px]" />
                  <Store v-else class="h-[18px] w-[18px]" />
                </span>
                <span class="rounded-full bg-white px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500 ring-1 ring-slate-200">{{ location.code }}</span>
              </div>
              <p class="mt-3 text-sm font-semibold text-slate-900">{{ location.name }}</p>
              <p class="mt-0.5 text-xs font-medium" :class="location.type === 'warehouse' ? 'text-brand-700' : 'text-amber-700'">
                {{ location.type === 'warehouse' ? 'Gudang utama' : 'Counter' }}
              </p>
              <p class="mt-2 line-clamp-1 text-xs leading-relaxed text-slate-500">{{ location.address || 'Alamat belum diisi' }}</p>
              <div class="mt-3 flex items-center gap-1.5 border-t border-slate-200/70 pt-3 text-xs text-slate-500">
                <Users class="h-3.5 w-3.5" />
                <span><span class="font-semibold text-slate-700">{{ location.staff_count }}</span> pengguna aktif ditugaskan</span>
              </div>
            </div>
          </div>
        </section>

        <!-- Peran / cakupan -->
        <section class="card">
          <div class="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div>
              <h3 class="text-base font-bold tracking-tight text-slate-900">{{ data.roleSummary.length > 0 ? 'Komposisi peran' : 'Cakupan akses Anda' }}</h3>
              <p class="mt-0.5 text-xs text-slate-500">{{ data.roleSummary.length > 0 ? 'Pengguna aktif per role' : 'Berdasarkan penugasan saat ini' }}</p>
            </div>
            <ShieldCheck class="h-5 w-5 text-brand-600" />
          </div>

          <div v-if="data.roleSummary.length > 0" class="space-y-4 px-5 py-5">
            <div v-for="role in data.roleSummary" :key="role.role_code">
              <div class="flex items-center justify-between gap-2 text-sm">
                <span class="font-medium text-slate-700">{{ role.role_name }}</span>
                <span class="font-bold text-slate-900">{{ role.total }}</span>
              </div>
              <div class="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div class="h-full rounded-full bg-brand-500" :style="{ width: `${Math.round((role.total / maxRoleTotal) * 100)}%` }" />
              </div>
            </div>
            <div v-if="data.stats.usersActive !== null" class="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-3 text-xs text-slate-500">
              <span>Total pengguna aktif</span>
              <span class="font-bold text-slate-800">{{ data.stats.usersActive }} / {{ data.stats.usersTotal }}</span>
            </div>
            <NuxtLink v-if="can('users:read')" to="/users" class="btn-secondary w-full">
              <Users class="h-4 w-4" />
              {{ can('users:write') ? 'Kelola pengguna' : 'Lihat pengguna' }}
            </NuxtLink>
          </div>

          <div v-else class="space-y-4 px-5 py-5">
            <div class="rounded-2xl bg-brand-50 px-4 py-4">
              <p class="text-[11px] font-bold uppercase tracking-[0.16em] text-brand-700">Role utama</p>
              <p class="mt-1 text-lg font-bold tracking-tight text-brand-950">{{ user?.roleName }}</p>
              <p class="mt-1 text-xs text-brand-800/70">{{ user?.permissions.length }} permission aktif</p>
            </div>
            <div>
              <p class="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Cakupan lokasi</p>
              <p class="mt-1.5 text-sm leading-relaxed text-slate-600">{{ scopeDescription }}</p>
            </div>
            <NuxtLink v-if="can('locations:read')" to="/locations" class="btn-secondary w-full">
              <MapPin class="h-4 w-4" />
              Lihat daftar lokasi
            </NuxtLink>
          </div>
        </section>
      </div>

      <!-- Produk terbaru -->
      <section class="card overflow-hidden">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div>
            <h3 class="text-base font-bold tracking-tight text-slate-900">Produk terbaru</h3>
            <p class="mt-0.5 text-xs text-slate-500">Perubahan terakhir pada katalog produk</p>
          </div>
          <NuxtLink v-if="can('products:read')" to="/products" class="btn-secondary btn-sm">
            Semua produk
            <ArrowRight class="h-3.5 w-3.5" />
          </NuxtLink>
        </div>

        <EmptyState
          v-if="data.recentProducts.length === 0"
          title="Belum ada produk"
          description="Tambahkan produk pertama beserta varian dan harganya untuk mulai mengelola katalog."
        >
          <template v-if="can('products:write')" #action>
            <NuxtLink to="/products" class="btn-primary btn-sm">Tambah produk</NuxtLink>
          </template>
        </EmptyState>

        <div v-else class="overflow-x-auto">
          <table class="min-w-full divide-y divide-slate-100">
            <thead class="bg-slate-50/70">
              <tr>
                <th class="table-th">Produk</th>
                <th class="table-th">Kategori</th>
                <th class="table-th">Varian</th>
                <th class="table-th">Status</th>
                <th class="table-th text-right">Diperbarui</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-for="product in data.recentProducts" :key="product.id" class="transition hover:bg-slate-50/60">
                <td class="table-td">
                  <div class="flex items-center gap-3">
                    <span class="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500">
                      <Package class="h-4 w-4" />
                    </span>
                    <div class="min-w-0">
                      <p class="max-w-[260px] truncate font-semibold text-slate-900">{{ product.name }}</p>
                      <p class="mt-0.5 font-mono text-[11px] text-slate-500">{{ product.sku }}</p>
                    </div>
                  </div>
                </td>
                <td class="table-td whitespace-nowrap text-slate-600">{{ product.category_name }}</td>
                <td class="table-td whitespace-nowrap text-slate-600">{{ product.variant_count }} varian</td>
                <td class="table-td">
                  <StatusBadge :tone="statusMeta(product.status).tone" :label="statusMeta(product.status).label" />
                </td>
                <td class="table-td whitespace-nowrap text-right text-xs text-slate-500">{{ formatDateTime(product.updated_at) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <p class="text-center text-[11px] text-slate-400">
        Data langsung dari database · Diperbarui {{ formatDateTime(data.generatedAt) }}
      </p>
    </template>
  </div>
</template>
