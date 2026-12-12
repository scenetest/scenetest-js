import type { ShardInfo } from './types.js'

/**
 * Parse a `--shard <i>/<n>` value. Shards are 1-based: `1/4` is the first of
 * four. Throws on anything else, with a message that names the bad part.
 */
export function parseShard(value: string): ShardInfo {
  const match = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(value)
  if (!match) {
    throw new Error(`--shard expects <index>/<total>, such as 1/4, but got "${value}"`)
  }
  const index = Number(match[1])
  const total = Number(match[2])
  if (total < 1) {
    throw new Error(`--shard ${value}: the total must be at least 1`)
  }
  if (index < 1 || index > total) {
    throw new Error(`--shard ${value}: the index must be between 1 and ${total}`)
  }
  return { index, total }
}

/**
 * Put scene files in the order every shard agrees on, whatever order the
 * caller listed them in. Registry order is this file order, then declaration
 * order within a file.
 */
export function orderSceneFiles(files: string[]): string[] {
  return [...files].sort()
}

/** Keep the scenes of one shard: scene `k` belongs to shard `k % total + 1`. */
export function selectShard<T>(scenes: readonly T[], shard: ShardInfo): T[] {
  return scenes.filter((_, k) => k % shard.total === shard.index - 1)
}

/** The report file name suffix for a shard, e.g. `-shard-2of4`. */
export function shardFileSuffix(shard: ShardInfo | undefined): string {
  return shard ? `-shard-${shard.index}of${shard.total}` : ''
}
