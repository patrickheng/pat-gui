import assert from 'node:assert/strict'
import test from 'node:test'
import {
  bezier,
  degrees,
  eulerToQuat,
  list,
  mat3,
  mat4,
  matrix,
  quat,
  quatToEuler,
  radians,
  button,
  color,
  createControls,
  folder,
  fps,
  hexToRgb,
  interval,
  knob,
  monitor,
  number,
  point,
  radio,
  select,
  separator,
  spring,
  springAt,
  ease,
  easeAt,
  easeFn,
  parseEase,
  springDuration,
  tabs,
  vec2,
  vec3,
  vec4,
} from '../dist/index.js'

function fixture(id = 'fixture') {
  return createControls(id, {
    motion: {
      enabled: true,
      speed: number(0.8, { min: 0, max: 2 }),
      mode: radio('soft', ['soft', 'crisp']),
    },
    space: folder({
      position: point([0, 0], { min: -10, max: 10 }),
      quaternion: [0, 0, 0, 1],
    }),
    pages: tabs({
      scroll: { range: interval([0.2, 0.8], { min: 0, max: 1 }) },
      debug: { level: monitor(0, { graph: true }) },
    }),
    replay: button('Replay'),
  })
}

test('infers controls from plain values and creates independent state', () => {
  const left = fixture()
  const right = fixture()
  assert.deepEqual(left.values.motion, { enabled: true, speed: 0.8, mode: 'soft' })
  assert.deepEqual(left.values.space.quaternion, [0, 0, 0, 1])
  assert.deepEqual(left.values.scroll.range, [0.2, 0.8])
  left.set('space.position', [3, 4])
  assert.deepEqual(right.values.space.position, [0, 0])
  const kinds = createControls('kinds', { a: 1, b: 'text', c: '#abc', d: false, e: [1, 2, 3] }).nodes.map((node) => node.type)
  assert.deepEqual(kinds, ['number', 'text', 'color', 'toggle', 'point'])
})

test('validates writes and notifies listeners', () => {
  const controls = fixture()
  const changes = []
  const stop = controls.onChange((change) => changes.push(change))
  controls.set('motion.speed', 1.5, { last: false })
  assert.throws(() => controls.set('motion.speed', 9), /motion.speed/)
  assert.throws(() => controls.set('motion.mode', 'other'), /unknown option/)
  assert.throws(() => controls.set('scroll.range', [0.9, 0.1]), /from, to/)
  stop()
  controls.set('motion.speed', 1)
  assert.equal(changes.length, 1)
  assert.deepEqual(changes[0], { path: 'motion.speed', value: 1.5, last: false, source: 'set' })
})

test('round-trips JSON per group and skips invalid or unknown entries', () => {
  const controls = fixture()
  controls.set('motion.speed', 1.2)
  controls.values.debug.level = 42
  const json = JSON.stringify(controls)
  assert.equal(json.includes('level'), false, 'monitors are not persisted')
  const copy = fixture()
  assert.deepEqual(copy.load(json).skipped, [])
  assert.deepEqual(copy.toJSON(), controls.toJSON())

  const result = copy.load({ speed: 99, mode: 'crisp', unknown: true }, 'motion')
  assert.deepEqual(result, { applied: ['motion.mode'], skipped: ['motion.speed'] })
  assert.equal(copy.values.motion.speed, 1.2)
  assert.deepEqual(copy.toJSON('scroll'), { range: [0.2, 0.8] })
})

test('accepts legacy XY presets and resets one group only', () => {
  const controls = fixture()
  controls.set('motion.speed', 2)
  controls.load({ position: { x: 2, y: -4 } }, 'space')
  assert.deepEqual(controls.values.space.position, [2, -4])
  controls.reset('space')
  assert.deepEqual(controls.values.space.position, [0, 0])
  assert.equal(controls.values.motion.speed, 2)
})

test('runs button handlers', () => {
  let count = 0
  const controls = createControls('actions', { nested: { go: button('Go', () => count++) } })
  const stop = controls.onAction('nested.go', () => count++)
  controls.trigger('nested.go')
  stop()
  controls.trigger('nested.go')
  assert.equal(count, 3)
})

test('normalizes colors and converts them for shaders', () => {
  const controls = createControls('palette', { tint: color('#ABC8', { alpha: true }), base: '#123' })
  assert.equal(controls.values.tint, '#aabbcc88')
  // Inferred colors never carry alpha: they are always 6-digit hex.
  assert.equal(createControls('plain', { c: '#FF000080', d: '#abc' }).values.c, '#ff0000')
  assert.equal(createControls('plain2', { d: '#ABC' }).values.d, '#aabbcc')
  assert.equal(controls.values.base, '#112233')
  assert.throws(() => controls.set('tint', 'red'), /hex color/)
  assert.deepEqual(hexToRgb('#ff000080').map((n) => Number(n.toFixed(2))), [1, 0, 0, 0.5])
})

