// Browser tests for the panel. Run the demo server and open /tests.
// They drive the real DOM with keyboard, input, and click events.
// Pointer drags need real pointers (Pointer Capture); check them by hand or with a browser driver.
import {
  bezier, button, color, createControls, folder, interval, knob, list, mat4, monitor,
  mat3, number, quat, radio, select, separator, tabs, text, vec2, vec3,
} from '../dist/index.js'
import { mountPanel } from '../dist/ui.js'

const tests = []
const test = (name, run) => tests.push({ name, run })
const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
function assert(condition, message = 'assertion failed') { if (!condition) throw new Error(message) }
function equal(actual, expected, message = '') {
  const a = JSON.stringify(actual), e = JSON.stringify(expected)
  if (a !== e) throw new Error(`${message} expected ${e}, got ${a}`.trim())
}
function near(actual, expected, epsilon = 1e-4) {
  const values = Array.from(actual)
  if (!values.every((n, i) => Math.abs(n - expected[i]) < epsilon)) throw new Error(`expected ≈ ${expected}, got ${values}`)
}

let count = 0
function mount(schema, options = {}) {
  const container = document.createElement('div')
  document.querySelector('#sandbox').append(container)
  const controls = createControls(`ui-test-${++count}`, schema)
  const panel = mountPanel(controls, { container, ...options })
  const root = panel.element.shadowRoot
  const $ = (selector) => root.querySelector(selector)
  const $$ = (selector) => [...root.querySelectorAll(selector)]
  const row = (label) => {
    const item = $$('.item').find((element) => element.querySelector('.label')?.textContent === label)
    if (!item) throw new Error(`No row labeled ${label}`)
    return item
  }
  return { controls, panel, root, $, $$, row, cleanup() { panel.dispose(); container.remove() } }
}
function type(input, value) {
  input.focus()
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
  input.blur()
}
/** Open a folded list or matrix (they render their content on first open). */
function unfold(row) {
  const toggle = row.querySelector('.label.fold')
  if (toggle?.getAttribute('aria-expanded') === 'false') toggle.click()
  return row
}
function press(target, key, options = {}) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true, ...options }))
}

// ---------------------------------------------------------------------------
// Structure

test('renders rows, folders, tabs, buttons, and separators', async () => {
  const ui = mount({ a: 1, line: separator('Section'), plain: separator(), group: { b: true }, pages: tabs({ one: { c: 'x' }, two: { d: 2 } }), go: button('Go') })
  equal(ui.$$('.label').map((label) => label.textContent), ['A', 'C'], 'closed folders and hidden pages render lazily:')
  ui.$('.folder-toggle').click()
  ui.$$('.tab')[1].click()
  equal(ui.$$('.label').map((label) => label.textContent), ['A', 'B', 'C', 'D'])
  equal(ui.$('.separator.labeled').textContent, 'Section')
  equal(ui.$$('hr.separator').length, 1)
  equal(ui.$$('.tab').map((tab) => tab.textContent), ['One', 'Two'])
  equal(ui.$('.button').textContent, 'Go')
  ui.cleanup()
})

test('closes folders by default and toggles them', async () => {
  const ui = mount({ closed: { a: 1 }, open: folder({ b: 1 }, { open: true }) })
  const [closed, open] = ui.$$('.folder')
  assert(!closed.classList.contains('is-open'), 'plain object folders start closed')
  assert(open.classList.contains('is-open'), 'open: true starts open')
  const toggle = closed.querySelector('.folder-toggle')
  toggle.click()
  assert(closed.classList.contains('is-open'), 'click opens')
  equal(toggle.getAttribute('aria-expanded'), 'true')
  toggle.click()
  equal(toggle.getAttribute('aria-expanded'), 'false')
  ui.cleanup()
})

