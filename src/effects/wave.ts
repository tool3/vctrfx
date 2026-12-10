import { animate, linearAt } from '../core/animation.ts'
import { defineEffect, filterStage } from '../core/effect.ts'
import { primitive } from '../core/filter.ts'
import { clamp, formatNumber } from '../core/numbers.ts'
import type { Effect } from '../core/types.ts'

export interface WaveOptions {
  readonly amplitude?: number
  readonly frequency?: number
  readonly octaves?: number
  readonly animate?: boolean
  readonly speed?: number
}

export const wave = ({
  amplitude = 12,
  frequency = 0.02,
  octaves = 2,
  animate: animated = false,
  speed = 0.15,
}: WaveOptions = {}): Effect =>
  defineEffect('wave', [
    filterStage(
      (io, context) => {
        const noise = context.uid('wave-noise')
        const base = clamp(frequency, 0.0001, 2)
        const motion = animated && context.motion
        const cycle = [base, base * 1.6, base]
        const duration = 1 / Math.max(speed, 0.01)
        const baseFrequency = animated && context.time !== undefined ? linearAt(cycle, context.time, duration) : base
        return {
          primitives: [
            primitive(
              'feTurbulence',
              {
                type: 'fractalNoise',
                baseFrequency,
                numOctaves: Math.max(Math.round(octaves), 1),
                seed: Math.round(context.range(0, 512, 'seed')),
                result: noise,
              },
              motion
                ? [
                    animate({
                      attributeName: 'baseFrequency',
                      values: cycle.map(formatNumber).join(';'),
                      dur: `${formatNumber(duration)}s`,
                    }),
                  ]
                : [],
            ),
            primitive('feDisplacementMap', {
              in: io.input,
              in2: noise,
              scale: amplitude,
              xChannelSelector: 'R',
              yChannelSelector: 'G',
              result: io.output,
            }),
          ],
        }
      },
      { margin: 25 },
    ),
  ])
