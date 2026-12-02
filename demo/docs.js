// Documentation content for the demo site. Each section can carry a live example:
// `schema` is passed to createControls and mounted as a small inline panel next to the code.
import {
  bezier, button, color, folder, fps, from, interval, knob, list, mat3, mat4, monitor,
  number, quat, radio, select, separator, spring, ease, tabs, text, toggle, vec2, vec3,
} from '../dist/index.js'

export const sections = [
  // Getting started ---------------------------------------------------------
  {
    category: 'Getting started', id: 'overview', title: 'Overview',
    body: `<p>pat-gui is a typed control panel for creative development, in the spirit of Tweakpane. Parameters are declared once, with their defaults, ranges, and UI hints; your code reads them as plain typed values; a floating panel edits them while you work.</p>
      <ul>
        <li>No framework and no DOM in the core, so the values work in CSS, GSAP, canvas, or WebGL.</li>
        <li>Three.js, OGL, gl-matrix, and your own objects are edited in place.</li>
        <li>You can also skip the schema and bind properties of objects you already have, both ways.</li>
        <li>The panel is a separate entry, so production builds leave it out.</li>
      </ul>`,
  },
  {
    category: 'Getting started', id: 'install', title: 'Install',
    body: `<p>pat-gui has no runtime dependencies. Each release on GitHub ships a ready-built package: install it by URL and pin the version. Releases follow semantic versioning; before 1.0, a minor bump (0.2 → 0.3) may break the API, so read the <a href="https://github.com/patrickheng/pat-gui/blob/main/CHANGELOG.md">changelog</a> before upgrading.</p>`,
    code: `# pnpm, npm, or yarn: the release tarball contains the built files
pnpm add https://github.com/patrickheng/pat-gui/releases/download/v0.3.0/pat-gui-0.3.0.tgz

# or work on it locally next to your project
pnpm add link:../pat-gui`,
  },
  {
    category: 'Getting started', id: 'quick-start', title: 'Quick start',
    body: `<p>Create the controls next to the code that uses them, then mount the panel in development. The schema is a function of <code>c</code>, which holds every factory (<code>c.number</code>, <code>c.select</code>, <code>c.from</code>, …), so one import is enough. An object with the factories imported by name works too, with the same types: <code>createControls('scene', { speed: number(0.8) })</code>.</p>`,
    code: `import { createControls } from 'pat-gui'
import { mountPanel } from 'pat-gui/ui'

export const scene = createControls('scene', (c) => ({
  speed: c.number(0.8, { min: 0, max: 2 }),
  enabled: true,
  accent: '#ff3366',
  motion: { ease: c.select('soft', ['soft', 'crisp']) },
  replay: c.button('Replay'),
}))

scene.onChange(() => render(scene.values))
scene.onAction('replay', () => timeline.restart())

if (import.meta.env.DEV) mountPanel(scene, { persist: true, toggleKey: 'g' })`,
    schema: () => ({
      speed: number(0.8, { min: 0, max: 2 }),
      enabled: true,
      accent: '#ff3366',
      motion: { ease: select('soft', ['soft', 'crisp']) },
      replay: button('Replay'),
    }),
  },

  {
    category: 'Getting started', id: 'bindings', title: 'Bind your objects',
    body: `<p>Like Tweakpane or lil-gui, you can skip the schema: <code>add(object, key, options)</code> binds properties of objects you already have. The control is inferred from the current value; <code>view</code> or <code>options</code> choose it when the value is not enough. Syncing goes both ways: edits write the property (vectors and matrices in place), and changes your code makes show in the panel on the next frame. Without a panel, call <code>refresh()</code>.</p>
      <p>The bound values live in the same store as a schema: presets, persistence, <code>onChange</code>, and <code>bind</code> work the same, and both styles mix freely. The trade-off is types: <code>controls.values</code> only knows the schema, so read bindings from your object or from <code>binding.value</code>.</p>`,
    code: `const params = { speed: 1, angle: 0, tint: '#3459df', mode: 'orbit' }

const pane = createControls('scene')                 // no schema needed
const speed = pane.add(params, 'speed', { min: 0, max: 4 })
pane.add(params, 'angle', { min: 0, max: 360, unit: '°' })  // your code moves it
pane.add(params, 'tint')                      // hex string → color
pane.add(params, 'mode', { options: ['orbit', 'still'] })

const light = pane.addFolder({ title: 'Light' })
light.add(mesh, 'position')                   // Three.js Vector3, in place
light.add(stats, 'drawCalls', { readonly: true })
pane.addButton({ title: 'Reset angle' }).on('click', () => { params.angle = 0 })

speed.on('change', ({ value, last }) => …)           // also speed.value, refresh(), dispose()

function tick() {
  if (params.mode === 'orbit') params.angle = (params.angle + params.speed) % 360
  requestAnimationFrame(tick)
}`,
    schema: () => ({}),
    live: (controls) => {
      const params = { speed: 1, angle: 0, tint: '#3459df', mode: 'orbit' }
      controls.add(params, 'speed', { min: 0, max: 4 })
      controls.add(params, 'angle', { min: 0, max: 360, step: 1, unit: '°' })
      controls.add(params, 'tint')
      controls.add(params, 'mode', { options: ['orbit', 'still'] })
      controls.addButton({ title: 'Reset angle' }).on('click', () => { params.angle = 0 })
      const tick = () => {
        if (params.mode === 'orbit') params.angle = (params.angle + params.speed) % 360
        requestAnimationFrame(tick)
      }
      tick()
    },
  },

  {
    category: 'Getting started', id: 'from', title: 'from()',
    body: `<p><code>from(object, key, options)</code> is <code>add(object, key)</code> inside a schema: the value is typed in <code>values</code> and synced both ways with your object. It takes the same options. Use it for properties that already live on an object, plain entries for values the store owns, and <code>add(object, key)</code> for rows created on the fly.</p>`,
    code: `const params = { speed: 1, mode: 'orbit' }

const scene = createControls('scene', (c) => ({
  speed: c.from(params, 'speed', { min: 0, max: 4 }),            // values.speed: number
  mode: c.from(params, 'mode', { options: ['orbit', 'still'] }), // 'orbit' | 'still'
  position: c.from(mesh, 'position'),                            // Vector3, in place
  rotation: c.from(mesh, 'quaternion', { view: 'quat' }),
  gap: c.number(32, { min: 12, max: 64 }),                       // plain entries still work
}))`,
    schema: () => {
      const params = { speed: 1, mode: 'orbit', angle: 0 }
      const tick = () => {
        if (params.mode === 'orbit') params.angle = (params.angle + params.speed) % 360
        requestAnimationFrame(tick)
      }
      tick()
      return {
        speed: from(params, 'speed', { min: 0, max: 4 }),
        mode: from(params, 'mode', { options: ['orbit', 'still'] }),
        angle: from(params, 'angle', { min: 0, max: 360, step: 1, unit: '°' }),
        gap: number(32, { min: 12, max: 64 }),
      }
    },
  },

  // Core concepts -------------------------------------------------------------
  {
    category: 'Core concepts', id: 'inference', title: 'Schema and inference',
    body: `<p>Plain values become controls. Use a helper only when you need options.</p>
      <table><thead><tr><th>You write</th><th>You get</th></tr></thead><tbody>
        <tr><td><code>true</code></td><td>Switch</td></tr>
        <tr><td><code>0.5</code></td><td>Number field (drag to scrub)</td></tr>
        <tr><td><code>'#ff3366'</code></td><td>Color picker</td></tr>
        <tr><td><code>'Hello'</code></td><td>Text field</td></tr>
        <tr><td><code>[0, 0]</code>, <code>{ x: 0, y: 0, z: 0 }</code></td><td>Vector</td></tr>
        <tr><td><code>[[0, 0], [1, 1]]</code></td><td>List of vectors</td></tr>
        <tr><td>9 or 16 numbers</td><td>Matrix</td></tr>
        <tr><td>Any other object</td><td>Folder (closed by default)</td></tr>
      </tbody></table>`,
    code: `createControls('inferred', {
  visible: true,
  size: 24,
  tint: '#3459df',
  title: 'Hello',
  offset: [0, 0],
  layout: { gap: 12, padding: 8 },
})`,
    schema: () => ({ visible: true, size: 24, tint: '#3459df', title: 'Hello', offset: [0, 0], layout: { gap: 12, padding: 8 } }),
  },
  {
    category: 'Core concepts', id: 'values', title: 'Values and store',
    body: `<p><code>createControls</code> returns a store. Read <code>values</code> anywhere; write with <code>set</code> so listeners run. Invalid writes throw with the path and the reason.</p>`,
    code: `const controls = createControls('scene', { motion: { speed: number(1, { min: 0, max: 4 }) } })

controls.values.motion.speed          // 1, typed as number
controls.get('motion.speed')
controls.set('motion.speed', 2)       // validated
controls.reset('motion')              // a group, one value, or everything without a path`,
  },
  {
    category: 'Core concepts', id: 'runtime', title: 'Add and remove at runtime',
    body: `<p>Like Tweakpane, controls can come and go after creation: <code>add</code> takes anything a schema accepts, folders included; <code>remove</code> deletes the control and its value; <code>update</code> changes a label, a range, options, or a condition. A mounted panel follows at once and keeps open folders, tabs, and scroll. Added values are untyped: read them with <code>get</code>.</p>`,
    code: `scene.add('lights.key', number(1, { min: 0, max: 4 }))
scene.add('debug', { wireframe: false }, { before: 'motion' })
scene.update('speed', { max: 10, label: 'Speed (fast)' })   // a value outside is moved inside
scene.remove('debug')

scene.get('lights.key')                                     // 1
scene.onSchemaChange(({ type, path }) => console.log(type, path))`,
    schema: () => ({ add: button('Add a light'), remove: button('Remove the last one'), lights: folder({}, { open: true }) }),
    live: (controls) => {
      let count = 0
      controls.onAction('add', () => {
        count++
        controls.add(`lights.light${count}`, number(1, { min: 0, max: 4, label: `Light ${count}` }))
      })
      controls.onAction('remove', () => {
        if (count === 0) return
        controls.remove(`lights.light${count}`)
        count--
      })
    },
  },
  {
    category: 'Core concepts', id: 'events', title: 'Events and actions',
    body: `<p>Listeners receive the path, the new value, and <code>last</code>, which is false while a drag is still in progress. Every subscription returns a function that stops it.</p>`,
    code: `const stop = controls.onChange(({ path, value, last, source }) => {
  if (last) save()
})
controls.onAction('replay', () => timeline.restart())
controls.trigger('replay')
stop()`,
  },
  {
    category: 'Core concepts', id: 'presets', title: 'Presets and persistence',
    body: `<p>Presets are plain JSON. <code>load</code> applies every valid value and reports the rest, so older presets survive schema changes. With <code>persist</code>, the panel saves and restores values in the browser.</p>`,
    code: `const json = JSON.stringify(controls)          // or controls.toJSON('motion')
controls.load(json)                            // → { applied, skipped }
controls.load({ speed: 2 }, 'motion')          // one group

mountPanel(controls, { persist: true })        // or a storage key`,
  },

  // Controls -------------------------------------------------------------------
  {
    category: 'Controls', id: 'number', title: 'Number and slider',
    body: `<p>Bounded numbers become a pill slider: drag anywhere to adjust, click to type. Pull past an end and the pill stretches, then springs back. Unbounded numbers are fields you drag to scrub. Hold <kbd>Shift</kbd> for ×10 and <kbd>Alt</kbd> for ×0.1.</p>`,
    code: `opacity: number(0.6, { min: 0, max: 1 }),
duration: number(0.9, { min: 0.2, max: 2, step: 0.05, unit: 's' }),
offset: number(12, { unit: 'px' }),
percent: number(0.25, { min: 0, max: 1, format: (n) => Math.round(n * 100) + '%' }),`,
    schema: () => ({
      opacity: number(0.6, { min: 0, max: 1 }),
      duration: number(0.9, { min: 0.2, max: 2, step: 0.05, unit: 's' }),
      offset: number(12, { unit: 'px' }),
      percent: number(0.25, { min: 0, max: 1, format: (n) => `${Math.round(n * 100)}%` }),
    }),
  },
  {
    category: 'Controls', id: 'knob', title: 'Knob',
    body: `<p>A rotary knob for a bounded number. Drag up or down; arrow keys work too.</p>`,
    code: `gain: knob(0.5, { min: 0, max: 1 }),
angle: knob(45, { min: -180, max: 180, step: 1, unit: '°' }),`,
    schema: () => ({ gain: knob(0.5, { min: 0, max: 1 }), angle: knob(45, { min: -180, max: 180, step: 1, unit: '°' }) }),
  },
  {
    category: 'Controls', id: 'toggle-text', title: 'Toggle and text',
    code: `visible: true,
title: text('Hello'),
notes: text('', { multiline: true, rows: 3, placeholder: 'Notes' }),`,
    schema: () => ({ visible: toggle(true), title: text('Hello'), notes: text('', { multiline: true, rows: 3, placeholder: 'Notes' }) }),
  },
  {
    category: 'Controls', id: 'color', title: 'Color',
    body: `<p>Hex strings. The swatch opens a popover picker; the field accepts typed values. <code>hexToRgb()</code> converts to 0–1 floats for shaders.</p>`,
    code: `tint: '#3459df',
glass: color('#ffffff80', { alpha: true }),`,
    schema: () => ({ tint: '#3459df', glass: color('#ffffff80', { alpha: true }) }),
  },
  {
    category: 'Controls', id: 'choices', title: 'Select and radio',
    body: `<p>Options are an array or a <code>{ Label: value }</code> record. The value type is the union of the options.</p>`,
    code: `ease: select('power3.out', { Soft: 'power3.out', Crisp: 'expo.out' }),
size: radio('m', ['s', 'm', 'l']),`,
    schema: () => ({ ease: select('power3.out', { Soft: 'power3.out', Crisp: 'expo.out' }), size: radio('m', ['s', 'm', 'l']) }),
  },
  {
    category: 'Controls', id: 'vectors', title: 'Vectors',
    body: `<p>2D to 4D, as arrays, <code>{ x, y }</code> objects, typed arrays, or engine objects. The value keeps the shape you pass. 2D vectors get a draggable pad.</p>`,
    code: `offset: vec2([0, 0], { min: -100, max: 100, unit: 'px' }),
light: vec3({ x: 0, y: 1, z: 0 }, { min: -1, max: 1 }),`,
    schema: () => ({ offset: vec2([0, 0], { min: -100, max: 100, step: 1, unit: 'px' }), light: vec3({ x: 0, y: 1, z: 0 }, { min: -1, max: 1 }) }),
  },
  {
    category: 'Controls', id: 'rotation', title: 'Rotation',
    body: `<p>Quaternions are edited as Euler angles in degrees (XYZ) and stored normalized.</p>`,
    code: `rotation: quat(),                    // [x, y, z, w]
spin: quat(mesh.quaternion),         // edited in place`,
    schema: () => ({ rotation: quat() }),
  },
  {
    category: 'Controls', id: 'matrix', title: 'Matrix',
    body: `<p>Flat arrays shown as a grid, column-major by default like WebGL. Tall controls fold to a one-line summary; click the label to open them.</p>`,
    code: `model: mat4(),
normal: mat3(undefined, { open: true }),`,
    schema: () => ({ model: mat4(), normal: mat3(undefined, { open: true }) }),
  },
  {
    category: 'Controls', id: 'list', title: 'List',
    body: `<p>Rows of numbers or vectors you can add and remove: nested arrays, <code>{ x, y }</code> items, or a flat buffer with a <code>stride</code>.</p>`,
    code: `path: list([[0, 0], [40, -20]], { min: -100, max: 100, unit: 'px', open: true }),
weights: list([0.2, 0.8], { min: 0, max: 1 }),
buffer: list(new Float32Array(6), { stride: 3 }),`,
    schema: () => ({
      path: list([[0, 0], [40, -20]], { min: -100, max: 100, step: 1, unit: 'px', open: true }),
      weights: list([0.2, 0.8], { min: 0, max: 1 }),
      buffer: list(new Float32Array(6), { stride: 3 }),
    }),
  },
  {
    category: 'Controls', id: 'interval-bezier', title: 'Interval and Bézier',
    code: `band: interval([0.25, 0.75], { min: 0, max: 1 }),
easing: bezier([0.2, 0.8, 0.2, 1]),       // use as cubic-bezier(x1, y1, x2, y2)`,
    schema: () => ({ band: interval([0.25, 0.75], { min: 0, max: 1 }), easing: bezier([0.2, 0.8, 0.2, 1]) }),
  },
  {
    category: 'Controls', id: 'spring', title: 'Spring',
    body: `<p>A spring as plain <code>{ stiffness, damping, mass }</code>, the parameters of Motion, Popmotion, and most physics springs (react-spring calls them tension and friction). The panel edits it on its response curve: drag left and right for stiffness, up and down for bounce (the legend shows on hover, and the fields being driven light up); scrub or type exact values, mass included, at the top. ▶ replays the motion until paused. Folded, the row shows the curve in small. <code>springAt</code> and <code>springDuration</code> give you the same curve in code, for example to build a CSS <code>linear()</code> easing.</p>`,
    code: `bounce: spring({ stiffness: 300, damping: 18 }),

// Motion
animate(element, { x: 100 }, { type: 'spring', ...controls.values.bounce })
// react-spring
const { stiffness, damping, mass } = controls.values.bounce
useSpring({ x: 100, config: { tension: stiffness, friction: damping, mass } })
// CSS, without a library
const time = springDuration(bounce)
const easing = \`linear(\${Array.from({ length: 40 }, (_, i) => springAt(bounce, i / 39 * time)).join()})\``,
    schema: () => ({ bounce: spring({ stiffness: 300, damping: 18 }) }),
  },
  {
    category: 'Controls', id: 'ease', title: 'Ease',
    body: `<p>Eases edited on their curve, as a string. The menu picks <strong>power</strong>, <strong>elastic</strong>, or <strong>back</strong>, and <code>in</code>, <code>out</code>, or <code>inOut</code>.</p>
      <ul>
        <li><strong>Power</strong>: drag up and down for strength, continuous (2 is GSAP's <code>power2</code>, a cubic). In <code>inOut</code>, drag left and right to make the start softer than the end, or the reverse; the two halves join smoothly.</li>
        <li><strong>Elastic</strong>: up and down for amplitude, left and right for period. <strong>Back</strong>: up and down for overshoot.</li>
      </ul>
      <p>Whole-number symmetric powers, elastic, and back are native GSAP strings. <code>easeFn(value)</code> turns any value into a function for GSAP, Motion, or your own code.</p>`,
    code: `reveal: ease('power2.out'),
settle: ease('power.inOut(1, 3)'),   // soft start, strong end
pop: ease('elastic.out(1, 0.3)'),

gsap.to(card, { y: 0, ease: controls.values.pop })           // native string
gsap.to(card, { y: 0, ease: easeFn(controls.values.settle) }) // any value
easeAt(controls.values.reveal, 0.5)                            // without GSAP`,
    schema: () => ({ reveal: ease('power2.out'), settle: ease('power.inOut(1, 3)'), pop: ease('elastic.out(1, 0.3)') }),
  },
  {
    category: 'Controls', id: 'monitors', title: 'Monitors',
    body: `<p>Read-only values your code updates; the panel samples them as text, a graph, or a log. They are not saved in presets.</p>`,
    code: `frame: fps(),
level: monitor(0, { graph: true, min: 0, max: 1 }),
latency: monitor(0, { unit: 'ms' }),

// in your loop
controls.values.level = analyser.level`,
    schema: () => ({ frame: fps(), level: monitor(0, { graph: true, min: 0, max: 1, interval: 50 }), latency: monitor(0, { unit: 'ms' }) }),
    live: (controls) => setInterval(() => {
      controls.values.level = 0.5 + Math.sin(performance.now() / 400) * 0.35
      controls.values.latency = Math.round(8 + Math.random() * 6)
    }, 50),
  },
  {
    category: 'Controls', id: 'buttons', title: 'Buttons and separators',
    body: `<p>Buttons and separators are layout only and never appear in the values. A separator needs any unused key.</p>`,
    code: `motionLine: separator('Motion'),
replay: button('Replay', () => timeline.restart()),`,
    schema: () => ({ motionLine: separator('Motion'), replay: button('Replay'), reset: button('Reset') }),
  },

  // Layout ---------------------------------------------------------------------
  {
    category: 'Layout', id: 'folders-tabs', title: 'Folders and tabs',
    body: `<p>Folders are closed by default. Tab pages become groups at the parent level: <code>values.space.position</code>.</p>`,
    code: `grid: folder({ size: 36, visible: true }, { open: true }),
pages: tabs({
  space: { position: vec2([0, 0]) },
  look: { tint: '#3459df' },
}),`,
    schema: () => ({ grid: folder({ size: 36, visible: true }, { open: true }), pages: tabs({ space: { position: vec2([0, 0]) }, look: { tint: '#3459df' } }) }),
  },
  {
    category: 'Layout', id: 'conditions', title: 'Conditions',
    body: `<p><code>hidden</code> and <code>disabled</code> accept a function of the values and update live.</p>`,
    code: `parallax: true,
amount: number(24, { min: 0, max: 60, disabled: (v) => !v.parallax }),
debug: false,
fps: number(60, { hidden: (v) => !v.debug }),`,
    schema: () => ({
      parallax: true, amount: number(24, { min: 0, max: 60, disabled: (v) => !v.parallax }),
      debug: false, fps: number(60, { hidden: (v) => !v.debug }),
    }),
  },

  // Integrations ---------------------------------------------------------------
  {
    category: 'Integrations', id: 'engines', title: 'Three.js, OGL, gl-matrix',
    body: `<p>Pass your engine objects directly. They are edited <strong>in place</strong>, so identity, setters, and change callbacks keep working. Plain literals are copied. Presets store them as plain arrays, so they move between engines.</p>`,
    code: `// Three.js
createControls('mesh', {
  position: vec3(mesh.position, { min: -5, max: 5 }),  // Vector3
  rotation: vec3(mesh.rotation),                      // Euler
  spin: quat(mesh.quaternion),                        // Quaternion
  world: mat4(mesh.matrix),                           // Matrix4
})

// OGL: math types extend Array
createControls('ogl', { position: vec3(mesh.position), rotation: quat(mesh.quaternion) })

// gl-matrix: typed arrays
createControls('gl', { eye: vec3(eye), view: mat4(view) })

// Your own: any { x, y, z, w }, array-like, or { elements }
createControls('custom', { target: vec3(camera.target) })`,
  },
  {
    category: 'Integrations', id: 'bind', title: 'bind()',
    body: `<p><code>bind</code> keeps anything in sync: it applies now and follows every change, reset, and preset. Pass a target and a key to assign, a target alone to copy a vector or matrix in place, or a function for anything custom.</p>`,
    code: `look.bind('speed', material.uniforms.uSpeed, 'value')   // assign a uniform
look.bind('offset', mesh.position)                      // copy a vector in place
look.bind('tint', (hex) => material.color.set(hex))     // Three.js Color
look.bind('points', (points) => {                       // a buffer attribute
  geometry.attributes.position.array.set(points.flat())
  geometry.attributes.position.needsUpdate = true
})
const stop = look.bind('speed', state, 'speed')
stop()`,
  },
  {
    category: 'Integrations', id: 'vue', title: 'Vue and Nuxt',
    body: `<p>Pass Vue's <code>reactive</code> so panel edits update components. Mount the panel only in development.</p>`,
    code: `import { reactive } from 'vue'
export const controls = createControls('site', { gap: 32 }, { reactive })

onMounted(async () => {
  if (!import.meta.dev) return
  const { mountPanel } = await import('pat-gui/ui')
  panel = mountPanel(controls, { toggleKey: 'g', visible: false, persist: true })
})
onBeforeUnmount(() => panel?.dispose())`,
  },

  // Panel ----------------------------------------------------------------------
  {
    category: 'Panel', id: 'panel-options', title: 'Options',
    body: `<table><thead><tr><th>Option</th><th>Default</th><th>Notes</th></tr></thead><tbody>
      <tr><td><code>title</code></td><td>from the id</td><td></td></tr>
      <tr><td><code>container</code></td><td>—</td><td>Inline in an element. Without it, the panel floats and scrolls.</td></tr>
      <tr><td><code>position</code></td><td><code>'top-right'</code></td><td>Any corner.</td></tr>
      <tr><td><code>margin</code></td><td><code>12</code></td><td>Space to the window edges, or <code>{ top: 64 }</code> under a fixed header.</td></tr>
      <tr><td><code>width</code></td><td><code>280</code></td><td>Pixels.</td></tr>
      <tr><td><code>expanded</code>, <code>visible</code></td><td><code>true</code></td><td></td></tr>
      <tr><td><code>persist</code></td><td><code>false</code></td><td><code>true</code> or a storage key.</td></tr>
      <tr><td><code>toggleKey</code></td><td>—</td><td>For example <code>'g'</code>. Ignored while typing.</td></tr>
      <tr><td><code>theme</code></td><td><code>'auto'</code></td><td><code>'light'</code>, <code>'dark'</code>, or <code>setTheme()</code> later.</td></tr>
    </tbody></table>`,
    code: `const panel = mountPanel(controls, { position: 'top-right', persist: true, toggleKey: 'g' })
panel.show(); panel.hide(); panel.toggle()
panel.setExpanded(false)
panel.setTheme('dark')
panel.dispose()`,
  },
  {
    category: 'Panel', id: 'interaction', title: 'Interaction',
    body: `<ul>
      <li>Drag a value to adjust it, or click it to type. <kbd>Shift</kbd> ×10, <kbd>Alt</kbd> ×0.1, with the pointer or the arrow keys.</li>
      <li>Double-click a label to restore that value's default; on a spring or ease, double-click the curve.</li>
      <li>Springs and eases: drag the curve (the legend on hover names each direction), use the arrow keys, or type exact values at the top. ▶ replays the motion until paused; one plays at a time.</li>
      <li>Click the title to collapse the panel: it shrinks to a square burger button, and clicking that opens it again. Drag the header to float the panel anywhere, or throw it: it glides and stops at the edges. The ⋯ menu moves it to the other side or docks it back.</li>
      <li>Click the label of a list, matrix, spring, or ease to fold it.</li>
      <li>The ⋯ menu on the panel, each folder, and each tab copies, pastes, exports, imports, or resets that group.</li>
    </ul>`,
  },
]
