# pat-gui

A typed control panel for creative development, in the spirit of Tweakpane. Declare parameters once, read them as plain values from CSS, GSAP, canvas, or WebGL, and mount a floating panel only when you need to tweak them. It works with Three.js, OGL, gl-matrix, or your own engine objects.

The full documentation and live examples are on the demo site: run `pnpm demo` and open the URL it prints (port 4173, or the next free one; `PORT=…` pins it).

```ts
import { createControls, number, select, button, vec3, quat } from 'pat-gui'
import { mountPanel } from 'pat-gui/ui'

const scene = createControls('scene', {
  speed: number(0.8, { min: 0, max: 2 }),   // slider + field
  enabled: true,                            // switch
  accent: '#ff3366',                        // color picker
  offset: [0, 0],                           // 2D vector with a pad
  motion: { ease: select('soft', ['soft', 'crisp']) },  // folder, closed by default
  position: vec3(mesh.position),            // engine object, edited in place
  spin: quat(mesh.quaternion),              // edited as Euler angles
  replay: button('Replay'),
})

scene.values.speed                          // number, fully typed
scene.onChange(({ path, value, last }) => render())
scene.onAction('replay', () => timeline.restart())
scene.bind('speed', material.uniforms.uSpeed, 'value')

if (import.meta.env.DEV) mountPanel(scene, { persist: true, toggleKey: 'g' })
```

**In short:** declare with `createControls(id, schema)`, read `values`, write with `set`, react with `onChange` or `bind`, and show it with `mountPanel`. The schema can be written up front (fully typed) or built in code with `add`, or both:

```ts
const gui = createControls('scene', {})          // procedural, like Tweakpane
gui.add('speed', number(1, { min: 0, max: 4 }))
gui.get('speed')                                 // added controls are read by path
```

The core has no DOM or framework dependency. The panel is a separate `/ui` entry, isolated in Shadow DOM, so production builds can leave it out. About 13 KB (core) and 28 KB (panel) gzipped, unminified.

Agents: read [AGENTS.md](AGENTS.md) for rules, recipes, pitfalls, and validation.

## Controls

Plain values are inferred: `boolean` → switch, `number` → field, hex `string` → color, other `string` → text, `[x, y]`…`[x, y, z, w]` or `{ x, y }`…`{ x, y, z, w }` → vector, `[[x, y], …]` → list, 9 or 16 numbers → matrix, any other plain object → folder.

| Helper | Value | Notes |
| --- | --- | --- |
| `number(v, { min, max, step, unit, format })` | `number` | Slider when bounded. Pull past an end: it stretches and springs back. |
| `knob(v, { min, max, step, unit })` | `number` | Rotary knob. Drag up or down. |
| `toggle(v)`, `text(v, { multiline, rows, placeholder })` | `boolean`, `string` | |
| `color(v, { alpha })` | `string` | Always `#rrggbb`; `#rrggbbaa` only with `alpha: true`. The swatch opens a popover picker. |
| `select(v, options)`, `radio(v, options, { columns })` | option | Array or `{ Label: value }` record. |
| `vec2`, `vec3`, `vec4(v, { min, max, step, x, y, z, w, invertY })` | shape of `v` | Arrays, `{ x, y }`, typed arrays, engine objects. 2D gets a pad. |
| `quat(v)` | shape of `v` | Euler angles in degrees (XYZ); stored normalized. |
| `mat3(v)`, `mat4(v)`, `matrix(v, { rows, cols, columnMajor })` | shape of `v` | Column-major by default. |
| `list(v, { stride, minItems, maxItems, min, max })` | shape of `v` | Rows of numbers or vectors; flat buffers with `stride`. |
| `interval([a, b], { min, max })`, `bezier([x1, y1, x2, y2])` | tuple | |
| `spring({ stiffness, damping, mass })` | `{ stiffness, damping, mass }` | Edited on its curve: drag ← → for stiffness, ↑ ↓ for bounce; ▶ replays it. Spreads into Motion; `springAt` and `springDuration` give the curve in code. |
| `ease('power2.out')` | ease string | Power (continuous strength; uneven `power.inOut(1, 3)`), elastic, and back, edited on their curve. Native GSAP strings when GSAP has them; `easeFn(value)` gives a function for any. |
| `monitor(v, { graph, min, max, lines, interval })` | read-only | Your code writes it; not saved in presets. |
| `button(label, onClick?)`, `separator(title?)`, `fps()` | — | Not part of the values. Separators need any unused key. |
| `folder(children, { title, open })`, `tabs({ page: { … } })` | group | Tab pages become groups at the parent level. |