test('writes through a reactive wrapper', () => {
  const writes = []
  const reactive = (target) => new Proxy(target, {
    get: (object, key) => (typeof object[key] === 'object' && object[key] !== null && !Array.isArray(object[key]) ? reactive(object[key]) : object[key]),
    set: (object, key, value) => { writes.push(key); object[key] = value; return true },
  })
  const controls = createControls('reactive', { group: { size: 1 } }, { reactive })
  controls.set('group.size', 2)
  assert.deepEqual(writes, ['size'])
  assert.equal(controls.values.group.size, 2)
})

test('supports array and object vectors in 2D, 3D, and 4D', () => {
  const controls = createControls('vectors', {
    a: vec2([0, 0], { min: -1, max: 1 }),
    b: vec2({ x: 0, y: 0 }),
    c: vec3({ x: 0, y: 1, z: 0 }),
    d: vec4([0, 0, 0, 1]),
    e: { x: 1, y: 2, z: 3, w: 4 },
  })
  assert.deepEqual(controls.values.b, { x: 0, y: 0 })
  assert.deepEqual(controls.values.e, { x: 1, y: 2, z: 3, w: 4 })
  assert.deepEqual(controls.nodes.map((node) => node.type), ['point', 'point', 'point', 'point', 'point'])
  controls.set('c', [1, 2, 3])
  assert.deepEqual(controls.values.c, { x: 1, y: 2, z: 3 })
  controls.set('a', { x: 0.5, y: -0.5 })
  assert.deepEqual(controls.values.a, [0.5, -0.5])
  assert.throws(() => controls.set('a', [2, 0]), /out of range/)
  assert.throws(() => controls.set('d', [0, 0]), /4 coordinates/)
  const copy = createControls('vectors', { b: vec2({ x: 0, y: 0 }), d: vec4([0, 0, 0, 1]) })
  copy.load(JSON.stringify(controls))
  assert.deepEqual(copy.toJSON(), { b: { x: 0, y: 0 }, d: [0, 0, 0, 1] })
})

test('declares knobs as bounded numbers', () => {
  const controls = createControls('knobs', { gain: knob(0.5, { min: 0, max: 1 }) })
  assert.equal(controls.nodes[0].knob, true)
  assert.throws(() => controls.set('gain', 2), /between 0 and 1/)
  assert.throws(() => createControls('bad', { gain: knob(0.5, {}) }), /knobs need min and max/)
})

// ---------------------------------------------------------------------------
// Declaration and inference

test('infers steps and ranges from values', () => {
  const { nodes } = createControls('steps', {
    small: 0.5,
    medium: 5,
    large: 50,
    bounded: number(10, { min: 0, max: 100 }),
    tight: number(0.2, { min: 0, max: 1 }),
    explicit: number(3, { step: 0.25 }),
  })
  const step = Object.fromEntries(nodes.map((node) => [node.key, node.step]))
  assert.deepEqual(step, { small: 0.01, medium: 0.1, large: 1, bounded: 1, tight: 0.01, explicit: 0.25 })
  assert.equal(nodes[0].min, -Infinity)
  assert.equal(nodes[0].max, Infinity)
})

test('treats plain objects as folders unless they are vectors', () => {
  const controls = createControls('shapes', {
    folder: { a: 1, b: true },
    xyOnly: { x: 1, y: 2 },
    notVector: { x: 1, label: 'a' },
    tooMany: { x: 1, y: 2, z: 3, w: 4, v: 5 },
  })
  const types = Object.fromEntries(controls.nodes.map((node) => [node.key, node.type]))
  assert.deepEqual(types, { folder: 'folder', xyOnly: 'point', notVector: 'folder', tooMany: 'folder' })
})

test('humanizes labels and keeps explicit labels and hints', () => {
  const { nodes } = createControls('labels', {
    hoverScale: 1,
    page_transition: 1,
    custom: number(1, { label: 'Custom label', hint: 'Help' }),
    group: folder({ a: 1 }, { title: 'Group title' }),
  })
  assert.deepEqual(nodes.map((node) => node.label ?? node.title), ['Hover Scale', 'Page transition', 'Custom label', 'Group title'])
  assert.equal(nodes[2].hint, 'Help')
})

