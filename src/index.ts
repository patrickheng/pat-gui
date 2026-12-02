/**
 * pat-gui core: a typed schema that produces plain values. No DOM, no framework.
 * The panel lives in `./ui` and only talks to the store returned by `createControls`.
 *
 * How it fits together:
 *
 *   schema (literals + factories)          your code
 *          │  createControls(id, schema)        ▲ reads controls.values
 *          ▼                                    │
 *   normalize() → Node tree ──► store ── values ─┘  (plain objects, arrays, or your engine objects)
 *                              │  set / reset / load: validate with coerce(), then write()
 *                              │  onChange listeners, bind() targets
 *                              ▼
 *                    mountPanel (./ui) renders the Node tree and calls store.set()
 *
 * - Factories (`number`, `vec3`, `folder`, …) only describe controls; they return branded objects.
 * - `normalize` turns the schema into `Node`s: labels, axes, shapes, defaults. All validation of a
 *   declaration happens there, so a bad schema throws at `createControls`, with the control's path.
 * - `coerce` validates and converts every write (panel, `set`, `load`, `reset`). It never mutates.
 * - `write` assigns the value, or copies numbers in place into vectors, rotations, matrices, and flat
 *   buffers so engine objects (Three.js, OGL, gl-matrix) keep their identity.
 *
 * To add a control type: add a factory, a `ValueKind`, a `*Node` type, a `valueNode` case, a `coerce`
 * case, and a renderer in `./ui`. Add a core test and a browser test (demo/ui-tests.js).
 */

export type Vec2 = [number, number]
export type Vec3 = [number, number, number]
export type Vec4 = [number, number, number, number]
export type Vec2Object = { x: number; y: number }
export type Vec3Object = { x: number; y: number; z: number }
export type Vec4Object = { x: number; y: number; z: number; w: number }
type VectorObject = { readonly x: number; readonly y: number; readonly z?: number; readonly w?: number }
/**
 * Anything with numeric components: arrays and Array subclasses (OGL `Vec3`, `Quat`, `Mat4`, `Color`),
 * typed arrays (gl-matrix), `{ x, y, z, w }` objects including getters (Three.js `Vector3`, `Euler`,
 * `Quaternion`), and `{ elements }` matrices (Three.js `Matrix3`, `Matrix4`).
 * Engine objects are edited in place, so their identity, setters, and change callbacks are preserved.
 */
export type NumericLike = ArrayLike<number> | VectorObject | { readonly elements: ArrayLike<number> }
type VectorValue = readonly number[] | VectorObject | Float32Array | Float64Array
/** Value shapes accepted by vectors, quaternions, and matrices: plain arrays (any library), `{ x, y, z, w }` objects (Three.js), or typed arrays (gl-matrix). */
export type Shape = 'array' | 'object' | 'float32' | 'float64'
export type OptionValue = string | number | boolean

const BRAND = Symbol.for('pat-gui')

/** Show or enable a control from the current values. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Individual factories do not have the surrounding schema.
export type Condition = boolean | ((values: any) => boolean)

export type CommonOptions = {
  /** Row label. Defaults to the humanized key. */
  label?: string
  /** Tooltip shown on the label. */
  hint?: string
  hidden?: Condition
  disabled?: Condition
}
export type AxisOptions = { min?: number; max?: number; step?: number }
export type NumberOptions = CommonOptions & AxisOptions & {
  unit?: string
  /** Display text for the value, e.g. `(n) => Math.round(n * 100) + '%'`. Pair it with `parse`. */
  format?: (value: number) => string
  /** Read typed text back into a value, the inverse of `format`. Defaults to the first number in the text. */
  parse?: (text: string) => number
}
export type PointOptions = CommonOptions & AxisOptions & {
  x?: AxisOptions
  y?: AxisOptions
  z?: AxisOptions
  w?: AxisOptions
  /** Pad only: positive Y points up instead of down. */
  invertY?: boolean
  /** Shown in every field, e.g. 'px'. */
  unit?: string
}
export type MonitorOptions = CommonOptions & {
  /** Draw numbers as a graph. */
  graph?: boolean
  min?: number
  max?: number
  /** Keep the last N values as a log. */
  lines?: number
  /** Sampling interval in milliseconds. */
  interval?: number
  unit?: string
}

// ---------------------------------------------------------------------------
// Schema entries

declare const valueType: unique symbol

export type ValueKind =
  | 'number' | 'toggle' | 'text' | 'color' | 'select' | 'radio'
  | 'point' | 'interval' | 'bezier' | 'quat' | 'matrix' | 'list' | 'spring' | 'ease'

export interface ValueControl<V> {
  readonly [BRAND]: 'value'
  readonly kind: ValueKind
  readonly value: V
  readonly options: Record<string, unknown>
  readonly [valueType]?: V
}
export interface MonitorControl<V> {
  readonly [BRAND]: 'monitor'
  readonly value: V
  readonly options: MonitorOptions
  readonly [valueType]?: V
}
export interface UIControl<K extends 'button' | 'separator' | 'fps' = 'button' | 'separator' | 'fps'> {
  readonly [BRAND]: 'ui'
  readonly kind: K
  readonly options: { label?: string; onClick?: () => void } & CommonOptions
}
export interface FolderControl<S extends Schema> {
  readonly [BRAND]: 'folder'
  readonly children: S
  readonly options: { title?: string; open?: boolean } & Pick<CommonOptions, 'hidden'>
}
export interface TabsControl<P extends Record<string, Schema>> {
  readonly [BRAND]: 'tabs'
  readonly pages: P
}
/** A schema entry bound to a property of your own object. See `from`. */
export interface BoundControl<V> {
  readonly [BRAND]: 'bound'
  readonly target: object
  readonly key: string
  readonly options: FromOptions
  readonly [valueType]?: V
}

export type Entry =
  | ValueControl<unknown>
  | MonitorControl<unknown>
  | BoundControl<unknown>
  | UIControl
  | FolderControl<Schema>
  | TabsControl<Record<string, Schema>>
  | boolean
  | number
  | string
  | readonly [number, number]
  | readonly [number, number, number]
  | readonly [number, number, number, number]
  | readonly number[]
  | readonly (readonly number[])[]
  | Float32Array
  | Float64Array
  | Schema
export interface Schema { readonly [key: string]: Entry }

// ---------------------------------------------------------------------------
// Value types

type Widen<E> =
  E extends boolean ? boolean
  : E extends number ? number
  : E extends string ? string
  : E extends readonly [number, number] ? Vec2
  : E extends readonly [number, number, number] ? Vec3
  : E extends readonly [number, number, number, number] ? Vec4
  : E extends Float32Array ? Float32Array
  : E extends Float64Array ? Float64Array
  : E extends readonly (readonly number[])[] ? number[][]
  : E extends readonly number[] ? number[]
  : E extends { readonly w: number } ? Vec4Object
  : E extends { readonly z: number } ? Vec3Object
  : E extends { readonly x: number; readonly y: number } ? Vec2Object
  : never

type EntryValue<E> =
  E extends ValueControl<infer V> ? V
  : E extends MonitorControl<infer V> ? V
  : E extends BoundControl<infer V> ? V
  : E extends FolderControl<infer S> ? Values<S>
  : E extends boolean | number | string | readonly unknown[] | Float32Array | Float64Array ? Widen<E>
  : E extends Schema ? Values<E>
  : never

type DataKeys<S> = { [K in keyof S]: S[K] extends UIControl | TabsControl<Record<string, Schema>> ? never : K }[keyof S]
type TabKeys<S> = { [K in keyof S]: S[K] extends TabsControl<Record<string, Schema>> ? K : never }[keyof S]
type UnionToIntersection<U> = (U extends unknown ? (x: U) => void : never) extends (x: infer I) => void ? I : never
type TabValues<S> = UnionToIntersection<{
  [K in TabKeys<S>]: S[K] extends TabsControl<infer P> ? { -readonly [Page in keyof P]: Values<P[Page]> } : never
}[TabKeys<S>]>
type Simplify<T> = { [K in keyof T]: T[K] } & {}

/** The plain values produced by a schema. Tabs are layout only: their pages sit at the parent level. */
export type Values<S> = Simplify<
  { -readonly [K in DataKeys<S>]: EntryValue<S[K]> } &
  ([TabKeys<S>] extends [never] ? unknown : TabValues<S>)
>

/** Dotted paths of every button in a schema. */
export type ActionPath<S, P extends string = ''> = {
  [K in keyof S & string]:
    S[K] extends UIControl<'button'> ? `${P}${K}`
    : S[K] extends FolderControl<infer C> ? ActionPath<C, `${P}${K}.`>
    : S[K] extends TabsControl<infer Pages>
      ? { [Q in keyof Pages & string]: ActionPath<Pages[Q], `${P}${Q}.`> }[keyof Pages & string]
    : S[K] extends ValueControl<unknown> | MonitorControl<unknown> | BoundControl<unknown> | UIControl | readonly unknown[] | boolean | number | string ? never
    : S[K] extends Schema ? ActionPath<S[K], `${P}${K}.`>
    : never
}[keyof S & string]

// ---------------------------------------------------------------------------
// Factories

function value<V>(kind: ValueKind, defaultValue: V, options: ValueOptions = {}): ValueControl<V> {
  return { [BRAND]: 'value', kind, value: defaultValue, options }
}

/**
 * A number. With `min` and `max` the panel shows a pill slider; without them, a field you drag to scrub.
 * `step` defaults to a tenth-ish of the range (bounded) or of the value's magnitude (unbounded).
 *
 * @example number(0.8, { min: 0, max: 2 })
 * @example number(24, { unit: 'px' })
 * @example number(0.25, { min: 0, max: 1, format: (n) => `${Math.round(n * 100)}%`, parse: (t) => parseFloat(t) / 100 })
 */
export function number(defaultValue: number, options: NumberOptions = {}): ValueControl<number> {
  return value('number', defaultValue, options)
}
/** A switch. Plain `true` / `false` in a schema is inferred as a toggle. */
export function toggle(defaultValue: boolean, options: CommonOptions = {}): ValueControl<boolean> {
  return value('toggle', defaultValue, options)
}
/** A text field, or a textarea with `multiline`. A plain string in a schema is inferred as text (hex strings become colors). */
export function text(
  defaultValue: string,
  options: CommonOptions & { multiline?: boolean; rows?: number; placeholder?: string } = {},
): ValueControl<string> {
  return value('text', defaultValue, options)
}
/** A hex color (`#rrggbb`, or `#rrggbbaa` with `alpha`). */
export function color(defaultValue: string, options: CommonOptions & { alpha?: boolean } = {}): ValueControl<string> {
  return value('color', defaultValue, options)
}

type Options = readonly OptionValue[] | Readonly<Record<string, OptionValue>>
type OptionOf<O> = O extends readonly (infer V)[] ? V : O[keyof O]
type ValueOptions = NumberOptions & PointOptions & {
  view?: 'knob'
  open?: boolean
  rowCount?: number
  cols?: number
  columnMajor?: boolean
  stride?: number
  minItems?: number
  maxItems?: number
  multiline?: boolean
  rows?: number
  placeholder?: string
  alpha?: boolean
  choices?: Options
  columns?: number
}

