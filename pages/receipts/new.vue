<script setup lang="ts">
import { ArrowLeft } from '@lucide/vue'
import type { ReceiptDetail } from '~/types'

definePageMeta({ middleware: 'permission', permissions: ['receipts:write'], title: 'Buat Penerimaan' })
useHead({ title: 'Buat Penerimaan — Lokasi' })

const router = useRouter()
const toast = useToast()

function handleSaved(receipt: ReceiptDetail) {
  toast.success('Draft penerimaan tersimpan', `${receipt.receipt_number} siap diperiksa sebelum diposting.`)
  void router.push(`/receipts/${receipt.id}`)
}
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <NuxtLink to="/receipts" class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition hover:text-brand-700">
          <ArrowLeft class="h-3.5 w-3.5" />
          Kembali ke penerimaan
        </NuxtLink>
        <p class="section-eyebrow mt-3">Persediaan</p>
        <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Buat penerimaan barang</h2>
        <p class="mt-1.5 text-sm text-slate-500">Isi lokasi, pemasok, dan daftar barang yang diterima. Simpan sebagai draft, lalu posting untuk menambah stok.</p>
      </div>
    </div>

    <ReceiptForm :receipt-id="null" @saved="handleSaved" @cancel="router.push('/receipts')" />
  </div>
</template>