Every control also accepts `label`, `hint`, `hidden`, and `disabled`; numbers, vectors, lists, intervals, and monitors take a `unit` (`'px'`, `'s'`, `'°'`). Conditions can be functions of the values: `disabled: (v) => !v.grid.visible`.

## Engines

Engine objects are edited **in place**, so identity, methods, setters, and change callbacks keep working. Supported shapes: arrays and Array subclasses (OGL `Vec3`, `Quat`, `Mat4`, `Color`), typed arrays (gl-matrix), objects with numeric `x`, `y`, `z`, `w` fields or getters (Three.js `Vector3`, `Euler`, `Quaternion`), and `{ elements }` matrices (Three.js `Matrix3`, `Matrix4`). Plain literals are copied.

`bind` keeps anything else in sync: it applies now, follows every change, reset, and preset, and returns a stop function. Pass a target and key to assign, a target alone to copy a vector or matrix in place, or a function for anything custom:

```ts
look.bind('speed', material.uniforms.uSpeed, 'value')          // uniform
look.bind('offset', mesh.position)                             // copy a vector in place
look.bind('tint', (hex) => material.color.set(hex))            // Three.js Color
look.bind('tint', (hex) => program.uniforms.uColor.value.set(...hexToRgb(hex).slice(0, 3)))  // OGL Color
look.bind('points', (points) => {                              // buffer attribute
  geometry.attributes.position.array.set(points.flat())
  geometry.attributes.position.needsUpdate = true
})
```

Presets store engine objects as plain arrays, so they move between engines. `hexToRgb`, `eulerToQuat`, `quatToEuler`, `degrees`, and `radians` are exported.

## Store

```ts
// Read
controls.values.motion.speed                 // typed
controls.get('motion.speed')                 // by path, also for controls added at runtime

// Write: validated, throws with the path and the reason
controls.set('motion.speed', 2)
controls.reset()                             // or reset('motion'), reset('motion.speed')
controls.load(json, path?)                   // presets → { applied, skipped }
controls.toJSON(path?)                       // JSON.stringify(controls) works too

// React; each returns a stop function
controls.onChange(({ path, value, last, source }) => …)   // last is false mid-drag
controls.onAction('replay', () => …)         // controls.trigger('replay') runs it
controls.bind(path, target, key?)            // or bind(path, (value) => …)

// Structure, like Tweakpane's addBinding and dispose; a mounted panel follows
controls.add('lights.key', number(1, { min: 0, max: 4 }), { before: 'fill' })
controls.update('speed', { max: 10, label: 'Speed' })      // also options, hidden, unit…
controls.remove('lights.key')
```

In Vue, pass `reactive` so panel edits update components: `createControls('portfolio', { … }, { reactive })`.

## Panel

```ts
const panel = mountPanel(controls, {
  title, container, position: 'top-right', margin: 12, width: 280, expanded: true, visible: true,
  persist: true, toggleKey: 'g', theme: 'auto',
})
panel.show(); panel.hide(); panel.toggle(); panel.setExpanded(false); panel.dispose()
```

Drag number fields to scrub or click to type (<kbd>Shift</kbd> ×10, <kbd>Alt</kbd> ×0.1). Double-click a label (or a spring or ease curve) to restore its default. Drag spring and ease curves directly; the legend on hover names each direction, and ▶ replays the motion. Click the title to collapse; drag or throw it to float the panel. The panel's ⋯ menu moves it to the other side or docks it back; every ⋯ menu copies, pastes, exports, imports, or resets its group.

## Tests

- `pnpm test`: core and engine interop tests (Three.js-, OGL-, and gl-matrix-shaped objects). `pnpm typecheck` checks the type tests.
- `pnpm demo`, then open `/tests`: browser tests for every control.

## Reuse elsewhere

The folder is self-contained: no dependency besides TypeScript for the build, no import outside itself, its own tests, demo, and `.gitignore`. `prepare` builds `dist/` on install.

```sh
# Another pnpm workspace: copy this folder into packages/, then
pnpm add pat-gui --workspace

# Any project: pack a tarball
pnpm pack && pnpm add /path/to/pat-gui-0.2.0.tgz

# Its own repository, with history (run from the portfolio root)
git subtree split --prefix=packages/pat-gui -b pat-gui
git push git@github.com:patrickheng/pat-gui.git pat-gui:main
```

## Develop

```sh
pnpm install
pnpm test        # build, then core and engine tests (Node)
pnpm typecheck
pnpm demo        # docs and playground on http://127.0.0.1:4173, browser tests on /tests
```
