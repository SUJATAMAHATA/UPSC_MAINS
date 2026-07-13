import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // Proxy API calls to JSON Server to avoid CORS issues
      '/progress': 'http://localhost:3000',
      '/currentAffairs': 'http://localhost:3000',
      '/answers': 'http://localhost:3000',
    }
  }
})
