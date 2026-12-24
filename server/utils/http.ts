import { createError, getQuery, getRouterParam, readBody, type H3Event } from 'h3'
import type { ZodTypeAny, z } from 'zod'

export interface ApiErrorData {
  code: string
  message: string
  fields?: Record<string, string>
}

/** Membuat error API dengan bentuk respons yang konsisten. */
export function apiError(statusCode: number, message: string, options?: { code?: string; fields?: Record<string, string> }) {
  return createError({
    statusCode,
    statusMessage: message,
    data: {
      code: options?.code ?? defaultCode(statusCode),
      message,
      ...(options?.fields ? { fields: options.fields } : {}),
    } satisfies ApiErrorData,
  })
}

function defaultCode(statusCode: number) {
  switch (statusCode) {
    case 400: return 'BAD_REQUEST'
    case 401: return 'UNAUTHENTICATED'
    case 403: return 'FORBIDDEN'
    case 404: return 'NOT_FOUND'
    case 409: return 'CONFLICT'
    case 422: return 'VALIDATION_ERROR'
    case 423: return 'LOCKED'
    case 429: return 'TOO_MANY_REQUESTS'
    default: return 'INTERNAL_ERROR'
  }
}

function validationFields(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_form'
    if (!fields[key]) fields[key] = issue.message
  }
  return fields
}

/** Validasi body JSON. Melempar error 422 dengan detail field. */
export async function parseBody<T extends ZodTypeAny>(event: H3Event, schema: T): Promise<z.infer<T>> {
  const raw = await readBody(event).catch(() => ({}))
  const result = schema.safeParse(raw ?? {})
  if (!result.success) {
    throw apiError(422, 'Data yang dikirim tidak valid. Periksa kembali isian Anda.', {
      code: 'VALIDATION_ERROR',
      fields: validationFields(result.error),
    })
  }
  return result.data
}

/** Validasi query string. */
export function parseQuery<T extends ZodTypeAny>(event: H3Event, schema: T): z.infer<T> {
  const result = schema.safeParse(getQuery(event))
  if (!result.success) {
    throw apiError(422, 'Parameter permintaan tidak valid.', {
      code: 'VALIDATION_ERROR',
      fields: validationFields(result.error),
    })
  }
  return result.data
}

export function getUuidParam(event: H3Event, name = 'id', notFoundMessage = 'Data tidak ditemukan.'): string {
  const value = getRouterParam(event, name)
  if (!value || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw apiError(404, notFoundMessage)
  }
  return value
}

export function requestMeta(event: H3Event) {
  const ipAddress = event.node.req.socket?.remoteAddress ?? null
  return {
    ip: ipAddress,
    ipAddress,
    userAgent: (event.node.req.headers['user-agent'] ?? '').slice(0, 500) || null,
  }
}

export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  const pgError = error as { code?: string; constraint?: string } | null
  if (!pgError || pgError.code !== '23505') return false
  return constraint ? pgError.constraint === constraint : true
}
