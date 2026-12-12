import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { TeamManager } from '../team-manager.js'
import { ConcurrentActorHandleImpl } from '../reactive.js'
import { setDashboardReporter, type DashboardReporter } from '../dashboard-reporter.js'
import type { AssertionResult, DashboardEvent, ResolvedTeam } from '../types.js'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type ReportFn = (result: AssertionResult) => void

/** A page whose exposed `__scenetest_report` the test can call. */
function mockPage() {
  const exposed: Record<string, ReportFn> = {}
  return {
    exposed,
    goto: vi.fn().mockResolvedValue(undefined),
    exposeFunction: vi.fn(async (name: string, fn: ReportFn) => {
      exposed[name] = fn
    }),
    on: vi.fn(),
    url: vi.fn().mockReturnValue('http://localhost:3000'),
    addInitScript: vi.fn().mockResolvedValue(undefined),
    evaluate: vi.fn().mockResolvedValue(undefined),
  }
}

function mockBrowser() {
  const pages: ReturnType<typeof mockPage>[] = []
  return {
    pages,
    newContext: vi.fn().mockImplementation(async () => ({
      newPage: vi.fn().mockImplementation(async () => {
        const page = mockPage()
        pages.push(page)
        return page
      }),
      close: vi.fn().mockResolvedValue(undefined),
    })),
    close: vi.fn().mockResolvedValue(undefined),
  }
}

const TEAMS: ResolvedTeam[] = [
  { actors: { user: { key: 'u0' } }, meta: { name: 'team-0' } },
  { actors: { user: { key: 'u1' } }, meta: { name: 'team-1' } },
]

async function sessionFor(teamIndex: number, sceneName: string | undefined) {
  const browser = mockBrowser()
  const manager = new TeamManager(TEAMS)
  manager.setBrowser(browser as any)
  const session = await manager.createSession(teamIndex, sceneName, 5000, 60000, 'http://localhost:3000')
  return { browser, session }
}

function assertion(description: string): AssertionResult {
  return { description, result: true, timestamp: 1 } as AssertionResult
}

let sent: DashboardEvent[]

beforeEach(() => {
  sent = []
  setDashboardReporter({ send: (event: DashboardEvent) => sent.push(event) } as unknown as DashboardReporter)
})

afterEach(() => {
  setDashboardReporter(null)
})

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('scene events carry scene and teamIndex', () => {
  it('stamps assertions from a test() actor page', async () => {
    const { browser, session } = await sessionFor(1, 'checkout')
    await session.getActor('user')

    browser.pages[0].exposed.__scenetest_report(assertion('cart is not empty'))

    expect(sent).toEqual([
      expect.objectContaining({
        type: 'assertion',
        actor: 'user',
        description: 'cart is not empty',
        scene: 'checkout',
        teamIndex: 1,
      }),
    ])
    expect(session.assertions).toHaveLength(1)
  })

  it('stamps assertions from a scene() actor page', async () => {
    const { browser, session } = await sessionFor(1, 'checkout')
    await session.createPage('user')

    browser.pages[0].exposed.__scenetest_report(assertion('cart is not empty'))

    expect(sent).toEqual([
      expect.objectContaining({ type: 'assertion', scene: 'checkout', teamIndex: 1 }),
    ])
  })

  it('stamps assertions from a page made by switchDevice', async () => {
    const { browser, session } = await sessionFor(0, 'login')
    const factory = session.createPageFactory('user')
    await factory(null)

    browser.pages[0].exposed.__scenetest_report(assertion('form is visible'))

    expect(sent).toEqual([
      expect.objectContaining({ type: 'assertion', scene: 'login', teamIndex: 0 }),
    ])
  })

  it('stamps action:start and action:end from a test() actor', async () => {
    const { session } = await sessionFor(1, 'checkout')
    const actor = await session.getActor('user')

    await actor.do(async () => {})

    expect(sent).toEqual([
      expect.objectContaining({ type: 'action:start', actor: 'user', action: 'do', scene: 'checkout', teamIndex: 1 }),
      expect.objectContaining({ type: 'action:end', actor: 'user', action: 'do', scene: 'checkout', teamIndex: 1 }),
    ])
  })

  it('stamps action:start and a failing action:end from a scene() actor', async () => {
    const { session } = await sessionFor(1, 'checkout')
    const actor = new ConcurrentActorHandleImpl(
      'user',
      session.getActorConfig('user'),
      mockPage() as any,
      session.getMessageBus(),
      session.timeline,
      session.warnings,
      session.consoleErrors,
      session.sendEvent,
      5000,
      60000
    )

    actor.do(async () => {
      throw new Error('boom')
    })
    await expect(actor.drain()).rejects.toThrow('boom')

    expect(sent).toEqual([
      expect.objectContaining({ type: 'action:start', actor: 'user', action: 'do', scene: 'checkout', teamIndex: 1 }),
      expect.objectContaining({ type: 'action:end', error: 'boom', scene: 'checkout', teamIndex: 1 }),
    ])
  })
})

describe('scene events without a scene name', () => {
  it('leaves events unstamped, as swarm sessions need', async () => {
    const { browser, session } = await sessionFor(1, undefined)
    await session.getActor('user')

    browser.pages[0].exposed.__scenetest_report(assertion('cart is not empty'))

    expect(sent).toHaveLength(1)
    expect(sent[0]).not.toHaveProperty('scene')
    expect(sent[0]).not.toHaveProperty('teamIndex')
  })
})
