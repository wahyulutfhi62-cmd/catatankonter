<script setup lang="ts">
import { AlertCircle, RefreshCw, Search, ShoppingCart, Trash2, User, X } from '@lucide/vue'
import type { Paginated } from '~/types'
import { extractApiError } from '~/composables/useApi'

definePageMeta({ middleware: 'permission', permissions: ['sales:read'], title: 'Detail Penjualan' })
useHead({ title: 'Detail Penjualan — Point of Sale' })

const { user, can } = useAuth()
const api = useApi()
const route = useRoute()

const id = route.params.id as string
const sale = ref<any>(null)
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const voidReason = ref('')
const voidApprover = ref('')
const voidApprovers = ref<any[]>([])
const loadingApprovers = ref(false)

const totalQuantity = computed(() => (sale.value?.items ?? []).reduce((sum: number, item: any) => sum + Number(item.quantity), 0))

async function loadSale() {
  loading.value = true
  error.value = ''
  try {
    sale.value = await api.get<any>(`/api/sales/${id}`)
  } catch (err) {
    error.value = extractApiError(err, 'Gagal memuat detail penjualan.').message
  } finally {
    loading.value = false
  }
}

async function loadVoidApprovers() {
  loadingApprovers.value = true
  try {
    const allUsers = await api.get<any>('/api/users', { page: 1, pageSize: 100 })
    voidApprovers.value = (allUsers.items ?? []).filter((u: any) =>
      u.is_active
      && u.id !== user.value?.id
      && u.assignments?.some((a: any) => a.role_code === 'supervisor' || a.role_code === 'super_admin'),
    )
  } catch {
    voidApprovers.value = []
  } finally {
    loadingApprovers.value = false
  }
}

void loadSale()
await loadVoidApprovers()

async function saveVoid() {
  if (!voidReason.value.trim()) { error.value = 'Alasan pembatalan wajib diisi.'; return }
  if (!voidApprover.value) { error.value = 'Pilih pengguna yang menyetujui pembatalan.'; return }
  saving.value = true
  error.value = ''
  try {
    await api.post(`/api/sales/${id}/void`, {
      reason: voidReason.value.trim(),
      approved_by: voidApprover.value,
    })
    await loadSale()
    voidReason.value = ''
    voidApprover.value = ''
  } catch (err) {
    error.value = extractApiError(err, 'Gagal membatalkan transaksi.').message
  } finally {
    saving.value = false
  }
}

