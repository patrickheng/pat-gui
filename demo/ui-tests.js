// Browser tests for the panel. Run the demo server and open /tests.
// They drive the real DOM with keyboard, input, and click events.
// Pointer drags need real pointers (Pointer Capture); check them by hand or with a browser driver.
import {
  bezier, button, color, createControls, folder, interval, knob, list, mat4, monitor,
  mat3, number, quat, radio, select, separator, spring, ease, tabs, text, vec2, vec3,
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
function near(actual, expected, epsilon = 1e-4, message = '') {
  const values = Array.from(actual)
  if (!values.every((n, i) => Math.abs(n - expected[i]) < epsilon)) throw new Error(`${message} expected ≈ ${expected}, got ${values}`.trim())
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
  const header = shell.querySelector('.head')
  const body = shell.querySelector('.body')
  const toggle = shell.querySelector('.head-toggle')
  const field = body.querySelector('input')
  field.focus()
  const wide = shell.getBoundingClientRect()
  panel.setExpanded(false)
  assert(shell.classList.contains('is-collapsed'), 'collapsed')
  equal(body.getBoundingClientRect().height, 0, 'body disappears immediately:')
  equal(panel.element.style.width, '34px', 'the shell shrinks to a square:')
  await wait(400)
  const outer = shell.getBoundingClientRect()
  const title = header.getBoundingClientRect()
  near([title.top - outer.top], [outer.bottom - title.bottom])
  near([outer.width], [outer.height], 1, 'a square:')
  near([outer.left], [wide.left], 1, 'docked left, it folds to the left:')
  assert(panel.element.shadowRoot.activeElement === toggle, 'focus returns to the header')
  toggle.click() // Keyboard activation (Enter or Space) has detail 0, like click().
  assert(!shell.classList.contains('is-collapsed'), 'keyboard expands')
  assert(body.getBoundingClientRect().height > 0, 'controls are visible again')
  equal(toggle.getAttribute('aria-expanded'), 'true')
  await wait(400)
  near([shell.getBoundingClientRect().width], [wide.width], 1, 'back to full width:')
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

test('edits springs on their response curve and folds them', async () => {
  const ui = mount({ bounce: spring({ stiffness: 300, damping: 18 }) })
  const graph = ui.$('.curve')
  const item = graph.closest('.item')
  assert(ui.$('.curve-line').getAttribute('d').startsWith('M0 '), 'draws the curve')
  assert(/\d\.\d\d s/.test(ui.$('.curve-caption').textContent), 'shows the settle time')
  equal(item.querySelectorAll('.pill').length, 0, 'no separate sliders:')
  equal([...graph.querySelectorAll('.curve-fields .prefix')].map((p) => p.textContent), ['stiff', 'damp', 'mass'])
  equal(ui.$('.curve-legend').textContent, '← softer · stiffer →↑ bouncier · calmer ↓')
  const [stiffness, damping, mass] = [...graph.querySelectorAll('.curve-fields input')]
  equal([stiffness.value, damping.value, mass.value], ['300', '18', '1'])
  type(mass, '2')
  equal(ui.controls.values.bounce, { stiffness: 300, damping: 18, mass: 2 })
  press(graph, 'ArrowRight')
  equal(ui.controls.values.bounce.stiffness, 330, 'right: stiffer')
  press(graph, 'ArrowUp')
  assert(ui.controls.values.bounce.damping < 18, 'up: bouncier')
  press(graph, 'ArrowDown', { shiftKey: true })
  assert(ui.controls.values.bounce.damping > 18, 'shift: bigger steps')
  const before = ui.$('.curve-line').getAttribute('d')
  ui.controls.set('bounce', { stiffness: 80, damping: 4, mass: 1 })
  await frame()
  assert(ui.$('.curve-line').getAttribute('d') !== before, 'redraws after outside changes')
  equal(damping.value, '4')
  item.querySelector('.label.fold').click()
  const summary = item.querySelector('.summary')
  assert(!summary.hidden && summary.querySelector('svg path').getAttribute('d').startsWith('M0 '), 'folded: a small curve')
  assert(/\d\.\d\d s$/.test(summary.textContent) && summary.title.includes('damping 4'), `summary: ${summary.textContent}`)
  ui.cleanup()
})

test('edits power eases with a strength, and uneven inOut', async () => {
  const ui = mount({ ease: ease('power2.out') })
  const graph = ui.$('.curve')
  const [power, out] = [...graph.querySelectorAll('.curve-fields .field-wrap')]
  assert(!power.hidden && out.hidden, 'one strength for in or out')
  press(graph, 'ArrowUp')
  equal(ui.controls.values.ease, 'power.out(2.1)', 'up: stronger')
  press(graph, 'ArrowDown')
  equal(ui.controls.values.ease, 'power2.out', 'back to the GSAP name')
  const select = graph.querySelector('select')
  select.value = 'power.inOut'
  select.dispatchEvent(new Event('change'))
  await frame()
  assert(!power.hidden && !out.hidden, 'inOut: a strength for each half')
  equal(power.querySelector('.prefix').textContent, 'in')
  press(graph, 'ArrowRight', { shiftKey: true })
  equal(ui.controls.values.ease, 'power.inOut(1, 3)', 'right: strength moves to the end')
  equal(ui.$('.curve-legend').textContent, '← stronger in · stronger out →↑ stronger · softer ↓')
  ui.cleanup()
})

test('edits GSAP eases on their curve', async () => {
  const ui = mount({ pop: ease('elastic.out(1, 0.3)') })
  const graph = ui.$('.curve')
  const select = graph.querySelector('select')
  const [, , amplitude, period, overshoot] = [...graph.querySelectorAll('.curve-fields .field-wrap')]
  equal(select.value, 'elastic.out')
  assert(!amplitude.hidden && !period.hidden && overshoot.hidden, 'elastic shows amplitude and period')
  press(graph, 'ArrowUp')
  equal(ui.controls.values.pop, 'elastic.out(1.1, 0.3)', 'up: more amplitude')
  press(graph, 'ArrowRight')
  equal(ui.controls.values.pop, 'elastic.out(1.1, 0.33)', 'right: longer period')
  select.value = 'back.inOut'
  select.dispatchEvent(new Event('change'))
  equal(ui.controls.values.pop, 'back.inOut(1.7)')
  await frame()
  assert(amplitude.hidden && period.hidden && !overshoot.hidden, 'back shows overshoot')
  press(graph, 'ArrowUp')
  equal(ui.controls.values.pop, 'back.inOut(1.8)')
  graph.closest('.item').querySelector('.label.fold').click()
  await frame()
  equal(graph.closest('.item').querySelector('.summary').textContent, 'back.inOut(1.8)')
  ui.cleanup()
})

test('resets a value when its label is double-clicked', async () => {
  const ui = mount({ speed: number(1, { min: 0, max: 2 }), name: 'pat', on: true, stats: monitor(3) })
  ui.controls.set('speed', 2)
  ui.controls.set('name', 'other')
  const label = ui.row('Speed').querySelector('.label')
  label.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  equal([ui.controls.values.speed, ui.controls.values.name], [1, 'other'], 'only that value:')
  assert(ui.row('Speed').classList.contains('is-reset'), 'flashes the row')
  ui.row('Name').querySelector('.label').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  equal(ui.controls.values.name, 'pat')
  ui.controls.values.stats = 9
  ui.row('Stats').querySelector('.label').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  equal(ui.controls.values.stats, 9, 'monitors are not reset')
  ui.cleanup()
})

test('adds, removes, and updates rows at runtime', async () => {
  const ui = mount({ speed: number(1, { min: 0, max: 2 }), group: { a: 1 }, pages: tabs({ one: { b: 1 }, two: { c: 2 } }) })
  ui.$('.folder-toggle').click()
  ui.$$('.tab')[1].click()
  ui.controls.add('extra', number(3, { min: 0, max: 10 }))
  ui.controls.add('group.flag', true)
  ui.controls.add('two.d', '#ff0000')
  ui.controls.add('first', 'hello', { before: 'speed' })
  await Promise.resolve()
  equal(ui.$$('.label').map((label) => label.textContent), ['First', 'Speed', 'A', 'Flag', 'C', 'D', 'Extra'], 'open folder and tab survive:')
  equal(ui.row('Extra').querySelector('input').value, '3.0')
  ui.row('Flag').querySelector('input').click()
  equal(ui.controls.get('group.flag'), false, 'new rows edit the store')
  ui.controls.update('speed', { label: 'Velocity', max: 0.5, unit: 'm/s' })
  ui.controls.remove('extra')
  ui.controls.remove('group.a')
  await Promise.resolve()
  equal(ui.$$('.label').map((label) => label.textContent), ['First', 'Velocity', 'Flag', 'C', 'D'])
  equal(ui.controls.values.speed, 0.5)
  equal(ui.row('Velocity').querySelector('.unit').textContent, 'm/s')
  // Direct writes still show after a re-render.
  ui.controls.values.first = 'changed'
  await frame()
  equal(ui.row('First').querySelector('input').value, 'changed')
  ui.cleanup()
})

test('slides a highlight under the selected tab and segment', async () => {
  const ui = mount({ mode: radio('a', ['a', 'b', 'c']), pages: tabs({ one: { x: 1 }, two: { y: 2 } }) })
  await frame()
  const segments = ui.$$('.segment')
  const highlight = ui.$('.segmented .indicator')
  const at = (element) => element.style.transform
  equal(at(highlight), `translate(${segments[0].offsetLeft}px, ${segments[0].offsetTop}px)`)
  segments[2].click()
  await frame()
  equal(at(highlight), `translate(${segments[2].offsetLeft}px, ${segments[2].offsetTop}px)`)
  equal(highlight.style.width, `${segments[2].offsetWidth}px`)
  const tabsElement = ui.$('.tabs')
  ui.$$('.tab')[1].click()
  equal(ui.$('.tablist .indicator').style.transform, `translate(${ui.$$('.tab')[1].offsetLeft}px, ${ui.$$('.tab')[1].offsetTop}px)`)
  equal(tabsElement.dataset.direction, 'next')
  ui.$$('.tab')[0].click()
  equal(tabsElement.dataset.direction, 'previous')
  ui.cleanup()
})

test('moves to the other side and floats from the header menu', async () => {
  const controls = createControls(`ui-test-layout-${++count}`, { a: 1 })
  const panel = mountPanel(controls, { width: 240 })
  const shadow = panel.element.shadowRoot
  const host = panel.element
  equal([host.style.right, host.style.top, host.style.left], ['12px', '12px', 'auto'], 'docked right:')
  const openItem = (text) => {
    shadow.querySelector('.head .icon').click()
    const item = [...shadow.querySelectorAll('.menu-item')].find((entry) => entry.textContent === text)
    if (!item) throw new Error(`No menu item ${text}: ${[...shadow.querySelectorAll('.menu-item')].map((e) => e.textContent)}`)
    item.click()
  }
  openItem('Move to the left')
  equal([host.style.left, host.style.right], ['12px', 'auto'], 'docked left:')
  openItem('Float')
  assert(shadow.querySelector('.panel').classList.contains('is-floating'), 'floating')
  assert((host.style.left.endsWith('px') || host.style.right.endsWith('px')) && host.style.top !== '12px', 'free position')
  openItem('Dock to the side')
  equal([host.style.left, host.style.top], ['12px', '12px'], 'docked again on the left:')
  panel.dispose()
  // A panel in a container has no layout items.
  const ui = mount({ a: 1 })
  ui.$('.head .icon').click()
  assert(!ui.$$('.menu-item').some((entry) => entry.textContent === 'Float'), 'no layout items in a container')
  ui.cleanup()
})

test('hides the slider handle under the text and edits only the number', async () => {
  const ui = mount({ scale: number(0.2, { min: 0, max: 1 }), size: number(10, { min: 0, max: 100, unit: 'px' }) })
  const pill = ui.row('Scale').querySelector('.pill')
  await frame()
  assert(!pill.classList.contains('is-crowded'), 'handle shown away from the text')
  ui.controls.set('scale', 0.93)
  await frame()
  assert(pill.classList.contains('is-crowded'), 'handle hidden under the text')
  ui.controls.set('scale', 1)
  await frame()
  assert(pill.classList.contains('is-crowded'), 'handle hidden at the end too')
  const input = pill.querySelector('input')
  press(pill, 'Enter')
  assert(input.offsetWidth < pill.offsetWidth / 2, `the edit box fits the number: ${input.offsetWidth} of ${pill.offsetWidth}`)
  input.value = '0.123456'
  input.dispatchEvent(new Event('input'))
  assert(input.offsetWidth > 40, 'grows while typing')
  input.blur()
  const unit = ui.row('Size').querySelector('.unit')
  const field = ui.row('Size').querySelector('input')
  assert(unit.offsetLeft >= field.offsetLeft + field.offsetWidth, 'unit after the number')
  ui.cleanup()
})

test('curve editors: smooth damping near zero, double-click reset, direction switches', async () => {
  const ui = mount({ bounce: spring({ stiffness: 200, damping: 0.3 }), settle: ease('power.inOut(1, 3)') })
  const [springGraph, easeGraph] = ui.$$('.curve')
  press(springGraph, 'ArrowDown')
  const damping = ui.controls.values.bounce.damping
  assert(damping > 0.3 && damping < 0.5, `a small damping moves a little, not to 0.5: ${damping}`)
  springGraph.querySelector('.curve-area').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  equal(ui.controls.values.bounce, { stiffness: 200, damping: 0.3, mass: 1 }, 'double-click resets:')
  const select = easeGraph.querySelector('select')
  select.value = 'power.out'
  select.dispatchEvent(new Event('change'))
  equal(ui.controls.values.settle, 'power3.out', 'out keeps the end strength')
  ui.cleanup()
})

test('a focused select does not hold back rows it adds', async () => {
  const ui = mount({ mode: select('a', ['a', 'b']) })
  ui.controls.onChange(({ path, value }) => { if (path === 'mode' && value === 'b') ui.controls.add('extra', 1) })
  const field = ui.row('Mode').querySelector('select')
  field.focus()
  field.value = '1' // option values are indexes
  field.dispatchEvent(new Event('change', { bubbles: true }))
  await Promise.resolve()
  await Promise.resolve()
  assert(ui.row('Extra'), 'the new row shows while the select keeps focus')
  ui.cleanup()
})

test('add syncs the panel and the object both ways', async () => {
  const params = { size: 10, mode: 'a' }
  const ui = mount({})
  const lights = ui.controls.addFolder({ title: 'Settings' })
  lights.add(params, 'size', { min: 0, max: 100, step: 1 })
  lights.add(params, 'mode', { options: ['a', 'b'] })
  await frame()
  const input = ui.row('Size').querySelector('.field')
  type(input, '42')
  equal(params.size, 42, 'panel to object:')
  params.size = 64
  params.mode = 'b'
  await frame()
  equal(ui.controls.values.settings.size, 64, 'object to store:')
  equal(input.value, '64', 'object to panel:')
  const selectElement = ui.row('Mode').querySelector('select')
  equal(selectElement.options[selectElement.selectedIndex].textContent, 'B')
  ui.cleanup()
})

test('persist restores bindings added after mounting', async () => {
  const key = 'pat-gui:ui-test-late-bindings'
  localStorage.removeItem(key)
  const first = { size: 10 }
  const a = mount({ gap: number(4, { min: 0, max: 10 }) }, { persist: key })
  a.controls.add(first, 'size', { min: 0, max: 100 })
  a.controls.set('size', 42)
  await wait(300)
  a.cleanup()
  equal(JSON.parse(localStorage.getItem(key)), { gap: 4, size: 42 })

  const second = { size: 10 }
  const b = mount({ gap: number(4, { min: 0, max: 10 }) }, { persist: key })
  b.controls.set('gap', 6)
  await wait(300)
  equal(JSON.parse(localStorage.getItem(key)).size, 42, 'a saved value survives while its control is absent:')
  b.controls.add(second, 'size', { min: 0, max: 100 })
  equal(second.size, 42, 'restored into the object:')
  b.cleanup()
  localStorage.removeItem(key)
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
