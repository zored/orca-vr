import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { fingerPose, GazeDwell, SenseGesture, SenseHand } from '../src/sense-hand.ts'
import { Dictation, type VoiceUpdate } from '../src/dictation.ts'
import { HandPanel, type Chat } from '../src/hand-panel.ts'

test('mirrored Sense hands curl from xr-standard analog and touch inputs and collide with the panel', () => {
  const button = (value: number, touched = false) => ({ value, pressed: value > .65, touched })
  const rest = fingerPose([])
  assert.equal(rest.index, 0)
  assert.ok(fingerPose([button(0, true)]).index > rest.index)
  const values = [button(.75), button(.9), button(0, true)]
  const pose = fingerPose(values)
  assert.equal(pose.index, .75)
  assert.equal(pose.fingers, .9)
  assert.ok(pose.thumb > rest.thumb)
  const left = new SenseHand('left')
  const right = new SenseHand('right')
  const anchor = new THREE.Group()
  for (const hand of [left, right]) {
    hand.pose([])
    hand.root.position.z = .2
    assert.equal(hand.penetration(anchor, .66, .52), 0)
    hand.root.position.z = .1
    assert.ok(hand.penetration(anchor, .66, .52) > 0)
    hand.pose(values)
  }
  assert.ok(Math.abs(left.tip.getWorldPosition(new THREE.Vector3()).x + right.tip.getWorldPosition(new THREE.Vector3()).x) < .001)
  left.dispose()
  right.dispose()
})

test('poke requires forward crossing and retraction, grip drag never clicks on release', () => {
  const g = new SenseGesture()
  const point = { x: 200, y: 100 }
  assert.equal(g.contact({ ...point, z: -.02 }), undefined)
  g.contact({ ...point, z: .03 })
  assert.deepEqual(g.contact({ ...point, z: -.03 }), point)
  assert.equal(g.contact({ ...point, z: -.04 }), undefined)
  g.contact({ ...point, z: .1 })
  g.retractRequired()
  assert.equal(g.contact({ ...point, z: -.01 }), undefined)
  g.grip(0, point, 'title', false)
  g.grip(.9, point, 'title', false)
  assert.equal(g.grip(0, point, 'other', false).press, undefined)
  g.grip(1, point, 'title', false)
  assert.deepEqual(g.grip(.1, point, 'title', false).press, point)
  g.grip(.8, point, undefined, true)
  assert.equal(g.grip(.8, { ...point, y: 19 }, undefined, true).scroll, 3)
  assert.equal(g.grip(0, point, 'send', false).press, undefined)
  g.grip(.9, point, 'send', false)
  g.reset()
  assert.equal(g.grip(0, point, 'send', false).press, undefined)
})

test('head dwell requires uninterrupted targeting and fires once before looking away', () => {
  const dwell = new GazeDwell()
  assert.equal(dwell.update('A', 0).activate, false)
  assert.equal(dwell.update('B', 1199).activate, false)
  assert.equal(dwell.update('B', 2399).activate, true)
  assert.equal(dwell.update('B', 4000).activate, false)
  dwell.update(undefined, 4001)
  assert.equal(dwell.update('A', 5000).activate, false)
})

test('dictation is chat-bound and requires explicit draft review and send; stale or failed input cannot deliver', async t => {
  const chats: Chat[] = ['one', 'two'].map(id => ({ id, title: id, workspace: 'fixture' }))
  const sends: unknown[] = []
  const labels = new Map<number, string[]>()
  const context = {
    fillText(text: string, _x: number, y: number) { labels.set(y, [...(labels.get(y) ?? []), text]) },
    fillRect(_x: number, _y: number, w: number) { if (w === 1200) labels.clear() },
    measureText(s: string) { return { width: s.length * 12 } },
  }
  const panel = new HandPanel(context as unknown as CanvasRenderingContext2D, {
    list: async () => ({ chats, limited: false }), history: async () => ({ entries: [], limited: false }),
    reply: async (id, text) => { sends.push([id, text]); return { accepted: true, queued: false } },
  }, () => {}, 'ru')
  let update!: VoiceUpdate
  t.mock.method(Dictation.prototype, 'start', async (_lang: string, listener: VoiceUpdate) => {
    update = listener
    update('listening', 'first')
  })
  const settle = () => new Promise(resolve => setImmediate(resolve))
  await panel.list()
  panel.gaze(chats[0], 1, true)
  await settle()
  const stale = update
  panel.press(900, 765)
  assert.deepEqual(sends, [])
  await panel.list()
  panel.gaze(chats[1], 1, true)
  await settle()
  stale('listening', 'wrong chat')
  update('listening', 'second draft')
  panel.press(800, 870)
  assert.deepEqual(labels.get(461), ['Ответ › second draft'])
  assert.deepEqual(sends, [])
  panel.press(900, 765)
  await settle()
  assert.deepEqual(sends, [['two', 'second draft']])
  panel.gaze(chats[1], 1, true)
  update('error', 'microphone disconnected')
  assert.match(labels.get(843)!.join(' '), /microphone disconnected/)
  panel.interrupt()
  update('finished', 'late result')
  assert.deepEqual(sends, [['two', 'second draft']])
})
