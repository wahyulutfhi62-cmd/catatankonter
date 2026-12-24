export default defineNuxtConfig({
  compatibilityDate: '2025-06-01',
  devtools: { enabled: true },
  modules: ['@nuxtjs/tailwindcss'],
  css: ['~/assets/css/main.css'],
  app: {
    head: {
      htmlAttrs: { lang: 'id' },
      title: 'Lokasi — Inventory & Penjualan',
      meta: [
        { name: 'description', content: 'Sistem inventory dan penjualan multi-lokasi.' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'theme-color', content: '#0f2a2e' },
      ],
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    },
  },
  runtimeConfig: {
    databaseUrl: process.env.DATABASE_URL,
    authSecret: process.env.AUTH_SECRET,
    sessionTtlHours: process.env.SESSION_TTL_HOURS || '8',
    public: { appName: 'Lokasi — Inventory & Penjualan' },
  },
  typescript: { strict: true, typeCheck: true },
})
