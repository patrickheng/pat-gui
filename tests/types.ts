import { from, list, mat3, mat4, quat, bezier, button, color, createControls, folder, interval, knob, monitor, number, point, radio, select, separator, tabs, vec2, vec3, vec4 } from '../src/index.js'

const controls = createControls('typed', {
  enabled: true,
  title: 'Hello',
  accent: '#ff3366',
  offset: [0, 0],
  speed: number(0.8, { min: 0, max: 2 }),
  motion: {
    ease: select('soft', ['soft', 'crisp']),
    mode: radio(1, { Slow: 1, Fast: 2 }),
    curve: bezier(),
  },
  layout: folder({ tint: color('#000000', { alpha: true }), position: point([0, 1, 0]) }, { open: false }),
  pages: tabs({ scroll: { range: interval([0.2, 0.8], { min: 0, max: 1 }) }, debug: { level: monitor(0) } }),
  replay: button('Replay'),
  line: separator(),
  vectors: {
    a: vec2([0, 0]),
    b: vec2({ x: 0, y: 0 }),
    c: vec3({ x: 0, y: 1, z: 0 }),
    d: vec4([0, 0, 0, 1]),
    e: { x: 0, y: 0, z: 0 },
    dial: knob(0.5, { min: 0, max: 1 }),
    typed: vec3(new Float32Array(3)),
  },
  math: {
    rotation: quat(),
    rotationObject: quat({ x: 0, y: 0, z: 0, w: 1 }),
    model: mat4(),
    normal: mat3(new Float32Array(9)),
    points: list([[0, 0], [1, 1]]),
    targets: list([{ x: 0, y: 0, z: 0 }]),
    weights: list([0.5, 1]),
    buffer: list(new Float32Array(6), { stride: 3 }),
    inferredList: [[0, 0], [1, 1]],
  },
})
const values = controls.values
values.enabled satisfies boolean
values.title satisfies string
values.accent satisfies string
values.offset satisfies [number, number]
values.speed satisfies number
values.motion.ease satisfies 'soft' | 'crisp'
values.motion.mode satisfies 1 | 2
values.motion.curve satisfies [number, number, number, number]
values.layout.position satisfies [number, number, number]
values.scroll.range satisfies [number, number]
values.debug.level satisfies number
values.speed = 1
values.vectors.a satisfies [number, number]
values.vectors.b satisfies { x: number; y: number }
values.vectors.c satisfies { x: number; y: number; z: number }
values.vectors.d satisfies [number, number, number, number]
values.vectors.e satisfies { x: number; y: number; z: number }
values.vectors.dial satisfies number
values.vectors.typed satisfies Float32Array
values.math.rotation satisfies [number, number, number, number]
values.math.rotationObject satisfies { x: number; y: number; z: number; w: number }
values.math.model satisfies number[]
values.math.normal satisfies Float32Array
values.math.points satisfies number[][]
values.math.targets satisfies { x: number; y: number; z: number }[]
values.math.weights satisfies number[]
values.math.buffer satisfies Float32Array
values.math.inferredList satisfies number[][]
// @ts-expect-error knobs need bounds
knob(0.5, {})
controls.onAction('replay', () => undefined)
// @ts-expect-error buttons are not values
void values.replay
// @ts-expect-error separators are not values
void values.line
// @ts-expect-error tabs are layout only
void values.pages
// @ts-expect-error unknown action
controls.onAction('nope', () => undefined)
// @ts-expect-error options keep literal values
values.motion.ease = 'other'
// @ts-expect-error the default must be one of the options
select('other', ['soft', 'crisp'])

// Tweakpane-style bindings
const params = { speed: 0.8, tint: '#ff3366', offset: [0, 0] as [number, number] }
const pane = createControls('bindings')
const speed = pane.add(params, 'speed', { min: 0, max: 2 })
speed.value satisfies number
speed.on('change', ({ value, last }) => { value satisfies number; last satisfies boolean })
pane.add(params, 'offset').value satisfies [number, number]
const folderApi = pane.addFolder({ title: 'Look' })
folderApi.add(params, 'tint', { view: 'color' }).path satisfies string
folderApi.addButton({ title: 'Randomize' }).on('click', () => undefined)
// @ts-expect-error unknown property
pane.add(params, 'nope')
// @ts-expect-error unknown view
pane.add(params, 'speed', { view: 'slider' })

// from(): bound properties inside a typed schema
const bound = { speed: 0.8, mode: 'soft', offset: [0, 0] as [number, number] }
const mixed = createControls('mixed', {
  speed: from(bound, 'speed', { min: 0, max: 2 }),
  mode: from(bound, 'mode', { options: ['soft', 'crisp'] }),
  offset: from(bound, 'offset'),
})
mixed.values.speed satisfies number
mixed.values.mode satisfies 'soft' | 'crisp'
mixed.values.offset satisfies [number, number]
// @ts-expect-error options keep literal values
mixed.values.mode = 'other'
// @ts-expect-error unknown property
from(bound, 'nope')

// Factories passed in: one import, same types
const built = createControls('built', (c) => ({
  speed: c.number(0.8, { min: 0, max: 2 }),
  enabled: true,
  offset: [0, 0],
  motion: { ease: c.select('soft', ['soft', 'crisp']), curve: c.bezier() },
  layout: c.folder({ position: c.vec3({ x: 0, y: 1, z: 0 }) }),
  pages: c.tabs({ scroll: { range: c.interval([0.2, 0.8], { min: 0, max: 1 }) } }),
  bound: c.from(bound, 'mode', { options: ['soft', 'crisp'] }),
  replay: c.button('Replay'),
}))
built.values.speed satisfies number
built.values.enabled satisfies boolean
built.values.offset satisfies [number, number]
built.values.motion.ease satisfies 'soft' | 'crisp'
built.values.layout.position satisfies { x: number; y: number; z: number }
built.values.scroll.range satisfies [number, number]
built.values.bound satisfies 'soft' | 'crisp'
built.onAction('replay', () => undefined)
// @ts-expect-error options keep literal values
built.values.motion.ease = 'other'
// @ts-expect-error unknown action
built.onAction('nope', () => undefined)
