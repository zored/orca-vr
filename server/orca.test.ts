import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { createOrca, MissingTarget } from './orca.ts'
import { bridge } from './http.ts'
import { neighbors } from '../src/neighborhoods.ts'

function fixture() {
  const chat = { id: 'chat-demo', title: 'Review', closed: false, self: false }
  const agent = { address: 'orca_session_id:demo', orcaSessionId: 'demo', conversationName: 'Review', state: 'done' }
  const workspace = { worktreeId: 'demo', repoId: 'gallery', displayName: 'Demo', address: { environment: 'local' }, agents: [agent] }
  const sent: string[][] = []
  const orca = createOrca(async args => {
    switch (args.slice(0, 2).join(' ')) {
      case 'project setups': return { setups: [{ repoId: 'gallery', projectId: 'observatory' }] }
      case 'worktree ps': return { worktrees: [workspace], truncated: false }
      case 'bot list': return { bots: [{ id: 'demo-bot', name: 'Demo' }] }
      case 'bot chats': return { chats: [chat] }
      case 'orchestration send': sent.push(args); return { message: { id: 'accepted-demo' } }
      default: throw new Error('Unexpected command')
    }
  })
  return { orca, chat, workspace, sent }
}

test('same-name cards send once to the selected session or exact bot chat', async () => {
  const { orca, sent } = fixture()
  const { targets } = await orca.scene()
  assert.equal(targets.length, 2)
  assert.notEqual(targets[0].id, targets[1].id)
  assert.equal(sent.length, 0)
  for (const target of targets) await orca.send(target.id)
  const action = ['--type', 'handoff', '--subject', 'продолжай', '--body', 'продолжай', '--full']
  assert.deepEqual(sent, [
    ['orchestration', 'send', '--to', 'orca_session_id:demo', ...action],
    ['orchestration', 'send', '--to', 'bot:demo-bot', '--chat', 'chat-demo', ...action],
  ])
})

test('refuses stale, closed and non-local targets without sending', async () => {
  const { orca, workspace, chat, sent } = fixture()
  const { targets } = await orca.scene()
  workspace.address.environment = 'elsewhere'
  chat.closed = true
  for (const target of targets) await assert.rejects(orca.send(target.id), MissingTarget)
  chat.id = 'different-chat'
  chat.closed = false
  await assert.rejects(orca.send(targets[1].id), MissingTarget)
  assert.deepEqual(sent, [])
})

test('a bot chat sits with its matching local session without changing recipient identity', async () => {
  const { orca, chat, workspace } = fixture()
  chat.id = workspace.agents[0].orcaSessionId
  const [agent, thread] = (await orca.scene()).targets
  assert.equal(thread.counterpartId, agent.id)
  assert.notEqual(thread.id, agent.id)
  workspace.address.environment = 'other'
  assert.equal((await orca.scene()).targets[1].counterpartId, undefined)
})

test('partial roster keeps available data and reports what failed', async () => {
  const orca = createOrca(async args => {
    if (args[0] === 'project') return { setups: [] }
    if (args[0] === 'bot') return { bots: [] }
    throw new Error('offline')
  })
  assert.deepEqual(await orca.scene(), { targets: [], warnings: ['Агенты: offline'] })
})

test('same-named workspaces remain separate after a truncated listing', async () => {
  const rows = ['one', 'two'].map(repo => ({
    repo, repoId: repo, displayName: 'main', worktreeId: repo, address: { environment: 'local' },
    agents: [{ paneKey: 'pane', conversationName: 'Review', state: 'done' }],
  }))
  const orca = createOrca(async args => {
    if (args[0] === 'project') return { setups: rows.map(row => ({ repoId: row.repoId, projectId: 'shared-project' })) }
    if (args[0] === 'bot') return { bots: [] }
    if (args.length === 2) return { worktrees: [rows[0]], truncated: true, totalCount: 2 }
    assert.deepEqual(args, ['worktree', 'ps', '--limit', '2'])
    return { worktrees: rows, truncated: false }
  })
  const { targets } = await orca.scene()
  assert.deepEqual(targets.map(target => target.group), ['one / main', 'two / main'])
  assert.notEqual(targets[0].id, targets[1].id)
  assert.ok(targets[0].projectKey)
  assert.equal(targets[0].projectKey, targets[1].projectKey)
  assert.ok(targets.every(target => !target.canContinue))
})

test('pane lineage outranks workspace order without linking same-name bots or foreign panes', async () => {
  const pane = (paneKey: string, parentPaneKey?: string) => ({ paneKey, parentPaneKey, conversationName: 'Review', state: 'done' })
  const workspace = (worktreeId: string, hostId: string, agents: ReturnType<typeof pane>[]) => ({
    worktreeId, hostId, displayName: worktreeId, agents,
  })
  const worktrees = [
    workspace('A', 'one', [pane('child', 'parent'), pane('unrelated')]),
    workspace('B', 'one', [pane('parent')]),
    workspace('C', 'two', [pane('child', 'parent')]),
  ]
  const orca = createOrca(async args => {
    if (args[0] === 'project') return { setups: [] }
    if (args[0] === 'worktree') return { worktrees }
    if (args[1] === 'list') return { bots: ['x', 'y'].map(id => ({ id, name: 'Twin' })) }
    return { chats: [{ id: 'thread', title: 'Review' }] }
  })
  const { targets } = await orca.scene()
  const [child, , parent, foreign, botX, botY] = targets
  assert.equal(child.parentId, parent.id)
  assert.equal(foreign.parentId, undefined)
  assert.notEqual(botX.groupKey, botY.groupKey)
  const nodes = targets.map(t => ({ ...t, groupKey: t.groupKey! }))
  const ordered = neighbors(nodes)
  assert.deepEqual(neighbors([...nodes].reverse()), ordered)
  const start = ordered.findIndex(entry => entry.node.id === parent.id)
  assert.equal(ordered[start + 1].node.id, child.id)
  assert.equal(ordered[start + 1].neighborhood, parent.groupKey)
  const cyclic = nodes.map(t => t.id === parent.id ? { ...t, parentId: child.id } : t)
  assert.equal(new Set(neighbors(cyclic).map(entry => entry.node.id)).size, nodes.length)
})

test('HTTP bridge forbids cross-origin sends and arbitrary recipients', async t => {
  const { orca, sent } = fixture()
  const handler = bridge(orca)
  const server = createServer((req, res) => { void handler(req, res, () => res.end()) })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve())))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const url = 'http://127.0.0.1:' + address.port
  const { targets } = await (await fetch(url + '/api/scene')).json()
  async function click(origin: string, id: string) {
    return fetch(url + '/api/continue', {
      method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ id }),
    })
  }
  assert.equal((await click('https://example.org', targets[0].id)).status, 403)
  assert.equal((await click(url, '--to bot:other')).status, 400)
  assert.equal(sent.length, 0)
  assert.deepEqual(await (await click(url, targets[0].id)).json(), { accepted: true })
  assert.equal(sent.length, 1)
})
