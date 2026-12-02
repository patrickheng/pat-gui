<h1 align="center">pat-gui</h1>

<p align="center">
  A typed control panel for creative coding, in the spirit of Tweakpane.<br>
  Three.js, OGL, gl-matrix, or plain objects. No runtime dependencies.
</p>

<p align="center">
  <a href="https://patrickheng.github.io/pat-gui/"><strong>Live docs and playground</strong></a> ·
  <a href="https://patrickheng.github.io/pat-gui/tests/">Browser tests</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="https://github.com/patrickheng/pat-gui/releases">Releases</a>
</p>

<p align="center">
  <a href="https://github.com/patrickheng/pat-gui/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/patrickheng/pat-gui/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/patrickheng/pat-gui/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/patrickheng/pat-gui?sort=semver"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-blue"></a>
</p>

Declare parameters once, read them as plain values from CSS, GSAP, canvas, or WebGL, and mount a floating panel only when you need to tweak them.

## Install

Every [release](https://github.com/patrickheng/pat-gui/releases) ships a ready-built package. Install it by URL; the version is in the URL, so it stays pinned:

```sh
pnpm add https://github.com/patrickheng/pat-gui/releases/download/v0.2.0/pat-gui-0.2.0.tgz
# npm install … and yarn add … take the same URL
```

TypeScript types are included. The panel is a separate `pat-gui/ui` entry, so production builds can leave it out.

## Example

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

Using an AI agent? Point it to [AGENTS.md](AGENTS.md): rules, recipes, pitfalls, and how to validate changes.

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

In Vue, pass `reactive` so panel edits update components: `createControls('site', { … }, { reactive })`.

## Panel

```ts
const panel = mountPanel(controls, {
  title, container, position: 'top-right', margin: 12, width: 280, expanded: true, visible: true,
  persist: true, toggleKey: 'g', theme: 'auto',
})
panel.show(); panel.hide(); panel.toggle(); panel.setExpanded(false); panel.dispose()
```

Drag number fields to scrub or click to type (<kbd>Shift</kbd> ×10, <kbd>Alt</kbd> ×0.1). Double-click a label (or a spring or ease curve) to restore its default. Drag spring and ease curves directly; the legend on hover names each direction, and ▶ replays the motion. Click the title to collapse; drag or throw it to float the panel. The panel's ⋯ menu moves it to the other side or docks it back; every ⋯ menu copies, pastes, exports, imports, or resets its group.

## Versions

pat-gui follows [semantic versioning](https://semver.org). Before 1.0, a **minor** bump (0.2 → 0.3) may change the API and a **patch** bump (0.2.0 → 0.2.1) only fixes. Every change is listed in the [changelog](CHANGELOG.md).

- Pin an exact release in each project (the URL above does), and upgrade on purpose by changing the version in the URL.
- Watch the repository's releases (Watch → Custom → Releases) to hear about new versions.
- Maintainers: the release process is in [RELEASING.md](RELEASING.md).

## Develop

```sh
pnpm install
pnpm test        # build, then core and engine tests (Node)
pnpm typecheck   # sources and type tests
pnpm demo        # docs and playground on http://127.0.0.1:4173, browser tests on /tests
pnpm site        # static site in site/, as deployed to GitHub Pages
```

To try local changes in another project before releasing: `pnpm add link:../pat-gui` there, and `pnpm build` here after each change.

The core and engine interop tests run in Node (Three.js-, OGL-, and gl-matrix-shaped objects). The browser tests cover every control and run on the `/tests` page; CI runs the Node tests and the type tests on every push.

## License

[MIT](LICENSE) © Patrick Heng
