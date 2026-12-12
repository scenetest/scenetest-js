import { describe, it, expect, vi, beforeEach } from 'vitest'
import { runScene, sceneRegistry, setCurrentFile, test as sequentialTest } from '../scene.js'
import { scene } from '../reactive.js'
import { parseMarkdownScenes, registerMarkdownScenes } from '../markdown-scene.js'
import { MessageBus } from '../message-bus.js'
import type { TeamSession } from '../team-manager.js'

function fakeSession(teamIndex: number) {
  const bus = new MessageBus()
  const session = {
    bus,
    teamIndex,
    meta: { name: `team-${teamIndex}` },
    getActor: async () => {
      throw new Error('no sequential actors in this test')
    },
    getActors: () => new Map(),
    getActorConfig: vi.fn((role: string) => ({ key: `${role}-${teamIndex}`, username: role })),
    getTeamConfig: vi.fn(() => ({
      bob: { key: `bob-${teamIndex}`, username: `bob-of-team-${teamIndex}` },
    })),
    getNavigationMode: () => undefined,
    getFuzzyFingers: () => false,
    getMessageBus: () => bus,
    getErrorSelectors: () => [],
    createPage: vi.fn(async () => ({})),
    createPageFactory: () => async () => ({}),
    sendEvent: () => {},
    actionTimeout: 5000,
    warnAfter: 60_000,
    assertions: [],
    warnings: [],
    consoleErrors: [],
    timeline: [],
  }
  return session
}

function asSession(fake: ReturnType<typeof fakeSession>): TeamSession {
  return fake as unknown as TeamSession
}

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((r) => (resolve = r))
  return { promise, resolve }
}

beforeEach(() => {
  sceneRegistry.length = 0
  setCurrentFile('session.spec.ts')
})

describe('runScene passes each scene its own session', () => {
  it('scene(): an actor created after an await comes from the scene’s own session', async () => {
    const gateA = deferred()
    const gateB = deferred()
    scene('A', async ({ actor }) => {
      await gateA.promise
      actor('user')
    })
    scene('B', async ({ actor }) => {
      await gateB.promise
      actor('user')
    })
    const [sceneA, sceneB] = sceneRegistry
    const sessionA = fakeSession(0)
    const sessionB = fakeSession(1)

    const runA = runScene(sceneA, asSession(sessionA), 5_000)
    const runB = runScene(sceneB, asSession(sessionB), 5_000)
    // B resumes first while A is still parked, so both bodies overlap.
    gateB.resolve()
    await runB
    gateA.resolve()
    const [reportA, reportB] = await Promise.all([runA, runB])

    expect(reportA.status).toBe('completed')
    expect(reportB.status).toBe('completed')
    expect(sessionA.getActorConfig).toHaveBeenCalledTimes(1)
    expect(sessionB.getActorConfig).toHaveBeenCalledTimes(1)
    expect(sessionA.createPage).toHaveBeenCalledTimes(1)
    expect(sessionB.createPage).toHaveBeenCalledTimes(1)
  })

  it('markdown scenes interpolate from their own session’s team config', async () => {
    // bob is not a block in this scene, so [bob.username] resolves only through the team config.
    const md = ['# Overlap', '', 'user:', '- emit [bob.username]'].join('\n')
    registerMarkdownScenes(parseMarkdownScenes(md), 'overlap.spec.md')
    const [registered] = sceneRegistry
    const sessionA = fakeSession(0)
    const sessionB = fakeSession(1)

    const [reportA, reportB] = await Promise.all([
      runScene(registered, asSession(sessionA), 5_000),
      runScene(registered, asSession(sessionB), 5_000),
    ])

    expect(reportA.error).toBeUndefined()
    expect(reportB.error).toBeUndefined()
    expect(sessionA.bus.hasEmitted('bob-of-team-0')).toBe(true)
    expect(sessionA.bus.hasEmitted('bob-of-team-1')).toBe(false)
    expect(sessionB.bus.hasEmitted('bob-of-team-1')).toBe(true)
    expect(sessionB.bus.hasEmitted('bob-of-team-0')).toBe(false)
    expect(sessionA.createPage).toHaveBeenCalledTimes(1)
    expect(sessionB.createPage).toHaveBeenCalledTimes(1)
  })

  it('user scene functions receive only their context', async () => {
    const argCounts: number[] = []
    sequentialTest('sequential', async (...args) => {
      argCounts.push(args.length)
    })
    scene('reactive', (...args) => {
      argCounts.push(args.length)
    })
    for (const registered of sceneRegistry) {
      await runScene(registered, asSession(fakeSession(0)), 5_000)
    }
    expect(argCounts).toEqual([1, 1])
  })
})
