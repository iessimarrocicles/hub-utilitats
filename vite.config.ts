/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  // Rutes relatives: funciona igual en local i a GitHub Pages (/<repo>/).
  base: './',
  plugins: [react(), tailwindcss()],
  // workspace/ (vídeos, perfil del navegador), l'entorn de Python i HyperFrames no formen part de la web.
  // Vigilar-los recarregava la web, gasta recursos i, en Windows, bloqueja les carpetes i impedeix esborrar-les.
  server: { watch: { ignored: ['**/workspace/**', '**/.venv/**', '**/hyperframes/**'] } },
  test: { environment: 'jsdom' },
})
