<script setup lang="ts">
import { ArrowLeft, ShieldX } from '@lucide/vue'

definePageMeta({ title: 'Akses ditolak' })
useHead({ title: 'Akses ditolak — Lokasi' })

const { user } = useAuth()
</script>

<template>
  <div class="card mx-auto flex max-w-xl flex-col items-center px-6 py-14 text-center">
    <div class="grid h-16 w-16 place-items-center rounded-2xl bg-rose-50 text-rose-600">
      <ShieldX class="h-7 w-7" />
    </div>
    <p class="section-eyebrow mt-6 text-rose-600">403 · Akses ditolak</p>
    <h2 class="mt-2 text-2xl font-bold tracking-tight text-slate-900">Anda tidak memiliki akses ke halaman ini</h2>
    <p class="mt-3 max-w-md text-sm leading-relaxed text-slate-500">
      Role <span class="font-semibold text-slate-700">{{ user?.roleName }}</span> tidak mencakup fitur ini. Jika Anda membutuhkan akses, hubungi Super Admin untuk menyesuaikan penugasan role.
    </p>
    <NuxtLink to="/" class="btn-primary mt-7">
      <ArrowLeft class="h-4 w-4" />
      Kembali ke dashboard
    </NuxtLink>
  </div>
</template>