test('keeps separators, buttons, and fps out of the values', () => {
  const controls = createControls('layout', {
    a: 1,
    line: separator('Section'),
    plain: separator(),
    meter: fps(),
    go: button('Go'),
  })
  assert.deepEqual(controls.values, { a: 1 })
  assert.deepEqual(controls.toJSON(), { a: 1 })
  const separators = controls.nodes.filter((node) => node.type === 'separator')
  assert.deepEqual(separators.map((node) => node.label), ['Section', undefined])
})

test('rejects invalid declarations', () => {
  assert.throws(() => createControls('', { a: 1 }), /stable id/)
  assert.throws(() => createControls('keys', { 'a.b': 1 }), /Invalid control key/)
  assert.throws(() => createControls('keys', { ['__proto__']: 1 }), /Invalid control key|Unsupported/)
  assert.throws(() => createControls('range', { a: number(5, { min: 10, max: 20 }) }), /^Error: a: needs .*got 5 in \[10, 20\]/)
  assert.throws(() => createControls('range', { g: { v: vec2([0, 50], { max: 10 }) } }), /g\.v\.y: needs/)
  assert.throws(() => createControls('range', { a: number(5, { min: 10, max: 0 }) }), /min < max/)
  assert.throws(() => createControls('range', { a: number(5, { step: 0 }) }), /positive step/)
  assert.throws(() => createControls('nan', { a: Number.NaN }), /finite/)
  assert.throws(() => createControls('select', { a: select('x', ['a', 'b']) }), /unknown option/)
  assert.throws(() => createControls('color', { a: color('blue') }), /hex color/)
  assert.throws(() => createControls('interval', { a: interval([0, 1], {}) }), /min and max/)
  assert.throws(() => createControls('interval', { a: interval([0.8, 0.2], { min: 0, max: 1 }) }), /from, to/)
  assert.throws(() => createControls('bezier', { a: bezier([2, 0, 0, 1]) }), /x in 0..1/)
  assert.throws(() => createControls('vector', { a: [1, Number.NaN] }), /finite/)
  assert.throws(() => createControls('unsupported', { a: [1] }), /Unsupported/)
  assert.throws(
    () => createControls('duplicate', { motion: { a: 1 }, pages: tabs({ motion: { b: 2 } }) }),
    /Duplicate control path: motion/,
  )
})

// ---------------------------------------------------------------------------
// Reading and writing

test('reads and writes nested paths, including tab pages', () => {
  const controls = fixture()
  assert.equal(controls.get('motion.speed'), 0.8)
  assert.equal(controls.get('motion.missing'), undefined)
  assert.equal(controls.get('nope.deep'), undefined)
  controls.set('scroll.range', [0.1, 0.9])
  assert.deepEqual(controls.values.scroll.range, [0.1, 0.9])
  assert.throws(() => controls.set('motion', {}), /Unknown value/)
  assert.throws(() => controls.set('replay', true), /Unknown value/)
  assert.throws(() => controls.set('nope', 1), /Unknown value/)
})

test('validates every kind of value', () => {
  const controls = createControls('kinds', {
    flag: true,
    label: 'text',
    tint: '#ffffff',
    mode: select(1, { One: 1, Two: 2 }),
    curve: bezier(),
    band: interval([2, 4], { min: 0, max: 10 }),
    gain: knob(5, { min: 0, max: 10 }),
  })
  assert.throws(() => controls.set('flag', 'yes'), /boolean/)
  assert.throws(() => controls.set('label', 3), /string/)
  controls.set('tint', '#ffffff80') // alpha is dropped, not rejected
  assert.equal(controls.values.tint, '#ffffff')
  assert.throws(() => controls.set('mode', '1'), /unknown option/)
  controls.set('mode', 2)
  assert.throws(() => controls.set('curve', [0, 0, 1]), /x1, y1, x2, y2/)
  controls.set('curve', [0.5, -0.5, 0.5, 1.5])
  assert.deepEqual(controls.values.curve, [0.5, -0.5, 0.5, 1.5])
  assert.throws(() => controls.set('band', [-1, 4]), /between 0 and 10/)
  controls.set('band', [3, 3])
  assert.throws(() => controls.set('gain', 11), /between 0 and 10/)
  assert.throws(() => controls.set('gain', Number.POSITIVE_INFINITY), /between 0 and 10/)
})

test('copies arrays so callers cannot mutate stored values by reference', () => {
  const controls = fixture()
  const input = [1, 2]
  controls.set('space.position', input)
  input[0] = 9
  assert.deepEqual(controls.values.space.position, [1, 2])
  const exported = controls.toJSON()
  exported.space.position[0] = 7
  assert.deepEqual(controls.values.space.position, [1, 2])
})

