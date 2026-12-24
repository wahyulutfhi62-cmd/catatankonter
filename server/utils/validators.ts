import { z } from 'zod'

const uuid = z.string().uuid('ID tidak valid')

const codeSchema = (label: string, max = 30) =>
  z.string()
    .trim()
    .min(1, `${label} wajib diisi`)
    .max(max, `${label} maksimal ${max} karakter`)
    .transform((value) => value.toUpperCase())
    .refine((value) => /^[A-Z0-9][A-Z0-9._-]*$/.test(value), `${label} hanya boleh berisi huruf, angka, titik, garis bawah, dan tanda hubung`)

const skuSchema = z.string()
  .trim()
  .min(1, 'SKU wajib diisi')
  .max(60, 'SKU maksimal 60 karakter')
  .transform((value) => value.toUpperCase())
  .refine((value) => /^[A-Z0-9][A-Z0-9._/-]*$/.test(value), 'SKU hanya boleh berisi huruf, angka, titik, garis bawah, garis miring, dan tanda hubung')

const optionalText = (max: number, label: string) =>
  z.string().trim().max(max, `${label} maksimal ${max} karakter`).nullish()
    .transform((value) => (value ? value : null))

const passwordSchema = z.string().min(8, 'Kata sandi minimal 8 karakter').max(128, 'Kata sandi maksimal 128 karakter')

const moneySchema = (label: string) =>
  z.number({ invalid_type_error: `${label} harus berupa angka`, required_error: `${label} wajib diisi` })
    .finite(`${label} tidak valid`)
    .min(0, `${label} tidak boleh negatif`)
    .max(999_999_999_999.99, `${label} terlalu besar`)
    .transform((value) => Math.round(value * 100) / 100)

const emptyToUndefined = (value: unknown) => (value === '' || value === null || value === undefined ? undefined : value)
const optionalUuidQuery = z.preprocess(emptyToUndefined, uuid.optional())

const pagination = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Format email tidak valid').max(150),
  password: z.string().min(1, 'Kata sandi wajib diisi').max(128),
})

// ---------------------------------------------------------------------------
// Kategori & satuan
// ---------------------------------------------------------------------------
export const categoryInputSchema = z.object({
  code: codeSchema('Kode kategori'),
  name: z.string().trim().min(1, 'Nama kategori wajib diisi').max(80, 'Nama kategori maksimal 80 karakter'),
  description: optionalText(500, 'Deskripsi'),
  is_active: z.boolean().optional().default(true),
})

export const unitInputSchema = z.object({
  code: codeSchema('Kode satuan'),
  name: z.string().trim().min(1, 'Nama satuan wajib diisi').max(50, 'Nama satuan maksimal 50 karakter'),
  symbol: z.string().trim().min(1, 'Simbol satuan wajib diisi').max(16, 'Simbol satuan maksimal 16 karakter'),
  is_active: z.boolean().optional().default(true),
})

// ---------------------------------------------------------------------------
// Produk & varian
// ---------------------------------------------------------------------------
export const variantInputSchema = z.object({
  id: uuid.optional(),
  sku: skuSchema,
  name: z.string().trim().min(1, 'Nama varian wajib diisi').max(80, 'Nama varian maksimal 80 karakter'),
  attributes: z.record(z.string(), z.string().max(100)).optional().default({}),
  cost_price: moneySchema('Harga beli'),
  selling_price: moneySchema('Harga jual'),
  is_active: z.boolean().optional().default(true),
})

export const productInputSchema = z.object({
  sku: skuSchema,
  name: z.string().trim().min(1, 'Nama produk wajib diisi').max(150, 'Nama produk maksimal 150 karakter'),
  category_id: uuid.describe('Kategori'),
  unit_id: uuid.describe('Satuan'),
  description: optionalText(1000, 'Deskripsi'),
  is_serialized: z.boolean().optional().default(false),
  is_batch_tracked: z.boolean().optional().default(false),
  status: z.enum(['active', 'inactive', 'discontinued']).optional().default('active'),
  variants: z.array(variantInputSchema)
    .min(1, 'Minimal satu varian produk harus diisi')
    .max(50, 'Maksimal 50 varian per produk'),
}).superRefine((data, ctx) => {
  const names = new Set<string>()
  const skus = new Set<string>()
  data.variants.forEach((variant, index) => {
    const nameKey = variant.name.trim().toLowerCase()
    if (names.has(nameKey)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['variants', index, 'name'], message: 'Nama varian tidak boleh duplikat dalam satu produk' })
    }
    names.add(nameKey)
    if (skus.has(variant.sku)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['variants', index, 'sku'], message: 'SKU varian tidak boleh duplikat' })
    }
    skus.add(variant.sku)
  })
})

