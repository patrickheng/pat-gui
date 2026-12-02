# pat-gui — guide for agents

Read this before using or changing pat-gui. The [README](README.md) is the human overview; the docs site (https://patrickheng.github.io/pat-gui/, or `pnpm demo` locally) has a live example for every control. Exported functions carry JSDoc with examples.

pat-gui is a typed control panel for creative coding. A **schema** declares parameters once; the **store** (`createControls`) owns plain, typed values your code reads; the **panel** (`mountPanel`, in `pat-gui/ui`) edits them in development.

## Installing in another project

Install a pinned release by URL; never copy the source into the other project:

```sh
pnpm add https://github.com/patrickheng/pat-gui/releases/download/v0.3.0/pat-gui-0.3.0.tgz
```

To upgrade, read [CHANGELOG.md](CHANGELOG.md) for every version in between (before 1.0, a minor bump may break the API), change the version in the URL, and run the project's checks. A change pat-gui itself needs goes into this repository and a new release, not into the consuming project.

## Two styles

- **Schema** (`createControls(id, { … })`): the project's typed config. Use it for values the code reads every day: they get types, stay declared in one place, and work without the panel.
- **Bindings** (`controls.add(object, key, options)`, Tweakpane style): for objects that already exist (engine objects, a renderer's stats, a third-party library's settings) and for quick tweaks. Sync goes both ways; values are not typed in `controls.values`.

- **Both** (`from(object, key, options)` inside a schema): a bound property with full types in `controls.values`. Prefer it over `add(object, key)` whenever the set of properties is known up front.

All three live in one store and mix freely. Do not bind a property *and* declare the same value in a schema: pick one owner.

## Golden rules

1. **Declare once, near the owner.** Put the `createControls` call next to the component or module that uses the values, in a clearly named config (for example `config/creative.ts`). Do not copy defaults into a second object.
2. **Declare with the factories passed in.** Write `createControls(id, (c) => ({ speed: c.number(0.8, { min: 0, max: 2 }) }))` and import only `createControls`; `c` holds every factory (`c.number`, `c.select`, `c.vec3`, `c.from`, `c.folder`, …) with the same types as the named exports. When a file already imports factories by name, follow that file's style instead of mixing both in one schema.
3. **Read `controls.values`; write with `controls.set(path, value)`.** `set` validates and notifies listeners. Direct assignment works but skips both. Never write through the panel's DOM. Controls added with `add` are untyped: read them with `get(path)`.
4. **Keep ids stable and unique.** The id names saved settings (`pat-gui:<id>`) and exported presets. Renaming it loses saved values.
5. **The panel is development only.** Import `pat-gui/ui` dynamically behind a dev check (`import.meta.dev`, `import.meta.env.DEV`). Production code imports only `pat-gui`.
6. **Dispose what you mount.** Every `mountPanel` must have a matching `panel.dispose()` (component unmount, HMR dispose). Every `onChange`, `onAction`, and `bind` returns an unsubscribe function: call it on teardown.
7. **Pass engine objects, do not mirror them.** `vec3(mesh.position)` edits the Three.js vector in place. Do not create a parallel `[x, y, z]` and copy it every frame.
8. **Use `bind` to push values into engine objects** (uniforms, colors, buffer attributes) instead of hand-written `onChange` code: `bind(path, target, key)` assigns, `bind(path, (value) => …)` handles anything custom. It also follows resets and presets.
9. **Validate with the tests** listed at the end before calling work done.

## Recipes

### Plain values (CSS, GSAP, canvas)

```ts
import { createControls, easeFn } from 'pat-gui'

export const reveal = createControls('home:reveal', (c) => ({
  duration: c.number(0.9, { min: 0.2, max: 2, step: 0.05, unit: 's' }),
  stagger: c.number(0.08, { min: 0, max: 0.3, unit: 's' }),
  ease: c.ease('power3.out'),
}))

const { duration, stagger } = reveal.values
gsap.to(cards, { duration, stagger, ease: easeFn(reveal.values.ease), opacity: 1 })   // read when you animate
reveal.onChange(({ last }) => { if (last) rebuildTimeline() })  // rebuild only when a drag ends
```

### Vue / Nuxt

```ts
// config/creative.ts
import { reactive } from 'vue'
export const look = createControls('app:look', { gap: number(32, { min: 12, max: 64, unit: 'px' }) }, { reactive })

// App.vue — development only
let panel: { dispose(): void } | undefined
onMounted(async () => {
  if (!import.meta.dev) return
  const { mountPanel } = await import('pat-gui/ui')
  panel = mountPanel(look, { visible: false, toggleKey: 'g', persist: true })
})
onBeforeUnmount(() => panel?.dispose())
```

`{ reactive }` makes panel edits reactive; use the values in `computed`, `watch`, or templates. The store is a module singleton: on the server it only holds defaults.

### Three.js

```ts
const controls = createControls('scene:hero', {
  position: vec3(mesh.position, { min: -5, max: 5 }),
  rotation: vec3(mesh.rotation),            // Euler, radians
  spin: quat(mesh.quaternion),              // edited as degrees, stored normalized
  speed: number(1, { min: 0, max: 4 }),
  tint: '#3459df',
})
controls.bind('speed', material.uniforms.uSpeed, 'value')
controls.bind('tint', (hex) => material.color.set(hex))   // Color.set(): color management applies
```

### OGL and gl-matrix

OGL math types extend `Array`; gl-matrix uses `Float32Array`. Both are edited in place:

```ts
createControls('ogl', { position: vec3(mesh.position), rotation: quat(mesh.quaternion) })
createControls('gl', { eye: vec3(eye), view: mat4(view) })
controls.bind('tint', (hex) => program.uniforms.uColor.value.set(...hexToRgb(hex).slice(0, 3)))   // OGL Color: 0–1 floats
```

### Custom objects

Anything with numeric `x`, `y`, `z`, `w` (fields or getters), array-likes, and `{ elements }` matrices work. Use `bind(path, target, key)` to assign, or `bind(path, (value) => …)` for anything custom (colors, buffers, derived values).

### Monitors

```ts
const stats = createControls('debug', { level: monitor(0, { graph: true, min: 0, max: 1 }), frame: fps() })
function tick() { stats.values.level = analyser.level }   // direct write is fine for monitors
```

Monitors are read-only in the panel, sampled while it is open, and never saved in presets.

### Presets

```ts
const json = JSON.stringify(controls)     // or controls.toJSON('motion')
const { applied, skipped } = controls.load(json)
```

`load` skips unknown keys and invalid values and reports them, so old presets survive schema changes. Engine objects export as plain arrays.

### Existing objects (Tweakpane style)

```ts
const pane = createControls('scene:lights')
function addLight(light: Light) {
  const folder = pane.addFolder({ title: light.name })            // unique keys: 'key', 'key2', …
  folder.add(light, 'intensity', { min: 0, max: 4 })
  folder.add(light, 'position', { min: -10, max: 10 })     // Vector3, edited in place
  folder.add(light, 'castShadow')
  return () => folder.dispose()                                    // removes the rows and stops syncing
}
```

- The control is inferred from the property's current value; pass `view` (`'color'`, `'ease'`, `'spring'`, `'knob'`, `'graph'`, …) or `options` when the value is ambiguous. `add(object, key)` throws, and adds nothing, when it cannot infer.
- Edits write the property; code changes are pulled every frame while a panel is open, or by `pane.refresh()`. Values the control cannot hold (out of range, unknown option) are not copied either way: widen `min`/`max` instead.
- A quaternion looks like a 4D vector: bind it with `view: 'quat'` to edit Euler angles.
- A Three.js `Color` is not a hex string: bind a hex mirror with `view: 'color'` and push it with `.on('change', ({ value }) => color.set(value))`, or keep using `bind`.
- `add(object, key)` returns `{ path, value, on('change'), refresh(), dispose() }`; `addButton` returns `{ path, on('click'), dispose() }`; `addSeparator` returns a remove function.

### Dynamic sets (one row per light, layer, track)

```ts
const lights = createControls('scene:lights', { list: folder({}, { open: true, title: 'Lights' }) })
function addLight(light: Light) {
  lights.add(`list.${light.id}`, folder({ intensity: number(1, { min: 0, max: 4 }), tint: '#ffffff' }))
  const stops = [
    lights.bind(`list.${light.id}.intensity`, light, 'intensity'),
    lights.bind(`list.${light.id}.tint`, (hex: string) => light.color.set(hex)),
  ]
  return () => { stops.forEach((stop) => stop()); lights.remove(`list.${light.id}`) }
}
```

- `add(path, entry, { before })` takes anything a schema accepts; the parent folder or tab page must exist. It is all or nothing: on error, nothing changes.
- `update(path, patch)` changes `label`, `hint`, `unit`, `hidden`, `disabled`, `min`/`max`/`step`, `options`, or a folder's `title`/`open`. It is all or nothing too, and a value outside the new settings is moved inside (with a change event).
- `remove(path)` deletes the control and its value; `bind`s made for it stop, even if a new control is added at the same path.
- A mounted panel re-renders after each change, keeping open folders, tabs, folds, and scroll. It waits while the user is dragging or typing in the panel, so a slider that adds rows keeps dragging; the new rows appear on release.
- Calling `add`/`remove` from an `onChange` listener is fine (a "count" slider that adds rows). Keep a count of what you added instead of reading the panel.

### Motion curves: springs and eases

```ts
const motion = createControls('motion', {
  pop: spring({ stiffness: 300, damping: 18 }),    // { stiffness, damping, mass }
  reveal: ease('power2.out'),                       // power, elastic, back; in, out, inOut
  settle: ease('power.inOut(1, 3)'),                // soft start, strong end (not a GSAP name)
})
animate(el, { scale: 1 }, { type: 'spring', ...motion.values.pop })   // Motion
gsap.to(el, { y: 0, ease: easeFn(motion.values.settle) })          // GSAP, any ease value
gsap.to(el, { y: 0, ease: motion.values.reveal })                   // GSAP, native names only
```

- Without a library: `springAt(spring, t)` is the 0 → 1 response at `t` seconds, `springDuration(spring)` its settle time; `easeAt(ease, t)` and `easeFn(ease)` evaluate an ease over 0..1. Sample either into a CSS `linear()` easing.
- Ease strings: `'power2.out'` (GSAP name), `'power.out(2.5)'` (continuous strength), `'power.inOut(1, 3)'` (start, end), `'elastic.out(1, 0.3)'`, `'back.inOut(1.7)'`. Strength 1 is GSAP's `power1` (a quad), 0 is linear. Uneven inOut halves join with the same speed. `parseEase` and `formatEase` convert to and from `{ family, direction, power, outPower, amplitude, period, overshoot }`.

## Choosing a control

| You need | Use | Value |
| --- | --- | --- |
| On/off | `true` or `toggle()` | `boolean` |
| A bounded number | `number(v, { min, max })` (pill slider) or `knob(v, { min, max })` | `number` |
| An unbounded number | `0.5` or `number(v)` | `number` |
| A choice | `select(v, options)`; `radio(v, options)` for 2–4 short options | option union |
| A color | `'#rrggbb'` or `color(v, { alpha: true })` | hex `string`, always 6 digits unless `alpha: true` |
| 2D–4D vector | `[x, y]`, `{ x, y }`, `vec2/3/4(v)` | same shape as `v` |
| A rotation | `quat(v)` (edited as Euler degrees) | same shape as `v` |
| A matrix | `mat3(v)`, `mat4(v)`, `matrix(v, { rows, cols })` | same shape as `v` |
| Points, weights, buffers | `list(v, { stride, minItems, maxItems })` | same shape as `v` |
| A range | `interval([a, b], { min, max })` | `[a, b]` |
| An easing | `bezier([x1, y1, x2, y2])` | tuple; CSS `cubic-bezier(...)` |
| A spring | `spring({ stiffness, damping, mass })` | object; spread into Motion, map to react-spring `tension`/`friction` |
| An ease (power, elastic, back) | `ease('power2.out')`, `ease('power.inOut(1, 3)')` | string; pass `easeFn(value)` to GSAP or Motion (native GSAP strings work as-is) |
| Feedback from code | `monitor(v, { graph, lines })`, `fps()` | read-only |
| An action | `button(label, onClick?)` + `onAction` | — |
| Layout | nested object or `folder()`, `tabs()`, `separator(title?)` | — |

Common options: `label`, `hint`, `hidden`, `disabled` (booleans or functions of the values), and `unit` on numbers, vectors, lists, intervals, and monitors.

## Interactions

What a person can do in the panel. Describe these to users rather than inventing others, and test them when you change `ui.ts`.

| Where | Gesture | Effect |
| --- | --- | --- |
| Pill slider | drag; click to type; arrow keys | Drag is relative, so a click never jumps. Shift ×10, Alt ×0.1. Past an end it stretches like a rubber band and springs back. |
| Number field, vector axis | drag the label or value sideways; click to type | Same modifiers. Typing takes the first number in the text, so `12px` works. |
| Knob | drag up or right | Bumps when it reaches an end. |
| Any value's label | double-click | Restores that value's default (not monitors). |
| Spring, ease curve | drag the curve; arrow keys; double-click the curve | The hover legend names each axis; the fields being driven light up. Spring: ← → stiffness, ↑ ↓ bounce (damping); mass in its field. Power ease: ↑ ↓ strength; in `inOut`, ← → moves strength between the start and the end. Elastic: ↑ ↓ amplitude, ← → period. Back: ↑ ↓ overshoot. Double-click restores the default. |
| Spring, ease ▶ | click | Replays the motion in a loop: a ball rises to the target in the lane. One curve plays at a time; ⏸ or another ▶ stops it. |
| List, matrix, spring, ease label | click | Folds to a one-line summary (a small curve for motion). |
| Panel title | click; drag; throw | Click collapses. Drag floats the panel; released while moving, it glides and stops at the window edges. |
| ⋯ menus | click | Copy, paste, export, import, reset (a group or everything). The panel's menu also moves it to the other side, floats it, or docks it. |
| Keyboard | `toggleKey` | Shows or hides the panel (ignored while typing). |

## Pitfalls

- **Keys** cannot contain `.` and must be unique per level. Separators and buttons still need a key: use a descriptive unused one (`hoverLine: separator('Hover')`).
- **Tabs are layout only.** `tabs({ space: {…} })` puts `space` at the parent level: `values.space.x`, not `values.pages.space.x`. Page keys must not collide with siblings.
- **`{ x, y }` literals are vectors**, not folders. A plain object becomes a folder only if it is not `x`/`y`/`z`/`w` numbers.
- **Literals are copied; engine objects are shared.** `vec3([0, 0, 0])` owns its array. `vec3(mesh.position)` edits `mesh.position`, and `reset()` writes the creation-time snapshot back into it.
- **Defaults must be inside bounds.** `number(5, { min: 10, max: 20 })` throws at `createControls` with the control's path.
- **`knob` requires `min` and `max`. `vec2/3/4` check their length** at runtime.
- **`format` needs `parse`** when the displayed text is not the raw number (percentages, degrees from radians), or typing back the shown text gives a wrong value.
- **Conditions receive the whole values object.** Guard optional paths; a throwing condition is logged and the control stays visible.
- **Listeners run synchronously** during `set`. Keep them cheap; for expensive work (rebuilding timelines, geometry), act when `last` is true.
- **Folders, lists, and matrices start closed.** Use `{ open: true }` when the user needs them immediately.
- **Runtime controls are untyped.** `add` extends `values`, but TypeScript only knows the schema: read added values with `get`. Prefer declaring everything in the schema and using `hidden`; use `add`/`remove` for truly dynamic sets (one row per light, per layer).
- **A plain `{ stiffness, damping, mass }` object is a folder**, not a spring. Use `spring()`. Likewise a string such as `'power2.out'` is a text field: use `ease()`.
- **Not every ease value is a GSAP name.** `power.out(2.5)` and `power.inOut(1, 3)` are pat-gui's; pass `easeFn(value)` to GSAP or Motion unless you know the value is native.

## Performance

The panel's cost follows what is on screen, not the size of the schema. Closed folders, hidden tab pages, and folded lists and matrices create their DOM on first open; rows off screen are not updated; a drag re-renders only its own control; long lists show 100 rows, then "Show all".

Measured in headless Chrome with 1,000 controls in 50 folders and a 500-point list: mount ≈ 17 ms and 870 DOM nodes; ≈ 10 ms of script per 2 s at rest; ≈ 45 ms per 2 s of continuous dragging. With all 50 folders open: mount ≈ 45 ms, ≈ 20 ms per 2 s at rest.

- Keep big groups in folders (closed by default) or tabs instead of one long flat list.
- Leave large lists and matrices folded; they cost nothing until opened.
- Monitors are sampled only while their row is on screen. Writing `controls.values.x` every frame is cheap; calling `set` every frame also runs every listener.
- Conditions (`hidden`, `disabled`) run every frame for every row: keep them to simple reads.

## Code map

| Path | Contents |
| --- | --- |
| `src/index.ts` | Factories, types (`Values`, `ActionPath`), `createControls`, Tweakpane-style bindings (`add(object, key)`, `bindingEntry`), normalization (`normalize`, `valueNode`), validation (`coerce`), in-place writes (`assignNumbers`), runtime `add`/`remove`/`update`, spring, ease, and color math. No DOM. |
| `src/ui.ts` | `mountPanel`: renderers per control, shared inputs (`numberField`, `pill`, `knob`, `curveEditor`), popovers and menus, layout (dock, float, throw), deferred re-render on schema changes, persistence, styles. Browser only. |
| `tests/core.test.mjs` | Store behaviour: inference, validation, presets, events, runtime structure, springs and eases, math types. |
| `tests/engines.test.mjs` | Interop with Three.js-, OGL-, and gl-matrix-shaped objects and `bind`. |
| `tests/bindings.test.mjs` | Tweakpane-style bindings: inference, views, two-way sync, folders, buttons. |
| `tests/types.ts` | Type inference; checked by `pnpm typecheck`. |
| `demo/` | Docs site (`index.html`, `demo.js`, `docs.js`), browser tests (`ui-tests.*`), static server. |

## Changing pat-gui

- Keep it self-contained: no runtime dependencies.
- Add every user-visible change under `## Unreleased` in `CHANGELOG.md`; breaking changes go under a **Breaking** heading with the migration. Releases follow [RELEASING.md](RELEASING.md).
- Public API changes (factory names, options, store methods, value shapes) are human decisions: propose them in an issue or PR description first, and record them in CHANGELOG.md.
- To add a control type, follow the checklist at the top of `src/index.ts`, then add a docs section in `demo/docs.js` with a live `schema`.
- Write comments for the why, not the what. Keep user-facing errors prefixed with the control path.

## Validate

```sh
pnpm test        # build + core and engine tests (Node)
pnpm typecheck   # sources and tests/types.ts
pnpm demo        # then open <printed URL>/tests: every browser test must pass
```

Report the exact commands and results. Pointer drags (scrub, pill spring, pads, curve editors, throwing the panel, dragging while rows are added) need a real pointer: check them by hand or with a browser driver and say so.
