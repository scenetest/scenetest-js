import { summarize } from './summarize.js'
import type { MergedShard, RunReport, SceneReport, ShardInfo } from './types.js'

export interface MergeInput {
  /** The report's file name, used in messages and in `shards[].source`. */
  source: string
  report: RunReport
}

export interface MergeResult {
  /** Null when no input was a shard report. */
  report: RunReport | null
  /** Problems that make the merged report incomplete or wrong. */
  errors: string[]
  /** Inputs left out on purpose, with the reason. */
  skipped: { source: string; reason: string }[]
}

/**
 * Join the reports of `--shard` runs into one report. Swarm reports and
 * reports that are already merges are skipped, so a whole report directory
 * can be passed in.
 */
export function mergeReports(inputs: readonly MergeInput[]): MergeResult {
  const errors: string[] = []
  const skipped: MergeResult['skipped'] = []
  const shardInputs: MergeInput[] = []

  for (const input of inputs) {
    const { source, report } = input
    if (!isReportShaped(report)) {
      errors.push(`${source} is not a scenetest run report`)
    } else if (report.swarm) {
      skipped.push({ source, reason: 'swarm report' })
    } else if (report.shards) {
      skipped.push({ source, reason: 'already a merged report' })
    } else if (!report.shard) {
      errors.push(`${source} has no shard. Only reports of runs with --shard can be merged.`)
    } else if (!isValidShard(report.shard)) {
      errors.push(`${source} has an invalid shard: ${JSON.stringify(report.shard)}`)
    } else {
      shardInputs.push(input)
    }
  }

  if (shardInputs.length === 0) {
    errors.push('No shard reports to merge.')
    return { report: null, errors, skipped }
  }

  errors.push(...checkShardSet(shardInputs))

  const scenes = shardInputs.flatMap((i) => i.report.scenes).sort(compareScenes)
  const shards: MergedShard[] = shardInputs
    .map(({ source, report }) => ({
      index: report.shard!.index,
      total: report.shard!.total,
      source,
      ...(report.runId !== undefined ? { runId: report.runId } : {}),
      duration: report.duration,
      ...(report.cancelled ? { cancelled: true } : {}),
    }))
    .sort((a, b) => a.index - b.index || compareStrings(a.source, b.source))

  const report: RunReport = {
    timestamp: latestTimestamp(shardInputs.map((i) => i.report.timestamp)),
    duration: Math.max(...shardInputs.map((i) => i.report.duration)),
    scenes,
    summary: summarize(scenes),
    ...(shards.some((s) => s.cancelled) ? { cancelled: true } : {}),
    shards,
  }
  return { report, errors, skipped }
}

function isReportShaped(value: unknown): value is RunReport {
  if (typeof value !== 'object' || value === null) return false
  const report = value as Record<string, unknown>
  return (
    Array.isArray(report.scenes) &&
    typeof report.duration === 'number' &&
    typeof report.timestamp === 'string'
  )
}

function isValidShard(shard: { index: unknown; total: unknown }): boolean {
  const { index, total } = shard
  return (
    Number.isInteger(index) &&
    Number.isInteger(total) &&
    (total as number) >= 1 &&
    (index as number) >= 1 &&
    (index as number) <= (total as number)
  )
}

function checkShardSet(inputs: readonly MergeInput[]): string[] {
  const byTotal = groupSources(inputs, (shard) => shard.total)
  if (byTotal.size > 1) {
    const counts = [...byTotal]
      .sort((a, b) => a[0] - b[0])
      .map(([total, sources]) => `${total} (${sources.join(', ')})`)
    return [`The shard reports disagree on the shard total: ${counts.join(' vs ')}`]
  }

  const [total] = byTotal.keys()
  const errors: string[] = []
  const byIndex = groupSources(inputs, (shard) => shard.index)
  for (const [index, sources] of [...byIndex].sort((a, b) => a[0] - b[0])) {
    if (sources.length > 1) {
      errors.push(`Shard ${index}/${total} appears ${sources.length} times: ${sources.join(', ')}`)
    }
  }
  const missing: string[] = []
  for (let index = 1; index <= total; index++) {
    if (!byIndex.has(index)) missing.push(`${index}/${total}`)
  }
  if (missing.length > 0) {
    errors.push(`Missing shard report(s): ${missing.join(', ')}`)
  }
  return errors
}

function groupSources(
  inputs: readonly MergeInput[],
  key: (shard: ShardInfo) => number
): Map<number, string[]> {
  const groups = new Map<number, string[]>()
  for (const { source, report } of inputs) {
    const k = key(report.shard!)
    groups.set(k, [...(groups.get(k) ?? []), source])
  }
  return groups
}

function compareScenes(a: SceneReport, b: SceneReport): number {
  return (
    compareStrings(a.file, b.file) ||
    (a.line ?? 0) - (b.line ?? 0) ||
    compareStrings(a.name, b.name)
  )
}

// Same code-unit order as the default `Array#sort`, which orders the files
// that shards are cut from. `localeCompare` can disagree with it.
function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function latestTimestamp(timestamps: string[]): string {
  return timestamps.reduce((latest, t) => (Date.parse(t) > Date.parse(latest) ? t : latest))
}
