# pat-gui — guide for agents

Read this before using or changing pat-gui. The [README](README.md) is the human overview; the demo site (`pnpm demo`) has a live example for every control. Exported functions carry JSDoc with examples.

pat-gui is a typed control panel for creative coding. A **schema** declares parameters once; the **store** (`createControls`) owns plain, typed values your code reads; the **panel** (`mountPanel`, in `pat-gui/ui`) edits them in development.

## Golden rules

1. **Declare once, near the owner.** Put the `createControls` call next to the component or module that uses the values, in a clearly named config (for example `config/creative.ts`). Do not copy defaults into a second object.
2. **Read `controls.values`; write with `controls.set(path, value)`.** `set` validates and notifies listeners. Direct assignment works but skips both. Never write through the panel's DOM.
3. **Keep ids stable and unique.** The id names saved settings (`pat-gui:<id>`) and exported presets. Renaming it loses saved values.
4. **The panel is development only.** Import `pat-gui/ui` dynamically behind a dev check (`import.meta.dev`, `import.meta.env.DEV`). Production code imports only `pat-gui`.
5. **Dispose what you mount.** Every `mountPanel` must have a matching `panel.dispose()` (component unmount, HMR dispose). Every `onChange`, `onAction`, and `bind` returns an unsubscribe function: call it on teardown.
6. **Pass engine objects, do not mirror them.** `vec3(mesh.position)` edits the Three.js vector in place. Do not create a parallel `[x, y, z]` and copy it every frame.
7. **Use `bind` to push values into engine objects** (uniforms, colors, buffer attributes) instead of hand-written `onChange` code: `bind(path, target, key)` assigns, `bind(path, (value) => …)` handles anything custom. It also follows resets and presets.
8. **Validate with the tests** listed at the end before calling work done.

## Recipes

### Plain values (CSS, GSAP, canvas)

```ts
import { createControls, number, select } from 'pat-gui'

export const reveal = createControls('home:reveal', {
  duration: number(0.9, { min: 0.2, max: 2, step: 0.05, unit: 's' }),
  stagger: number(0.08, { min: 0, max: 0.3, unit: 's' }),
  ease: select('power3.out', { Soft: 'power3.out', Crisp: 'expo.out' }),
})

gsap.to(cards, { ...reveal.values, opacity: 1 })      // read when you animate
reveal.onChange(({ last }) => { if (last) rebuildTimeline() })  // rebuild only when a drag ends
```

### Vue / Nuxt

```ts
// config/creative.ts
import { reactive } from 'vue'
export const look = createControls('portfolio:look', { gap: number(32, { min: 12, max: 64, unit: 'px' }) }, { reactive })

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
| Feedback from code | `monitor(v, { graph, lines })`, `fps()` | read-only |
| An action | `button(label, onClick?)` + `onAction` | — |
| Layout | nested object or `folder()`, `tabs()`, `separator(title?)` | — |

Common options: `label`, `hint`, `hidden`, `disabled` (booleans or functions of the values), and `unit` on numbers, vectors, lists, intervals, and monitors.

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
| `src/index.ts` | Factories, types (`Values`, `ActionPath`), `createControls`, normalization (`normalize`, `valueNode`), validation (`coerce`), in-place writes (`assignNumbers`, `writeInto`), math helpers. No DOM. |
| `src/ui.ts` | `mountPanel`: renderers per control, shared inputs (`numberField`, `pill`, `knob`), popovers and menus, persistence, styles. Browser only. |
| `tests/core.test.mjs` | Store behaviour: inference, validation, presets, events, math types. |
| `tests/engines.test.mjs` | Interop with Three.js-, OGL-, and gl-matrix-shaped objects and `bind`. |
| `tests/types.ts` | Type inference; checked by `pnpm typecheck`. |
| `demo/` | Docs site (`index.html`, `demo.js`, `docs.js`), browser tests (`ui-tests.*`), static server. |

## Changing pat-gui

- Keep it self-contained: no imports outside this folder and no runtime dependencies.
- Public API changes (factory names, options, store methods, value shapes) are human decisions in the portfolio; propose them first.
- To add a control type, follow the checklist at the top of `src/index.ts`, then add a docs section in `demo/docs.js` with a live `schema`.
- Write comments for the why, not the what. Keep user-facing errors prefixed with the control path.

## Validate

```sh
pnpm test        # build + core and engine tests (Node)
pnpm typecheck   # sources and tests/types.ts
pnpm demo        # then open http://127.0.0.1:4173/tests: every browser test must pass
```

Report the exact commands and results. Pointer drags (scrub, pill spring, pads) need a real pointer: check them by hand or with a browser driver and say so.
