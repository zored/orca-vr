import type { IncomingMessage, ServerResponse } from 'node:http'
import { createOrca, MissingTarget } from './orca.ts'

function reply(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

async function readTarget(req: IncomingMessage): Promise<string | undefined> {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > 512) return
  }
  try {
    const input = JSON.parse(body)
    if (typeof input?.id === 'string' && /^[A-Za-z0-9_-]{43}$/.test(input.id)) return input.id
  } catch (cause) {
    if (!(cause instanceof SyntaxError)) throw cause
  }
}

export function bridge(orca = createOrca()) {
  const sending = new Set<string>()
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = req.url?.split('?')[0]
    if (!path?.startsWith('/api/')) return next()
    const host = req.headers.host
    if (!host || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) ||
        (req.headers.origin !== undefined && req.headers.origin !== 'http://' + host)) {
      return reply(res, 403, { error: 'Только локальный запрос.' })
    }
    try {
      if (path === '/api/scene' && req.method === 'GET') return reply(res, 200, await orca.scene())
      if (path !== '/api/continue') return reply(res, 404, { error: 'Маршрут не найден.' })
      if (req.method !== 'POST') return reply(res, 405, { error: 'Нужен POST.' })
      if (!req.headers.origin || req.headers['content-type']?.split(';')[0] !== 'application/json') {
        return reply(res, 403, { error: 'Отправка доступна только из локальной сцены.' })
      }
      const id = await readTarget(req)
      if (!id) return reply(res, 400, { error: 'Некорректный ID адресата.' })
      if (sending.has(id)) return reply(res, 409, { error: 'Сообщение уже отправляется.' })
      sending.add(id)
      try {
        await orca.send(id)
        return reply(res, 200, { accepted: true })
      } finally {
        sending.delete(id)
      }
    } catch (cause) {
      return reply(res, cause instanceof MissingTarget ? 409 : 502, {
        error: cause instanceof Error ? cause.message : 'Неизвестная ошибка Orca.',
      })
    }
  }
}
