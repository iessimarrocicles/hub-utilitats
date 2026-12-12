import { describe, expect, it } from 'vitest'
import { dockerRunCommand, imageTag, parseRenderLine, rewriteLocalUrls, splitLines } from './titan.ts'

describe('rewriteLocalUrls', () => {
  it('fa que les URL del servidor local passen pel túnel', () => {
    const input = {
      audio: 'http://127.0.0.1:8787/files/explainers/a/s1.mp3',
      nested: [{ clip: 'http://localhost:8787/files/clips/x.mp4' }],
      other: 'http://127.0.0.1:9000/no',
      n: 3,
    }
    expect(rewriteLocalUrls(input, 8787, 21000)).toEqual({
      audio: 'http://127.0.0.1:21000/files/explainers/a/s1.mp3',
      nested: [{ clip: 'http://127.0.0.1:21000/files/clips/x.mp4' }],
      other: 'http://127.0.0.1:9000/no',
      n: 3,
    })
  })

  it('no confon un port que comença igual', () => {
    expect(rewriteLocalUrls({ u: 'http://127.0.0.1:87870/a' }, 8787, 21000)).toEqual({ u: 'http://127.0.0.1:87870/a' })
  })
})

describe('parseRenderLine', () => {
  it('llig el progrés', () => {
    expect(parseRenderLine('PROGRESS 120 5773 0.0207')).toEqual({ kind: 'progress', rendered: 120, total: 5773, progress: 0.0207 })
  })
  it('llig el total i el final', () => {
    expect(parseRenderLine('TOTAL 5773')).toEqual({ kind: 'total', total: 5773 })
    expect(parseRenderLine('DONE')).toEqual({ kind: 'done' })
  })
  it('ignora la resta', () => {
    expect(parseRenderLine('warning: algo')).toBeNull()
  })
})

describe('splitLines', () => {
  it('guarda el tros de línia que encara no ha acabat', () => {
    expect(splitLines('PROGRESS 1 10 0.1\nPROG')).toEqual({ lines: ['PROGRESS 1 10 0.1'], rest: 'PROG' })
    expect(splitLines('A\r\nB\n')).toEqual({ lines: ['A', 'B'], rest: '' })
  })
})

describe('dockerRunCommand', () => {
  const cmd = dockerRunCommand({ jobId: 'ab12cd34', bundleHash: '1c16612be03c', image: 'hub-render:4.0.545-0a1b2c', cores: 48 })
  it('limita els nuclis i no corre com a root', () => {
    expect(cmd).toContain('--cpus 48')
    expect(cmd).toContain('-e CONCURRENCY=48')
    expect(cmd).toContain('--user "$(id -u):$(id -g)"')
  })
  it('munta el paquet i la carpeta de la feina', () => {
    expect(cmd).toContain('-v "$HOME/hub-render/bundles/1c16612be03c":/bundle:ro')
    expect(cmd).toContain('-v "$HOME/hub-render/jobs/ab12cd34":/job')
    expect(cmd).toContain('--name hub-render-ab12cd34')
    expect(cmd).toContain('--network host')
  })
  it('rebutja identificadors estranys', () => {
    expect(() => dockerRunCommand({ jobId: 'a;rm -rf /', bundleHash: 'x', image: 'i', cores: 1 })).toThrow()
  })
})

describe('imageTag', () => {
  it('depén de la versió de Remotion i dels fitxers de la imatge', () => {
    const a = imageTag('4.0.545', 'Dockerfile A', 'render A')
    expect(a).toMatch(/^hub-render:4\.0\.545-[0-9a-f]{8}$/)
    expect(imageTag('4.0.545', 'Dockerfile B', 'render A')).not.toBe(a)
  })
})
