/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Roboto', 'Inter', '"Segoe UI Variable"', 'system-ui', 'sans-serif'],
      },
      colors: {
        shell: {
          bg: 'var(--surface-app)',
          panel: 'var(--surface-panel)',
          elevated: 'var(--surface-elevated)',
          border: 'var(--border-subtle)',
          text: 'var(--text-primary)',
          muted: 'var(--text-secondary)',
          accent: 'var(--accent-primary)',
        },
      },
    },
  },
  plugins: [],
};
