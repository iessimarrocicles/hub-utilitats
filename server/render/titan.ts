import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { createWriteStream, readFileSync } from 'node:fs'
import { rm, stat } from 'node:fs/promises'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PORT, ROOT } from '../config.ts'
import { run, runOk } from '../lib/run.ts'

/**
 * Render dels vídeos al servidor TITAN.
 *
 * El hub puja el paquet de Remotion (una vegada per versió) i les dades del vídeo, i llança un
 * contenidor amb Chrome i Remotion limitat a HUB_TITAN_RENDER_CORES nuclis. Els àudios, les captures
 * i els clips no es copien: el contenidor els llig del hub per un túnel SSH invers, que només deixa
 * passar lectures de /files/. Quan acaba, el hub descarrega el MP4 i continua en local.
 */
export const TITAN_RENDER = process.env.HUB_TITAN_RENDER !== '0'
export const TITAN_RENDER_CORES = Math.max(1, Number(process.env.HUB_TITAN_RENDER_CORES ?? 48))
const TITAN_HOST = process.env.HUB_TITAN_SSH ?? 'titan'
const SSH_OPTS = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10']
const DOCKER_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'docker')
const SAFE = /^[A-Za-z0-9._:-]+$/

// --- Funcions pures ------------------------------------------------------------

/** Canvia les URL del servidor local per les del túnel, en qualsevol punt de les dades. */
export function rewriteLocalUrls<T>(data: T, localPort: number, remotePort: number): T {
  const re = new RegExp(`http://(?:127\\.0\\.0\\.1|localhost):${localPort}(?![0-9])`, 'g')
  return JSON.parse(JSON.stringify(data).replace(re, `http://127.0.0.1:${remotePort}`)) as T
}

export type RenderLine =
  | { kind: 'total'; total: number }
  | { kind: 'progress'; rendered: number; total: number; progress: number }
  | { kind: 'done' }

export function parseRenderLine(line: string): RenderLine | null {
  const t = line.trim()
  if (t === 'DONE') return { kind: 'done' }
  let m = /^TOTAL (\d+)$/.exec(t)
  if (m) return { kind: 'total', total: Number(m[1]) }
  m = /^PROGRESS (\d+) (\d+) ([\d.]+)$/.exec(t)
  if (m) return { kind: 'progress', rendered: Number(m[1]), total: Number(m[2]), progress: Number(m[3]) }
  return null
}

export function splitLines(buffer: string): { lines: string[]; rest: string } {
  const parts = buffer.split(/\r?\n/)
  const rest = parts.pop() ?? ''
  return { lines: parts, rest }
}

export function imageTag(remotionVersion: string, dockerfile: string, script: string): string {
  const h = createHash('sha1').update(dockerfile).update('\0').update(script).digest('hex').slice(0, 8)
  return `hub-render:${remotionVersion}-${h}`
}

export function dockerRunCommand(o: { jobId: string; bundleHash: string; image: string; cores: number }): string {
  for (const v of [o.jobId, o.bundleHash, o.image]) if (!SAFE.test(v)) throw new Error(`Identificador no vàlid: ${v}`)
  const cores = Math.max(1, Math.floor(o.cores))
  return [
    'docker run --rm',
    `--name hub-render-${o.jobId}`,
    '--network host',
    `--cpus ${cores}`,
    '--shm-size 2g',
    '--user "$(id -u):$(id -g)"',
    `-e CONCURRENCY=${cores}`,
    `-v "$HOME/hub-render/bundles/${o.bundleHash}":/bundle:ro`,
    `-v "$HOME/hub-render/jobs/${o.jobId}":/job`,
    o.image,
  ].join(' ')
}

// --- SSH -----------------------------------------------------------------------

const ssh = (cmd: string, opts: Parameters<typeof run>[2] = {}) => runOk('ssh', [...SSH_OPTS, TITAN_HOST, cmd], opts)

