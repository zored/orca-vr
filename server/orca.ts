import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { basename, dirname, join } from 'node:path'
import type { Snapshot, Target } from '../src/types.ts'

type Run = (args: string[]) => Promise<unknown>
type Entry = { target: Target; route: string[] | null; repoId?: string; localSession?: string }
type Listing = { entries: Entry[]; warnings: string[] }

interface Agent {
  paneKey: string
  parentPaneKey?: string | null
  address?: string
  orcaSessionId?: string
  conversationName?: string
  displayName?: string
  taskTitle?: string
  agentType?: string
  state: string
  lastAssistantMessage?: string
  prompt?: string
  restoredUnconfirmed?: boolean
}

interface Workspace {
  worktreeId: string
  hostId?: string
  repoId?: string
  displayName: string
  repo: string
  agents: Agent[]
  address?: { environment: string } | null
}

interface Bot { id: string; name: string; paused?: boolean; server?: unknown }
interface Chat { id: string; title?: string; lastSaid?: string; lastAsked?: string; closed: boolean; self: boolean; home: boolean }

const exec = promisify(execFile)

export async function runOrca(args: string[]): Promise<unknown> {
  let executable = process.env.ORCA_CLI_COMMAND || (process.platform === 'win32' ? 'orca.exe' : 'orca')
  if (process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(executable)) {
    if (basename(executable).toLowerCase() !== 'orca.cmd') throw new Error('Для Windows укажите нативный orca.exe в ORCA_CLI_COMMAND.')
    executable = join(dirname(executable), 'orca.exe')
  }
  let stdout: string
  try {
    const output = await exec(executable, [...args, '--environment', 'local', '--json'], {
      timeout: 20_000, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8',
    })
    stdout = output.stdout
  } catch (cause) {
    const failure = cause as { code?: string; stdout?: string; killed?: boolean }
    if (!failure.stdout) {
      if (failure.code === 'ENOENT') throw new Error('Orca CLI не найден. Проверьте PATH или ORCA_CLI_COMMAND.')
      throw new Error(failure.killed ? 'Orca CLI не ответил вовремя.' : `Orca CLI завершился с ошибкой (${failure.code ?? 'unknown'}).`)
    }
    const failureBody = JSON.parse(failure.stdout)
    throw new Error(failureBody.error?.message || 'Orca CLI отклонил команду.')
  }
  const body = JSON.parse(stdout)
  if (body.ok !== true || !body.result) throw new Error(body.error?.message || 'Orca CLI вернул ответ без результата.')
  return body.result
}

