import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { RegisteredScene, ResolvedTeam, SceneReport } from '../types.js'

const sceneDelayByTeam = new Map<number, number>()

vi.mock('../scene.js', () => ({
  runScene: vi.fn(async (registered: RegisteredScene, session: { teamIndex: number }): Promise<SceneReport> => {
    await new Promise((r) => setTimeout(r, sceneDelayByTeam.get(session.teamIndex) ?? 0))
    return {
      name: registered.name,
      file: registered.file,
      status: 'completed',
      teamIndex: session.teamIndex,
      team: {},
      actors: {},
      assertions: [],
      warnings: [],
      consoleErrors: [],
      timeline: [],
      duration: 0,
    }
  }),
}))

const { runSwarm } = await import('../swarm.js')
const { TeamManager } = await import('../team-manager.js')

function makeTeamManager(teams: ResolvedTeam[]) {
  const manager = new TeamManager(teams)
  vi.spyOn(manager, 'createSession').mockImplementation(async (teamIndex: number) => ({
    teamIndex,
    getActors: () => new Map(),
    getActorDevice: () => undefined,
    close: async () => {},
  }) as never)
  return manager
}

const scene: RegisteredScene = { name: 'checkout', fn: async () => {}, file: 'scenes/checkout.spec.ts' }

/** Runs the swarm under fake timers; resolves to the report, the rejection, or `'hung'` if it never settles. */
async function runSwarmBounded(
  manager: InstanceType<typeof TeamManager>,
  registered: RegisteredScene,
  options: { repeats: number; concurrency?: number }
) {
  let outcome: unknown = 'hung'
  void runSwarm(
    [registered],
    manager,
    { repeats: options.repeats, concurrency: options.concurrency ?? Infinity },
    1000, 1000, 1000, undefined, 'manual'
  ).then((report) => { outcome = report }, (error) => { outcome = error })
  await vi.advanceTimersByTimeAsync(60_000)
  return outcome
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
  sceneDelayByTeam.clear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('runSwarm team acquisition', () => {
  it('finishes when team 1 still has tasks after team 0 goes idle', async () => {
    sceneDelayByTeam.set(0, 10)
    sceneDelayByTeam.set(1, 200)
    const manager = makeTeamManager([
      { actors: { user: { key: 'a' } }, meta: {} },
      { actors: { user: { key: 'b' } }, meta: {} },
    ])

    const report = await runSwarmBounded(manager, scene, { repeats: 2 })

    expect(report).not.toBe('hung')
    const details = (report as Awaited<ReturnType<typeof runSwarm>>).results[0].details
    expect(details.map((d) => `${d.teamIndex}:${d.repeat}`).sort()).toEqual(['0:0', '0:1', '1:0', '1:1'])
    expect(manager.availableCount).toBe(2)
  })

  it('finishes when only a non-zero team has the roles the scene needs', async () => {
    const manager = makeTeamManager([
      { actors: { user: { key: 'a' } }, meta: {} },
      { actors: { user: { key: 'b' }, admin: { key: 'c' } }, meta: {} },
    ])

    const report = await runSwarmBounded(manager, { ...scene, roles: ['user', 'admin'] }, { repeats: 1 })

    expect(report).not.toBe('hung')
    const details = (report as Awaited<ReturnType<typeof runSwarm>>).results[0].details
    expect(details.map((d) => d.teamIndex)).toEqual([1])
  })

  it('finishes when concurrency is lower than the team count', async () => {
    const manager = makeTeamManager([
      { actors: { user: { key: 'a' } }, meta: {} },
      { actors: { user: { key: 'b' } }, meta: {} },
    ])

    const report = await runSwarmBounded(manager, scene, { repeats: 1, concurrency: 1 })

    expect(report).not.toBe('hung')
    expect((report as Awaited<ReturnType<typeof runSwarm>>).results[0].runs).toBe(2)
  })
})