/** A dropdown. Pass an array of values or a `{ Label: value }` record. */
export function select<const O extends Options>(
  defaultValue: NoInfer<OptionOf<O>>,
  options: O,
  settings: CommonOptions = {},
): ValueControl<OptionOf<O>> {
  return value('select', defaultValue, { ...settings, choices: options })
}
/** Segmented buttons. Same options as `select`. */
export function radio<const O extends Options>(
  defaultValue: NoInfer<OptionOf<O>>,
  options: O,
  settings: CommonOptions & { columns?: number } = {},
): ValueControl<OptionOf<O>> {
  return value('radio', defaultValue, { ...settings, choices: options })
}
/** A 2D, 3D, or 4D point. 2D points get a draggable pad. */
export function point<const V extends readonly [number, number] | readonly [number, number, number] | readonly [number, number, number, number]>(
  defaultValue: V,
  options: PointOptions = {},
): ValueControl<Widen<V>> {
  return value('point', [...defaultValue] as unknown as Widen<V>, options)
}
/** A rotary knob for a bounded number. Drag up or down, or use the arrow keys. */
export function knob(defaultValue: number, options: NumberOptions & { min: number; max: number }): ValueControl<number> {
  return value('number', defaultValue, { ...options, view: 'knob' })
}
/** A 2D vector, as `[x, y]` or `{ x, y }`. The value keeps the shape you pass. Gets a draggable pad. */
export function vec2(defaultValue: readonly [number, number], options?: PointOptions): ValueControl<Vec2>
export function vec2(defaultValue: { readonly x: number; readonly y: number }, options?: PointOptions): ValueControl<Vec2Object>
export function vec2<T extends Float32Array | Float64Array>(defaultValue: T, options?: PointOptions): ValueControl<T>
export function vec2<T extends NumericLike>(target: T, options?: PointOptions): ValueControl<T>
export function vec2(defaultValue: VectorValue, options: PointOptions = {}) { return vector(defaultValue, options, 2) }
/** A 3D vector, as `[x, y, z]` or `{ x, y, z }`. */
export function vec3(defaultValue: readonly [number, number, number], options?: PointOptions): ValueControl<Vec3>
export function vec3(defaultValue: { readonly x: number; readonly y: number; readonly z: number }, options?: PointOptions): ValueControl<Vec3Object>
export function vec3<T extends Float32Array | Float64Array>(defaultValue: T, options?: PointOptions): ValueControl<T>
export function vec3<T extends NumericLike>(target: T, options?: PointOptions): ValueControl<T>
export function vec3(defaultValue: VectorValue, options: PointOptions = {}) { return vector(defaultValue, options, 3) }
/** A 4D vector, as `[x, y, z, w]` or `{ x, y, z, w }`. */
export function vec4(defaultValue: readonly [number, number, number, number], options?: PointOptions): ValueControl<Vec4>
export function vec4(defaultValue: { readonly x: number; readonly y: number; readonly z: number; readonly w: number }, options?: PointOptions): ValueControl<Vec4Object>
export function vec4<T extends Float32Array | Float64Array>(defaultValue: T, options?: PointOptions): ValueControl<T>
export function vec4<T extends NumericLike>(target: T, options?: PointOptions): ValueControl<T>
export function vec4(defaultValue: VectorValue, options: PointOptions = {}) { return vector(defaultValue, options, 4) }
function vector(defaultValue: VectorValue | NumericLike, options: PointOptions, dimensions?: number): ValueControl<unknown> {
  const length = vectorToArray(defaultValue)?.length
  if (dimensions !== undefined && length !== dimensions) throw new Error(`vec${dimensions} needs ${dimensions} components, got ${length ?? 'none'}.`)
  return value('point', copyShape(defaultValue), options)
}
// Plain literals are copied; typed arrays and engine objects (including any `{ elements }` matrix)
// are kept by reference and edited in place.
function copyShape(input: unknown): unknown {
  if (isPlainArray(input)) return input.map((item) => (isPlainArray(item) || isPlainObject(item) ? copyShape(item) : item))
  if (isPlainObject(input) && !('elements' in input)) return { ...input }
  return input
}
/** True for values the store edits in place instead of copying: typed arrays, class instances, `{ elements }`. */
function isBound(value: unknown): value is object {
  if (typeof value !== 'object' || value === null || isPlainArray(value)) return false
  return !isPlainObject(value) || 'elements' in value
}

type QuatValue = readonly [number, number, number, number] | { readonly x: number; readonly y: number; readonly z: number; readonly w: number } | Float32Array | Float64Array
/**
 * A rotation quaternion `[x, y, z, w]`, edited as Euler angles in degrees (XYZ order).
 * Accepts arrays, `{ x, y, z, w }` objects, or typed arrays, and keeps that shape. Values are normalized.
 */
export function quat(defaultValue?: readonly [number, number, number, number], options?: CommonOptions): ValueControl<Vec4>
export function quat(defaultValue: { readonly x: number; readonly y: number; readonly z: number; readonly w: number }, options?: CommonOptions): ValueControl<Vec4Object>
export function quat<T extends NumericLike>(target: T, options?: CommonOptions): ValueControl<T>
export function quat(defaultValue: QuatValue | NumericLike = [0, 0, 0, 1], options: CommonOptions = {}) {
  return value('quat', copyShape(defaultValue), options)
}

type MatrixValue = readonly number[] | Float32Array | Float64Array | ArrayLike<number> | { readonly elements: ArrayLike<number> }
type MatrixOf<V> = V extends readonly number[] ? (V extends number[] ? V : number[]) : V
export type MatrixOptions = CommonOptions & AxisOptions & {
  /** Set when the matrix is not square. */
  rows?: number
  cols?: number
  /** Element order. `true` (default) matches WebGL, Three.js `elements`, and gl-matrix. */
  columnMajor?: boolean
  /** Start unfolded. Matrices fold to a one-line summary by default. */
  open?: boolean
}
/** A matrix stored as a flat array, shown as a grid. Square sizes are inferred from the length. */
export function matrix<const V extends MatrixValue>(defaultValue: V, options: MatrixOptions = {}): ValueControl<MatrixOf<V>> {
  const { rows, ...rest } = options
  return value('matrix', copyShape(defaultValue) as MatrixOf<V>, { ...rest, ...(rows === undefined ? {} : { rowCount: rows }) })
}
/** A 3×3 matrix (column-major). Defaults to identity. */
export function mat3(defaultValue?: undefined, options?: MatrixOptions): ValueControl<number[]>
export function mat3<const V extends MatrixValue>(defaultValue: V, options?: MatrixOptions): ValueControl<MatrixOf<V>>
export function mat3(defaultValue: MatrixValue = [1, 0, 0, 0, 1, 0, 0, 0, 1], options: MatrixOptions = {}) {
  return matrix(defaultValue, { ...options, rows: 3, cols: 3 })
}
/** A 4×4 matrix (column-major). Defaults to identity. */
export function mat4(defaultValue?: undefined, options?: MatrixOptions): ValueControl<number[]>
export function mat4<const V extends MatrixValue>(defaultValue: V, options?: MatrixOptions): ValueControl<MatrixOf<V>>
export function mat4(defaultValue: MatrixValue = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], options: MatrixOptions = {}) {
  return matrix(defaultValue, { ...options, rows: 4, cols: 4 })
}

type ListInput = readonly number[] | readonly (readonly number[])[] | readonly VectorObject[] | Float32Array | Float64Array
type ListValue<V> =
  V extends Float32Array ? Float32Array
  : V extends Float64Array ? Float64Array
  : V extends readonly (infer I)[] ? (I extends number ? number : I extends readonly number[] ? number[] : Widen<I>)[]
  : never
export type ListOptions = CommonOptions & AxisOptions & {
  /** Values per item for flat arrays, e.g. 3 for `[x0, y0, z0, x1, y1, z1]`. */
  stride?: number
  minItems?: number
  maxItems?: number
  unit?: string
  /** Start unfolded. Lists fold to a one-line summary by default. */
  open?: boolean
}
/**
 * An editable list of numbers or vectors: `[[x, y], …]`, `[{ x, y }, …]`, or a flat (typed) array with a `stride`.
 * Rows can be added and removed. The value keeps the shape you pass.
 */
export function list<const V extends ListInput>(defaultValue: V, options: ListOptions = {}): ValueControl<ListValue<V>> {
  return value('list', copyShape(defaultValue) as ListValue<V>, options)
}
/** A `[from, to]` range inside `min`..`max`. */
export function interval(
  defaultValue: readonly [number, number],
  options: CommonOptions & AxisOptions & { unit?: string },
): ValueControl<Vec2> {
  return value('interval', [...defaultValue] as Vec2, options)
}
/** A cubic Bézier easing `[x1, y1, x2, y2]`. Use it as `cubic-bezier(${value})`. */
export function bezier(
  defaultValue: readonly [number, number, number, number] = [0.25, 0.1, 0.25, 1],
  options: CommonOptions = {},
): ValueControl<Vec4> {
  return value('bezier', [...defaultValue] as Vec4, options)
}
/** Spring parameters, as used by Motion, Popmotion, react-spring (`tension`/`friction`), and most physics springs. */
export type SpringValue = { stiffness: number; damping: number; mass: number }
export type SpringOptions = CommonOptions & { stiffness?: AxisOptions; damping?: AxisOptions; mass?: AxisOptions }
/**
 * A spring, edited with its response curve. The value is a plain `{ stiffness, damping, mass }`
 * object, so it spreads straight into most animation libraries. Missing fields use Motion's defaults.
 *
 * @example
 * bounce: spring({ stiffness: 300, damping: 18 })
 * animate(element, { x: 100 }, { type: 'spring', ...ui.values.bounce })   // Motion
 * useSpring({ to, config: { tension: s.stiffness, friction: s.damping, mass: s.mass } }) // react-spring
 */
export function spring(defaultValue: Partial<SpringValue> = {}, options: SpringOptions = {}): ValueControl<SpringValue> {
  return value('spring', { stiffness: 100, damping: 10, mass: 1, ...defaultValue }, options as ValueOptions)
}
/** Spring ranges used when a `spring` does not set its own. */
const springAxes = {
  stiffness: { min: 1, max: 1000, step: 1 },
  damping: { min: 0, max: 100, step: 0.1 },
  mass: { min: 0.1, max: 10, step: 0.1 },
} as const

/**
 * Position of a spring released from 0 towards 1 at rest, after `t` seconds (the step response).
 * Handy to draw a spring or to drive your own animation without a library.
 */
export function springAt({ stiffness, damping, mass }: SpringValue, t: number): number {
  if (t <= 0) return 0
  const omega = Math.sqrt(stiffness / mass)
  const zeta = damping / (2 * Math.sqrt(stiffness * mass))
  if (zeta < 1) {
    const damped = omega * Math.sqrt(1 - zeta * zeta)
    return 1 - Math.exp(-zeta * omega * t) * (Math.cos(damped * t) + ((zeta * omega) / damped) * Math.sin(damped * t))
  }
  if (zeta === 1) return 1 - Math.exp(-omega * t) * (1 + omega * t)
  const root = Math.sqrt(zeta * zeta - 1)
  const r1 = -omega * (zeta - root)
  const r2 = -omega * (zeta + root)
  return 1 + (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r1 - r2)
}
/** Seconds until the spring stays within 0.5% of its target (capped at 10 s, e.g. without damping). */
export function springDuration(value: SpringValue): number {
  const step = 1 / 240
  let settled = 0
  for (let t = 0; t <= 10; t += step) if (Math.abs(springAt(value, t) - 1) > 0.005) settled = t + step
  return Math.min(settled, 10)
}

