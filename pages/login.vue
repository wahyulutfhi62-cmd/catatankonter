<script setup lang="ts">
import { AlertCircle, ArrowRight, Boxes, Eye, EyeOff, Loader2, Lock, Mail, ShieldCheck, ScanLine } from '@lucide/vue'
import type { SessionUser } from '~/types'

definePageMeta({ layout: 'auth' })
useHead({ title: 'Masuk — Lokasi' })

const auth = useAuth()
const api = useApi()
const toast = useToast()
const route = useRoute()

const form = reactive({ email: '', password: '' })
const showPassword = ref(false)
const loading = ref(false)
const generalError = ref('')
const fieldErrors = ref<Record<string, string>>({})
const emailInput = ref<HTMLInputElement | null>(null)

const highlights = [
  { icon: Boxes, title: 'Stok terpusat', text: 'Pantau persediaan gudang dan seluruh counter dari satu tempat.' },
  { icon: ShieldCheck, title: 'Akses sesuai peran', text: 'Setiap pengguna hanya melihat dan mengelola fitur sesuai kewenangannya.' },
  { icon: ScanLine, title: 'Siap untuk operasional', text: 'Fondasi katalog, pengguna, dan lokasi untuk alur barang berserial dan transfer.' },
]

onMounted(() => emailInput.value?.focus())