test('switches tabs with clicks and arrow keys', async () => {
  const ui = mount({ pages: tabs({ one: { a: 1 }, two: { b: 2 }, three: { c: 3 } }) })
  const tabList = ui.$$('.tab')
  const pages = ui.$$('.tabpanel')
  equal(pages.map((page) => page.hidden), [false, true, true])
  tabList[1].click()
  equal(pages.map((page) => page.hidden), [true, false, true])
  equal(tabList[1].getAttribute('aria-selected'), 'true')
  press(tabList[1], 'ArrowRight')
  equal(pages.map((page) => page.hidden), [true, true, false])
  press(tabList[2], 'ArrowRight')
  equal(pages.map((page) => page.hidden), [false, true, true], 'wraps around:')
  ui.cleanup()
})

// ---------------------------------------------------------------------------
// Numbers

test('types into number fields, clamps, and reverts invalid input', async () => {
  const ui = mount({ size: number(10, { min: 0, max: 100, step: 1 }), free: 0.5 })
  const input = ui.row('Size').querySelector('.field')
  type(input, '42')
  equal(ui.controls.values.size, 42)
  type(input, '500')
  equal(ui.controls.values.size, 100, 'clamped:')
  type(input, 'abc')
  equal(ui.controls.values.size, 100, 'ignored:')
  equal(input.value, '100', 'reverted display:')
  type(ui.row('Free').querySelector('.field'), '-12.5')
  equal(ui.controls.values.free, -12.5)
  ui.cleanup()
})

test('steps number fields with arrows and modifiers', async () => {
  const ui = mount({ size: number(10, { min: 0, max: 100, step: 1 }) })
  const input = ui.row('Size').querySelector('.field')
  press(input, 'ArrowUp')
  equal(ui.controls.values.size, 11)
  press(input, 'ArrowUp', { shiftKey: true })
  equal(ui.controls.values.size, 21)
  press(input, 'ArrowDown', { altKey: true })
  equal(ui.controls.values.size, 20.9)
  ui.cleanup()
})

test('moves pill sliders with the keyboard', async () => {
  const ui = mount({ size: number(5, { min: 0, max: 10, step: 1 }) })
  const slider = ui.row('Size').querySelector('.pill')
  equal(slider.getAttribute('role'), 'slider')
  press(slider, 'ArrowRight')
  equal(ui.controls.values.size, 6)
  press(slider, 'PageDown')
  equal(ui.controls.values.size, 0, 'clamped at min:')
  press(slider, 'End')
  equal(ui.controls.values.size, 10)
  press(slider, 'Home')
  equal(ui.controls.values.size, 0)
  await frame()
  equal(slider.getAttribute('aria-valuenow'), '0')
  equal(ui.row('Size').querySelector('.pill-fill').style.width, '0%')
  press(slider, 'End')
  await frame()
  equal(ui.row('Size').querySelector('.pill-fill').style.width, '100%')
  ui.cleanup()
})

test('types into a pill slider after a click or Enter', async () => {
  const ui = mount({ size: number(5, { min: 0, max: 10, step: 1, unit: 'px' }) })
  const pill = ui.row('Size').querySelector('.pill')
  const input = pill.querySelector('input')
  equal(input.value, '5')
  equal(pill.querySelector('.unit').textContent, 'px')
  press(pill, 'Enter')
  assert(pill.classList.contains('is-editing'), 'Enter starts editing')
  equal(ui.root.activeElement, input)
  input.value = '8'
  input.dispatchEvent(new Event('change'))
  equal(ui.controls.values.size, 8)
  press(input, 'Enter')
  assert(!pill.classList.contains('is-editing'), 'Enter commits and leaves editing')
  ui.cleanup()
})

test('turns knobs with the keyboard and draws their angle', async () => {
  const ui = mount({ gain: knob(0.5, { min: 0, max: 1, step: 0.1 }) })
  const dial = ui.row('Gain').querySelector('.knob')
  press(dial, 'ArrowUp')
  equal(ui.controls.values.gain, 0.6)
  press(dial, 'End')
  await frame()
  equal(dial.querySelector('.knob-hand').getAttribute('transform'), 'rotate(135 16 16)')
  equal(ui.row('Gain').querySelector('.field').value, '1.0')
  ui.cleanup()
})

