import type { PoolClient } from 'pg'
import type { z } from 'zod'
import { writeAudit } from '../utils/audit'
import { getPool, withTransaction } from '../utils/db'
import { apiError, isUniqueViolation } from '../utils/http'
import type {
  categoryInputSchema, categoryListQuerySchema, productInputSchema, productListQuerySchema, unitInputSchema, unitListQuerySchema,
} from '../utils/validators'

type CategoryInput = z.infer<typeof categoryInputSchema>
type CategoryListQuery = z.infer<typeof categoryListQuerySchema>
type UnitInput = z.infer<typeof unitInputSchema>
type UnitListQuery = z.infer<typeof unitListQuerySchema>
type ProductInput = z.infer<typeof productInputSchema>
type ProductListQuery = z.infer<typeof productListQuerySchema>

interface AuditContext {
  userId: string
  ipAddress: string | null
  userAgent: string | null
}

export interface Paginated<T> {
  items: T[]
  meta: { page: number; pageSize: number; total: number; totalPages: number }
}

function paginationMeta(page: number, pageSize: number, total: number) {
  return { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) }
}

function rethrowCategoryError(error: unknown): never {
  if (isUniqueViolation(error, 'product_categories_code_idx')) {
    throw apiError(409, 'Kode kategori sudah digunakan.', { fields: { code: 'Kode kategori sudah digunakan.' } })
  }
  throw error
}

function rethrowUnitError(error: unknown): never {
  if (isUniqueViolation(error, 'units_code_idx')) {
    throw apiError(409, 'Kode satuan sudah digunakan.', { fields: { code: 'Kode satuan sudah digunakan.' } })
  }
  throw error
}

function rethrowProductError(error: unknown): never {
  if (isUniqueViolation(error, 'products_sku_idx')) {
    throw apiError(409, 'SKU produk sudah digunakan.', { fields: { sku: 'SKU produk sudah digunakan.' } })
  }
  if (isUniqueViolation(error, 'product_variants_sku_idx')) {
    throw apiError(409, 'Salah satu SKU varian sudah digunakan.', { fields: { variants: 'SKU varian sudah digunakan produk lain.' } })
  }
  if (isUniqueViolation(error, 'product_variants_product_name_idx')) {
    throw apiError(409, 'Nama varian tidak boleh duplikat dalam satu produk.', { fields: { variants: 'Nama varian duplikat.' } })
  }
  throw error
}

