<script setup lang="ts">
import { ArrowLeftRight, Boxes, CreditCard, LayoutDashboard, MapPin, Package, PackagePlus, Ruler, ScanLine, ShoppingCart, Tags, Timer, Truck, Users, X } from '@lucide/vue'
import type { Component } from 'vue'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const route = useRoute()
const { user, can } = useAuth()

interface NavItem {
  label: string
  to: string
  icon: Component
  permission: string
  exact?: boolean
}

const groups = computed(() => {
  const allGroups: Array<{ label: string; items: NavItem[] }> = [
    {
      label: 'Ringkasan',
      items: [
        { label: 'Dashboard', to: '/', icon: LayoutDashboard, permission: 'dashboard:read', exact: true },
      ],
    },
    {
      label: 'Katalog',
      items: [
        { label: 'Produk', to: '/products', icon: Package, permission: 'products:read' },
        { label: 'Kategori', to: '/categories', icon: Tags, permission: 'categories:read' },
        { label: 'Satuan', to: '/units', icon: Ruler, permission: 'units:read' },
      ],
    },
    {
      label: 'Persediaan',
      items: [
        { label: 'Stok', to: '/inventory', icon: Boxes, permission: 'inventory:read' },
        { label: 'Penerimaan', to: '/receipts', icon: PackagePlus, permission: 'receipts:read' },
        { label: 'Transfer', to: '/transfers', icon: ArrowLeftRight, permission: 'transfers:read' },
        { label: 'Nomor seri', to: '/serials', icon: ScanLine, permission: 'inventory:read' },
        { label: 'Pemasok', to: '/suppliers', icon: Truck, permission: 'suppliers:read' },
      ],
    },
    {
      label: 'Organisasi',
      items: [
        { label: 'Lokasi', to: '/locations', icon: MapPin, permission: 'locations:read' },
        { label: 'Pengguna', to: '/users', icon: Users, permission: 'users:read' },
      ],
    },
    {
      label: 'Point of Sale',
      items: [
        { label: 'Kasir', to: '/pos', icon: ShoppingCart, permission: 'shifts:read' },
        { label: 'Reservasi', to: '/pos/reservations', icon: Timer, permission: 'reservations:read' },
      ],
    },
  ]
  return allGroups
    .map((group) => ({ ...group, items: group.items.filter((item) => can(item.permission)) }))
    .filter((group) => group.items.length > 0)
})

function isActive(item: NavItem): boolean {
  if (item.exact) return route.path === item.to
  return route.path === item.to || route.path.startsWith(`${item.to}/`)
}

const scopeLabel = computed(() => {
  const current = user.value
  if (!current) return ''
  if (current.allLocations) return 'Semua lokasi'
  if (current.locations.length === 1) return current.locations[0]!.name
  return `${current.locations.length} lokasi ditugaskan`
})

watch(() => route.fullPath, () => emit('close'))
</script>

<template>
  <div v-if="props.open" class="fixed inset-0 z-30 bg-slate-950/50 backdrop-blur-[2px] lg:hidden" aria-hidden="true" @click="emit('close')" />
  <aside
    class="fixed inset-y-0 left-0 z-40 flex w-[272px] flex-col bg-brand-950 text-white shadow-sidebar transition-transform duration-200 ease-out lg:translate-x-0"
    :class="props.open ? 'translate-x-0' : '-translate-x-full'"
    aria-label="Navigasi utama"
  >
    <div class="flex h-16 shrink-0 items-center justify-between px-5">
      <NuxtLink to="/" class="flex items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-300/30">
        <span class="relative grid h-10 w-10 place-items-center rounded-xl bg-brand-100 text-base font-extrabold text-brand-950">
          L
          <span class="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-brand-950 bg-accent-300" />
        </span>
        <span>
          <span class="block text-base font-bold leading-tight tracking-tight">Lokasi</span>
          <span class="block text-[11px] font-medium text-brand-100/55">Inventory &amp; Penjualan</span>
        </span>
      </NuxtLink>
      <button type="button" class="grid h-9 w-9 place-items-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white lg:hidden" aria-label="Tutup menu" @click="emit('close')">
        <X class="h-5 w-5" />
      </button>
    </div>

    <div class="mx-4 mt-2 rounded-2xl border border-white/10 bg-white/[0.045] p-3.5">
      <p class="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-200/50">Ruang kerja</p>
      <p class="mt-1.5 truncate text-sm font-semibold text-white">{{ user?.roleName }}</p>
      <p class="mt-0.5 flex items-center gap-1.5 text-xs text-brand-100/60">
        <MapPin class="h-3.5 w-3.5 shrink-0" />
        <span class="truncate">{{ scopeLabel }}</span>
      </p>
    </div>

    <nav class="mt-5 flex-1 space-y-5 overflow-y-auto px-4 pb-6">
      <div v-for="group in groups" :key="group.label">
        <p class="px-3 text-[10px] font-bold uppercase tracking-[0.2em] text-white/35">{{ group.label }}</p>
        <div class="mt-2 space-y-1">
          <NuxtLink
            v-for="item in group.items"
            :key="item.to"
            :to="item.to"
            class="group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-300/25"
            :class="isActive(item) ? 'bg-white text-brand-950 shadow-sm' : 'text-brand-100/70 hover:bg-white/[0.06] hover:text-white'"
            :aria-current="isActive(item) ? 'page' : undefined"
          >
            <component :is="item.icon" class="h-[18px] w-[18px] shrink-0" :class="isActive(item) ? 'text-brand-700' : 'text-brand-200/60 group-hover:text-brand-100'" />
            <span>{{ item.label }}</span>
            <span v-if="isActive(item)" class="ml-auto h-1.5 w-1.5 rounded-full bg-accent-400" />
          </NuxtLink>
        </div>
      </div>
    </nav>

    <div class="border-t border-white/10 px-5 py-4">
      <p class="text-[11px] leading-relaxed text-brand-100/45">
        Stok gudang dan seluruh counter dalam satu kendali.
      </p>
    </div>
  </aside>
</template>
