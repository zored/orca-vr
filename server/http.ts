import type { IncomingMessage, ServerResponse } from 'node:http'
import { createOrca, MissingTarget } from './orca.ts'

import { speechModel } from './speech-model.ts'

function reply(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

async function readTarget(req: IncomingMessage): Promise<{ id: string; text?: string } | undefined> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > 8192) { req.resume(); return }
    chunks.push(chunk)
  }
  try {
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (typeof input?.id === 'string' && /^[A-Za-z0-9_-]{43}$/.test(input.id)) return { id: input.id, text: input.text }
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
      const model = /^\/api\/speech-model\/(ru-0\.4|en-us-0\.15)\.tar\.gz$/.exec(path)
      if (model && req.method === 'GET') {
        const data = await speechModel(model[1])
        res.writeHead(200, { 'Content-Type': 'application/gzip', 'Content-Length': data.length, 'Cache-Control': 'private, max-age=31536000, immutable' })
        res.end(data)
        return
      }
      if (path === '/api/scene' && req.method === 'GET') return reply(res, 200, await orca.scene())
      if (path === '/api/chats' && req.method === 'GET') return reply(res, 200, await orca.chats())
      if (!['/api/continue', '/api/chat/history', '/api/chat/reply'].includes(path)) return reply(res, 404, { error: 'Маршрут не найден.' })
      if (req.method !== 'POST') return reply(res, 405, { error: 'Нужен POST.' })
      if (!req.headers.origin || req.headers['content-type']?.split(';')[0] !== 'application/json') {
        return reply(res, 403, { error: 'Отправка доступна только из локальной сцены.' })
      }
      const input = await readTarget(req)
      if (!input) return reply(res, 400, { error: 'Некорректный ID адресата.' })
      const { id, text } = input
      if (path === '/api/chat/history') return reply(res, 200, await orca.history(id))
      if (path === '/api/chat/reply' && (typeof text !== 'string' || !text.trim() || text.length > 1000 || text.includes('\0'))) {
        return reply(res, 400, { error: 'Введите сообщение длиной до 1000 знаков.' })
      }
      if (sending.has(id)) return reply(res, 409, { error: 'Сообщение уже отправляется.' })
      sending.add(id)
      try {
        if (path === '/api/chat/reply') return reply(res, 200, await orca.reply(id, text!))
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