test('shows units and custom formats', async () => {
  const ui = mount({ time: number(0.5, { min: 0, max: 2, unit: 's' }), pct: number(0.25, { format: (n) => `${n * 100}%` }) })
  equal(ui.row('Time').querySelector('.unit').textContent, 's')
  equal(ui.row('Pct').querySelector('.field').value, '25%')
  ui.cleanup()
})

// ---------------------------------------------------------------------------
// Other inputs

test('edits toggles, text, selects, and radios', async () => {
  const ui = mount({ on: true, name: text('a'), notes: text('', { multiline: true }), mode: select('b', ['a', 'b']), size: radio(1, { S: 1, M: 2, L: 3 }) })
  ui.row('On').querySelector('input').click()
  equal(ui.controls.values.on, false)
  type(ui.row('Name').querySelector('input'), 'hello')
  equal(ui.controls.values.name, 'hello')
  assert(ui.row('Notes').querySelector('textarea'), 'multiline uses a textarea')
  const selectElement = ui.row('Mode').querySelector('select')
  equal(selectElement.options[selectElement.selectedIndex].textContent, 'B')
  selectElement.value = '0'
  selectElement.dispatchEvent(new Event('change'))
  equal(ui.controls.values.mode, 'a')
  const segments = ui.row('Size').querySelectorAll('.segment')
  segments[2].click()
  equal(ui.controls.values.size, 3)
  await frame()
  equal([...segments].map((segment) => segment.getAttribute('aria-checked')), ['false', 'false', 'true'])
  ui.cleanup()
})

test('edits colors through the hex field and rejects invalid colors', async () => {
  const ui = mount({ tint: color('#000000', { alpha: true }) })
  const input = ui.row('Tint').querySelector('.field')
  type(input, '#F00')
  equal(ui.controls.values.tint, '#ff0000ff')
  type(input, 'red')
  equal(ui.controls.values.tint, '#ff0000ff')
  assert(ui.$('.status').classList.contains('is-error'), 'shows an error')
  const swatch = ui.row('Tint').querySelector('.swatch')
  swatch.click()
  const picker = ui.$('.popover.picker')
  assert(picker && !picker.hidden, 'swatch opens the picker popover')
  equal(swatch.getAttribute('aria-expanded'), 'true')
  assert(!ui.row('Tint').querySelector('.sv'), 'the picker floats outside the row')
  assert(picker.querySelector('.alpha'), 'alpha strip')
  await frame()
  equal(picker.querySelector('.sv').style.backgroundColor, 'rgb(255, 0, 0)')
  press(picker, 'Escape')
  assert(picker.hidden, 'Escape closes the picker')
  swatch.click()
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
  assert(picker.hidden, 'an outside click closes the picker')
  equal(swatch.getAttribute('aria-expanded'), 'false')
  swatch.click()
  swatch.click()
  assert(picker.hidden, 'the swatch toggles the picker')
  ui.cleanup()
})

test('edits intervals and Bézier curves', async () => {
  const ui = mount({ band: interval([2, 4], { min: 0, max: 10, step: 1 }), curve: bezier() })
  const [from, to] = ui.row('Band').querySelectorAll('.field')
  type(from, '6')
  equal(ui.controls.values.band, [4, 4], 'from cannot pass to:')
  type(to, '9')
  equal(ui.controls.values.band, [4, 9])
  type(ui.row('Curve').querySelector('.field'), '0.1, 0.2, 0.3, 1.4')
  equal(ui.controls.values.curve, [0.1, 0.2, 0.3, 1.4])
  type(ui.row('Curve').querySelector('.field'), '1, 2')
  equal(ui.controls.values.curve, [0.1, 0.2, 0.3, 1.4], 'rejects incomplete curves:')
  ui.cleanup()
})

test('runs buttons', async () => {
  let clicks = 0
  const ui = mount({ go: button('Go', () => clicks++) })
  ui.controls.onAction('go', () => clicks++)
  ui.$('.button').click()
  equal(clicks, 2)
  ui.cleanup()
})