// ---------------------------------------------------------------------------
// Presets

test('loads JSON strings and rejects non-objects', () => {
  const controls = fixture()
  assert.deepEqual(controls.load('{"motion":{"speed":1.1}}').applied, ['motion.speed'])
  assert.throws(() => controls.load('[1, 2]'), /JSON object/)
  assert.throws(() => controls.load('not json'), SyntaxError)
  assert.throws(() => controls.load({}, 'motion.speed'), /Unknown group/)
  assert.deepEqual(controls.load({ motion: 'oops' }), { applied: [], skipped: [] })
})

test('supports group paths for tab pages and nested folders', () => {
  const controls = createControls('groups', {
    outer: { inner: { size: number(1, { min: 0, max: 5 }) }, other: 2 },
    pages: tabs({ first: { a: 1 }, second: { b: 2 } }),
  })
  controls.set('outer.inner.size', 4)
  controls.set('first.a', 5)
  assert.deepEqual(controls.toJSON('outer.inner'), { size: 4 })
  controls.reset('outer.inner')
  assert.equal(controls.values.outer.inner.size, 1)
  controls.reset('first')
  assert.equal(controls.values.first.a, 1)
  assert.deepEqual(controls.load({ b: 9 }, 'second').applied, ['second.b'])
  assert.deepEqual(controls.toJSON(''), controls.toJSON(), 'JSON.stringify passes an empty key')
})

test('leaves monitors alone on reset and load', () => {
  const controls = fixture()
  controls.values.debug.level = 12
  controls.reset()
  assert.equal(controls.values.debug.level, 12)
  controls.load({ debug: { level: 3 } })
  assert.equal(controls.values.debug.level, 12)
})

// ---------------------------------------------------------------------------
// Events, actions, and conditions

test('reports the source and scope of every change', () => {
  const controls = fixture()
  const changes = []
  controls.onChange(({ path, source, last }) => changes.push([path, source, last]))
  controls.set('motion.speed', 1, { source: 'panel', last: false })
  controls.reset('motion')
  controls.reset()
  controls.load({ speed: 1.5 }, 'motion')
  assert.deepEqual(changes, [
    ['motion.speed', 'panel', false],
    ['motion', 'reset', true],
    [null, 'reset', true],
    ['motion', 'load', true],
  ])
})

test('supports several listeners and handlers and their removal', () => {
  const controls = fixture()
  const calls = []
  const stopA = controls.onChange(() => calls.push('a'))
  controls.onChange(() => calls.push('b'))
  controls.set('motion.enabled', false)
  stopA()
  controls.set('motion.enabled', true)
  assert.deepEqual(calls, ['a', 'b', 'b'])
  assert.throws(() => controls.onAction('motion.speed', () => {}), /Unknown button/)
  assert.throws(() => controls.trigger('nope'), /Unknown button/)
})

test('evaluates hidden and disabled conditions against the values', () => {
  const controls = createControls('conditions', {
    on: true,
    size: number(1, { disabled: (v) => !v.on, hidden: false }),
  })
  const size = controls.nodes[1]
  assert.equal(controls.check(size.disabled), false)
  assert.equal(controls.check(size.hidden), false)
  controls.set('on', false)
  assert.equal(controls.check(size.disabled), true)
  assert.equal(controls.check(undefined), false)
  assert.equal(controls.check(true), true)
})

test('keeps independent stores with the same schema', () => {
  const schema = { a: 1, b: { c: [0, 0] } }
  const left = createControls('same', schema)
  const right = createControls('same', schema)
  left.set('b.c', [1, 1])
  assert.deepEqual(right.values.b.c, [0, 0])
  assert.deepEqual(schema.b.c, [0, 0], 'the schema is never mutated')
})

// ---------------------------------------------------------------------------
// Math types: typed arrays, quaternions, matrices, lists

const near = (actual, expected, epsilon = 1e-6) =>
  assert.ok(Array.from(actual).every((n, i) => Math.abs(n - expected[i]) < epsilon), `${Array.from(actual)} ≉ ${expected}`)

test('keeps typed-array vectors as typed arrays', () => {
  const controls = createControls('typed', { position: vec3(new Float32Array([0, 1, 2])), raw: new Float64Array([1, 2]) })
  assert.ok(controls.values.position instanceof Float32Array)
  assert.ok(controls.values.raw instanceof Float64Array)
  controls.set('position', [3, 4, 5])
  assert.ok(controls.values.position instanceof Float32Array)
  near(controls.values.position, [3, 4, 5])
  controls.set('position', { x: 1, y: 1, z: 1 })
  near(controls.values.position, [1, 1, 1])
  assert.deepEqual(controls.toJSON(), { position: [1, 1, 1], raw: [1, 2] }, 'JSON uses plain arrays')
  controls.load({ position: [0.5, 0.5, 0.5] })
  assert.ok(controls.values.position instanceof Float32Array)
})

