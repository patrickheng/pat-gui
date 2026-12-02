# Changelog

All notable changes to pat-gui. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [semantic versioning](https://semver.org): before 1.0, a minor version may break the API.

## [Unreleased]

### Changed

- Collapsed, the panel shrinks to a square burger button the size of its header, and grows back to full width when it opens. It folds toward the side of the window it sits on, so that edge keeps its place. The header icon morphs between the chevron and the burger, and the title and the ⋯ menu fade with it; the menu is available again once the panel is open.
- A folder that follows a separator no longer draws its own line under it: one separator, one line.

## [0.3.0] - 2026-12-02

### Added

- Tweakpane-style bindings: `add(object, key, options)` shows and edits a property of your own object, with the control inferred from its value or chosen with `view` or `options`. Syncing goes both ways: edits write the property (vectors and matrices in place), and changes made by your code are pulled every frame while a panel is open, or by `refresh()`.
- `addFolder({ title })`, `addButton({ title }).on('click', …)`, and `addSeparator(title)`, on the store and on every folder.
- `from(object, key, options)`: a schema entry bound to a property, both ways, and typed in `values` (select options keep their literal types).
- The schema can be a function of the factories: `createControls(id, (c) => ({ speed: c.number(0.8) }))`, so a schema needs a single import. Same types as the object form. The factories are also exported as `factories`.
- `createControls(id)` works without a schema.
- A panel with `persist` restores saved values into controls added after it was mounted, and keeps the saved values of controls that are currently removed.
- A `refresh` change source, for values pulled from bound objects. Panels do not save them as user settings.

## [0.2.0] - 2026-12-02

First public release.

### Added

- Typed schema store: `createControls(id, schema)` with `values`, `get`, `set`, `reset`, `load`, `toJSON`, `onChange`, `onAction`, `trigger`, and `bind`.
- Inferred controls for booleans, numbers, colors, text, vectors, lists, matrices, and folders, plus helpers: `number`, `knob`, `toggle`, `text`, `color`, `select`, `radio`, `vec2`/`vec3`/`vec4`, `quat`, `mat3`/`mat4`/`matrix`, `list`, `interval`, `bezier`, `spring`, `ease`, `monitor`, `button`, `separator`, `fps`, `folder`, and `tabs`.
- Engine objects edited in place: Three.js, OGL, gl-matrix, and plain objects. Presets store them as plain arrays.
- Runtime structure: `add`, `update`, and `remove`; a mounted panel follows.
- Spring and ease math: `springAt`, `springDuration`, `easeAt`, `easeFn`.
- `pat-gui/ui`: a Shadow DOM panel with docking, floating and throwing, popover color picker, curve editors for springs and eases, ⋯ menus (copy, paste, export, import, reset), persistence, and a toggle key. Its cost follows what is on screen.
- Colors are `#rrggbb`; alpha (`#rrggbbaa`) is opt-in with `color(v, { alpha: true })`.
- Docs and playground site, browser tests for every control, and Node tests for the store and engine interop.

[Unreleased]: https://github.com/patrickheng/pat-gui/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/patrickheng/pat-gui/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/patrickheng/pat-gui/releases/tag/v0.2.0
