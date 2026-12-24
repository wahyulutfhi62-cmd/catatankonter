declare module '#app' {
  interface PageMeta {
    /** Permission yang dibutuhkan untuk membuka halaman. Semua permission harus dimiliki. */
    permissions?: string[]
    /** Judul halaman yang ditampilkan di top bar. */
    title?: string
  }
}

export {}
