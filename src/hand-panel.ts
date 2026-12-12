import { Dictation, type Language } from './dictation.ts'
export type Chat = { id: string; title: string; workspace: string }
type History = { entries: { role: string; text: string }[]; limited: boolean }
export interface ChatApi {
  list(): Promise<{ chats: Chat[]; limited: boolean }>
  history(id: string): Promise<History>
  reply(id: string, text: string): Promise<{ accepted: boolean; queued: boolean }>
}

type Control = { x: number; y: number; w: number; h: number; label: string; activate: () => void }
export const WIDTH = 1200
export const HEIGHT = 940
const PAGE = 8
const VISIBLE_LINES = 7
const keys = [
  ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
  ['йцукенгшщзхъ', 'фывапролджэё', 'ячсмитьбю'],
  ['1234567890', '.,?!:-_/@#', '()[]+=*&%'],
]

export class HandPanel {
  private controls: Control[] = []
  private chats: Chat[] = []
  private chosen?: Chat
  private page = 0
  private lines: string[] = []
  private offset = 0
  private drafts = new Map<string, string>()
  private layout = 0
  private upper = false
  private draftPage = Infinity
  private busy = false
  private note = ''
  private tracking = 'Покажите руки · наведите луч и соедините пальцы'
  private partial = false
  private voice?: Dictation
  private voiceState = ''
  private heard = ''
  private gazeHint = ''
  private generation = 0
  private language?: Language

  private ctx: CanvasRenderingContext2D
  private api: ChatApi
  private repaint: () => void

  constructor(ctx: CanvasRenderingContext2D, api: ChatApi, repaint: () => void, language?: Language) {
    this.language = language
    this.ctx = ctx
    this.api = api
    this.repaint = repaint
  }

  private async run(action: () => Promise<void>) {
    if (this.busy) return
    this.busy = true
    this.note = 'Запрос к Orca…'
    this.draw()
    try { await action() }
    catch (error) { this.note = error instanceof Error ? error.message : String(error) }
    finally { this.busy = false; this.draw() }
  }

  async list() {
    this.interrupt()
    await this.run(async () => {
      const result = await this.api.list()
      this.chats = result.chats
      this.chosen = undefined
      this.page = Math.min(this.page, Math.max(0, Math.ceil(this.chats.length / PAGE) - 1))
      this.note = result.limited ? 'Orca вернула часть чатов' : ''
    })
  }

  private async loadHistory(chat: Chat) {
    const history = await this.api.history(chat.id)
    this.partial = history.limited
    this.lines = history.entries.flatMap(entry => this.wrap(entry.role + ' › ' + entry.text))
    this.offset = Math.max(0, this.lines.length - VISIBLE_LINES)
  }

  private open(chat: Chat, listen = false) {
    this.interrupt()
    this.draftPage = Infinity
    const generation = this.generation
    void this.run(async () => {
      this.chosen = chat
      this.lines = []
      this.partial = false
      this.offset = 0
      this.draw()
      await this.loadHistory(chat)
      this.note = ''
      if (listen && generation === this.generation) this.listen(chat)
    })
  }

  private send(chat: Chat, draft: string) {
    void this.run(async () => {
      this.note = 'Отправка…'
      this.draw()
      let receipt
      try { receipt = await this.api.reply(chat.id, draft) }
      catch (error) { throw new Error('Проверьте историю перед повтором. ' + String(error)) }
      if (!receipt.accepted) throw new Error('Проверьте историю перед повтором: нет подтверждения Orca')
      this.drafts.delete(chat.id)
      const accepted = receipt.queued ? 'Orca поставила сообщение в очередь' : 'Orca приняла сообщение'
      try { await this.loadHistory(chat); this.note = accepted }
      catch (error) { this.note = accepted + '. Ошибка чтения: ' + String(error) }
    })
  }

  interrupt() {
    this.generation++
    if (this.voice) {
      this.voice.cancel()
      this.voice = undefined
      this.note = 'Диктовка остановлена'
      this.heard = ''
      this.draw()
    }
  }

  gazeTarget(x: number, y: number) {
    if (!this.language) return
    if (this.chosen) return x >= 185 && x < 980 && y >= 59 && y < 116 ? this.chosen : undefined
    const row = Math.floor((y - 138) / 72)
    if (x >= 24 && x < 1176 && row >= 0 && row < PAGE && (y - 138) % 72 < 63) return this.chats[this.page * PAGE + row]
  }

