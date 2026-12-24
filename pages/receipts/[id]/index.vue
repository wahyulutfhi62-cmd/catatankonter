<script setup lang="ts">
import {
  AlertCircle, ArrowLeft, CalendarDays, CheckCircle2, MapPin, PackagePlus, Pencil, RefreshCw, Trash2, Truck, UserRound,
} from '@lucide/vue'
import type { ReceiptDetail } from '~/types'

definePageMeta({ middleware: 'permission', permissions: ['receipts:read'], title: 'Detail Penerimaan' })
useHead({ title: 'Detail Penerimaan — Lokasi' })

const route = useRoute()
const router = useRouter()
const { can } = useAuth()
const api = useApi()
const toast = useToast()

const receiptId = computed(() => String(route.params.id))
const receipt = ref<ReceiptDetail | null>(null)
const loading = ref(true)
const error = ref('')
const posting = ref(false)
const confirmPost = ref(false)
const confirmDelete = ref(false)
const deleting = ref(false)
const expandedSerials = ref<Record<string, boolean>>({})

async function load() {
  loading.value = true
  error.value = ''
  try {
    receipt.value = await api.get<ReceiptDetail>(`/api/receipts/${receiptId.value}`)
  } catch (err) {
    receipt.value = null
    error.value = extractApiError(err, 'Gagal memuat detail penerimaan.').message
  } finally {
    loading.value = false
  }
}

async function postReceipt() {
  if (!receipt.value || posting.value) return
  posting.value = true
  try {
    const updated = await api.post<ReceiptDetail>(`/api/receipts/${receipt.value.id}/post`, {})
    receipt.value = updated
    confirmPost.value = false
    toast.success('Penerimaan berhasil diposting', `Stok, batch, dan nomor seri untuk ${updated.receipt_number} sudah tercatat.`)
  } catch (err) {
    confirmPost.value = false
    toast.error('Gagal memposting penerimaan', extractApiError(err, 'Silakan coba lagi.').message)
    await load()
  } finally {
    posting.value = false
  }
}

async function deleteDraft() {
  if (!receipt.value || deleting.value) return
  deleting.value = true
  try {
    await api.remove(`/api/receipts/${receipt.value.id}`)
    toast.success('Draft penerimaan dihapus', receipt.value.receipt_number)
    void router.push('/receipts')
  } catch (err) {
    toast.error('Gagal menghapus draft', extractApiError(err, 'Silakan coba lagi.').message)
  } finally {
    deleting.value = false
  }
}

function serialsToShow(item: ReceiptDetail['items'][number]) {
  if (expandedSerials.value[item.id] || item.serial_numbers.length <= 8) return item.serial_numbers
  return item.serial_numbers.slice(0, 8)
}

function toggleSerials(id: string) {
  expandedSerials.value[id] = !expandedSerials.value[id]
}

onMounted(load)
</script>

