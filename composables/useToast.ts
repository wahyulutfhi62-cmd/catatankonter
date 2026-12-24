export interface ToastItem {
  id: number
  type: 'success' | 'error' | 'info'
  title: string
  message?: string
}

let toastSequence = 0

export function useToast() {
  const toasts = useState<ToastItem[]>('app.toasts', () => [])

  function remove(id: number) {
    toasts.value = toasts.value.filter((toast) => toast.id !== id)
  }

  function push(type: ToastItem['type'], title: string, message?: string) {
    const id = Date.now() + ++toastSequence
    toasts.value = [...toasts.value, { id, type, title, message }]
    if (import.meta.client) {
      setTimeout(() => remove(id), type === 'error' ? 6500 : 4500)
    }
    return id
  }

  return {
    toasts,
    remove,
    success: (title: string, message?: string) => push('success', title, message),
    error: (title: string, message?: string) => push('error', title, message),
    info: (title: string, message?: string) => push('info', title, message),
  }
}
