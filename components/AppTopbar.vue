<script setup lang="ts">
import { ChevronDown, Loader2, LogOut, MapPin, Menu, ShieldCheck } from '@lucide/vue'

defineProps<{ title: string }>()
const emit = defineEmits<{ toggle: [] }>()

const { user, logout } = useAuth()
const menuOpen = ref(false)
const loggingOut = ref(false)
const root = ref<HTMLElement | null>(null)

const initials = computed(() => {
  const name = user.value?.name?.trim() || 'Pengguna'
  const parts = name.split(/\s+/).filter(Boolean)
  return (parts.length > 1 ? `${parts[0]![0]}${parts[1]![0]}` : name.slice(0, 2)).toUpperCase()
})

const scopeLabel = computed(() => {
  const current = user.value
  if (!current) return ''
  if (current.allLocations) return 'Semua lokasi'
  if (current.locations.length === 1) return current.locations[0]!.name
  return `${current.locations.length} lokasi`
})

async function handleLogout() {
  if (loggingOut.value) return
  loggingOut.value = true
  try {
    await logout()
  } finally {
    loggingOut.value = false
  }
}

function handlePointerDown(event: PointerEvent) {
  if (root.value && !root.value.contains(event.target as Node)) menuOpen.value = false
}

onMounted(() => document.addEventListener('pointerdown', handlePointerDown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', handlePointerDown))
</script>

<template>
  <header class="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/85 px-4 backdrop-blur-md sm:px-6 lg:px-8">
    <div class="flex min-w-0 items-center gap-3">
      <button type="button" class="icon-btn -ml-1 lg:hidden" aria-label="Buka menu navigasi" @click="emit('toggle')">
        <Menu class="h-5 w-5" />
      </button>
      <div class="min-w-0">
        <p class="hidden text-[10px] font-bold uppercase tracking-[0.18em] text-brand-600 sm:block">Ruang kerja</p>
        <h1 class="truncate text-base font-bold tracking-tight text-slate-900 sm:text-lg">{{ title }}</h1>
      </div>
    </div>

    <div class="flex items-center gap-2 sm:gap-3">
      <span class="hidden items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 md:inline-flex">
        <MapPin class="h-3.5 w-3.5 text-brand-600" />
        {{ scopeLabel }}
      </span>

      <div ref="root" class="relative">
        <button
          type="button"
          class="flex items-center gap-2.5 rounded-xl p-1.5 pr-2 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/20"
          aria-haspopup="menu"
          :aria-expanded="menuOpen"
          @click="menuOpen = !menuOpen"
        >
          <span class="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-700 text-xs font-bold text-white">{{ initials }}</span>
          <span class="hidden min-w-0 text-left sm:block">
            <span class="block max-w-[160px] truncate text-sm font-semibold leading-tight text-slate-800">{{ user?.name }}</span>
            <span class="block text-[11px] text-slate-500">{{ user?.roleName }}</span>
          </span>
          <ChevronDown class="h-4 w-4 text-slate-400 transition" :class="menuOpen ? 'rotate-180' : ''" />
        </button>

        <Transition
          enter-active-class="transition duration-100 ease-out"
          enter-from-class="opacity-0 -translate-y-1"
          enter-to-class="opacity-100 translate-y-0"
          leave-active-class="transition duration-75 ease-in"
          leave-from-class="opacity-100"
          leave-to-class="opacity-0"
        >
          <div v-if="menuOpen" class="absolute right-0 mt-2 w-72 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lift" role="menu">
            <div class="border-b border-slate-100 px-4 py-4">
              <div class="flex items-start gap-3">
                <span class="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-700 text-xs font-bold text-white">{{ initials }}</span>
                <div class="min-w-0">
                  <p class="truncate text-sm font-semibold text-slate-900">{{ user?.name }}</p>
                  <p class="truncate text-xs text-slate-500">{{ user?.email }}</p>
                </div>
              </div>
              <div class="mt-3 flex flex-wrap items-center gap-1.5">
                <span class="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-semibold text-brand-700">
                  <ShieldCheck class="h-3 w-3" />
                  {{ user?.roleName }}
                </span>
                <span class="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">{{ scopeLabel }}</span>
              </div>
            </div>
            <div class="p-2">
              <button
                type="button"
                class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-60"
                :disabled="loggingOut"
                role="menuitem"
                @click="handleLogout"
              >
                <Loader2 v-if="loggingOut" class="h-4 w-4 animate-spin" />
                <LogOut v-else class="h-4 w-4" />
                {{ loggingOut ? 'Keluar...' : 'Keluar dari akun' }}
              </button>
            </div>
          </div>
        </Transition>
      </div>
    </div>
  </header>
</template>
