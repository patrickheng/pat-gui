// Tweakpane-style bindings: add, addFolder, addButton, addSeparator, refresh.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createControls, number } from '../dist/index.js'

class Vector3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z }
}

test('createControls works without a schema', () => {
  const pane = createControls('empty')
  assert.deepEqual(pane.values, {})
  assert.deepEqual(pane.toJSON(), {})
})

test('add infers the control from the current value', () => {
  const params = { speed: 0.8, visible: true, tint: '#FF3366', title: 'Hi', offset: [0, 0], model: [1, 0, 0, 0, 1, 0, 0, 0, 1] }
  const pane = createControls('infer')
  for (const key of Object.keys(params)) pane.add(params, key)
  const types = Object.fromEntries(pane.nodes.map((node) => [node.key, node.type]))
  assert.deepEqual(types, { speed: 'number', visible: 'toggle', tint: 'color', title: 'text', offset: 'point', model: 'matrix' })
  assert.equal(pane.values.tint, '#ff3366')
})

test('edits write the property; the object stays the same', () => {
  const params = { speed: 0.8, offset: [0, 0], at: { x: 1, y: 2 } }
  const offset = params.offset
  const at = params.at
  const pane = createControls('write')
  pane.add(params, 'speed', { min: 0, max: 2 })
  pane.add(params, 'offset')
  pane.add(params, 'at')
  pane.set('speed', 1.5)
  pane.set('offset', [3, 4])
  pane.set('at', [5, 6])
  assert.equal(params.speed, 1.5)
  assert.equal(params.offset, offset)
  assert.deepEqual(offset, [3, 4])
  assert.equal(params.at, at)
  assert.deepEqual(at, { x: 5, y: 6 })
  pane.reset()
  assert.equal(params.speed, 0.8)
  assert.deepEqual(offset, [0, 0])
})

test('changes made to the object show after refresh, without writing back', () => {
  let writes = 0
  const params = { _speed: 0.8, get speed() { return this._speed }, set speed(v) { writes++; this._speed = v } }
  const pane = createControls('pull')
  const binding = pane.add(params, 'speed', { min: 0, max: 2 })
  const seen = []
  binding.on('change', ({ value, source }) => seen.push([value, source]))
  params._speed = 1.2
  assert.equal(pane.values.speed, 0.8)
  pane.refresh()
  assert.equal(pane.values.speed, 1.2)
  assert.equal(binding.value, 1.2)
  assert.deepEqual(seen, [[1.2, 'refresh']])
  assert.equal(writes, 0, 'a pulled value is not written back')
  pane.refresh()
  assert.equal(seen.length, 1, 'no event when nothing changed')
})

test('a value the control cannot hold is left alone', () => {
  const params = { speed: 0.5 }
  const pane = createControls('range')
  pane.add(params, 'speed', { min: 0, max: 1 })
  params.speed = 5
  pane.refresh()
  assert.equal(pane.values.speed, 0.5)
  assert.equal(params.speed, 5, 'the object is not clamped')
})

test('engine objects are shared, not copied', () => {
  const mesh = { position: new Vector3(1, 2, 3) }
  const pane = createControls('engine')
  pane.add(mesh, 'position', { min: -10, max: 10 })
  assert.equal(pane.values.position, mesh.position)
  pane.set('position', [4, 5, 6])
  assert.deepEqual({ ...mesh.position }, { x: 4, y: 5, z: 6 })
  mesh.position.x = 7
  pane.refresh()
  assert.equal(pane.get('position').x, 7)
})

test('views and options choose the control', () => {
  const params = { mode: 'soft', size: 2, dial: 0.5, curve: 'power2.out', bounce: { stiffness: 200, damping: 20, mass: 1 }, accent: 'red' }
  const pane = createControls('views')
  pane.add(params, 'mode', { options: ['soft', 'crisp'] })
  pane.add(params, 'size', { options: { Small: 1, Large: 2 }, view: 'radio' })
  pane.add(params, 'dial', { view: 'knob', min: 0, max: 1 })
  pane.add(params, 'curve', { view: 'ease' })
  pane.add(params, 'bounce', { view: 'spring' })
  const byKey = Object.fromEntries(pane.nodes.map((node) => [node.key, node]))
  assert.equal(byKey.mode.type, 'select')
  assert.equal(byKey.size.type, 'radio')
  assert.equal(byKey.dial.knob, true)
  assert.equal(byKey.curve.type, 'ease')
  assert.equal(byKey.bounce.type, 'spring')
  pane.set('bounce', { stiffness: 300, damping: 10, mass: 2 })
  assert.deepEqual(params.bounce, { stiffness: 300, damping: 10, mass: 2 })
  assert.throws(() => pane.add(params, 'mode', { options: ['a', 'b'] }), /unknown option|mode2/)
  assert.throws(() => pane.add({ settings: { a: { b: 1 } } }, 'settings'), /settings: .*Pass \{ view \}/)
  assert.ok(!pane.nodes.some((node) => node.key === 'settings'), 'a failed binding adds nothing')
})