function id(...parts: string[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('base64url')
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

async function agents(run: Run): Promise<Listing> {
  type Page = { worktrees: Workspace[]; truncated: boolean; totalCount: number }
  let page = await run(['worktree', 'ps']) as Page
  if (page.truncated) page = await run(['worktree', 'ps', '--limit', String(page.totalCount)]) as Page
  const byName = new Map<string, Workspace[]>()
  for (const workspace of page.worktrees) {
    if (!workspace.agents.length) continue
    const name = workspace.displayName || workspace.repo
    const matches = byName.get(name) || []
    matches.push(workspace)
    byName.set(name, matches)
  }
  const entries: Entry[] = []
  const panes = new Map<string, string | null>()
  const children: { target: Target; parentPane: string }[] = []
  for (const workspace of page.worktrees) {
    const host = workspace.hostId || workspace.address?.environment || workspace.worktreeId
    const paneKey = (pane: string) => JSON.stringify([host, pane])
    const groupKey = id('workspace', host, workspace.worktreeId)
    let group = workspace.displayName || workspace.repo
    const matches = byName.get(group) || []
    if (matches.length > 1) {
      group = workspace.repo + ' / ' + group
      if (matches.some(other => other !== workspace && other.repo === workspace.repo)) {
        group += ' · ' + id(workspace.worktreeId).slice(0, 6)
      }
    }
    for (const agent of workspace.agents) {
      const address = agent.address
      const local = workspace.address?.environment === 'local'
      const reachable = local && !agent.restoredUnconfirmed && address && /^(orca_session_id:|term_)/.test(address)
      const route = reachable ? ['--to', address] : null
      const target: Target = {
        id: id('agent', workspace.worktreeId, agent.orcaSessionId || address || agent.paneKey),
        kind: 'agent', group, groupKey,
        title: agent.conversationName || agent.displayName || agent.taskTitle || agent.agentType || 'Агент',
        state: agent.state, preview: (agent.lastAssistantMessage || agent.prompt || '').slice(0, 1600),
        canContinue: Boolean(route),
      }
      if (agent.paneKey) {
        const key = paneKey(agent.paneKey)
        panes.set(key, panes.has(key) ? null : target.id)
      }
      if (agent.parentPaneKey) children.push({ target, parentPane: paneKey(agent.parentPaneKey) })
      entries.push({ route, repoId: local ? workspace.repoId : undefined, localSession: local ? agent.orcaSessionId : undefined, target })
    }
  }
  for (const { target, parentPane } of children) {
    const parent = panes.get(parentPane)
    if (parent && parent !== target.id) target.parentId = parent
  }
  return { entries, warnings: page.truncated ? ['Orca вернула неполный список воркспейсов.'] : [] }
}

async function botChats(run: Run): Promise<Listing> {
  const roster = await run(['bot', 'list']) as { bots: Bot[] }
  const bots = roster.bots.filter(bot => !bot.server)
  const groups = await Promise.allSettled(bots.map(async bot => {
    const result = await run(['bot', 'chats', '--bot', bot.id]) as { chats: Chat[] }
    return result.chats.map((chat): Entry => {
      if (!chat.id || !bot.id) throw new Error('В ответе Orca нет ID чата или бота.')
      const route = !bot.paused && !chat.closed && !chat.self ? ['--to', 'bot:' + bot.id, '--chat', chat.id] : null
      return { route, localSession: chat.id, target: {
        id: id('chat', bot.id, chat.id), kind: 'chat', group: bot.name, groupKey: id('bot', bot.id),
        title: chat.title || (chat.home ? 'Главный чат' : 'Чат без названия'),
        state: chat.closed ? 'closed' : bot.paused ? 'paused' : 'open',
        preview: (chat.lastSaid || chat.lastAsked || '').slice(0, 1600), canContinue: Boolean(route),
      } }
    })
  }))
  const entries: Entry[] = []
  const warnings: string[] = []
  groups.forEach((group, i) => {
    if (group.status === 'fulfilled') entries.push(...group.value)
    else warnings.push(`Чаты ${bots[i].name}: ${message(group.reason)}`)
  })
  return { entries, warnings }
}

export class MissingTarget extends Error {}

async function projectKeys(run: Run) {
  const { setups } = await run(['project', 'setups']) as { setups: { repoId: string; projectId: string }[] }
  const keys = new Map<string, string | undefined>()
  for (const { repoId, projectId } of setups) {
    if (!repoId || !projectId) continue
    const key = id('project', projectId)
    keys.set(repoId, !keys.has(repoId) || keys.get(repoId) === key ? key : undefined)
  }
  return keys
}

export function createOrca(run: Run = runOrca) {
  async function directory(): Promise<Listing> {
    const results = await Promise.allSettled([agents(run), botChats(run)])
    const entries: Entry[] = []
    const warnings: string[] = []
    results.forEach((result, index) => {
      if (result.status === 'rejected') warnings.push(`${index === 0 ? 'Агенты' : 'Боты'}: ${message(result.reason)}`)
      else {
        entries.push(...result.value.entries)
        warnings.push(...result.value.warnings)
      }
    })
    if (results.every(result => result.status === 'rejected')) throw new Error(warnings.join(' · '))
    return { entries, warnings }
  }

  async function chats() {
    type Row = { kind: string; orcaSessionId: string | null; title: string | null; workspace: string; repo?: string }
    const list = await run(['agent', 'list']) as { agents: Row[]; truncated: boolean }
    const sessions = new Map<string, { id: string; title: string; workspace: string }>()
    for (const row of list.agents) {
      if (row.kind !== 'chat' || !row.orcaSessionId) continue
      const session = row.orcaSessionId
      sessions.set(session, {
        id: id('hand-chat', session), title: row.title || 'Чат без названия',
        workspace: [row.repo, row.workspace].filter(Boolean).join(' / '),
      })
    }
    return { sessions, limited: list.truncated }
  }

  async function selectedChat(chatId: string) {
    for (const [session, chat] of (await chats()).sessions) {
      if (chat.id === chatId) return session
    }
    throw new MissingTarget('Чат больше не доступен на этом компьютере. Обновите список.')
  }

  return {
    async chats() {
      const { sessions, limited } = await chats()
      return { chats: [...sessions.values()], limited }
    },
    async history(chatId: string) {
      const session = await selectedChat(chatId)
      type Entry = { kind: string; role?: string; text?: string; name?: string; shortened?: boolean }
      const result = await run(['agent', 'read', 'orca_session_id:' + session, '--limit', '100']) as {
        kind: string; orcaSessionId: string; entries: Entry[]; limited: boolean
      }
      if (result.kind !== 'chat' || result.orcaSessionId !== session || !Array.isArray(result.entries)) {
        throw new Error('Orca вернула историю другого типа или адресата.')
      }
      return { limited: result.limited, entries: result.entries.map(entry => ({
        role: entry.role || entry.kind, text: (entry.text ?? entry.name ?? '') + (entry.shortened ? '…' : ''),
      })) }
    },
    async reply(chatId: string, text: string) {
      const session = await selectedChat(chatId)
      const result = await run(['agent', 'send', '--id', 'orca_session_id:' + session, '--text=' + text]) as {
        status: string; receipt?: { kind: string; orcaSessionId: string; requestId: string; delivery: string }
      }
      const receipt = result.receipt
      if (result.status !== 'accepted' || receipt?.kind !== 'chat' || receipt.orcaSessionId !== session ||
          !receipt.requestId || !['admitted_submitted', 'admitted_queued'].includes(receipt.delivery)) {
        throw new Error('Нет подтверждения для выбранного чата. Проверьте историю перед повтором.')
      }
      return { accepted: true, queued: receipt.delivery === 'admitted_queued' }
    },
    async scene(): Promise<Snapshot> {
      const [listing, catalog] = await Promise.allSettled([directory(), projectKeys(run)])
      if (listing.status === 'rejected') throw listing.reason
      const { entries, warnings } = listing.value
      if (catalog.status === 'rejected') warnings.push('Проекты: ' + message(catalog.reason))
      const agentBySession = new Map<string, string | null>()
      for (const { target, localSession } of entries) {
        if (target.kind === 'agent' && localSession) {
          agentBySession.set(localSession, agentBySession.has(localSession) ? null : target.id)
        }
      }
      const targets = entries.map(({ target, repoId, localSession }) => {
        const counterpart = target.kind === 'chat' && localSession && agentBySession.get(localSession)
        if (counterpart) target.counterpartId = counterpart
        const projectKey = repoId && catalog.status === 'fulfilled' ? catalog.value.get(repoId) : undefined
        return projectKey ? { ...target, projectKey } : target
      })
      return { targets, warnings }
    },
    async send(targetId: string) {
      const { entries, warnings } = await directory()
      const entry = entries.find(({ target }) => target.id === targetId)
      if (!entry && warnings.length) throw new Error(warnings.join(' · '))
      if (!entry?.route) throw new MissingTarget('Адресат недоступен. Обновите сцену.')
      const receipt = await run(['orchestration', 'send', ...entry.route, '--type', 'handoff',
        '--subject', 'продолжай', '--body', 'продолжай', '--full']) as {
          message?: { id: string }; relay?: { accepted: boolean; messageId: string }
          messages?: { id: string }[]
        }
      if (!receipt.message?.id && !(receipt.relay?.accepted && receipt.relay.messageId) && !receipt.messages?.some(item => item.id)) {
        throw new Error('Orca не подтвердила отправку. Проверьте чат, прежде чем повторять.')
      }
    },
  }
}
