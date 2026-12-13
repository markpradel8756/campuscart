import { defineConfig, loadEnv, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

function localResetApiPlugin(): Plugin {
  return {
    name: 'campuscart-local-reset-api',
    configureServer(server) {
      const env = loadEnv(server.config.mode, server.config.root, '')
      for (const key of ['SMTP_USER', 'SMTP_PASS', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_FROM', 'SMTP_FROM_NAME', 'GMAIL_USER', 'GMAIL_APP_PASSWORD', 'RESET_SECRET']) {
        if (env[key] && !process.env[key]) process.env[key] = env[key]
      }
      server.middlewares.use(async (req, res, next) => {
        const pathname = req.url?.split('?')[0]
        if (pathname === '/api/auth/send-reset-code' || pathname === '/api/auth/verify-reset-code') {
          const target = pathname === '/api/auth/send-reset-code'
            ? './api/auth/send-reset-code.js'
            : './api/auth/verify-reset-code.js'
          const mod = await import(new URL(target, import.meta.url).href) as {
            default: (req: unknown, res: unknown) => Promise<void>
          }
          await mod.default(req, res)
          return
        }
        next()
      })
    },
  }
}

export default defineConfig({
  plugins: [vue(), tailwindcss(), localResetApiPlugin()],
})
