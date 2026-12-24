import type { Pool, PoolClient } from 'pg'

export type Queryable = Pool | PoolClient

export interface AuditEntry {
  userId?: string | null
  action: string
  entityType: string
  entityId?: string | null
  oldValues?: unknown
  newValues?: unknown
  ipAddress?: string | null
  userAgent?: string | null
}

/** Menulis audit log. Bila diberi PoolClient, ikut transaksi bisnis yang sedang berjalan. */
export async function writeAudit(db: Queryable, entry: AuditEntry): Promise<void> {
  await db.query(
    `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, old_values, new_values, ip_address, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      entry.userId ?? null,
      entry.action,
      entry.entityType,
      entry.entityId ?? null,
      entry.oldValues === undefined ? null : JSON.stringify(entry.oldValues),
      entry.newValues === undefined ? null : JSON.stringify(entry.newValues),
      entry.ipAddress ?? null,
      entry.userAgent ?? null,
    ],
  )
}