// ---------------------------------------------------------------------------
// Vectors, rotations, matrices, lists

test('edits vectors in array, object, and typed-array shapes', async () => {
  const ui = mount({ a: vec2([0, 0], { min: -10, max: 10 }), b: vec3({ x: 0, y: 0, z: 0 }), c: vec3(new Float32Array(3)) })
  const fields = (label) => ui.row(label).querySelectorAll('.field')
  type(fields('A')[1], '5')
  equal(ui.controls.values.a, [0, 5])
  type(fields('B')[2], '3')
  equal(ui.controls.values.b, { x: 0, y: 0, z: 3 })
  type(fields('C')[0], '1.5')
  assert(ui.controls.values.c instanceof Float32Array, 'keeps Float32Array')
  near(ui.controls.values.c, [1.5, 0, 0])
  equal([...ui.row('A').querySelectorAll('.prefix')].map((p) => p.textContent), ['X', 'Y'])
  assert(ui.row('A').querySelector('.pad-toggle'), '2D vectors have a pad')
  assert(!ui.row('B').querySelector('.pad-toggle'), '3D vectors do not')
  ui.cleanup()
})

test('edits quaternions as Euler angles', async () => {
  const ui = mount({ rotation: quat() })
  const [x, y] = ui.row('Rotation').querySelectorAll('.field')
  type(y, '90')
  near(ui.controls.values.rotation, [0, Math.SQRT1_2, 0, Math.SQRT1_2])
  type(x, '30')
  equal(Number(y.value.replace('°', '')), 90, 'keeps the other angles:')
  ui.controls.set('rotation', [0, 0, 0, 1])
  await frame()
  equal([...ui.row('Rotation').querySelectorAll('.field')].map((field) => Number(field.value)), [0, 0, 0], 'external changes update the angles:')
  assert(!ui.row('Rotation').querySelector('.readout'), 'shows only the angles')
  ui.cleanup()
})

test('edits matrices row by row in column-major storage', async () => {
  const ui = mount({ model: mat4() })
  equal(ui.row('Model').querySelectorAll('.field').length, 0, 'folded matrices build nothing:')
  const fields = unfold(ui.row('Model')).querySelectorAll('.field')
  equal(fields.length, 16)
  // Row 1, column 4 is the X translation: index 12 in column-major order.
  type(fields[3], '5')
  equal(ui.controls.values.model[12], 5)
  equal(ui.controls.values.model[3], 0)
  ui.cleanup()
})

test('adds and removes list items within limits', async () => {
  const ui = mount({ points: list([[0, 0]], { min: -5, max: 5, minItems: 1, maxItems: 3 }) })
  const add = unfold(ui.row('Points')).querySelector('.button:not([hidden])')
  add.click()
  await frame()
  equal(ui.controls.values.points, [[0, 0], [0, 0]], 'duplicates the last item:')
  equal(ui.row('Points').querySelectorAll('.list-row').length, 2)
  type(ui.row('Points').querySelectorAll('.list-row')[1].querySelector('.field'), '4')
  equal(ui.controls.values.points, [[0, 0], [4, 0]])
  add.click()
  await frame()
  assert(add.hidden, 'add is hidden at maxItems')
  ui.row('Points').querySelectorAll('.list-row')[0].querySelector('.icon').click()
  await frame()
  equal(ui.controls.values.points, [[4, 0], [4, 0]])
  for (const remove of ui.row('Points').querySelectorAll('.list-row .icon')) { remove.click(); await frame() }
  equal(ui.controls.values.points.length, 1, 'never below minItems:')
  ui.cleanup()
})

test('edits flat typed-array lists with a stride', async () => {
  const ui = mount({ buffer: list(new Float32Array([0, 0, 0, 1, 1, 1]), { stride: 3 }) })
  const rows = unfold(ui.row('Buffer')).querySelectorAll('.list-row')
  equal(rows.length, 2)
  type(rows[1].querySelectorAll('.field')[2], '7')
  assert(ui.controls.values.buffer instanceof Float32Array, 'keeps the typed array')
  near(ui.controls.values.buffer, [0, 0, 0, 1, 1, 7])
  ui.cleanup()
})

