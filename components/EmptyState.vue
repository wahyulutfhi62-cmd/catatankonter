<script setup lang="ts">
import { Inbox } from '@lucide/vue'

defineProps<{
  title: string
  description?: string
}>()
</script>

<template>
  <div class="flex flex-col items-center justify-center px-6 py-14 text-center">
    <div class="grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-400">
      <slot name="icon">
        <Inbox class="h-6 w-6" />
      </slot>
    </div>
    <h3 class="mt-4 text-sm font-semibold text-slate-800">{{ title }}</h3>
    <p v-if="description" class="mt-1.5 max-w-sm text-sm leading-relaxed text-slate-500">{{ description }}</p>
    <div v-if="$slots.action" class="mt-5">
      <slot name="action" />
    </div>
  </div>
</template>
