export interface ApiErrorInfo {
  message: string
  fields: Record<string, string>
  statusCode?: number
  code?: string
}

/** Menyeragamkan pembacaan error dari respons API Nitro/H3. */
export function extractApiError(error: unknown, fallback = 'Terjadi kesalahan. Silakan coba lagi.'): ApiErrorInfo {
  const err = error as {
    statusCode?: number
    statusMessage?: string
    data?: { message?: string; code?: string; fields?: Record<string, string>; data?: { message?: string; code?: string; fields?: Record<string, string> } }
  } | null
  const payload = err?.data?.data ?? err?.data
  return {
    message: payload?.message || err?.data?.message || err?.statusMessage || fallback,
    fields: payload?.fields ?? {},
    statusCode: err?.statusCode,
    code: payload?.code ?? err?.data?.code,
  }
}

export function useApi() {
  const request = <T>(url: string, options: Record<string, unknown> = {}) => $fetch<T>(url, options)

  return {
    get: <T>(url: string, query?: Record<string, unknown>) => request<T>(url, query ? { query } : {}),
    post: <T>(url: string, body: unknown) => request<T>(url, { method: 'POST', body }),
    put: <T>(url: string, body: unknown) => request<T>(url, { method: 'PUT', body }),
    remove: <T>(url: string) => request<T>(url, { method: 'DELETE' }),
  }
}