/** Envia la sortida d'un programa local a una ordre remota. */
function pipeToRemote(local: { cmd: string; args: string[]; cwd: string }, remoteCmd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const src = spawn(local.cmd, local.args, { cwd: local.cwd, windowsHide: true })
    const dst = spawn('ssh', [...SSH_OPTS, TITAN_HOST, remoteCmd], { windowsHide: true })
    let err = ''
    src.stderr.on('data', (d) => (err += d))
    dst.stderr.on('data', (d) => (err += d))
    src.on('error', reject)
    dst.on('error', reject)
    dst.stdin.on('error', () => {})
    src.stdout.pipe(dst.stdin)
    let srcCode: number | null = null
    src.on('close', (c) => (srcCode = c))
    dst.on('close', (c) => {
      if (c === 0 && (srcCode ?? 0) === 0) resolve()
      else reject(new Error(`No s'ha pogut copiar a TITAN: ${err.trim().split('\n').slice(-3).join(' ')}`))
    })
  })
}

/** Descarrega un fitxer remot. */
function downloadFromRemote(remoteFile: string, local: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const out = createWriteStream(local)
    const p = spawn('ssh', [...SSH_OPTS, TITAN_HOST, `cat "${remoteFile}"`], { windowsHide: true })
    let err = ''
    p.stderr.on('data', (d) => (err += d))
    p.on('error', reject)
    p.stdout.pipe(out)
    p.on('close', (c) => {
      out.end(() => (c === 0 ? resolve() : reject(new Error(`No s'ha pogut descarregar el vídeo de TITAN: ${err.trim()}`))))
    })
  })
}

let reachable: { ok: boolean; at: number } | null = null

/** TITAN respon per SSH? (es recorda un minut) */
export async function titanReachable(): Promise<boolean> {
  if (reachable && Date.now() - reachable.at < 60_000) return reachable.ok
  const r = await run('ssh', [...SSH_OPTS.slice(0, 2), '-o', 'ConnectTimeout=5', TITAN_HOST, 'docker version --format ok'], { timeoutMs: 15_000 }).catch(() => null)
  reachable = { ok: !!r && r.code === 0 && r.stdout.trim() === 'ok', at: Date.now() }
  return reachable.ok
}

// --- Imatge i paquet --------------------------------------------------------------

let building: Promise<string> | null = null

async function ensureImage(stage: (s: string) => void): Promise<string> {
  const version = (JSON.parse(readFileSync(path.join(ROOT, 'node_modules', '@remotion', 'renderer', 'package.json'), 'utf8')) as { version: string }).version
  const dockerfile = readFileSync(path.join(DOCKER_DIR, 'Dockerfile'), 'utf8')
  const script = readFileSync(path.join(DOCKER_DIR, 'render.mjs'), 'utf8')
  const tag = imageTag(version, dockerfile, script)
  const exists = await run('ssh', [...SSH_OPTS, TITAN_HOST, `docker image inspect ${tag} >/dev/null 2>&1`])
  if (exists.code === 0) return tag
  building ??= (async () => {
    stage('Preparant el render a TITAN (només la primera vegada, uns minuts)')
    const dir = '"$HOME/hub-render/image"'
    await ssh(`mkdir -p ${dir} && cat > ${dir}/Dockerfile`, { input: dockerfile })
    await ssh(`cat > ${dir}/render.mjs`, { input: script })
    await ssh(`docker build -q --build-arg REMOTION_VERSION=${version} -t ${tag} ${dir}`, { timeoutMs: 30 * 60_000 })
    return tag
  })().finally(() => {
    building = null
  })
  return building
}

async function ensureRemoteBundle(bundleDir: string, stage: (s: string) => void): Promise<string> {
  const hash = path.basename(bundleDir)
  if (!SAFE.test(hash)) throw new Error(`Paquet de Remotion no vàlid: ${hash}`)
  // «.complet» només s'escriu quan el paquet ha arribat sencer.
  const has = await run('ssh', [...SSH_OPTS, TITAN_HOST, `test -f "$HOME/hub-render/bundles/${hash}/.complet"`])
  if (has.code === 0) return hash
  stage('Pujant la composició a TITAN')
  // Remotion llig els .map del paquet: cal pujar-ho tot. Es guarden els tres paquets més recents.
  await pipeToRemote(
    { cmd: 'tar', args: ['-cf', '-', '.'], cwd: bundleDir },
    `d="$HOME/hub-render/bundles"; rm -rf "$d/.up-${hash}" && mkdir -p "$d/.up-${hash}" && tar -xf - -C "$d/.up-${hash}" && touch "$d/.up-${hash}/.complet" && rm -rf "$d/${hash}" && mv "$d/.up-${hash}" "$d/${hash}" && cd "$d" && ls -1t | tail -n +4 | xargs -r rm -rf`,
  )
  return hash
}

