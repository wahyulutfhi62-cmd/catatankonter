<script setup lang="ts">
import { ArrowLeft, Compass, Home } from '@lucide/vue'
import type { NuxtError } from '#app'

const props = defineProps<{ error: NuxtError }>()

const isNotFound = computed(() => props.error.statusCode === 404)
const title = computed(() => (isNotFound.value ? 'Halaman tidak ditemukan' : 'Terjadi kesalahan'))
const description = computed(() => {
  if (isNotFound.value) return 'Halaman yang Anda cari mungkin sudah dipindahkan atau alamatnya tidak sesuai.'
  return 'Maaf, terjadi kesalahan saat memuat halaman ini. Silakan coba beberapa saat lagi.'
})

function goHome() {
  clearError({ redirect: '/' })
}

function goBack() {
  clearError({ redirect: '/login' })
}
</script>

<template>
  <div class="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
    <div class="card w-full max-w-lg px-8 py-12 text-center">
      <div class="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-brand-50 text-brand-700">
        <Compass class="h-7 w-7" />
      </div>
      <p class="section-eyebrow mt-6">{{ error.statusCode }} · {{ isNotFound ? 'Tidak ditemukan' : 'Kesalahan' }}</p>
      <h1 class="mt-2 text-2xl font-bold tracking-tight text-slate-900">{{ title }}</h1>
      <p class="mt-3 text-sm leading-relaxed text-slate-500">{{ description }}</p>
      <div class="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
        <button type="button" class="btn-primary" @click="goHome">
          <Home class="h-4 w-4" />
          Kembali ke dashboard
        </button>
        <button v-if="isNotFound" type="button" class="btn-secondary" @click="goBack">
          <ArrowLeft class="h-4 w-4" />
          Halaman masuk
        </button>
      </div>
    </div>
  </div>
</template>
