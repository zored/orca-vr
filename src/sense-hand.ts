import * as THREE from 'three'

type Button = Pick<GamepadButton, 'value' | 'touched' | 'pressed'>
export function fingerPose(buttons: readonly Button[]) {
  const amount = (button?: Button) => button ? Math.max(0, Math.min(1, button.value || (button.pressed ? 1 : 0))) : 0
  const trigger = amount(buttons[0])
  const grip = amount(buttons[1])
  const thumbTouch = buttons.slice(2, 4).some(button => button.touched || button.pressed)
  return {
    trigger, grip,
    index: Math.max(trigger, buttons[0]?.touched ? .24 : 0),
    fingers: Math.max(grip, buttons[1]?.touched ? .2 : 0),
    thumb: Math.max(trigger * .85, thumbTouch ? .65 : .08),
  }
}

export class SenseHand {
  readonly root = new THREE.Group()
  readonly tip = new THREE.Object3D()
  private contacts: THREE.Object3D[] = []
  private sample = new THREE.Vector3()
  private front = false
  private fingers: THREE.Group[][] = []
  private sphere = new THREE.SphereGeometry(1, 14, 10)
  private material: THREE.MeshBasicMaterial
  private side: number

  constructor(handedness: XRHandedness) {
    this.side = handedness === 'left' ? -1 : 1
    this.material = new THREE.MeshBasicMaterial({ color: this.side < 0 ? '#c98768' : '#79b9b2' })
    const oval = (parent: THREE.Object3D, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(this.sphere, this.material)
      mesh.scale.set(x, y, z)
      parent.add(mesh)
      return mesh
    }
    oval(this.root, .042, .02, .053)
    oval(this.root, .031, .018, .031).position.z = .05
    const lengths = [.024, .03, .033, .031, .025]
    for (let f = 0; f < 5; f++) {
      const joints: THREE.Group[] = []
      let parent = this.root
      let length = lengths[f]
      for (let j = 0; j < 3; j++) {
        const joint = new THREE.Group()
        parent.add(joint)
        if (!j) {
          joint.position.set((f === 0 ? -.035 : -.028 + (f - 1) * .018) * this.side, -.001, f === 0 ? .006 : -.039)
        } else joint.position.z = -length
        if (j) length *= .78
        oval(joint, .0085, .009, length * .62).position.z = -length / 2
        joints.push(joint)
        parent = joint
      }
      const end = f === 1 ? this.tip : new THREE.Object3D()
      parent.add(end)
      end.position.z = -length
      this.contacts.push(end)
      this.fingers.push(joints)
    }
  }

  pose(buttons: readonly Button[]) {
    const pose = fingerPose(buttons)
    this.fingers.forEach((joints, f) => {
      const curl = f === 0 ? pose.thumb : f === 1 ? pose.index : pose.fingers
      joints[0].rotation.y = this.side * (f === 0 ? .92 - 1.42 * curl : (.045 * (2.5 - f)))
      joints.forEach((joint, j) => { joint.rotation.x = -(f === 0 ? .24 + .32 * curl : .05 + curl * (j === 0 ? 1 : 1.25)) })
    })
    return pose
  }

  penetration(panel: THREE.Group, width: number, height: number) {
    const palm = panel.worldToLocal(this.root.getWorldPosition(this.sample))
    const palmZ = palm.z
    if (palm.z >= 0) this.front = true
    if (!this.front) return 0
    let depth = Math.abs(palm.x) < width / 2 && Math.abs(palm.y) < height / 2 ? Math.max(0, .02 - palm.z) : 0
    for (const joint of this.contacts) {
      const point = panel.worldToLocal(joint.getWorldPosition(this.sample))
      if (Math.abs(point.x) <= width / 2 && Math.abs(point.y) <= height / 2) depth = Math.max(depth, .006 - point.z)
    }
    if (depth === 0 && palmZ < 0) this.front = false
    return depth
  }

  lost() { this.front = false; this.root.visible = false }

  dispose() { this.root.removeFromParent(); this.sphere.dispose(); this.material.dispose() }
}

export type Point = { x: number; y: number }
export class SenseGesture {
  private retracted = false
  private previous?: { x: number; y: number; z: number }
  private released = false
  private hold?: { start: Point; lastY: number; drag: boolean; key?: string }

  reset() {
    this.retracted = this.released = false
    this.previous = this.hold = undefined
  }

  retractRequired() { this.previous = undefined; this.retracted = false }

  contact(tip: { x: number; y: number; z: number }) {
    const previous = this.previous
    this.previous = { ...tip }
    if (tip.z > .016) this.retracted = true
    if (!this.retracted || !previous || tip.z > .006 || previous.z <= .006) return
    this.retracted = false
    const t = (previous.z - .006) / (previous.z - tip.z)
    return { x: previous.x + t * (tip.x - previous.x), y: previous.y + t * (tip.y - previous.y) }
  }

  grip(amount: number, point: Point | undefined, key: string | undefined, history: boolean) {
    let press: Point | undefined
    let scroll = 0
    if (amount < .3) {
      if (this.hold && !this.hold.drag && point && key && key === this.hold.key &&
          Math.hypot(point.x - this.hold.start.x, point.y - this.hold.start.y) < 42) press = point
      this.released = true
      this.hold = undefined
    } else if (this.released && amount > .65) {
      this.released = false
      if (point) this.hold = { start: point, lastY: point.y, drag: history, key }
    } else if (this.hold?.drag && point) {
      scroll = Math.trunc((this.hold.lastY - point.y) / 27)
      this.hold.lastY -= scroll * 27
    }
    return { press, scroll }
  }

  suppress() { this.hold = undefined; this.released = false }
}

export class GazeDwell {
  private key?: string
  private since = 0
  private fired = false

  update(key: string | undefined, time: number) {
    if (key !== this.key) { this.key = key; this.since = time; this.fired = false }
    const progress = key ? Math.min(1, (time - this.since) / 1200) : 0
    const activate = !!key && progress === 1 && !this.fired
    if (activate) this.fired = true
    return { progress, activate }
  }
}
