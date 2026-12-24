import type { Config } from 'tailwindcss'

export default <Partial<Config>>{
  content: [
    './components/**/*.{vue,js,ts}',
    './layouts/**/*.vue',
    './pages/**/*.vue',
    './composables/**/*.{js,ts}',
    './plugins/**/*.{js,ts}',
    './utils/**/*.{js,ts}',
    './app.vue',
    './error.vue',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans Variable"', '"Plus Jakarta Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      colors: {
        brand: {
          50: '#eff9f6',
          100: '#d8f1e9',
          200: '#b4e2d5',
          300: '#83ccbb',
          400: '#4faf9f',
          500: '#339386',
          600: '#25766d',
          700: '#1f5f59',
          800: '#1c4c48',
          900: '#193f3c',
          950: '#0a2423',
        },
        accent: {
          50: '#fff9eb',
          100: '#ffefc6',
          200: '#ffdc88',
          300: '#ffc34a',
          400: '#fbaa20',
          500: '#f0880a',
          600: '#d46405',
          700: '#b04408',
          800: '#8f350d',
          900: '#752c0e',
        },
        canvas: '#f4f6f5',
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 42, 46, 0.04), 0 10px 30px -18px rgba(15, 42, 46, 0.18)',
        lift: '0 18px 45px -18px rgba(15, 42, 46, 0.35)',
        sidebar: '10px 0 40px -24px rgba(5, 20, 20, 0.6)',
      },
      keyframes: {
        'toast-in': {
          from: { opacity: '0', transform: 'translateY(-8px) scale(0.98)' },
          to: { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
      },
      animation: {
        'toast-in': 'toast-in 180ms ease-out',
      },
    },
  },
}