// ---------------------------------------------------------------------------
// Lokasi
// ---------------------------------------------------------------------------
export const locationInputSchema = z.object({
  code: codeSchema('Kode lokasi'),
  name: z.string().trim().min(1, 'Nama lokasi wajib diisi').max(100, 'Nama lokasi maksimal 100 karakter'),
  type: z.enum(['warehouse', 'counter'], { errorMap: () => ({ message: 'Jenis lokasi tidak valid' }) }),
  address: optionalText(300, 'Alamat'),
  phone: optionalText(30, 'Telepon'),
  is_active: z.boolean().optional().default(true),
})

// ---------------------------------------------------------------------------
// Pengguna
// ---------------------------------------------------------------------------
export const roleAssignmentSchema = z.object({
  role_id: uuid,
  location_id: uuid.nullable().optional().default(null),
  is_primary: z.boolean().optional().default(false),
})

export const userCreateSchema = z.object({
  name: z.string().trim().min(1, 'Nama wajib diisi').max(100, 'Nama maksimal 100 karakter'),
  email: z.string().trim().toLowerCase().email('Format email tidak valid').max(150),
  phone: optionalText(30, 'Telepon'),
  password: passwordSchema,
  is_active: z.boolean().optional().default(true),
  assignments: z.array(roleAssignmentSchema).min(1, 'Minimal satu role harus ditugaskan').max(20),
})

export const userUpdateSchema = z.object({
  name: z.string().trim().min(1, 'Nama wajib diisi').max(100, 'Nama maksimal 100 karakter'),
  email: z.string().trim().toLowerCase().email('Format email tidak valid').max(150),
  phone: optionalText(30, 'Telepon'),
  password: z.preprocess(emptyToUndefined, passwordSchema.optional()),
  is_active: z.boolean(),
  assignments: z.array(roleAssignmentSchema).min(1, 'Minimal satu role harus ditugaskan').max(20),
})

// ---------------------------------------------------------------------------
// Query daftar
// ---------------------------------------------------------------------------
export const productListQuerySchema = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().default(''),
  category_id: optionalUuidQuery,
  status: z.preprocess(emptyToUndefined, z.enum(['active', 'inactive', 'discontinued']).optional()),
})

export const categoryListQuerySchema = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().default(''),
  status: z.preprocess(emptyToUndefined, z.enum(['active', 'inactive']).optional()),
})

export const unitListQuerySchema = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().default(''),
  status: z.preprocess(emptyToUndefined, z.enum(['active', 'inactive']).optional()),
})

export const locationListQuerySchema = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().default(''),
  status: z.preprocess(emptyToUndefined, z.enum(['active', 'inactive']).optional()),
  type: z.preprocess(emptyToUndefined, z.enum(['warehouse', 'counter']).optional()),
})

export const userListQuerySchema = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().default(''),
  status: z.preprocess(emptyToUndefined, z.enum(['active', 'inactive']).optional()),
  role_id: optionalUuidQuery,
})

