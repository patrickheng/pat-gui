// Interop with engine math types. The fakes reproduce the public shapes of
// Three.js, OGL, and gl-matrix objects without depending on those libraries.
import assert from 'node:assert/strict'
import test from 'node:test'
import { color, createControls, hexToRgb, list, mat3, mat4, monitor, number, quat, vec2, vec3, vec4 } from '../dist/index.js'

const near = (actual, expected, epsilon = 1e-6) =>
  assert.ok(Array.from(actual).every((n, i) => Math.abs(n - expected[i]) < epsilon), `${Array.from(actual)} ≉ ${expected}`)

// Three.js-like: public fields, private fields with getters/setters, change callbacks, `elements`, `set()`.
class ThreeVector3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this }
  get isVector3() { return true }
}
class ThreeQuaternion {
  constructor(x = 0, y = 0, z = 0, w = 1) { this._x = x; this._y = y; this._z = z; this._w = w; this.changes = 0 }
  get x() { return this._x } set x(v) { this._x = v; this.changes++ }
  get y() { return this._y } set y(v) { this._y = v; this.changes++ }
  get z() { return this._z } set z(v) { this._z = v; this.changes++ }
  get w() { return this._w } set w(v) { this._w = v; this.changes++ }
}
class ThreeEuler {
  constructor(x = 0, y = 0, z = 0) { this._x = x; this._y = y; this._z = z; this._order = 'XYZ' }
  get x() { return this._x } set x(v) { this._x = v }
  get y() { return this._y } set y(v) { this._y = v }
  get z() { return this._z } set z(v) { this._z = v }
  get order() { return this._order }
}
class ThreeMatrix4 {
  constructor() { this.elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }
}
class ThreeColor {
  constructor() { this.r = 1; this.g = 1; this.b = 1; this.calls = [] }
  set(value) { this.calls.push(value); const n = Number.parseInt(value.slice(1), 16); this.r = (n >> 16 & 255) / 255; this.g = (n >> 8 & 255) / 255; this.b = (n & 255) / 255; return this }
}
class ThreeBufferAttribute {
  constructor(array) { this.array = array; this.needsUpdate = false }
}
// OGL-like: math types extend Array.
class OglVec3 extends Array { constructor(x = 0, y = 0, z = 0) { super(x, y, z) } get x() { return this[0] } }
class OglQuat extends Array { constructor(x = 0, y = 0, z = 0, w = 1) { super(x, y, z, w) } }
class OglMat3 extends Array { constructor() { super(1, 0, 0, 0, 1, 0, 0, 0, 1) } }
class OglColor extends Array { constructor() { super(0, 0, 0) } }

test('edits Three.js-like vectors in place', () => {
  const position = new ThreeVector3(1, 2, 3)
  const controls = createControls('three-vector', { position: vec3(position, { min: -10, max: 10 }) })
  assert.equal(controls.values.position, position, 'same instance')
  controls.set('position', [4, 5, 6])
  assert.equal(controls.values.position, position)
  assert.deepEqual([position.x, position.y, position.z], [4, 5, 6])
  assert.equal(typeof position.set, 'function', 'methods survive')
  controls.reset()
  assert.deepEqual([position.x, position.y, position.z], [1, 2, 3], 'reset restores the creation snapshot in place')
  assert.deepEqual(controls.toJSON(), { position: [1, 2, 3] }, 'engine objects export portable arrays')
  controls.load({ position: [7, 8, 9] })
  assert.deepEqual([position.x, position.y, position.z], [7, 8, 9])
})