/**
 * An ease, edited on its curve: GSAP's power (with a continuous strength, and an inOut whose two halves
 * can differ), elastic, and back. The value is a string. Symmetric whole-number powers, elastic, and back
 * are native GSAP strings (`'power2.out'`, `'elastic.out(1, 0.3)'`); `easeFn` turns any value into a
 * function that GSAP, Motion, or your own code accept, and `easeAt` evaluates it.
 *
 * @example
 * reveal: ease('power2.out'),
 * settle: ease('power.inOut(1, 3)'),        // gentle start, strong finish
 * pop: ease('elastic.out(1, 0.3)'),
 * gsap.to(el, { y: 0, ease: easeFn(ui.values.settle) })
 */
export function ease(defaultValue: string = 'power2.out', options: CommonOptions = {}): ValueControl<string> {
  return value('ease', defaultValue, options)
}
export type EaseFamily = 'power' | 'elastic' | 'back'
export type EaseDirection = 'in' | 'out' | 'inOut'
/**
 * A parsed ease. `power` is the strength (1 = GSAP power1, a quad; 0 = linear); in `inOut`, `power`
 * shapes the start and `outPower` the end. `amplitude` and `period` are elastic's; `overshoot` is back's.
 */
export type EaseSpec = {
  family: EaseFamily; direction: EaseDirection
  power: number; outPower: number; amplitude: number; period: number; overshoot: number
}
/** Ranges of the ease parameters. */
export const easeAxes = {
  power: { min: 0, max: 5, step: 0.1 },
  outPower: { min: 0, max: 5, step: 0.1 },
  amplitude: { min: 1, max: 3, step: 0.05 },
  period: { min: 0.05, max: 1, step: 0.01 },
  overshoot: { min: 0, max: 5, step: 0.05 },
} as const
/**
 * Read an ease string: GSAP's `'power2.out'`, `'elastic.out(1, 0.3)'`, `'back.inOut(1.7)'`, or
 * pat-gui's `'power.out(2.5)'` and `'power.inOut(1, 3)'`. Missing parameters use GSAP's defaults.
 */
export function parseEase(input: string): EaseSpec | undefined {
  const match = /^\s*(power(\d)?|elastic|back)\.(in|out|inOut)\s*(?:\(\s*([-\d.]+)?\s*(?:,\s*([-\d.]+)\s*)?\))?\s*$/.exec(input)
  if (!match) return undefined
  const family = (match[1]!.startsWith('power') ? 'power' : match[1]) as EaseFamily
  const direction = match[3] as EaseDirection
  const first = match[4] === undefined ? undefined : Number(match[4])
  const second = match[5] === undefined ? undefined : Number(match[5])
  if (family === 'power' && match[2] !== undefined && first !== undefined) return undefined // 'power2.out(3)'
  const power = family === 'power' ? (match[2] !== undefined ? Number(match[2]) : first ?? 1) : 1
  return {
    family, direction, power,
    outPower: family === 'power' && direction === 'inOut' ? second ?? power : power,
    amplitude: family === 'elastic' ? first ?? 1 : 1,
    period: family === 'elastic' ? second ?? (direction === 'inOut' ? 0.45 : 0.3) : 0.3,
    overshoot: family === 'back' ? first ?? 1.70158 : 1.70158,
  }
}
/** The string of an ease, native GSAP whenever GSAP has it: `'power2.out'`, `'power.inOut(1, 3)'`, `'elastic.out(1, 0.3)'`. */
export function formatEase(spec: EaseSpec): string {
  const n = (value: number) => String(Number(value.toFixed(3)))
  if (spec.family === 'elastic') return `elastic.${spec.direction}(${n(spec.amplitude)}, ${n(spec.period)})`
  if (spec.family === 'back') return `back.${spec.direction}(${n(spec.overshoot)})`
  if (spec.direction === 'inOut' && spec.outPower !== spec.power) return `power.inOut(${n(spec.power)}, ${n(spec.outPower)})`
  return Number.isInteger(spec.power) && spec.power <= 4 ? `power${spec.power}.${spec.direction}` : `power.${spec.direction}(${n(spec.power)})`
}
/** A function of progress (0..1) for any ease value: pass it as `ease` to GSAP or Motion, or call it. */
export function easeFn(input: string | EaseSpec): (t: number) => number {
  const spec = typeof input === 'string' ? parseEase(input) : input
  if (!spec) throw new Error(`Unknown ease: ${String(input)}`)
  if (spec.family === 'power') {
    const a = spec.power + 1
    const c = (spec.direction === 'inOut' ? spec.outPower : spec.power) + 1
    if (spec.direction === 'in') return (t) => clampUnit(t) ** a
    if (spec.direction === 'out') return (t) => 1 - (1 - clampUnit(t)) ** c
    // Two halves meet at t = 0.5 with the same speed, so an uneven inOut stays smooth.
    const middle = c / (a + c)
    return (t) => {
      const x = clampUnit(t)
      return x < 0.5 ? middle * (x / 0.5) ** a : 1 - (1 - middle) * ((1 - x) / 0.5) ** c
    }
  }
  let out: (p: number) => number
  if (spec.family === 'elastic') {
    const p1 = spec.amplitude >= 1 ? spec.amplitude : 1
    const p2 = spec.period / (spec.amplitude < 1 ? spec.amplitude : 1)
    const p3 = (p2 / (2 * Math.PI)) * (Math.asin(1 / p1) || 0)
    const frequency = (2 * Math.PI) / p2
    out = (p) => (p >= 1 ? 1 : p1 * 2 ** (-10 * p) * Math.sin((p - p3) * frequency) + 1)
  } else {
    const s = spec.overshoot
    out = (p) => (p <= 0 ? 0 : (p - 1) * (p - 1) * ((s + 1) * (p - 1) + s) + 1)
  }
  if (spec.direction === 'out') return (t) => out(clampUnit(t))
  if (spec.direction === 'in') return (t) => 1 - out(1 - clampUnit(t))
  return (t) => {
    const x = clampUnit(t)
    return x < 0.5 ? (1 - out(1 - x * 2)) / 2 : 0.5 + out((x - 0.5) * 2) / 2
  }
}
/** Progress of an ease at `t` in 0..1, with GSAP's formulas. Accepts a string or a parsed ease. */
export function easeAt(input: string | EaseSpec, t: number): number {
  return easeFn(input)(t)
}
function clampUnit(t: number) {
  return Math.min(1, Math.max(0, t))
}

/** A read-only value that your code updates. The panel samples it. */
export function monitor<const V extends number | string | boolean>(
  initialValue: V,
  options: MonitorOptions = {},
): MonitorControl<Widen<V>> {
  return { [BRAND]: 'monitor', value: initialValue as unknown as Widen<V>, options }
}
/** A button. Handle it here or with `controls.onAction(path, handler)`. */
export function button(label?: string, onClick?: () => void): UIControl<'button'> {
  return { [BRAND]: 'ui', kind: 'button', options: { ...(label === undefined ? {} : { label }), ...(onClick ? { onClick } : {}) } }
}
/** A divider line, with an optional section title. */
export function separator(label?: string): UIControl<'separator'> {
  return { [BRAND]: 'ui', kind: 'separator', options: label === undefined ? {} : { label } }
}
/** A frame-rate graph measured by the panel. */
export function fps(label = 'FPS'): UIControl<'fps'> {
  return { [BRAND]: 'ui', kind: 'fps', options: { label } }
}
/** A collapsible group, closed by default. A plain nested object is a folder too. */
export function folder<const S extends Schema>(
  children: S,
  options: { title?: string; open?: boolean; hidden?: Condition } = {},
): FolderControl<S> {
  return { [BRAND]: 'folder', children, options }
}
/** Options of `from`: those of `add(object, key)`, without `key` and `before` (the schema key and order decide). */
export type FromOptions = Omit<BindingOptions, 'key' | 'before'>
/**
 * A schema entry that stays in sync with `target[key]`, both ways: the best of a typed schema and
 * Tweakpane-style bindings. The control is inferred from the current value, or chosen with `view` or
 * `options`, as in `add(object, key)`. The value is typed in `controls.values` like any other entry;
 * edits write the property, and changes your code makes are pulled every frame while a panel is open
 * (or by `controls.refresh()`).
 *
 * @example
 * const scene = createControls('scene', {
 *   speed: from(params, 'speed', { min: 0, max: 2 }),        // values.speed: number
 *   mode: from(params, 'mode', { options: ['soft', 'crisp'] }), // values.mode: 'soft' | 'crisp'
 *   position: from(mesh, 'position'),                         // the Vector3 itself, edited in place
 *   rotation: from(mesh, 'quaternion', { view: 'quat' }),
 * })
 */
export function from<T extends object, K extends keyof T & string, const O extends Options>(
  target: T, key: K, options: FromOptions & { options: O },
): BoundControl<OptionOf<O>>
export function from<T extends object, K extends keyof T & string>(target: T, key: K, options?: FromOptions): BoundControl<T[K]>
export function from(target: object, key: string, options: FromOptions = {}): BoundControl<unknown> {
  if (typeof target !== 'object' || target === null) throw new Error(`from needs an object, got ${String(target)}.`)
  return { [BRAND]: 'bound', target, key, options }
}
/** Nodes created by `from`, with the property they follow. */
const boundNodes = new WeakMap<Node, { target: Record<string, unknown>; key: string }>()

/** Tab pages. Each page key becomes a group in the values, at the parent level. */
export function tabs<const P extends Record<string, Schema>>(pages: P): TabsControl<P> {
  return { [BRAND]: 'tabs', pages }
}

// ---------------------------------------------------------------------------
// Normalized nodes (read by the panel)

export type Axis = { min: number; max: number; step: number }
type BaseNode = { key: string; path: string; label: string; hint?: string; hidden?: Condition; disabled?: Condition; unit?: string }

export type NumberNode = BaseNode & { type: 'number'; default: number; knob: boolean; unit?: string; format?: (value: number) => string; parse?: (text: string) => number } & Axis
export type ToggleNode = BaseNode & { type: 'toggle'; default: boolean }
export type TextNode = BaseNode & { type: 'text'; default: string; multiline: boolean; rows: number; placeholder?: string }
export type ColorNode = BaseNode & { type: 'color'; default: string; alpha: boolean }
export type ChoiceNode = BaseNode & { type: 'select' | 'radio'; default: OptionValue; choices: [label: string, value: OptionValue][]; columns?: number }
export type PointNode = BaseNode & { type: 'point'; default: unknown; source?: object; axes: Axis[]; invertY: boolean; shape: Shape }
export type QuatNode = BaseNode & { type: 'quat'; default: unknown; source?: object; shape: Shape }
export type MatrixNode = BaseNode & { type: 'matrix'; default: unknown; source?: object; open: boolean; rows: number; cols: number; columnMajor: boolean; shape: Shape } & Axis
export type ListNode = BaseNode & {
  type: 'list'; default: unknown; dims: number; source?: object; open: boolean
  /** `nested`: [[x, y], …], `objects`: [{ x, y }, …], `flat`: [x, y, x, y, …] */
  layout: 'nested' | 'objects' | 'flat'; shape: Shape; minItems: number; maxItems: number
} & Axis
export type IntervalNode = BaseNode & { type: 'interval'; default: Vec2; unit?: string } & Axis
export type BezierNode = BaseNode & { type: 'bezier'; default: Vec4 }
export type SpringNode = BaseNode & { type: 'spring'; default: SpringValue; stiffness: Axis; damping: Axis; mass: Axis }
export type EaseNode = BaseNode & { type: 'ease'; default: string }
export type MonitorNode = BaseNode & {
  type: 'monitor'; default: number | string | boolean
  graph: boolean; min: number; max: number; lines: number; interval: number
}
export type ValueNode = NumberNode | ToggleNode | TextNode | ColorNode | ChoiceNode | PointNode | QuatNode | MatrixNode | ListNode | IntervalNode | BezierNode | SpringNode | EaseNode | MonitorNode
export type ButtonNode = BaseNode & { type: 'button'; onClick?: () => void }
export type SeparatorNode = { type: 'separator'; key: string; path: string; label?: string }
export type FpsNode = BaseNode & { type: 'fps' }
export type FolderNode = { type: 'folder'; key: string; path: string; title: string; open: boolean; hidden?: Condition; children: Node[] }
export type TabsNode = { type: 'tabs'; key: string; path: string; pages: FolderNode[] }
export type Node = ValueNode | ButtonNode | SeparatorNode | FpsNode | FolderNode | TabsNode

