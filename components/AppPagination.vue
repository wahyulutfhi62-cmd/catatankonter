<script setup lang="ts">
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import type { PaginationMeta } from '~/types'

const props = defineProps<{ meta: PaginationMeta }>()
const emit = defineEmits<{ 'update:page': [page: number] }>()

const from = computed(() => (props.meta.total === 0 ? 0 : (props.meta.page - 1) * props.meta.pageSize + 1))
const to = computed(() => Math.min(props.meta.total, props.meta.page * props.meta.pageSize))

const pages = computed<(number | 'ellipsis-left' | 'ellipsis-right')[]>(() => {
  const total = props.meta.totalPages
  const current = props.meta.page
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1)
  const items: (number | 'ellipsis-left' | 'ellipsis-right')[] = [1]
  const start = Math.max(2, current - 1)
  const end = Math.min(total - 1, current + 1)
  if (start > 2) items.push('ellipsis-left')
  for (let page = start; page <= end; page += 1) items.push(page)
  if (end < total - 1) items.push('ellipsis-right')
  items.push(total)
  return items
})

function go(page: number) {
  if (page < 1 || page > props.meta.totalPages || page === props.meta.page) return
  emit('update:page', page)
}
</script>

<template>
  <div v-if="meta.total > 0" class="flex flex-col gap-3 border-t border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
    <p class="text-xs font-medium text-slate-500">
      Menampilkan <span class="font-semibold text-slate-700">{{ formatNumber(from) }}–{{ formatNumber(to) }}</span>
      dari <span class="font-semibold text-slate-700">{{ formatNumber(meta.total) }}</span> data
    </p>
    <nav class="flex items-center gap-1" aria-label="Navigasi halaman">
      <button type="button" class="icon-btn" :disabled="meta.page <= 1" aria-label="Halaman sebelumnya" @click="go(meta.page - 1)">
        <ChevronLeft class="h-4 w-4" />
      </button>
      <template v-for="item in pages" :key="item">
        <span v-if="typeof item === 'string'" class="grid h-9 w-8 place-items-center text-xs text-slate-400">…</span>
        <button
          v-else
          type="button"
          class="h-9 min-w-9 rounded-lg px-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/20"
          :class="item === meta.page ? 'bg-brand-700 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'"
          :aria-current="item === meta.page ? 'page' : undefined"
          @click="go(item)"
        >
          {{ item }}
        </button>
      </template>
      <button type="button" class="icon-btn" :disabled="meta.page >= meta.totalPages" aria-label="Halaman berikutnya" @click="go(meta.page + 1)">
        <ChevronRight class="h-4 w-4" />
      </button>
    </nav>
  </div>
</template>
