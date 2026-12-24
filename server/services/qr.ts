import QRCode from 'qrcode'
import { writeAudit } from '../utils/audit'
import { getPool } from '../utils/db'
import { apiError } from '../utils/http'
import { assertLocationAccess, type SessionUser } from '../utils/rbac'

export type QrTargetType = 'serial' | 'variant' | 'batch'

export interface QrTarget {
  type: QrTargetType
  code: string
  title: string
  subtitle: string
  detail: string | null
}

export interface QrLabel extends QrTarget {
  dataUrl: string
}

interface AuditContext {
  userId: string
  ipAddress: string | null
  userAgent: string | null
}

/** Isi QR adalah kode entitas itu sendiri agar dapat dipindai langsung di POS/pencarian. */
function qrContent(type: QrTargetType, code: string): string {
  return type === 'serial' ? code.toUpperCase() : code.toUpperCase()
}

async function generateDataUrl(text: string): Promise<string> {
  return await QRCode.toDataURL(text, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 360,
    color: { dark: '#0a2423', light: '#ffffff' },
  })
}

/**
 * Memastikan entitas yang akan dibuatkan QR benar-benar ada dan dapat diakses pengguna.
 * Untuk serial & batch, lokasinya harus berada dalam cakupan pengguna.
 */
export async function resolveQrTarget(session: SessionUser, type: QrTargetType, rawCode: string): Promise<QrTarget> {
  const pool = getPool()
  const code = rawCode.trim().toUpperCase()
  if (type === 'serial') {
    const result = await pool.query<{
      serial_number: string; location_id: string | null; status: string
      variant_name: string; variant_sku: string; product_name: string; product_sku: string; location_name: string | null
    }>(
      `SELECT s.serial_number, s.location_id, s.status,
              v.name AS variant_name, v.sku AS variant_sku, p.name AS product_name, p.sku AS product_sku,
              l.name AS location_name
       FROM inventory_serials s
       JOIN product_variants v ON v.id = s.variant_id
       JOIN products p ON p.id = v.product_id
       LEFT JOIN locations l ON l.id = s.location_id
       WHERE s.serial_number = $1`,
      [code],
    )
    const row = result.rows[0]
    if (!row) throw apiError(404, 'Nomor seri tidak ditemukan.', { code: 'QR_TARGET_NOT_FOUND' })
    if (!row.location_id) {
      if (!session.allLocations) throw apiError(403, 'Anda tidak memiliki akses ke nomor seri ini.', { code: 'LOCATION_FORBIDDEN' })
    } else {
      assertLocationAccess(session, row.location_id)
    }
    return {
      type, code: row.serial_number, title: row.product_name,
      subtitle: `${row.variant_name} · ${row.variant_sku}`,
      detail: row.location_name ? `Lokasi: ${row.location_name}` : 'Dalam perjalanan antar lokasi',
    }
  }
  if (type === 'variant') {
    const result = await pool.query<{ sku: string; variant_name: string; product_name: string }>(
      `SELECT v.sku, v.name AS variant_name, p.name AS product_name
       FROM product_variants v JOIN products p ON p.id = v.product_id
       WHERE v.sku = $1`,
      [code],
    )
    const row = result.rows[0]
    if (!row) throw apiError(404, 'Varian produk tidak ditemukan.', { code: 'QR_TARGET_NOT_FOUND' })
    return { type, code: row.sku, title: row.product_name, subtitle: row.variant_name, detail: `SKU varian: ${row.sku}` }
  }
  const result = await pool.query<{
    batch_code: string; location_id: string; expiry_date: string | null
    variant_name: string; variant_sku: string; product_name: string; product_sku: string; location_name: string
  }>(
    `SELECT b.batch_code, b.location_id, to_char(b.expiry_date, 'YYYY-MM-DD') AS expiry_date,
            v.name AS variant_name, v.sku AS variant_sku, p.name AS product_name, p.sku AS product_sku,
            l.name AS location_name
     FROM inventory_batches b
     JOIN product_variants v ON v.id = b.variant_id
     JOIN products p ON p.id = v.product_id
     JOIN locations l ON l.id = b.location_id
     WHERE b.batch_code = $1
     ORDER BY b.created_at DESC
     LIMIT 1`,
    [code],
  )
  const row = result.rows[0]
  if (!row) throw apiError(404, 'Kode batch tidak ditemukan.', { code: 'QR_TARGET_NOT_FOUND' })
  assertLocationAccess(session, row.location_id)
  return {
    type, code: row.batch_code, title: row.product_name,
    subtitle: `${row.variant_name} · ${row.variant_sku}`,
    detail: `Batch ${row.batch_code} · ${row.location_name}${row.expiry_date ? ` · Exp ${row.expiry_date}` : ''}`,
  }
}

export async function getQrImage(session: SessionUser, type: QrTargetType, code: string) {
  const target = await resolveQrTarget(session, type, code)
  const dataUrl = await generateDataUrl(qrContent(target.type, target.code))
  return { ...target, dataUrl }
}

export async function generateQrLabels(
  session: SessionUser,
  items: Array<{ type: QrTargetType; code: string }>,
  audit: AuditContext,
) {
  const labels: QrLabel[] = []
  for (const item of items) {
    const target = await resolveQrTarget(session, item.type, item.code)
    labels.push({ ...target, dataUrl: await generateDataUrl(qrContent(target.type, target.code)) })
  }
  await writeAudit(getPool(), {
    userId: audit.userId,
    action: 'qr.labels',
    entityType: 'qr_label',
    newValues: { count: labels.length, items: labels.map((label) => ({ type: label.type, code: label.code })) },
    ipAddress: audit.ipAddress,
    userAgent: audit.userAgent,
  })
  return { items: labels }
}
