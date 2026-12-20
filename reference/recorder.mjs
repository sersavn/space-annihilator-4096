// Capture inputs and decision events only while armed. One snapshot per clip.
/**
 * @typedef {{moving:number,firingShips:number,firingGuns:number,damaged:number,projectiles:number,tickMs:number}} Metrics
 * @typedef {{version:number,hz:number,firstTick:number,state:unknown,frames:{input:unknown,events:unknown}[]}} Clip
 * @param {(row: Record<string, number>) => void} writeSummary
 */
export function recorder(writeSummary) {
  /** @type {Clip | null} */
  let clip = null
  let tick = 0
  /** @type {Metrics[]} */
  let samples = []
  return {
    /** @param {unknown} state */
    start(state) {
      if (clip) throw new Error('Finish the current clip first')
      clip = { version: 1, hz: 60, firstTick: tick, state: structuredClone(state), frames: [] }
    },
    /** @param {unknown} input @param {unknown} events @param {Metrics} metrics */
    record(input, events, metrics) {
      if (clip && clip.frames.length < 300) {
        clip.frames.push(structuredClone({ input, events }))
      }
      samples.push({ ...metrics })
      if (++tick % 60 === 0) {
        /** @param {keyof Metrics} key */
        const peak = key => Math.max(...samples.map(sample => sample[key]))
        writeSummary({
          endTick: tick,
          peakMoving: peak('moving'), peakFiringShips: peak('firingShips'),
          peakFiringGuns: peak('firingGuns'), peakDamaged: peak('damaged'),
          peakProjectiles: peak('projectiles'), peakTickMs: peak('tickMs')
        })
        samples = []
      }
    },
    take() {
      const result = clip
      clip = null
      return result
    }
  }
}

/**
 * @param {Clip} clip
 * @param {(state:unknown,input:unknown,tick:number)=>unknown} step
 */
export function replay(clip, step) {
  if (clip.version !== 1 || clip.hz !== 60) throw new Error('Unsupported clip')
  const state = structuredClone(clip.state)
  for (const [offset, frame] of clip.frames.entries()) {
    const tick = clip.firstTick + offset
    const actual = step(state, structuredClone(frame.input), tick)
    if (JSON.stringify(actual) !== JSON.stringify(frame.events)) {
      throw new Error('Different events at tick ' + tick)
    }
  }
  return state
}
