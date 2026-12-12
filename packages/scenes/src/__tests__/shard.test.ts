import { describe, it, expect } from 'vitest'
import { parseShard, selectShard, orderSceneFiles, shardFileSuffix } from '../shard.js'

describe('parseShard', () => {
  it('parses index/total', () => {
    expect(parseShard('2/4')).toEqual({ index: 2, total: 4 })
    expect(parseShard('1/1')).toEqual({ index: 1, total: 1 })
  })

  it.each([
    ['0/4', 'between 1 and 4'],
    ['5/4', 'between 1 and 4'],
    ['1/0', 'at least 1'],
    ['0/0', 'at least 1'],
    ['2', 'expects <index>/<total>'],
    ['a/b', 'expects <index>/<total>'],
    ['-1/4', 'expects <index>/<total>'],
    ['1.5/4', 'expects <index>/<total>'],
    ['', 'expects <index>/<total>'],
  ])('rejects %j', (value, message) => {
    expect(() => parseShard(value)).toThrow(message)
  })
})

describe('selectShard', () => {
  const scenes = Array.from({ length: 10 }, (_, k) => `scene-${k}`)

  it.each([1, 2, 3, 4, 7])('splits into %i disjoint shards that cover every scene', (total) => {
    const shards = Array.from({ length: total }, (_, i) => selectShard(scenes, { index: i + 1, total }))
    const all = shards.flat()
    expect(new Set(all).size).toBe(all.length)
    expect([...all].sort()).toEqual([...scenes].sort())
  })

  it('deals scenes round-robin', () => {
    expect(selectShard(scenes, { index: 2, total: 3 })).toEqual(['scene-1', 'scene-4', 'scene-7'])
  })

  it('leaves some shards empty when total exceeds the scene count', () => {
    const few = ['a', 'b']
    expect(selectShard(few, { index: 1, total: 4 })).toEqual(['a'])
    expect(selectShard(few, { index: 2, total: 4 })).toEqual(['b'])
    expect(selectShard(few, { index: 3, total: 4 })).toEqual([])
    expect(selectShard(few, { index: 4, total: 4 })).toEqual([])
  })

  it('selects the same scenes whatever order the files were listed in', () => {
    const declared: Record<string, string[]> = {
      '/p/scenetest/scenes/a.spec.ts': ['a1', 'a2'],
      '/p/scenetest/scenes/b.spec.md': ['b1'],
      '/p/scenetest/scenes/sub/c.spec.ts': ['c1', 'c2', 'c3'],
    }
    const registryFor = (files: string[]) => orderSceneFiles(files).flatMap((f) => declared[f])
    const files = Object.keys(declared)
    const shuffled = [files[2], files[0], files[1]]
    for (let index = 1; index <= 3; index++) {
      expect(selectShard(registryFor(shuffled), { index, total: 3 })).toEqual(
        selectShard(registryFor(files), { index, total: 3 })
      )
    }
  })
})

describe('shardFileSuffix', () => {
  it('names the shard, or nothing without one', () => {
    expect(shardFileSuffix({ index: 2, total: 4 })).toBe('-shard-2of4')
    expect(shardFileSuffix(undefined)).toBe('')
  })
})