test('converts between Euler angles and quaternions', () => {
  near(eulerToQuat([0, 0, 0]), [0, 0, 0, 1])
  near(eulerToQuat([0, radians(90), 0]), [0, Math.SQRT1_2, 0, Math.SQRT1_2])
  for (const angles of [[10, 20, 30], [-45, 60, 170], [90, 0, -90], [0, 89, 0]]) {
    const back = quatToEuler(eulerToQuat(angles.map(radians))).map(degrees)
    near(back, angles, 1e-6)
  }
  assert.equal(degrees(Math.PI), 180)
})

test('normalizes quaternions and keeps their shape', () => {
  const controls = createControls('rotation', {
    a: quat(),
    b: quat({ x: 0, y: 0, z: 0, w: 2 }),
    c: quat(new Float32Array([0, 0, 0, 1])),
  })
  assert.deepEqual(controls.values.a, [0, 0, 0, 1])
  assert.deepEqual(controls.values.b, { x: 0, y: 0, z: 0, w: 1 })
  assert.ok(controls.values.c instanceof Float32Array)
  controls.set('a', [0, 2, 0, 2])
  near(controls.values.a, [0, Math.SQRT1_2, 0, Math.SQRT1_2])
  assert.throws(() => controls.set('a', [0, 0, 0, 0]), /non-zero/)
  assert.throws(() => controls.set('a', [0, 0, 1]), /quaternion/)
})

test('stores matrices flat and infers their size', () => {
  const controls = createControls('matrices', {
    model: mat4(),
    normal: mat3(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1])),
    affine: matrix([1, 0, 0, 0, 1, 0], { rows: 2, columnMajor: false }),
    inferred: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  })
  const nodes = Object.fromEntries(controls.nodes.map((node) => [node.key, node]))
  assert.deepEqual([nodes.model.rows, nodes.model.cols, nodes.model.columnMajor], [4, 4, true])
  assert.deepEqual([nodes.affine.rows, nodes.affine.cols, nodes.affine.columnMajor], [2, 3, false])
  assert.equal(nodes.inferred.type, 'matrix')
  assert.ok(controls.values.normal instanceof Float32Array)
  assert.deepEqual(controls.values.model, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  assert.throws(() => controls.set('model', [1, 0, 0]), /16 values/)
  assert.throws(() => createControls('bad', { m: matrix([1, 2, 3]) }), /rows × cols/)
  const limited = createControls('limited', { m: mat3(undefined, { min: -1, max: 1 }) })
  assert.throws(() => limited.set('m', [2, 0, 0, 0, 1, 0, 0, 0, 1]), /out of range/)
})

test('edits lists of numbers and vectors in every layout', () => {
  const controls = createControls('lists', {
    weights: list([0.2, 0.8]),
    points: list([[0, 0], [1, 1]], { min: -2, max: 2 }),
    targets: list([{ x: 0, y: 0, z: 0 }]),
    positions: list(new Float32Array([0, 0, 0, 1, 1, 1]), { stride: 3, maxItems: 3 }),
    inferred: [[0, 1], [2, 3]],
  })
  const layouts = Object.fromEntries(controls.nodes.map((node) => [node.key, [node.layout, node.dims]]))
  assert.deepEqual(layouts, {
    weights: ['flat', 1], points: ['nested', 2], targets: ['objects', 3], positions: ['flat', 3], inferred: ['nested', 2],
  })
  controls.set('points', [[0, 0], [1, 1], { x: 2, y: -2 }])
  assert.deepEqual(controls.values.points, [[0, 0], [1, 1], [2, -2]])
  controls.set('targets', [[1, 2, 3]])
  assert.deepEqual(controls.values.targets, [{ x: 1, y: 2, z: 3 }])
  controls.set('positions', [[1, 2, 3]])
  assert.ok(controls.values.positions instanceof Float32Array)
  near(controls.values.positions, [1, 2, 3])
  controls.set('positions', [1, 2, 3, 4, 5, 6])
  assert.throws(() => controls.set('positions', new Float32Array(12)), /0 to 3 items/)
  assert.throws(() => controls.set('positions', [1, 2]), /3D vectors/)
  assert.throws(() => controls.set('points', [[5, 0]]), /out of range/)
  controls.set('weights', [])
  assert.deepEqual(controls.values.weights, [])
  assert.deepEqual(JSON.parse(JSON.stringify(controls)).positions, [1, 2, 3, 4, 5, 6])
  controls.reset()
  assert.deepEqual(controls.values.points, [[0, 0], [1, 1]])
})

