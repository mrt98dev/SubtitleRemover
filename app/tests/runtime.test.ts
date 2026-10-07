import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as tar from 'tar'
import { describe, expect, it } from 'vitest'
import { RuntimeManager } from '../src/main/runtime'
import type { RuntimeManifest } from '../src/main/manifest'
import type { SetupProgress } from '@shared/types'

const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex')

async function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'rt-'))
  const stage = join(root, 'stage')
  mkdirSync(join(stage, 'python', 'bin'), { recursive: true })
  writeFileSync(join(stage, 'python', 'bin', 'python3'), '#!/bin/sh\n', { mode: 0o755 })
  const archive = join(root, 'pack.tar.gz')
  await tar.c({ gzip: true, file: archive, cwd: stage }, ['python'])
  const packBuf = readFileSync(archive)
  const model = Buffer.from('model-bytes')
  writeFileSync(join(root, 'model.bin'), model)
  const manifest: RuntimeManifest = {
    schema: 1,
    runtimeVersion: '1.0.0',
    packs: { 'mac-arm64-mps': { version: '1.0.0', size: packBuf.length, sha256: sha(packBuf), urls: [pathToFileURL(archive).href] } },
    models: {
      sttn: { required: true, files: [{ path: 'sttn/x.pth', size: model.length, sha256: sha(model), urls: [pathToFileURL(join(root, 'model.bin')).href] }] },
      extra: { required: false, files: [{ path: 'extra/y.pth', size: 1, sha256: 'x', urls: [] }] }
    }
  }
  const rm = new RuntimeManager({
    runtimeDir: join(root, 'runtime'),
    modelsDir: join(root, 'models'),
    manifest,
    platform: 'darwin',
    arch: 'arm64',
    recommendedPack: 'mac-arm64-mps'
  })
  return { root, rm, total: packBuf.length + model.length }
}

describe('RuntimeManager', () => {
  it('reports missing before install', async () => {
    const { rm, total } = await fixture()
    const s = rm.status(null)
    expect(s).toMatchObject({ runtime: 'missing', pack: 'mac-arm64-mps', ready: false, requiredModels: ['sttn'], downloadSize: total })
    expect(s.models).toEqual({ sttn: false, extra: false })
    expect(rm.pythonPath('mac-arm64-mps')).toBeNull()
  })

  it('installs pack and models', async () => {
    const { root, rm, total } = await fixture()
    const events: SetupProgress[] = []
    await rm.install('mac-arm64-mps', ['sttn'], (p) => events.push(p))
    const s = rm.status(null)
    expect(s).toMatchObject({ runtime: 'installed', ready: true, downloadSize: 0 })
    expect(existsSync(join(root, 'models', 'sttn', 'x.pth'))).toBe(true)
    expect(rm.pythonPath('mac-arm64-mps')).toBe(join(root, 'runtime', 'mac-arm64-mps', 'python', 'bin', 'python3'))
    expect(existsSync(join(root, 'runtime', 'downloads', 'mac-arm64-mps-1.0.0.tar.gz'))).toBe(false)
    expect(events.map((e) => e.phase)).toContain('extract')
    expect(events.at(-1)).toMatchObject({ phase: 'done', overallReceived: total })
    const overall = events.filter((e) => e.phase === 'download').map((e) => e.overallReceived)
    expect(overall).toEqual([...overall].sort((a, b) => a - b))
  })

  it('dev python short-circuits runtime', async () => {
    const { root, rm } = await fixture()
    const py = join(root, 'venv-python')
    writeFileSync(py, '')
    const dev = new RuntimeManager({ ...(rm as unknown as { opts: ConstructorParameters<typeof RuntimeManager>[0] }).opts, devPython: py })
    expect(dev.status(null).runtime).toBe('dev')
    expect(dev.pythonPath(null)).toBe(py)
    expect(dev.plan('mac-arm64-mps', []).length).toBe(0)
  })

  it('only lists packs with sha256 for this platform', async () => {
    const { rm } = await fixture()
    expect(rm.availablePacks()).toEqual(['mac-arm64-mps'])
  })
})
