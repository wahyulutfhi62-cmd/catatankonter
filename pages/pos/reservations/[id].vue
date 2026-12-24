<script setup lang="ts">
import { AlertCircle, RefreshCw, Timer, Trash2, User, X } from '@lucide/vue'
import { extractApiError } from '~/composables/useApi'

definePageMeta({ middleware: 'permission', permissions: ['reservations:read'], title: 'Detail Reservasi' })
useHead({ title: 'Detail Reservasi — Point of Sale' })

const { user, can } = useAuth()
const api = useApi()
const route = useRoute()

const id = route.params.id as string
const reservation = ref<any>(null)
const loading = ref(true)
const saving = ref(false)
const error = ref('')

async function loadReservation() {
  loading.value = true
  error.value = ''
  try {
    reservation.value = await api.get<any>(`/api/reservations/${id}`)
  } catch (err) {
    error.value = extractApiError(err, 'Gagal memuat detail reservasi.').message
  } finally {
    loading.value = false
  }
}

async function completeReservation() {
  saving.value = true
  error.value = ''
  try {
    await api.post(`/api/reservations/${id}/complete`, {})
    await loadReservation()
  } catch (err) {
    error.value = extractApiError(err, 'Gagal menyelesaikan reservasi.').message
  } finally {
    saving.value = false
  }
}

async function cancelReservation() {
  if (!confirm('Batalkan reservasi ini? Stok yang dicadangkan akan dilepaskan.')) return
  saving.value = true
  error.value = ''
  try {
    await api.post(`/api/reservations/${id}/cancel`, {})
    await loadReservation()
  } catch (err) {
    error.value = extractApiError(err, 'Gagal membatalkan reservasi.').message
  } finally {
    saving.value = false
  }
}

void loadReservation()

