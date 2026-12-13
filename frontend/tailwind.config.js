/** @type {import('tailwindcss').Config} */
const v = (n) => `rgb(var(--${n}) / <alpha-value>)`
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        bg: v('bg'), panel: v('panel'), subtle: v('subtle'), line: v('line'), line2: v('line2'),
        fg: v('fg'), muted: v('muted'), faint: v('faint'),
        accent: v('accent'), 'accent-fg': v('accent-fg'), 'accent-soft': v('accent-soft'),
        mem: v('mem'), mem2: v('mem2'), 'mem-soft': v('mem-soft'),
        ok: v('ok'), warn: v('warn'), bad: v('bad'),
      },
      fontFamily: {
        sans: ['Geist', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'],
        // "serif" is kept as the key existing pages use for headings; it now maps to the display face.
        serif: ['"Bricolage Grotesque"', 'Geist', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['"Bricolage Grotesque"', 'Geist', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"Geist Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      fontSize: { '2xs': ['11px', '16px'] },
      boxShadow: {
        card: '0 1px 0 0 rgb(255 255 255 / 0.03) inset, 0 10px 30px -18px rgb(0 0 0 / 0.45)',
        pop: '0 20px 50px -12px rgb(0 0 0 / 0.5), 0 2px 8px rgb(0 0 0 / 0.2)',
        'glow-mem': '0 0 0 1px rgb(var(--mem) / 0.35), 0 10px 40px -10px rgb(var(--mem) / 0.55)',
        'glow-ok': '0 0 0 1px rgb(var(--ok) / 0.35), 0 10px 36px -12px rgb(var(--ok) / 0.5)',
        'glow-accent': '0 0 0 1px rgb(var(--accent) / 0.4), 0 10px 32px -10px rgb(var(--accent) / 0.6)',
      },
      keyframes: { shimmer: { '100%': { transform: 'translateX(100%)' } } },
      animation: { shimmer: 'shimmer 1.4s infinite' },
    },
  },
  plugins: [],
}
