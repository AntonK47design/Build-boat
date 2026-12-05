// Non-compat Rapier: the WASM is a separate file, instantiated when this module loads (top-level await)
import * as RAPIER from '@dimforge/rapier3d'

export { RAPIER }
export type World = RAPIER.World

export const FIXED_DT = 1 / 60

/** Kept for the boot sequence: the WASM is already initialized once this module has loaded. */
export async function initPhysics(): Promise<void> {}

/** Collider user data: what a collider represents. */
export type ColliderTag =
  | { kind: 'block'; index: number }
  | { kind: 'bank' }
  | { kind: 'bed' }
  | { kind: 'obstacle'; damage?: number; mult?: number; swing?: boolean }
  | { kind: 'debris' }
  | { kind: 'ramp' }

export class Physics {
  world: RAPIER.World
  events: RAPIER.EventQueue
  tags = new Map<number, ColliderTag>()

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
    this.world.timestep = FIXED_DT
    this.events = new RAPIER.EventQueue(true)
  }

  tag(c: RAPIER.Collider, t: ColliderTag) {
    this.tags.set(c.handle, t)
  }

  untag(c: RAPIER.Collider) {
    this.tags.delete(c.handle)
  }

  step() {
    this.world.step(this.events)
  }
}