function formatShortDate(value: string | null | undefined) {
  if (!value) return '-'
  return new Date(value).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p class="section-eyebrow">Point of Sale</p>
        <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Detail penjualan</h2>
        <p class="mt-1.5 text-sm text-slate-500">Lihat item transaksi, pelanggan, dan total pembayaran.</p>
      </div>
      <NuxtLink to="/pos" class="btn-ghost btn-sm" v-if="can('sales:read')">
        <X class="h-3.5 w-3.5" />
        Kembali ke daftar
      </NuxtLink>
    </div>

    <div v-if="error && !loading && !sale" class="flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
      <div class="flex items-start gap-3">
        <AlertCircle class="mt-0.5 h-5 w-5 shrink-0 text-rose-500" />
        <div>
          <p class="text-sm font-semibold text-slate-900">Detail penjualan belum dapat dimuat</p>
          <p class="mt-1 text-sm text-slate-500">{{ error }}</p>
        </div>
      </div>
      <button type="button" class="btn-secondary shrink-0" @click="loadSale">
        <RefreshCw class="h-4 w-4" />
        Coba lagi
      </button>
    </div>

    <div v-else-if="loading" class="flex items-center justify-center py-20"></div>

    <section v-else class="card overflow-hidden">
      <div class="border-b border-slate-100 p-5 sm:flex sm:flex-col sm:gap-3 sm:items-start">
        <div class="flex items-center gap-2">
          <div class="grid h-10 w-10 place-items-center rounded-xl" :class="sale.status === 'voided' ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'">
            <User class="h-[18px] w-[18px]" />
          </div>
          <div>
            <p class="font-mono text-sm font-semibold text-slate-900">{{ sale.sale_number }}</p>
            <p class="mt-0.5 text-sm text-slate-500">{{ sale.location_name }} ({{ sale.location_code }}) · {{ formatShortDate(sale.created_at) }}</p>
          </div>
          <span class="ml-auto inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase" :class="sale.status === 'voided' ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'">
            {{ sale.status === 'voided' ? 'Dibatalkan' : 'Selesai' }}
          </span>
        </div>
        <div class="mt-4 flex items-baseline gap-4 sm:flex-col sm:gap-2">
          <span class="text-sm text-slate-600">Total</span>
          <span class="font-mono text-2xl font-bold text-slate-900">{{ formatRupiah(sale.total_amount) }}</span>
          <span class="ml-auto text-sm text-slate-600">{{ paymentMethodLabel(sale.payment_method) }}</span>
          <span v-if="sale.customer_name" class="text-sm text-slate-600">{{ sale.customer_name }} · {{ sale.customer_phone ?? '-' }}</span>
        </div>
      </div>

      <div class="p-5">
        <div class="flex items-center gap-4 mb-4">
          <h3 class="text-lg font-bold text-slate-900">Item penjualan</h3>
          <span class="ml-auto text-sm text-slate-500">{{ sale.items.length }} baris · {{ totalQuantity }} unit</span>
        </div>
        <table class="min-w-full divide-y divide-slate-100">
          <thead class="bg-slate-50/70">
            <tr>
              <th class="table-th">Produk / varian</th>
              <th class="table-th text-right">Harga satuan</th>
              <th class="table-th text-right">Qty</th>
              <th class="table-th text-right">Total</th>
              <th class="table-th text-center">Seri</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="item in sale.items" :key="item.id" class="transition hover:bg-slate-50/60">
              <td class="table-td">
                <p class="font-medium text-slate-800">{{ item.product_name }}</p>
                <p class="text-xs text-slate-500">{{ item.variant_name }} · {{ item.variant_sku }}</p>
              </td>
              <td class="table-td whitespace-nowrap text-right">
                <span class="font-semibold text-slate-900">{{ formatRupiah(item.unit_price) }}</span>
              </td>
              <td class="table-td whitespace-nowrap text-right">
                <span class="font-mono text-sm text-slate-800">{{ formatNumber(item.quantity) }}</span>
              </td>
              <td class="table-td whitespace-nowrap text-right">
                <span class="font-semibold text-slate-900">{{ formatRupiah(item.line_total) }}</span>
              </td>
              <td class="table-td whitespace-nowrap text-center">
                <span class="font-mono text-[11px]" :class="item.is_serialized ? 'text-brand-700' : 'text-slate-400'">
                  {{ item.serial_number ?? (item.is_serialized && item.serial_id ? item.serial_id : '-') }}
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Void action (hanya kasir + supervisor approval, shift masih open) -->
      <div v-if="can('sales:void') && sale.status === 'completed' && sale.shift_status !== 'open'" class="p-5 border-t border-slate-100 bg-slate-50">
        <div class="flex items-start gap-2 text-sm text-amber-700">
          <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
          <p>Shift transaksi ini sudah ditutup. Transaksi tidak dapat di-void.</p>
        </div>
      </div>
      <div v-else-if="can('sales:void') && sale.status === 'completed'" class="p-5 border-t border-slate-100 bg-slate-50">
        <h3 class="text-lg font-bold text-slate-900 mb-4">Batalkan transaksi (Void)</h3>
        <p class="text-sm text-slate-600 mb-3">Void hanya bisa dilakukan sebelum shift ditutup, dan harus disetujui oleh supervisor.</p>
        <div v-if="error" class="mb-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
          <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
          <p>{{ error }}</p>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1.5">Alasan pembatalan</label>
            <textarea v-model="voidReason" rows="2" class="input w-full" placeholder="Contoh: Pelanggan batalkan pembelian"></textarea>
          </div>
          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1.5">Disetujui oleh (supervisor)</label>
            <select v-model="voidApprover" class="input w-full" aria-label="Pilih supervisor yang menyetujui">
              <option value="">Pilih supervisor</option>
              <option v-for="approver in voidApprovers" :key="approver.id" :value="approver.id">{{ approver.name }} ({{ approver.email }})</option>
            </select>
            <p v-if="loadingApprovers && voidApprovers.length === 0" class="mt-1.5 text-xs text-slate-400">Memuat supervisor...</p>
          </div>
        </div>
        <button type="button" class="btn-rose" :disabled="saving || !voidReason.trim() || !voidApprover" @click="saveVoid">
          <span v-if="saving" class="flex items-center gap-2">
            <span class="relative flex h-4 w-4"><span class="animate-spin h-4 w-4 rounded-full border-2 border-current border-transparent border-t-rose-600"></span></span>
            Membatalkan...
          </span>
          <span v-else>Batalkan transaksi</span>
        </button>
        <p class="mt-3 text-[11px] text-slate-500">Void akan mengembalikan stok produk yang dijual ke lokasi ini.</p>
      </div>

      <div v-if="sale.status === 'voided'" class="p-5 border-t border-slate-100 bg-rose-50">
        <div class="flex items-center gap-2">
          <Trash2 class="h-5 w-5 shrink-0 text-rose-600" />
          <span class="text-sm font-semibold text-rose-800">Transaksi dibatalkan</span>
        </div>
        <p v-if="sale.voided_by_name" class="mt-1 text-sm text-slate-600">
          Dibatalkan oleh {{ sale.voided_by_name }} pada {{ formatShortDate(sale.voided_at) }}
        </p>
        <p v-if="sale.void_reason" class="mt-1 text-sm text-slate-600">Alasan: {{ sale.void_reason }}</p>
      </div>
    </section>
  </div>
</template>