test('edits Three.js-like quaternions through their setters', () => {
  const rotation = new ThreeQuaternion()
  const controls = createControls('three-quat', { rotation: quat(rotation) })
  controls.set('rotation', [0, 1, 0, 1])
  assert.equal(controls.values.rotation, rotation)
  near([rotation.x, rotation.y, rotation.z, rotation.w], [0, Math.SQRT1_2, 0, Math.SQRT1_2])
  assert.equal(rotation.changes, 4, 'setters (and onChange callbacks) run')
  const json = controls.toJSON()
  near(json.rotation, [0, Math.SQRT1_2, 0, Math.SQRT1_2])
  assert.ok(Array.isArray(json.rotation), 'exports components, not private fields')
  const copy = createControls('three-quat', { rotation: quat(new ThreeQuaternion()) })
  copy.load(JSON.stringify(controls))
  near([copy.values.rotation.x, copy.values.rotation.w], [0, Math.SQRT1_2])
})

test('edits Three.js-like Euler rotations and matrices', () => {
  const rotation = new ThreeEuler(0.1, 0.2, 0.3)
  const world = new ThreeMatrix4()
  const controls = createControls('three-euler', { rotation: vec3(rotation), world: mat4(world) })
  controls.set('rotation', [1, 2, 3])
  assert.deepEqual([rotation.x, rotation.y, rotation.z], [1, 2, 3])
  assert.equal(rotation.order, 'XYZ', 'other fields are untouched')
  const translated = [...world.elements]
  translated[12] = 5
  controls.set('world', translated)
  assert.equal(controls.values.world, world)
  assert.equal(world.elements[12], 5)
  assert.equal(controls.nodes[1].rows, 4)
  assert.equal(controls.toJSON().world.length, 16, 'matrices export their elements')
})

test('edits OGL-like Array subclasses in place', () => {
  const position = new OglVec3(1, 2, 3)
  const rotation = new OglQuat()
  const normal = new OglMat3()
  const controls = createControls('ogl', { position: vec3(position), rotation: quat(rotation), normal: mat3(normal) })
  controls.set('position', { x: 3, y: 2, z: 1 })
  controls.set('rotation', [0, 0, 2, 0])
  controls.set('normal', [2, 0, 0, 0, 2, 0, 0, 0, 2])
  assert.ok(controls.values.position instanceof OglVec3)
  assert.deepEqual([...position], [3, 2, 1])
  assert.deepEqual([...rotation], [0, 0, 1, 0])
  assert.deepEqual([...normal], [2, 0, 0, 0, 2, 0, 0, 0, 2])
  assert.deepEqual(controls.toJSON().position, [3, 2, 1], 'JSON is a plain array')
})

test('edits gl-matrix typed arrays in place', () => {
  const position = new Float32Array([0, 0, 0])
  const model = new Float32Array(16)
  model[0] = model[5] = model[10] = model[15] = 1
  const controls = createControls('gl-matrix', { position: vec3(position), model: mat4(model) })
  controls.set('position', [1, 2, 3])
  assert.equal(controls.values.position, position)
  near(position, [1, 2, 3])
  controls.reset()
  near(position, [0, 0, 0])
  assert.equal(controls.values.model, model)
})

test('infers engine objects placed directly in a schema', () => {
  const schema = /** @type {any} */ ({
    position: new ThreeVector3(1, 2, 3),
    rotation: new ThreeEuler(),
    world: new ThreeMatrix4(),
    ogl: new OglVec3(),
    buffer: new Float32Array([1, 2]),
  })
  const controls = createControls('inferred', schema)
  const types = Object.fromEntries(controls.nodes.map((node) => [node.key, node.type]))
  assert.deepEqual(types, { position: 'point', rotation: 'point', world: 'matrix', ogl: 'point', buffer: 'point' })
  assert.equal(controls.values.position, schema.position)
})

test('validates engine values like any other', () => {
  const position = new ThreeVector3()
  const controls = createControls('validation', { position: vec3(position, { min: -1, max: 1 }) })
  assert.throws(() => controls.set('position', [2, 0, 0]), /out of range/)
  assert.deepEqual([position.x, position.y, position.z], [0, 0, 0], 'rejected writes do not touch the object')
  assert.throws(() => vec3(/** @type {any} */ (new ThreeQuaternion())), /vec3 needs 3 components/)
  assert.throws(() => vec2(/** @type {any} */ ([1, 2, 3])), /vec2 needs 2 components/)
  assert.doesNotThrow(() => vec4(new ThreeQuaternion()))
})

