import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { bridge } from './http.ts'
import { createOrca } from './orca.ts'
import { PinchTracker } from '../src/hand-panel.ts'

test('one press per open-close gesture, including after tracking loss', () => {
  const pinch = new PinchTracker<string>()
  assert.equal(pinch.update('left', 0.012), false)
  assert.equal(pinch.update('left', 0.05), false)
  assert.equal(pinch.update('right', 0.015), false)
  assert.equal(pinch.update('left', 0.018), true)
  assert.equal(pinch.update('left', 0.025), false)
  assert.equal(pinch.update('left', 0.014), false)
  pinch.update('left', 0.05)
  pinch.forget('left')
  assert.equal(pinch.update('left', 0.014), false)
})

test('reply and history resolve the selected chat, validate receipts and refuse stale or duplicate sends', async t => {
  const rows = ['one', 'two'].map(orcaSessionId => ({ orcaSessionId, title: 'Demo', workspace: 'Example', kind: 'chat' }))
  rows.push({ ...rows[0], orcaSessionId: 'three', kind: 'terminal' })
  const sends: string[][] = []
  let receiver = 'two'
  let resumeSend: (() => void) | undefined
  let signalEntry!: () => void
  const entered = new Promise<void>(resolve => { signalEntry = resolve })
  let delay = false
  const orca = createOrca(async args => {
    if (args[1] === 'list') return { agents: rows, truncated: false }
    if (args[1] === 'read') {
      assert.deepEqual(args, ['agent', 'read', 'orca_session_id:two', '--limit', '100'])
      return { kind: 'chat', orcaSessionId: receiver, entries: [{ kind: 'message', role: 'user', text: 'Привет' }], limited: true }
    }
    assert.equal(args[1], 'send')
    sends.push(args)
    if (delay) await new Promise<void>(resolve => { resumeSend = resolve; signalEntry() })
    return { status: 'accepted', receipt: { orcaSessionId: receiver, requestId: 'demo', kind: 'chat', delivery: 'admitted_queued' } }
  })
  const handler = bridge(orca)
  const server = createServer((req, res) => { void handler(req, res, () => res.end()) })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const origin = 'http://127.0.0.1:' + address.port
  const { chats } = await (await fetch(origin + '/api/chats')).json()
  assert.equal(chats.length, 2)
  const id = chats[1].id
  const text = '--пример 👋'
  const post = (route: string, payload: unknown, caller = origin) => fetch(origin + '/api/chat/' + route, {
    method: 'POST', headers: { origin: caller, 'content-type': 'application/json' }, body: JSON.stringify(payload),
  })
  assert.deepEqual(await (await post('history', { id })).json(), { entries: [{ role: 'user', text: 'Привет' }], limited: true })
  assert.equal((await post('reply', { id, text }, 'https://example.org')).status, 403)
  for (const bad of ['  ', 42, 'a'.repeat(1001), 'a\0b']) assert.equal((await post('reply', { id, text: bad })).status, 400)
  assert.deepEqual(sends, [])
  delay = true
  const accepted = post('reply', { id, text })
  await entered
  assert.equal((await post('reply', { id, text })).status, 409)
  assert.ok(resumeSend)
  resumeSend()
  assert.deepEqual(await (await accepted).json(), { accepted: true, queued: true })
  assert.deepEqual(sends, [['agent', 'send', '--id', 'orca_session_id:two', '--text=' + text]])
  delay = false
  receiver = 'one'
  assert.equal((await post('history', { id })).status, 502)
  assert.equal((await post('reply', { id, text })).status, 502)
  rows.splice(1, 1)
  assert.equal((await post('reply', { id, text })).status, 409)
  assert.equal(sends.length, 2)
})