test('does not share nested list arrays with the schema or defaults', () => {
  const schema = { points: list([[0, 0]]) }
  const controls = createControls('isolated', schema)
  controls.values.points[0][0] = 5
  controls.reset()
  assert.deepEqual(controls.values.points, [[0, 0]])
})

// ---------------------------------------------------------------------------
// Review fixes

test('isolates failing listeners and conditions', () => {
  const errors = []
  const original = console.error
  console.error = (...args) => errors.push(args[0])
  try {
    const controls = createControls('robust', { a: 1, b: number(1, { hidden: (v) => v.missing.deep }) })
    const seen = []
    controls.onChange(() => { throw new Error('boom') })
    controls.onChange(({ path }) => seen.push(path))
    controls.set('a', 2)
    assert.equal(controls.values.a, 2, 'the write stands')
    assert.deepEqual(seen, ['a'], 'later listeners still run')
    assert.equal(controls.check(controls.nodes[1].hidden), false, 'a throwing condition shows the control')
    assert.equal(errors.length, 2)
    assert.match(errors[0], /robust: a change listener threw/)
  } finally {
    console.error = original
  }
})

test('keeps plain { elements } matrices intact', () => {
  const pojo = { elements: [1, 0, 0, 0, 1, 0, 0, 0, 1] }
  const controls = createControls('pojo-matrix', { m: mat3(pojo) })
  controls.set('m', [2, 0, 0, 0, 2, 0, 0, 0, 2])
  assert.equal(controls.values.m, pojo, 'same object')
  assert.deepEqual(pojo.elements, [2, 0, 0, 0, 2, 0, 0, 0, 2])
  controls.reset()
  assert.deepEqual(pojo.elements, [1, 0, 0, 0, 1, 0, 0, 0, 1])
})

test('keeps format and parse on number nodes', () => {
  const format = (n) => `${Math.round(n * 100)}%`
  const parse = (text) => Number.parseFloat(text) / 100
  const node = createControls('formats', { p: number(0.25, { min: 0, max: 1, format, parse }) }).nodes[0]
  assert.equal(node.format, format)
  assert.equal(node.parse, parse)
})

test('springs: defaults, validation, in-place writes, and the response curve', () => {
  const controls = createControls('springs', { bounce: spring({ stiffness: 300, damping: 18 }), soft: spring() })
  assert.deepEqual(controls.values.bounce, { stiffness: 300, damping: 18, mass: 1 })
  assert.deepEqual(controls.values.soft, { stiffness: 100, damping: 10, mass: 1 }, 'Motion defaults')
  const held = controls.values.bounce
  controls.set('bounce', { stiffness: 500, damping: 30, mass: 2 })
  assert.equal(controls.values.bounce, held, 'same object')
  assert.equal(held.stiffness, 500)
  assert.throws(() => controls.set('bounce', { stiffness: 5000, damping: 1, mass: 1 }), /stiffness should be between 1 and 1000/)
  assert.throws(() => controls.set('bounce', 3), /expected \{ stiffness, damping, mass \}/)
  assert.throws(() => createControls('bad-spring', { s: spring({ mass: 0 }) }), /s\.mass/)
  assert.deepEqual(controls.toJSON().bounce, { stiffness: 500, damping: 30, mass: 2 })
  // Step response: starts at 0, ends at 1; underdamped overshoots, critically damped does not.
  const under = { stiffness: 100, damping: 5, mass: 1 }
  const critical = { stiffness: 100, damping: 20, mass: 1 }
  const over = { stiffness: 100, damping: 40, mass: 1 }
  for (const value of [under, critical, over]) {
    assert.equal(springAt(value, 0), 0)
    assert.ok(Math.abs(springAt(value, 10) - 1) < 1e-3)
  }
  const peak = (value) => Math.max(...Array.from({ length: 400 }, (_, i) => springAt(value, i / 100)))
  assert.ok(peak(under) > 1.3, 'underdamped overshoots')
  assert.ok(peak(critical) <= 1 + 1e-9 && peak(over) <= 1 + 1e-9, 'no overshoot from critical damping on')
  assert.ok(springDuration(under) > springDuration(critical), 'bouncier springs settle later')
  assert.equal(springDuration({ stiffness: 100, damping: 0, mass: 1 }), 10, 'undamped springs cap at 10 s')
})

