import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { preview } from 'vite'
import { runOrca } from '../server/orca.ts'

const workspace = process.env.INIT_CWD
if (!workspace || !isAbsolute(workspace)) throw new Error('Run npm from the root of an open local Orca workspace.')
const server = await preview({ preview: { host: '127.0.0.1', port: 4173, strictPort: true, open: false } })
try {
  const origin = 'http://127.0.0.1:4173'
  const title = '🧪 VR Hand Check ' + randomUUID().slice(0, 8)
  const fixture = Array.from({ length: 15 }, (_, i) => 'History line ' + (i + 1)).join('\n')
  const prompt = ['🧪 VR Hand Check', 'Numbered scroll fixture for ' + title, fixture,
    'Reply READY. For subsequent messages reply RECEIVED. Use no tools.'].join('\n')
  const launch = await runOrca(['agent', 'launch', '--worktree', 'path:' + workspace, '--agent', 'codex',
    '--surface', 'chat', '--prompt', prompt]) as { outcome?: { kind: string; sessionId?: string } }
  const session = launch.outcome?.sessionId
  if (launch.outcome?.kind !== 'structured' || !session) throw new Error('Orca did not return a new chat session.')
  await runOrca(['chat', 'rename', '--session', session, '--name', title])
  let ready = false
  for (let i = 0; i < 12; i++) {
    const listing = await fetch(origin + '/api/chats')
    if (!listing.ok) throw new Error('Orca chat list: ' + await listing.text())
    const { chats } = await listing.json() as { chats: { id: string; title: string }[] }
    const matches = chats.filter(chat => chat.title === title)
    if (matches.length > 1) throw new Error('Ambiguous test chat title: ' + title)
    if (matches.length) {
      const response = await fetch(origin + '/api/chat/history', {
        method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: matches[0].id }),
      })
      if (!response.ok) throw new Error('Orca history: ' + await response.text())
      const { entries } = await response.json() as { entries: { role: string; text: string }[] }
      ready = entries.some(entry => entry.role === 'user' && entry.text.includes(prompt))
      if (ready) break
    }
    await sleep(400)
  }
  if (!ready) throw new Error('The bridge could not read the numbered fixture in ' + title)
  console.log('Ready. Select ' + title + ' in VR. Leave this terminal running. Ctrl+C stops the bridge.')
  server.printUrls()
  if (process.platform === 'win32') {
    await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "Start-Process -ErrorAction Stop -FilePath chrome.exe -ArgumentList 'http://127.0.0.1:4173/'"])
  }
} catch (error) {
  await server.close()
  throw error
}