// ---------------------------------------------------------------------------
// Store

/** `refresh`: pulled from a bound object (`add(object, key)`) because your code changed it. */
export type ChangeSource = 'panel' | 'set' | 'reset' | 'load' | 'refresh'
export type Change = {
  /** Dotted path of the changed value or group, or `null` for everything. */
  path: string | null
  value: unknown
  /** `false` while a drag is still in progress. */
  last: boolean
  source: ChangeSource
}
export type LoadResult = { applied: string[]; skipped: string[] }

/** The store returned by `createControls`. Paths are dotted keys: `'motion.speed'`; tab pages sit at the parent level. */
export type Controls<S extends Schema> = {
  readonly id: string
  /**
   * Plain typed values. Read them anywhere. Assigning directly works and shows in the panel on the
   * next frame, but skips validation and listeners: prefer `set`.
   */
  readonly values: Values<S>
  /** The normalized schema, for renderers. */
  readonly nodes: readonly Node[]
  /** Read a value or group by path. `undefined` for unknown paths. */
  get(path: string): unknown
  /**
   * Validate and write one value, then notify listeners. Vectors accept arrays or `{ x, y }` and keep
   * their declared shape. `last: false` marks an intermediate value (e.g. during a drag).
   * @throws On unknown paths or invalid values; nothing is written.
   */
  set(path: string, value: unknown, options?: { last?: boolean; source?: ChangeSource }): void
  /** Restore defaults for everything, one group (`'motion'`), or one value (`'motion.speed'`). Monitors are left alone. */
  reset(path?: string): void
  /** Persistable values (monitors excluded). `JSON.stringify(controls)` works too. */
  toJSON(path?: string): Record<string, unknown>
  /** Apply a preset. Unknown or invalid entries are skipped and reported. */
  load(data: string | object, path?: string): LoadResult
  /** Listen to every change (panel, `set`, `reset`, `load`). Returns an unsubscribe function. */
  onChange(listener: (change: Change) => void): () => void
  /** Handle a `button`. Returns an unsubscribe function. */
  onAction(path: ActionPath<S>, handler: () => void): () => void
  /** Run a button's handlers, as a click would. */
  trigger(path: ActionPath<S>): void
  /** Evaluate a node's `hidden` or `disabled` condition. */
  check(condition: Condition | undefined): boolean
  /**
   * Keep something in sync with a value. Applies now, then on every change, reset, and preset.
   * Returns a function that stops syncing.
   *
   * - `bind(path, (value) => …)`: call a function, for anything custom (colors, buffers, uniforms).
   * - `bind(path, target, key)`: assign `target[key]`; numbers are copied in place when `target[key]`
   *   is a vector, matrix, or typed array.
   * - `bind(path, target)`: copy a vector, rotation, or matrix into `target` in place.
   *
   * @example
   * controls.bind('speed', material.uniforms.uSpeed, 'value')
   * controls.bind('tint', (hex) => material.color.set(hex))
   * controls.bind('offset', mesh.position)
   */
  bind<V = unknown>(path: string, target: ((value: V) => void) | object, key?: string): () => void
  /**
   * Add a control at runtime by path. With an object as first argument, `add(object, key, options)` binds a property instead (see below). `path` is the new dotted key; its parent
   * folder (or tab page) must exist. `entry` is anything a schema accepts, folders included. The value
   * appears in `values` (untyped: read it with `get`), and a mounted panel shows it at once.
   * @example
   * scene.add('lights.key', number(1, { min: 0, max: 4 }))
   * scene.add('debug', { wireframe: false, grid: true }, { before: 'motion' })
   * @throws When the path exists, the parent is missing, or the entry is invalid. Nothing changes.
   */
  add(path: string, entry: Entry, options?: { before?: string }): void
  /** Remove a control, folder, or tabs block added by the schema or by `add`. Its value is deleted. */
  remove(path: string): void
  /**
   * Change a control's settings at runtime: label, hint, unit, hidden, disabled; `min`, `max`, `step`
   * for numbers, intervals, vectors, matrices, and lists; `options` for selects and radios; `title`
   * and `open` for folders. A value that falls outside the new range or options is moved inside, with
   * a change event.
   * @example scene.update('speed', { max: 10, label: 'Speed (fast)' })
   */
  update(path: string, patch: ControlPatch): void
  /** Listen to `add`, `remove`, and `update`. Panels use it to re-render. */
  onSchemaChange(listener: (change: SchemaChange) => void): () => void
  /**
   * Pull every `add(object, key)` target into the store, for values your code changed. A mounted panel does
   * this on every frame while it is open; call it yourself when no panel is mounted.
   */
  refresh(): void
} & BindingGroup

/**
 * How a bound value is shown when its type alone does not say it: a string is a text field unless
 * `view: 'color'` or `'ease'`; an object needs `'spring'`; a number becomes a knob with `'knob'`.
 * `'graph'` is a read-only graph of a number.
 */
export type BindingView =
  | 'knob' | 'toggle' | 'text' | 'color' | 'select' | 'radio' | 'point' | 'quat' | 'matrix'
  | 'list' | 'interval' | 'bezier' | 'spring' | 'ease' | 'graph'

/** Options of `add(object, key)`: the matching control's options, plus a few of Tweakpane's. */
export type BindingOptions = Omit<ValueOptions, 'view' | 'choices'> & Omit<MonitorOptions, keyof CommonOptions | 'min' | 'max' | 'unit'> & {
  /** Store key, when it should differ from the property name. Repeated keys get a number: `intensity2`. */
  key?: string
  view?: BindingView
  /** Choices for a dropdown (or radio with `view: 'radio'`): an array or a `{ Label: value }` record. */
  options?: Options
  /** Show the value without editing it; your code keeps changing it. `view: 'graph'` draws it. */
  readonly?: boolean
  /** Insert before this sibling key instead of at the end. */
  before?: string
}

/** A value bound to a property of your own object, returned by `add(object, key)`. */
export type Binding<V> = {
  /** Dotted path in the store, e.g. `'lights.intensity'`. */
  readonly path: string
  /** The current value. */
  readonly value: V
  /** Listen to changes of this value, from the panel, the store, or your object. Chainable. */
  on(event: 'change', handler: (change: { value: V; last: boolean; source: ChangeSource }) => void): Binding<V>
  /** Pull this property from the object now. */
  refresh(): void
  /** Remove the control and stop syncing. The object keeps its current value. */
  dispose(): void
}
/** A button added with `addButton`. */
export type ButtonBinding = {
  readonly path: string
  /** Run `handler` on every click. Chainable. */
  on(event: 'click', handler: () => void): ButtonBinding
  dispose(): void
}
/** The Tweakpane-style API, on the store and on every folder added with `addFolder`. */
export type BindingGroup = {
  /**
   * Show and edit `target[key]`, Tweakpane style. The control is inferred from the current value
   * (number, boolean, hex or plain string, vector, matrix, list), or chosen with `view` or `options`.
   * Syncing goes both ways: edits write `target[key]` (vectors and matrices in place), and changes
   * your code makes to `target[key]` show in the panel on the next frame (or after `refresh()`).
   *
   * @example
   * const params = { speed: 0.8, tint: '#ff3366', mode: 'soft' }
   * pane.add(params, 'speed', { min: 0, max: 2 })
   * pane.add(params, 'tint')
   * pane.add(params, 'mode', { options: ['soft', 'crisp'] })
   * pane.add(mesh, 'position')                     // Three.js Vector3, edited in place
   * pane.add(stats, 'drawCalls', { readonly: true })
   * @throws When the value cannot be inferred (pass `view`), or the options are invalid. Nothing changes.
   */
  add<T extends object, K extends keyof T & string>(target: T, key: K, options?: BindingOptions): Binding<T[K]>
  /** A folder for more bindings. `key` defaults to the camel-cased title. Open by default. */
  addFolder(options: { title: string; key?: string; open?: boolean; before?: string }): FolderBinding
  /** A button. Handle it with `.on('click', …)`. */
  addButton(options: { title: string; key?: string; before?: string }): ButtonBinding
  /** A divider line, with an optional section title. Returns a function that removes it. */
  addSeparator(title?: string): () => void
}
/** A folder added with `addFolder`: add bindings into it, or remove it with everything inside. */
export type FolderBinding = BindingGroup & {
  readonly path: string
  dispose(): void
}

export type ControlPatch = CommonOptions & AxisOptions & {
  unit?: string
  options?: readonly OptionValue[] | Readonly<Record<string, OptionValue>>
  title?: string
  open?: boolean
}
/** `keys` lists the settings an `update` changed. */
export type SchemaChange = { type: 'add' | 'remove' | 'update'; path: string; keys?: string[] }

export type CreateOptions = {
  /** Wrap the values, e.g. Vue's `reactive`, so that UI edits are tracked. */
  reactive?: (target: Record<string, unknown>) => Record<string, unknown>
}

/**
 * Every schema factory, as passed to `createControls(id, (c) => ({ … }))`, so a schema needs a single
 * import. `c.number` is `number`, `c.from` is `from`, and so on.
 */
export const factories = {
  number, knob, toggle, text, color, select, radio, point, vec2, vec3, vec4, quat, matrix, mat3, mat4,
  list, interval, bezier, spring, ease, monitor, button, separator, fps, folder, tabs, from,
} as const
export type Factories = typeof factories

/**
 * Create a store from a schema. Declare it once, near the code that uses it, and keep the `id` stable
 * and unique: it names saved settings and exported presets.
 *
 * @example
 * export const scene = createControls('scene', {
 *   speed: number(0.8, { min: 0, max: 2 }),
 *   accent: '#ff3366',
 *   motion: { ease: select('soft', ['soft', 'crisp']) },
 * })
 * scene.values.motion.ease // 'soft' | 'crisp'
 *
 * @example
 * // Same schema with the factories passed in: one import, same types
 * export const scene = createControls('scene', (c) => ({
 *   speed: c.number(0.8, { min: 0, max: 2 }),
 *   motion: { ease: c.select('soft', ['soft', 'crisp']) },
 * }))
 *
 * @example
 * // Or start empty and bind your own objects, Tweakpane style
 * const pane = createControls('scene')
 * pane.add(params, 'speed', { min: 0, max: 2 })
 *
 * @throws When the schema is invalid (bad key, out-of-range default, unknown option, …). The message
 * starts with the control's dotted path.
 */
