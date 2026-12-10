import test from 'node:test'
import assert from 'node:assert/strict'
import { vctrfx } from '../src/core/api.ts'
import { cycleProgress, discreteAt, linearAt } from '../src/core/animation.ts'
import { applyEffects } from '../src/core/resolve.ts'
import { grain } from '../src/effects/grain.ts'
import { scanlines } from '../src/effects/scanlines.ts'
import { glitch } from '../src/effects/glitch.ts'
import { wave } from '../src/effects/wave.ts'
import { bloom } from '../src/effects/bloom.ts'
import { crt, cyberpunk, vhs } from '../src/presets/index.ts'
import type { Effect } from '../src/core/types.ts'

const SOURCE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><rect width="100" height="60"/></svg>'

const animated = (effect: Effect): string => vctrfx(SOURCE, [effect])
const still = (effect: Effect): string => vctrfx(SOURCE, [effect], { animate: false })
const at = (effect: Effect, time: number): string => vctrfx(SOURCE, [effect], { animate: false, time })

const hasMotion = (output: string): boolean => output.includes('<animate') || output.includes('@keyframes')

test('cycleProgress wraps time into one cycle, including negative time', () => {
  assert.equal(cycleProgress(0, 2), 0)
  assert.equal(cycleProgress(0.5, 2), 0.25)
  assert.equal(cycleProgress(5, 2), 0.5)
  assert.equal(cycleProgress(-0.5, 2), 0.75)
  assert.equal(cycleProgress(1, 0), 0)
})

test('discreteAt splits the cycle into one equal slot per value, like SMIL calcMode discrete', () => {
  const values = ['a', 'b', 'c', 'd']
  assert.equal(discreteAt(values, 0, 4), 'a')
  assert.equal(discreteAt(values, 0.99, 4), 'a')
  assert.equal(discreteAt(values, 1, 4), 'b')
  assert.equal(discreteAt(values, 3.99, 4), 'd')
  assert.equal(discreteAt(values, 4, 4), 'a')
})

test('linearAt interpolates evenly spaced values, like SMIL calcMode linear', () => {
  assert.equal(linearAt([0, 10, 0], 0, 2), 0)
  assert.equal(linearAt([0, 10, 0], 0.5, 2), 5)
  assert.equal(linearAt([0, 10, 0], 1, 2), 10)
  assert.equal(linearAt([0, 10, 0], 1.5, 2), 5)
})

test('a time freezes every animated effect into a static frame', () => {
  const effects = [
    grain({ animate: true }),
    wave({ animate: true }),
    scanlines({ animate: true }),
    glitch({ animate: true, intensity: 1 }),
    vhs({ animate: true }),
    cyberpunk({ animate: true }),
    crt({ animate: true }),
  ]
  effects.forEach((effect) => {
    assert.ok(hasMotion(animated(effect)), `${effect.name} animates without a time`)
    assert.equal(hasMotion(at(effect, 1.3)), false, `${effect.name} is static at a time`)
  })
})

test('a time leaves effects that were not asked to animate untouched', () => {
  const effects = [grain(), wave(), scanlines(), glitch({ intensity: 1 }), bloom(), vhs(), cyberpunk(), crt()]
  effects.forEach((effect) => assert.equal(at(effect, 2.7), still(effect), effect.name))
})

test('a time renders the same frame every time', () => {
  assert.equal(at(vhs({ animate: true }), 0.4), at(vhs({ animate: true }), 0.4))
})

test('grain shows the seed its SMIL animation would show at that time', () => {
  const effect = grain({ animate: true, speed: 12 })
  const smil = animated(effect).match(/<animate attributeName="seed" values="([^"]+)" dur="([\d.]+)s"/)
  assert.ok(smil)
  const seeds = (smil[1] as string).split(';')
  const slot = Number(smil[2]) / seeds.length
  seeds.forEach((seed, index) => {
    const output = at(effect, slot * index + slot / 2)
    assert.match(output, new RegExp(`<feTurbulence[^>]*seed="${seed}"`), `slot ${index}`)
  })
})

test('wave breathes its base frequency through the same cycle as its SMIL animation', () => {
  const effect = wave({ animate: true, frequency: 0.02, speed: 0.5 })
  const frequencyAt = (time: number): number =>
    Number(at(effect, time).match(/<feTurbulence[^>]*baseFrequency="([\d.]+)"/)?.[1])
  assert.equal(frequencyAt(0), 0.02)
  assert.equal(frequencyAt(0.5), 0.026)
  assert.equal(frequencyAt(1), 0.032)
  assert.equal(frequencyAt(2), 0.02)
})

test('scanlines roll by the distance their keyframes would have covered', () => {
  const effect = scanlines({ animate: true, gap: 4, speed: 8 })
  assert.match(at(effect, 0), /transform="translate\(0 0\)"/)
  assert.match(at(effect, 0.25), /transform="translate\(0 2\)"/)
  assert.match(at(effect, 0.5), /transform="translate\(0 0\)"/)
})

const glitchBands = (output: string): readonly { clip: string; duration: number; start: number; width: number }[] =>
  Array.from(
    output.matchAll(/clip-path="url\(#([^)]+)\)" style="animation:(\S+) ([\d.]+)s steps\(1, end\) infinite"/g),
    ([, clip, name, duration]) => {
      const frames = output.match(new RegExp(`@keyframes ${name}\\{0%,(\\d+)%\\{[^}]*\\}(\\d+)%,(\\d+)%`))
      const start = Number(frames?.[1])
      return { clip: clip as string, duration: Number(duration), start, width: Number(frames?.[3]) - start }
    },
  )

test('glitch shifts each band only inside the window its keyframes hold the shift', () => {
  const effect = glitch({ animate: true, intensity: 1, slices: 9 })
  const bands = glitchBands(animated(effect))
  assert.ok(bands.length > 2)
  const times = Array.from({ length: 120 }, (_, index) => index * 0.05)
  times.forEach((time) => {
    const output = at(effect, time)
    bands.forEach((band) => {
      const percent = cycleProgress(time, band.duration) * 100
      const expected = percent >= band.start + 1 && percent < band.start + band.width + 1
      const shifted = new RegExp(`clip-path="url\\(#${band.clip}\\)" transform="translate`).test(output)
      assert.equal(shifted, expected, `band ${band.clip} at ${time}s`)
    })
  })
})

test('applyEffects passes a time through to presets asked to animate', () => {
  const frames = [0, 0.1, 0.2, 0.3].map((time) => applyEffects(SOURCE, ['vhs(animate: true)'], { animate: false, time }))
  assert.equal(new Set(frames).size, frames.length)
  frames.forEach((frame) => assert.equal(hasMotion(frame), false))
})