// ---------------------------------------------------------------------------
// Updates and conditions

test('reflects set() and direct mutations on the next frame', async () => {
  const ui = mount({ size: number(1, { min: 0, max: 10 }), on: true })
  ui.controls.set('size', 7)
  ui.controls.values.on = false
  await frame()
  equal(ui.row('Size').querySelector('.field').value, '7.0')
  equal(ui.row('On').querySelector('input').checked, false)
  ui.cleanup()
})

test('applies hidden and disabled conditions live', async () => {
  const ui = mount({ on: true, size: number(1, { disabled: (v) => !v.on }), extra: number(1, { hidden: (v) => !v.on }) })
  await frame()
  assert(!ui.row('Size').classList.contains('is-disabled'), 'enabled')
  ui.controls.set('on', false)
  await frame()
  assert(ui.row('Size').classList.contains('is-disabled'), 'disabled')
  assert(ui.row('Size').inert, 'disabled rows are inert')
  assert(ui.row('Extra').hidden, 'hidden')
  ui.cleanup()
})

test('samples monitors as values, logs, and graphs', async () => {
  const ui = mount({ level: monitor(0, { interval: 0 }), log: monitor('a', { lines: 3, interval: 0 }), wave: monitor(0, { graph: true, interval: 0 }) })
  ui.controls.values.level = 3.14159
  await frame()
  equal(ui.row('Level').querySelector('.readout').textContent, '3.142')
  ui.controls.values.log = 'b'
  await frame()
  await frame()
  equal(ui.row('Log').querySelector('.log').textContent, 'a\nb', 'logs only changes:')
  ui.controls.values.wave = 1
  await frame()
  assert(ui.row('Wave').querySelector('polyline').getAttribute('points').length > 0, 'draws the graph')
  ui.cleanup()
})

// ---------------------------------------------------------------------------
// Menus, persistence, and panel lifecycle

test('resets one group from its menu', async () => {
  const ui = mount({ a: { x: number(1, { min: 0, max: 10 }) }, b: { y: number(1, { min: 0, max: 10 }) } })
  ui.controls.set('a.x', 5)
  ui.controls.set('b.y', 5)
  const menuButton = ui.$$('.folder')[0].querySelector('.icon')
  menuButton.click()
  equal(menuButton.getAttribute('aria-expanded'), 'true')
  equal(ui.$$('.menu-item').map((item) => item.textContent), ['Copy JSON', 'Paste JSON', 'Export file…', 'Import file…', 'Reset A'])
  ui.$$('.menu-item').at(-1).click()
  equal(ui.controls.values, { a: { x: 1 }, b: { y: 5 } })
  assert(!ui.$('.menu'), 'menu closes')
  menuButton.click()
  press(ui.$('.menu'), 'Escape')
  assert(!ui.$('.menu'), 'Escape closes')
  ui.cleanup()
})

test('persists values and restores them on the next mount', async () => {
  const key = 'pat-gui:ui-test-persist'
  localStorage.removeItem(key)
  const schema = { size: number(1, { min: 0, max: 10 }) }
  const container = document.createElement('div')
  document.querySelector('#sandbox').append(container)
  const first = createControls('ui-test-persist', schema)
  const panel = mountPanel(first, { container, persist: true })
  first.set('size', 8)
  await wait(300)
  equal(JSON.parse(localStorage.getItem(key)), { size: 8 })
  panel.dispose()
  const second = createControls('ui-test-persist', schema)
  mountPanel(second, { container, persist: true }).dispose()
  equal(second.values.size, 8)
  localStorage.setItem(key, '{"size": 99}')
  const third = createControls('ui-test-persist', schema)
  mountPanel(third, { container, persist: true }).dispose()
  equal(third.values.size, 1, 'ignores invalid saved values:')
  localStorage.removeItem(key)
  container.remove()
})