async function submit() {
  if (loading.value) return
  generalError.value = ''
  const errors: Record<string, string> = {}
  if (!form.email.trim()) errors.email = 'Email wajib diisi.'
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errors.email = 'Format email tidak valid.'
  if (!form.password) errors.password = 'Kata sandi wajib diisi.'
  fieldErrors.value = errors
  if (Object.keys(errors).length > 0) return

  loading.value = true
  try {
    const response = await api.post<{ user: SessionUser }>('/api/auth/login', {
      email: form.email.trim().toLowerCase(),
      password: form.password,
    })
    auth.setUser(response.user)
    toast.success('Berhasil masuk', `Selamat datang, ${response.user.name}.`)
    const redirect = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/') && !route.query.redirect.startsWith('//')
      ? route.query.redirect
      : '/'
    await navigateTo(redirect)
  } catch (error) {
    const info = extractApiError(error, 'Gagal masuk. Periksa koneksi lalu coba lagi.')
    generalError.value = info.message
    fieldErrors.value = info.fields
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="grid min-h-screen lg:grid-cols-[1.05fr_0.95fr]">
    <!-- Panel merek -->
    <section class="relative hidden overflow-hidden bg-brand-950 px-12 py-12 text-white lg:flex lg:flex-col xl:px-16">
      <div class="pointer-events-none absolute inset-0 opacity-70" style="background-image: radial-gradient(ellipse 70% 55% at 15% 0%, rgba(79,175,159,0.35), transparent 60%), radial-gradient(ellipse 45% 45% at 95% 95%, rgba(255,195,74,0.16), transparent 65%);" />
      <div class="pointer-events-none absolute inset-0 opacity-[0.07]" style="background-image: linear-gradient(rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.6) 1px, transparent 1px); background-size: 56px 56px; mask-image: linear-gradient(to bottom, black, transparent 80%);" />

      <div class="relative flex items-center gap-3">
        <span class="relative grid h-11 w-11 place-items-center rounded-2xl bg-brand-100 text-lg font-extrabold text-brand-950">
          L
          <span class="absolute -right-1 -top-1 h-3.5 w-3.5 rounded-full border-2 border-brand-950 bg-accent-300" />
        </span>
        <div>
          <p class="text-lg font-bold leading-tight tracking-tight">Lokasi</p>
          <p class="text-xs font-medium text-brand-100/60">Inventory &amp; Penjualan Multi-Lokasi</p>
        </div>
      </div>

      <div class="relative my-auto max-w-xl py-12">
        <p class="text-xs font-bold uppercase tracking-[0.22em] text-accent-300">Satu gudang, empat counter</p>
        <h1 class="mt-4 text-4xl font-bold leading-[1.15] tracking-tight xl:text-5xl">
          Satu kendali untuk gudang dan seluruh counter.
        </h1>
        <p class="mt-5 max-w-lg text-base leading-relaxed text-brand-100/70">
          Catat barang masuk, atur distribusi, dan layani penjualan dengan stok yang selalu sinkron di setiap lokasi.
        </p>

        <ul class="mt-10 space-y-4">
          <li v-for="item in highlights" :key="item.title" class="flex items-start gap-4">
            <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.06] text-brand-200">
              <component :is="item.icon" class="h-[18px] w-[18px]" />
            </span>
            <span>
              <span class="block text-sm font-semibold text-white">{{ item.title }}</span>
              <span class="mt-0.5 block text-sm leading-relaxed text-brand-100/55">{{ item.text }}</span>
            </span>
          </li>
        </ul>
      </div>

      <p class="relative text-xs text-brand-100/40">© {{ new Date().getFullYear() }} Lokasi · Inventory &amp; Penjualan</p>
    </section>

    <!-- Panel formulir -->
    <section class="flex items-center justify-center px-4 py-10 sm:px-8 lg:px-12">
      <div class="w-full max-w-md">
        <div class="mb-8 flex items-center gap-3 lg:hidden">
          <span class="relative grid h-11 w-11 place-items-center rounded-2xl bg-brand-950 text-lg font-extrabold text-brand-100">
            L
            <span class="absolute -right-1 -top-1 h-3.5 w-3.5 rounded-full border-2 border-brand-950 bg-accent-300" />
          </span>
          <div>
            <p class="text-lg font-bold leading-tight tracking-tight text-slate-900">Lokasi</p>
            <p class="text-xs font-medium text-slate-500">Inventory &amp; Penjualan</p>
          </div>
        </div>

        <p class="section-eyebrow">Masuk ke ruang kerja</p>
        <h2 class="mt-2 text-3xl font-bold tracking-tight text-slate-900">Selamat datang kembali</h2>
        <p class="mt-2 text-sm leading-relaxed text-slate-500">Gunakan akun yang diberikan oleh Super Admin untuk melanjutkan.</p>

        <div v-if="generalError" class="mt-6 flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-sm text-rose-700" role="alert">
          <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
          <p class="leading-relaxed">{{ generalError }}</p>
        </div>

        <form class="mt-7 space-y-5" novalidate @submit.prevent="submit">
          <div>
            <label for="login-email" class="label">Email</label>
            <div class="relative">
              <Mail class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="login-email"
                ref="emailInput"
                v-model="form.email"
                type="email"
                name="email"
                autocomplete="username"
                inputmode="email"
                placeholder="nama@lokasi.local"
                class="input pl-10"
                :class="fieldErrors.email ? 'input-error' : ''"
                :aria-invalid="Boolean(fieldErrors.email)"
                aria-describedby="login-email-error"
              >
            </div>
            <p v-if="fieldErrors.email" id="login-email-error" class="field-error">{{ fieldErrors.email }}</p>
          </div>

          <div>
            <div class="flex items-center justify-between">
              <label for="login-password" class="label">Kata sandi</label>
            </div>
            <div class="relative">
              <Lock class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="login-password"
                v-model="form.password"
                :type="showPassword ? 'text' : 'password'"
                name="password"
                autocomplete="current-password"
                placeholder="Masukkan kata sandi"
                class="input pl-10 pr-11"
                :class="fieldErrors.password ? 'input-error' : ''"
                :aria-invalid="Boolean(fieldErrors.password)"
                aria-describedby="login-password-error"
              >
              <button
                type="button"
                class="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                :aria-label="showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'"
                @click="showPassword = !showPassword"
              >
                <EyeOff v-if="showPassword" class="h-4 w-4" />
                <Eye v-else class="h-4 w-4" />
              </button>
            </div>
            <p v-if="fieldErrors.password" id="login-password-error" class="field-error">{{ fieldErrors.password }}</p>
          </div>

          <button type="submit" class="btn-primary w-full py-3" :disabled="loading">
            <Loader2 v-if="loading" class="h-4 w-4 animate-spin" />
            {{ loading ? 'Memeriksa akun...' : 'Masuk' }}
            <ArrowRight v-if="!loading" class="h-4 w-4" />
          </button>
        </form>

        <div class="mt-8 rounded-2xl border border-slate-200/80 bg-white/70 px-4 py-3.5 text-xs leading-relaxed text-slate-500">
          Akun dikelola oleh Super Admin. Jika Anda belum bisa masuk, hubungi admin untuk memastikan akun dan role Anda sudah aktif.
        </div>
      </div>
    </section>
  </div>
</template>
