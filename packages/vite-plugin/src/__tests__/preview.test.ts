import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import type { AddressInfo } from 'net'
import { preview, type PreviewServer } from 'vite'
import { scenetest, type ScenetestPluginOptions } from '../index.js'
import { SERVER_CHECK_NEEDS_DEV_SERVER } from '../middleware.js'

// Real `vite preview` servers over a fake build output, so the mode that
// `vite preview` resolves (and the plugin's guard on it) is Vite's own.

let root: string
let servers: PreviewServer[]

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'scenetest-preview-'))
  fs.mkdirSync(path.join(root, 'dist'))
  fs.writeFileSync(path.join(root, 'dist', 'index.html'), '<!doctype html><title>app</title>')
  servers = []
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(async () => {
  await Promise.all(servers.map((s) => s.close()))
  vi.restoreAllMocks()
  fs.rmSync(root, { recursive: true, force: true })
})

async function startPreview(
  mode: string | undefined,
  options: ScenetestPluginOptions = {}
): Promise<string> {
  const server = await preview({
    root,
    mode,
    configFile: false,
    logLevel: 'silent',
    plugins: [scenetest(options)],
    preview: { port: 0, host: '127.0.0.1' },
  })
  servers.push(server)
  const { port } = server.httpServer.address() as AddressInfo
  return `http://127.0.0.1:${port}`
}

function postRun(base: string): Promise<Response> {
  return fetch(`${base}/__scenetest/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'check-1', title: 'Email check', data: null }),
  })
}

describe('vite preview', () => {
  it('mounts the scenetest routes when the preview runs in a non-production mode', async () => {
    const base = await startPreview('test')

    const runs = await fetch(`${base}/__scenetest/runs`)
    expect(runs.status).toBe(200)
    expect(await runs.json()).toMatchObject({ runs: [] })
  })

  it('answers serverCheck() with a fail result that names the dev server', async () => {
    const base = await startPreview('test')

    const res = await postRun(base)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.results).toHaveLength(1)
    expect(body.results[0].type).toBe('fail')
    expect(body.results[0].description).toBe(`Email check: ${SERVER_CHECK_NEEDS_DEV_SERVER}`)
  })

  it('mounts nothing when the preview runs without --mode, which Vite resolves to production', async () => {
    const base = await startPreview(undefined)

    expect((await postRun(base)).status).toBe(404)
    const runs = await fetch(`${base}/__scenetest/runs`)
    expect(runs.headers.get('content-type')).not.toContain('application/json')
  })

  it('mounts nothing in production mode, even in demo mode', async () => {
    const base = await startPreview('production', { demo: true })

    expect((await postRun(base)).status).toBe(404)
  })

  it('mounts nothing when strip is forced in a non-production mode', async () => {
    const base = await startPreview('test', { strip: true })

    expect((await postRun(base)).status).toBe(404)
  })
})

describe('vite preview without a build output', () => {
  it('still fails with the missing-directory error', async () => {
    fs.rmSync(path.join(root, 'dist'), { recursive: true })

    await expect(startPreview('test')).rejects.toThrow('Did you build your project?')
  })
})