test('toggles with a key, except while typing', async () => {
  const ui = mount({ a: 1 }, { toggleKey: 'g', visible: false })
  assert(ui.panel.element.hidden, 'starts hidden')
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', bubbles: true, composed: true }))
  assert(!ui.panel.element.hidden, 'g shows')
  const field = document.createElement('input')
  document.body.append(field)
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', bubbles: true, composed: true }))
  assert(!ui.panel.element.hidden, 'typing g in an input does nothing')
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', metaKey: true, bubbles: true }))
  assert(!ui.panel.element.hidden, 'modifier shortcuts are ignored')
  field.remove()
  ui.panel.hide()
  assert(ui.panel.element.hidden, 'hide()')
  ui.cleanup()
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', bubbles: true }))
  assert(!ui.panel.element.isConnected && ui.panel.element.hidden, 'dispose removes the panel and its key listener')
})

test('collapses, applies themes, and floats when no container is given', async () => {
  const controls = createControls('ui-test-float', { a: 1 })
  const panel = mountPanel(controls, { theme: 'dark', position: 'bottom-left', width: 300 })
  const shell = panel.element.shadowRoot.querySelector('.panel')
  equal(shell.dataset.theme, 'dark')
  equal(panel.element.style.position, 'fixed')
  equal([panel.element.style.bottom, panel.element.style.left, panel.element.style.width], ['12px', '12px', '300px'])
  panel.setExpanded(false)
  assert(shell.classList.contains('is-collapsed'), 'collapsed')
  const toggle = shell.querySelector('.head-toggle')
  toggle.click() // Keyboard activation (Enter or Space) has detail 0, like click().
  assert(!shell.classList.contains('is-collapsed'), 'keyboard expands')
  equal(toggle.getAttribute('aria-expanded'), 'true')
  panel.dispose()
  assert(!panel.element.isConnected, 'disposed')
})

test('shows an error toast for invalid panel input', async () => {
  const ui = mount({ tint: '#000000' })
  type(ui.row('Tint').querySelector('.field'), 'nope')
  assert(ui.$('.status').classList.contains('is-visible'), 'visible')
  assert(ui.$('.status').textContent.length > 0, 'has a message')
  ui.cleanup()
})

// ---------------------------------------------------------------------------
// Engine objects (Three.js-, OGL-, and gl-matrix-like)

class ThreeVector3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z } set(x, y, z) { Object.assign(this, { x, y, z }); return this } }
class ThreeQuaternion {
  constructor() { this._x = 0; this._y = 0; this._z = 0; this._w = 1; this.changes = 0 }
  get x() { return this._x } set x(v) { this._x = v; this.changes++ }
  get y() { return this._y } set y(v) { this._y = v; this.changes++ }
  get z() { return this._z } set z(v) { this._z = v; this.changes++ }
  get w() { return this._w } set w(v) { this._w = v; this.changes++ }
}
class ThreeMatrix4 { constructor() { this.elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } }
class OglMat3 extends Array { constructor() { super(1, 0, 0, 0, 1, 0, 0, 0, 1) } }

test('edits engine objects in place from the panel', async () => {
  const position = new ThreeVector3(1, 2, 3)
  const rotation = new ThreeQuaternion()
  const world = new ThreeMatrix4()
  const normal = new OglMat3()
  const buffer = new Float32Array([0, 0, 0])
  const ui = mount({ position: vec3(position), rotation: quat(rotation), world: mat4(world), normal: mat3(normal), buffer: vec3(buffer) })
  equal([...ui.row('Position').querySelectorAll('.field')].map((field) => field.value), ['1', '2', '3'], 'reads instance fields:')
  type(ui.row('Position').querySelectorAll('.field')[0], '9')
  equal([position.x, position.y, position.z], [9, 2, 3])
  assert(ui.controls.values.position === position, 'same instance')
  type(ui.row('Rotation').querySelectorAll('.field')[1], '90')
  near([rotation.x, rotation.y, rotation.z, rotation.w], [0, Math.SQRT1_2, 0, Math.SQRT1_2])
  assert(rotation.changes >= 4, 'setters ran')
  type(unfold(ui.row('World')).querySelectorAll('.field')[3], '5')
  equal(world.elements[12], 5)
  type(unfold(ui.row('Normal')).querySelectorAll('.field')[4], '2')
  equal([...normal], [1, 0, 0, 0, 2, 0, 0, 0, 1])
  assert(ui.controls.values.normal instanceof OglMat3, 'keeps the OGL class')
  type(ui.row('Buffer').querySelectorAll('.field')[2], '4')
  assert(ui.controls.values.buffer === buffer, 'same typed array')
  equal(buffer[2], 4)
  position.set(0, 0, 0)
  await frame()
  equal([...ui.row('Position').querySelectorAll('.field')].map((field) => field.value), ['0', '0', '0'], 'engine-side changes show up:')
  ui.cleanup()
})

