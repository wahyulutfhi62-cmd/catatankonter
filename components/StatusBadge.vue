<script setup lang="ts">
const props = withDefaults(defineProps<{
  tone?: 'success' | 'warning' | 'danger' | 'neutral' | 'info' | 'brand'
  label: string
  dot?: boolean
}>(), { tone: 'neutral', dot: true })

const toneClasses: Record<string, string> = {
  success: 'bg-emerald-50 text-emerald-700 ring-emerald-600/10',
  warning: 'bg-amber-50 text-amber-700 ring-amber-600/10',
  danger: 'bg-rose-50 text-rose-700 ring-rose-600/10',
  neutral: 'bg-slate-100 text-slate-600 ring-slate-500/10',
  info: 'bg-sky-50 text-sky-700 ring-sky-600/10',
  brand: 'bg-brand-50 text-brand-700 ring-brand-600/10',
}

const dotClasses: Record<string, string> = {
  success: 'bg-emerald-500',
  warning: 'bg-amber-500',
  danger: 'bg-rose-500',
  neutral: 'bg-slate-400',
  info: 'bg-sky-500',
  brand: 'bg-brand-500',
}

const toneClass = computed(() => toneClasses[props.tone] ?? toneClasses.neutral)
const dotClass = computed(() => dotClasses[props.tone] ?? dotClasses.neutral)
</script>

<template>
  <span class="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset" :class="toneClass">
    <span v-if="dot" class="h-1.5 w-1.5 rounded-full" :class="dotClass" />
    {{ label }}
  </span>
</template>
