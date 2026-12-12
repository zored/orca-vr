import type { Model, KaldiRecognizer } from 'vosk-browser/dist/model'

export type Language = 'ru' | 'en'
export type VoiceUpdate = (state: 'loading' | 'listening' | 'silent' | 'finished' | 'error', text: string) => void
const models = new Map<Language, Promise<Model>>()

function loadModel(language: Language) {
  const cached = models.get(language)
  if (cached) return cached
  const name = language === 'ru' ? 'ru-0.4' : 'en-us-0.15'
  const loading = import('vosk-browser/dist/vosk.js').then(({ Model }) => new Promise<Model>((resolve, reject) => {
    const model = new Model(location.origin + '/api/speech-model/' + name + '.tar.gz', -1)
    const timer = setTimeout(() => fail('Время загрузки истекло'), 150000)
    function fail(message: string) { clearTimeout(timer); model.terminate(); reject(new Error('Модель Vosk: ' + message)) }
    model.on('error', message => { if (message.event === 'error' && !model.ready) fail(message.error) })
    model.on('load', message => {
      if (message.event !== 'load') return
      clearTimeout(timer)
      if (message.result) resolve(model)
      else fail('не удалось загрузить модель')
    })
  })).catch(error => { models.delete(language); throw error })
  models.set(language, loading)
  return loading
}

function microphone() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Микрофон браузера недоступен')
  return navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false })
}

export async function prepareVoice(language: Language) {
  const stream = await microphone()
  for (const track of stream.getTracks()) track.stop()
  await loadModel(language)
}

export class Dictation {
  private active = false
  private context?: AudioContext
  private stream?: MediaStream
  private recognizer?: KaldiRecognizer
  private node?: AudioWorkletNode
  private timeout?: ReturnType<typeof setTimeout>
  private committed = ''
  private partial = ''

  async start(language: Language, update: VoiceUpdate) {
    this.active = true
    update('loading', '')
    const failed = (cause: unknown) => {
      if (!this.active) return
      this.cancel()
      update('error', cause instanceof Error ? cause.message : String(cause))
    }
    try {
      const model = await loadModel(language)
      if (!this.active) return
      this.timeout = setTimeout(() => failed('Нет разрешения или ответа от микрофона. Проверьте его на странице перед входом в VR.'), 30000)
      const stream = await microphone()
      if (!this.active) { stream.getTracks().forEach(track => track.stop()); return }
      this.stream = stream
      const context = this.context = new AudioContext()
      await context.audioWorklet.addModule('/dictation-pcm.js')
      if (!this.active) return
      await context.resume()
      if (!this.active) return
      if (context.state !== 'running') throw new Error('Браузер приостановил микрофон')
      const recognizer = this.recognizer = new model.KaldiRecognizer(context.sampleRate)
      const node = this.node = new AudioWorkletNode(context, 'dictation-pcm')
      let signal = false
      const started = performance.now()
      let warned = false
      node.port.onmessage = event => {
        if (!this.active) return
        const samples: Float32Array = event.data
        if (!signal && samples.some(sample => Math.abs(sample) > .0003)) {
          signal = true
          if (warned) update('listening', this.text())
        }
        if (!signal && !warned && performance.now() - started > 5500) {
          warned = true
          update('silent', this.text())
        }
        try { recognizer.acceptWaveformFloat(event.data, context.sampleRate) } catch (error) { failed(error) }
      }
      node.onprocessorerror = () => failed('Ошибка обработки звука')
      const track = stream.getAudioTracks()[0]
      track.onended = () => failed('Микрофон отключён')
      track.onmute = () => failed('Микрофон приостановлен системой')
      context.onstatechange = () => {
        if (context.state !== 'running') failed('Браузер приостановил обработку звука')
      }
      recognizer.on('error', message => { if (message.event === 'error') failed(message.error) })
      recognizer.on('result', message => {
        if (!this.active || message.event !== 'result') return
        this.committed = [this.committed, message.result.text].filter(Boolean).join(' ')
        this.partial = ''
        update('listening', this.committed)
      })
      recognizer.on('partialresult', message => {
        if (!this.active || message.event !== 'partialresult' || message.result.partial === this.partial) return
        this.partial = message.result.partial
        update('listening', this.text())
      })
      context.createMediaStreamSource(stream).connect(node)
      node.connect(context.destination)
      update('listening', '')
      clearTimeout(this.timeout)
      this.timeout = setTimeout(() => {
        const text = this.text()
        this.cancel()
        update('finished', text)
      }, 30000)
    } catch (error) { failed(error) }
  }

  text() { return [this.committed, this.partial].filter(Boolean).join(' ') }

  cancel() {
    this.active = false
    clearTimeout(this.timeout)
    this.stream?.getTracks().forEach(track => track.stop())
    if (this.node) { this.node.port.onmessage = null; this.node.disconnect() }
    if (this.context && this.context.state !== 'closed') void this.context.close()
    this.recognizer?.remove()
    this.recognizer = undefined
    this.context = undefined
  }
}
