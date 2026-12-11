import * as THREE from 'three'
import { HandPanel, PinchTracker, HEIGHT, WIDTH, type ChatApi } from './hand-panel'

export async function enterVrChat(mode: 'hands' | 'controllers', api: ChatApi, status: (message: string) => void) {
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
    const panel = new HandPanel(ctx, api, () => { texture.needsUpdate = true })
    const surface = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 1.44 * HEIGHT / WIDTH), new THREE.MeshBasicMaterial({ map: texture }))
    disposables.push(texture, surface.geometry, surface.material)
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#081419')
    scene.add(surface)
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
    session.addEventListener('visibilitychange', () => {
      for (const source of cursors.keys()) pinch.forget(source)
    })
    let placed = false
    space.addEventListener('reset', () => { placed = false })
    if (mode === 'controllers') session.addEventListener('select', event => {
      if (!placed || session.visibilityState !== 'visible' || event.inputSource.hand || event.inputSource.targetRayMode !== 'tracked-pointer') return
      const aim = event.frame.getPose(event.inputSource.targetRaySpace, space)
      const hit = aim && hitFrom(aim)
      if (hit?.uv) panel.press(hit.uv.x * WIDTH, (1 - hit.uv.y) * HEIGHT)
    })
    void panel.list()
    renderer.setAnimationLoop((_time, frame) => {
      if (!frame) return
      const view = frame.getViewerPose(space)
      if (!placed && view) {
        const { position, orientation: head } = view.transform
        forward.set(0, 0, -1).applyQuaternion(orientation.set(head.x, head.y, head.z, head.w))
        forward.y = 0
        if (forward.lengthSq() < 0.001) forward.set(0, 0, -1)
        forward.normalize()
        surface.position.set(position.x, position.y - 0.08, position.z).addScaledVector(forward, 1.5)
        surface.rotation.y = Math.atan2(-forward.x, -forward.z)
        surface.updateMatrixWorld()
        placed = true
      }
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
        if (!placed || !aim || session.visibilityState !== 'visible') {
          pinch.forget(source)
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
        const hit = hitFrom(aim)
        if (!hit?.uv) continue
        cursor.visible = true
        cursor.position.copy(hit.point)
        cursor.quaternion.copy(surface.quaternion)
        if (pressed) panel.press(hit.uv.x * WIDTH, (1 - hit.uv.y) * HEIGHT)
      }
      for (const [source, cursor] of cursors) {
        if (seen.has(source)) continue
        pinch.forget(source)
        scene.remove(cursor)
        cursor.geometry.dispose()
        cursor.material.dispose()
        cursors.delete(source)
      }
      const message = mode === 'controllers'
        ? (tracked ? 'Контроллеры · наведите точку и нажмите курок' : 'Нет отслеживаемых контроллеров')
        : tracked ? 'Руки: ' + tracked + ' · Наведите точку и соедините большой и указательный пальцы'
        : 'Нет поз рук · включите отслеживание рук и покажите ладони'
      panel.setTracking(message)
      status(message)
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
