import { defineConfig } from 'vite'
import { bridge } from './server/http.ts'

export default defineConfig({
  server: { host: '127.0.0.1', cors: false },
  preview: { host: '127.0.0.1', cors: false },
  plugins: [{
    name: 'local-orca',
    configureServer(server) { server.middlewares.use(bridge()) },
    configurePreviewServer(server) { server.middlewares.use(bridge()) },
  }],
})
