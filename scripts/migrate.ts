import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import pg from 'pg'
import 'dotenv/config'

const useTestDatabase = process.argv.includes('--test')
const connectionString = useTestDatabase ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL
if (!connectionString) {
  throw new Error(useTestDatabase ? 'TEST_DATABASE_URL belum dikonfigurasi' : 'DATABASE_URL belum dikonfigurasi')
}

const useSsl = !/@(localhost|127\.0\.0\.1|\[::1\])([:/?]|$)/i.test(connectionString) && !/[?&]sslmode=disable/i.test(connectionString)
const pool = new pg.Pool({ connectionString, ssl: useSsl ? { rejectUnauthorized: false } : undefined, max: 2 })
const LOCK_KEY = 'lokasi_inventory_migrations'

try {
  const client = await pool.connect()
  try {
    // Cegah dua proses migration berjalan bersamaan.
    await client.query('SELECT pg_advisory_lock(hashtext($1))', [LOCK_KEY])
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')

    const directory = resolve(process.cwd(), 'database/migrations')
    const files = (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort()
    let applied = 0

    for (const name of files) {
      const existing = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [name])
      if (existing.rowCount) continue
      const sql = await readFile(resolve(directory, name), 'utf8')
      try {
        await client.query('BEGIN')
        await client.query(sql)
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name])
        await client.query('COMMIT')
        applied += 1
        console.info(`Applied ${name}`)
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    }

    console.info(applied === 0 ? 'Tidak ada migration baru.' : `Selesai: ${applied} migration diterapkan${useTestDatabase ? ' (test DB)' : ''}.`)
  } finally {
    await client.query('SELECT pg_advisory_unlock(hashtext($1))', [LOCK_KEY]).catch(() => undefined)
    client.release()
  }
} finally {
  await pool.end()
}