  gaze(chat: Chat | undefined, progress: number, activate: boolean) {
    const hint = chat && !this.voice && !this.busy ? 'Взгляд · ' + chat.title + ' · ' + Math.floor(progress * 10) * 10 + '%' : ''
    if (hint !== this.gazeHint) { this.gazeHint = hint; this.draw() }
    if (activate && chat && !this.voice && !this.busy) {
      if (this.chosen?.id === chat.id) this.listen(chat)
      else this.open(chat, true)
    }
  }

  private listen(chat: Chat) {
    if (!this.language || this.voice || this.chosen?.id !== chat.id) return
    const voice = this.voice = new Dictation()
    this.heard = ''
    void voice.start(this.language, (state, text) => {
      if (this.voice !== voice || this.chosen?.id !== chat.id) return
      this.voiceState = state
      if (state === 'error') {
        this.voice = undefined
        this.note = 'Диктовка недоступна: ' + text
      } else {
        this.heard = text
        if (state === 'finished') { this.finishVoice(chat); return }
      }
      this.draw()
    })
  }

  private finishVoice(chat: Chat) {
    if (!this.voice || this.chosen?.id !== chat.id) return
    const text = this.heard.trim()
    this.interrupt()
    const draft = [this.drafts.get(chat.id), text].filter(Boolean).join(' ')
    this.drafts.set(chat.id, draft.slice(0, 1000))
    this.draftPage = Infinity
    this.note = !text ? 'Речь не распознана. Проверьте микрофон.' : draft.length > 1000
      ? 'Ответ обрезан до 1000 знаков. Проверьте перед отправкой.' : 'Проверьте ответ и нажмите Отправить'
    this.draw()
  }

  historyAt(x: number, y: number) { return !!this.chosen && x >= 24 && x < WIDTH - 24 && y >= 125 && y < 358 }

  scroll(lines: number) {
    if (!this.busy && this.chosen && lines) {
      this.offset = Math.max(0, Math.min(Math.max(0, this.lines.length - VISIBLE_LINES), this.offset + lines))
      this.draw()
    }
  }

  controlKey(x: number, y: number) {
    const control = this.controls.find(c => x >= c.x && y >= c.y && x < c.x + c.w && y < c.y + c.h)
    return !this.busy && control ? [this.chosen?.id, this.page, this.layout, this.upper, control.x, control.y, control.label, this.generation].join('/') : undefined
  }

  setTracking(value: string) {
    if (this.tracking === value) return
    this.tracking = value
    this.draw()
  }

  press(x: number, y: number) {
    if (!this.busy) this.controls.find(c => x >= c.x && y >= c.y && x < c.x + c.w && y < c.y + c.h)?.activate()
  }

  private wrap(value: string) {
    this.ctx.font = '26px sans-serif'
    const lines: string[] = []
    for (const paragraph of value.split(/\r?\n/)) {
      let line = ''
      for (const char of paragraph) {
        if (line.length >= 34 && this.ctx.measureText(line + char).width > WIDTH - 100) {
          lines.push(line)
          line = ''
        }
        line += char
      }
      lines.push(line)
    }
    return lines
  }

  private label(value: string, x: number, y: number, size: number, maxWidth = WIDTH - x - 24) {
    const ctx = this.ctx
    ctx.fillStyle = '#f1f5f2'
    ctx.font = size + 'px sans-serif'
    ctx.textBaseline = 'middle'
    ctx.fillText(value, x, y, maxWidth)
  }

  private button(x: number, y: number, w: number, h: number, label: string, action: () => void, active = true) {
    const ctx = this.ctx
    ctx.fillStyle = active && !this.busy ? '#27505a' : '#293338'
    ctx.fillRect(x, y, w, h)
    ctx.textAlign = 'center'
    this.label(label, x + w / 2, y + h / 2, 27, w - 12)
    ctx.textAlign = 'left'
    if (active) this.controls.push({ x, y, w, h, label, activate: action })
  }

  private draw() {
    this.controls = []
    this.ctx.fillStyle = '#10242b'
    this.ctx.fillRect(0, 0, WIDTH, HEIGHT)
    this.label(this.tracking, 24, 29, 24)
    if (this.chosen) this.drawChat(this.chosen)
    else this.drawList()
    if (this.voice && this.chosen) {
      const target = this.chosen
      const state = this.voiceState === 'loading' ? 'Подготовка микрофона' :
        this.voiceState === 'silent' ? '● СЛУШАЮ · нет сигнала микрофона' : '● СЛУШАЮ'
      this.label(state + ' · ' + target.title + ' · ' + target.id.slice(0, 6), 24, 836, 27, 720)
      this.label(this.heard.slice(-80) || '…', 24, 891, 29, 720)
      this.button(760, 837, 215, 70, 'В черновик', () => this.finishVoice(target), this.voiceState === 'listening')
      this.button(985, 837, 190, 70, 'Отмена', () => this.interrupt())
    } else this.wrap([this.note, this.gazeHint].filter(Boolean).join(' · ')).slice(0, 3).forEach((line, i) => this.label(line, 24, 843 + i * 32, 25))
    this.repaint()
  }

