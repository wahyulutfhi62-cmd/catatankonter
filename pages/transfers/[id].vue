<script setup lang="ts">
import {
  AlertCircle, ArrowLeft, ArrowRight, ArrowRightLeft, Ban, Check, CheckCircle2, Clock, MapPin, PackageCheck, RotateCcw,
  ScanLine, Send, ShieldCheck, Truck, UserRound, X, XCircle,
} from '@lucide/vue'
import type { TransferDetail, TransferItem, TransferStatus } from '~/types'

definePageMeta({ middleware: 'permission', permissions: ['transfers:read'], title: 'Detail Transfer' })
useHead({ title: 'Detail Transfer — Lokasi' })

const route = useRoute()
const { user, can } = useAuth()
const api = useApi()
const toast = useToast()

const transferId = computed(() => String(route.params.id))
const transfer = ref<TransferDetail | null>(null)
const loading = ref(true)
const error = ref('')

const confirmAction = ref<'approve' | 'ship' | 'receive' | 'cancel' | null>(null)
const rejectOpen = ref(false)
const rejectReason = ref('')
const rejectError = ref('')
const actionLoading = ref<string | null>(null)

function canAccess(locationId: string) {
  const current = user.value
  if (!current) return false
  return current.allLocations || current.locations.some((location) => location.id === locationId)
}

const accessFrom = computed(() => (transfer.value ? canAccess(transfer.value.from_location_id) : false))
const accessTo = computed(() => (transfer.value ? canAccess(transfer.value.to_location_id) : false))
const isRequester = computed(() => Boolean(transfer.value && transfer.value.requested_by === user.value?.id))

const canApprove = computed(() =>
  transfer.value?.status === 'requested' && can('transfers:approve') && accessFrom.value && !isRequester.value,
)
const canReject = computed(() => canApprove.value)
const canShip = computed(() =>
  transfer.value?.status === 'approved' && can('transfers:write') && accessFrom.value,
)
const canReceive = computed(() =>
  transfer.value?.status === 'in_transit' && can('transfers:receive') && accessTo.value,
)
const canCancel = computed(() =>
  Boolean(transfer.value && ['requested', 'approved'].includes(transfer.value.status) && can('transfers:write') && (accessFrom.value || accessTo.value)),
)
const hasAnyAction = computed(() => canApprove.value || canShip.value || canReceive.value || canCancel.value)

const statusMeta = computed(() => {
  const status = transfer.value?.status
  if (status === 'requested') return { tone: 'warning' as const, label: 'Menunggu persetujuan' }
  if (status === 'approved') return { tone: 'info' as const, label: 'Disetujui — siap dikirim' }
  if (status === 'in_transit') return { tone: 'brand' as const, label: 'Dalam perjalanan' }
  if (status === 'received') return { tone: 'success' as const, label: 'Diterima' }
  if (status === 'rejected') return { tone: 'danger' as const, label: 'Ditolak' }
  return { tone: 'neutral' as const, label: 'Dibatalkan' }
})

const steps = computed(() => {
  const current = transfer.value
  if (!current) return []
  const order: TransferStatus[] = ['requested', 'approved', 'in_transit', 'received']
  const rank: Record<TransferStatus, number> = {
    requested: 0, approved: 1, in_transit: 2, received: 3, rejected: -1, cancelled: -1,
  }
  const base = [
    { key: 'requested', label: 'Diajukan', by: current.requested_by_name, at: current.requested_at, icon: Send },
    { key: 'approved', label: 'Disetujui', by: current.approved_by_name, at: current.approved_at, icon: ShieldCheck },
    { key: 'in_transit', label: 'Dikirim', by: current.shipped_by_name, at: current.shipped_at, icon: Truck },
    { key: 'received', label: 'Diterima', by: current.received_by_name, at: current.received_at, icon: PackageCheck },
  ]
  const currentRank = rank[current.status]
  return base.map((step, index) => ({
    ...step,
    done: currentRank >= index,
    rejected: current.status === 'rejected' && step.key === 'approved' && index === 1 && Boolean(current.rejected_at),
    rejectedBy: current.rejected_by_name,
    rejectedAt: current.rejected_at,
    current: order[currentRank] === step.key,
  }))
})

const time = (value: string | null) => (value ? formatDateTime(value) : '')

async function load() {
  loading.value = true
  error.value = ''
  try {
    transfer.value = await api.get<TransferDetail>(`/api/transfers/${transferId.value}`)
  } catch (err) {
    transfer.value = null
    error.value = extractApiError(err, 'Gagal memuat detail transfer.').message
  } finally {
    loading.value = false
  }
}