<template>
  <div class="space-y-6">
    <div>
      <NuxtLink to="/receipts" class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition hover:text-brand-700">
        <ArrowLeft class="h-3.5 w-3.5" />
        Kembali ke penerimaan
      </NuxtLink>
    </div>

    <div v-if="loading" class="space-y-4">
      <div class="card h-36 animate-pulse" />
      <div class="card h-64 animate-pulse" />
    </div>

    <div v-else-if="error || !receipt" class="card flex flex-col items-start gap-4 border-rose-200 p-6 sm:flex-row sm:items-center sm:justify-between">
      <div class="flex items-start gap-3">
        <AlertCircle class="mt-0.5 h-5 w-5 shrink-0 text-rose-500" />
        <div>
          <p class="text-sm font-semibold text-slate-900">Detail penerimaan belum dapat dimuat</p>
          <p class="mt-1 text-sm text-slate-500">{{ error || 'Dokumen tidak ditemukan.' }}</p>
        </div>
      </div>
      <div class="flex shrink-0 gap-2">
        <NuxtLink to="/receipts" class="btn-secondary">Daftar penerimaan</NuxtLink>
        <button type="button" class="btn-secondary" @click="load">
          <RefreshCw class="h-4 w-4" />
          Coba lagi
        </button>
      </div>
    </div>

    <template v-else>
      <section class="card overflow-hidden">
        <div class="flex flex-col gap-5 p-5 sm:p-6 lg:flex-row lg:items-start lg:justify-between">
          <div class="flex items-start gap-4">
            <span class="grid h-12 w-12 shrink-0 place-items-center rounded-2xl" :class="receipt.status === 'posted' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'">
              <PackagePlus class="h-5 w-5" />
            </span>
            <div>
              <div class="flex flex-wrap items-center gap-2.5">
                <p class="section-eyebrow">Penerimaan barang</p>
                <StatusBadge :tone="receipt.status === 'posted' ? 'success' : 'warning'" :label="receipt.status === 'posted' ? 'Diposting' : 'Draft'" />
              </div>
              <h2 class="mt-1.5 font-mono text-2xl font-bold tracking-tight text-slate-900">{{ receipt.receipt_number }}</h2>
              <div class="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-600">
                <span class="inline-flex items-center gap-1.5"><CalendarDays class="h-4 w-4 text-slate-400" />{{ formatDate(receipt.receipt_date) }}</span>
                <span class="inline-flex items-center gap-1.5"><MapPin class="h-4 w-4 text-slate-400" />{{ receipt.location_name }} <span class="font-mono text-xs text-slate-500">({{ receipt.location_code }})</span></span>
                <span class="inline-flex items-center gap-1.5"><Truck class="h-4 w-4 text-slate-400" />{{ receipt.supplier_name ? `${receipt.supplier_name} (${receipt.supplier_code})` : 'Tanpa pemasok' }}</span>
              </div>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2 lg:justify-end">
            <template v-if="receipt.status === 'draft' && can('receipts:write')">
              <NuxtLink :to="`/receipts/${receipt.id}/edit`" class="btn-secondary">
                <Pencil class="h-4 w-4" />
                Ubah draft
              </NuxtLink>
              <button type="button" class="btn-secondary text-rose-600 hover:bg-rose-50" @click="confirmDelete = true">
                <Trash2 class="h-4 w-4" />
                Hapus
              </button>
              <button type="button" class="btn-primary" @click="confirmPost = true">
                <CheckCircle2 class="h-4 w-4" />
                Posting penerimaan
              </button>
            </template>
          </div>
        </div>

        <div v-if="receipt.status === 'posted'" class="flex flex-col gap-2 border-t border-emerald-100 bg-emerald-50/70 px-5 py-4 text-sm text-emerald-800 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p class="flex items-start gap-2">
            <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Diposting oleh <span class="font-semibold">{{ receipt.posted_by_name || 'sistem' }}</span>
              pada {{ formatDateTime(receipt.posted_at) }}. Stok, batch, dan nomor seri sudah tercatat dan dokumen terkunci.
            </span>
          </p>
        </div>
        <div v-else class="border-t border-amber-100 bg-amber-50/70 px-5 py-3.5 text-sm text-amber-800 sm:px-6">
          Draft belum memengaruhi stok. Periksa kembali item lalu posting untuk mencatat stok, batch, dan nomor seri.
        </div>
      </section>

      <div class="grid gap-4 sm:grid-cols-3">
        <div class="card p-5">
          <p class="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Jumlah baris</p>
          <p class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">{{ formatNumber(receipt.item_count) }}</p>
          <p class="mt-0.5 text-xs text-slate-500">{{ formatNumber(receipt.total_quantity) }} unit diterima</p>
        </div>
        <div class="card p-5">
          <p class="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Total nilai penerimaan</p>
          <p class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">{{ formatRupiah(receipt.total_cost) }}</p>
          <p class="mt-0.5 text-xs text-slate-500">Menjadi harga pokok batch (FIFO)</p>
        </div>
        <div class="card p-5">
          <p class="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Dibuat oleh</p>
          <p class="mt-1.5 flex items-center gap-2 text-base font-bold tracking-tight text-slate-900">
            <UserRound class="h-4 w-4 text-slate-400" />
            {{ receipt.created_by_name || 'Sistem' }}
          </p>
          <p class="mt-0.5 text-xs text-slate-500">{{ formatDateTime(receipt.created_at) }}</p>
        </div>
      </div>

      <section v-if="receipt.notes" class="card p-5 sm:p-6">
        <p class="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Catatan</p>
        <p class="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-700">{{ receipt.notes }}</p>
      </section>

      <section class="card overflow-hidden">
        <div class="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div>
            <h3 class="text-base font-bold tracking-tight text-slate-900">Item barang</h3>
            <p class="mt-0.5 text-xs text-slate-500">{{ formatNumber(receipt.item_count) }} baris · {{ formatNumber(receipt.total_quantity) }} unit</p>
          </div>
        </div>

        <div class="overflow-x-auto">
          <table class="min-w-full divide-y divide-slate-100">
            <thead class="bg-slate-50/70">
              <tr>
                <th class="table-th">Barang</th>
                <th class="table-th">Batch</th>
                <th class="table-th">Kedaluwarsa</th>
                <th class="table-th text-right">Jumlah</th>
                <th class="table-th text-right">Harga beli</th>
                <th class="table-th text-right">Subtotal</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-for="item in receipt.items" :key="item.id" class="align-top transition hover:bg-slate-50/60">
                <td class="table-td">
                  <p class="font-semibold text-slate-900">{{ item.product_name }}</p>
                  <p class="mt-0.5 text-sm text-slate-600">{{ item.variant_name }}</p>
                  <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span class="font-mono text-[11px] text-slate-500">{{ item.variant_sku }}</span>
                    <span v-if="item.is_serialized" class="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700 ring-1 ring-inset ring-violet-600/10">Serial</span>
                    <span v-if="item.is_batch_tracked" class="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-inset ring-sky-600/10">Batch</span>
                  </div>
                  <div v-if="item.serial_numbers.length > 0" class="mt-3">
                    <p class="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">Nomor seri ({{ item.serial_numbers.length }})</p>
                    <div class="mt-1.5 flex max-w-md flex-wrap gap-1">
                      <span
                        v-for="serial in serialsToShow(item)"
                        :key="serial"
                        class="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700"
                      >{{ serial }}</span>
                    </div>
                    <button
                      v-if="item.serial_numbers.length > 8"
                      type="button"
                      class="mt-1.5 text-[11px] font-semibold text-brand-700 hover:underline"
                      @click="toggleSerials(item.id)"
                    >
                      {{ expandedSerials[item.id] ? 'Tampilkan lebih sedikit' : `Lihat semua ${item.serial_numbers.length} nomor seri` }}
                    </button>
                  </div>
                </td>
                <td class="table-td whitespace-nowrap">
                  <span class="font-mono text-xs font-semibold text-slate-800">{{ item.batch_code || '—' }}</span>
                  <p v-if="receipt.status === 'draft' && !item.input_batch_code && item.is_batch_tracked" class="mt-1 text-[11px] text-slate-400">Otomatis saat posting</p>
                </td>
                <td class="table-td whitespace-nowrap text-sm text-slate-600">{{ item.expiry_date ? formatShortDate(item.expiry_date) : '—' }}</td>
                <td class="table-td whitespace-nowrap text-right font-semibold text-slate-900">{{ formatNumber(item.quantity) }}</td>
                <td class="table-td whitespace-nowrap text-right text-slate-700">{{ formatRupiah(item.unit_cost) }}</td>
                <td class="table-td whitespace-nowrap text-right font-semibold text-slate-900">{{ formatRupiah(item.line_total) }}</td>
              </tr>
            </tbody>
            <tfoot class="bg-slate-50/70">
              <tr>
                <td colspan="3" class="px-5 py-4 text-right text-sm font-semibold text-slate-600 sm:px-6">Total</td>
                <td class="whitespace-nowrap px-5 py-4 text-right text-sm font-bold text-slate-900 sm:px-6">{{ formatNumber(receipt.total_quantity) }}</td>
                <td />
                <td class="whitespace-nowrap px-5 py-4 text-right text-base font-bold text-slate-900 sm:px-6">{{ formatRupiah(receipt.total_cost) }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </template>

    <ConfirmDialog
      :open="confirmPost"
      title="Posting penerimaan barang?"
      :message="`Stok di ${receipt?.location_name ?? ''} akan bertambah sebanyak ${formatNumber(receipt?.total_quantity ?? 0)} unit dengan nilai ${formatRupiah(receipt?.total_cost ?? 0)}. Setelah diposting, dokumen tidak dapat diubah atau dihapus.`"
      confirm-label="Ya, posting sekarang"
      :loading="posting"
      @confirm="postReceipt"
      @close="confirmPost = false"
    />

    <ConfirmDialog
      :open="confirmDelete"
      title="Hapus draft penerimaan?"
      :message="`Draft ${receipt?.receipt_number ?? ''} akan dihapus permanen dan tidak dapat dikembalikan.`"
      confirm-label="Ya, hapus draft"
      tone="danger"
      :loading="deleting"
      @confirm="deleteDraft"
      @close="confirmDelete = false"
    />
  </div>
</template>
