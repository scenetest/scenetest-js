import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { runScene } from '../scene.js'
import type { TeamSession } from '../team-manager.js'
import type { RegisteredScene } from '../types.js'

function fakeSession(): TeamSession {
  return {
    teamIndex: 0,
    meta: {},
    getActor: async () => {
      throw new Error('no actors in this test')
    },
    getActors: () => new Map(),
    assertions: [],
    warnings: [],
    consoleErrors: [],
    timeline: [],
  } as unknown as TeamSession
}

function sceneOf(fn: RegisteredScene['fn']): RegisteredScene {
  return { name: 'timer test', file: 'timer.spec.ts', fn } as RegisteredScene
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('runScene timeout timer', () => {
  it('leaves no pending timer after a passing scene', async () => {
    const report = await runScene(sceneOf(async () => {}), fakeSession(), 120_000)
    expect(report.status).toBe('completed')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('leaves no pending timer after a failing scene', async () => {
    const report = await runScene(
      sceneOf(async () => {
        throw new Error('boom')
      }),
      fakeSession(),
      120_000
    )
    expect(report.status).toBe('failed')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('still reports a timeout when the scene outlives it', async () => {
    const pending = runScene(sceneOf(() => new Promise<void>(() => {})), fakeSession(), 1_000)
    await vi.advanceTimersByTimeAsync(1_000)
    const report = await pending
    expect(report.status).toBe('timeout')
    expect(report.error).toBe('Scene timeout after 1000ms')
    expect(vi.getTimerCount()).toBe(0)
  })
})
