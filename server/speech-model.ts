import { createHash } from 'node:crypto'

const archives = {
  'ru-0.4': 'b855cf79a513023af4090739caa407203754d7db98ccb3b8d4162f5d7f6a3f8e',
  'en-us-0.15': 'f0b24bb92a48ca575b6a96500d6b543f0f079c573dfe85bbe16001fc0404e1d8',
}
const downloads = new Map<string, Promise<Buffer>>()

export function speechModel(name: string): Promise<Buffer> {
  if (!Object.hasOwn(archives, name)) throw new Error('Неизвестная речевая модель')
  const cached = downloads.get(name)
  if (cached) return cached
  const download = (async () => {
    const url = 'https://ccoreilly.github.io/vosk-browser/models/vosk-model-small-' + name + '.tar.gz'
    const response = await fetch(url, { signal: AbortSignal.timeout(120_000) })
    if (!response.ok) throw new Error('Загрузка модели Vosk: HTTP ' + response.status)
    const data = Buffer.from(await response.arrayBuffer())
    if (createHash('sha256').update(data).digest('hex') !== archives[name as keyof typeof archives]) {
      throw new Error('Контрольная сумма модели Vosk не совпала')
    }
    return data
  })().catch(error => { downloads.delete(name); throw error })
  downloads.set(name, download)
  return download
}
