<script setup lang="ts">
import { AlertCircle, Loader2, Printer, QrCode } from '@lucide/vue'
import type { QrLabel, QrTargetType } from '~/types'

const props = withDefaults(defineProps<{
  open: boolean
  items: Array<{ type: QrTargetType; code: string }>
  title?: string
}>(), { title: 'Label QR' })

const emit = defineEmits<{ close: [] }>()

const api = useApi()
const labels = ref<QrLabel[]>([])
const loading = ref(false)
const error = ref('')

async function loadLabels() {
  if (props.items.length === 0) {
    labels.value = []
    return
  }
  loading.value = true
  error.value = ''
  try {
    if (props.items.length === 1) {
      const item = props.items[0]!
      const label = await api.get<QrLabel>('/api/qr/image', { type: item.type, code: item.code })
      labels.value = [label]
    } else {
      const response = await api.post<{ items: QrLabel[] }>('/api/qr/labels', { items: props.items })
      labels.value = response.items
    }
  } catch (err) {
    labels.value = []
    error.value = extractApiError(err, 'Gagal membuat label QR.').message
  } finally {
    loading.value = false
  }
}

watch(
  () => [props.open, props.items.map((item) => `${item.type}:${item.code}`).join('|')] as const,
  ([open]) => {
    if (open) void loadLabels()
    else { labels.value = []; error.value = '' }
  },
  { immediate: true },
)

function print() {
  if (labels.value.length === 0) return
  window.print()
}
</script>

<template>
  <AppModal :open="open" :title="title" :description="`${items.length} label siap dicetak dan ditempel pada barang.`" size="lg" :close-disabled="loading" @close="emit('close')">
    <div v-if="loading" class="flex flex-col items-center justify-center gap-3 py-14 text-slate-500">
      <Loader2 class="h-6 w-6 animate-spin text-brand-600" />
      <p class="text-sm">Menyiapkan label QR...</p>
    </div>

    <div v-else-if="error" class="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
      <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
      <div class="space-y-2">
        <p class="leading-relaxed">{{ error }}</p>
        <button type="button" class="btn-secondary btn-sm" @click="loadLabels">Coba lagi</button>
      </div>
    </div>

    <div v-else-if="labels.length === 0" class="flex flex-col items-center justify-center gap-2 py-12 text-center text-slate-500">
      <QrCode class="h-8 w-8 text-slate-300" />
      <p class="text-sm">Tidak ada label yang dipilih.</p>
    </div>

    <div v-else class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <div v-for="(label, index) in labels" :key="`${label.type}:${label.code}:${index}`" class="qr-label-card rounded-2xl border border-slate-200 bg-white p-4 text-center">
        <img :src="label.dataUrl" :alt="`QR ${label.code}`" class="mx-auto h-36 w-36">
        <p class="mt-2 line-clamp-2 text-sm font-bold leading-snug text-slate-900">{{ label.title }}</p>
        <p class="mt-0.5 line-clamp-1 text-xs text-slate-500">{{ label.subtitle }}</p>
        <p class="mt-2 rounded-lg bg-slate-100 px-2 py-1 font-mono text-xs font-semibold tracking-wide text-slate-800">{{ label.code }}</p>
        <p v-if="label.detail" class="mt-1.5 line-clamp-2 text-[11px] leading-snug text-slate-500">{{ label.detail }}</p>
      </div>
    </div>

    <template #footer>
      <button type="button" class="btn-secondary" :disabled="loading" @click="emit('close')">Tutup</button>
      <button type="button" class="btn-primary" :disabled="loading || labels.length === 0" @click="print">
        <Printer class="h-4 w-4" />
        Cetak label
      </button>
    </template>
  </AppModal>

  <!-- Area khusus cetak: hanya bagian ini yang tampil saat dialog cetak browser. -->
  <Teleport to="body">
    <div id="qr-print-area" class="hidden print:block">
      <div class="grid grid-cols-3 gap-3">
        <div v-for="(label, index) in labels" :key="`print:${label.type}:${label.code}:${index}`" class="qr-label-card rounded-xl border border-slate-300 p-3 text-center">
          <img :src="label.dataUrl" :alt="`QR ${label.code}`" class="mx-auto h-32 w-32">
          <p class="mt-1.5 text-xs font-bold leading-snug text-slate-900">{{ label.title }}</p>
          <p class="text-[10px] text-slate-600">{{ label.subtitle }}</p>
          <p class="mt-1 font-mono text-[11px] font-semibold tracking-wide text-slate-900">{{ label.code }}</p>
        </div>
      </div>
    </div>
  </Teleport>
</template>