// ---------------------------------------------------------------------------
// Persediaan — tanggal, pemasok, QR
// ---------------------------------------------------------------------------
const dateString = (label: string) =>
  z.string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${label} harus berformat YYYY-MM-DD`)
    .refine((value) => {
      const [year, month, day] = value.split('-').map(Number)
      const date = new Date(Date.UTC(year!, month! - 1, day!))
      return date.getUTCFullYear() === year && date.getUTCMonth() === month! - 1 && date.getUTCDate() === day
    }, `${label} tidak valid`)

const optionalDate = z.preprocess(
  emptyToUndefined,
  dateString('Tanggal').nullish(),
).transform((value) => value ?? null)

const optionalEmail = z.preprocess(
  emptyToUndefined,
  z.string().trim().toLowerCase().email('Format email tidak valid').max(150, 'Email maksimal 150 karakter').nullish(),
).transform((value) => value ?? null)

export const supplierInputSchema = z.object({
  code: codeSchema('Kode pemasok'),
  name: z.string().trim().min(1, 'Nama pemasok wajib diisi').max(120, 'Nama pemasok maksimal 120 karakter'),
  contact_person: optionalText(100, 'Nama kontak'),
  phone: optionalText(30, 'Telepon'),
  email: optionalEmail,
  address: optionalText(300, 'Alamat'),
  notes: optionalText(500, 'Catatan'),
  is_active: z.boolean().optional().default(true),
})

export const supplierListQuerySchema = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().default(''),
  status: z.preprocess(emptyToUndefined, z.enum(['active', 'inactive']).optional()),
})

export const qrTargetTypeSchema = z.enum(['serial', 'variant', 'batch'], {
  errorMap: () => ({ message: 'Jenis QR tidak valid' }),
})

export const qrImageQuerySchema = z.object({
  type: qrTargetTypeSchema,
  code: z.string().trim().min(1, 'Kode wajib diisi').max(100, 'Kode maksimal 100 karakter'),
})

export const qrLabelsInputSchema = z.object({
  items: z.array(z.object({
    type: qrTargetTypeSchema,
    code: z.string().trim().min(1, 'Kode wajib diisi').max(100, 'Kode maksimal 100 karakter'),
  })).min(1, 'Minimal satu label harus dipilih').max(50, 'Maksimal 50 label sekali cetak'),
})

// ---------------------------------------------------------------------------
// Persediaan — daftar stok, kartu stok, nomor seri, stok minimum
// ---------------------------------------------------------------------------
export const inventoryStockStatusSchema = z.enum(['in_stock', 'low', 'out'])

export const inventoryListQuerySchema = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().default(''),
  location_id: optionalUuidQuery,
  category_id: optionalUuidQuery,
  stock_status: z.preprocess(emptyToUndefined, inventoryStockStatusSchema.optional()),
})

export const movementListQuerySchema = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().default(''),
  location_id: optionalUuidQuery,
  variant_id: optionalUuidQuery,
  movement_type: z.preprocess(emptyToUndefined, z.enum(['receipt', 'transfer_out', 'transfer_in']).optional()),
  date_from: z.preprocess(emptyToUndefined, dateString('Tanggal awal').optional()),
  date_to: z.preprocess(emptyToUndefined, dateString('Tanggal akhir').optional()),
}).refine((data) => !data.date_from || !data.date_to || data.date_from <= data.date_to, {
  message: 'Tanggal akhir tidak boleh lebih awal dari tanggal awal',
  path: ['date_to'],
})

export const serialListQuerySchema = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().default(''),
  location_id: optionalUuidQuery,
  variant_id: optionalUuidQuery,
  status: z.preprocess(emptyToUndefined, z.enum(['in_stock', 'reserved', 'in_transit', 'sold']).optional()),
})

export const minStockInputSchema = z.object({
  location_id: uuid.describe('Lokasi'),
  variant_id: uuid.describe('Varian'),
  min_stock: z.number({ invalid_type_error: 'Stok minimum harus berupa angka', required_error: 'Stok minimum wajib diisi' })
    .int('Stok minimum harus bilangan bulat')
    .min(0, 'Stok minimum tidak boleh negatif')
    .max(1_000_000, 'Stok minimum terlalu besar'),
})

// ---------------------------------------------------------------------------
// Persediaan — penerimaan barang
// ---------------------------------------------------------------------------
const batchCodeSchema = z.preprocess(
  emptyToUndefined,
  z.string()
    .trim()
    .max(60, 'Kode batch maksimal 60 karakter')
    .transform((value) => value.toUpperCase())
    .refine((value) => /^[A-Z0-9][A-Z0-9._/-]*$/.test(value), 'Kode batch hanya boleh berisi huruf, angka, titik, garis bawah, garis miring, dan tanda hubung')
    .nullish(),
).transform((value) => value ?? null)

const serialTextSchema = z.string()
  .trim()
  .min(1, 'Nomor seri tidak boleh kosong')
  .max(80, 'Nomor seri maksimal 80 karakter')
  .transform((value) => value.toUpperCase())

export const receiptItemSchema = z.object({
  variant_id: uuid.describe('Varian'),
  batch_code: batchCodeSchema,
  expiry_date: optionalDate,
  quantity: z.number({ invalid_type_error: 'Jumlah harus berupa angka', required_error: 'Jumlah wajib diisi' })
    .int('Jumlah harus bilangan bulat')
    .min(1, 'Jumlah minimal 1')
    .max(100_000, 'Jumlah terlalu besar'),
  unit_cost: moneySchema('Harga beli'),
  serial_numbers: z.array(serialTextSchema).max(2_000, 'Terlalu banyak nomor seri dalam satu baris').optional().default([]),
})

export const receiptInputSchema = z.object({
  location_id: uuid.describe('Lokasi'),
  supplier_id: z.preprocess(emptyToUndefined, uuid.nullish()).transform((value) => value ?? null),
  receipt_date: dateString('Tanggal terima'),
  notes: optionalText(1_000, 'Catatan'),
  items: z.array(receiptItemSchema)
    .min(1, 'Minimal satu item penerimaan harus diisi')
    .max(100, 'Maksimal 100 baris item per penerimaan'),
}).superRefine((data, ctx) => {
  const seen = new Set<string>()
  const variants = new Set<string>()
  data.items.forEach((item, index) => {
    if (variants.has(item.variant_id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['items', index, 'variant_id'], message: 'Varian tidak boleh duplikat dalam satu penerimaan' })
    }
    variants.add(item.variant_id)
    if (item.serial_numbers.length > item.quantity) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['items', index, 'serial_numbers'], message: 'Jumlah nomor seri melebihi jumlah barang' })
    }
    const local = new Set<string>()
    for (const serial of item.serial_numbers) {
      if (local.has(serial)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['items', index, 'serial_numbers'], message: `Nomor seri ${serial} duplikat dalam baris ini` })
      }
      local.add(serial)
      if (seen.has(serial)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['items', index, 'serial_numbers'], message: `Nomor seri ${serial} duplikat dalam penerimaan ini` })
      }
      seen.add(serial)
    }
  })
})

export const receiptListQuerySchema = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().default(''),
  status: z.preprocess(emptyToUndefined, z.enum(['draft', 'posted']).optional()),
  location_id: optionalUuidQuery,
  supplier_id: optionalUuidQuery,
})

// ---------------------------------------------------------------------------
// Persediaan — transfer stok
// ---------------------------------------------------------------------------
export const TRANSFER_STATUSES = ['requested', 'approved', 'in_transit', 'received', 'rejected', 'cancelled'] as const

export const transferItemSchema = z.object({
  variant_id: uuid.describe('Varian'),
  quantity: z.number({ invalid_type_error: 'Jumlah harus berupa angka', required_error: 'Jumlah wajib diisi' })
    .int('Jumlah harus bilangan bulat')
    .min(1, 'Jumlah minimal 1')
    .max(100_000, 'Jumlah terlalu besar'),
  serial_ids: z.array(uuid).max(2_000, 'Terlalu banyak nomor seri dalam satu item').optional().default([]),
})

export const transferInputSchema = z.object({
  from_location_id: uuid.describe('Lokasi asal'),
  to_location_id: uuid.describe('Lokasi tujuan'),
  notes: optionalText(500, 'Catatan'),
  items: z.array(transferItemSchema)
    .min(1, 'Minimal satu item transfer harus dipilih')
    .max(50, 'Maksimal 50 item transfer'),
}).superRefine((data, ctx) => {
  if (data.from_location_id === data.to_location_id) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['to_location_id'], message: 'Lokasi tujuan harus berbeda dari lokasi asal' })
  }
  const variants = new Set<string>()
  data.items.forEach((item, index) => {
    if (variants.has(item.variant_id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['items', index, 'variant_id'], message: 'Varian tidak boleh duplikat dalam satu transfer' })
    }
    variants.add(item.variant_id)
    if (new Set(item.serial_ids).size !== item.serial_ids.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['items', index, 'serial_ids'], message: 'Nomor seri yang dipilih tidak boleh duplikat' })
    }
  })
})

export const transferRejectSchema = z.object({
  reason: z.string().trim().min(1, 'Alasan penolakan wajib diisi').max(500, 'Alasan penolakan maksimal 500 karakter'),
})

export const transferListQuerySchema = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().default(''),
  status: z.preprocess(emptyToUndefined, z.enum(TRANSFER_STATUSES).optional()),
  location_id: optionalUuidQuery,
})

// ---------------------------------------------------------------------------
// Point of Sale (Tahap 4) — shift, penjualan, reservasi
// ---------------------------------------------------------------------------
export const shiftOpenSchema = z.object({
  location_id: uuid.describe('Lokasi'),
  starting_cash: z.number({ invalid_type_error: 'Uang tunai awal harus berupa angka', required_error: 'Uang tunai awal wajib diisi' })
    .finite('Uang tunai awal tidak valid')
    .min(0, 'Uang tunai awal tidak boleh negatif')
    .max(999_999_999_999.99, 'Uang tunai awal terlalu besar')
    .transform((value) => Math.round(value * 100) / 100)
    .default(0),
  notes: optionalText(500, 'Catatan'),
})

export const shiftCloseSchema = z.object({
  notes: optionalText(500, 'Catatan'),
})

export const shiftListQuerySchema = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().default(''),
  status: z.preprocess(emptyToUndefined, z.enum(['open', 'closed']).optional()),
  location_id: optionalUuidQuery,
})

export const saleItemSchema = z.object({
  variant_id: uuid.describe('Varian'),
  quantity: z.number({ invalid_type_error: 'Jumlah harus berupa angka', required_error: 'Jumlah wajib diisi' })
    .int('Jumlah harus bilangan bulat')
    .min(1, 'Jumlah minimal 1')
    .max(100_000, 'Jumlah terlalu besar'),
  serial_ids: z.array(uuid).max(2_000, 'Terlalu banyak nomor seri dalam satu item').optional().default([]),
})

export const saleInputSchema = z.object({
  shift_id: uuid.describe('Shift'),
  location_id: uuid.describe('Lokasi'),
  customer_name: optionalText(100, 'Nama pelanggan'),
  customer_phone: optionalText(30, 'Telepon pelanggan'),
  payment_method: z.enum(['cash', 'card', 'ewallet', 'transfer']).optional().default('cash'),
  items: z.array(saleItemSchema)
    .min(1, 'Minimal satu item penjualan harus diisi')
    .max(100, 'Maksimal 100 item per transaksi'),
}).superRefine((data, ctx) => {
  const variants = new Set<string>()
  data.items.forEach((item, index) => {
    if (variants.has(item.variant_id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['items', index, 'variant_id'], message: 'Varian tidak boleh duplikat dalam satu transaksi' })
    }
    variants.add(item.variant_id)
    if (new Set(item.serial_ids).size !== item.serial_ids.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['items', index, 'serial_ids'], message: 'Nomor seri yang dipilih tidak boleh duplikat' })
    }
  })
})

export const saleVoidSchema = z.object({
  reason: z.string().trim().min(1, 'Alasan pembatalan wajib diisi').max(500, 'Alasan pembatalan maksimal 500 karakter'),
  approved_by: uuid.describe('Pengguna yang menyetujui pembatalan'),
})

export const saleListQuerySchema = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().default(''),
  status: z.preprocess(emptyToUndefined, z.enum(['completed', 'voided']).optional()),
  location_id: optionalUuidQuery,
  date_from: z.preprocess(emptyToUndefined, dateString('Tanggal awal').optional()),
  date_to: z.preprocess(emptyToUndefined, dateString('Tanggal akhir').optional()),
}).refine((data) => !data.date_from || !data.date_to || data.date_from <= data.date_to, {
  message: 'Tanggal akhir tidak boleh lebih awal dari tanggal awal',
  path: ['date_to'],
})

export const reservationItemSchema = z.object({
  variant_id: uuid.describe('Varian'),
  quantity: z.number({ invalid_type_error: 'Jumlah harus berupa angka', required_error: 'Jumlah wajib diisi' })
    .int('Jumlah harus bilangan bulat')
    .min(1, 'Jumlah minimal 1')
    .max(100_000, 'Jumlah terlalu besar'),
  serial_id: optionalUuidQuery,
})

export const reservationInputSchema = z.object({
  location_id: uuid.describe('Lokasi'),
  customer_name: z.string().trim().min(1, 'Nama pelanggan wajib diisi').max(100, 'Nama pelanggan maksimal 100 karakter'),
  customer_phone: optionalText(30, 'Telepon pelanggan'),
  hours: z.coerce.number().int('Durasi reservasi harus bilangan bulat').min(1, 'Durasi minimal 1 jam').max(24, 'Durasi maksimal 24 jam').optional().default(24),
  items: z.array(reservationItemSchema)
    .min(1, 'Minimal satu item reservasi harus diisi')
    .max(50, 'Maksimal 50 item per reservasi'),
}).superRefine((data, ctx) => {
  const variants = new Set<string>()
  data.items.forEach((item, index) => {
    if (variants.has(item.variant_id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['items', index, 'variant_id'], message: 'Varian tidak boleh duplikat dalam satu reservasi' })
    }
    variants.add(item.variant_id)
  })
})

export const reservationListQuerySchema = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().default(''),
  status: z.preprocess(emptyToUndefined, z.enum(['active', 'completed', 'expired', 'cancelled']).optional()),
  location_id: optionalUuidQuery,
})