function formatShortDate(value: string | null | undefined) {
  if (!value) return '-'
  return new Date(value).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function isExpired(status: string, expiresAt: string | null | undefined) {
  if (status !== 'active') return false
  if (!expiresAt) return false
  return new Date(expiresAt).getTime() <= Date.now()
}
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p class="section-eyebrow">Point of Sale</p>
        <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Detail reservasi</h2>
        <p class="mt-1.5 text-sm text-slate-500">Selesaikan atau batalkan reservasi aktif.</p>
      </div>
      <NuxtLink to="/pos/reservations" class="btn-ghost btn-sm" v-if="can('reservations:read')">
        <X class="h-3.5 w-3.5" />
        Kembali ke daftar
      </NuxtLink>
    </div>

    <div v-if="error && !loading && !reservation" class="flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
      <div class="flex items-start gap-3">
        <AlertCircle class="mt-0.5 h-5 w-5 shrink-0 text-rose-500" />
        <div>
          <p class="text-sm font-semibold text-slate-900">Detail reservasi belum dapat dimuat</p>
          <p class="mt-1 text-sm text-slate-500">{{ error }}</p>
        </div>
      </div>
      <button type="button" class="btn-secondary shrink-0" @click="loadReservation">
        <RefreshCw class="h-4 w-4" />
        Coba lagi
      </button>
    </div>

    <div v-else-if="loading" class="flex items-center justify-center py-20"></div>

    <section v-else class="card overflow-hidden">
      <div class="border-b border-slate-100 p-5">
        <div class="flex items-center gap-2">
          <div class="grid h-10 w-10 place-items-center rounded-xl" :class="reservation.status === 'active' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-500'">
            <Timer class="h-[18px] w-[18px]" />
          </div>
          <div>
            <p class="font-mono text-sm font-semibold text-slate-900">{{ reservation.reservation_number }}</p>
            <p class="mt-0.5 text-sm text-slate-500">{{ reservation.location_name }} ({{ reservation.location_code }}) · {{ formatShortDate(reservation.created_at) }}</p>
          </div>
          <span class="ml-auto inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase"
            :class="reservation.status === 'active' ? 'bg-amber-50 text-amber-700' : reservation.status === 'completed' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'">
            {{ reservation.status === 'active' ? 'Aktif' : reservation.status === 'completed' ? 'Selesai' : reservation.status === 'expired' ? 'Kedaluwarsa' : 'Dibatalkan' }}
          </span>
        </div>
        <div class="mt-4 flex items-baseline gap-4 sm:flex-col sm:gap-2">
          <span class="text-sm text-slate-600">Expired</span>
          <span class="font-mono text-lg font-bold" :class="isExpired(reservation.status, reservation.expires_at) ? 'text-rose-600' : 'text-slate-900'">
            {{ formatShortDate(reservation.expires_at) }}
          </span>
          <span class="ml-auto text-sm text-slate-600">{{ reservation.customer_name }} · {{ reservation.customer_phone ?? '-' }}</span>
        </div>
      </div>

      <div class="p-5">
        <div class="flex items-center gap-4 mb-4">
          <h3 class="text-lg font-bold text-slate-900">Item reservasi</h3>
          <span class="ml-auto text-sm text-slate-500">{{ reservation.item_count }} baris · {{ reservation.total_quantity }} unit</span>
        </div>
        <table class="min-w-full divide-y divide-slate-100">
          <thead class="bg-slate-50/70">
            <tr>
              <th class="table-th">Produk / varian</th>
              <th class="table-th text-right">Harga terkunci</th>
              <th class="table-th text-right">Qty</th>
              <th class="table-th text-right">Total</th>
              <th class="table-th text-center">Seri</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="item in reservation.items" :key="item.id" class="transition hover:bg-slate-50/60">
              <td class="table-td">
                <p class="font-medium text-slate-800">{{ item.product_name }}</p>
                <p class="text-xs text-slate-500">{{ item.variant_name }} · {{ item.variant_sku }}</p>
              </td>
              <td class="table-td whitespace-nowrap text-right">
                <span class="font-semibold text-slate-900">{{ formatRupiah(item.unit_price_locked) }}</span>
              </td>
              <td class="table-td whitespace-nowrap text-right">
                <span class="font-mono text-sm text-slate-800">{{ formatNumber(item.quantity) }}</span>
              </td>
              <td class="table-td whitespace-nowrap text-right">
                <span class="font-semibold text-slate-900">{{ formatRupiah(item.line_total) }}</span>
              </td>
              <td class="table-td whitespace-nowrap text-center">
                <span class="font-mono text-[11px]" :class="item.is_serialized ? 'text-brand-700' : 'text-slate-400'">
                  {{ item.is_serialized && item.serial_number ? item.serial_number : '-' }}
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="can('reservations:write') && reservation.status === 'active'" class="p-5 border-t border-slate-100 bg-slate-50">
        <div v-if="error" class="p-3 rounded bg-rose-50 border border-rose-100 text-sm text-rose-800 mb-4">{{ error }}</div>
        <div v-if="isExpired(reservation.status, reservation.expires_at)" class="p-3 rounded bg-rose-50 border border-rose-100 text-sm text-rose-800 mb-4">
          Reservasi ini sudah kedaluwarsa (melewati 24 jam). Stok akan dilepaskan.
        </div>
        <div class="flex flex-col sm:flex-row gap-3">
          <button type="button" class="btn-primary flex-1" :disabled="saving || isExpired(reservation.status, reservation.expires_at)" @click="completeReservation">
            <span v-if="saving" class="flex items-center gap-2">
              <span class="relative flex h-4 w-4"><span class="animate-spin h-4 w-4 rounded-full border-2 border-current border-transparent border-t-brand-700"></span></span>
              Selesaikan...
            </span>
            <span v-else>Selesaikan reservasi</span>
          </button>
          <button type="button" class="btn-rose flex-1" :disabled="saving" @click="cancelReservation">
            <span v-if="saving" class="flex items-center gap-2">
              <span class="relative flex h-4 w-4"><span class="animate-spin h-4 w-4 rounded-full border-2 border-current border-transparent border-t-rose-600"></span></span>
              Membatalkan...
            </span>
            <span v-else>Batalkan</span>
          </button>
        </div>
      </div>

      <div v-if="reservation.status !== 'active'" class="p-5 border-t border-slate-100 bg-slate-50">
        <div class="flex items-center gap-2">
          <span class="text-sm font-semibold text-slate-800">Status akhir: {{ reservationStatusLabel(reservation.status) }}</span>
        </div>
      </div>
    </section>
  </div>
</template>
