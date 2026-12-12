// Renderitza una composició de Remotion dins del contenidor.
// Entrada: /bundle (paquet de Remotion) i /job/job.json. Eixida: /job/out.mp4.
// Escriu el progrés a stdout perquè el hub el puga mostrar: TOTAL n · PROGRESS fets total fracció · DONE.
import { readFileSync } from 'node:fs'
import { renderMedia, selectComposition } from '@remotion/renderer'

const job = JSON.parse(readFileSync('/job/job.json', 'utf8'))
const concurrency = Math.max(1, Number(process.env.CONCURRENCY) || 8)
const common = { serveUrl: '/bundle', inputProps: job.inputProps, chromeMode: 'headless-shell', logLevel: 'warn' }

const composition = await selectComposition({ ...common, id: job.composition })
console.log(`TOTAL ${composition.durationInFrames}`)

let last = -1
await renderMedia({
  ...common,
  composition,
  codec: 'h264',
  outputLocation: '/job/out.mp4',
  ...job.options,
  concurrency,
  timeoutInMilliseconds: 120_000,
  onProgress: ({ renderedFrames, progress }) => {
    if (renderedFrames === last) return
    last = renderedFrames
    console.log(`PROGRESS ${renderedFrames} ${composition.durationInFrames} ${progress.toFixed(4)}`)
  },
})
console.log('DONE')