export function createControls<const S extends Schema = {}>(
  id: string,
  schema: S | ((c: Factories) => S) = {} as S,
  options: CreateOptions = {},
): Controls<S> {
  if (!id.trim()) throw new Error('Controls require a stable id.')
  const nodes = normalize(typeof schema === 'function' ? schema(factories) : schema, '')
  const index = new Map<string, Node>()
  indexNodes(nodes, index)
  const raw = defaultsOf(nodes)
  const values = (options.reactive ? options.reactive(raw) : raw) as Values<S>
  const listeners = new Set<(change: Change) => void>()
  const schemaListeners = new Set<(change: SchemaChange) => void>()
  const actions = new Map<string, Set<() => void>>()
  const emitSchema = (change: SchemaChange) => {
    for (const listener of schemaListeners) {
      try { listener(change) } catch (error) { console.error(`[pat-gui] ${id}: a schema listener threw`, error) }
    }
  }
  /** The node list and value object that hold `path`'s key. Tab pages are folders; their values sit at the parent level. */
  const parentOf = (path: string) => {
    const dot = path.lastIndexOf('.')
    const parentPath = dot < 0 ? '' : path.slice(0, dot)
    const key = path.slice(dot + 1)
    if (!parentPath) return { list: nodes, record: values as Record<string, unknown>, key, prefix: '' }
    const parent = index.get(parentPath)
    if (!parent || parent.type !== 'folder') throw new Error(`Unknown group: ${parentPath}`)
    return { list: parent.children, record: controls.get(parentPath) as Record<string, unknown>, key, prefix: `${parentPath}.` }
  }

  // One failing listener must not stop the others or undo the write; report it instead.
  const emit = (change: Change) => {
    for (const listener of listeners) {
      try { listener(change) } catch (error) { console.error(`[pat-gui] ${id}: a change listener threw`, error) }
    }
  }
  const groupOf = (path?: string) => {
    if (!path) return nodes
    const node = index.get(path)
    if (!node || node.type !== 'folder') throw new Error(`Unknown group: ${path}`)
    return node.children
  }
  const write = (node: ValueNode, next: unknown) => {
    const parts = node.path.split('.')
    const key = parts.pop()!
    let target = values as Record<string, unknown>
    for (const part of parts) target = target[part] as Record<string, unknown>
    // Vectors, rotations, matrices, and flat buffers are updated in place to keep engine objects intact.
    const inPlace = node.type === 'point' || node.type === 'quat' || node.type === 'matrix' || (node.type === 'list' && node.layout === 'flat')
    if (inPlace && typeof target[key] === 'object' && target[key] !== null && assignNumbers(target[key] as object, next)) return
    // Springs keep their object, so code holding it sees the new parameters.
    if (node.type === 'spring' && isRecord(target[key])) { Object.assign(target[key] as object, next); return }
    target[key] = next
  }

  // Tweakpane-style bindings: each keeps one property of your object in sync with one store value.
  type Sync = { node: ValueNode; target: Record<string, unknown>; key: string }
  const syncs = new Map<string, Sync>()
  let separators = 0
  /** Pull one bound property into the store. Values the control cannot hold (out of range, wrong type) are left alone. */
  const pull = (path: string, sync: Sync) => {
    if (index.get(path) !== sync.node) { syncs.delete(path); return }
    const external = sync.target[sync.key]
    const current = controls.get(path)
    if (external === current || sameValue(external, current)) return
    const result = coerce(sync.node, external)
    if (!result.ok) return
    write(sync.node, result.value)
    emit({ path, value: controls.get(path), last: true, source: 'refresh' })
  }
  /** Sync one bound property: store to object now and on every change; object to store through `pull`. */
  const attach = (path: string, sync: Sync) => {
    const { node, target: object, key: property } = sync
    syncs.set(path, sync)
    // Changes that came from the object are not written back.
    return controls.onChange((change) => {
      if (change.source === 'refresh' || node.type === 'monitor' || index.get(path) !== node) return
      if (change.path !== null && change.path !== path && !path.startsWith(`${change.path}.`)) return
      const next = controls.get(path)
      const destination = object[property]
      if (destination === next) return
      if (typeof destination === 'object' && destination !== null && assignNumbers(destination, next)) return
      if (node.type === 'spring' && isRecord(destination)) { Object.assign(destination, next); return }
      object[property] = typeof next === 'object' && next !== null ? copyShape(plain(next)) : next
    })
  }
  /** Attach every `from` entry in a subtree (at creation and after `add`). */
  const attachBound = (subtree: readonly Node[]) => {
    const found = new Map<string, Node>()
    indexNodes(subtree, found)
    for (const [path, node] of found) {
      const bound = boundNodes.get(node)
      if (bound && isValueNode(node)) attach(path, { node, target: bound.target, key: bound.key })
    }
  }
  let pendingBinding: { target: Record<string, unknown>; key: string } | undefined
  let lastAttached: (() => void) | undefined
  const freeKey = (prefix: string, wanted: string) => {
    let key = wanted
    for (let n = 2; index.has(prefix + key); n++) key = `${wanted}${n}`
    return key
  }
  const groupAt = (prefix: string): BindingGroup => ({
    add(target, property, bindingOptions = {}) {
      const object = target as unknown as Record<string, unknown>
      if (typeof object !== 'object' || object === null) throw new Error(`add needs an object, got ${String(object)}.`)
      const { key: wantedKey, before, ...entryOptions } = bindingOptions
      const key = freeKey(prefix, wantedKey ?? property)
      const path = prefix + key
      // The sync is attached inside `add`, before the panel hears about the row, so a value the panel
      // restores right away (persist) reaches the object too.
      pendingBinding = { target: object, key: property }
      try { controls.add(path, bindingEntry(object[property], entryOptions, path), before === undefined ? {} : { before }) }
      finally { pendingBinding = undefined }
      const node = index.get(path) as ValueNode
      const sync = syncs.get(path)!
      const stops = [lastAttached!]
      const binding: Binding<never> = {
        path,
        get value() { return controls.get(path) as never },
        on(_event, handler) {
          stops.push(controls.onChange((change) => {
            if (index.get(path) !== node) return
            if (change.path === null || change.path === path || path.startsWith(`${change.path}.`))
              handler({ value: controls.get(path) as never, last: change.last, source: change.source })
          }))
          return binding
        },
        refresh() { pull(path, sync) },
        dispose() {
          for (const stop of stops) stop()
          syncs.delete(path)
          if (index.get(path) === node) controls.remove(path)
        },
      }
      return binding as never
    },
    addFolder({ title, key: wantedKey, open = true, before }) {
      const key = freeKey(prefix, wantedKey ?? camelKey(title, 'folder'))
      const path = prefix + key
      controls.add(path, folder({}, { title, open }), before === undefined ? {} : { before })
      const node = index.get(path)
      return {
        ...groupAt(`${path}.`),
        path,
        dispose() {
          for (const synced of [...syncs.keys()]) if (synced.startsWith(`${path}.`)) syncs.delete(synced)
          if (index.get(path) === node) controls.remove(path)
        },
      }
    },
    addButton({ title, key: wantedKey, before }) {
      const key = freeKey(prefix, wantedKey ?? camelKey(title, 'button'))
      const path = prefix + key
      controls.add(path, button(title), before === undefined ? {} : { before })
      const node = index.get(path)
      const api: ButtonBinding = {
        path,
        on(_event, handler) {
          controls.onAction(path as never, handler)
          return api
        },
        dispose() { if (index.get(path) === node) controls.remove(path) },
      }
      return api
    },
    addSeparator(title) {
      const key = freeKey(prefix, `separator${++separators}`)
      controls.add(prefix + key, separator(title))
      const removedKey = prefix + key
      return () => {
        const { list } = parentOf(removedKey)
        if (list.some((node) => node.key === key)) controls.remove(removedKey)
      }
    },
  })

  const controls: Controls<S> = {
    id,
    values,
    nodes,
    get(path) {
      let current: unknown = values
      for (const part of path.split('.')) current = (current as Record<string, unknown>)?.[part]
      return current
    },
    set(path, input, { last = true, source = 'set' } = {}) {
      const node = index.get(path)
      if (!node || !isValueNode(node)) throw new Error(`Unknown value: ${path}`)
      const result = coerce(node, input)
      if (!result.ok) throw new Error(`${path}: ${result.reason}`)
      write(node, result.value)
      emit({ path, value: controls.get(path), last, source })
    },
    reset(path) {
      const single = path ? index.get(path) : undefined
      const targets = single && isValueNode(single) ? [single] : valueNodes(groupOf(path))
      for (const node of targets) if (node.type !== 'monitor') write(node, structuredClone(node.default))
      emit({ path: path ?? null, value: path ? controls.get(path) : values, last: true, source: 'reset' })
    },
    toJSON(path) {
      const group = groupOf(path || undefined)
      return serialize(group, path ? (controls.get(path) as Record<string, unknown>) : values)
    },
    load(data, path) {
      const input = typeof data === 'string' ? JSON.parse(data) : data
      if (!isRecord(input)) throw new Error('A preset must be a JSON object.')
      const result: LoadResult = { applied: [], skipped: [] }
      const base = path ? `${path}.` : ''
      for (const node of valueNodes(groupOf(path))) {
        if (node.type === 'monitor') continue
        const relative = node.path.slice(base.length).split('.')
        let candidate: unknown = input
        for (const part of relative) candidate = isRecord(candidate) && Object.hasOwn(candidate, part) ? candidate[part] : undefined
        if (candidate === undefined) continue
        const coerced = coerce(node, candidate)
        if (coerced.ok) {
          write(node, coerced.value)
          result.applied.push(node.path)
        } else result.skipped.push(node.path)
      }
      emit({ path: path ?? null, value: path ? controls.get(path) : values, last: true, source: 'load' })
      return result
    },
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    onAction(path, handler) {
      const node = index.get(path)
      if (!node || node.type !== 'button') throw new Error(`Unknown button: ${path}`)
      const handlers = actions.get(path) ?? new Set()
      handlers.add(handler)
      actions.set(path, handlers)
      return () => handlers.delete(handler)
    },
    trigger(path) {
      const node = index.get(path)
      if (!node || node.type !== 'button') throw new Error(`Unknown button: ${path}`)
      node.onClick?.()
      for (const handler of actions.get(path) ?? []) handler()
    },
    bind(path, target, key) {
      const node = index.get(path)
      if (!node || !isValueNode(node)) throw new Error(`Unknown value: ${path}`)
      const apply = () => {
        const current = controls.get(path)
        if (typeof target === 'function') { (target as (value: unknown) => void)(current); return }
        if (key === undefined) {
          if (!assignNumbers(target, current)) throw new Error(`${path}: cannot copy this value into the target; pass a key or a function.`)
          return
        }
        const record = target as Record<string, unknown>
        const destination = record[key]
        if (typeof destination === 'object' && destination !== null && assignNumbers(destination, current)) return
        record[key] = typeof current === 'object' && current !== null ? copyShape(plain(current)) : current
      }
      apply()
      return controls.onChange((change) => {
        if (index.get(path) !== node) return // removed at runtime (or replaced by another control)
        if (change.path === null || change.path === path || path.startsWith(`${change.path}.`)) apply()
      })
    },
    add(first: unknown, second: unknown, third?: unknown): never {
      // add(object, key, options): a Tweakpane-style binding.
      if (typeof first !== 'string') return root.add(first as object, second as never, third as BindingOptions) as never
      const path = first
      const entry = second as Entry
      const { before } = (third ?? {}) as { before?: string }
      const { list, record, key, prefix } = parentOf(path)
      if (list.some((node) => node.key === key) || index.has(path)) throw new Error(`${path} already exists.`)
      // Validate everything before touching the store.
      const [node] = normalize({ [key]: entry } as Schema, prefix)
      const added = new Map<string, Node>()
      indexNodes([node!], added)
      for (const addedPath of added.keys()) if (index.has(addedPath)) throw new Error(`Duplicate control path: ${addedPath}`)
      const at = before === undefined ? -1 : list.findIndex((sibling) => sibling.key === before)
      if (before !== undefined && at < 0) throw new Error(`${path}: no sibling named ${before}.`)
      ;(list as Node[]).splice(at < 0 ? list.length : at, 0, node!)
      for (const [addedPath, addedNode] of added) index.set(addedPath, addedNode)
      Object.assign(record, defaultsOf([node!]))
      attachBound([node!])
      // Taken once, so an add made by a listener below is not mistaken for this binding.
      const pending = pendingBinding
      pendingBinding = undefined
      if (pending) lastAttached = attach(path, { node: node as ValueNode, ...pending })
      emitSchema({ type: 'add', path })
      return undefined as never
    },
    remove(path) {
      const { list, record, key } = parentOf(path)
      const at = list.findIndex((node) => node.key === key)
      if (at < 0) throw new Error(`Unknown control: ${path}`)
      const [node] = (list as Node[]).splice(at, 1)
      const removed = new Map<string, Node>()
      indexNodes([node!], removed)
      for (const removedPath of removed.keys()) { index.delete(removedPath); actions.delete(removedPath) }
      if (node!.type === 'tabs') for (const page of node!.pages) Reflect.deleteProperty(record, page.key)
      else Reflect.deleteProperty(record, key)
      emitSchema({ type: 'remove', path })
    },
    update(path, patch) {
      const node = index.get(path) as (Node & Record<string, unknown>) | undefined
      if (!node) throw new Error(`Unknown control: ${path}`)
      const keys = Object.keys(patch)
      // Work out every change first, then apply them together, so a failed update changes nothing.
      const next: Record<string, unknown> = {}
      if (node.type === 'folder') {
        if ('title' in patch) next.title = patch.title ?? humanize(node.key)
        if ('open' in patch) next.open = Boolean(patch.open)
        if ('hidden' in patch) next.hidden = patch.hidden
      } else {
        if ('label' in patch) next.label = patch.label ?? humanize(node.key)
        for (const field of ['hint', 'hidden', 'disabled', 'unit'] as const) if (field in patch) next[field] = patch[field]
        if (patch.min !== undefined || patch.max !== undefined || patch.step !== undefined) {
          const merge = (current: Axis): Axis => {
            const axisNext = { min: patch.min ?? current.min, max: patch.max ?? current.max, step: patch.step ?? current.step }
            if (!(axisNext.min < axisNext.max) || !(axisNext.step > 0)) throw new Error(`${path}: needs min < max and a positive step.`)
            return axisNext
          }
          if (node.type === 'point') next.axes = (node.axes as Axis[]).map(merge)
          else if (['number', 'interval', 'matrix', 'list'].includes(node.type)) Object.assign(next, merge(node as unknown as Axis))
          else throw new Error(`${path}: ${node.type} has no range.`)
        }
        if (patch.options !== undefined) {
          if (node.type !== 'select' && node.type !== 'radio') throw new Error(`${path}: only selects and radios have options.`)
          const pairs: [string, OptionValue][] = Array.isArray(patch.options)
            ? patch.options.map((choice) => [humanize(String(choice)), choice])
            : Object.entries(patch.options)
          if (pairs.length === 0) throw new Error(`${path}: needs at least one option.`)
          next.choices = pairs
        }
      }
      for (const [field, input] of Object.entries(next)) {
        if (input === undefined) Reflect.deleteProperty(node, field)
        else node[field] = input
      }
      // Move the default and the value inside the new settings.
      const valueNode = node as unknown as ValueNode
      if (isValueNode(valueNode) && valueNode.type !== 'monitor') {
        const fit = (input: unknown) => {
          if (coerce(valueNode, input).ok) return input
          if (valueNode.type === 'number') return clampNumber(input as number, valueNode)
          if (valueNode.type === 'interval') return (input as Vec2).map((n) => clampNumber(n, valueNode))
          if (valueNode.type === 'select' || valueNode.type === 'radio') return valueNode.choices[0]![1]
          if (valueNode.type === 'list') {
            const items = listItems(valueNode, input)
            return items ? fromItems(valueNode, items.map((item) => item.map((n) => clampNumber(n, valueNode)))) : input
          }
          const numbers = vectorToArray(input)
          if (numbers && valueNode.type === 'point') return numbers.map((n, i) => clampNumber(n, valueNode.axes[i]!))
          if (numbers && valueNode.type === 'matrix') return numbers.map((n) => clampNumber(n, valueNode))
          return input
        }
        node.default = coerceOr(valueNode, fit(valueNode.default), valueNode.default)
        const current = controls.get(path)
        if (!coerce(valueNode, current).ok) {
          const result = coerce(valueNode, fit(current))
          if (result.ok) {
            write(valueNode, result.value)
            emit({ path, value: controls.get(path), last: true, source: 'set' })
          }
        }
      }
      emitSchema({ type: 'update', path, keys })
    },
    onSchemaChange(listener) {
      schemaListeners.add(listener)
      return () => schemaListeners.delete(listener)
    },
    refresh() {
      for (const [path, sync] of [...syncs]) pull(path, sync)
    },
    addFolder: (...args) => root.addFolder(...args),
    addButton: (...args) => root.addButton(...args),
    addSeparator: (...args) => root.addSeparator(...args),
    check(condition) {
      if (typeof condition !== 'function') return Boolean(condition)
      // A broken condition shows the control rather than breaking the panel.
      try { return Boolean(condition(values)) } catch (error) {
        console.error(`[pat-gui] ${id}: a hidden/disabled condition threw`, error)
        return false
      }
    },
  }
  const root = groupAt('')
  attachBound(nodes)
  return controls
}