// ===========================================================================
// Kategori
// ===========================================================================
export async function listCategories(query: CategoryListQuery): Promise<Paginated<Record<string, unknown>>> {
  const pool = getPool()
  const conditions: string[] = []
  const params: unknown[] = []
  if (query.q) {
    params.push(`%${query.q}%`)
    conditions.push(`(c.name ILIKE $${params.length} OR c.code ILIKE $${params.length})`)
  }
  if (query.status) {
    params.push(query.status === 'active')
    conditions.push(`c.is_active = $${params.length}`)
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

  const countResult = await pool.query<{ total: number }>(`SELECT count(*)::int AS total FROM product_categories c ${where}`, params)
  const total = countResult.rows[0]?.total ?? 0

  const listParams = [...params, query.pageSize, (query.page - 1) * query.pageSize]
  const result = await pool.query(
    `SELECT c.id, c.code, c.name, c.description, c.is_active, c.created_at, c.updated_at,
            (SELECT count(*)::int FROM products p WHERE p.category_id = c.id) AS product_count
     FROM product_categories c
     ${where}
     ORDER BY c.is_active DESC, c.name ASC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    listParams,
  )
  return { items: result.rows, meta: paginationMeta(query.page, query.pageSize, total) }
}

export async function createCategory(input: CategoryInput, audit: AuditContext) {
  try {
    return await withTransaction(async (client) => {
      const result = await client.query(
        `INSERT INTO product_categories (code, name, description, is_active)
         VALUES ($1, $2, $3, $4)
         RETURNING id, code, name, description, is_active, created_at, updated_at`,
        [input.code, input.name, input.description, input.is_active],
      )
      const category = result.rows[0]
      await writeAudit(client, {
        userId: audit.userId, action: 'category.create', entityType: 'product_category', entityId: category.id,
        newValues: input, ipAddress: audit.ipAddress, userAgent: audit.userAgent,
      })
      return category
    })
  } catch (error) {
    rethrowCategoryError(error)
  }
}

async function assertCategoryNotInUse(client: PoolClient, id: string) {
  const usage = await client.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM products WHERE category_id = $1 AND status = 'active'`,
    [id],
  )
  if ((usage.rows[0]?.total ?? 0) > 0) {
    throw apiError(409, 'Kategori masih digunakan oleh produk aktif dan tidak dapat dinonaktifkan.', {
      fields: { is_active: 'Masih digunakan produk aktif.' },
    })
  }
}

export async function updateCategory(id: string, input: CategoryInput, audit: AuditContext) {
  try {
    return await withTransaction(async (client) => {
      const existingResult = await client.query('SELECT * FROM product_categories WHERE id = $1 FOR UPDATE', [id])
      const existing = existingResult.rows[0]
      if (!existing) throw apiError(404, 'Kategori tidak ditemukan.')
      if (existing.is_active && !input.is_active) await assertCategoryNotInUse(client, id)

      const result = await client.query(
        `UPDATE product_categories
         SET code = $2, name = $3, description = $4, is_active = $5, updated_at = now()
         WHERE id = $1
         RETURNING id, code, name, description, is_active, created_at, updated_at`,
        [id, input.code, input.name, input.description, input.is_active],
      )
      const category = result.rows[0]
      await writeAudit(client, {
        userId: audit.userId, action: 'category.update', entityType: 'product_category', entityId: id,
        oldValues: existing, newValues: input, ipAddress: audit.ipAddress, userAgent: audit.userAgent,
      })
      return category
    })
  } catch (error) {
    rethrowCategoryError(error)
  }
}

export async function deactivateCategory(id: string, audit: AuditContext) {
  return updateCategory(id, await getCategoryForDeactivate(id), audit)
}

async function getCategoryForDeactivate(id: string): Promise<CategoryInput> {
  const result = await getPool().query('SELECT code, name, description, is_active FROM product_categories WHERE id = $1', [id])
  const row = result.rows[0]
  if (!row) throw apiError(404, 'Kategori tidak ditemukan.')
  return { code: row.code, name: row.name, description: row.description, is_active: false }
}

// ===========================================================================
// Satuan
// ===========================================================================
export async function listUnits(query: UnitListQuery): Promise<Paginated<Record<string, unknown>>> {
  const pool = getPool()
  const conditions: string[] = []
  const params: unknown[] = []
  if (query.q) {
    params.push(`%${query.q}%`)
    conditions.push(`(u.name ILIKE $${params.length} OR u.code ILIKE $${params.length} OR u.symbol ILIKE $${params.length})`)
  }
  if (query.status) {
    params.push(query.status === 'active')
    conditions.push(`u.is_active = $${params.length}`)
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

  const countResult = await pool.query<{ total: number }>(`SELECT count(*)::int AS total FROM units u ${where}`, params)
  const total = countResult.rows[0]?.total ?? 0
  const result = await pool.query(
    `SELECT u.id, u.code, u.name, u.symbol, u.is_active, u.created_at, u.updated_at,
            (SELECT count(*)::int FROM products p WHERE p.unit_id = u.id) AS product_count
     FROM units u
     ${where}
     ORDER BY u.is_active DESC, u.name ASC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.pageSize, (query.page - 1) * query.pageSize],
  )
  return { items: result.rows, meta: paginationMeta(query.page, query.pageSize, total) }
}

export async function createUnit(input: UnitInput, audit: AuditContext) {
  try {
    return await withTransaction(async (client) => {
      const result = await client.query(
        `INSERT INTO units (code, name, symbol, is_active) VALUES ($1, $2, $3, $4)
         RETURNING id, code, name, symbol, is_active, created_at, updated_at`,
        [input.code, input.name, input.symbol, input.is_active],
      )
      const unit = result.rows[0]
      await writeAudit(client, {
        userId: audit.userId, action: 'unit.create', entityType: 'unit', entityId: unit.id,
        newValues: input, ipAddress: audit.ipAddress, userAgent: audit.userAgent,
      })
      return unit
    })
  } catch (error) {
    rethrowUnitError(error)
  }
}

async function assertUnitNotInUse(client: PoolClient, id: string) {
  const usage = await client.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM products WHERE unit_id = $1 AND status = 'active'`,
    [id],
  )
  if ((usage.rows[0]?.total ?? 0) > 0) {
    throw apiError(409, 'Satuan masih digunakan oleh produk aktif dan tidak dapat dinonaktifkan.', {
      fields: { is_active: 'Masih digunakan produk aktif.' },
    })
  }
}

export async function updateUnit(id: string, input: UnitInput, audit: AuditContext) {
  try {
    return await withTransaction(async (client) => {
      const existingResult = await client.query('SELECT * FROM units WHERE id = $1 FOR UPDATE', [id])
      const existing = existingResult.rows[0]
      if (!existing) throw apiError(404, 'Satuan tidak ditemukan.')
      if (existing.is_active && !input.is_active) await assertUnitNotInUse(client, id)

      const result = await client.query(
        `UPDATE units SET code = $2, name = $3, symbol = $4, is_active = $5, updated_at = now()
         WHERE id = $1
         RETURNING id, code, name, symbol, is_active, created_at, updated_at`,
        [id, input.code, input.name, input.symbol, input.is_active],
      )
      const unit = result.rows[0]
      await writeAudit(client, {
        userId: audit.userId, action: 'unit.update', entityType: 'unit', entityId: id,
        oldValues: existing, newValues: input, ipAddress: audit.ipAddress, userAgent: audit.userAgent,
      })
      return unit
    })
  } catch (error) {
    rethrowUnitError(error)
  }
}

export async function deactivateUnit(id: string, audit: AuditContext) {
  const result = await getPool().query('SELECT code, name, symbol FROM units WHERE id = $1', [id])
  const row = result.rows[0]
  if (!row) throw apiError(404, 'Satuan tidak ditemukan.')
  return updateUnit(id, { code: row.code, name: row.name, symbol: row.symbol, is_active: false }, audit)
}

// ===========================================================================
// Produk
// ===========================================================================
const PRODUCT_SELECT = `
  SELECT p.id, p.sku, p.name, p.description, p.is_serialized, p.is_batch_tracked, p.status,
         p.created_at, p.updated_at,
         c.id AS category_id, c.code AS category_code, c.name AS category_name, c.is_active AS category_active,
         u.id AS unit_id, u.code AS unit_code, u.name AS unit_name, u.symbol AS unit_symbol, u.is_active AS unit_active,
         EXISTS (
           SELECT 1 FROM inventory_batches b JOIN product_variants bv ON bv.id = b.variant_id
           WHERE bv.product_id = p.id
         ) AS has_stock_history,
         EXISTS (
           SELECT 1 FROM inventory_stocks s JOIN product_variants sv ON sv.id = s.variant_id
           WHERE sv.product_id = p.id AND (s.qty_on_hand > 0 OR s.qty_reserved > 0)
         ) AS has_stock,
         COALESCE(
           json_agg(
             json_build_object(
               'id', v.id, 'sku', v.sku, 'name', v.name, 'attributes', v.attributes,
               'cost_price', v.cost_price, 'selling_price', v.selling_price, 'is_active', v.is_active
             ) ORDER BY v.is_active DESC, v.name ASC
           ) FILTER (WHERE v.id IS NOT NULL),
           '[]'::json
         ) AS variants
  FROM products p
  JOIN product_categories c ON c.id = p.category_id
  JOIN units u ON u.id = p.unit_id
  LEFT JOIN product_variants v ON v.product_id = p.id
`

function buildProductFilters(query: Pick<ProductListQuery, 'q' | 'category_id' | 'status'>) {
  const conditions: string[] = []
  const params: unknown[] = []
  if (query.q) {
    params.push(`%${query.q}%`)
    conditions.push(`(
      p.name ILIKE $${params.length} OR p.sku ILIKE $${params.length}
      OR EXISTS (
        SELECT 1 FROM product_variants sv
        WHERE sv.product_id = p.id AND (sv.name ILIKE $${params.length} OR sv.sku ILIKE $${params.length})
      )
    )`)
  }
  if (query.category_id) {
    params.push(query.category_id)
    conditions.push(`p.category_id = $${params.length}`)
  }
  if (query.status) {
    params.push(query.status)
    conditions.push(`p.status = $${params.length}`)
  }
  return { where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params }
}

export async function listProducts(query: ProductListQuery): Promise<Paginated<Record<string, unknown>>> {
  const pool = getPool()
  const { where, params } = buildProductFilters(query)
  const countResult = await pool.query<{ total: number }>(`SELECT count(*)::int AS total FROM products p ${where}`, params)
  const total = countResult.rows[0]?.total ?? 0
  const result = await pool.query(
    `${PRODUCT_SELECT}
     ${where}
     GROUP BY p.id, c.id, u.id
     ORDER BY
       CASE p.status WHEN 'active' THEN 0 WHEN 'inactive' THEN 1 ELSE 2 END,
       p.updated_at DESC, p.name ASC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.pageSize, (query.page - 1) * query.pageSize],
  )
  return { items: result.rows, meta: paginationMeta(query.page, query.pageSize, total) }
}

export async function getProductById(id: string) {
  const result = await getPool().query(
    `${PRODUCT_SELECT} WHERE p.id = $1 GROUP BY p.id, c.id, u.id`,
    [id],
  )
  const product = result.rows[0]
  if (!product) throw apiError(404, 'Produk tidak ditemukan.')
  return product
}

async function assertCatalogReferences(client: PoolClient, categoryId: string, unitId: string) {
  const category = await client.query('SELECT id FROM product_categories WHERE id = $1 AND is_active = true', [categoryId])
  if (category.rowCount === 0) {
    throw apiError(422, 'Kategori tidak ditemukan atau sudah nonaktif.', { fields: { category_id: 'Pilih kategori yang aktif.' } })
  }
  const unit = await client.query('SELECT id FROM units WHERE id = $1 AND is_active = true', [unitId])
  if (unit.rowCount === 0) {
    throw apiError(422, 'Satuan tidak ditemukan atau sudah nonaktif.', { fields: { unit_id: 'Pilih satuan yang aktif.' } })
  }
}

async function insertVariant(client: PoolClient, productId: string, variant: ProductInput['variants'][number]) {
  await client.query(
    `INSERT INTO product_variants (product_id, sku, name, attributes, cost_price, selling_price, is_active)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)`,
    [productId, variant.sku, variant.name, JSON.stringify(variant.attributes ?? {}), variant.cost_price, variant.selling_price, variant.is_active],
  )
}

/**
 * Penjaga integritas persediaan pada katalog:
 * - pengaturan serial/batch terkunci bila produk sudah memiliki riwayat stok;
 * - varian yang masih memiliki stok tidak boleh dinonaktifkan/dihapus dari formulir;
 * - produk yang masih memiliki stok tidak boleh dinonaktifkan.
 */
async function assertStockGuards(
  client: PoolClient,
  id: string,
  existing: Record<string, unknown>,
  input: ProductInput,
  existingVariantIds: Set<string>,
) {
  const flagFields: Record<string, string> = {}
  if (Boolean(existing.is_serialized) !== input.is_serialized) {
    flagFields.is_serialized = 'Tidak dapat diubah karena produk sudah memiliki riwayat persediaan.'
  }
  if (Boolean(existing.is_batch_tracked) !== input.is_batch_tracked) {
    flagFields.is_batch_tracked = 'Tidak dapat diubah karena produk sudah memiliki riwayat persediaan.'
  }
  if (Object.keys(flagFields).length > 0) {
    const history = await client.query<{ total: number }>(
      `SELECT count(*)::int AS total
       FROM inventory_batches b JOIN product_variants v ON v.id = b.variant_id
       WHERE v.product_id = $1`,
      [id],
    )
    if ((history.rows[0]?.total ?? 0) > 0) {
      throw apiError(409, 'Pengaturan serial/batch produk tidak dapat diubah karena sudah ada riwayat persediaan.', {
        code: 'STOCK_HISTORY_LOCK', fields: flagFields,
      })
    }
  }

  const deactivatedIds: string[] = []
  const keptIds = new Set<string>()
  for (const variant of input.variants) {
    if (variant.id) {
      keptIds.add(variant.id)
      if (!variant.is_active) deactivatedIds.push(variant.id)
    }
  }
  for (const existingId of existingVariantIds) {
    if (!keptIds.has(existingId) && !deactivatedIds.includes(existingId)) deactivatedIds.push(existingId)
  }
  if (deactivatedIds.length > 0) {
    const stocked = await client.query<{ name: string; sku: string }>(
      `SELECT v.name, v.sku
       FROM inventory_stocks s JOIN product_variants v ON v.id = s.variant_id
       WHERE s.variant_id = ANY($1::uuid[]) AND (s.qty_on_hand > 0 OR s.qty_reserved > 0)
       GROUP BY v.id, v.name, v.sku
       ORDER BY v.name`,
      [deactivatedIds],
    )
    if (stocked.rows.length > 0) {
      const names = stocked.rows.map((row) => `${row.name} (${row.sku})`).join(', ')
      throw apiError(409, `Varian yang masih memiliki stok tidak dapat dinonaktifkan: ${names}.`, {
        code: 'VARIANT_HAS_STOCK', fields: { variants: `Masih memiliki stok: ${names}.` },
      })
    }
  }

  if (input.status === 'inactive' && existing.status !== 'inactive') {
    const stock = await client.query<{ total: number }>(
      `SELECT COALESCE(sum(s.qty_on_hand), 0)::int AS total
       FROM inventory_stocks s JOIN product_variants v ON v.id = s.variant_id
       WHERE v.product_id = $1`,
      [id],
    )
    if ((stock.rows[0]?.total ?? 0) > 0) {
      throw apiError(409, 'Produk yang masih memiliki stok tidak dapat dinonaktifkan. Pindahkan atau habiskan stok terlebih dahulu.', {
        code: 'PRODUCT_HAS_STOCK', fields: { status: 'Masih ada stok di lokasi.' },
      })
    }
  }
}

export async function createProduct(input: ProductInput, audit: AuditContext) {
  try {
    const productId = await withTransaction(async (client) => {
      await assertCatalogReferences(client, input.category_id, input.unit_id)
      const productResult = await client.query<{ id: string }>(
        `INSERT INTO products (category_id, unit_id, sku, name, description, is_serialized, is_batch_tracked, status, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
         RETURNING id`,
        [input.category_id, input.unit_id, input.sku, input.name, input.description, input.is_serialized, input.is_batch_tracked, input.status, audit.userId],
      )
      const id = productResult.rows[0]!.id
      for (const variant of input.variants) {
        await insertVariant(client, id, variant)
      }
      await writeAudit(client, {
        userId: audit.userId, action: 'product.create', entityType: 'product', entityId: id,
        newValues: input, ipAddress: audit.ipAddress, userAgent: audit.userAgent,
      })
      return id
    })
    return await getProductById(productId)
  } catch (error) {
    rethrowProductError(error)
  }
}

export async function updateProduct(id: string, input: ProductInput, audit: AuditContext) {
  try {
    await withTransaction(async (client) => {
      const existingResult = await client.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [id])
      const existing = existingResult.rows[0]
      if (!existing) throw apiError(404, 'Produk tidak ditemukan.')

      await assertCatalogReferences(client, input.category_id, input.unit_id)
      const existingVariantsResult = await client.query<{ id: string; sku: string; name: string; is_active: boolean }>(
        'SELECT id, sku, name, is_active FROM product_variants WHERE product_id = $1 FOR UPDATE',
        [id],
      )
      const existingVariantIds = new Set(existingVariantsResult.rows.map((variant) => variant.id))
      await assertStockGuards(client, id, existing, input, existingVariantIds)

      await client.query(
        `UPDATE products
         SET category_id = $2, unit_id = $3, sku = $4, name = $5, description = $6,
             is_serialized = $7, is_batch_tracked = $8, status = $9, updated_by = $10, updated_at = now()
         WHERE id = $1`,
        [id, input.category_id, input.unit_id, input.sku, input.name, input.description, input.is_serialized, input.is_batch_tracked, input.status, audit.userId],
      )

      const keptIds = new Set<string>()

      for (const variant of input.variants) {
        if (variant.id) {
          if (keptIds.has(variant.id)) {
            throw apiError(422, 'Varian yang sama dikirim lebih dari sekali.', { fields: { variants: 'Varian duplikat.' } })
          }
          if (!existingVariantIds.has(variant.id)) {
            throw apiError(422, 'Varian tidak ditemukan pada produk ini.', { fields: { variants: 'Varian tidak valid.' } })
          }
          await client.query(
            `UPDATE product_variants
             SET sku = $2, name = $3, attributes = $4::jsonb, cost_price = $5, selling_price = $6,
                 is_active = $7, updated_at = now()
             WHERE id = $1 AND product_id = $8`,
            [variant.id, variant.sku, variant.name, JSON.stringify(variant.attributes ?? {}), variant.cost_price, variant.selling_price, variant.is_active, id],
          )
          keptIds.add(variant.id)
        } else {
          await insertVariant(client, id, variant)
        }
      }

      // Varian lama yang dihapus dari formulir dinonaktifkan, bukan dihapus, agar relasi data terjaga.
      const removedIds = [...existingVariantIds].filter((variantId) => !keptIds.has(variantId))
      if (removedIds.length > 0) {
        await client.query(
          'UPDATE product_variants SET is_active = false, updated_at = now() WHERE product_id = $1 AND id = ANY($2::uuid[])',
          [id, removedIds],
        )
      }

      const activeCount = await client.query<{ total: number }>(
        'SELECT count(*)::int AS total FROM product_variants WHERE product_id = $1 AND is_active = true',
        [id],
      )
      if ((activeCount.rows[0]?.total ?? 0) === 0) {
        throw apiError(422, 'Minimal satu varian produk harus aktif.', { fields: { variants: 'Aktifkan minimal satu varian.' } })
      }

      await writeAudit(client, {
        userId: audit.userId, action: 'product.update', entityType: 'product', entityId: id,
        oldValues: existing, newValues: input, ipAddress: audit.ipAddress, userAgent: audit.userAgent,
      })
    })
    return await getProductById(id)
  } catch (error) {
    rethrowProductError(error)
  }
}

/** Menonaktifkan produk (soft delete) tanpa menghapus riwayat. */
export async function deactivateProduct(id: string, audit: AuditContext) {
  await withTransaction(async (client) => {
    const existingResult = await client.query('SELECT id, status FROM products WHERE id = $1 FOR UPDATE', [id])
    const existing = existingResult.rows[0]
    if (!existing) throw apiError(404, 'Produk tidak ditemukan.')
    if (existing.status === 'inactive') return
    const stock = await client.query<{ total: number }>(
      `SELECT COALESCE(sum(s.qty_on_hand), 0)::int AS total
       FROM inventory_stocks s JOIN product_variants v ON v.id = s.variant_id
       WHERE v.product_id = $1`,
      [id],
    )
    if ((stock.rows[0]?.total ?? 0) > 0) {
      throw apiError(409, 'Produk yang masih memiliki stok tidak dapat dinonaktifkan. Pindahkan atau habiskan stok terlebih dahulu.', {
        code: 'PRODUCT_HAS_STOCK', fields: { status: 'Masih ada stok di lokasi.' },
      })
    }
    await client.query(
      `UPDATE products SET status = 'inactive', updated_by = $2, updated_at = now() WHERE id = $1`,
      [id, audit.userId],
    )
    await writeAudit(client, {
      userId: audit.userId, action: 'product.deactivate', entityType: 'product', entityId: id,
      oldValues: { status: existing.status }, newValues: { status: 'inactive' },
      ipAddress: audit.ipAddress, userAgent: audit.userAgent,
    })
  })
  return await getProductById(id)
}
