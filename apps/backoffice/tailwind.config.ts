import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: '#6c63ff',
          hover:   '#5a52e0',
          muted:   'rgba(108,99,255,0.15)',
        },
      },
      // Type scale from design-system/tokens.json. 11px is the floor.
      fontSize: {
        micro:        ['11px', { lineHeight: '14px' }],
        meta:         ['12px', { lineHeight: '16px' }],
        small:        ['13px', { lineHeight: '18px' }],
        body:         ['14px', { lineHeight: '20px' }],
        'body-lg':    ['16px', { lineHeight: '24px' }],
        h2:           ['20px', { lineHeight: '28px' }],
        h1:           ['24px', { lineHeight: '32px' }],
        kpi:          ['28px', { lineHeight: '32px' }],
        display:      ['32px', { lineHeight: '40px' }],
        'display-xl': ['40px', { lineHeight: '48px' }],
      },
      fontFamily: {
        sans: ['Geist', 'Helvetica Neue', 'Arial', 'sans-serif'],
        mono: ['Geist', 'Helvetica Neue', 'Arial', 'sans-serif'],
      },
    },
  },
  plugins: [],
} satisfies Config;
