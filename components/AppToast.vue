<script setup lang="ts">
import { AlertCircle, CheckCircle2, Info, X } from '@lucide/vue'

const { toasts, remove } = useToast()

const styles: Record<string, { icon: typeof CheckCircle2; iconClass: string; barClass: string }> = {
  success: { icon: CheckCircle2, iconClass: 'text-emerald-600', barClass: 'bg-emerald-500' },
  error: { icon: AlertCircle, iconClass: 'text-rose-600', barClass: 'bg-rose-500' },
  info: { icon: Info, iconClass: 'text-sky-600', barClass: 'bg-sky-500' },
}
</script>

<template>
  <div class="pointer-events-none fixed inset-x-0 top-4 z-[100] flex flex-col items-center gap-2 px-4 sm:items-end sm:px-6" aria-live="polite">
    <div
      v-for="toast in toasts"
      :key="toast.id"
      class="pointer-events-auto relative flex w-full max-w-sm items-start gap-3 overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 pr-10 shadow-lift animate-toast-in"
      role="status"
    >
      <span class="absolute inset-y-0 left-0 w-1" :class="styles[toast.type]?.barClass" />
      <component :is="styles[toast.type]?.icon" class="mt-0.5 h-5 w-5 shrink-0" :class="styles[toast.type]?.iconClass" />
      <div class="min-w-0">
        <p class="text-sm font-semibold text-slate-900">{{ toast.title }}</p>
        <p v-if="toast.message" class="mt-0.5 text-xs leading-relaxed text-slate-500">{{ toast.message }}</p>
      </div>
      <button type="button" class="absolute right-2.5 top-2.5 rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700" aria-label="Tutup notifikasi" @click="remove(toast.id)">
        <X class="h-4 w-4" />
      </button>
    </div>
  </div>
</template>