test('reset accepts a single value path', () => {
  const controls = createControls('reset-one', { a: 1, b: 2, group: { c: 3 } })
  controls.set('a', 5)
  controls.set('b', 6)
  controls.set('group.c', 7)
  const changes = []
  controls.onChange((change) => changes.push([change.path, change.source]))
  controls.reset('a')
  assert.deepEqual([controls.values.a, controls.values.b], [1, 6])
  controls.reset('group.c')
  assert.equal(controls.values.group.c, 3)
  assert.deepEqual(changes, [['a', 'reset'], ['group.c', 'reset']])
})

test('adds, removes, and updates controls at runtime', () => {
  const controls = createControls('runtime', { speed: number(1, { min: 0, max: 2 }), mode: select('a', ['a', 'b']), group: { x: 1 }, pages: tabs({ one: { y: 2 } }) })
  const schema = []
  controls.onSchemaChange((change) => schema.push(`${change.type} ${change.path}`))

  controls.add('extra', number(3, { min: 0, max: 10 }))
  controls.add('group.flag', true)
  controls.add('one.z', '#ff0000')
  controls.add('debug', { grid: true, size: 4 }, { before: 'speed' })
  assert.equal(controls.get('extra'), 3)
  assert.equal(controls.get('group.flag'), true)
  assert.equal(controls.get('one.z'), '#ff0000', 'tab pages accept new controls')
  assert.deepEqual(controls.get('debug'), { grid: true, size: 4 })
  assert.equal(controls.nodes[0].key, 'debug', 'before puts it first')
  controls.set('debug.size', 8)
  assert.deepEqual(controls.toJSON().debug, { grid: true, size: 8 })
  controls.reset()
  assert.equal(controls.get('debug.size'), 4, 'added controls reset too')
  assert.throws(() => controls.add('extra', 1), /already exists/)
  assert.throws(() => controls.add('missing.a', 1), /Unknown group: missing/)
  assert.throws(() => controls.add('bad', number(5, { min: 0, max: 1 })), /bad: needs min < max/)
  assert.equal(controls.get('bad'), undefined, 'a failed add changes nothing')

  // Bound targets of removed controls stop receiving values.
  const seen = []
  controls.bind('extra', (value) => seen.push(value))
  controls.remove('extra')
  controls.remove('debug')
  controls.remove('group.flag')
  assert.equal(controls.get('extra'), undefined)
  assert.equal('debug' in controls.values, false)
  assert.throws(() => controls.set('extra', 1), /Unknown value: extra/)
  controls.reset()
  assert.deepEqual(seen, [3], 'no call after removal')
  assert.throws(() => controls.remove('nope'), /Unknown control: nope/)
  controls.remove('pages')
  assert.equal('one' in controls.values, false, 'removing tabs removes their pages')

  // Update: ranges move the value inside; options replace choices.
  controls.set('speed', 2)
  const changes = []
  controls.onChange((change) => changes.push([change.path, change.value]))
  controls.update('speed', { max: 1.5, label: 'Velocity', unit: 'm/s' })
  const speed = controls.nodes.find((node) => node.key === 'speed')
  assert.deepEqual([speed.max, speed.label, speed.unit], [1.5, 'Velocity', 'm/s'])
  assert.equal(controls.values.speed, 1.5, 'clamped into the new range')
  assert.deepEqual(changes, [['speed', 1.5]])
  controls.update('mode', { options: ['c', 'd'] })
  assert.equal(controls.values.mode, 'c', 'falls back to the first option')
  controls.update('group', { title: 'Settings', open: true })
  assert.deepEqual([controls.nodes.find((n) => n.key === 'group').title, controls.nodes.find((n) => n.key === 'group').open], ['Settings', true])
  assert.throws(() => controls.update('mode', { min: 0 }), /select has no range/)
  assert.throws(() => controls.update('speed', { min: 5 }), /needs min < max/)
  assert.deepEqual(schema, [
    'add extra', 'add group.flag', 'add one.z', 'add debug',
    'remove extra', 'remove debug', 'remove group.flag', 'remove pages',
    'update speed', 'update mode', 'update group',
  ])
})

