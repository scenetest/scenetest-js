import { describe, it, expect } from 'vitest'
import { mergeReports, type MergeInput } from '../merge-reports.js'
import { summarize } from '../summarize.js'
import type { RunReport, SceneReport, ShardInfo } from '../types.js'

function scene(name: string, file: string, line: number, overrides: Partial<SceneReport> = {}): SceneReport {
  return {
    name,
    file,
    line,
    status: 'completed',
    teamIndex: 0,
    team: {},
    actors: {},
    assertions: [],
    warnings: [],
    consoleErrors: [],
    timeline: [],
    duration: 10,
    ...overrides,
  }
}

function shardReport(
  shard: ShardInfo | undefined,
  scenes: SceneReport[],
  extra: Partial<RunReport> = {}
): RunReport {
  return {
    timestamp: '2026-12-01T10:00:00.000Z',
    duration: 100,
    scenes,
    summary: summarize(scenes),
    shard,
    runId: `run-${shard?.index}`,
    ...extra,
  }
}

const assertion = (result: boolean) => ({ result, description: 'd', actor: 'user', timestamp: 0 }) as SceneReport['assertions'][number]

describe('mergeReports', () => {
  it('recomputes the summary and joins the shards', () => {
    const inputs: MergeInput[] = [
      {
        source: 'report-1-shard-1of2.json',
        report: shardReport({ index: 1, total: 2 }, [
          scene('a', '/s/a.spec.ts', 1, { assertions: [assertion(true), assertion(false)] }),
        ], { duration: 300, timestamp: '2026-12-01T10:05:00.000Z' }),
      },
      {
        source: 'report-2-shard-2of2.json',
        report: shardReport({ index: 2, total: 2 }, [
          scene('b', '/s/b.spec.ts', 1, { status: 'failed', consoleErrors: [{ actor: 'user', message: 'x', type: 'error', timestamp: 0 }] as SceneReport['consoleErrors'] }),
        ], { duration: 200, timestamp: '2026-12-01T10:09:00.000Z' }),
      },
    ]
    const { report, errors, skipped } = mergeReports(inputs)
    expect(errors).toEqual([])
    expect(skipped).toEqual([])
    expect(report!.summary).toEqual({
      scenes: 2,
      completed: 1,
      failed: 1,
      assertions: { total: 2, passed: 1, failed: 1 },
      warnings: 0,
      consoleErrors: 1,
    })
    expect(report!.duration).toBe(300)
    expect(report!.timestamp).toBe('2026-12-01T10:09:00.000Z')
    expect(report!.runId).toBeUndefined()
    expect(report!.shard).toBeUndefined()
    expect(report!.shards).toEqual([
      { index: 1, total: 2, source: 'report-1-shard-1of2.json', runId: 'run-1', duration: 300 },
      { index: 2, total: 2, source: 'report-2-shard-2of2.json', runId: 'run-2', duration: 200 },
    ])
  })

  it('orders scenes by file, then line, then name, whatever the input order', () => {
    const shard1 = shardReport({ index: 1, total: 2 }, [
      scene('z', '/s/b.spec.ts', 5),
      scene('late', '/s/a.spec.ts', 20),
    ])
    const shard2 = shardReport({ index: 2, total: 2 }, [
      scene('y', '/s/b.spec.ts', 5),
      scene('early', '/s/a.spec.ts', 3),
    ])
    const expected = ['early', 'late', 'y', 'z']
    const forward = mergeReports([{ source: '1', report: shard1 }, { source: '2', report: shard2 }])
    const backward = mergeReports([{ source: '2', report: shard2 }, { source: '1', report: shard1 }])
    expect(forward.report!.scenes.map((s) => s.name)).toEqual(expected)
    expect(backward.report!.scenes.map((s) => s.name)).toEqual(expected)
  })

  it('skips swarm reports and merged reports', () => {
    const swarm = shardReport({ index: 1, total: 1 }, [], { swarm: {} as RunReport['swarm'] })
    const merged = shardReport(undefined, [], { shards: [] })
    const { report, errors, skipped } = mergeReports([
      { source: 'swarm.json', report: swarm },
      { source: 'merged.json', report: merged },
      { source: 'shard.json', report: shardReport({ index: 1, total: 1 }, [scene('a', '/a', 1)]) },
    ])
    expect(errors).toEqual([])
    expect(skipped).toEqual([
      { source: 'swarm.json', reason: 'swarm report' },
      { source: 'merged.json', reason: 'already a merged report' },
    ])
    expect(report!.summary.scenes).toBe(1)
  })

  it('reports missing shards', () => {
    const { errors } = mergeReports([
      { source: 'a.json', report: shardReport({ index: 2, total: 4 }, []) },
    ])
    expect(errors).toEqual(['Missing shard report(s): 1/4, 3/4, 4/4'])
  })

  it('reports duplicate shards', () => {
    const { errors } = mergeReports([
      { source: 'a.json', report: shardReport({ index: 1, total: 2 }, []) },
      { source: 'b.json', report: shardReport({ index: 1, total: 2 }, []) },
      { source: 'c.json', report: shardReport({ index: 2, total: 2 }, []) },
    ])
    expect(errors).toEqual(['Shard 1/2 appears 2 times: a.json, b.json'])
  })

  it('reports shards whose totals differ', () => {
    const { errors } = mergeReports([
      { source: 'a.json', report: shardReport({ index: 1, total: 2 }, []) },
      { source: 'b.json', report: shardReport({ index: 2, total: 3 }, []) },
    ])
    expect(errors).toEqual(['The shard reports disagree on the shard total: 2 (a.json) vs 3 (b.json)'])
  })

  it('rejects reports without a shard and invalid shards', () => {
    const { errors } = mergeReports([
      { source: 'plain.json', report: shardReport(undefined, []) },
      { source: 'bad.json', report: shardReport({ index: 3, total: 2 }, []) },
      { source: 'ok.json', report: shardReport({ index: 1, total: 1 }, []) },
    ])
    expect(errors).toEqual([
      'plain.json has no shard. Only reports of runs with --shard can be merged.',
      'bad.json has an invalid shard: {"index":3,"total":2}',
    ])
  })

  it('rejects inputs that are not run reports', () => {
    const { errors } = mergeReports([
      { source: 'null.json', report: null as unknown as RunReport },
      { source: 'noscenes.json', report: { duration: 1, timestamp: 't' } as unknown as RunReport },
      { source: 'ok.json', report: shardReport({ index: 1, total: 1 }, []) },
    ])
    expect(errors).toEqual([
      'null.json is not a scenetest run report',
      'noscenes.json is not a scenetest run report',
    ])
  })

  it('returns no report when nothing is a shard report', () => {
    const { report, errors } = mergeReports([])
    expect(report).toBeNull()
    expect(errors).toEqual(['No shard reports to merge.'])
  })

  it('marks the merge cancelled when any shard was cancelled', () => {
    const { report } = mergeReports([
      { source: 'a.json', report: shardReport({ index: 1, total: 2 }, [], { cancelled: true }) },
      { source: 'b.json', report: shardReport({ index: 2, total: 2 }, [], { cancelled: false }) },
    ])
    expect(report!.cancelled).toBe(true)
    expect(report!.shards!.map((s) => s.cancelled)).toEqual([true, undefined])
  })
})
