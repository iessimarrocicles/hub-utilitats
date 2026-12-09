import { describe, expect, it } from 'vitest'
import { parseShowinfoCuts, sampleTimes, scenesFromCuts } from './scenes'

describe('escenes', () => {
  it('llig els talls de showinfo', () => {
    const log = `[Parsed_showinfo_2 @ 0x1] n:   0 pts:  12800 pts_time:3.2   duration:512
[Parsed_showinfo_2 @ 0x1] n:   1 pts:  40960 pts_time:10.24 duration:512
[Parsed_showinfo_2 @ 0x1] n:   2 pts:  40960 pts_time:10.24 duration:512`
    expect(parseShowinfoCuts(log)).toEqual([3.2, 10.24])
  })

  it('fa un tros per pla', () => {
    expect(scenesFromCuts([3.2, 10], 15)).toEqual([
      { start: 0, end: 3.2 },
      { start: 3.2, end: 10 },
      { start: 10, end: 15 },
    ])
  })

  it('sense talls, tot el clip és una escena', () => {
    expect(scenesFromCuts([], 8)).toEqual([{ start: 0, end: 8 }])
    expect(scenesFromCuts([], 0)).toEqual([])
  })

  it('ajunta els plans massa curts amb el veí més curt', () => {
    // 0–5, 5–5,5 (curt), 5,5–20: el curt va amb 0–5, que és el veí més curt.
    expect(scenesFromCuts([5, 5.5], 20)).toEqual([
      { start: 0, end: 5.5 },
      { start: 5.5, end: 20 },
    ])
  })

  it('no en fa més del màxim', () => {
    const cuts = Array.from({ length: 99 }, (_, i) => (i + 1) * 3)
    const spans = scenesFromCuts(cuts, 300, { max: 10 })
    expect(spans).toHaveLength(10)
    expect(spans[0].start).toBe(0)
    expect(spans.at(-1)!.end).toBe(300)
    for (let i = 1; i < spans.length; i++) expect(spans[i].start).toBe(spans[i - 1].end)
  })

  it('reparteix els fotogrames per a mirar el clip', () => {
    expect(sampleTimes(0, 8)).toEqual([1, 3, 5, 7])
    expect(sampleTimes(2, 2)).toEqual([2])
  })
})
