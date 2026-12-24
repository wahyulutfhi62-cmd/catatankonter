<script setup lang="ts">
import { AlertCircle, Check, Loader2, ScanLine, Search, X } from '@lucide/vue'
import type { Paginated, SerialRow } from '~/types'

const props = defineProps<{
  open: boolean
  variantId: string
  variantLabel: string
  locationId: string
  required: number
  initial: Array<{ serial_id: string; serial_number: string }>
}>()

const emit = defineEmits<{
  close: []
  confirm: [serials: Array<{ serial_id: string; serial_number: string }>]
}>()

const api = useApi()

const items = ref<SerialRow[]>([])
const meta = ref({ page: 1, pageSize: 20, total: 0, totalPages: 1 })
const filters = reactive({ q: '' })
const loading = ref(false)
const error = ref('')
const selected = ref<Record<string, string>>({})
const limitReached = ref(false)

const selectedList = computed(() =>
  Object.entries(selected.value).map(([serial_id, serial_number]) => ({ serial_id, serial_number })),
)

async function load(page = 1) {
  if (!props.variantId || !props.locationId) return
  loading.value = true
  error.value = ''
  try {
    const response = await api.get<Paginated<SerialRow>>('/api/inventory/serials', {
      location_id: props.locationId,
      variant_id: props.variantId,
      status: 'in_stock',
      q: filters.q.trim() || undefined,
      page,
      pageSize: meta.value.pageSize,
    })
    items.value = response.items
    meta.value = { ...meta.value, ...response.meta }
  } catch (err) {
    error.value = extractApiError(err, 'Gagal memuat nomor seri.').message
  } finally {
    loading.value = false
  }
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(() => filters.q, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => { void load(1) }, 350)
})
onBeforeUnmount(() => { if (searchTimer) clearTimeout(searchTimer) })

watch(
  () => props.open,
  (open) => {
    if (!open) return
    const map: Record<string, string> = {}
    for (const serial of props.initial) map[serial.serial_id] = serial.serial_number
    selected.value = map
    filters.q = ''
    limitReached.value = false
    void load(1)
  },
)

function toggle(serial: SerialRow) {
  limitReached.value = false
  if (serial.id in selected.value) {
    const next = { ...selected.value }
    delete next[serial.id]
    selected.value = next
    return
  }
  if (selectedList.value.length >= props.required) {
    limitReached.value = true
    return
  }
  selected.value = { ...selected.value, [serial.id]: serial.serial_number }
}

function confirm() {
  if (selectedList.value.length !== props.required) return
  emit('confirm', selectedList.value)
}

function close() {
  if (loading.value) return
  emit('close')
}
</script>

<template>
  <AppModal
    :open="open"
    title="Pilih nomor seri"
    :description="`${variantLabel} — pilih tepat ${required} unit yang akan dikirim.`"
    size="lg"
    @close="close"
  >
    <div class="space-y-4">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div class="relative flex-1">
          <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input v-model="filters.q" type="search" class="input pl-10" placeholder="Cari nomor seri..." aria-label="Cari nomor seri">
        </div>
        <span
          class="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full px-3 py-1.5 text-xs font-bold ring-1 ring-inset sm:self-auto"
          :class="selectedList.length === required ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/10' : 'bg-amber-50 text-amber-700 ring-amber-600/10'"
        >
          Dipilih {{ selectedList.length }} / {{ required }}
        </span>
      </div>

      <div v-if="selectedList.length > 0" class="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
        <span
          v-for="serial in selectedList"
          :key="serial.serial_id"
          class="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 font-mono text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200"
        >
          {{ serial.serial_number }}
          <button type="button" class="rounded p-0.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600" :aria-label="`Lepas ${serial.serial_number}`" @click="toggle({ id: serial.serial_id } as SerialRow)">
            <X class="h-3 w-3" />
          </button>
        </span>
      </div>

      <div v-if="limitReached" class="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
        <AlertCircle class="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Jumlah nomor seri sudah mencapai batas {{ required }}. Lepas salah satu bila ingin mengganti pilihan.
      </div>

      <div v-if="error && !loading" class="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
        <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
        <div class="space-y-2">
          <p>{{ error }}</p>
          <button type="button" class="btn-secondary btn-sm" @click="load(meta.page)">Coba lagi</button>
        </div>
      </div>

      <div v-else-if="loading" class="flex flex-col items-center justify-center gap-2 py-12 text-sm text-slate-500">
        <Loader2 class="h-5 w-5 animate-spin text-brand-600" />
        Memuat nomor seri tersedia...
      </div>

      <div v-else-if="items.length === 0" class="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-200 py-10 text-center text-slate-500">
        <ScanLine class="h-7 w-7 text-slate-300" />
        <p class="text-sm font-medium text-slate-600">{{ filters.q ? 'Tidak ada nomor seri yang cocok' : 'Tidak ada nomor seri tersedia' }}</p>
        <p class="max-w-xs text-xs leading-relaxed">Hanya unit berstatus tersedia (belum dipesan transfer lain) di lokasi asal yang dapat dipilih.</p>
      </div>

      <div v-else class="max-h-72 overflow-y-auto rounded-2xl border border-slate-200">
        <table class="min-w-full divide-y divide-slate-100">
          <thead class="sticky top-0 z-10 bg-slate-50">
            <tr>
              <th class="table-th w-10 pr-0" />
              <th class="table-th">Nomor seri / IMEI</th>
              <th class="table-th">Batch</th>
              <th class="table-th hidden sm:table-cell">Diterima</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 bg-white">
            <tr
              v-for="serial in items"
              :key="serial.id"
              class="cursor-pointer transition hover:bg-slate-50/70"
              :class="serial.id in selected ? 'bg-brand-50/50' : ''"
              @click="toggle(serial)"
            >
              <td class="table-td w-10 pr-0">
                <span
                  class="grid h-5 w-5 place-items-center rounded-md border transition"
                  :class="serial.id in selected ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-transparent'"
                >
                  <Check class="h-3.5 w-3.5" />
                </span>
              </td>
              <td class="table-td font-mono text-sm font-semibold text-slate-900">{{ serial.serial_number }}</td>
              <td class="table-td font-mono text-xs text-slate-600">{{ serial.batch_code || '—' }}</td>
              <td class="table-td hidden whitespace-nowrap text-xs text-slate-500 sm:table-cell">{{ formatShortDate(serial.received_at) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="meta.total > meta.pageSize" class="flex items-center justify-between text-xs text-slate-500">
        <span>Halaman {{ meta.page }} dari {{ meta.totalPages }} · {{ formatNumber(meta.total) }} unit tersedia</span>
        <div class="flex items-center gap-1.5">
          <button type="button" class="btn-secondary btn-sm" :disabled="loading || meta.page <= 1" @click="load(meta.page - 1)">Sebelumnya</button>
          <button type="button" class="btn-secondary btn-sm" :disabled="loading || meta.page >= meta.totalPages" @click="load(meta.page + 1)">Berikutnya</button>
        </div>
      </div>
    </div>

    <template #footer>
      <button type="button" class="btn-secondary" :disabled="loading" @click="close">Batal</button>
      <button type="button" class="btn-primary" :disabled="loading || selectedList.length !== required" @click="confirm">
        Pilih {{ required }} nomor seri
      </button>
    </template>
  </AppModal>
</template>
