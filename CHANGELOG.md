# Changelog

All notable changes to pat-gui. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [semantic versioning](https://semver.org): before 1.0, a minor version may break the API.

## [Unreleased]

## [0.2.0] - 2026-12-02

First public release, extracted with its history into its own repository.

### Added

- Typed schema store: `createControls(id, schema)` with `values`, `get`, `set`, `reset`, `load`, `toJSON`, `onChange`, `onAction`, `trigger`, and `bind`.
- Inferred controls for booleans, numbers, colors, text, vectors, lists, matrices, and folders, plus helpers: `number`, `knob`, `toggle`, `text`, `color`, `select`, `radio`, `vec2`/`vec3`/`vec4`, `quat`, `mat3`/`mat4`/`matrix`, `list`, `interval`, `bezier`, `spring`, `ease`, `monitor`, `button`, `separator`, `fps`, `folder`, and `tabs`.
- Engine objects edited in place: Three.js, OGL, gl-matrix, and plain objects. Presets store them as plain arrays.
- Runtime structure: `add`, `update`, and `remove`; a mounted panel follows.
- Spring and ease math: `springAt`, `springDuration`, `easeAt`, `easeFn`.
- `pat-gui/ui`: a Shadow DOM panel with docking, floating and throwing, popover color picker, curve editors for springs and eases, ⋯ menus (copy, paste, export, import, reset), persistence, and a toggle key. Its cost follows what is on screen.
- Docs and playground site, browser tests for every control, and Node tests for the store and engine interop.

### Changed

- Colors are always `#rrggbb`; alpha (`#rrggbbaa`) is opt-in with `color(v, { alpha: true })`.
- The demo server takes the next free port from 4173 unless `PORT` is set.

[Unreleased]: https://github.com/patrickheng/pat-gui/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/patrickheng/pat-gui/releases/tag/v0.2.0
