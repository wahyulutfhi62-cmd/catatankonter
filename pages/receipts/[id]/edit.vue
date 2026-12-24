<script setup lang="ts">
import { ArrowLeft } from '@lucide/vue'
import type { ReceiptDetail } from '~/types'

definePageMeta({ middleware: 'permission', permissions: ['receipts:write'], title: 'Ubah Penerimaan' })
useHead({ title: 'Ubah Penerimaan — Lokasi' })

const route = useRoute()
const router = useRouter()
const toast = useToast()

const receiptId = computed(() => String(route.params.id))

function handleSaved(receipt: ReceiptDetail) {
  toast.success('Perubahan draft disimpan', receipt.receipt_number)
  void router.push(`/receipts/${receipt.id}`)
}

function handleCancel() {
  void router.push(`/receipts/${receiptId.value}`)
}
</script>

<template>
  <div class="space-y-6">
    <div>
      <NuxtLink :to="`/receipts/${receiptId}`" class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition hover:text-brand-700">
        <ArrowLeft class="h-3.5 w-3.5" />
        Kembali ke detail penerimaan
      </NuxtLink>
      <p class="section-eyebrow mt-3">Persediaan</p>
      <h2 class="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Ubah draft penerimaan</h2>
      <p class="mt-1.5 text-sm text-slate-500">Perbarui item atau informasi dokumen selama penerimaan masih berstatus draft.</p>
    </div>

    <ReceiptForm :receipt-id="receiptId" @saved="handleSaved" @cancel="handleCancel" />
  </div>
</template>
