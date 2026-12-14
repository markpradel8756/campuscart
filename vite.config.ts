import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

const SERVER_ENV_KEYS = [
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_FROM',
  'SMTP_FROM_NAME',
  'GMAIL_USER',
  'GMAIL_APP_PASSWORD',
  'RESET_SECRET',
] as const

function localResetApiPlugin(): Plugin {
  return {
    name: 'campuscart-local-reset-api',
    configureServer(server) {
      const managedKeys = new Set<string>()
      const syncEnv = () => {
        for (const key of managedKeys) delete process.env[key]
        managedKeys.clear()
        const env = loadEnv(server.config.mode, server.config.root, '')
        for (const key of SERVER_ENV_KEYS) {
          if (env[key] && !process.env[key]) {
            process.env[key] = env[key]
            managedKeys.add(key)
          }
        }
      }
      syncEnv()

      server.middlewares.use(async (req, res, next) => {
        const pathname = req.url?.split('?')[0]
        if (pathname === '/api/auth/send-reset-code' || pathname === '/api/auth/verify-reset-code') {
          try {
            syncEnv()
            const target = pathname === '/api/auth/send-reset-code'
              ? 'api/auth/send-reset-code.js'
              : 'api/auth/verify-reset-code.js'
            const moduleUrl = pathToFileURL(path.resolve(server.config.root, target)).href
            const mod = await import(/* @vite-ignore */ moduleUrl) as {
              default: (req: unknown, res: unknown) => Promise<void>
            }
            await mod.default(req, res)
          } catch (error) {
            console.error('Local API error:', error)
            res.statusCode = 500
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.end(JSON.stringify({ message: 'Local email verification handler failed. Check the terminal logs.' }))
          }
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