async function runAction(action: 'approve' | 'ship' | 'receive' | 'cancel') {
  if (!transfer.value || actionLoading.value) return
  actionLoading.value = action
  try {
    const updated = await api.post<TransferDetail>(`/api/transfers/${transfer.value.id}/${action}`, {})
    transfer.value = updated
    confirmAction.value = null
    const messages: Record<typeof action, string> = {
      approve: 'Transfer disetujui dan siap dikirim dari lokasi asal.',
      ship: 'Barang dikirim. Stok asal berkurang dan menunggu diterima di lokasi tujuan.',
      receive: 'Barang diterima. Stok dan nomor seri sudah masuk ke lokasi tujuan.',
      cancel: 'Transfer dibatalkan dan reservasi stok dilepas.',
    }
    toast.success('Status transfer diperbarui', messages[action])
  } catch (err) {
    toast.error('Aksi transfer gagal', extractApiError(err, 'Silakan coba lagi.').message)
    confirmAction.value = null
    await load()
  } finally {
    actionLoading.value = null
  }
}

function openReject() {
  rejectReason.value = ''
  rejectError.value = ''
  rejectOpen.value = true
}

async function submitReject() {
  if (!transfer.value || actionLoading.value) return
  const reason = rejectReason.value.trim()
  if (!reason) {
    rejectError.value = 'Alasan penolakan wajib diisi.'
    return
  }
  actionLoading.value = 'reject'
  rejectError.value = ''
  try {
    const updated = await api.post<TransferDetail>(`/api/transfers/${transfer.value.id}/reject`, { reason })
    transfer.value = updated
    rejectOpen.value = false
    toast.success('Transfer ditolak', 'Reservasi stok dan nomor seri sudah dilepas.')
  } catch (err) {
    const info = extractApiError(err, 'Gagal menolak transfer.')
    rejectError.value = info.fields.reason || info.message
  } finally {
    actionLoading.value = null
  }
}

function confirmCopy(action: 'approve' | 'ship' | 'receive' | 'cancel') {
  const current = transfer.value
  if (!current) return { title: '', message: '', label: 'Ya, lanjutkan', tone: 'primary' as const }
  if (action === 'approve') {
    return {
      title: 'Setujui transfer ini?',
      message: `${current.transfer_number} akan disetujui dan dapat dikirim oleh lokasi asal (${current.from_name}). Stok tetap dipesan sampai barang dikirim.`,
      label: 'Ya, setujui',
      tone: 'primary' as const,
    }
  }
  if (action === 'ship') {
    return {
      title: 'Kirim barang sekarang?',
      message: `Stok di ${current.from_name} akan dikurangi sesuai batch FIFO/nomor seri dan barang berstatus dalam perjalanan menuju ${current.to_name}. Tindakan ini tidak dapat dibatalkan.`,
      label: 'Ya, kirim barang',
      tone: 'primary' as const,
    }
  }
  if (action === 'receive') {
    return {
      title: 'Terima barang di lokasi tujuan?',
      message: `Stok dan nomor seri sebanyak ${formatNumber(current.items.reduce((sum, item) => sum + item.quantity, 0))} unit akan dicatat masuk ke ${current.to_name} beserta batch baru sesuai harga pokok asal.`,
      label: 'Ya, terima barang',
      tone: 'primary' as const,
    }
  }
  return {
    title: 'Batalkan transfer ini?',
    message: `${current.transfer_number} akan dibatalkan dan seluruh reservasi stok serta nomor seri di ${current.from_name} dilepas kembali.`,
    label: 'Ya, batalkan transfer',
    tone: 'danger' as const,
  }
}

function serialsPreview(item: TransferItem) {
  return item.serials.map((serial) => serial.serial_number)
}

onMounted(load)
</script>