test('read-only bindings follow the object', () => {
  const stats = { calls: 12 }
  const pane = createControls('monitor')
  pane.add(stats, 'calls', { readonly: true })
  pane.add(stats, 'calls', { key: 'graph', view: 'graph', min: 0, max: 100 })
  assert.equal(pane.nodes[0].type, 'monitor')
  assert.equal(pane.nodes[1].graph, true)
  stats.calls = 40
  pane.refresh()
  assert.equal(pane.values.calls, 40)
  assert.equal(pane.values.graph, 40)
  assert.deepEqual(pane.toJSON(), {}, 'monitors are not saved')
})

test('folders, repeated keys, buttons, and separators', () => {
  const key = { intensity: 1 }
  const fill = { intensity: 0.5 }
  const pane = createControls('groups')
  const lights = pane.addFolder({ title: 'Key lights' })
  assert.equal(lights.path, 'keyLights')
  const a = lights.add(key, 'intensity', { min: 0, max: 4 })
  const b = lights.add(fill, 'intensity', { min: 0, max: 4 })
  assert.equal(a.path, 'keyLights.intensity')
  assert.equal(b.path, 'keyLights.intensity2')
  pane.set('keyLights.intensity2', 2)
  assert.equal(fill.intensity, 2)
  assert.equal(key.intensity, 1)

  let clicks = 0
  const replay = pane.addButton({ title: 'Replay' }).on('click', () => clicks++)
  pane.trigger(replay.path)
  assert.equal(clicks, 1)
  const removeLine = pane.addSeparator('More')
  assert.equal(pane.nodes.filter((node) => node.type === 'separator').length, 1)
  removeLine()
  assert.equal(pane.nodes.filter((node) => node.type === 'separator').length, 0)

  b.dispose()
  assert.equal(pane.get('keyLights.intensity2'), undefined)
  pane.set('keyLights.intensity', 3)
  assert.equal(key.intensity, 3)
  lights.dispose()
  assert.equal(pane.get('keyLights'), undefined)
  pane.refresh()
})

test('bindings mix with a schema, presets, and before', () => {
  const params = { gap: 12 }
  const pane = createControls('mixed', { speed: number(1, { min: 0, max: 2 }) })
  pane.add(params, 'gap', { min: 0, max: 64, before: 'speed' })
  assert.deepEqual(pane.nodes.map((node) => node.key), ['gap', 'speed'])
  const result = pane.load({ gap: 32, speed: 2 })
  assert.deepEqual(result.applied.sort(), ['gap', 'speed'])
  assert.equal(params.gap, 32, 'presets reach the object')
  assert.deepEqual(pane.toJSON(), { gap: 32, speed: 2 })
})

test('from() puts a bound property in a typed schema', async () => {
  const { from } = await import('../dist/index.js')
  const params = { speed: 0.8, mode: 'soft' }
  const mesh = { position: new Vector3(1, 2, 3) }
  const scene = createControls('from', {
    speed: from(params, 'speed', { min: 0, max: 2 }),
    mode: from(params, 'mode', { options: ['soft', 'crisp'] }),
    look: { position: from(mesh, 'position') },
  })
  assert.equal(scene.nodes[1].type, 'select')
  assert.equal(scene.values.look.position, mesh.position, 'engine objects are shared')
  scene.set('speed', 1.5)
  scene.set('mode', 'crisp')
  assert.deepEqual(params, { speed: 1.5, mode: 'crisp' })
  params.speed = 0.2
  scene.refresh()
  assert.equal(scene.values.speed, 0.2)
  scene.reset()
  assert.deepEqual(params, { speed: 0.8, mode: 'soft' }, 'reset reaches the object')
  scene.load({ speed: 1 })
  assert.equal(params.speed, 1, 'presets reach the object')

  // Through add, and inside folders added later
  const extra = { gap: 4 }
  scene.add('layout', { gap: from(extra, 'gap', { min: 0, max: 10 }) })
  scene.set('layout.gap', 8)
  assert.equal(extra.gap, 8)
  extra.gap = 2
  scene.refresh()
  assert.equal(scene.get('layout.gap'), 2)
  scene.remove('layout')
  scene.refresh()
  assert.throws(() => createControls('bad', { x: from({ x: { a: { b: 1 } } }, 'x') }), /x: .*Pass \{ view \}/)
})