// --- Túnel només de lectura ---------------------------------------------------------

/** Servidor local que només reenvia lectures de /files/ al hub: és el que veu el túnel. */
async function filesProxy(): Promise<{ port: number; close: () => void }> {
  const server = http.createServer((req, res) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !req.url?.startsWith('/files/') || req.url.includes('..')) {
      res.writeHead(403).end()
      return
    }
    const headers: http.OutgoingHttpHeaders = {}
    for (const h of ['range', 'if-none-match', 'if-modified-since', 'accept']) if (req.headers[h]) headers[h] = req.headers[h]
    const up = http.request({ host: '127.0.0.1', port: PORT, path: req.url, method: req.method, headers }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers)
      r.pipe(res)
    })
    up.on('error', () => res.writeHead(502).end())
    up.end()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { port: (server.address() as AddressInfo).port, close: () => server.close() }
}

// --- Render ------------------------------------------------------------------------

export interface TitanRenderJob {
  bundleDir: string
  composition: string
  inputProps: Record<string, unknown>
  /** Opcions de renderMedia (scale, crf, x264Preset…) */
  options: Record<string, unknown>
  output: string
  stage: (s: string) => void
  onFrames: (rendered: number, total: number, progress: number) => void
}

export async function renderOnTitan(job: TitanRenderJob): Promise<void> {
  const [image, hash] = await Promise.all([ensureImage(job.stage), ensureRemoteBundle(job.bundleDir, job.stage)])
  const jobId = randomBytes(4).toString('hex')
  const remoteDir = `$HOME/hub-render/jobs/${jobId}`
  const proxy = await filesProxy()
  const remotePort = 20000 + Math.floor(Math.random() * 20000)
  try {
    const payload = { composition: job.composition, inputProps: rewriteLocalUrls(job.inputProps, PORT, remotePort), options: job.options }
    await ssh(`mkdir -p "${remoteDir}" && cat > "${remoteDir}/job.json"`, { input: JSON.stringify(payload) })

    job.stage(`Renderitzant a TITAN (${TITAN_RENDER_CORES} nuclis)`)
    let buf = ''
    let done = false
    const r = await run(
      'ssh',
      [...SSH_OPTS, '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=15', '-R', `${remotePort}:127.0.0.1:${proxy.port}`, TITAN_HOST, dockerRunCommand({ jobId, bundleHash: hash, image, cores: TITAN_RENDER_CORES })],
      {
        timeoutMs: 3 * 3600_000,
        onStdout: (chunk) => {
          const { lines, rest } = splitLines(buf + chunk)
          buf = rest
          for (const l of lines) {
            const p = parseRenderLine(l)
            if (p?.kind === 'progress') job.onFrames(p.rendered, p.total, p.progress)
            else if (p?.kind === 'done') done = true
          }
        },
      },
    )
    if (r.code !== 0 || !done) {
      const tail = r.stderr.trim().split(/\r?\n/).filter(Boolean).slice(-4).join('\n')
      throw new Error(`El render a TITAN ha fallat (codi ${r.code}).${tail ? `\n${tail}` : ''}`)
    }

    job.stage('Descarregant el vídeo de TITAN')
    const size = Number((await ssh(`stat -c %s "${remoteDir}/out.mp4"`)).stdout.trim())
    await downloadFromRemote(`${remoteDir}/out.mp4`, job.output)
    if ((await stat(job.output)).size !== size) {
      await rm(job.output, { force: true })
      throw new Error('El vídeo descarregat de TITAN està incomplet.')
    }
  } finally {
    proxy.close()
    await run('ssh', [...SSH_OPTS, TITAN_HOST, `docker rm -f hub-render-${jobId} >/dev/null 2>&1; rm -rf "${remoteDir}"`]).catch(() => {})
  }
}