<template>
  <div class="space-y-6">
    <div>
      <NuxtLink to="/transfers" class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition hover:text-brand-700">
        <ArrowLeft class="h-3.5 w-3.5" />
        Kembali ke transfer
      </NuxtLink>
    </div>

    <div v-if="loading" class="space-y-4">
      <div class="card h-44 animate-pulse" />
      <div class="card h-56 animate-pulse" />
    </div>

    <div v-else-if="error || !transfer" class="card flex flex-col items-start gap-4 border-rose-200 p-6 sm:flex-row sm:items-center sm:justify-between">
      <div class="flex items-start gap-3">
        <AlertCircle class="mt-0.5 h-5 w-5 shrink-0 text-rose-500" />
        <div>
          <p class="text-sm font-semibold text-slate-900">Detail transfer belum dapat dimuat</p>
          <p class="mt-1 text-sm text-slate-500">{{ error || 'Transfer tidak ditemukan.' }}</p>
        </div>
      </div>
      <div class="flex shrink-0 gap-2">
        <NuxtLink to="/transfers" class="btn-secondary">Daftar transfer</NuxtLink>
        <button type="button" class="btn-secondary" @click="load">
          <RotateCcw class="h-4 w-4" />
          Coba lagi
        </button>
      </div>
    </div>

    <template v-else>
      <section class="card overflow-hidden">
        <div class="flex flex-col gap-5 p-5 sm:p-6 lg:flex-row lg:items-start lg:justify-between">
          <div class="flex items-start gap-4">
            <span class="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand-50 text-brand-700">
              <ArrowLeftRight class="h-5 w-5" />
            </span>
            <div>
              <div class="flex flex-wrap items-center gap-2.5">
                <p class="section-eyebrow">Transfer stok</p>
                <StatusBadge :tone="statusMeta.tone" :label="statusMeta.label" />
              </div>
              <h2 class="mt-1.5 font-mono text-2xl font-bold tracking-tight text-slate-900">{{ transfer.transfer_number }}</h2>
              <div class="mt-3 flex flex-wrap items-center gap-2 text-sm">
                <span class="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-1.5 font-semibold text-slate-800">
                  <MapPin class="h-3.5 w-3.5 text-slate-500" />
                  {{ transfer.from_name }}
                  <span class="font-mono text-[11px] font-normal text-slate-500">{{ transfer.from_code }}</span>
                </span>
                <ArrowRight class="h-4 w-4 text-slate-400" />
                <span class="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-800">
                  <MapPin class="h-3.5 w-3.5 text-emerald-600" />
                  {{ transfer.to_name }}
                  <span class="font-mono text-[11px] font-normal text-emerald-600">{{ transfer.to_code }}</span>
                </span>
              </div>
            </div>
          </div>

          <div v-if="hasAnyAction" class="flex flex-wrap items-center gap-2 lg:max-w-[360px] lg:justify-end">
            <template v-if="canApprove">
              <button type="button" class="btn-secondary text-rose-600 hover:bg-rose-50" :disabled="Boolean(actionLoading)" @click="openReject">
                <XCircle class="h-4 w-4" />
                Tolak
              </button>
              <button type="button" class="btn-primary" :disabled="Boolean(actionLoading)" @click="confirmAction = 'approve'">
                <Check class="h-4 w-4" />
                Setujui
              </button>
            </template>
            <button v-if="canShip" type="button" class="btn-primary" :disabled="Boolean(actionLoading)" @click="confirmAction = 'ship'">
              <Truck class="h-4 w-4" />
              Kirim barang
            </button>
            <button v-if="canReceive" type="button" class="btn-primary" :disabled="Boolean(actionLoading)" @click="confirmAction = 'receive'">
              <PackageCheck class="h-4 w-4" />
              Terima barang
            </button>
            <button v-if="canCancel" type="button" class="btn-secondary text-rose-600 hover:bg-rose-50" :disabled="Boolean(actionLoading)" @click="confirmAction = 'cancel'">
              <Ban class="h-4 w-4" />
              Batalkan
            </button>
          </div>
        </div>

        <!-- Timeline -->
        <div class="border-t border-slate-100 px-5 py-5 sm:px-6">
          <ol class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <li v-for="step in steps" :key="step.key" class="flex items-start gap-3">
              <span
                class="grid h-9 w-9 shrink-0 place-items-center rounded-xl transition"
                :class="step.rejected
                  ? 'bg-rose-50 text-rose-600 ring-1 ring-rose-200'
                  : step.done
                    ? 'bg-brand-700 text-white'
                    : 'bg-slate-100 text-slate-400'"
              >
                <component :is="step.rejected ? X : step.done ? Check : step.icon" class="h-4 w-4" />
              </span>
              <div class="min-w-0">
                <p class="text-sm font-semibold" :class="step.rejected ? 'text-rose-700' : step.done ? 'text-slate-900' : 'text-slate-400'">
                  {{ step.rejected ? 'Ditolak' : step.label }}
                </p>
                <p v-if="step.at" class="mt-0.5 text-xs text-slate-500">{{ time(step.at) }}</p>
                <p v-if="step.by" class="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                  <UserRound class="h-3 w-3" />
                  {{ step.by }}
                </p>
                <p v-if="step.rejected && step.rejectedBy" class="mt-0.5 text-xs text-slate-500">{{ step.rejectedBy }}</p>
                <p v-if="!step.done && !step.rejected" class="mt-0.5 text-xs text-slate-400">Menunggu</p>
              </div>
            </li>
          </ol>
        </div>

        <div v-if="transfer.status === 'rejected'" class="border-t border-rose-100 bg-rose-50/70 px-5 py-4 text-sm text-rose-800 sm:px-6">
          <p class="font-semibold">Transfer ditolak{{ transfer.rejected_by_name ? ` oleh ${transfer.rejected_by_name}` : '' }}{{ transfer.rejected_at ? ` pada ${formatDateTime(transfer.rejected_at)}` : '' }}.</p>
          <p class="mt-1 leading-relaxed">Alasan: {{ transfer.rejection_reason || '—' }}</p>
          <p class="mt-1 leading-relaxed">Reservasi stok dan nomor seri sudah dilepas kembali ke {{ transfer.from_name }}.</p>
        </div>
        <div v-else-if="transfer.status === 'cancelled'" class="border-t border-slate-100 bg-slate-50 px-5 py-4 text-sm text-slate-700 sm:px-6">
          Transfer dibatalkan sebelum dikirim. Reservasi stok dan nomor seri sudah dilepas.
        </div>
        <div v-else-if="transfer.status === 'requested' && !canApprove" class="border-t border-amber-100 bg-amber-50/70 px-5 py-3.5 text-sm text-amber-800 sm:px-6">
          <template v-if="isRequester && can('transfers:approve')">Transfer menunggu persetujuan pengguna lain (pemohon tidak dapat menyetujui transfer sendiri).</template>
          <template v-else>Transfer menunggu persetujuan atasan/supervisor di lokasi asal.</template>
        </div>
        <div v-else-if="transfer.status === 'in_transit' && !canReceive" class="border-t border-sky-100 bg-sky-50/70 px-5 py-3.5 text-sm text-sky-800 sm:px-6">
          Barang sedang dalam perjalanan. Penerimaan dilakukan oleh pengguna lokasi tujuan ({{ transfer.to_name }}).
        </div>
        <div v-else-if="transfer.status === 'approved' && !canShip" class="border-t border-sky-100 bg-sky-50/70 px-5 py-3.5 text-sm text-sky-800 sm:px-6">
          Transfer sudah disetujui. Pengguna lokasi asal ({{ transfer.from_name }}) dapat mengirim barang.
        </div>
      </section>

      <div class="grid gap-4 sm:grid-cols-3">
        <div class="card p-5">
          <p class="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Jumlah</p>
          <p class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">{{ formatNumber(transfer.items.reduce((sum, item) => sum + item.quantity, 0)) }} <span class="text-sm font-semibold text-slate-500">unit</span></p>
          <p class="mt-0.5 text-xs text-slate-500">{{ transfer.items.length }} baris barang</p>
        </div>
        <div class="card p-5">
          <p class="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Nilai HPP transfer</p>
          <p class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">
            <template v-if="transfer.total_cost > 0">{{ formatRupiah(transfer.total_cost) }}</template>
            <template v-else><span class="text-base font-semibold text-slate-400">Dihitung saat pengiriman</span></template>
          </p>
          <p class="mt-0.5 text-xs text-slate-500">Mengikuti batch FIFO di lokasi asal</p>
        </div>
        <div class="card p-5">
          <p class="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Catatan</p>
          <p class="mt-2 text-sm leading-relaxed text-slate-700">{{ transfer.notes || 'Tidak ada catatan.' }}</p>
        </div>
      </div>

      <section class="card overflow-hidden">
        <div class="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div>
            <h3 class="text-base font-bold tracking-tight text-slate-900">Barang transfer</h3>
            <p class="mt-0.5 text-xs text-slate-500">Nomor seri dan batch yang tercatat untuk setiap baris</p>
          </div>
        </div>

        <div class="divide-y divide-slate-100">
          <div v-for="item in transfer.items" :key="item.id" class="p-5 sm:p-6">
            <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p class="font-semibold text-slate-900">{{ item.product_name }}</p>
                <p class="mt-0.5 text-sm text-slate-600">{{ item.variant_name }}</p>
                <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span class="font-mono text-[11px] text-slate-500">{{ item.variant_sku }}</span>
                  <span v-if="item.is_serialized" class="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700 ring-1 ring-inset ring-violet-600/10">Serial</span>
                  <span v-if="item.is_batch_tracked" class="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-inset ring-sky-600/10">Batch</span>
                </div>
              </div>
              <div class="sm:text-right">
                <p class="text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">Jumlah</p>
                <p class="mt-0.5 text-xl font-bold text-slate-900">{{ formatNumber(item.quantity) }}</p>
              </div>
            </div>

            <div v-if="item.serials.length > 0" class="mt-4">
              <p class="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                <ScanLine class="h-3.5 w-3.5" />
                Nomor seri ({{ item.serials.length }})
              </p>
              <div class="mt-2 flex flex-wrap gap-1.5">
                <span
                  v-for="serial in serialsPreview(item)"
                  :key="serial"
                  class="rounded-lg bg-slate-100 px-2 py-1 font-mono text-[11px] font-semibold text-slate-700"
                >{{ serial }}</span>
              </div>
            </div>

            <div v-if="item.layers.length > 0" class="mt-4 overflow-hidden rounded-2xl border border-slate-200">
              <table class="min-w-full divide-y divide-slate-100">
                <thead class="bg-slate-50/70">
                  <tr>
                    <th class="table-th">Batch</th>
                    <th class="table-th text-right">Jumlah</th>
                    <th class="table-th text-right">Harga pokok / unit</th>
                    <th class="table-th text-right">Nilai</th>
                    <th class="table-th">Kedaluwarsa</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  <tr v-for="layer in item.layers" :key="layer.id">
                    <td class="table-td font-mono text-xs font-semibold text-slate-800">{{ layer.batch_code }}</td>
                    <td class="table-td text-right font-semibold text-slate-800">{{ formatNumber(layer.quantity) }}</td>
                    <td class="table-td text-right text-slate-700">{{ formatRupiah(layer.unit_cost) }}</td>
                    <td class="table-td text-right font-semibold text-slate-900">{{ formatRupiah(layer.quantity * layer.unit_cost) }}</td>
                    <td class="table-td text-sm text-slate-600">{{ layer.expiry_date ? formatShortDate(layer.expiry_date) : '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-else class="mt-4 flex items-start gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-500">
              <Clock class="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
              {{ transfer.status === 'requested' || transfer.status === 'approved'
                ? 'Rincian batch (FIFO) dan nilai HPP dicatat saat barang dikirim.'
                : 'Rincian batch tidak tersedia.' }}
            </p>
          </div>
        </div>
      </section>

      <div v-if="transfer.status === 'received'" class="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3.5 text-sm text-emerald-800">
        <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0" />
        <p class="leading-relaxed">
          Transfer selesai. Diterima oleh <span class="font-semibold">{{ transfer.received_by_name || 'sistem' }}</span>
          pada {{ formatDateTime(transfer.received_at) }}. Batch baru tercatat di {{ transfer.to_name }} dengan harga pokok yang sama.
        </p>
      </div>
    </template>

    <ConfirmDialog
      :open="Boolean(confirmAction)"
      :title="confirmAction ? confirmCopy(confirmAction).title : ''"
      :message="confirmAction ? confirmCopy(confirmAction).message : ''"
      :confirm-label="confirmAction ? confirmCopy(confirmAction).label : 'Ya, lanjutkan'"
      :tone="confirmAction ? confirmCopy(confirmAction).tone : 'primary'"
      :loading="Boolean(actionLoading)"
      @confirm="confirmAction && runAction(confirmAction)"
      @close="confirmAction = null"
    />

    <AppModal :open="rejectOpen" title="Tolak transfer" description="Sampaikan alasan penolakan agar pemohon dapat memperbaiki pengajuan." size="sm" @close="rejectOpen = false">
      <form id="reject-transfer-form" class="space-y-4" novalidate @submit.prevent="submitReject">
        <div v-if="rejectError" class="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
          <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
          <p class="leading-relaxed">{{ rejectError }}</p>
        </div>
        <div>
          <label for="reject-reason" class="label">Alasan penolakan</label>
          <textarea id="reject-reason" v-model="rejectReason" rows="3" maxlength="500" class="input" :class="rejectError ? 'input-error' : ''" placeholder="Contoh: stok Gudang Utama sedang dialokasikan untuk pesanan lain." />
          <p class="field-hint">Reservasi stok dan nomor seri akan dilepas setelah transfer ditolak.</p>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn-secondary" :disabled="actionLoading === 'reject'" @click="rejectOpen = false">Batal</button>
        <button type="submit" form="reject-transfer-form" class="btn-danger" :disabled="actionLoading === 'reject'">
          {{ actionLoading === 'reject' ? 'Menolak...' : 'Tolak transfer' }}
        </button>
      </template>
    </AppModal>
  </div>
</template>
