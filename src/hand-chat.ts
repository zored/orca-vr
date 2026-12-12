import * as THREE from 'three'
import { HandPanel, PinchTracker, HEIGHT, WIDTH, type ChatApi } from './hand-panel'

import { SenseGesture, SenseHand, GazeDwell, type Point } from './sense-hand'
import type { Language } from './dictation'

export async function enterVrChat(mode: 'hands' | 'controllers', api: ChatApi, status: (message: string) => void, language?: Language) {
  if (!window.isSecureContext || !navigator.xr) throw new Error('WebXR недоступен. Откройте локальный адрес в браузере с WebXR.')
  const session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: mode === 'hands' ? ['hand-tracking'] : [] })
  let renderer: THREE.WebGLRenderer | undefined
  const disposables: { dispose(): void }[] = []
  session.addEventListener('end', () => {
    renderer?.setAnimationLoop(null)
    // Three restores the desktop framebuffer in its own session-end listener.
    queueMicrotask(() => {
      renderer?.dispose()
      for (const item of disposables) item.dispose()
    })
    status('Сеанс VR завершён.')
  }, { once: true })
  try {
    const canvas = document.createElement('canvas')
    canvas.width = WIDTH
    canvas.height = HEIGHT
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Не удалось создать полотно чата')
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    const panel = new HandPanel(ctx, api, () => { texture.needsUpdate = true }, language)
    const surface = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 1.44 * HEIGHT / WIDTH), new THREE.MeshBasicMaterial({ map: texture }))
    disposables.push(texture, surface.geometry, surface.material)
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#081419')
    const anchor = new THREE.Group()
    scene.add(anchor)
    anchor.add(surface)
    const scale = mode === 'controllers' ? .46 : 1
    surface.scale.setScalar(scale)
    const width = 1.44 * scale
    const height = width * HEIGHT / WIDTH
    const inPixels = (x: number, y: number) => ({ x: (.5 + x / width) * WIDTH, y: (.5 - y / height) * HEIGHT })
    const inside = (p: Point) => p.x >= 0 && p.x < WIDTH && p.y >= 0 && p.y < HEIGHT
    const models = new Map<XRInputSource, { hand: SenseHand; gesture: SenseGesture }>()
    const gaze = new GazeDwell()
    const ring = new THREE.Mesh(new THREE.RingGeometry(.006 * scale, .011 * scale, 24),
      new THREE.MeshBasicMaterial({ color: '#ffcf69', depthTest: false }))
    scene.add(ring)
    ring.visible = false
    ring.renderOrder = 2
    disposables.push(ring.geometry, ring.material)
    session.addEventListener('end', () => {
      panel.interrupt()
      for (const model of models.values()) model.hand.dispose()
    }, { once: true })

    const camera = new THREE.PerspectiveCamera()
    renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.xr.enabled = true
    renderer.xr.setReferenceSpaceType('local')
    await renderer.xr.setSession(session)
    const space = renderer.xr.getReferenceSpace()
    if (!space) throw new Error('Среда WebXR не предоставила local reference space')
    const ray = new THREE.Raycaster()
    const orientation = new THREE.Quaternion()
    const forward = new THREE.Vector3()
    const cursors = new Map<XRInputSource, THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>>()
    const pinch = new PinchTracker<XRInputSource>()
    const hitFrom = (aim: XRPose) => {
      const { position, orientation: rotation } = aim.transform
      ray.ray.origin.set(position.x, position.y, position.z)
      ray.ray.direction.set(0, 0, -1).applyQuaternion(orientation.set(rotation.x, rotation.y, rotation.z, rotation.w))
      return ray.intersectObject(surface)[0]
    }
    const digital = new Map<XRInputSource, { trigger: boolean; grip: boolean }>()
    const edge = (event: XRInputSourceEvent) => {
      const source = event.inputSource
      if (mode !== 'controllers' || source.hand || source.targetRayMode !== 'tracked-pointer') return
      const held = digital.get(source) ?? { trigger: false, grip: false }
      if (event.type.startsWith('select')) held.trigger = event.type === 'selectstart'
      else held.grip = event.type === 'squeezestart'
      digital.set(source, held)
    }
    for (const type of ['selectstart','selectend','squeezestart','squeezeend'] as const) session.addEventListener(type, edge)
    session.addEventListener('inputsourceschange', event => {
      for (const source of event.removed) digital.delete(source)
    })
    const resetInput = () => {
      digital.clear()
      for (const source of cursors.keys()) pinch.forget(source)
      for (const model of models.values()) { model.hand.lost(); model.gesture.reset() }
      panel.interrupt()
      gaze.update(undefined, 0)
    }
    session.addEventListener('visibilitychange', resetInput)
    let placed = false
    space.addEventListener('reset', () => { placed = false; resetInput() })
    void panel.list()
    renderer.setAnimationLoop((time, frame) => {
      if (!frame) return
      const view = frame.getViewerPose(space)
      if (!placed && view) {
        const { position, orientation: head } = view.transform
        forward.set(0, 0, -1).applyQuaternion(orientation.set(head.x, head.y, head.z, head.w))
        forward.y = 0
        if (forward.lengthSq() < 0.001) forward.set(0, 0, -1)
        forward.normalize()
        anchor.position.set(position.x, position.y - (mode === 'controllers' ? .13 : .08), position.z).addScaledVector(forward, mode === 'controllers' ? .49 : 1.5)
        anchor.rotation.y = Math.atan2(-forward.x, -forward.z)
        anchor.updateMatrixWorld(true)
        placed = true
      }
      ring.visible = false
      const gazeHit = language && placed && view && session.visibilityState === 'visible' ? hitFrom(view) : undefined
      const target = gazeHit?.uv && panel.gazeTarget(gazeHit.uv.x * WIDTH, (1 - gazeHit.uv.y) * HEIGHT)
      const dwell = gaze.update(target?.id, time)
      panel.gaze(target, dwell.progress, dwell.activate)
      if (gazeHit && language) {
        ring.visible = true
        ring.position.copy(gazeHit.point)
        ring.quaternion.copy(anchor.quaternion)
        ring.scale.setScalar(1 + dwell.progress)
      }
      let depression = 0
      let missingMapping = false
      const diagnostics: string[] = []
      let tracked = 0
      const seen = new Set<XRInputSource>()
      for (const source of session.inputSources) {
        const hand = source.hand
        if (mode === 'hands' ? !hand : hand || source.targetRayMode !== 'tracked-pointer') continue
        seen.add(source)
        let cursor = cursors.get(source)
        if (!cursor) {
          cursor = new THREE.Mesh(new THREE.CircleGeometry(.008, 20), new THREE.MeshBasicMaterial({
            color: source.handedness === 'left' ? '#ffca66' : '#79f5da', depthTest: false,
          }))
          cursor.renderOrder = 1
          scene.add(cursor)
          cursors.set(source, cursor)
        }
        cursor.visible = false
        const aim = frame.getPose(source.targetRaySpace, space)
        if (!placed || (!aim && hand) || session.visibilityState !== 'visible') {
          pinch.forget(source)
          const model = models.get(source)
          if (model) { model.hand.lost(); model.gesture.reset() }
          continue
        }
        let pressed = false
        if (hand) {
          const thumb = hand.get('thumb-tip')
          const index = hand.get('index-finger-tip')
          const thumbPose = thumb && frame.getJointPose?.(thumb, space)
          const indexPose = index && frame.getJointPose?.(index, space)
          if (!thumbPose || !indexPose) { pinch.forget(source); continue }
          const a = thumbPose.transform.position
          const b = indexPose.transform.position
          pressed = pinch.update(source, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z))
        }
        tracked++
        const hit = aim ? hitFrom(aim) : undefined
        if (!hand) {
          let model = models.get(source)
          if (!model) {
            model = { hand: new SenseHand(source.handedness), gesture: new SenseGesture() }
            models.set(source, model)
            scene.add(model.hand.root)
          }
          const grip = source.gripSpace && frame.getPose(source.gripSpace, space)
          model.hand.root.visible = !!grip
          if (!grip) { tracked--; model.hand.lost(); model.gesture.reset(); continue }
          const { position, orientation } = grip.transform
          model.hand.root.position.set(position.x, position.y, position.z)
          model.hand.root.quaternion.set(orientation.x, orientation.y, orientation.z, orientation.w)
          const mapped = source.gamepad?.mapping === 'xr-standard'
          if (!mapped) missingMapping = true
          const held = digital.get(source)
          const buttons = mapped ? [...source.gamepad!.buttons] : []
          for (const [i, down] of [held?.trigger, held?.grip].entries()) {
            if (down && !buttons[i]?.value) buttons[i] = { value: 1, pressed: true, touched: buttons[i]?.touched ?? false }
          }
          const pose = model.hand.pose(buttons)
          diagnostics.push(source.handedness + ' ' + (source.profiles[0] || 'XR') +
            ' T/G ' + Math.round(pose.trigger * 100) + '/' + Math.round(pose.grip * 100) +
            ' · touch[0–3] ' + (mapped ? source.gamepad!.buttons.slice(0, 4).map(b => Number(b.touched)).join('') : '—'))
          const tip = anchor.worldToLocal(model.hand.tip.getWorldPosition(forward))
          const near = inPixels(tip.x, tip.y)
          const amount = Math.max(pose.trigger, pose.grip)
          const extended = amount < .3 && pose.index < .4
          if (!extended) model.gesture.retractRequired()
          const contact = extended ? model.gesture.contact(tip) : undefined
          const point = inside(near) && tip.z >= -.04 && tip.z < .035 ? near :
            hit?.uv && { x: hit.uv.x * WIDTH, y: (1 - hit.uv.y) * HEIGHT }
          const action = model.gesture.grip(amount, point, point && panel.controlKey(point.x, point.y),
            !!point && panel.historyAt(point.x, point.y))
          const penetration = model.hand.penetration(anchor, width, height)
          depression = Math.max(depression, Math.min(.014, penetration))
          if (penetration > .014) {
            model.hand.root.position.addScaledVector(anchor.getWorldDirection(forward), penetration - .014)
          }
          const poke = contact && inPixels(contact.x, contact.y)
          if (poke && inside(poke)) {
            model.gesture.suppress()
            panel.press(poke.x, poke.y)
          } else if (action.press) panel.press(action.press.x, action.press.y)
          panel.scroll(action.scroll)
        }
        if (!hit?.uv) continue
        cursor.visible = true
        cursor.position.copy(hit.point)
        cursor.quaternion.copy(anchor.quaternion)
        if (pressed) panel.press(hit.uv.x * WIDTH, (1 - hit.uv.y) * HEIGHT)
      }
      for (const [source, cursor] of cursors) {
        if (seen.has(source)) continue
        pinch.forget(source)
        scene.remove(cursor)
        cursor.geometry.dispose()
        cursor.material.dispose()
        cursors.delete(source)
        models.get(source)?.hand.dispose()
        models.delete(source)
      }
      surface.position.z = -depression
      const message = mode === 'controllers'
        ? (tracked ? ('PS VR2 Sense · ' + (missingMapping ? 'касание / события XR · нет xr-standard' : 'касание / курок / хват') + (language ? ' · взгляд головы' : '')) : 'Нет отслеживаемых контроллеров')
        : tracked ? 'Руки: ' + tracked + ' · Наведите точку и соедините большой и указательный пальцы'
        : 'Нет поз рук · включите отслеживание рук и покажите ладони'
      panel.setTracking(message)
      status([message, ...diagnostics].join(' · '))
      renderer!.render(scene, camera)
    })
    session.addEventListener('end', () => {
      for (const cursor of cursors.values()) { cursor.geometry.dispose(); cursor.material.dispose() }
    }, { once: true })
    return session
  } catch (error) {
    await session.end()
    throw error
  }
}