test('eases: GSAP strings, validation, and the curve', () => {
  const controls = createControls('eases', { pop: ease('elastic.out(1, 0.3)'), back: ease('back.inOut'), custom: ease('elastic.in(1.5, 0.4)') })
  assert.deepEqual(controls.values, { pop: 'elastic.out(1, 0.3)', back: 'back.inOut(1.702)', custom: 'elastic.in(1.5, 0.4)' })
  controls.set('pop', ' back.out( 2 ) ')
  assert.equal(controls.values.pop, 'back.out(2)', 'normalized')
  assert.throws(() => controls.set('pop', 'expo.out'), /expected a power, elastic, or back ease/)
  assert.throws(() => controls.set('pop', 'elastic.out(9, 0.3)'), /amplitude should be between 1 and 3/)
  assert.throws(() => createControls('bad-ease', { e: ease('bounce.out') }), /e: invalid default/)
  assert.deepEqual(parseEase('elastic.inOut'), { family: 'elastic', direction: 'inOut', power: 1, outPower: 1, amplitude: 1, period: 0.45, overshoot: 1.70158 })
  for (const name of ['elastic.out(1, 0.3)', 'elastic.in', 'elastic.inOut', 'back.out', 'back.in(3)', 'back.inOut']) {
    assert.ok(Math.abs(easeAt(name, 0)) < 1e-9 && Math.abs(easeAt(name, 1) - 1) < 1e-9, `${name} goes from 0 to 1`)
  }
  assert.ok(easeAt('elastic.out(1, 0.3)', 0.5) > 1, 'elastic overshoots')
  assert.ok(easeAt('back.in', 0.2) < 0, 'back.in pulls back first')
  assert.ok(Math.abs(easeAt('back.inOut', 0.5) - 0.5) < 1e-9, 'inOut is symmetric')
})

test('update is all or nothing and reports what changed', () => {
  const controls = createControls('atomic', { speed: number(1, { min: 0, max: 2 }), group: { a: 1 } })
  const changes = []
  controls.onSchemaChange((change) => changes.push(change))
  assert.throws(() => controls.update('speed', { label: 'Fast', min: 5 }), /needs min < max/)
  assert.equal(controls.nodes[0].label, 'Speed', 'nothing changed')
  assert.deepEqual(changes, [])
  controls.update('group', { open: true })
  assert.deepEqual(changes, [{ type: 'update', path: 'group', keys: ['open'] }])
})

test('a bind stays with the control it was made for', () => {
  const controls = createControls('rebind', { a: 1 })
  const seen = []
  controls.bind('a', (value) => seen.push(value))
  controls.remove('a')
  controls.add('a', 5)
  controls.set('a', 6)
  assert.deepEqual(seen, [1], 'the old bind does not follow the new control')
})

test('power eases: GSAP names, continuous strength, and uneven inOut', () => {
  const controls = createControls('powers', { a: ease(), b: ease('power.inOut(1, 3)'), c: ease('power.out(2.5)') })
  assert.equal(controls.values.a, 'power2.out', 'default')
  controls.set('a', 'power.inOut(2, 2)')
  assert.equal(controls.values.a, 'power2.inOut', 'native GSAP name when it exists')
  controls.set('a', 'power.in(1.5)')
  assert.equal(controls.values.a, 'power.in(1.5)')
  assert.throws(() => controls.set('a', 'power.in(9)'), /power should be between 0 and 5/)
  // GSAP's formulas: power2 is a cubic.
  assert.ok(Math.abs(easeAt('power2.in', 0.5) - 0.125) < 1e-9)
  assert.ok(Math.abs(easeAt('power2.out', 0.5) - 0.875) < 1e-9)
  assert.ok(Math.abs(easeAt('power2.inOut', 0.25) - 0.0625) < 1e-9)
  assert.ok(Math.abs(easeAt('power0.out', 0.3) - 0.3) < 1e-9, 'power0 is linear')
  // Uneven inOut: a soft start and a strong end, joined with the same speed at the middle.
  const uneven = easeFn('power.inOut(1, 3)')
  assert.ok(uneven(0.5) > 0.5, 'more of the way done at mid-time when the end is stronger')
  const slope = (t) => (uneven(t + 1e-6) - uneven(t - 1e-6)) / 2e-6
  assert.ok(Math.abs(slope(0.5 - 1e-3) - slope(0.5 + 1e-3)) < 0.05, 'no kink at the middle')
  assert.equal(easeFn('elastic.out(1, 0.3)')(1), 1)
})

test('a schema can be built from the factories passed in', async () => {
  const { factories, number: numberFactory, select: selectFactory } = await import('../dist/index.js')
  const built = createControls('built', (c) => {
    assert.equal(c, factories)
    return { speed: c.number(0.8, { min: 0, max: 2 }), mode: c.select('a', ['a', 'b']), nested: { on: true } }
  })
  const plain = createControls('plain', { speed: numberFactory(0.8, { min: 0, max: 2 }), mode: selectFactory('a', ['a', 'b']), nested: { on: true } })
  assert.deepEqual(built.nodes, plain.nodes)
  assert.deepEqual(built.values, plain.values)
  assert.equal(factories.number, numberFactory)
})