/** The schema entry for a bound value: from `view` or `options`, else inferred from the value. */
function bindingEntry(input: unknown, options: Omit<BindingOptions, 'key' | 'before'>, path: string): Entry {
  const { view, options: choices, readonly, ...rest } = options
  const settings = rest as Record<string, unknown>
  const primitive = typeof input === 'number' || typeof input === 'string' || typeof input === 'boolean'
  try {
    if (readonly || view === 'graph') {
      if (!primitive) throw new Error('read-only bindings need a number, string, or boolean')
      return monitor(input, { ...settings, ...(view === 'graph' ? { graph: true } : {}) })
    }
    if (choices !== undefined) return value(view === 'radio' ? 'radio' : 'select', input, { ...settings, choices })
    switch (view) {
      case 'knob': return value('number', input, { ...settings, view: 'knob' })
      case 'toggle': return value('toggle', input, settings)
      case 'text': return value('text', input, settings)
      case 'color': return value('color', input, settings)
      case 'point': return vector(input as VectorValue, settings)
      case 'quat': return value('quat', copyShape(input), settings)
      case 'matrix': return value('matrix', copyShape(input), settings)
      case 'list': return value('list', copyShape(input), settings)
      case 'interval': return value('interval', [...(input as Vec2)], settings)
      case 'bezier': return value('bezier', [...(input as Vec4)], settings)
      case 'spring': return value('spring', { ...(input as SpringValue) }, settings)
      case 'ease': return value('ease', input, settings)
      case 'select': case 'radio': throw new Error(`view '${view}' needs options`)
    }
    if (typeof input === 'object' && input !== null && brandOf(input) === undefined) {
      const inferred = infer(input)
      return value(inferred.kind, inferred.value, settings)
    }
    if (primitive) {
      const inferred = infer(input)
      return value(inferred.kind, inferred.value, settings)
    }
    throw new Error(`cannot show ${JSON.stringify(input) ?? String(input)}`)
  } catch (error) {
    const message = (error as Error).message
    throw new Error(message.startsWith(path) ? message : `${path}: ${message}. Pass { view } to choose a control.`)
  }
}
/** `'Key light'` → `'keyLight'`. */
function camelKey(title: string, fallback: string) {
  const words = title.normalize('NFKD').replace(/[^\w\s-]/g, '').split(/[\s_-]+/).filter(Boolean)
  const key = words.map((word, i) => (i ? word[0]!.toUpperCase() + word.slice(1) : word[0]!.toLowerCase() + word.slice(1))).join('')
  return /^[a-z_$]/i.test(key) ? key : fallback
}
/** Compare a bound property with the store value: numbers by component, everything else by JSON shape. */
function sameValue(a: unknown, b: unknown) {
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return Object.is(a, b)
  const left = vectorToArray(a)
  const right = vectorToArray(b)
  if (left && right) return left.length === right.length && left.every((n, i) => Object.is(n, right[i]))
  try { return JSON.stringify(plain(a)) === JSON.stringify(plain(b)) } catch { return false }
}

// ---------------------------------------------------------------------------
// Color helpers

