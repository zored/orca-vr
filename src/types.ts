export interface Target {
  id: string
  kind: 'agent' | 'chat'
  group: string
  groupKey?: string
  parentId?: string
  counterpartId?: string
  projectKey?: string
  title: string
  state: string
  preview: string
  canContinue: boolean
}

export interface Snapshot {
  targets: Target[]
  warnings: string[]
}

export function attentionMark(state?: string): string {
  if (state === 'waiting') return '?'
  if (state === 'blocked') return '!'
  return ''
}
