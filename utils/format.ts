const rupiahFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
})

const numberFormatter = new Intl.NumberFormat('id-ID')

export function formatRupiah(value: number | string | null | undefined): string {
  const numeric = typeof value === 'string' ? Number(value) : value
  if (numeric === null || numeric === undefined || !Number.isFinite(numeric)) return '—'
  return rupiahFormatter.format(numeric)
}

export function formatNumber(value: number | string | null | undefined): string {
  const numeric = typeof value === 'string' ? Number(value) : value
  if (numeric === null || numeric === undefined || !Number.isFinite(numeric)) return '—'
  return numberFormatter.format(numeric)
}

function toDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatDateTime(value: string | Date | null | undefined): string {
  const date = toDate(value)
  if (!date) return '—'
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(date)
}

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Tunai',
  card: 'Kartu',
  ewallet: 'E-Wallet',
  transfer: 'Transfer',
}

export function paymentMethodLabel(value: string | null | undefined): string {
  if (!value) return '—'
  return PAYMENT_METHOD_LABELS[value] ?? value
}

const RESERVATION_STATUS_LABELS: Record<string, string> = {
  active: 'Aktif',
  completed: 'Selesai',
  expired: 'Kedaluwarsa',
  cancelled: 'Dibatalkan',
}

export function reservationStatusLabel(value: string | null | undefined): string {
  if (!value) return '—'
  return RESERVATION_STATUS_LABELS[value] ?? value
}

export function formatDate(value: string | Date | null | undefined): string {
  const date = toDate(value)
  if (!date) return '—'
  return new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'long', year: 'numeric' }).format(date)
}

export function formatShortDate(value: string | Date | null | undefined): string {
  const date = toDate(value)
  if (!date) return '—'
  return new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }).format(date)
}