test('binds values to uniforms, vectors, and callbacks', () => {
  const uniforms = { uSpeed: { value: 0 }, uOffset: { value: new ThreeVector3() } }
  const material = { color: new ThreeColor() }
  const oglColor = new OglColor()
  const attribute = new ThreeBufferAttribute(new Float32Array(6))
  const position = new OglVec3()
  const controls = createControls('bind', {
    speed: number(0.5, { min: 0, max: 1 }),
    tint: color('#ff0000'),
    offset: vec3([1, 2, 3]),
    points: list([[0, 0, 0], [1, 1, 1]]),
  })
  const stops = [
    controls.bind('speed', uniforms.uSpeed, 'value'),
    controls.bind('offset', uniforms.uOffset, 'value'),
    controls.bind('offset', position),
    controls.bind('tint', (hex) => material.color.set(hex)),
    controls.bind('tint', (hex) => oglColor.splice(0, 3, ...hexToRgb(hex).slice(0, 3))),
    controls.bind('points', (points) => { attribute.array.set(points.flat()); attribute.needsUpdate = true }),
  ]
  assert.equal(uniforms.uSpeed.value, 0.5, 'applies immediately')
  assert.deepEqual([uniforms.uOffset.value.x, uniforms.uOffset.value.y, uniforms.uOffset.value.z], [1, 2, 3])
  assert.ok(uniforms.uOffset.value instanceof ThreeVector3, 'copies into the uniform object in place')
  assert.deepEqual([...position], [1, 2, 3], 'copies into a vector without a key')
  assert.deepEqual(material.color.calls, ['#ff0000'])
  assert.deepEqual([...oglColor], [1, 0, 0])
  near(attribute.array, [0, 0, 0, 1, 1, 1])
  assert.equal(attribute.needsUpdate, true)

  controls.set('speed', 0.75)
  controls.set('tint', '#0000ff')
  controls.set('points', [[2, 2, 2], [3, 3, 3]])
  assert.equal(uniforms.uSpeed.value, 0.75)
  assert.deepEqual(material.color.calls.at(-1), '#0000ff')
  near(attribute.array, [2, 2, 2, 3, 3, 3])
  controls.reset()
  assert.equal(uniforms.uSpeed.value, 0.5, 'follows resets')

  for (const stop of stops) stop()
  controls.set('speed', 0.1)
  assert.equal(uniforms.uSpeed.value, 0.5, 'stops syncing')
})

test('binds plain uniform values by copy and rejects impossible targets', () => {
  const uniforms = { uPoint: { value: null } }
  const controls = createControls('bind-copy', { point: vec2([1, 2]), on: true, level: monitor(0) })
  controls.bind('point', uniforms.uPoint, 'value')
  assert.deepEqual(uniforms.uPoint.value, [1, 2])
  assert.notEqual(uniforms.uPoint.value, controls.values.point, 'copied, not shared')
  assert.throws(() => controls.bind('on', {}), /pass a key or a function/)
  assert.throws(() => controls.bind('nope', {}, 'value'), /Unknown value/)
  const target = { level: -1 }
  controls.bind('level', target, 'level')
  assert.equal(target.level, 0, 'monitors can be bound too')
})

test('follows group resets and loads when bound', () => {
  const uniforms = { uSize: { value: 0 } }
  const controls = createControls('bind-groups', { shape: { size: number(2, { min: 0, max: 10 }) } })
  controls.bind('shape.size', uniforms.uSize, 'value')
  controls.load({ size: 6 }, 'shape')
  assert.equal(uniforms.uSize.value, 6)
  controls.reset('shape')
  assert.equal(uniforms.uSize.value, 2)
  controls.load({ shape: { size: 4 } })
  assert.equal(uniforms.uSize.value, 4)
})