/** Normalize `#rgb`, `#rgba`, `#rrggbb`, or `#rrggbbaa` to lowercase long form. */
export function normalizeColor(input: string, alpha = false): string {
  let hex = input.trim().toLowerCase()
  if (/^#[0-9a-f]{3,4}$/.test(hex)) hex = '#' + [...hex.slice(1)].map((digit) => digit + digit).join('')
  if (/^#[0-9a-f]{6}$/.test(hex)) return alpha ? hex + 'ff' : hex
  if (/^#[0-9a-f]{8}$/.test(hex)) return alpha ? hex : hex.slice(0, 7)
  throw new Error('expected a hex color such as #3459df')
}
/** `#rrggbb[aa]` to `[r, g, b, a]` in 0..1, handy for shader uniforms. */
export function hexToRgb(hex: string): Vec4 {
  const value = normalizeColor(hex, true)
  return [1, 3, 5, 7].map((start) => Number.parseInt(value.slice(start, start + 2), 16) / 255) as Vec4
}

// ---------------------------------------------------------------------------
// Internals

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !ArrayBuffer.isView(value)
}
function brandOf(entry: unknown): string | undefined {
  return isRecord(entry) ? (entry as Record<symbol, string>)[BRAND] : undefined
}
export function humanize(key: string) {
  return key.replace(/[-_]+/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/^./, (letter) => letter.toUpperCase())
}

function normalize(schema: Schema, prefix: string): Node[] {
  const nodes: Node[] = []
  for (const [key, entry] of Object.entries(schema)) {
    if (!key || key.includes('.') || ['__proto__', 'prototype', 'constructor'].includes(key))
      throw new Error(`Invalid control key: ${key}`)
    const path = prefix + key
    const brand = brandOf(entry)
    if (brand === 'tabs') {
      const pages = (entry as TabsControl<Record<string, Schema>>).pages
      nodes.push({
        type: 'tabs', key, path,
        pages: Object.entries(pages).map(([pageKey, page]) => ({
          type: 'folder', key: pageKey, path: prefix + pageKey, title: humanize(pageKey), open: true,
          children: normalize(page, `${prefix}${pageKey}.`),
        })),
      })
    } else if (brand === 'folder' || (brand === undefined && isPlainObject(entry) && !isVectorObject(entry))) {
      const group = brand === 'folder' ? (entry as FolderControl<Schema>) : undefined
      nodes.push({
        type: 'folder', key, path,
        title: group?.options.title ?? humanize(key),
        open: group?.options.open ?? false,
        ...(group?.options.hidden === undefined ? {} : { hidden: group.options.hidden }),
        children: normalize(group ? group.children : (entry as Schema), `${path}.`),
      })
    } else if (brand === 'ui') {
      const control = entry as UIControl
      if (control.kind === 'separator') nodes.push({ type: 'separator', key, path, ...(control.options.label ? { label: control.options.label } : {}) })
      else nodes.push({
        ...base(key, path, control.options), type: control.kind,
        ...(control.kind === 'button' && control.options.onClick ? { onClick: control.options.onClick } : {}),
      } as ButtonNode | FpsNode)
    } else if (brand === 'monitor') {
      const control = entry as MonitorControl<number | string | boolean>
      const { graph = false, min = 0, max = 1, lines = 1, interval = 100 } = control.options
      nodes.push({ ...base(key, path, control.options), type: 'monitor', default: control.value, graph, min, max, lines, interval })
    } else if (brand === 'bound') {
      const bound = entry as BoundControl<unknown>
      const target = bound.target as Record<string, unknown>
      const [node] = normalize({ [key]: bindingEntry(target[bound.key], bound.options, path) } as Schema, prefix)
      boundNodes.set(node!, { target, key: bound.key })
      nodes.push(node!)
    } else {
      nodes.push(valueNode(key, path, brand === 'value' ? (entry as ValueControl<unknown>) : infer(entry)))
    }
  }
  return nodes
}

/**
 * The numeric components of any supported shape, or `undefined`:
 * arrays and Array subclasses, typed arrays, `{ elements }` matrices, plain `{ x, y, z, w }` objects
 * (exact keys), and class instances with numeric `x`, `y`, `z`, `w` properties or getters.
 */
export function vectorToArray(input: unknown): number[] | undefined {
  if (isArrayLike(input)) return Array.from(input as ArrayLike<number>)
  if (typeof input !== 'object' || input === null) return undefined
  const elements = (input as { elements?: unknown }).elements
  if (isArrayLike(elements)) return Array.from(elements as ArrayLike<number>)
  const record = input as Record<string, unknown>
  if (isPlainObject(input)) {
    const keys = Object.keys(input)
    const names = 'xyzw'.slice(0, keys.length)
    if (keys.length < 2 || keys.length > 4 || !keys.every((key) => names.includes(key))) return undefined
    return [...names].map((key) => record[key] as number)
  }
  const names = []
  for (const name of 'xyzw') {
    if (typeof record[name] !== 'number') break
    names.push(name)
  }
  return names.length >= 2 ? names.map((name) => record[name] as number) : undefined
}
/** Write numbers into an array-like, `{ elements }`, or `{ x, y, z, w }` target in place. Returns `false` if the shapes differ. */
export function assignNumbers(target: object, value: unknown): boolean {
  const numbers = vectorToArray(value)
  if (!numbers || !numbers.every((n) => typeof n === 'number')) return false
  const record = target as Record<string, unknown>
  const elements = isArrayLike(target) ? target : isArrayLike(record.elements) ? record.elements : undefined
  if (elements) {
    if ((elements as ArrayLike<number>).length !== numbers.length) return false
    numbers.forEach((n, i) => { (elements as unknown as number[])[i] = n })
    return true
  }
  const current = vectorToArray(target)
  if (!current || current.length !== numbers.length) return false
  numbers.forEach((n, i) => { record['xyzw'[i]!] = n })
  return true
}
function isArrayLike(value: unknown): value is ArrayLike<unknown> {
  return Array.isArray(value) || (ArrayBuffer.isView(value) && !(value instanceof DataView))
}
function isPlainArray(value: unknown): value is unknown[] {
  return Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype
}
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}
function isVectorObject(entry: unknown) {
  return typeof entry === 'object' && entry !== null && !isArrayLike(entry) && brandOf(entry) === undefined &&
    !isArrayLike((entry as { elements?: unknown }).elements) && (vectorToArray(entry)?.length ?? 0) >= 2
}
function isMatrixObject(entry: unknown) {
  const elements = (entry as { elements?: unknown } | null)?.elements
  return typeof entry === 'object' && entry !== null && isArrayLike(elements) && [9, 16].includes(elements.length)
}

function infer(entry: unknown): ValueControl<unknown> {
  if (typeof entry === 'boolean') return toggle(entry)
  if (typeof entry === 'number') return number(entry)
  if (typeof entry === 'string') return /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(entry)
    ? color(entry) // inferred colors are always #rrggbb; alpha is opt-in through color(v, { alpha: true })
    : text(entry)
  const numbers = vectorToArray(entry)
  if (isMatrixObject(entry)) return matrix(entry as MatrixValue)
  if (isArrayLike(entry)) {
    if (numbers && numbers.every((item) => typeof item === 'number')) {
      if (numbers.length >= 2 && numbers.length <= 4) return vector(entry as VectorValue, {})
      if (numbers.length === 9 || numbers.length === 16) return matrix(entry as MatrixValue)
    }
    if (isPlainArray(entry) && entry.length > 0 && entry.every((item) => Array.isArray(item) || isVectorObject(item)))
      return list(entry as ListInput)
  }
  if (isVectorObject(entry)) return vector(entry as Vec2Object, {})
  throw new Error(`Unsupported control value: ${JSON.stringify(entry)}`)
}

function base(key: string, path: string, options: CommonOptions & { unit?: string }): BaseNode {
  return {
    key, path, label: options.label ?? humanize(key),
    ...(options.hint === undefined ? {} : { hint: options.hint }),
    ...(options.unit ? { unit: options.unit } : {}),
    ...(options.hidden === undefined ? {} : { hidden: options.hidden }),
    ...(options.disabled === undefined ? {} : { disabled: options.disabled }),
  }
}

function inferStep(value: number) {
  const absolute = Math.abs(value)
  return absolute < 1 ? 0.01 : absolute < 10 ? 0.1 : 1
}
function axis(value: number, options: AxisOptions = {}, fallback: AxisOptions = {}, path = 'value'): Axis {
  const min = options.min ?? fallback.min ?? -Infinity
  const max = options.max ?? fallback.max ?? Infinity
  const finiteRange = Number.isFinite(min) && Number.isFinite(max)
  const step = options.step ?? fallback.step ?? (finiteRange ? inferStep((max - min) / 10) : inferStep(value))
  if (!(min < max) || !(step > 0) || value < min || value > max)
    throw new Error(`${path}: needs min < max, a positive step, and a default inside [min, max] (got ${value} in [${min}, ${max}], step ${step}).`)
  return { min, max, step }
}

function valueNode(key: string, path: string, control: ValueControl<unknown>): ValueNode {
  const options = control.options as ValueOptions
  const bound = isBound(control.value)
  // Engine objects and typed arrays are the live value; the node keeps a plain snapshot as its default.
  const common = { ...base(key, path, options), ...(bound ? { source: control.value as object } : {}) }
  const defaultValue = control.value
  const check = (node: ValueNode) => {
    const result = coerce(node, defaultValue)
    if (!result.ok) throw new Error(`${path}: invalid default, ${result.reason}`)
    return { ...node, default: result.value } as ValueNode
  }
  switch (control.kind) {
    case 'number':
      if (typeof defaultValue !== 'number' || !Number.isFinite(defaultValue)) throw new Error(`${path}: numbers need a finite default.`)
      if (options.view === 'knob' && !(Number.isFinite(options.min) && Number.isFinite(options.max)))
        throw new Error(`${path}: knobs need min and max.`)
      return check({
        ...common, type: 'number', default: defaultValue, knob: options.view === 'knob', ...axis(defaultValue, options, {}, path),
        ...(options.unit === undefined ? {} : { unit: options.unit }),
        ...(options.format === undefined ? {} : { format: options.format }),
        ...(options.parse === undefined ? {} : { parse: options.parse }),
      })
    case 'toggle':
      return check({ ...common, type: 'toggle', default: defaultValue as boolean })
    case 'text':
      return check({
        ...common, type: 'text', default: defaultValue as string,
        multiline: Boolean(options.multiline), rows: options.rows ?? 3,
        ...(options.placeholder === undefined ? {} : { placeholder: options.placeholder }),
      })
    case 'color':
      return check({ ...common, type: 'color', default: defaultValue as string, alpha: Boolean(options.alpha) })
    case 'select':
    case 'radio': {
      const choices = options.choices ?? []
      const pairs: [string, OptionValue][] = Array.isArray(choices)
        ? choices.map((choice) => [humanize(String(choice)), choice])
        : Object.entries(choices)
      return check({
        ...common, type: control.kind, default: defaultValue as OptionValue, choices: pairs,
        ...(options.columns === undefined ? {} : { columns: options.columns }),
      })
    }
    case 'quat':
      return check({ ...common, type: 'quat', default: defaultValue, shape: shapeOf(defaultValue) })
    case 'matrix': {
      const length = vectorToArray(defaultValue)?.length ?? 0
      const side = Math.sqrt(length)
      const rows = options.rowCount ?? (options.cols ? length / options.cols : side)
      const cols = options.cols ?? length / rows
      if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows * cols !== length || length === 0)
        throw new Error(`${path}: a matrix needs rows × cols values.`)
      return check({
        ...common, type: 'matrix', default: defaultValue, rows, cols, shape: shapeOf(defaultValue),
        columnMajor: options.columnMajor ?? true, open: Boolean(options.open), ...axis(0, { step: 0.01, ...options }, {}, path),
      })
    }
    case 'list': {
      const flat = defaultValue instanceof Float32Array || defaultValue instanceof Float64Array ||
        (Array.isArray(defaultValue) && defaultValue.every((item) => typeof item === 'number'))
      const first = flat ? undefined : (defaultValue as unknown[])[0]
      const layout = flat ? 'flat' : isRecord(first) ? 'objects' : 'nested'
      const dims = flat ? options.stride ?? 1 : vectorToArray(first)?.length ?? options.stride ?? 1
      if (!Number.isInteger(dims) || dims < 1) throw new Error(`${path}: lists need a positive stride.`)
      return check({
        ...common, type: 'list', default: defaultValue, layout, dims, shape: flat ? shapeOf(defaultValue) : 'array',
        open: Boolean(options.open), minItems: options.minItems ?? 0, maxItems: options.maxItems ?? Infinity, ...axis(0, { step: 0.01, ...options }, {}, path),
      })
    }
    case 'point': {
      const vector = vectorToArray(defaultValue)
      if (!vector || vector.length < 2 || !vector.every(Number.isFinite)) throw new Error(`${path}: vectors need 2 to 4 finite coordinates.`)
      const axisNames = ['x', 'y', 'z', 'w'] as const
      const axes = vector.map((coordinate, i) => axis(coordinate, options[axisNames[i]!], options, `${path}.${axisNames[i]}`))
      return check({ ...common, type: 'point', default: vector, axes, invertY: Boolean(options.invertY), shape: shapeOf(defaultValue) })
    }
    case 'interval': {
      const range = axis((defaultValue as Vec2)[0], options, {}, path)
      if (!Number.isFinite(range.min) || !Number.isFinite(range.max)) throw new Error(`${path}: intervals need min and max.`)
      return check({
        ...common, type: 'interval', default: defaultValue as Vec2, ...range,
        ...(options.unit === undefined ? {} : { unit: options.unit }),
      })
    }
    case 'bezier':
      return check({ ...common, type: 'bezier', default: defaultValue as Vec4 })
    case 'spring': {
      const given = options as SpringOptions
      const current = defaultValue as SpringValue
      return check({
        ...common, type: 'spring', default: current,
        stiffness: axis(current.stiffness, given.stiffness, springAxes.stiffness, `${path}.stiffness`),
        damping: axis(current.damping, given.damping, springAxes.damping, `${path}.damping`),
        mass: axis(current.mass, given.mass, springAxes.mass, `${path}.mass`),
      })
    }
    case 'ease':
      return check({ ...common, type: 'ease', default: defaultValue as string })
  }
}