test('keeps a bound uniform in sync with panel edits', async () => {
  const uniforms = { uSpeed: { value: 0 } }
  const ui = mount({ speed: number(0.5, { min: 0, max: 1, step: 0.1 }) })
  ui.controls.bind('speed', uniforms.uSpeed, 'value')
  equal(uniforms.uSpeed.value, 0.5)
  press(ui.row('Speed').querySelector('.pill'), 'ArrowRight')
  equal(uniforms.uSpeed.value, 0.6)
  ui.cleanup()
})

test('number fields catch up after being edited and changed elsewhere', async () => {
  const ui = mount({ a: 1 })
  const field = ui.row('A').querySelector('.field')
  type(field, '5')
  ui.controls.set('a', 1)
  await frame()
  equal(field.value, '1.0')
  ui.cleanup()
})

test('controls catch up when code reverts a panel edit before the next frame', async () => {
  const ui = mount({ on: true, mode: radio('a', ['a', 'b']), tint: '#000000' })
  ui.row('On').querySelector('input').click()
  ui.controls.set('on', true)
  ui.row('Mode').querySelectorAll('.segment')[1].click()
  ui.controls.set('mode', 'a')
  type(ui.row('Tint').querySelector('.field'), '#ffffff')
  ui.controls.set('tint', '#000000')
  await frame()
  equal(ui.row('On').querySelector('input').checked, true)
  equal(ui.row('Mode').querySelector('.segment').getAttribute('aria-checked'), 'true')
  equal(ui.row('Tint').querySelector('.field').value, '#000000')
  ui.cleanup()
})

test('shows units on numbers, vectors, lists, and monitors', async () => {
  const ui = mount({
    size: number(4, { unit: 'px' }),
    offset: vec2([0, 0], { unit: 'px' }),
    points: list([[0, 0]], { unit: 'm' }),
    latency: monitor(12, { unit: 'ms', interval: 0 }),
  })
  await frame()
  equal(ui.row('Size').querySelector('.unit').textContent, 'px')
  equal([...ui.row('Offset').querySelectorAll('.unit')].map((unit) => unit.textContent), ['px', 'px'])
  equal(unfold(ui.row('Points')).querySelector('.unit').textContent, 'm')
  equal(ui.row('Latency').querySelector('.readout').textContent, '12 ms')
  ui.cleanup()
})

test('opens one popover or menu at a time', async () => {
  const ui = mount({ a: '#000000', b: '#ffffff', group: { c: 1 } })
  const [first, second] = ui.$$('.swatch')
  first.click()
  second.click()
  equal(ui.$$('.popover').map((popover) => popover.hidden), [true, false])
  ui.$('.folder .icon').click()
  equal(ui.$$('.popover').map((popover) => popover.hidden), [true, true], 'a menu closes the picker:')
  assert(ui.$('.menu'), 'menu is open')
  ui.cleanup()
})

