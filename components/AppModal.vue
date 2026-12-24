<script setup lang="ts">
import { X } from '@lucide/vue'

const props = withDefaults(defineProps<{
  open: boolean
  title: string
  description?: string
  size?: 'sm' | 'md' | 'lg' | 'xl'
  closeDisabled?: boolean
}>(), { size: 'md', closeDisabled: false })

const emit = defineEmits<{ close: [] }>()

const sizeClass = computed(() => ({
  sm: 'sm:max-w-md',
  md: 'sm:max-w-xl',
  lg: 'sm:max-w-3xl',
  xl: 'sm:max-w-5xl',
}[props.size]))

function requestClose() {
  if (!props.closeDisabled) emit('close')
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.open) requestClose()
}

function syncBodyLock(open: boolean) {
  if (!import.meta.client) return
  document.body.style.overflow = open ? 'hidden' : ''
  if (open) window.addEventListener('keydown', onKeydown)
  else window.removeEventListener('keydown', onKeydown)
}

watch(() => props.open, syncBodyLock, { immediate: true })

onBeforeUnmount(() => {
  if (!import.meta.client) return
  window.removeEventListener('keydown', onKeydown)
  document.body.style.overflow = ''
})
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="opacity-0"
      enter-to-class="opacity-100"
      leave-active-class="transition duration-100 ease-in"
      leave-from-class="opacity-100"
      leave-to-class="opacity-0"
    >
      <div
        v-if="open"
        class="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-6"
        @mousedown.self="requestClose"
      >
        <div
          class="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-lift sm:rounded-2xl"
          :class="sizeClass"
          role="dialog"
          aria-modal="true"
          :aria-label="title"
        >
          <div class="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-5">
            <div class="min-w-0">
              <h2 class="text-lg font-bold tracking-tight text-slate-900">{{ title }}</h2>
              <p v-if="description" class="mt-1 text-sm leading-relaxed text-slate-500">{{ description }}</p>
            </div>
            <button type="button" class="icon-btn -mr-1.5 -mt-1 shrink-0" :disabled="closeDisabled" aria-label="Tutup dialog" @click="requestClose">
              <X class="h-5 w-5" />
            </button>
          </div>
          <div class="flex-1 overflow-y-auto px-6 py-5">
            <slot />
          </div>
          <div v-if="$slots.footer" class="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50/70 px-6 py-4 sm:flex-row sm:justify-end">
            <slot name="footer" />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