function clampNumber(value: number, range: { min: number; max: number }) {
  return Math.min(range.max, Math.max(range.min, value))
}
function coerceOr(node: ValueNode, input: unknown, fallback: unknown) {
  const result = coerce(node, input)
  return result.ok ? result.value : fallback
}

type Coerced = { ok: true; value: unknown } | { ok: false; reason: string }
const fail = (reason: string): Coerced => ({ ok: false, reason })

function inRange(value: unknown, range: { min: number; max: number }): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= range.min && value <= range.max
}
function coerce(node: ValueNode, input: unknown): Coerced {
  switch (node.type) {
    case 'number':
      return inRange(input, node) ? { ok: true, value: input } : fail(`expected a number between ${node.min} and ${node.max}`)
    case 'toggle':
      return typeof input === 'boolean' ? { ok: true, value: input } : fail('expected a boolean')
    case 'text':
      return typeof input === 'string' ? { ok: true, value: input } : fail('expected a string')
    case 'color':
      if (typeof input !== 'string') return fail('expected a hex color')
      try { return { ok: true, value: normalizeColor(input, node.alpha) } } catch (error) { return fail((error as Error).message) }
    case 'select':
    case 'radio':
      return node.choices.some(([, choice]) => Object.is(choice, input)) ? { ok: true, value: input } : fail('unknown option')
    case 'point': {
      // Arrays and { x, y, z, w } objects are interchangeable; the value keeps the declared shape.
      const vector = vectorToArray(input)
      if (!vector || vector.length !== node.axes.length) return fail(`expected ${node.axes.length} coordinates`)
      if (!vector.every((coordinate, i) => inRange(coordinate, node.axes[i]!))) return fail('coordinate out of range')
      return { ok: true, value: toShape(vector, node.shape) }
    }
    case 'quat': {
      const q = vectorToArray(input)
      if (!q || q.length !== 4 || !q.every(Number.isFinite)) return fail('expected a quaternion [x, y, z, w]')
      const length = Math.hypot(...q)
      if (length === 0) return fail('expected a non-zero quaternion')
      return { ok: true, value: toShape(q.map((n) => n / length), node.shape) }
    }
    case 'matrix': {
      const m = vectorToArray(input)
      if (!m || m.length !== node.rows * node.cols) return fail(`expected ${node.rows * node.cols} values`)
      return m.every((n) => inRange(n, node)) ? { ok: true, value: toShape(m, node.shape) } : fail('value out of range')
    }
    case 'list': {
      const items = listItems(node, input)
      if (!items) return fail(`expected a list of ${node.dims === 1 ? 'numbers' : `${node.dims}D vectors`}`)
      if (items.length < node.minItems || items.length > node.maxItems) return fail(`expected ${node.minItems} to ${node.maxItems} items`)
      if (!items.every((item) => item.every((n) => inRange(n, node)))) return fail('value out of range')
      return { ok: true, value: fromItems(node, items) }
    }
    case 'interval':
      return Array.isArray(input) && input.length === 2 && inRange(input[0], node) && inRange(input[1], node) && input[0] <= input[1]
        ? { ok: true, value: [...input] }
        : fail(`expected [from, to] between ${node.min} and ${node.max}`)
    case 'bezier':
      return Array.isArray(input) && input.length === 4 && input.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
        input[0] >= 0 && input[0] <= 1 && input[2] >= 0 && input[2] <= 1
        ? { ok: true, value: [...input] }
        : fail('expected [x1, y1, x2, y2] with x in 0..1')
    case 'spring': {
      if (!isRecord(input)) return fail('expected { stiffness, damping, mass }')
      const fields = ['stiffness', 'damping', 'mass'] as const
      for (const field of fields)
        if (!inRange(input[field], node[field])) return fail(`${field} should be between ${node[field].min} and ${node[field].max}`)
      return { ok: true, value: { stiffness: input.stiffness, damping: input.damping, mass: input.mass } }
    }
    case 'ease': {
      const spec = typeof input === 'string' ? parseEase(input) : undefined
      if (!spec) return fail("expected a power, elastic, or back ease, such as 'power2.out' or 'elastic.out(1, 0.3)'")
      for (const field of ['power', 'outPower', 'amplitude', 'period', 'overshoot'] as const)
        if (!inRange(spec[field], easeAxes[field])) return fail(`${field} should be between ${easeAxes[field].min} and ${easeAxes[field].max}`)
      return { ok: true, value: formatEase(spec) }
    }
    case 'monitor':
      return typeof input === typeof node.default ? { ok: true, value: input } : fail(`expected a ${typeof node.default}`)
  }
}

export function isValueNode(node: Node): node is ValueNode {
  return ['number', 'toggle', 'text', 'color', 'select', 'radio', 'point', 'quat', 'matrix', 'list', 'interval', 'bezier', 'spring', 'ease', 'monitor'].includes(node.type)
}
function* valueNodes(nodes: readonly Node[]): Generator<ValueNode> {
  for (const node of nodes) {
    if (isValueNode(node)) yield node
    else if (node.type === 'folder') yield* valueNodes(node.children)
    else if (node.type === 'tabs') for (const page of node.pages) yield* valueNodes(page.children)
  }
}
function indexNodes(nodes: readonly Node[], index: Map<string, Node>) {
  for (const node of nodes) {
    if (node.type === 'separator') continue
    if (node.type === 'tabs') { indexNodes(node.pages, index); continue }
    if (index.has(node.path)) throw new Error(`Duplicate control path: ${node.path}`)
    index.set(node.path, node)
    if (node.type === 'folder') indexNodes(node.children, index)
  }
}
function defaultsOf(nodes: readonly Node[]): Record<string, unknown> {
  const output: Record<string, unknown> = {}
  for (const node of nodes) {
    if (isValueNode(node)) output[node.key] = 'source' in node && node.source ? node.source : structuredClone(node.default)
    else if (node.type === 'folder') output[node.key] = defaultsOf(node.children)
    else if (node.type === 'tabs') for (const page of node.pages) output[page.key] = defaultsOf(page.children)
  }
  return output
}
function serialize(nodes: readonly Node[], source: Record<string, unknown>): Record<string, unknown> {
  const output: Record<string, unknown> = {}
  for (const node of nodes) {
    if (isValueNode(node)) {
      if (node.type === 'monitor') continue
      const current = source[node.key]
      // Engine objects (getters, `elements`) export their components, not their private fields.
      const engine = (node.type === 'point' || node.type === 'quat' || node.type === 'matrix') &&
        typeof current === 'object' && current !== null && !isPlainObject(current) && !isArrayLike(current)
      output[node.key] = engine ? vectorToArray(current) : plain(current)
    } else if (node.type === 'folder') output[node.key] = serialize(node.children, source[node.key] as Record<string, unknown>)
    else if (node.type === 'tabs')
      for (const page of node.pages) output[page.key] = serialize(page.children, source[page.key] as Record<string, unknown>)
  }
  return output
}
// A JSON-safe deep copy: unwraps proxies (e.g. Vue reactive) and turns typed arrays into arrays.
function plain(value: unknown): unknown {
  if (value instanceof Float32Array || value instanceof Float64Array) return Array.from(value, (n) => Number(n.toPrecision(7)))
  if (Array.isArray(value)) return Array.from(value, plain)
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item)]))
  return value
}

// Plain `{ x, y }` objects keep their shape. Engine objects are written in place from arrays.
// `{ elements }` matrices are written through their elements, so they count as arrays.
function shapeOf(value: unknown): Shape {
  if (value instanceof Float32Array) return 'float32'
  if (value instanceof Float64Array) return 'float64'
  return isPlainObject(value) && !('elements' in value) ? 'object' : 'array'
}
function toShape(values: number[], shape: Shape): unknown {
  if (shape === 'float32') return Float32Array.from(values)
  if (shape === 'float64') return Float64Array.from(values)
  if (shape === 'object') return Object.fromEntries(values.map((n, i) => ['xyzw'[i]!, n]))
  return values
}
/** A list value as `[[…], …]` rows of `dims` numbers, whatever its layout, or `undefined` if it does not fit. */
export function listItems(node: Pick<ListNode, 'dims'>, input: unknown): number[][] | undefined {
  const flat = input instanceof Float32Array || input instanceof Float64Array ? Array.from(input)
    : Array.isArray(input) && input.every((item) => typeof item === 'number') ? (input as number[]) : undefined
  if (flat) {
    if (flat.length % node.dims !== 0) return undefined
    return Array.from({ length: flat.length / node.dims }, (_, i) => flat.slice(i * node.dims, (i + 1) * node.dims))
  }
  if (!Array.isArray(input)) return undefined
  const items = input.map(vectorToArray)
  return items.every((item) => item?.length === node.dims) ? (items as number[][]) : undefined
}
function fromItems(node: ListNode, items: number[][]): unknown {
  if (node.layout === 'flat') return toShape(items.flat(), node.shape)
  if (node.layout === 'objects') return items.map((item) => toShape(item, 'object'))
  return items.map((item) => [...item])
}

const toRadians = Math.PI / 180
/** Euler angles in radians (XYZ order, like Three.js) to a quaternion `[x, y, z, w]`. */
export function eulerToQuat([x, y, z]: readonly [number, number, number]): Vec4 {
  const [c1, c2, c3] = [Math.cos(x / 2), Math.cos(y / 2), Math.cos(z / 2)]
  const [s1, s2, s3] = [Math.sin(x / 2), Math.sin(y / 2), Math.sin(z / 2)]
  return [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 + s1 * s2 * c3,
    c1 * c2 * c3 - s1 * s2 * s3,
  ]
}
/** A quaternion `[x, y, z, w]` to Euler angles in radians (XYZ order). */
export function quatToEuler([x, y, z, w]: readonly [number, number, number, number]): Vec3 {
  const m11 = 1 - 2 * (y * y + z * z), m12 = 2 * (x * y - w * z), m13 = 2 * (x * z + w * y)
  const m22 = 1 - 2 * (x * x + z * z), m23 = 2 * (y * z - w * x)
  const m32 = 2 * (y * z + w * x), m33 = 1 - 2 * (x * x + y * y)
  const ey = Math.asin(Math.min(1, Math.max(-1, m13)))
  return Math.abs(m13) < 0.9999999
    ? [Math.atan2(-m23, m33), ey, Math.atan2(-m12, m11)]
    : [Math.atan2(m32, m22), ey, 0]
}
export const degrees = (radians: number) => radians / toRadians
export const radians = (degreesValue: number) => degreesValue * toRadians