test('folds lists and matrices to a one-line summary', async () => {
  const ui = mount({ points: list([[0, 0]]), model: mat4(), open: list([1, 2], { open: true }) })
  const points = ui.row('Points')
  const summary = points.querySelector('.summary')
  assert(points.querySelector('.value').hidden, 'lists start folded')
  equal(summary.textContent, '1 item')
  equal(ui.row('Model').querySelector('.summary').textContent, '4×4 · identity')
  assert(!ui.row('Open').querySelector('.value').hidden, 'open: true starts unfolded')
  const toggle = points.querySelector('.label.fold')
  equal(toggle.getAttribute('aria-expanded'), 'false')
  toggle.click()
  assert(!points.querySelector('.value').hidden && summary.hidden, 'the label unfolds')
  toggle.click()
  summary.click()
  assert(!points.querySelector('.value').hidden, 'the summary unfolds too')
  ui.controls.set('points', [[0, 0], [1, 1], [2, 2]])
  ui.controls.set('model', [2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  await frame()
  equal(summary.textContent, '3 items')
  equal(ui.row('Model').querySelector('.summary').textContent, '4×4')
  ui.cleanup()
})

test('follows the page theme with setTheme', async () => {
  const ui = mount({ a: 1 }, { theme: 'light' })
  ui.panel.setTheme('dark')
  equal(ui.$('.panel').dataset.theme, 'dark')
  ui.cleanup()
})

test('reads typed text back through parse', async () => {
  const ui = mount({ amount: number(0.25, { min: 0, max: 1, format: (n) => `${Math.round(n * 100)}%`, parse: (text) => Number.parseFloat(text) / 100 }) })
  const input = ui.row('Amount').querySelector('input')
  equal(input.value, '25%')
  type(input, '50%')
  equal(ui.controls.values.amount, 0.5)
  equal(input.value, '50%')
  ui.cleanup()
})

test('keeps updating when one control throws', async () => {
  const original = console.error
  const errors = []
  console.error = (...args) => errors.push(args[0])
  try {
    const ui = mount({ broken: number(1, { hidden: (v) => v.missing.deep }), size: number(1, { min: 0, max: 10 }) })
    ui.controls.set('size', 4)
    await frame()
    equal(ui.row('Size').querySelector('input').value, '4.0', 'other rows still update:')
    assert(!ui.row('Broken').hidden, 'a broken condition shows the row')
    ui.cleanup()
  } finally {
    console.error = original
  }
  assert(errors.length > 0, 'the error is reported')
})

test('shows long lists 100 rows at a time', async () => {
  const ui = mount({ many: list(Array.from({ length: 250 }, (_, i) => i)) })
  const row = unfold(ui.row('Many'))
  equal(row.querySelectorAll('.list-row').length, 100)
  const more = [...row.querySelectorAll('.button')].find((b) => b.textContent.startsWith('Show all'))
  equal(more.textContent, 'Show all 250')
  more.click()
  equal(row.querySelectorAll('.list-row').length, 250)
  ui.cleanup()
})

test('renders tab pages on first selection only', async () => {
  const ui = mount({ pages: tabs({ one: { a: 1 }, two: { b: 2 } }) })
  equal(ui.$$('.tabpanel')[1].children.length, 0)
  ui.$$('.tab')[1].click()
  assert(ui.$$('.tabpanel')[1].children.length > 0, 'renders on select')
  ui.controls.set('two.b', 7)
  await frame()
  equal(ui.row('B').querySelector('input').value, '7.0')
  ui.cleanup()
})

// ---------------------------------------------------------------------------
// Runner

const output = document.querySelector('#results')
const results = []
for (const { name, run } of tests) {
  const item = document.createElement('li')
  try {
    await run()
    results.push({ name, ok: true })
    item.textContent = `✓ ${name}`
  } catch (error) {
    results.push({ name, ok: false, error: error.message })
    item.className = 'fail'
    item.textContent = `✗ ${name}`
    const detail = document.createElement('pre')
    detail.textContent = error.stack ?? error.message
    item.append(detail)
  }
  output.append(item)
}
const failed = results.filter((result) => !result.ok).length
const summary = document.querySelector('#summary')
summary.textContent = failed ? `${failed} of ${results.length} failed` : `All ${results.length} passed`
summary.classList.toggle('failed', failed > 0)
window.__results = results
