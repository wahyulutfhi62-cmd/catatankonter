import { getPool } from '../utils/db'
import { hasPermission, type SessionUser } from '../utils/rbac'
import { getDashboardInventory } from './inventory'

export async function getDashboard(session: SessionUser) {
  const pool = getPool()
  const canSeeUsers = hasPermission(session.permissions, 'users:read')
  const canSeeInventory = hasPermission(session.permissions, 'inventory:read')
  const locationIds = session.locations.map((location) => location.id)

  const [
    productCounts, categoryCount, unitCount, recentProducts, locationRows, auditCount,
    userCounts, roleSummary, inventory,
  ] = await Promise.all([
    pool.query<{ total: number; active: number; inactive: number; serialized: number }>(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE status = 'active')::int AS active,
              count(*) FILTER (WHERE status <> 'active')::int AS inactive,
              count(*) FILTER (WHERE is_serialized = true)::int AS serialized
       FROM products`,
    ),
    pool.query<{ total: number }>('SELECT count(*)::int AS total FROM product_categories WHERE is_active = true'),
    pool.query<{ total: number }>('SELECT count(*)::int AS total FROM units WHERE is_active = true'),
    pool.query(
      `SELECT p.id, p.name, p.sku, p.status, p.is_serialized, p.created_at, p.updated_at,
              c.name AS category_name,
              (SELECT count(*)::int FROM product_variants v WHERE v.product_id = p.id AND v.is_active = true) AS variant_count
       FROM products p JOIN product_categories c ON c.id = p.category_id
       ORDER BY p.updated_at DESC, p.name ASC
       LIMIT 6`,
    ),
    locationIds.length > 0
      ? pool.query(
          `SELECT l.id, l.code, l.name, l.type, l.address, l.phone, l.is_active,
                  (SELECT count(DISTINCT ur.user_id)::int
                   FROM user_roles ur JOIN users u ON u.id = ur.user_id
                   WHERE ur.location_id = l.id AND u.is_active = true) AS staff_count
           FROM locations l
           WHERE l.id = ANY($1::uuid[])
           ORDER BY CASE WHEN l.type = 'warehouse' THEN 0 ELSE 1 END, l.code ASC`,
          [locationIds],
        )
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
    hasPermission(session.permissions, 'audit:read')
      ? pool.query<{ total: number }>(`SELECT count(*)::int AS total FROM audit_logs WHERE created_at >= date_trunc('day', now())`)
      : Promise.resolve({ rows: [{ total: null as number | null }] }),
    canSeeUsers
      ? pool.query<{ total: number; active: number }>(
          `SELECT count(*)::int AS total, count(*) FILTER (WHERE is_active = true)::int AS active FROM users`,
        )
      : Promise.resolve({ rows: [{ total: null as number | null, active: null as number | null }] }),
    canSeeUsers
      ? pool.query<{ role_code: string; role_name: string; total: number }>(
          `SELECT r.code AS role_code, r.name AS role_name, count(DISTINCT u.id)::int AS total
           FROM roles r
           LEFT JOIN user_roles ur ON ur.role_id = r.id
           LEFT JOIN users u ON u.id = ur.user_id AND u.is_active = true
           GROUP BY r.id
           ORDER BY CASE r.code WHEN 'super_admin' THEN 0 WHEN 'warehouse_admin' THEN 1 WHEN 'supervisor' THEN 2 WHEN 'counter_staff' THEN 3 ELSE 9 END`,
        )
      : Promise.resolve({ rows: [] as { role_code: string; role_name: string; total: number }[] }),
    canSeeInventory ? getDashboardInventory(session) : Promise.resolve(null),
  ])

  return {
    stats: {
      productsTotal: productCounts.rows[0]?.total ?? 0,
      productsActive: productCounts.rows[0]?.active ?? 0,
      productsInactive: productCounts.rows[0]?.inactive ?? 0,
      productsSerialized: productCounts.rows[0]?.serialized ?? 0,
      categoriesActive: categoryCount.rows[0]?.total ?? 0,
      unitsActive: unitCount.rows[0]?.total ?? 0,
      usersTotal: userCounts.rows[0]?.total ?? null,
      usersActive: userCounts.rows[0]?.active ?? null,
      locationsTotal: locationRows.rows.length,
      warehouses: locationRows.rows.filter((location) => location.type === 'warehouse').length,
      counters: locationRows.rows.filter((location) => location.type === 'counter').length,
      auditToday: auditCount.rows[0]?.total ?? null,
    },
    locations: locationRows.rows,
    recentProducts: recentProducts.rows,
    roleSummary: roleSummary.rows,
    inventory,
    scope: {
      allLocations: session.allLocations,
      locationCount: session.locations.length,
    },
    generatedAt: new Date().toISOString(),
  }
}
