<script setup lang="ts">
import { AlertTriangle, Info, Loader2 } from '@lucide/vue'

const props = withDefaults(defineProps<{
  open: boolean
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'danger' | 'primary'
  loading?: boolean
}>(), {
  confirmLabel: 'Ya, lanjutkan',
  cancelLabel: 'Batal',
  tone: 'primary',
  loading: false,
})

const emit = defineEmits<{ confirm: []; close: [] }>()

const icon = computed(() => (props.tone === 'danger' ? AlertTriangle : Info))
const iconClass = computed(() => (props.tone === 'danger' ? 'bg-rose-50 text-rose-600' : 'bg-brand-50 text-brand-700'))
const confirmClass = computed(() => (props.tone === 'danger' ? 'btn-danger' : 'btn-primary'))
</script>

<template>
  <AppModal :open="open" :title="title" size="sm" :close-disabled="loading" @close="emit('close')">
    <div class="flex items-start gap-4">
      <div class="grid h-11 w-11 shrink-0 place-items-center rounded-2xl" :class="iconClass">
        <component :is="icon" class="h-5 w-5" />
      </div>
      <p class="pt-1 text-sm leading-relaxed text-slate-600">{{ message }}</p>
    </div>
    <template #footer>
      <button type="button" class="btn-secondary" :disabled="loading" @click="emit('close')">{{ cancelLabel }}</button>
      <button type="button" :class="confirmClass" :disabled="loading" @click="emit('confirm')">
        <Loader2 v-if="loading" class="h-4 w-4 animate-spin" />
        {{ loading ? 'Memproses...' : confirmLabel }}
      </button>
    </template>
  </AppModal>
</template>