  private drawList() {
    this.label('Чаты Orca', 24, 94, 38)
    this.button(960, 62, 215, 57, 'Обновить', () => void this.list())
    if (!this.chats.length && !this.busy) this.label('Нет доступных чатов на этом компьютере', 24, 170, 28)
    this.chats.slice(this.page * PAGE, (this.page + 1) * PAGE).forEach((chat, i) => {
      this.button(24, 138 + i * 72, 1152, 63, chat.title + ' · ' + chat.workspace + ' · ' + chat.id.slice(0, 6), () => this.open(chat))
    })
    this.button(24, 735, 240, 69, '← Назад', () => { this.page--; this.draw() }, this.page > 0)
    this.label((this.page + 1) + ' / ' + Math.max(1, Math.ceil(this.chats.length / PAGE)), 545, 770, 28)
    this.button(936, 735, 240, 69, 'Далее →', () => { this.page++; this.draw() }, (this.page + 1) * PAGE < this.chats.length)
  }

  private drawChat(chat: Chat) {
    this.button(24, 59, 145, 57, '← Чаты', () => void this.list())
    this.label(chat.title + ' · ' + chat.workspace + ' · ' + chat.id.slice(0, 6), 185, 88, 33, 795)
    this.button(989, 59, 186, 57, 'Обновить', () => this.open(chat))
    this.lines.slice(this.offset, this.offset + VISIBLE_LINES).forEach((line, i) => this.label(line, 28, 150 + i * 30, 26))
    this.button(24, 365, 208, 57, '↑ Раньше', () => { this.offset = Math.max(0, this.offset - 6); this.draw() }, this.offset > 0)
    this.label((this.partial ? 'Часть истории · ' : '') + (this.lines.length ? (this.offset + 1) + '–' + Math.min(this.lines.length, this.offset + VISIBLE_LINES) + ' / ' + this.lines.length : 'Нет строк'), 252, 395, 25)
    this.button(967, 365, 208, 57, '↓ Позже', () => { this.offset = Math.min(this.lines.length - VISIBLE_LINES, this.offset + 6); this.draw() }, this.offset + VISIBLE_LINES < this.lines.length)
    const draft = this.drafts.get(chat.id) || ''
    const edit = (value: string) => {
      if (this.voice) return
      if (value.length > 1000) this.note = 'Лимит сообщения — 1000 знаков'
      else { this.drafts.set(chat.id, value); this.draftPage = Infinity; this.note = '' }
      this.draw()
    }
    const last = Math.max(0, Math.ceil(draft.length / 58) - 1)
    const page = Math.min(last, this.draftPage)
    this.label('Ответ › ' + draft.slice(page * 58, (page + 1) * 58), 24, 461, 30, last ? 890 : WIDTH - 48)
    if (last) {
      this.button(945, 432, 105, 57, '←', () => { this.draftPage = page - 1; this.draw() }, page > 0)
      this.button(1060, 432, 115, 57, '→', () => { this.draftPage = page + 1; this.draw() }, page < last)
    }
    keys[this.layout].forEach((row, i) => {
      const w = 1152 / row.length
      Array.from(this.upper ? row.toUpperCase() : row).forEach((char, j) =>
        this.button(24 + j * w, 496 + i * 76, w - 6, 68, char, () => edit(draft + char), !this.voice))
    })
    this.button(24, 730, 148, 75, ['АБВ', '123', 'ABC'][this.layout], () => { this.layout = (this.layout + 1) % keys.length; this.draw() })
    this.button(181, 730, 131, 75, this.upper ? '⇧ ВКЛ' : '⇧', () => { this.upper = !this.upper; this.draw() })
    this.button(321, 730, 351, 75, 'Пробел', () => edit(draft + ' '), !this.voice)
    this.button(681, 730, 147, 75, '⌫', () => edit(draft.slice(0, -1)), !!draft && !this.voice)
    this.button(837, 730, 339, 75, 'Отправить', () => this.send(chat, draft), !!draft.trim() && !this.voice)
  }
}

export class PinchTracker<T> {
  private armed = new Set<T>()

  update(hand: T, distance: number) {
    if (distance >= 0.035) this.armed.add(hand)
    return distance <= 0.019 && this.armed.delete(hand)
  }

  forget(hand: T) { this.armed.delete(hand) }
}
