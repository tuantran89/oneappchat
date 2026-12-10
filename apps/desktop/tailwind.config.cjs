/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./src/renderer/index.html', './src/renderer/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Segoe UI Variable"', '"Segoe UI"', 'Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        shell: {
          bg: 'rgb(var(--oc-bg) / <alpha-value>)',
          surface: 'rgb(var(--oc-surface) / <alpha-value>)',
          elevated: 'rgb(var(--oc-elevated) / <alpha-value>)',
          border: 'rgb(var(--oc-border) / <alpha-value>)',
          text: 'rgb(var(--oc-text) / <alpha-value>)',
          muted: 'rgb(var(--oc-muted) / <alpha-value>)',
          accent: 'rgb(var(--oc-accent) / <alpha-value>)',
        },
      },
    },
  },
  plugins: [],
};
