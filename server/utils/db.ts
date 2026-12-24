import { Pool, type PoolClient, type PoolConfig } from 'pg'

let pool: Pool | undefined

export function resolvePoolSsl(connectionString: string): PoolConfig['ssl'] {
  const isLocal = /@(localhost|127\.0\.0\.1|\[::1\])([:/?]|$)/i.test(connectionString)
  if (isLocal && !/[?&]sslmode=(require|verify-ca|verify-full)/i.test(connectionString)) return undefined
  if (/[?&]sslmode=disable/i.test(connectionString)) return undefined
  if (/\.supabase\.(co|com)([:/?]|$)/i.test(connectionString) || /[?&]sslmode=(require|prefer|no-verify)/i.test(connectionString)) {
    return { rejectUnauthorized: false }
  }
  return undefined
}

export function getPool() {
  const config = useRuntimeConfig()
  if (!config.databaseUrl) throw new Error('DATABASE_URL belum dikonfigurasi')
  if (!pool) {
    pool = new Pool({
      connectionString: config.databaseUrl,
      ssl: resolvePoolSsl(config.databaseUrl),
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      application_name: 'lokasi-inventory',
    })
    pool.on('error', (error) => {
      console.error('[db] Koneksi idle bermasalah:', error.message)
    })
  }
  return pool
}

/** Menjalankan fungsi di dalam satu transaksi database. Rollback otomatis bila gagal. */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}
