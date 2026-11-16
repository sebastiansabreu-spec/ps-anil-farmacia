/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        emerald: {
          50: '#f0f7f4',
          100: '#dceee4',
          200: '#badccb',
          300: '#8ec2a9',
          400: '#5ba281',
          500: '#1e7e56',
          600: '#116341', // Verde escuro hospitalar elegante
          700: '#0d4e33', // Verde mais escuro para hover e destaque
          800: '#0a3d28',
          900: '#06291b',
          950: '#03170f',
        },
      },
    },
  },
  plugins: [],
}


