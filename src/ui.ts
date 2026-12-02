/**
 * pat-gui panel: a floating, Tweakpane-style editor for a `createControls` store.
 * Browser only. Styles are isolated in Shadow DOM, so the host page's CSS never leaks in or out.
 *
 * How it works:
 * - `renderNodes` builds DOM once from `controls.nodes`. Each control registers small "views".
 * - Views pull: every animation frame (only while the panel is visible and expanded), each view of a
 *   row on screen reads its value and updates the DOM if it changed. Direct writes to
 *   `controls.values` and monitors therefore show up without any notification. A view that throws
 *   is reported once and skipped.
 * - Cost scales with what is on screen, not with the schema: closed folders, hidden tab pages, and
 *   folded lists or matrices build their DOM on first open; an IntersectionObserver skips rows off
 *   screen; a panel edit only re-renders the views of its own path; long lists show 100 rows first.
 * - Edits go through `commit()` → `controls.set()`, so the store validates everything; invalid input
 *   shows a toast instead of throwing.
 * - `add`, `remove`, and `update` on the store re-render the rows (batched in a microtask, and deferred
 *   while a pointer is down in the panel or a text field has focus). Open folders, selected tabs,
 *   unfolded rows, and the scroll position survive the re-render; rows of removed controls stop updating.
 * - Springs and eases share `curveEditor`: relative drags on the curve, arrow keys, double-click reset,
 *   and a ▶ preview (one at a time across panels, via `stopPlayback`).
 * - Listeners of rows use a render AbortController (dropped on re-render); panel listeners use the panel
 *   one. `dispose()` removes the host, stops the frame loop, flushes a pending save, and unsubscribes.
 * - Layout: docked to a side (default) or floating. Dragging the header floats the panel; the header
 *   menu moves it to the other side or docks it back. Persisted with `persist`.
 *
 * Renderers are grouped by control (`renderNumber`, `renderColor`, …). Shared inputs (`numberField`,
 * `pill`, `knob`, `drag`, `trackPointer`) are below them; styles are at the end of the file.
 */

import {
  humanize,
  normalizeColor,
  vectorToArray,
  listItems,
  eulerToQuat,
  quatToEuler,
  degrees,
  radians,
  springAt,
  springDuration,
  easeAt,
  easeAxes,
  parseEase,
  formatEase,
  type Axis,
  type EaseNode,
  type EaseSpec,
  type BezierNode,
  type ChoiceNode,
  type ColorNode,
  type Condition,
  type Controls,
  type FolderNode,
  type IntervalNode,
  type ListNode,
  type MatrixNode,
  type QuatNode,
  type MonitorNode,
  type Node,
  type NumberNode,
  type PointNode,
  type Schema,
  type SchemaChange,
  type SpringNode,
  type SpringValue,
  type TabsNode,
  type TextNode,
} from './index.js'

export type PanelOptions = {
  /** Header title. Defaults to the humanized controls id. */
  title?: string
  /** Render inside this element instead of floating over the page. */
  container?: HTMLElement
  position?: 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left'
  /** Space kept between a floating panel and the window edges, e.g. `{ top: 64 }` under a fixed header. Default 12. */
  margin?: number | { top?: number; right?: number; bottom?: number; left?: number }
  /** Width in pixels. Default 280. */
  width?: number
  /** Start collapsed with `false`. */
  expanded?: boolean
  /** Start hidden with `false` (useful with `toggleKey`). */
  visible?: boolean
  /** Save values in localStorage and restore them on mount. A string sets the storage key. */
  persist?: boolean | string
  /** Key that shows and hides the panel, e.g. `'g'`. */
  toggleKey?: string
  theme?: 'auto' | 'light' | 'dark'
}

export type Panel = {
  readonly element: HTMLElement
  show(): void
  hide(): void
  toggle(): void
  /** Collapse or expand the panel body. */
  setExpanded(expanded: boolean): void
  setTheme(theme: 'auto' | 'light' | 'dark'): void
  dispose(): void
}

type RuntimeControls = {
  id: string
  values: Record<string, unknown>
  nodes: readonly Node[]
  get(path: string): unknown
  set(path: string, value: unknown, options?: { last?: boolean; source?: 'panel' | 'load' }): void
  reset(path?: string): void
  toJSON(path?: string): Record<string, unknown>
  load(data: string | object, path?: string): { applied: string[]; skipped: string[] }
  onChange(listener: (change: { last: boolean; source: string }) => void): () => void
  trigger(path: string): void
  refresh(): void
  check(condition: Condition | undefined): boolean
  onSchemaChange(listener: (change: SchemaChange) => void): () => void
}
/**
 * A small piece of UI that pulls its value every frame. `row` lets the panel skip rows that are off
 * screen or inside closed sections; `always` views (hidden/disabled conditions) run regardless.
 * `path` scopes invalidation after a panel edit.
 */
type View = { update(now: number): void; row?: Element | undefined; path?: string | undefined; always?: boolean }

/**
 * Mount a panel for a store. Load this entry lazily and only in development so production bundles
 * leave it out:
 *
 * @example
 * if (import.meta.env.DEV) {
 *   const { mountPanel } = await import('pat-gui/ui')
 *   const panel = mountPanel(scene, { persist: true, toggleKey: 'g' })
 *   // later: panel.dispose()
 * }
 */
export function mountPanel<S extends Schema>(typed: Controls<S>, options: PanelOptions = {}): Panel {
  const controls = typed as unknown as RuntimeControls
  const {
    title = humanize(controls.id.split(/[:/]/).at(-1) ?? controls.id),
    container,
    position = 'top-right',
    margin = 12,
    width = 280,
    expanded = true,
    visible = true,
    persist = false,
    toggleKey,
    theme = 'auto',
  } = options

  const abort = new AbortController()
  const { signal } = abort
  const views: View[] = []
  const cleanups: Array<() => void> = []
  let openedMenu: { element: HTMLElement; anchor: HTMLElement; keep: boolean } | undefined
  let importPath: string | undefined
  let flashTimer: ReturnType<typeof setTimeout> | undefined
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  // Panel edits per path: the views of that path re-render once, even if the value looks unchanged.
  const edits = new Map<string, number>()
  // Render context: rows and paths that new views belong to.
  let currentRow: Element | undefined
  let currentPath: string | undefined
  // Only rows on screen update. Closed folders and hidden pages have no box, so they never intersect.
  const visibleRows = new Set<Element>()
  // UI state that survives re-renders, by path.
  const openFolders = new Map<string, boolean>()
  const activeTabs = new Map<string, number>()
  const openFolds = new Map<string, boolean>()
  // Row listeners die with their rows: each re-render aborts the previous render signal.
  let renderAbort = new AbortController()
  let renderSignal = anySignal(signal, renderAbort.signal)
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) visibleRows.add(entry.target)
      else visibleRows.delete(entry.target)
    }
  }, { rootMargin: '120px' })

  // Host and shell ----------------------------------------------------------
  const host = document.createElement('div')
  host.dataset.patGui = controls.id
  const shadow = host.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent = styles
  shadow.append(style)

  const panel = h('div', 'panel')
  panel.dataset.theme = theme
  panel.setAttribute('role', 'region')
  panel.setAttribute('aria-label', title)

  const head = h('div', 'head')
  const headToggle = button('head-toggle', burger(), h('span', 'title', title))
  headToggle.setAttribute('aria-expanded', String(expanded))
  const headMenu = iconButton(dots(), `${title} options`)
  head.append(headToggle, headMenu)

  const body = h('div', 'body')
  body.hidden = !expanded
  const scroller = h('div', 'scroller')
  body.append(scroller)
  const status = h('div', 'status')
  status.setAttribute('role', 'status')
  status.setAttribute('aria-live', 'polite')
  const fileInput = document.createElement('input')
  fileInput.type = 'file'
  fileInput.accept = 'application/json,.json'
  fileInput.hidden = true
  panel.append(head, body, status, fileInput)
  shadow.append(panel)

  const [vertical, horizontal] = position.split('-') as ['top' | 'bottom', 'left' | 'right']
  const storageKey = typeof persist === 'string' ? persist : `pat-gui:${controls.id}`
  // Docked panels sit in a corner of their side; floating ones stay where they were dropped.
  const layout: { side: 'left' | 'right'; floating: boolean; x: number; y: number } = { side: horizontal, floating: false, x: 0, y: 0 }
  // The shell's target width, and the edge that stays put while it folds: a panel on the right half
  // of the window folds to the right, one on the left folds to the left.
  let shellWidth = expanded ? width : collapsedSize
  let foldRight = horizontal === 'right'
  const edges = typeof margin === 'number'
    ? { top: margin, right: margin, bottom: margin, left: margin }
    : { top: 12, right: 12, bottom: 12, left: 12, ...margin }
  if (container) {
    host.style.cssText = `display:block;width:100%;max-width:${expanded ? width : collapsedSize}px;transition:max-width ${shellMotion}`
    container.append(host)
  } else {
    if (persist) {
      // A saved layout applies only to the same `position` option, and only with valid fields.
      try {
        const saved = JSON.parse(localStorage.getItem(`${storageKey}:layout`) ?? '{}') as Record<string, unknown>
        if (saved.position === position) {
          if (saved.side === 'left' || saved.side === 'right') layout.side = saved.side
          if (typeof saved.floating === 'boolean') layout.floating = saved.floating
          if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) Object.assign(layout, { x: saved.x, y: saved.y })
        }
      } catch { /* Ignore unreadable layouts. */ }
    }
    const maxHeight = `calc(100vh - ${edges.top + edges.bottom}px)`
    host.style.cssText = `position:fixed;width:${expanded ? width : collapsedSize}px;max-width:calc(100vw - ${edges.left + edges.right}px);max-height:${maxHeight};z-index:2147483000;display:flex;transition:width ${shellMotion}`
    panel.style.maxHeight = maxHeight
    document.body.append(host)
    applyLayout()
  }

  let isVisible = visible
  let isExpanded = expanded
  host.hidden = !isVisible
  panel.classList.toggle('is-collapsed', !isExpanded)
  headMenu.tabIndex = isExpanded ? 0 : -1

  renderNodes(scroller, controls.nodes)

  // Header: click to collapse, drag to float and move -------------------------
  onPanel(headToggle, 'click', (event) => { if ((event as MouseEvent).detail === 0) setExpanded(!isExpanded) })
  onPanel(headMenu, 'click', () => openMenu(headMenu, undefined, title))
  onPanel(head, 'pointerdown', (event) => {
    const pointer = event as PointerEvent
    if (!pointer.isPrimary || pointer.button !== 0 || headMenu.contains(pointer.target as globalThis.Node)) return
    cancelAnimationFrame(glide)
    const start = { x: pointer.clientX, y: pointer.clientY }
    const rect = host.getBoundingClientRect()
    let moved = false
    // Recent pointer positions, to throw the panel with the speed it had when released.
    const trail: Array<{ x: number; y: number; t: number }> = []
    const move = (e: PointerEvent) => {
      if (container) return
      if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4) return
      moved = true
      head.classList.add('is-dragging')
      trail.push({ x: e.clientX, y: e.clientY, t: e.timeStamp })
      while (trail.length > 2 && e.timeStamp - trail[0]!.t > 80) trail.shift()
      Object.assign(layout, { floating: true, x: rect.left + e.clientX - start.x, y: rect.top + e.clientY - start.y })
      applyLayout()
    }
    trackPointer(head, pointer, move, (end) => {
      head.classList.remove('is-dragging')
      if (!moved) { if (end.type === 'pointerup') setExpanded(!isExpanded); return }
      const first = trail[0]
      const last = trail.at(-1)
      // No throw when the pointer rested before release.
      const span = first && last ? last.t - first.t : 0
      if (!first || !last || span <= 0 || end.timeStamp - last.t > 60) { saveLayout(); return }
      throwPanel(((last.x - first.x) / span) * 1000, ((last.y - first.y) / span) * 1000)
    })
  })
  if (!container) onPanel(window, 'resize', () => { if (layout.floating) applyLayout() })
  let glide = 0

  // Runtime add, remove, and update re-render the rows, once per microtask, but never under the
  // user's hands: while a pointer is down in the panel or a field is being typed in, the re-render
  // waits (a slider that adds rows keeps dragging). Rows of removed controls stop updating at once.
  let rebuildPending = false
  let pressed = false
  const removed = new Set<string>()
  // Typing defers; a focused select, checkbox, or button does not (a choice that adds rows shows them).
  const busy = () => {
    const active = shadow.activeElement
    return pressed || (active instanceof HTMLElement && scroller.contains(active) && active.matches('input:not([type=checkbox]):not([type=radio]), textarea'))
  }
  const flushRebuild = () => {
    if (!rebuildPending || signal.aborted || busy()) return
    rebuildPending = false
    rebuild()
  }
  cleanups.push(controls.onSchemaChange((change) => {
    if (change.type === 'remove') removed.add(change.path)
    // An explicit `open` from code wins over the folder state the user left.
    if (change.type === 'update' && change.keys?.includes('open')) openFolders.delete(change.path)
    rebuildPending = true
    queueMicrotask(flushRebuild)
  }))
  onPanel(panel, 'pointerdown', () => { pressed = true })
  const release = () => { pressed = false; queueMicrotask(flushRebuild) }
  onPanel(window, 'pointerup', release)
  onPanel(window, 'pointercancel', release)
  onPanel(window, 'blur', release) // released outside the window
  onPanel(scroller, 'focusout', () => queueMicrotask(flushRebuild))

  // Persistence ---------------------------------------------------------------
  if (persist) {
    try {
      const saved = localStorage.getItem(storageKey)
      if (saved) controls.load(saved)
    } catch { /* Ignore unreadable presets. */ }
    // Controls added after mounting (add, from in a later add) get their saved value too.
    cleanups.push(controls.onSchemaChange((change) => {
      if (change.type !== 'add') return
      try {
        let saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
        for (const part of change.path.split('.')) saved = isRecord(saved) && Object.hasOwn(saved, part) ? saved[part] : undefined
        if (saved === undefined) return
        // A value is set; a folder (set throws on groups) loads its saved subtree.
        try { controls.set(change.path, saved, { source: 'load' }) } catch {
          if (isRecord(saved)) controls.load(saved, change.path)
        }
      } catch { /* A saved value that no longer fits is ignored. */ }
    }))
    cleanups.push(controls.onChange(({ last, source }) => {
      // Values pulled from bound objects belong to your code, not to the user's settings.
      if (!last || source === 'refresh') return
      clearTimeout(saveTimer)
      saveTimer = setTimeout(saveValues, 200)
    }))
  }

  // Toggle key --------------------------------------------------------------
  if (toggleKey) {
    onPanel(window, 'keydown', (event) => {
      const key = event as KeyboardEvent
      if (key.defaultPrevented || key.repeat || key.isComposing || key.ctrlKey || key.metaKey || key.altKey) return
      if (key.key.toLowerCase() !== toggleKey.toLowerCase()) return
      const target = key.composedPath()[0]
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return
      key.preventDefault()
      setVisible(!isVisible)
    })
  }

  onPanel(scroller, 'scroll', () => closeMenu())
  // Close menus on outside clicks; read imported files.
  onPanel(document, 'pointerdown', (event) => {
    if (openedMenu && !event.composedPath().includes(openedMenu.element) && !event.composedPath().includes(openedMenu.anchor)) closeMenu()
  })
  onPanel(fileInput, 'change', async () => {
    const file = fileInput.files?.[0]
    if (!file) return
    if (file.size > 512_000) { flash('File is too large', true); return }
    const content = await file.text()
    if (!signal.aborted) applyPreset(content, importPath)
  })

  // Update loop: views pull their values, so direct mutations show up too. -
  let frame: number | undefined
  syncFrame()

  return {
    element: host,
    show: () => setVisible(true),
    hide: () => setVisible(false),
    toggle: () => setVisible(!isVisible),
    setExpanded,
    setTheme(next) { panel.dataset.theme = next },
    dispose() {
      cancelAnimationFrame(glide)
      abort.abort()
      observer.disconnect()
      syncFrame()
      clearTimeout(flashTimer)
      if (saveTimer !== undefined) saveValues()
      for (const cleanup of cleanups) cleanup()
      host.remove()
    },
  }

  function applyLayout(animate = false, keepFold = false) {
    const before = animate ? host.getBoundingClientRect() : undefined
    panel.classList.toggle('is-floating', layout.floating)
    // A panel folds toward the side of the window it sits on. While it is folding, the edge chosen
    // when it started stays the one that holds, so the shell never jumps mid-transition.
    if (!keepFold) foldRight = layout.floating ? layout.x + shellWidth / 2 > window.innerWidth / 2 : layout.side === 'right'
    if (layout.floating) {
      layout.x = clamp(layout.x, edges.left, Math.max(edges.left, window.innerWidth - shellWidth - edges.right))
      layout.y = clamp(layout.y, edges.top, Math.max(edges.top, window.innerHeight - 32))
      const right = `${window.innerWidth - layout.x - shellWidth}px`
      Object.assign(host.style, { left: foldRight ? 'auto' : `${layout.x}px`, top: `${layout.y}px`, right: foldRight ? right : 'auto', bottom: 'auto' })
    } else {
      Object.assign(host.style, { left: 'auto', right: 'auto', top: 'auto', bottom: 'auto' })
      host.style[layout.side] = `${edges[layout.side]}px`
      host.style[vertical] = `${edges[vertical]}px`
    }
    if (!before || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // FLIP: slide from the old place to the new one with a small overshoot.
    const after = host.getBoundingClientRect()
    host.animate(
      [{ transform: `translate(${before.left - after.left}px, ${before.top - after.top}px)` }, { transform: 'none' }],
      { duration: 420, easing: 'cubic-bezier(.3, 1.25, .5, 1)' },
    )
  }
  /**
   * Inertia after a throw: the panel keeps its speed (px/s), slows down with friction, and stops
   * against the window edges.
   */
  function throwPanel(vx: number, vy: number) {
    const limit = 2400
    const speed = Math.hypot(vx, vy)
    if (speed < 150 || matchMedia('(prefers-reduced-motion: reduce)').matches) { saveLayout(); return }
    if (speed > limit) { vx *= limit / speed; vy *= limit / speed }
    let time = performance.now()
    const step = (now: number) => {
      const dt = Math.min((now - time) / 1000, 1 / 30)
      time = now
      const friction = Math.exp(-dt * 7)
      vx *= friction
      vy *= friction
      const wanted = { x: layout.x + vx * dt, y: layout.y + vy * dt }
      Object.assign(layout, wanted)
      applyLayout()
      // An edge stops that axis.
      if (layout.x !== wanted.x) vx = 0
      if (layout.y !== wanted.y) vy = 0
      if (Math.hypot(vx, vy) < 12) { saveLayout(); return }
      glide = requestAnimationFrame(step)
    }
    glide = requestAnimationFrame(step)
  }
  function saveLayout() {
    if (!persist) return
    try { localStorage.setItem(`${storageKey}:layout`, JSON.stringify({ ...layout, position })) } catch { /* Storage full or blocked. */ }
  }
  function moveTo(side: 'left' | 'right') {
    layout.side = side
    if (layout.floating) layout.x = side === 'left' ? edges.left : window.innerWidth - host.offsetWidth - edges.right
    applyLayout(true)
    saveLayout()
  }
  function setFloating(floating: boolean) {
    const rect = host.getBoundingClientRect()
    Object.assign(layout, { floating, x: rect.left - (floating ? 24 * (layout.side === 'right' ? 1 : -1) : 0), y: rect.top + (floating ? 24 : 0) })
    applyLayout(true)
    saveLayout()
  }

  function isRemoved(path: string) {
    for (const gone of removed) if (path === gone || path.startsWith(`${gone}.`)) return true
    return false
  }

  /** Re-render every row from `controls.nodes`, keeping open folders, tabs, folds, and the scroll position. */
  function rebuild() {
    removed.clear()
    closeMenu()
    const top = scroller.scrollTop
    renderAbort.abort()
    renderAbort = new AbortController()
    renderSignal = anySignal(signal, renderAbort.signal)
    views.length = 0
    observer.disconnect()
    visibleRows.clear()
    panel.querySelectorAll('.popover').forEach((popover) => popover.remove())
    scroller.replaceChildren()
    renderNodes(scroller, controls.nodes)
    scroller.scrollTop = top
  }

  function setVisible(next: boolean) {
    isVisible = next
    host.hidden = !next
    if (!next) closeMenu()
    syncFrame()
  }
  function setExpanded(next: boolean) {
    if (!next) {
      if (body.contains(shadow.activeElement)) headToggle.focus({ preventScroll: true })
      if (openedMenu) closeMenu()
    }
    isExpanded = next
    body.hidden = !next
    panel.classList.toggle('is-collapsed', !next)
    headToggle.setAttribute('aria-expanded', String(next))
    // The square button has no room for the options button: it fades out and leaves the tab order.
    headMenu.tabIndex = next ? 0 : -1
    applyShellSize()
    syncFrame()
  }

  /**
   * Open, the shell is `width` wide; closed, a square button. The host's own transition animates it,
   * and it folds toward the side of the window it sits on: that edge keeps its place.
   */
  function applyShellSize() {
    const next = isExpanded ? width : collapsedSize
    if (layout.floating && foldRight) layout.x += shellWidth - next
    shellWidth = next
    if (container) { host.style.maxWidth = `${next}px`; return }
    host.style.width = `${next}px`
    applyLayout(false, true)
  }

  function syncFrame() {
    if (!isVisible || !isExpanded || signal.aborted) {
      if (frame !== undefined) cancelAnimationFrame(frame)
      frame = undefined
      return
    }
    if (frame === undefined) frame = requestAnimationFrame(updateViews)
  }

  // A view that throws is reported once and skipped, so the rest of the panel keeps updating.
  const failed = new WeakSet<View>()
  function updateViews(now: number) {
    frame = undefined
    // Bound objects (add(object, key)) first, so rows show what your code changed since the last frame.
    try { controls.refresh() } catch (error) { console.error(`[pat-gui] ${controls.id}: refreshing bindings failed`, error) }
    for (const view of views) {
      if (!view.always && view.row && !visibleRows.has(view.row)) continue
      if (removed.size && view.path && isRemoved(view.path)) continue
      try { view.update(now) } catch (error) {
        if (!failed.has(view)) console.error(`[pat-gui] ${controls.id}: a control failed to update`, error)
        failed.add(view)
      }
    }
    syncFrame()
  }

  function saveValues() {
    clearTimeout(saveTimer)
    saveTimer = undefined
    // Merge into what is saved, so values of controls that come and go (added later, removed for now) survive.
    try {
      const previous: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
      localStorage.setItem(storageKey, JSON.stringify(mergeSaved(previous, controls.toJSON())))
    } catch { /* Storage full or blocked. */ }
  }

  // Rendering -----------------------------------------------------------------
  function renderNodes(parent: HTMLElement, nodes: readonly Node[]) {
    for (const node of nodes) {
      switch (node.type) {
        case 'folder': parent.append(renderFolder(node)); break
        case 'tabs': parent.append(renderTabs(node)); break
        case 'separator': parent.append(node.label ? h('div', 'separator labeled', h('span', '', node.label)) : h('hr', 'separator')); break
        case 'button': {
          const item = row(node.label, node, true)
          const action = button('button', node.label)
          on(action, 'click', () => run(() => controls.trigger(node.path)))
          item.value.append(action)
          parent.append(item.root)
          break
        }
        case 'fps': parent.append(renderFps(node.label, node)); break
        case 'number': parent.append(renderNumber(node)); break
        case 'toggle': parent.append(renderToggle(node)); break
        case 'text': parent.append(renderText(node)); break
        case 'color': parent.append(renderColor(node)); break
        case 'select': parent.append(renderSelect(node)); break
        case 'radio': parent.append(renderRadio(node)); break
        case 'point': parent.append(renderPoint(node)); break
        case 'quat': parent.append(renderQuat(node)); break
        case 'matrix': parent.append(renderMatrix(node)); break
        case 'list': parent.append(renderList(node)); break
        case 'interval': parent.append(renderInterval(node)); break
        case 'bezier': parent.append(renderBezier(node)); break
        case 'spring': parent.append(renderSpring(node)); break
        case 'ease': parent.append(renderEase(node)); break
        case 'monitor': parent.append(renderMonitor(node)); break
      }
    }
  }

  function row(label: string, node: { path?: string; type?: string; hint?: string; hidden?: Condition; disabled?: Condition }, wide = false) {
    const root = h('div', 'item')
    currentRow = root
    currentPath = node.path
    // Assume visible until the observer reports otherwise, so a new row updates at once.
    visibleRows.add(root)
    observer.observe(root)
    const line = h('div', wide ? 'row wide' : 'row')
    const value = h('div', 'value')
    const text = h('div', 'label', label)
    if (!wide) {
      if (node.hint) text.title = node.hint
      line.append(text)
    }
    // Double-click a label to restore the default value.
    const resettable = node.path !== undefined && 'default' in node && node.type !== 'monitor'
    if (resettable) {
      on(text, 'dblclick', () => {
        run(() => controls.reset(node.path), `${label} reset`)
        root.classList.remove('is-reset')
        void root.offsetWidth
        root.classList.add('is-reset')
      })
    }
    line.append(value)
    root.append(line)
    if (node.hidden !== undefined || node.disabled !== undefined) {
      addView({
        update() {
          root.hidden = controls.check(node.hidden)
          const disabled = controls.check(node.disabled)
          root.classList.toggle('is-disabled', disabled)
          root.inert = disabled
        },
      }, true)
    }
    const expand = () => {
      const panelElement = h('div', 'expand')
      panelElement.hidden = true
      root.append(panelElement)
      return panelElement
    }
    /**
     * Fold a tall control: the label toggles it, and a one-line summary stands in while folded.
     * `build` creates the content on first open, so folded controls cost no DOM. `show` draws the
     * summary itself (e.g. a small curve); `summary` is then only its change key.
     */
    const fold = (initial: boolean, summary: () => string, build: () => void, show?: (element: HTMLElement, text: string) => void) => {
      let open = node.path === undefined ? initial : openFolds.get(node.path) ?? initial
      let built = false
      const toggle = button('label fold', chevron(), h('span', '', label))
      if (node.hint) toggle.title = node.hint
      text.replaceWith(toggle)
      const folded = button('summary mono')
      line.append(folded)
      const set = (next: boolean) => {
        open = next
        if (node.path !== undefined) openFolds.set(node.path, open)
        if (open && !built) {
          built = true
          const context = [currentRow, currentPath] as const
          currentRow = root
          currentPath = node.path
          build()
          ;[currentRow, currentPath] = context
        }
        value.hidden = !open
        folded.hidden = open
        toggle.setAttribute('aria-expanded', String(open))
        line.classList.toggle('is-folded', !open)
      }
      on(toggle, 'click', () => set(!open))
      on(folded, 'click', () => set(true))
      watch(summary, (textValue) => { if (show) show(folded, textValue as string); else folded.textContent = textValue as string })
      set(open)
    }
    /** Give the value the whole width, under the label (tall editors). */
    const full = () => line.classList.add('full')
    return { root, value, expand, fold, full }
  }

  function renderFolder(node: FolderNode) {
    const startOpen = openFolders.get(node.path) ?? node.open
    const root = h('div', startOpen ? 'folder is-open' : 'folder')
    const folderHead = h('div', 'folder-head')
    const toggle = button('folder-toggle', chevron(), h('span', '', node.title))
    toggle.setAttribute('aria-expanded', String(startOpen))
    const menu = iconButton(dots(), `${node.title} options`)
    folderHead.append(toggle, menu)
    const folderBody = h('div', 'folder-body')
    const inner = h('div', 'folder-inner')
    folderBody.append(inner)
    root.append(folderHead, folderBody)
    // Closed folders render their content on first open.
    let rendered = false
    const render = () => {
      if (rendered) return
      rendered = true
      renderNodes(inner, node.children)
    }
    on(toggle, 'click', () => {
      const open = root.classList.toggle('is-open')
      openFolders.set(node.path, open)
      toggle.setAttribute('aria-expanded', String(open))
      if (open) render()
    })
    on(menu, 'click', () => openMenu(menu, node.path, node.title))
    if (node.hidden !== undefined) addView({ update() { root.hidden = controls.check(node.hidden) }, row: undefined }, true)
    if (startOpen) render()
    return root
  }

  function renderTabs(node: TabsNode) {
    const root = h('div', 'tabs')
    const bar = h('div', 'tabbar')
    const list = h('div', 'tablist')
    list.setAttribute('role', 'tablist')
    const menu = iconButton(dots(), 'Tab options')
    bar.append(list, menu)
    root.append(bar)
    let active = -1
    const moveIndicator = indicator(list, () => tabs[active]?.tab)
    const tabs = node.pages.map((page, index) => {
      const tab = button('tab', page.title)
      tab.setAttribute('role', 'tab')
      const pageElement = h('div', 'tabpanel')
      pageElement.setAttribute('role', 'tabpanel')
      on(tab, 'click', () => select(index))
      on(tab, 'keydown', (event) => {
        const key = (event as KeyboardEvent).key
        const next = key === 'ArrowRight' ? index + 1 : key === 'ArrowLeft' ? index - 1 : undefined
        if (next === undefined) return
        const wrapped = (next + node.pages.length) % node.pages.length
        select(wrapped)
        tabs[wrapped]?.tab.focus()
      })
      list.append(tab)
      root.append(pageElement)
      return { tab, pageElement, rendered: false }
    })
    const select = (index: number) => {
      // Pages slide in from the side of the tab that was picked.
      if (active >= 0 && index !== active) root.dataset.direction = index > active ? 'next' : 'previous'
      active = index
      activeTabs.set(node.path, index)
      // Pages render on first selection.
      const page = tabs[index]
      if (page && !page.rendered) {
        page.rendered = true
        renderNodes(page.pageElement, node.pages[index]!.children)
      }
      tabs.forEach(({ tab, pageElement }, i) => {
        tab.setAttribute('aria-selected', String(i === index))
        tab.tabIndex = i === index ? 0 : -1
        pageElement.hidden = i !== index
      })
      moveIndicator()
    }
    on(menu, 'click', () => {
      const page = node.pages[active]
      if (page) openMenu(menu, page.path, page.title)
    })
    select(Math.min(activeTabs.get(node.path) ?? 0, node.pages.length - 1))
    return root
  }

  function renderNumber(node: NumberNode) {
    const { root, value } = row(node.label, node)
    const bounded = Number.isFinite(node.min) && Number.isFinite(node.max)
    const get = () => controls.get(node.path) as number
    const set = (next: number, last: boolean) => commit(node.path, next, last)
    const extra = { unit: node.unit, format: node.format, parse: node.parse }
    if (bounded && !node.knob) value.append(pill(node.label, node, get, set, extra))
    else {
      if (node.knob) value.append(knob(node.label, node, get, set))
      value.append(numberField(node.label, node, get, set, extra))
    }
    return root
  }

  function renderToggle(node: { path: string; label: string; hint?: string; hidden?: Condition; disabled?: Condition }) {
    const { root, value } = row(node.label, node)
    const toggle = h('label', 'switch')
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.setAttribute('role', 'switch')
    input.setAttribute('aria-label', node.label)
    on(input, 'change', () => commit(node.path, input.checked))
    toggle.append(input, h('span'))
    value.append(toggle)
    watch(() => controls.get(node.path), (checked) => { input.checked = checked as boolean })
    return root
  }

  function renderText(node: TextNode) {
    const { root, value } = row(node.label, node)
    const input = node.multiline ? document.createElement('textarea') : document.createElement('input')
    input.className = node.multiline ? 'field textarea' : 'field text'
    input.setAttribute('aria-label', node.label)
    input.spellcheck = false
    if (input instanceof HTMLTextAreaElement) input.rows = node.rows
    if (node.placeholder) input.placeholder = node.placeholder
    on(input, 'input', () => commit(node.path, input.value))
    const wrap = h('div', 'field-wrap')
    wrap.append(input)
    value.append(wrap)
    watch(() => controls.get(node.path), (text) => { if (shadow.activeElement !== input) input.value = text as string })
    return root
  }

  function renderSelect(node: ChoiceNode) {
    const { root, value } = row(node.label, node)
    const wrap = h('div', 'select-wrap')
    const select = document.createElement('select')
    select.className = 'select'
    select.setAttribute('aria-label', node.label)
    node.choices.forEach(([label], index) => {
      const option = document.createElement('option')
      option.value = String(index)
      option.textContent = label
      select.append(option)
    })
    on(select, 'change', () => {
      const choice = node.choices[Number(select.value)]
      if (choice) commit(node.path, choice[1])
    })
    wrap.append(select)
    value.append(wrap)
    watch(() => controls.get(node.path), (current) => {
      select.value = String(node.choices.findIndex(([, choice]) => Object.is(choice, current)))
    })
    return root
  }

  function renderRadio(node: ChoiceNode) {
    const { root, value } = row(node.label, node)
    const group = h('div', 'segmented')
    group.setAttribute('role', 'radiogroup')
    group.setAttribute('aria-label', node.label)
    group.style.setProperty('--columns', String(node.columns ?? Math.min(node.choices.length, 4)))
    const buttons = node.choices.map(([label, choice]) => {
      const option = button('segment', label)
      option.setAttribute('role', 'radio')
      option.title = label
      on(option, 'click', () => commit(node.path, choice))
      group.append(option)
      return option
    })
    value.append(group)
    const moveIndicator = indicator(group, () => buttons.find((option) => option.getAttribute('aria-checked') === 'true'))
    watch(() => controls.get(node.path), (current) => {
      node.choices.forEach(([, choice], i) => buttons[i]?.setAttribute('aria-checked', String(Object.is(choice, current))))
      moveIndicator()
    })
    return root
  }

  function renderColor(node: ColorNode) {
    const { root, value } = row(node.label, node)
    const swatch = button('swatch', h('span'))
    swatch.setAttribute('aria-label', `${node.label} picker`)
    swatch.setAttribute('aria-expanded', 'false')
    const wrap = h('div', 'field-wrap')
    const input = document.createElement('input')
    input.className = 'field text mono'
    input.spellcheck = false
    input.setAttribute('aria-label', `${node.label} hex`)
    wrap.append(input)
    value.append(swatch, wrap)

    // The picker floats over the panel as a popover.
    const picker = h('div', 'popover picker')
    picker.hidden = true
    picker.setAttribute('role', 'dialog')
    picker.setAttribute('aria-label', `${node.label} color`)
    panel.append(picker)
    const area = h('div', 'sv')
    const areaThumb = h('div', 'thumb')
    area.append(areaThumb)
    const hue = h('div', 'strip hue')
    const hueThumb = h('div', 'thumb')
    hue.append(hueThumb)
    picker.append(area, hue)
    const alpha = node.alpha ? h('div', 'strip alpha') : undefined
    const alphaThumb = h('div', 'thumb')
    if (alpha) { alpha.append(alphaThumb); picker.append(alpha) }

    let hsv = hexToHsv(controls.get(node.path) as string)
    let emitted = ''
    const emit = (last: boolean) => {
      emitted = hsvToHex(hsv, node.alpha)
      commit(node.path, emitted, last)
    }
    drag(area, (x, y, last) => { hsv = { ...hsv, s: x, v: 1 - y }; emit(last) })
    drag(hue, (x, _y, last) => { hsv = { ...hsv, h: x * 360 }; emit(last) })
    if (alpha) drag(alpha, (x, _y, last) => { hsv = { ...hsv, a: x }; emit(last) })
    on(swatch, 'click', () => togglePopover(picker, swatch))
    on(picker, 'keydown', (event) => { if ((event as KeyboardEvent).key === 'Escape') { closeMenu(); swatch.focus() } })
    on(input, 'change', () => {
      try { commit(node.path, normalizeColor(input.value, node.alpha)) } catch { flash('Enter a hex color such as #3459df', true) }
      input.value = controls.get(node.path) as string
    })
    on(input, 'keydown', (event) => { if ((event as KeyboardEvent).key === 'Enter') input.blur() })
    watch(() => controls.get(node.path), (current) => {
      const hex = current as string
      if (hex !== emitted) {
        const next = hexToHsv(hex)
        // Keep the hue when the color has no saturation or brightness.
        hsv = next.s === 0 || next.v === 0 ? { ...next, h: hsv.h } : next
        emitted = hex
      }
      if (shadow.activeElement !== input) input.value = hex
      swatch.style.setProperty('--color', hex)
      area.style.backgroundColor = `hsl(${hsv.h} 100% 50%)`
      place(areaThumb, hsv.s, 1 - hsv.v)
      place(hueThumb, hsv.h / 360, 0.5)
      if (alpha) {
        alpha.style.setProperty('--color', hex.slice(0, 7))
        place(alphaThumb, hsv.a, 0.5)
      }
    })
    return root
  }

  function renderPoint(node: PointNode) {
    const { root, value, expand } = row(node.label, node)
    const get = () => vectorToArray(controls.get(node.path)) ?? []
    const fields = h('div', 'vector')
    fields.style.setProperty('--dimensions', String(node.axes.length))
    node.axes.forEach((axis, index) => {
      const name = 'XYZW'[index]!
      fields.append(numberField(`${node.label} ${name}`, axis, () => get()[index]!, (next, last) => {
        const vector = [...get()]
        vector[index] = next
        commit(node.path, vector, last)
      }, { prefix: name, trim: true, unit: node.unit }))
    })
    if (node.axes.length === 2) {
      const toggle = iconButton(crosshair(), `${node.label} pad`)
      toggle.classList.add('pad-toggle')
      toggle.setAttribute('aria-expanded', 'false')
      value.append(toggle)
      const padPanel = expand()
      const pad = h('div', 'pad')
      const dot = h('div', 'thumb')
      const lineX = h('div', 'pad-line x')
      const lineY = h('div', 'pad-line y')
      pad.append(lineX, lineY, dot)
      padPanel.append(pad)
      let ranges = node.axes.map((axis) => axis as { min: number; max: number })
      const fitRanges = () => {
        ranges = node.axes.map((axis, i) => {
          if (Number.isFinite(axis.min) && Number.isFinite(axis.max)) return axis
          const extent = Math.max(1, Math.abs(get()[i]!) * 2)
          return { min: Math.max(axis.min, -extent), max: Math.min(axis.max, extent) }
        })
      }
      fitRanges()
      on(toggle, 'click', () => {
        fitRanges()
        padPanel.hidden = !padPanel.hidden
        toggle.setAttribute('aria-expanded', String(!padPanel.hidden))
      })
      drag(pad, (rx, ry, last) => {
        const [rangeX, rangeY] = ranges as [Axis, Axis]
        const [axisX, axisY] = node.axes as [Axis, Axis]
        const x = snap(rangeX.min + rx * (rangeX.max - rangeX.min), axisX)
        const yRatio = node.invertY ? 1 - ry : ry
        const y = snap(rangeY.min + yRatio * (rangeY.max - rangeY.min), axisY)
        commit(node.path, [x, y], last)
      })
      watch(() => get().join(), () => {
        const [x, y] = get() as [number, number]
        const [rangeX, rangeY] = ranges as [Axis, Axis]
        const rx = (x - rangeX.min) / (rangeX.max - rangeX.min)
        const ry = (y - rangeY.min) / (rangeY.max - rangeY.min)
        const top = node.invertY ? 1 - ry : ry
        place(dot, clamp(rx, 0, 1), clamp(top, 0, 1))
        lineX.style.top = `${clamp(top, 0, 1) * 100}%`
        lineY.style.left = `${clamp(rx, 0, 1) * 100}%`
      })
    }
    value.append(fields)
    return root
  }

  function renderQuat(node: QuatNode) {
    const { root, value } = row(node.label, node)
    const get = () => (vectorToArray(controls.get(node.path)) ?? [0, 0, 0, 1]) as [number, number, number, number]
    // Edit Euler angles (degrees, XYZ); keep them while the quaternion is ours to avoid gimbal jumps.
    let euler = quatToEuler(get()).map(degrees) as [number, number, number]
    let emitted = get().join()
    // Sync the angles before the fields read them. Compare with the last quaternion we produced
    // or saw, not with the last frame, so external changes always show.
    const sync = {
      update() {
        const key = get().join()
        if (key === emitted) return
        euler = quatToEuler(get()).map((angle) => Number(degrees(angle).toFixed(2))) as [number, number, number]
        emitted = key
      },
    }
    sync.update()
    addView(sync)
    const fields = h('div', 'vector')
    fields.style.setProperty('--dimensions', '3')
    const angleAxis: Axis = { min: -Infinity, max: Infinity, step: 1 }
    euler.forEach((_, index) => {
      const name = 'XYZ'[index]!
      fields.append(numberField(`${node.label} ${name} rotation`, angleAxis, () => euler[index]!, (next, last) => {
        euler = [...euler] as [number, number, number]
        euler[index] = next
        commit(node.path, eulerToQuat(euler.map(radians) as [number, number, number]), last)
        emitted = get().join()
      }, { prefix: name, unit: '°', trim: true }))
    })
    value.append(fields)
    return root
  }

  function renderMatrix(node: MatrixNode) {
    const { root, value, fold } = row(node.label, node)
    value.classList.add('stacked')
    const get = () => vectorToArray(controls.get(node.path)) ?? []
    const grid = h('div', 'vector matrix')
    grid.style.setProperty('--dimensions', String(node.cols))
    value.append(grid)
    fold(node.open, () => {
      const m = vectorToArray(controls.get(node.path)) ?? []
      const identity = node.rows === node.cols && m.every((n, i) => n === (i % (node.rows + 1) === 0 ? 1 : 0))
      return `${node.rows}×${node.cols}${identity ? ' · identity' : ''}`
    }, () => buildGrid())
    return root

    // Shown row by row; stored in the declared order.
    function buildGrid() {
      for (let r = 0; r < node.rows; r++) {
        for (let c = 0; c < node.cols; c++) {
          const index = node.columnMajor ? c * node.rows + r : r * node.cols + c
          grid.append(numberField(`${node.label} row ${r + 1} column ${c + 1}`, node, () => get()[index]!, (next, last) => {
            const values = get()
            values[index] = next
            commit(node.path, values, last)
          }, { trim: true }))
        }
      }
    }
  }

  function renderList(node: ListNode) {
    const { root, value, fold } = row(node.label, node)
    value.classList.add('stacked')
    const get = () => listItems(node, controls.get(node.path)) ?? []
    const rows = h('div', 'list')
    const add = button('button small', '+ Add')
    // Long lists show 100 rows at first; the rest render on request.
    let limit = 100
    const more = button('button small')
    on(more, 'click', () => { limit = Infinity; build(get().length) })
    value.append(rows, more, add)
    on(add, 'click', () => {
      const items = get()
      commit(node.path, [...items, [...(items.at(-1) ?? new Array(node.dims).fill(clamp(0, node.min, node.max)))]])
    })
    // Rows are rebuilt when the length changes; drop the views of the old rows.
    let owned: View[] = []
    const build = (count: number) => {
      // Rebuilds can run from the frame loop, so set this row's render context explicitly.
      const context = [currentRow, currentPath] as const
      currentRow = root
      currentPath = node.path
      for (const view of owned) views.splice(views.indexOf(view), 1)
      rows.replaceChildren()
      const start = views.length
      more.hidden = count <= limit
      more.textContent = `Show all ${count}`
      for (let index = 0; index < Math.min(count, limit); index++) {
        const line = h('div', 'list-row')
        const fields = h('div', 'vector')
        fields.style.setProperty('--dimensions', String(node.dims))
        for (let d = 0; d < node.dims; d++) {
          fields.append(numberField(`${node.label} item ${index + 1}${node.dims > 1 ? ` ${'xyzw'[d] ?? d + 1}` : ''}`, node, () => get()[index]?.[d] ?? 0, (next, last) => {
            const items = get()
            items[index]![d] = next
            commit(node.path, items, last)
          }, { trim: true, unit: node.unit, ...(node.dims > 1 && node.dims <= 4 ? { prefix: 'XYZW'[d]! } : {}) }))
        }
        const remove = iconButton(minus(), `Remove item ${index + 1}`)
        remove.removeAttribute('aria-haspopup')
        remove.removeAttribute('aria-expanded')
        on(remove, 'click', () => commit(node.path, get().filter((_, i) => i !== index)))
        line.append(h('span', 'list-index', String(index + 1)), fields, remove)
        rows.append(line)
      }
      owned = views.slice(start)
      ;[currentRow, currentPath] = context
    }
    fold(node.open, () => {
      const count = (listItems(node, controls.get(node.path)) ?? []).length
      return `${count} ${count === 1 ? 'item' : 'items'}`
    }, () => watch(() => get().length, (count) => {
      build(count as number)
      add.hidden = (count as number) >= node.maxItems
      rows.querySelectorAll<HTMLButtonElement>('.icon').forEach((remove) => { remove.disabled = (count as number) <= node.minItems })
    }))
    return root
  }

  function renderInterval(node: IntervalNode) {
    const { root, value } = row(node.label, node)
    value.classList.add('stacked')
    const get = () => controls.get(node.path) as [number, number]
    const track = h('div', 'slider range')
    const fill = h('div', 'slider-fill')
    const low = h('div', 'slider-thumb')
    const high = h('div', 'slider-thumb')
    track.append(fill, low, high)
    track.setAttribute('aria-hidden', 'true')
    let handle: 0 | 1 | 'both' = 0
    let grabOffset = 0
    drag(track, (ratio, _y, last, first) => {
      const span = node.max - node.min
      const at = node.min + ratio * span
      const [from, to] = get()
      if (first) {
        const inside = at > from && at < to && Math.abs(at - from) > span * 0.04 && Math.abs(at - to) > span * 0.04
        handle = inside ? 'both' : Math.abs(at - from) <= Math.abs(at - to) ? 0 : 1
        grabOffset = at - from
      }
      if (handle === 'both') {
        const width = to - from
        const start = snap(clamp(at - grabOffset, node.min, node.max - width), node)
        commit(node.path, [start, snap(start + width, node)], last)
      } else {
        const next = snap(at, node)
        commit(node.path, handle === 0 ? [Math.min(next, to), to] : [from, Math.max(next, from)], last)
      }
    })
    const fields = h('div', 'vector')
    fields.style.setProperty('--dimensions', '2')
    fields.append(
      numberField(`${node.label} from`, { ...node, max: Infinity }, () => get()[0], (next, last) => {
        const [, to] = get()
        commit(node.path, [Math.min(next, to), to], last)
      }, { unit: node.unit }),
      numberField(`${node.label} to`, { ...node, min: -Infinity }, () => get()[1], (next, last) => {
        const [from] = get()
        commit(node.path, [from, Math.max(next, from)], last)
      }, { unit: node.unit }),
    )
    value.append(track, fields)
    watch(() => get().join(), () => {
      const [from, to] = get()
      const a = (from - node.min) / (node.max - node.min)
      const b = (to - node.min) / (node.max - node.min)
      low.style.left = `${a * 100}%`
      high.style.left = `${b * 100}%`
      fill.style.left = `${a * 100}%`
      fill.style.width = `${(b - a) * 100}%`
    })
    return root
  }

  function renderBezier(node: BezierNode) {
    const { root, value, expand } = row(node.label, node)
    const get = () => controls.get(node.path) as [number, number, number, number]
    const preview = button('bezier-preview', svg('0 0 1 1', '<path class="curve"/>'))
    preview.setAttribute('aria-label', `${node.label} editor`)
    preview.setAttribute('aria-expanded', 'false')
    const wrap = h('div', 'field-wrap')
    const input = document.createElement('input')
    input.className = 'field text mono'
    input.spellcheck = false
    input.setAttribute('aria-label', `${node.label} values`)
    wrap.append(input)
    value.append(preview, wrap)

    const editorPanel = expand()
    const editor = h('div', 'bezier')
    editor.append(svg('0 0 100 100', '<rect class="frame" x="10" y="10" width="80" height="80"/><path class="guide a"/><path class="guide b"/><path class="curve"/>'))
    const handles = [h('div', 'thumb handle'), h('div', 'thumb handle')] as const
    editor.append(...handles)
    const easeTrack = h('div', 'ease-track')
    const easeDot = h('div', 'ease-dot')
    easeTrack.append(easeDot)
    editorPanel.append(editor, easeTrack)
    on(preview, 'click', () => {
      editorPanel.hidden = !editorPanel.hidden
      preview.setAttribute('aria-expanded', String(!editorPanel.hidden))
    })
    // The editor shows y from -0.125 to 1.125 so overshooting curves stay visible.
    let dragged: 0 | 1 = 0
    drag(editor, (rx, ry, last, first) => {
      const x = clamp((rx * 100 - 10) / 80, 0, 1)
      const y = Number(((90 - ry * 100) / 80).toFixed(2))
      const curve = [...get()] as [number, number, number, number]
      if (first) dragged = Math.hypot(x - curve[0], y - curve[1]) <= Math.hypot(x - curve[2], y - curve[3]) ? 0 : 1
      curve[dragged * 2] = Number(x.toFixed(2))
      curve[dragged * 2 + 1] = y
      commit(node.path, curve, last)
    })
    on(input, 'change', () => {
      const numbers = input.value.split(/[\s,]+/).filter(Boolean).map(Number)
      if (numbers.length === 4) commit(node.path, numbers)
      else flash('Enter four numbers: x1, y1, x2, y2', true)
      input.value = get().join(', ')
    })
    on(input, 'keydown', (event) => { if ((event as KeyboardEvent).key === 'Enter') input.blur() })
    watch(() => get().join(), () => {
      const [x1, y1, x2, y2] = get()
      if (shadow.activeElement !== input) input.value = `${x1}, ${y1}, ${x2}, ${y2}`
      preview.querySelector('.curve')!.setAttribute('d', `M0 1C${x1} ${1 - y1} ${x2} ${1 - y2} 1 0`)
      const px = (x: number) => 10 + x * 80
      const py = (y: number) => 90 - y * 80
      editor.querySelector('.curve')!.setAttribute('d', `M10 90C${px(x1)} ${py(y1)} ${px(x2)} ${py(y2)} 90 10`)
      editor.querySelector('.guide.a')!.setAttribute('d', `M10 90L${px(x1)} ${py(y1)}`)
      editor.querySelector('.guide.b')!.setAttribute('d', `M90 10L${px(x2)} ${py(y2)}`)
      place(handles[0], px(x1) / 100, py(y1) / 100)
      place(handles[1], px(x2) / 100, py(y2) / 100)
      easeDot.style.animationTimingFunction = `cubic-bezier(${x1}, ${y1}, ${x2}, ${y2})`
    })
    return root
  }

  /**
   * Spring: edited on its response curve (released from 0 towards 1). Drag the curve: left and right
   * for stiffness (log scale), up and down for damping (up is bouncier). Mass and exact values are in
   * the small fields. Folds to a small curve and its settle time.
   */
  function renderSpring(node: SpringNode) {
    const { root, value, fold, full } = row(node.label, node)
    full()
    const get = () => controls.get(node.path) as SpringValue
    // Settle time, cached per parameters: the fold summary is read every frame.
    let cachedKey = ''
    let cachedTime = 0
    const settle = (current: SpringValue) => {
      const key = `${current.stiffness},${current.damping},${current.mass}`
      if (key !== cachedKey) { cachedKey = key; cachedTime = springDuration(current) }
      return cachedTime
    }
    const key = () => { const current = get(); return `${current.stiffness},${current.damping},${current.mass}` }
    const curve = () => { const current = get(); return { at: (t: number) => springAt(current, t), duration: Math.max(settle(current), 0.25) } }
    fold(true, key, () => {
      const write = (next: Partial<SpringValue>, last: boolean) => {
        const current = get()
        const fit = (field: keyof SpringValue, input: number) => snap(clamp(input, node[field].min, node[field].max), node[field])
        commit(node.path, {
          stiffness: fit('stiffness', next.stiffness ?? current.stiffness),
          damping: fit('damping', next.damping ?? current.damping),
          mass: fit('mass', next.mass ?? current.mass),
        }, last)
      }
      const field = (name: 'stiffness' | 'damping' | 'mass', prefix: string) => {
        const element = numberField(`${node.label} ${name}`, node[name], () => get()[name], (next, last) => write({ [name]: next }, last), { prefix, trim: true })
        element.title = humanize(name)
        return element
      }
      const stiffness = field('stiffness', 'stiff')
      const damping = field('damping', 'damp')
      const mass = field('mass', 'mass')
      let base = get()
      const editor = curveEditor(value, node.label, {
        fields: [stiffness, damping, mass],
        axes: { x: stiffness, y: damping },
        legend: ['softer', 'stiffer', 'bouncier', 'calmer'],
        start: () => { base = { ...get() } },
        // 120px to the right doubles the stiffness; 60px up roughly halves the damping. Damping uses
        // a log scale offset by 0.5, so it moves smoothly from 0 and a press never jumps.
        drag: (dx, dy, last) => write({
          stiffness: base.stiffness * 2 ** (dx / 120),
          damping: (base.damping + 0.5) * 2 ** (dy / 60) - 0.5,
        }, last),
        step: (x, y, scale) => {
          const current = get()
          const factor = 1.1 ** scale
          if (x) write({ stiffness: current.stiffness * factor ** x }, true)
          else write({ damping: (current.damping + 0.5) * factor ** y - 0.5 }, true)
        },
        reset: () => run(() => controls.reset(node.path), `${node.label} reset`),
      })
      editor.watch(key, curve, () => `${curve().duration.toFixed(2)} s`)
    }, (element) => showCurve(element, curve(), get(), `${curve().duration.toFixed(2)} s`, (v) => `stiffness ${v.stiffness} · damping ${v.damping} · mass ${v.mass}`))
    return root
  }

  /**
   * Eases, edited on their curve; the value is the ease string. The menu picks the family and
   * direction. Power: drag up and down for strength; in inOut, left and right move the strength
   * between the start and the end. Elastic: up and down for amplitude, left and right for period.
   * Back: up and down for overshoot.
   */
  function renderEase(node: EaseNode) {
    const { root, value, fold, full } = row(node.label, node)
    full()
    const get = () => controls.get(node.path) as string
    const spec = () => parseEase(get())!
    const curve = () => { const current = spec(); return { at: (t: number) => easeAt(current, t), duration: 1 } }
    fold(true, get, () => {
      const write = (next: Partial<EaseSpec>, last: boolean) => {
        const merged = { ...spec(), ...next }
        for (const name of ['power', 'outPower', 'amplitude', 'period', 'overshoot'] as const)
          merged[name] = snap(clamp(merged[name], easeAxes[name].min, easeAxes[name].max), easeAxes[name])
        commit(node.path, formatEase(merged), last)
      }
      const kind = document.createElement('select')
      kind.className = 'curve-select mono'
      kind.setAttribute('aria-label', `${node.label} type`)
      for (const family of ['power', 'elastic', 'back'] as const) for (const direction of ['in', 'out', 'inOut'] as const) {
        const option = document.createElement('option')
        option.value = option.textContent = `${family}.${direction}`
        kind.append(option)
      }
      on(kind, 'change', () => {
        const [family, direction] = kind.value.split('.') as [EaseSpec['family'], EaseSpec['direction']]
        const current = spec()
        // From an uneven inOut, "out" keeps the end's strength; "in" keeps the start's.
        const power = current.direction === 'inOut' && direction === 'out' ? current.outPower : current.power
        write({ family, direction, power, outPower: direction === 'inOut' ? current.outPower : power }, true)
      })
      const field = (name: keyof typeof easeAxes, prefix: string) => {
        const element = numberField(`${node.label} ${name}`, easeAxes[name], () => spec()[name], (next, last) => write({ [name]: next }, last), { prefix, trim: true })
        element.title = humanize(name)
        return element
      }
      const power = field('power', 'power')
      const outPower = field('outPower', 'out')
      const amplitude = field('amplitude', 'amp')
      const period = field('period', 'period')
      const overshoot = field('overshoot', 'over')
      let base = spec()
      const editor = curveEditor(value, node.label, {
        fields: [kind, power, outPower, amplitude, period, overshoot],
        axes: {},
        legend: ['', '', '', ''],
        start: () => { base = spec() },
        drag: (dx, dy, last) => {
          if (base.family === 'elastic') write({ period: base.period * 2 ** (dx / 120), amplitude: base.amplitude * 2 ** (-dy / 80) }, last)
          else if (base.family === 'back') write({ overshoot: base.overshoot - dy / 30 }, last)
          else if (base.direction === 'inOut') {
            // Up and down: both halves; left and right: strength moves from the start to the end.
            const both = -dy / 40
            write({ power: base.power + both - dx / 60, outPower: base.outPower + both + dx / 60 }, last)
          } else write({ power: base.power - dy / 40 }, last)
        },
        step: (x, y, scale) => {
          const current = spec()
          const factor = 1.1 ** scale
          if (current.family === 'back') write({ overshoot: current.overshoot - y * 0.1 * scale }, true)
          else if (current.family === 'elastic') write(x ? { period: current.period * factor ** x } : { amplitude: current.amplitude * factor ** -y }, true)
          else if (current.direction === 'inOut' && x) write({ power: current.power - x * 0.1 * scale, outPower: current.outPower + x * 0.1 * scale }, true)
          else write({ power: current.power - y * 0.1 * scale, outPower: current.outPower - y * 0.1 * scale }, true)
        },
        reset: () => run(() => controls.reset(node.path), `${node.label} reset`),
      })
      editor.watch(get, curve, () => '', () => {
        const current = spec()
        kind.value = `${current.family}.${current.direction}`
        const isPower = current.family === 'power'
        const split = isPower && current.direction === 'inOut'
        power.hidden = !isPower
        power.querySelector('.prefix')!.textContent = split ? 'in' : 'power'
        outPower.hidden = !split
        amplitude.hidden = period.hidden = current.family !== 'elastic'
        overshoot.hidden = current.family !== 'back'
        if (current.family === 'elastic') editor.setAxes({ x: period, y: amplitude }, ['faster', 'slower', 'more', 'less'])
        else if (current.family === 'back') editor.setAxes({ y: overshoot }, ['', '', 'more', 'less'])
        else if (split) editor.setAxes({ x: outPower, y: power }, ['stronger in', 'stronger out', 'stronger', 'softer'])
        else editor.setAxes({ y: power }, ['', '', 'stronger', 'softer'])
      })
    }, (element) => showCurve(element, curve(), undefined, get()))
    return root
  }

  /** The folded summary of a curve: a small drawing of it, then a caption. */
  function showCurve(element: HTMLElement, { at, duration }: { at: (t: number) => number; duration: number }, value: SpringValue | undefined, caption: string, describe?: (value: SpringValue) => string) {
    const samples = Array.from({ length: 41 }, (_, i) => at((i / 40) * duration))
    const high = Math.max(1, ...samples) * 1.08
    const low = Math.min(0, ...samples)
    const points = samples.map((position, i) => `${i} ${(11 - ((position - low) / (high - low)) * 10).toFixed(2)}`).join('L')
    const spark = svg('0 0 40 12', `<path d="M${points}"/>`)
    spark.setAttribute('preserveAspectRatio', 'none')
    element.classList.add('curve-summary')
    if (value && describe) element.title = describe(value)
    element.replaceChildren(spark, h('span', '', caption))
  }

  /**
   * The curve editor behind springs and eases: the curve, small value fields on top, a ▶ button that
   * replays the motion (a ball rises in the lane on the right; one plays at a time), an axis legend on
   * hover, and relative dragging on the curve. The fields an axis drives light up while dragging.
   */
  function curveEditor(value: HTMLElement, label: string, options: {
    fields: HTMLElement[]
    axes: { x?: HTMLElement; y?: HTMLElement }
    legend: [left: string, right: string, up: string, down: string]
    start(): void
    drag(dx: number, dy: number, last: boolean): void
    /** Arrow keys: one of x or y is ±1; `scale` is 10 with Shift, 0.1 with Alt, else 1. */
    step(x: number, y: number, scale: number): void
    /** Double-click: back to the default. */
    reset(): void
  }) {
    const graph = h('div', 'curve')
    graph.tabIndex = 0
    graph.setAttribute('role', 'group')
    graph.setAttribute('aria-label', `${label}: drag the curve or use the arrow keys`)
    const plot = svg('0 0 100 40', '<path class="curve-target"/><path class="curve-line"/><line class="curve-head" y1="0" y2="40"/>')
    plot.setAttribute('preserveAspectRatio', 'none')
    const fields = h('div', 'curve-fields', ...options.fields)
    const play = button('curve-play', svg('0 0 12 12', '<path class="icon-play" d="M4 2.5v7l5.5-3.5z"/><path class="icon-pause" d="M3.25 2.5h2v7h-2zM6.75 2.5h2v7h-2z"/>'))
    play.setAttribute('aria-label', `Play ${label}`)
    play.setAttribute('aria-pressed', 'false')
    const ball = h('div', 'curve-ball')
    const caption = h('span', 'curve-caption')
    const legend = h('div', 'curve-legend', h('span'), h('span'))
    const area = h('div', 'curve-area', plot, legend, caption, ball)
    graph.append(fields, play, area)
    value.append(graph)
    let axes = options.axes
    /** What dragging drives: the fields that light up, and the legend shown on hover. */
    const setAxes = (next: { x?: HTMLElement; y?: HTMLElement }, words: [string, string, string, string]) => {
      axes = next
      const [toLeft, toRight, toUp, toDown] = words
      legend.children[0]!.textContent = next.x ? `← ${toLeft} · ${toRight} →` : ''
      legend.children[1]!.textContent = next.y ? `↑ ${toUp} · ${toDown} ↓` : ''
    }
    setAxes(options.axes, options.legend)

    // Drag anywhere but the fields and the button. Relative, so a click never jumps.
    on(graph, 'pointerdown', (event) => {
      const pointer = event as PointerEvent
      if (!pointer.isPrimary || pointer.button !== 0 || !area.contains(pointer.target as globalThis.Node)) return
      pointer.preventDefault()
      graph.focus({ preventScroll: true })
      const start = { x: pointer.clientX, y: pointer.clientY }
      options.start()
      let moved = false
      // The last scaled offset: the release commits exactly what was shown, Shift or Alt included.
      let offset = { x: 0, y: 0 }
      graph.classList.add('is-active')
      axes.x?.classList.add('is-driven')
      axes.y?.classList.add('is-driven')
      trackPointer(graph, pointer, (e) => {
        moved = true
        const speed = e.shiftKey ? 3 : e.altKey ? 0.25 : 1
        offset = { x: (e.clientX - start.x) * speed, y: (e.clientY - start.y) * speed }
        options.drag(offset.x, offset.y, false)
      }, () => {
        graph.classList.remove('is-active')
        axes.x?.classList.remove('is-driven')
        axes.y?.classList.remove('is-driven')
        if (moved) options.drag(offset.x, offset.y, true)
      })
    })
    // Double-click the curve to restore the default (the label folds, so it cannot reset here).
    on(area, 'dblclick', () => {
      options.reset()
      graph.classList.remove('is-reset')
      void graph.offsetWidth
      graph.classList.add('is-reset')
    })
    on(graph, 'keydown', (event) => {
      const key = event as KeyboardEvent
      if (key.target !== graph) return
      const moves: Record<string, [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
      const move = moves[key.key]
      if (!move || (move[0] && !axes.x)) return
      key.preventDefault()
      options.step(move[0], move[1], modifier(key))
    })

    // Playback: one curve plays at a time, in a loop, until paused.
    let playing = false
    let started = 0
    let at: (t: number) => number = () => 0
    let duration = 1
    let low = 0
    let high = 1
    const height = (position: number) => 38 - ((position - low) / (high - low)) * 34
    const stop = () => {
      playing = false
      graph.classList.remove('is-playing')
      play.setAttribute('aria-pressed', 'false')
      play.setAttribute('aria-label', `Play ${label}`)
      if (stopPlayback === stop) stopPlayback = undefined
    }
    on(play, 'click', () => {
      if (playing) { stop(); return }
      stopPlayback?.()
      stopPlayback = stop
      playing = true
      started = performance.now()
      graph.classList.add('is-playing')
      play.setAttribute('aria-pressed', 'true')
      play.setAttribute('aria-label', `Pause ${label}`)
    })
    renderSignal.addEventListener('abort', stop, { once: true })
    const head = plot.querySelector<SVGLineElement>('.curve-head')!
    addView({
      update(now) {
        if (!playing || value.hidden) return
        // Run for the duration, rest a moment, start again.
        const t = Math.min(((now - started) / 1000) % (duration + 0.6), duration)
        const x = String((t / duration) * 100)
        head.setAttribute('x1', x)
        head.setAttribute('x2', x)
        ball.style.left = `${(t / duration) * 100}%`
        ball.style.top = `${(height(at(t)) / 40) * 100}%`
      },
    })

    return {
      setAxes,
      /** Redraw when `key` changes. `after` syncs other parts (fields shown, selects). */
      watch(key: () => unknown, curve: () => { at: (t: number) => number; duration: number }, text: () => string, after?: () => void) {
        watch(key, () => {
          ;({ at, duration } = curve())
          const samples = Array.from({ length: 101 }, (_, i) => at((i / 100) * duration))
          low = Math.min(0, ...samples)
          high = Math.max(1, ...samples) * 1.06
          plot.querySelector('.curve-line')!.setAttribute('d', `M${samples.map((position, i) => `${i} ${height(position).toFixed(2)}`).join('L')}`)
          plot.querySelector('.curve-target')!.setAttribute('d', `M0 ${height(1).toFixed(2)}H100`)
          if (!playing) { ball.style.left = '0%'; ball.style.top = `${(height(0) / 40) * 100}%` }
          caption.textContent = text()
          started = performance.now()
          after?.()
        })
      },
    }
  }

  function renderMonitor(node: MonitorNode) {
    const { root, value } = row(node.label, node)
    const get = () => controls.get(node.path)
    if (node.graph && typeof node.default === 'number') {
      const graph = createGraph(node.min, node.max, node.unit)
      value.append(graph.element)
      let lastSample = -Infinity
      addView({
        update(now) {
          if (now - lastSample < node.interval) return
          lastSample = now
          graph.push(get() as number)
        },
      })
    } else if (node.lines > 1) {
      const log = h('pre', 'log')
      log.style.setProperty('--lines', String(node.lines))
      const lines: string[] = []
      let lastSample = -Infinity
      addView({
        update(now) {
          if (now - lastSample < node.interval) return
          lastSample = now
          const line = `${String(get())}${node.unit ? ` ${node.unit}` : ''}`
          if (line === lines.at(-1)) return
          lines.push(line)
          if (lines.length > node.lines) lines.shift()
          log.textContent = lines.join('\n')
          log.scrollTop = log.scrollHeight
        },
      })
      value.append(log)
    } else {
      const readout = h('output', 'readout')
      value.append(readout)
      let lastSample = -Infinity
      addView({
        update(now) {
          if (now - lastSample < node.interval) return
          lastSample = now
          const current = get()
          readout.textContent = `${typeof current === 'number' ? formatAuto(current) : String(current)}${node.unit ? ` ${node.unit}` : ''}`
        },
      })
    }
    return root
  }

  function renderFps(label: string, node: { hint?: string; hidden?: Condition; disabled?: Condition }) {
    const { root, value } = row(label, node)
    const graph = createGraph(0, 60, 'fps', true)
    value.append(graph.element)
    let frames = 0
    let since = performance.now()
    addView({
      update(now) {
        frames++
        if (now - since < 250) return
        graph.push(Math.round((frames * 1000) / (now - since)))
        frames = 0
        since = now
      },
    })
    return root
  }

  // Shared inputs -------------------------------------------------------------
  function numberField(
    label: string,
    axis: Axis,
    get: () => number,
    set: (value: number, last: boolean) => void,
    extra: { unit?: string | undefined; prefix?: string; trim?: boolean; format?: ((value: number) => string) | undefined; parse?: ((text: string) => number) | undefined } = {},
  ) {
    const wrap = h('div', 'field-wrap number')
    if (extra.prefix) wrap.append(h('span', 'prefix', extra.prefix))
    const input = document.createElement('input')
    input.className = 'field mono'
    input.inputMode = 'decimal'
    input.spellcheck = false
    input.setAttribute('aria-label', label)
    input.title = 'Drag to adjust · Shift ×10 · Alt ×0.1'
    wrap.append(input)
    if (extra.unit) wrap.append(h('span', 'unit', extra.unit))
    const display = (value: number) => extra.format ? extra.format(value) : extra.trim ? String(round(value, axis.step / 100)) : formatNumber(value, axis.step)

    // Drag the field to scrub; click without moving to type.
    on(input, 'pointerdown', (event) => {
      const pointer = event as PointerEvent
      if (!pointer.isPrimary || shadow.activeElement === input || pointer.button !== 0) return
      pointer.preventDefault()
      let previous = pointer.clientX
      let distance = 0
      let accumulated = get()
      const move = (e: PointerEvent) => {
        const delta = e.clientX - previous
        previous = e.clientX
        distance += Math.abs(delta)
        if (distance < 3) return
        wrap.classList.add('is-scrubbing')
        const step = axis.step * modifier(e)
        accumulated = clamp(accumulated + delta * step, axis.min, axis.max)
        set(round(accumulated, step), false)
      }
      trackPointer(input, pointer, move, (end) => {
        wrap.classList.remove('is-scrubbing')
        if (distance >= 3) set(get(), true)
        else if (end.type === 'pointerup') { input.focus(); input.select() }
      })
    })
    on(input, 'keydown', (event) => {
      const key = event as KeyboardEvent
      if (key.key === 'Enter') input.blur()
      else if (key.key === 'Escape') { input.value = display(get()); input.blur() }
      else if (key.key === 'ArrowUp' || key.key === 'ArrowDown') {
        key.preventDefault()
        const step = axis.step * modifier(key)
        const next = clamp(round(get() + (key.key === 'ArrowUp' ? step : -step), step), axis.min, axis.max)
        set(next, true)
        input.value = display(next)
        input.select()
      }
    })
    on(input, 'change', () => {
      const parsed = (extra.parse ?? parseNumber)(input.value)
      if (Number.isFinite(parsed)) set(clamp(parsed, axis.min, axis.max), true)
      input.value = display(get())
    })
    // Compare with the displayed text, so the field also catches up after it was edited.
    const view = {
      update() {
        if (shadow.activeElement === input) return
        const text = display(get())
        if (input.value !== text) input.value = text
      },
    }
    view.update()
    addView(view)
    return wrap
  }

  /**
   * A pill slider: the fill shows the value and the text sits inside. Drag anywhere to scrub
   * (relative, so a click never jumps), click to type. Past an end the pill stretches and
   * squeezes like rubber, then a damped spring brings it back.
   */
  function pill(
    label: string,
    axis: Axis,
    get: () => number,
    set: (value: number, last: boolean) => void,
    extra: { unit?: string | undefined; format?: ((value: number) => string) | undefined; parse?: ((text: string) => number) | undefined },
  ) {
    const root = h('div', 'pill')
    root.tabIndex = 0
    root.setAttribute('role', 'slider')
    root.setAttribute('aria-label', label)
    root.setAttribute('aria-valuemin', String(axis.min))
    root.setAttribute('aria-valuemax', String(axis.max))
    root.title = 'Drag to adjust · click to type · Shift ×10 · Alt ×0.1'
    const fill = h('div', 'pill-fill')
    const input = document.createElement('input')
    input.className = 'field mono pill-input'
    input.inputMode = 'decimal'
    input.spellcheck = false
    input.tabIndex = -1
    input.setAttribute('aria-label', label)
    // Text and unit sit in their own box, scaled back while the pill stretches so they never distort.
    const text = h('span', 'pill-text', input)
    const unit = extra.unit ? h('span', 'unit', extra.unit) : undefined
    if (unit) text.append(unit)
    root.append(fill, text)
    // The input is as wide as its text (monospace, so 1ch per character): editing highlights the
    // number only, and the handle can tell when it would sit under the text.
    const fit = () => { input.style.width = `${Math.max(input.value.length, 1) + 0.5}ch` }
    let measured = 0
    const avoidText = () => {
      measured = fill.offsetWidth
      if (measured === 0) return
      const handle = measured - 7
      const left = input.offsetLeft
      const right = unit ? unit.offsetLeft + unit.offsetWidth : left + input.offsetWidth
      root.classList.toggle('is-crowded', handle > left - 6 && handle < right + 6)
    }
    const range = axis.max - axis.min
    const display = (value: number) => (extra.format ? extra.format(value) : formatNumber(value, axis.step))

    // Rubber band: the stretch grows ever more slowly with the overshoot (like iOS scroll views),
    // up to 12px. The pill thins a little as it stretches; the text is scaled back to stay crisp.
    let stretch = 0
    let side = 1
    let spring = 0
    const deform = (amount: number) => {
      stretch = amount
      if (Math.abs(amount) < 0.05) { root.style.transform = ''; text.style.transform = ''; return }
      const k = amount / Math.max(root.clientWidth, 1)
      const sx = 1 + k
      const sy = clamp(1 - k * 0.8, 0.88, 1.08)
      root.style.transformOrigin = side > 0 ? 'left center' : 'right center'
      root.style.transform = `scale(${sx}, ${sy})`
      text.style.transformOrigin = side > 0 ? 'right center' : 'left center'
      text.style.transform = `scale(${1 / sx}, ${1 / sy})`
    }
    const release = () => {
      cancelAnimationFrame(spring)
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) { deform(0); return }
      let velocity = 0
      let time = performance.now()
      const step = (now: number) => {
        const dt = Math.min((now - time) / 1000, 1 / 30)
        time = now
        velocity += (-100 * stretch - 22 * velocity) * dt
        const next = stretch + velocity * dt
        if (Math.abs(next) < 0.05 && Math.abs(velocity) < 1) { deform(0); return }
        deform(next)
        spring = requestAnimationFrame(step)
      }
      spring = requestAnimationFrame(step)
    }
    const edit = () => {
      root.classList.add('is-editing')
      input.tabIndex = 0
      input.focus()
      input.select()
    }

    on(root, 'pointerdown', (event) => {
      const pointer = event as PointerEvent
      if (!pointer.isPrimary || pointer.button !== 0 || shadow.activeElement === input) return
      pointer.preventDefault()
      root.focus({ preventScroll: true })
      cancelAnimationFrame(spring)
      let previous = pointer.clientX
      let distance = 0
      let wanted = get()
      const move = (e: PointerEvent) => {
        const delta = e.clientX - previous
        previous = e.clientX
        distance += Math.abs(delta)
        if (distance < 3) return
        root.classList.add('is-active')
        wanted += (delta / Math.max(root.clientWidth, 1)) * range * modifier(e)
        const value = clamp(wanted, axis.min, axis.max)
        // Keep the overshoot within reach so moving back responds at once.
        wanted = clamp(wanted, axis.min - range * 0.5, axis.max + range * 0.5)
        set(snap(value, { ...axis, step: axis.step * (e.altKey ? 0.1 : 1) }), false)
        const overshoot = ((wanted - value) / range) * root.clientWidth
        if (overshoot !== 0) side = Math.sign(overshoot)
        deform(12 * (1 - 1 / ((Math.abs(overshoot) * 0.3) / 12 + 1)))
      }
      trackPointer(root, pointer, move, (end) => {
        root.classList.remove('is-active')
        if (distance >= 3) { set(get(), true); release() }
        else if (end.type === 'pointerup') edit()
      })
    })
    on(root, 'keydown', (event) => {
      const key = event as KeyboardEvent
      if (key.target !== root) return
      if (key.key === 'Enter') { key.preventDefault(); edit() }
      else arrowKeys(key, axis, get, set)
    })
    on(input, 'keydown', (event) => {
      const key = event as KeyboardEvent
      if (key.key === 'Enter') { input.blur(); root.focus() }
      else if (key.key === 'Escape') { input.value = display(get()); input.blur(); root.focus() }
      else if (key.key === 'ArrowUp' || key.key === 'ArrowDown') {
        key.preventDefault()
        const step = axis.step * modifier(key)
        set(clamp(round(get() + (key.key === 'ArrowUp' ? step : -step), step), axis.min, axis.max), true)
        input.value = display(get())
        input.select()
      }
    })
    on(input, 'change', () => {
      const parsed = (extra.parse ?? parseNumber)(input.value)
      if (Number.isFinite(parsed)) set(clamp(parsed, axis.min, axis.max), true)
      input.value = display(get())
    })
    on(input, 'input', fit)
    on(input, 'blur', () => { root.classList.remove('is-editing'); input.tabIndex = -1; fit(); avoidText() })
    let shown = Number.NaN
    const view = {
      update() {
        const current = get()
        let changed = false
        if (shadow.activeElement !== input) {
          const label = display(current)
          if (input.value !== label) { input.value = label; fit(); changed = true }
        }
        if (current !== shown) {
          shown = current
          fill.style.width = `${clamp((current - axis.min) / range, 0, 1) * 100}%`
          root.setAttribute('aria-valuenow', String(current))
          changed = true
        }
        // Measure only after a change, or once the row first has a size (e.g. a folder opened).
        if (changed || measured === 0) avoidText()
      },
    }
    view.update()
    addView(view)
    return root
  }

  /** Rotary knob: drag vertically (or horizontally), or use the arrow keys. */
  function knob(label: string, axis: Axis, get: () => number, set: (value: number, last: boolean) => void) {
    const dial = h('div', 'knob')
    dial.tabIndex = 0
    dial.setAttribute('role', 'slider')
    dial.setAttribute('aria-label', label)
    dial.setAttribute('aria-valuemin', String(axis.min))
    dial.setAttribute('aria-valuemax', String(axis.max))
    dial.title = 'Drag up or down · Shift ×10 · Alt ×0.1'
    const arc = 'M7.515 24.485A12 12 0 1 1 24.485 24.485'
    dial.append(svg('0 0 32 32', `<path class="knob-track" d="${arc}" pathLength="100"/><path class="knob-value" d="${arc}" pathLength="100"/><g class="knob-hand"><line x1="16" y1="16" x2="16" y2="8"/></g>`))
    const valueArc = dial.querySelector<SVGPathElement>('.knob-value')!
    const hand = dial.querySelector<SVGGElement>('.knob-hand')!
    on(dial, 'pointerdown', (event) => {
      const pointer = event as PointerEvent
      if (pointer.button !== 0) return
      pointer.preventDefault()
      dial.focus({ preventScroll: true })
      dial.setPointerCapture(pointer.pointerId)
      dial.classList.add('is-active')
      let previous = { x: pointer.clientX, y: pointer.clientY }
      let accumulated = get()
      let atLimit = accumulated <= axis.min || accumulated >= axis.max
      const move = (e: PointerEvent) => {
        // 160px of travel covers the whole range.
        const delta = (e.clientX - previous.x) - (e.clientY - previous.y)
        previous = { x: e.clientX, y: e.clientY }
        accumulated = clamp(accumulated + (delta / 160) * (axis.max - axis.min) * modifier(e), axis.min, axis.max)
        set(snap(accumulated, { ...axis, step: axis.step * (e.altKey ? 0.1 : 1) }), false)
        // Bump when an end is reached.
        const limit = accumulated <= axis.min || accumulated >= axis.max
        if (limit && !atLimit) {
          dial.classList.remove('is-limit')
          void dial.offsetWidth
          dial.classList.add('is-limit')
        }
        atLimit = limit
      }
      const up = () => {
        dial.removeEventListener('pointermove', move)
        dial.classList.remove('is-active')
        set(get(), true)
      }
      dial.addEventListener('pointermove', move, { signal })
      dial.addEventListener('pointerup', up, { signal, once: true })
      dial.addEventListener('pointercancel', up, { signal, once: true })
    })
    on(dial, 'keydown', (event) => arrowKeys(event as KeyboardEvent, axis, get, set))
    watch(get, (current) => {
      const ratio = clamp(((current as number) - axis.min) / (axis.max - axis.min), 0, 1)
      valueArc.style.strokeDasharray = `${ratio * 100} 100`
      hand.setAttribute('transform', `rotate(${-135 + ratio * 270} 16 16)`)
      dial.setAttribute('aria-valuenow', String(current))
    })
    return dial
  }

  /** Arrow keys step, Page keys step ×10, Home and End jump to the ends. Shift ×10 and Alt ×0.1. */
  function arrowKeys(key: KeyboardEvent, axis: Axis, get: () => number, set: (value: number, last: boolean) => void) {
    const step = axis.step * modifier(key)
    const moves: Record<string, number> = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: step * 10, PageDown: -step * 10 }
    const next = key.key === 'Home' ? axis.min : key.key === 'End' ? axis.max
      : key.key in moves ? clamp(round(get() + moves[key.key]!, step), axis.min, axis.max) : undefined
    if (next === undefined) return
    key.preventDefault()
    set(next, true)
  }


  function createGraph(min: number, max: number, suffix = '', grow = false) {
    const element = h('div', 'graph')
    const plot = svg('0 0 64 32', '<polyline class="line"/>')
    plot.setAttribute('preserveAspectRatio', 'none')
    const label = h('span', 'graph-value')
    element.append(plot, label)
    const line = plot.querySelector('polyline')!
    const samples: number[] = []
    let ceiling = max
    return {
      element,
      push(sample: number) {
        samples.push(sample)
        if (samples.length > 64) samples.shift()
        if (grow) ceiling = Math.max(max, ...samples) * 1.25
        const span = ceiling - min || 1
        line.setAttribute('points', samples.map((s, i) => `${i + 64 - samples.length},${31 - clamp((s - min) / span, 0, 1) * 30}`).join(' '))
        label.textContent = `${formatAuto(sample)}${suffix ? ` ${suffix}` : ''}`
      },
    }
  }

  /** Pointer drag on an element, reported as 0..1 ratios of its box. */
  function drag(target: HTMLElement, onMove: (x: number, y: number, last: boolean, first: boolean, rawX: number) => void) {
    target.style.touchAction = 'none'
    on(target, 'pointerdown', (event) => {
      const pointer = event as PointerEvent
      if (!pointer.isPrimary || pointer.button !== 0) return
      pointer.preventDefault()
      target.classList.add('is-active')
      if (target.tabIndex >= 0) target.focus({ preventScroll: true })
      const report = (e: PointerEvent, last: boolean, first = false) => {
        const rect = target.getBoundingClientRect()
        const rawX = (e.clientX - rect.left) / rect.width
        onMove(clamp(rawX, 0, 1), clamp((e.clientY - rect.top) / rect.height, 0, 1), last, first, rawX)
      }
      report(pointer, false, true)
      let latest = pointer
      trackPointer(target, pointer, (event) => {
        latest = event
        report(event, false)
      }, (end) => {
        target.classList.remove('is-active')
        report(end.type === 'pointerup' ? end : latest, true)
      })
    })
  }

  function trackPointer(
    target: HTMLElement,
    start: PointerEvent,
    move: (event: PointerEvent) => void,
    finish: (event: PointerEvent) => void,
  ) {
    const pointerId = start.pointerId
    const onMove = (event: PointerEvent) => {
      if (event.pointerId === pointerId) move(event)
    }
    const endEvents = ['pointerup', 'pointercancel', 'lostpointercapture'] as const
    const onEnd = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return
      target.removeEventListener('pointermove', onMove)
      for (const type of endEvents) target.removeEventListener(type, onEnd)
      finish(event)
    }
    target.setPointerCapture(pointerId)
    target.addEventListener('pointermove', onMove, { signal })
    for (const type of endEvents) target.addEventListener(type, onEnd, { signal })
  }

  /** Register a view in the current render context (row and path). */
  function addView<V extends View>(view: V, always = false): V {
    view.row ??= currentRow
    view.path ??= currentPath
    if (always) view.always = true
    views.push(view)
    return view
  }

  /** Re-render when a value changes, whoever changed it. A panel edit of the same path re-renders once. */
  function watch(read: () => unknown, render: (value: unknown) => void) {
    let previous: unknown = Symbol('unset')
    const path = currentPath
    let seen = path === undefined ? 0 : edits.get(path) ?? 0
    const view = addView({
      update() {
        const current = read()
        // Cheap change keys: numbers as-is, number arrays joined, other objects serialized.
        const key = current === null || typeof current !== 'object' ? current
          : Array.isArray(current) || ArrayBuffer.isView(current) ? Array.prototype.join.call(current) : JSON.stringify(current)
        const edited = path === undefined ? 0 : edits.get(path) ?? 0
        if (Object.is(key, previous) && seen === edited) return
        previous = key
        seen = edited
        render(current)
      },
    })
    view.update()
  }

  function commit(path: string, next: unknown, last = true) {
    // The DOM of this path may now show a value its watchers never saw; make them check again.
    edits.set(path, (edits.get(path) ?? 0) + 1)
    try {
      controls.set(path, next, { last, source: 'panel' })
    } catch (error) {
      flash(error instanceof Error ? error.message : 'Invalid value', true)
    }
  }

  // Menus, presets, and feedback --------------------------------------------
  function openMenu(anchor: HTMLElement, path: string | undefined, label: string) {
    if (openedMenu?.anchor === anchor) { closeMenu(); return }
    closeMenu()
    const menu = h('div', 'menu')
    menu.setAttribute('role', 'menu')
    menu.setAttribute('aria-label', `${label} options`)
    const item = (text: string, action: () => void | Promise<void>, danger = false) => {
      const entry = button(danger ? 'menu-item danger' : 'menu-item', text)
      entry.setAttribute('role', 'menuitem')
      entry.tabIndex = -1
      on(entry, 'click', () => { closeMenu(); anchor.focus(); void action() })
      menu.append(entry)
    }
    item('Copy JSON', async () => {
      try {
        await navigator.clipboard.writeText(JSON.stringify(controls.toJSON(path), null, 2))
        flash('Copied')
      } catch { flash('Clipboard unavailable', true) }
    })
    item('Paste JSON', async () => {
      try { applyPreset(await navigator.clipboard.readText(), path) } catch { flash('Clipboard unavailable', true) }
    })
    item('Export file…', () => exportFile(path))
    item('Import file…', () => importFile(path))
    if (path === undefined && !container) {
      menu.append(h('hr'))
      const other = layout.side === 'right' ? 'left' : 'right'
      item(`Move to the ${other}`, () => moveTo(other))
      item(layout.floating ? 'Dock to the side' : 'Float', () => setFloating(!layout.floating))
    }
    menu.append(h('hr'))
    item(path ? `Reset ${label}` : 'Reset all', () => run(() => controls.reset(path), path ? `${label} reset` : 'Defaults restored'), true)

    panel.append(menu)
    placePopover(menu, anchor, 'right')
    anchor.setAttribute('aria-expanded', 'true')
    openedMenu = { element: menu, anchor, keep: false }
    const items = Array.from(menu.querySelectorAll<HTMLElement>('.menu-item'))
    items[0]?.focus()
    on(menu, 'keydown', (event) => {
      const key = (event as KeyboardEvent).key
      const index = items.indexOf(shadow.activeElement as HTMLElement)
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        event.preventDefault()
        items[(index + (key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
      } else if (key === 'Escape') { closeMenu(); anchor.focus() }
    })
  }
  /** Close the open menu or popover. Popovers that keep their state are hidden, menus are removed. */
  function closeMenu() {
    if (!openedMenu) return
    openedMenu.anchor.setAttribute('aria-expanded', 'false')
    if (openedMenu.keep) openedMenu.element.hidden = true
    else openedMenu.element.remove()
    openedMenu = undefined
  }
  /** Position a floating element under its anchor, inside the panel; flip above when the viewport is too short. */
  function placePopover(element: HTMLElement, anchor: HTMLElement, align: 'left' | 'right') {
    const panelRect = panel.getBoundingClientRect()
    const anchorRect = anchor.getBoundingClientRect()
    element.style.top = `${anchorRect.bottom - panelRect.top + 6}px`
    if (align === 'right') element.style.right = `${panelRect.right - anchorRect.right}px`
    else element.style.left = `${Math.min(anchorRect.left - panelRect.left, panelRect.width - element.offsetWidth - 8)}px`
    if (element.getBoundingClientRect().bottom > window.innerHeight - 8)
      element.style.top = `${anchorRect.top - panelRect.top - element.offsetHeight - 6}px`
  }
  function togglePopover(element: HTMLElement, anchor: HTMLElement) {
    if (openedMenu?.element === element) { closeMenu(); return }
    closeMenu()
    element.hidden = false
    placePopover(element, anchor, 'left')
    anchor.setAttribute('aria-expanded', 'true')
    openedMenu = { element, anchor, keep: true }
  }

  function applyPreset(json: string, path?: string) {
    try {
      const { applied, skipped } = controls.load(json, path)
      flash(skipped.length ? `Loaded ${applied.length} · skipped ${skipped.length}` : `Loaded ${applied.length} values`, applied.length === 0)
    } catch {
      flash('Not a valid preset', true)
    }
  }
  function exportFile(path?: string) {
    const blob = new Blob([JSON.stringify(controls.toJSON(path), null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${[controls.id, path].filter(Boolean).join('-').replace(/[^\w-]+/g, '-')}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    flash('Exported')
  }
  function importFile(path?: string) {
    importPath = path
    fileInput.value = ''
    fileInput.click()
  }

  function run(action: () => void, message?: string) {
    try {
      action()
      if (message) flash(message)
    } catch (error) {
      flash(error instanceof Error ? error.message : 'Action failed', true)
    }
  }
  function flash(message: string, error = false) {
    status.textContent = message
    status.classList.toggle('is-error', error)
    status.classList.add('is-visible')
    clearTimeout(flashTimer)
    flashTimer = setTimeout(() => status.classList.remove('is-visible'), error ? 3200 : 1600)
  }

  /** Listen for the lifetime of the current rows (until the next re-render or dispose). */
  function on(target: EventTarget, type: string, listener: (event: Event) => void) {
    target.addEventListener(type, listener, { signal: renderSignal })
  }
  /** Listen for the lifetime of the panel. */
  function onPanel(target: EventTarget, type: string, listener: (event: Event) => void) {
    target.addEventListener(type, listener, { signal })
  }

  /**
   * A highlight that slides, with a small bounce, under the selected child of a tab bar or segmented
   * control. Returns the function that moves it; it also follows size changes.
   */
  function indicator(container: HTMLElement, selected: () => HTMLElement | undefined) {
    const element = h('div', 'indicator')
    container.prepend(element)
    const move = () => {
      const target = selected()
      if (!target || target.offsetWidth === 0) return
      element.style.transform = `translate(${target.offsetLeft}px, ${target.offsetTop}px)`
      element.style.width = `${target.offsetWidth}px`
      element.style.height = `${target.offsetHeight}px`
      // The first placement jumps; later ones animate.
      if (!element.classList.contains('is-placed')) requestAnimationFrame(() => element.classList.add('is-placed'))
    }
    const resize = new ResizeObserver(move)
    resize.observe(container)
    renderSignal.addEventListener('abort', () => resize.disconnect(), { once: true })
    return move
  }
}

/** Stops the spring preview that is playing, in any panel: only one plays at a time. */
let stopPlayback: (() => void) | undefined

/** A signal that aborts when either one does (AbortSignal.any where available). */
function anySignal(a: AbortSignal, b: AbortSignal): AbortSignal {
  if ('any' in AbortSignal) return (AbortSignal as unknown as { any(signals: AbortSignal[]): AbortSignal }).any([a, b])
  const controller = new AbortController()
  const abort = () => {
    controller.abort()
    a.removeEventListener('abort', abort)
    b.removeEventListener('abort', abort)
  }
  a.addEventListener('abort', abort)
  b.addEventListener('abort', abort)
  return controller.signal
}

// ---------------------------------------------------------------------------
// Helpers

function h(tag: string, className = '', ...children: Array<string | globalThis.Node>) {
  const element = document.createElement(tag)
  if (className) element.className = className
  element.append(...children)
  return element
}
function button(className: string, ...children: Array<string | globalThis.Node>) {
  const element = h('button', className, ...children) as HTMLButtonElement
  element.type = 'button'
  return element
}
function iconButton(icon: globalThis.Node, label: string) {
  const element = button('icon', icon)
  element.setAttribute('aria-label', label)
  element.setAttribute('aria-haspopup', 'true')
  element.setAttribute('aria-expanded', 'false')
  element.title = label
  return element
}
function svg(viewBox: string, content: string) {
  const template = document.createElement('template')
  template.innerHTML = `<svg viewBox="${viewBox}" aria-hidden="true" focusable="false">${content}</svg>`
  return template.content.firstElementChild as SVGSVGElement
}
const chevron = () => svg('0 0 10 10', '<path class="chevron" d="M2.5 3.75 5 6.25l2.5-2.5"/>')
/**
 * The panel's head icon: three identical bars. CSS folds them into a chevron while the panel is
 * open and stacks them into a burger while it is closed, so one icon covers both states.
 */
const burger = () => svg('0 0 10 10', '<path class="bar bar-1" d="M1.5 5h7"/><path class="bar bar-2" d="M1.5 5h7"/><path class="bar bar-3" d="M1.5 5h7"/>')
/** Closed, the panel is a square this big: the height of its header (`.head` in the styles). */
const collapsedSize = 34
/** How the shell snaps between the square button and the full panel: quick, then settled. */
const shellMotion = '.16s cubic-bezier(.33, .9, .3, 1)'
const dots = () => svg('0 0 16 16', '<circle cx="3.5" cy="8" r="1.25"/><circle cx="8" cy="8" r="1.25"/><circle cx="12.5" cy="8" r="1.25"/>')
const minus = () => svg('0 0 16 16', '<path d="M4 8h8" class="stroke"/>')
const crosshair = () => svg('0 0 16 16', '<path d="M8 2v12M2 8h12" class="stroke"/><circle cx="8" cy="8" r="2.5" class="stroke"/>')

function place(element: HTMLElement, x: number, y: number) {
  element.style.left = `${x * 100}%`
  element.style.top = `${y * 100}%`
}
function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}
function decimals(step: number) {
  return step >= 1 ? 0 : Math.min(8, Math.ceil(-Math.log10(step) - 1e-9))
}
function round(value: number, step: number) {
  return Number(value.toFixed(decimals(step)))
}
function snap(value: number, axis: Axis) {
  const base = Number.isFinite(axis.min) ? axis.min : 0
  return clamp(round(base + Math.round((value - base) / axis.step) * axis.step, axis.step), axis.min, axis.max)
}
function modifier(event: { shiftKey: boolean; altKey: boolean }) {
  return event.shiftKey ? 10 : event.altKey ? 0.1 : 1
}
function formatNumber(value: number, step: number) {
  let digits = decimals(step)
  while (digits < 8 && Number(value.toFixed(digits)) !== value) digits++
  return value.toFixed(digits)
}
/** The first number in typed text: '12px' → 12, '-0.5' → -0.5, '1e3' → 1000. NaN if there is none. */
function parseNumber(text: string) {
  const match = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i.exec(text)
  return match ? Number(match[0]) : Number.NaN
}
function formatAuto(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(Math.abs(value) < 10 ? 3 : 1)
}

type Hsv = { h: number; s: number; v: number; a: number }
function hexToHsv(hex: string): Hsv {
  const long = normalizeColor(hex, true)
  const [r, g, b, a] = [1, 3, 5, 7].map((i) => Number.parseInt(long.slice(i, i + 2), 16) / 255) as [number, number, number, number]
  const max = Math.max(r, g, b)
  const delta = max - Math.min(r, g, b)
  let hue = delta === 0 ? 0 : max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4
  hue *= 60
  if (hue < 0) hue += 360
  return { h: hue, s: max === 0 ? 0 : delta / max, v: max, a }
}
function hsvToHex({ h: hue, s, v, a }: Hsv, alpha: boolean) {
  const channel = (n: number) => {
    const k = (n + hue / 60) % 6
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1))
  }
  const hex = (x: number) => Math.round(clamp(x, 0, 1) * 255).toString(16).padStart(2, '0')
  return `#${hex(channel(5))}${hex(channel(3))}${hex(channel(1))}${alpha ? hex(a) : ''}`
}

const checker = 'repeating-conic-gradient(#d4d4d8 0% 25%, #fafafa 0% 50%) 0 0 / 8px 8px'

const styles = String.raw`
  :host { all: initial; }
  :host([hidden]) { display: none !important; }
  * { box-sizing: border-box; }
  button, input, select, textarea, output { all: unset; box-sizing: border-box; }
  button { cursor: pointer; }
  [hidden] { display: none !important; }
  svg { display: block; width: 100%; height: 100%; }

  .panel {
    --bg: rgb(255 255 255 / .94);
    --surface: #ffffff;
    --fg: #111113;
    --muted: #5f5f69;
    --faint: #8e8e98;
    --line: rgb(24 24 27 / .1);
    --input: rgb(24 24 27 / .065);
    --input-hover: rgb(24 24 27 / .1);
    --track: rgb(24 24 27 / .16);
    --accent: #111113;
    --pill: rgb(24 24 27 / .12);
    --pill-active: rgb(24 24 27 / .18);
    --knob: #ffffff;
    --focus: #2563eb;
    --danger: #dc2626;
    --shadow: 0 0 0 .5px rgb(0 0 0 / .04), 0 2px 4px rgb(0 0 0 / .04), 0 12px 32px rgb(0 0 0 / .1);
    color-scheme: light;
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    max-height: 100%;
    min-height: 0;
    color: var(--fg);
    background: var(--bg);
    -webkit-backdrop-filter: blur(20px) saturate(1.6);
    backdrop-filter: blur(20px) saturate(1.6);
    border: 1px solid var(--line);
    border-radius: 12px;
    box-shadow: var(--shadow);
    transition: border-radius ${shellMotion};
    font: 500 11px/1.4 Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif;
    letter-spacing: -.005em;
    -webkit-font-smoothing: antialiased;
  }
  .panel[data-theme='dark'] {
    --bg: rgb(20 20 23 / .92); --surface: #2a2a2e; --fg: #fafafa; --muted: #b4b4bd; --faint: #7c7c86;
    --line: rgb(255 255 255 / .09); --input: rgb(255 255 255 / .075); --input-hover: rgb(255 255 255 / .12);
    --track: rgb(255 255 255 / .18); --accent: #fafafa; --pill: rgb(255 255 255 / .16); --pill-active: rgb(255 255 255 / .22); --knob: #18181b; --focus: #60a5fa;
    --shadow: 0 0 0 .5px rgb(0 0 0 / .4), 0 12px 40px rgb(0 0 0 / .45);
    color-scheme: dark;
  }
  @media (prefers-color-scheme: dark) {
    .panel[data-theme='auto'] {
      --bg: rgb(20 20 23 / .92); --surface: #2a2a2e; --fg: #fafafa; --muted: #b4b4bd; --faint: #7c7c86;
      --line: rgb(255 255 255 / .09); --input: rgb(255 255 255 / .075); --input-hover: rgb(255 255 255 / .12);
      --track: rgb(255 255 255 / .18); --accent: #fafafa; --pill: rgb(255 255 255 / .16); --pill-active: rgb(255 255 255 / .22); --knob: #18181b; --focus: #60a5fa;
      --shadow: 0 0 0 .5px rgb(0 0 0 / .4), 0 12px 40px rgb(0 0 0 / .45);
      color-scheme: dark;
    }
  }
  :focus-visible { outline: 1.5px solid var(--focus); outline-offset: 1px; border-radius: 5px; }

  /* Header */
  .head { display: flex; align-items: center; gap: 2px; height: ${collapsedSize}px; padding: 0 5px 0 10px; flex: none; user-select: none; cursor: default; transition: padding ${shellMotion}; }
  .head.is-dragging { cursor: grabbing; }
  .head-toggle { flex: 1; display: flex; align-items: center; gap: 6px; height: 100%; min-width: 0; font-weight: 600; }
  .title { max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; transition: max-width ${shellMotion}, opacity .12s ease .06s; }
  .head-toggle svg, .folder-toggle svg { flex: none; width: 10px; height: 10px; color: var(--muted); transition: transform .2s cubic-bezier(.2, .8, .2, 1), color .2s, width ${shellMotion}, height ${shellMotion}; }
  .chevron { fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
  .folder:not(.is-open) > .folder-head svg:first-child { transform: rotate(-90deg); }
  .icon { flex: none; display: grid; place-items: center; width: 22px; height: 22px; border-radius: 6px; color: var(--muted); }
  .icon svg { width: 14px; height: 14px; fill: currentColor; }
  .icon .stroke { fill: none; stroke: currentColor; stroke-width: 1.3; }
  .icon:hover, .icon[aria-expanded='true'] { background: var(--input); color: var(--fg); }
  .head > .icon { transition: width ${shellMotion}, opacity .12s ease .06s; }

  /* Closed, the panel is a square button: the head fills it and everything but the icon folds away. */
  .panel.is-collapsed { height: ${collapsedSize}px; border-radius: 11px; }
  .is-collapsed .head { height: 100%; padding: 0; gap: 0; }
  .is-collapsed .head-toggle { justify-content: center; gap: 0; }
  /* The square is a button in its own right: a bigger icon, and it lights up under the pointer. */
  .is-collapsed .head-toggle svg { width: 14px; height: 14px; }
  .is-collapsed .head-toggle:hover svg { color: var(--fg); }
  .is-collapsed .title { max-width: 0; opacity: 0; transition: max-width ${shellMotion}, opacity .07s ease; }
  .is-collapsed .head > .icon { width: 0; opacity: 0; overflow: hidden; pointer-events: none; transition: width ${shellMotion}, opacity .07s ease; }
  /* The head icon: a chevron that unfolds into a burger. Each bar is the same line, placed by CSS. */
  .bar { fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; transform-box: view-box; transform-origin: 5px 5px; transition: transform .18s cubic-bezier(.3, 1.2, .5, 1), opacity .12s ease; }
  .bar-1 { transform: translate(-1.25px, 0) rotate(45deg) scaleX(.5); }
  .bar-2 { opacity: 0; transform: scaleX(.3); }
  .bar-3 { transform: translate(1.25px, 0) rotate(-45deg) scaleX(.5); }
  .is-collapsed .bar-1 { transform: translate(0, -2.6px); }
  .is-collapsed .bar-2 { opacity: 1; transform: none; transition-delay: 0s, .08s; }
  .is-collapsed .bar-3 { transform: translate(0, 2.6px); }

  /* Body */
  .body { display: grid; grid-template-rows: 1fr; min-height: 0; flex: 1 1 auto; }
  /* Opening: the controls fade in while the shell grows, instead of popping into a narrow box. */
  .body:not([hidden]) { animation: cc-unfold .16s ease; }
  @keyframes cc-unfold { from { opacity: 0; } }
  .scroller { min-height: 0; overflow: hidden auto; overscroll-behavior: contain; border-top: 1px solid var(--line); padding: 4px 0 6px; scrollbar-width: thin; scrollbar-color: var(--track) transparent; }

  /* Rows */
  .row { display: grid; grid-template-columns: minmax(0, 36%) minmax(0, 1fr); gap: 8px; align-items: center; min-height: 28px; padding: 2px 10px; }
  .row.wide { grid-template-columns: minmax(0, 1fr); }
  .row.full { row-gap: 3px; }
  .row.full > .value { grid-column: 1 / -1; }
  .label { color: var(--muted); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .label[title] { cursor: help; }
  .value { display: flex; align-items: center; gap: 4px; min-width: 0; }
  /* Pill slider */
  .pill { position: relative; display: flex; align-items: center; flex: 1; min-width: 0; height: 22px; border-radius: 11px; overflow: hidden; background: var(--input); cursor: ew-resize; touch-action: none; transition: background .12s; }
  .pill:hover, .pill.is-active { background: var(--input-hover); }
  .pill-fill { position: absolute; inset: 0 auto 0 0; border-radius: inherit; background: var(--pill); transition: background .12s; }
  .pill-fill::after { content: ''; position: absolute; top: 6px; bottom: 6px; right: 6px; width: 2px; border-radius: 1px; background: var(--fg); opacity: .35; transition: opacity .15s; }
  .pill.is-crowded .pill-fill::after { opacity: 0; }
  .pill.is-active .pill-fill { background: var(--pill-active); }
  .pill-text { position: relative; display: flex; align-items: center; justify-content: flex-end; gap: 3px; flex: 1; min-width: 0; height: 100%; padding: 0 11px 0 10px; }
  .pill .pill-input { position: relative; flex: none; min-width: 0; max-width: 100%; height: 18px; padding: 0 2px; border-radius: 4px; text-align: right; pointer-events: none; cursor: inherit; box-sizing: content-box; }
  .pill .unit { position: relative; padding: 0; }
  .pill.is-editing .pill-input { pointer-events: auto; cursor: text; background: var(--surface); box-shadow: 0 0 0 1px var(--focus); }
  .pill.is-editing .pill-fill { opacity: .5; }

  /* Foldable rows */
  .label.fold { display: flex; align-items: center; gap: 4px; color: var(--muted); }
  .label.fold svg { flex: none; width: 10px; height: 10px; transition: transform .2s cubic-bezier(.2, .8, .2, 1); }
  .label.fold:hover { color: var(--fg); }
  .row.is-folded .label.fold svg { transform: rotate(-90deg); }
  .row:has(.label.fold) { align-items: start; }
  .row:has(.label.fold) > .label.fold, .summary { min-height: 22px; }
  .summary { display: flex; align-items: center; padding: 0 7px; border-radius: 5px; color: var(--muted); }
  .summary:hover { background: var(--input); color: var(--fg); }
  .row:has(.stacked) > .label { align-self: start; padding-top: 3px; }
  .value.stacked { flex-direction: column; align-items: stretch; gap: 3px; padding-block: 2px; }
  .item.is-disabled { opacity: .38; }
  .label:not(.fold) { user-select: none; }
  .item.is-reset .value { animation: cc-reset .45s cubic-bezier(.3, 1.4, .5, 1); }
  @keyframes cc-reset { 30% { transform: scale(.97); opacity: .6; } }
  .expand { padding: 2px 10px 8px calc(36% + 4px); }

  /* Fields */
  .field-wrap { position: relative; display: flex; align-items: center; flex: 1; min-width: 0; height: 22px; border-radius: 5px; background: var(--input); transition: background .12s; }
  .field-wrap:hover, .field-wrap.is-scrubbing { background: var(--input-hover); }
  .field-wrap:focus-within { background: var(--input-hover); box-shadow: inset 0 0 0 1px var(--focus); }
  .field { flex: 1; min-width: 0; height: 100%; padding: 0 7px; color: var(--fg); cursor: text; }
  .field:focus-visible { outline: none; }
  .field::selection { background: color-mix(in srgb, var(--focus) 35%, transparent); }
  .number .field { cursor: ew-resize; }
  .number .field:focus { cursor: text; }
  .mono, .readout, .log, .graph-value { font: 500 10.5px/1 ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, monospace; font-variant-numeric: tabular-nums; letter-spacing: 0; }
  .prefix { padding-left: 6px; color: var(--faint); font: 600 9px/1 ui-monospace, monospace; pointer-events: none; }
  .prefix + .field { padding-left: 4px; }
  .unit { padding-right: 6px; color: var(--faint); pointer-events: none; }
  .field-wrap:has(.textarea) { height: auto; align-items: stretch; }
  .textarea { padding: 5px 7px; line-height: 1.45; resize: vertical; min-height: 44px; white-space: pre-wrap; }
  .vector { display: grid; grid-template-columns: repeat(var(--dimensions), minmax(0, 1fr)); gap: 3px; flex: 1; min-width: 0; }

  /* Slider */
  .slider { position: relative; flex: 1; min-width: 40px; height: 22px; cursor: pointer; }
  .slider::before { content: ''; position: absolute; inset: 50% 0 auto; height: 2px; margin-top: -1px; border-radius: 2px; background: var(--track); }
  .slider-fill { position: absolute; left: 0; top: 50%; height: 2px; margin-top: -1px; border-radius: 2px; background: var(--accent); }
  .slider-thumb { position: absolute; top: 50%; width: 10px; height: 10px; margin: -5px 0 0 -5px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 2.5px var(--surface); transition: transform .12s; }
  .slider:hover .slider-thumb, .slider.is-active .slider-thumb { transform: scale(1.25); }
  .slider:focus-visible { outline: none; }
  .slider:focus-visible .slider-thumb { outline: 1.5px solid var(--focus); outline-offset: 2px; }
  .slider.range { flex: none; width: 100%; height: 16px; cursor: grab; }
  .slider.range.is-active { cursor: grabbing; }

  /* Quaternion, matrix, list */
  .readout.small { height: 18px; line-height: 18px; font-size: 9.5px; background: transparent; padding: 0 2px; color: var(--faint); }
  .matrix { row-gap: 3px; }
  .list { display: flex; flex-direction: column; gap: 3px; }
  .list-row { display: flex; align-items: center; gap: 4px; }
  .list-index { flex: none; width: 12px; color: var(--faint); font: 500 9.5px/1 ui-monospace, monospace; text-align: right; }
  .list-row .icon { width: 18px; height: 18px; }
  .list-row .icon:disabled { opacity: .3; cursor: default; }
  .button.small { height: 20px; font-weight: 500; color: var(--muted); }
  .button.small:hover { color: var(--fg); }

  /* Knob */
  .knob { flex: none; width: 28px; height: 28px; margin: -3px 0; border-radius: 50%; cursor: ns-resize; }
  .knob svg { transition: transform .32s cubic-bezier(.3, 1.6, .5, 1); }
  .knob:hover svg { transform: scale(1.06); }
  .knob.is-active svg { transform: scale(1.12); }
  .knob-value { transition: stroke-width .2s; }
  .knob.is-active .knob-value { stroke-width: 3.2; }
  .knob.is-limit svg { animation: cc-limit .32s cubic-bezier(.3, 1.6, .5, 1); }
  @keyframes cc-limit { 35% { transform: scale(1.2); } }
  .knob-track, .knob-value { fill: none; stroke-width: 2.5; stroke-linecap: round; }
  .knob-track { stroke: var(--track); }
  .knob-value { stroke: var(--accent); }
  .knob-hand line { stroke: var(--fg); stroke-width: 2; stroke-linecap: round; }
  .knob:hover .knob-hand line, .knob.is-active .knob-hand line { stroke: var(--accent); }
  .knob:focus-visible { outline-offset: 0; border-radius: 50%; }

  /* Switch */
  .switch { position: relative; display: block; width: 26px; height: 16px; cursor: pointer; }
  .switch input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  .switch span { position: absolute; inset: 0; border-radius: 99px; background: var(--track); transition: background .2s; pointer-events: none; }
  .switch span::after { content: ''; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 99px; background: var(--surface); box-shadow: 0 1px 2px rgb(0 0 0 / .25); transition: transform .24s cubic-bezier(.2, 2.4, .4, 1), width .18s ease, background .2s; }
  .switch:active span::after { width: 15px; }
  .switch input:checked + span { background: var(--accent); }
  .switch input:checked + span::after { transform: translateX(10px); background: var(--knob); }
  .switch:active input:checked + span::after { transform: translateX(7px); }
  .switch input:focus-visible + span { outline: 1.5px solid var(--focus); outline-offset: 2px; }

  /* Select and radio */
  .select-wrap { position: relative; flex: 1; min-width: 0; }
  .select-wrap::after { content: ''; position: absolute; right: 8px; top: 50%; width: 4px; height: 4px; border: solid var(--muted); border-width: 0 1.3px 1.3px 0; transform: translateY(-75%) rotate(45deg); pointer-events: none; }
  .select { display: block; width: 100%; height: 22px; line-height: 22px; padding: 0 22px 0 7px; border-radius: 5px; background: var(--input); cursor: pointer; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .select:hover { background: var(--input-hover); }
  .segmented { position: relative; display: grid; grid-template-columns: repeat(var(--columns), minmax(0, 1fr)); gap: 2px; flex: 1; min-width: 0; padding: 2px; border-radius: 6px; background: var(--input); }
  .segment { position: relative; height: 18px; padding: 0 4px; border-radius: 4px; color: var(--muted); text-align: center; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; transition: color .15s; }
  .segment:hover, .segment[aria-checked='true'] { color: var(--fg); }
  .indicator { position: absolute; top: 0; left: 0; width: 0; border-radius: 4px; background: var(--surface); box-shadow: 0 0 0 .5px var(--line), 0 1px 3px rgb(0 0 0 / .14); pointer-events: none; }
  .indicator.is-placed { transition: transform .38s cubic-bezier(.3, 1.35, .5, 1), width .38s cubic-bezier(.3, 1.35, .5, 1), height .2s; }

  /* Button and separator */
  .button { display: flex; align-items: center; justify-content: center; width: 100%; height: 24px; border-radius: 6px; background: var(--input); font-weight: 600; transition: background .12s, transform .08s; }
  .button:hover { background: var(--input-hover); }
  .button:active { transform: scale(.985); }
  .separator { height: 0; margin: 5px 10px; border: 0; border-top: 1px solid var(--line); }
  .separator.labeled { display: flex; align-items: center; gap: 8px; height: auto; margin: 8px 10px 2px; border: 0; color: var(--faint); font-size: 10px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; }
  .separator.labeled::after { content: ''; flex: 1; border-top: 1px solid var(--line); }

  /* Color */
  .swatch { flex: none; position: relative; width: 22px; height: 22px; border-radius: 5px; overflow: hidden; background: ${checker}; }
  .swatch span { position: absolute; inset: 0; background: var(--color); box-shadow: inset 0 0 0 1px var(--line); border-radius: inherit; }
  .popover { position: absolute; z-index: 10; width: 216px; padding: 10px; border-radius: 10px; background: var(--surface); border: 1px solid var(--line); box-shadow: var(--shadow); animation: cc-pop .12s ease-out; }
  .popover .strip:last-child { margin-bottom: 2px; }
  .sv { position: relative; height: 140px; border-radius: 6px; cursor: crosshair; background-image: linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent); }
  .strip { position: relative; height: 10px; margin-top: 8px; border-radius: 99px; cursor: pointer; }
  .hue { background: linear-gradient(to right, #f00, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00); }
  .alpha { background: linear-gradient(to right, transparent, var(--color)), ${checker}; }
  .thumb { position: absolute; width: 12px; height: 12px; margin: -6px 0 0 -6px; border-radius: 50%; box-shadow: 0 0 0 2px #fff, 0 0 0 3px rgb(0 0 0 / .25), 0 2px 4px rgb(0 0 0 / .25); pointer-events: none; }

  /* Point pad */
  .pad-toggle { width: 22px; height: 22px; background: var(--input); border-radius: 5px; }
  .pad { position: relative; width: 100%; aspect-ratio: 1; border-radius: 6px; cursor: crosshair; background-color: var(--input); background-image: linear-gradient(var(--line) 1px, transparent 1px), linear-gradient(90deg, var(--line) 1px, transparent 1px); background-size: 25% 25%; background-position: -.5px -.5px; }
  .pad-line { position: absolute; background: var(--track); pointer-events: none; }
  .pad-line.x { left: 0; right: 0; height: 1px; }
  .pad-line.y { top: 0; bottom: 0; width: 1px; }
  .pad .thumb, .bezier .thumb { background: var(--accent); box-shadow: 0 0 0 2px var(--surface), 0 1px 3px rgb(0 0 0 / .3); }

  /* Bezier */
  .bezier-preview { flex: none; width: 22px; height: 22px; padding: 4px; border-radius: 5px; background: var(--input); }
  .bezier-preview .curve { fill: none; stroke: var(--fg); stroke-width: .12; stroke-linecap: round; }
  .bezier { position: relative; width: 100%; aspect-ratio: 1; border-radius: 6px; background: var(--input); cursor: pointer; }
  .bezier .frame { fill: none; stroke: var(--line); stroke-width: .6; }
  .bezier .guide { stroke: var(--faint); stroke-width: .6; }
  .bezier .curve { fill: none; stroke: var(--fg); stroke-width: 1.4; stroke-linecap: round; }
  .ease-track { position: relative; height: 6px; margin-top: 8px; border-radius: 99px; background: var(--input); }
  .ease-dot { position: absolute; top: 0; left: 0; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); animation: cc-ease 1.2s infinite alternate; }
  @keyframes cc-ease { to { left: calc(100% - 6px); } }

  /* Curve editor (spring, ease) */
  .curve { position: relative; flex: 1; min-width: 0; height: 84px; border-radius: 5px; background: var(--input); overflow: hidden; transition: background .12s; user-select: none; }
  .curve:hover, .curve.is-active { background: var(--input-hover); }
  .curve:focus-visible { outline-offset: 1px; }
  .curve.is-reset .curve-line { animation: cc-reset .45s cubic-bezier(.3, 1.4, .5, 1); }
  .curve-fields { position: absolute; top: 3px; left: 3px; right: 26px; display: flex; gap: 1px; overflow: hidden; }
  .curve-fields .field-wrap { flex: none; height: 17px; background: transparent; border-radius: 4px; transition: background .12s, color .12s; }
  .curve-fields .field-wrap:hover, .curve-fields .field-wrap.is-scrubbing, .curve-fields .field-wrap:focus-within { background: var(--surface); }
  .curve-fields .field-wrap.is-driven { background: var(--surface); box-shadow: inset 0 0 0 1px var(--faint); }
  .curve-fields .field-wrap.is-driven .prefix { color: var(--fg); }
  .curve-fields .field { flex: none; width: 5.5ch; padding: 0 4px 0 3px; font-size: 10px; }
  .curve-fields .prefix { padding-left: 4px; font-size: 9px; letter-spacing: .02em; }
  .curve-select { height: 17px; padding: 0 4px; border-radius: 4px; font-size: 10px; color: var(--fg); cursor: pointer; }
  .curve-select:hover { background: var(--surface); }
  .curve-play { position: absolute; top: 3px; right: 3px; display: grid; place-items: center; width: 19px; height: 17px; padding: 0; border-radius: 4px; color: var(--muted); }
  .curve-play:hover, .is-playing .curve-play { background: var(--surface); color: var(--fg); }
  .curve-play svg { display: block; width: 10px; height: 10px; fill: currentColor; }
  .curve-play .icon-pause, .is-playing .curve-play .icon-play { display: none; }
  .is-playing .curve-play .icon-pause { display: inline; }
  .curve-area { position: absolute; top: 24px; left: 0; right: 0; bottom: 0; cursor: move; touch-action: none; }
  .curve-area svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .curve-line { fill: none; stroke: var(--fg); stroke-width: 1.5; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
  .curve-target { stroke: var(--track); stroke-width: 1; stroke-dasharray: 3 3; vector-effect: non-scaling-stroke; }
  .curve-head { stroke: var(--faint); stroke-width: 1; opacity: 0; vector-effect: non-scaling-stroke; }
  .is-playing .curve-head { opacity: .6; }
  .curve-caption { position: absolute; right: 5px; bottom: 3px; color: var(--muted); font: 500 10px/1 ui-monospace, 'SF Mono', Menlo, monospace; pointer-events: none; }
  .curve-legend { position: absolute; left: 4px; bottom: 3px; display: flex; flex-direction: column; gap: 1px; padding: 2px 5px; border-radius: 4px; background: color-mix(in srgb, var(--surface) 80%, transparent); color: var(--muted); font-size: 9px; line-height: 1.15; opacity: 0; transition: opacity .15s; pointer-events: none; }
  .curve:hover .curve-legend, .curve:focus-visible .curve-legend, .curve.is-active .curve-legend { opacity: 1; }
  .curve-caption { transition: opacity .15s; }
  .curve:hover .curve-caption, .curve.is-active .curve-caption { opacity: 0; }
  /* The ball travels along the curve during playback. */
  .curve-ball { position: absolute; left: 0; top: 95%; width: 7px; height: 7px; transform: translate(-50%, -50%); border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 1.5px var(--surface); pointer-events: none; opacity: 0; transition: opacity .15s; }
  .is-playing .curve-ball { opacity: 1; }
  .curve-summary { gap: 6px; }
  .curve-summary svg { flex: none; width: 40px; height: 12px; }
  .curve-summary path { fill: none; stroke: currentColor; stroke-width: 1.2; stroke-linejoin: round; vector-effect: non-scaling-stroke; }

  /* Monitors */
  .readout { flex: 1; min-width: 0; height: 22px; padding: 0 7px; line-height: 22px; border-radius: 5px; background: var(--input); color: var(--muted); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .log { flex: 1; min-width: 0; margin: 0; height: calc(var(--lines) * 14px + 8px); padding: 4px 7px; line-height: 14px; border-radius: 5px; background: var(--input); color: var(--muted); overflow: auto; white-space: pre; }
  .graph { position: relative; flex: 1; min-width: 0; height: 40px; border-radius: 5px; background: var(--input); overflow: hidden; }
  .graph svg { position: absolute; inset: 16px 0 3px; width: 100%; height: auto; }
  .graph .line { fill: none; stroke: var(--fg); stroke-width: 1; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
  .graph-value { position: absolute; top: 4px; left: 7px; color: var(--muted); }

  /* Folders and tabs */
  .folder { border-top: 1px solid var(--line); }
  .scroller > .folder:first-child, .separator:not(.labeled) + .folder { border-top: 0; }
  .folder .folder { border-top: 0; }
  .folder-head { display: flex; align-items: center; gap: 2px; height: 30px; padding: 0 5px 0 10px; }
  .folder-toggle { flex: 1; display: flex; align-items: center; gap: 6px; height: 100%; min-width: 0; font-weight: 600; }
  .folder-head .icon { opacity: 0; transition: opacity .12s; }
  .folder-head:hover .icon, .folder-head .icon:focus-visible, .folder-head .icon[aria-expanded='true'] { opacity: 1; }
  .folder-body { display: grid; grid-template-rows: 0fr; transition: grid-template-rows .22s cubic-bezier(.2, .8, .2, 1); }
  .folder.is-open > .folder-body { grid-template-rows: 1fr; }
  .folder-inner { min-height: 0; overflow: hidden; }
  .folder.is-open > .folder-body > .folder-inner { padding-bottom: 4px; }
  .folder .folder .folder-inner { margin-left: 14px; border-left: 1px solid var(--line); }
  .folder .folder .folder-inner .row, .folder .folder .folder-inner .folder-head { padding-left: 8px; }
  .tabbar { display: flex; align-items: center; gap: 2px; padding: 6px 5px 4px 10px; }
  .tablist { position: relative; display: flex; flex: 1; gap: 2px; padding: 2px; border-radius: 7px; background: var(--input); }
  .tablist .indicator { border-radius: 5px; }
  .tab { position: relative; flex: 1; height: 20px; padding: 0 6px; border-radius: 5px; color: var(--muted); text-align: center; font-weight: 600; white-space: nowrap; transition: color .15s; }
  .tab:hover, .tab[aria-selected='true'] { color: var(--fg); }
  .tabs[data-direction='next'] > .tabpanel:not([hidden]) { animation: cc-tab-next .32s cubic-bezier(.2, .9, .3, 1); }
  .tabs[data-direction='previous'] > .tabpanel:not([hidden]) { animation: cc-tab-previous .32s cubic-bezier(.2, .9, .3, 1); }
  @keyframes cc-tab-next { from { opacity: 0; transform: translateX(6px); } }
  @keyframes cc-tab-previous { from { opacity: 0; transform: translateX(-6px); } }

  /* Menu and status */
  .menu { position: absolute; z-index: 10; min-width: 156px; padding: 4px; border-radius: 9px; background: var(--surface); border: 1px solid var(--line); box-shadow: var(--shadow); animation: cc-pop .12s ease-out; }
  .menu hr { height: 0; margin: 4px 2px; border: 0; border-top: 1px solid var(--line); }
  .menu-item { display: flex; align-items: center; width: 100%; height: 26px; padding: 0 8px; border-radius: 5px; }
  .menu-item:hover, .menu-item:focus-visible { background: var(--input); outline: none; }
  .menu-item.danger { color: var(--danger); }
  @keyframes cc-pop { from { opacity: 0; transform: translateY(-2px) scale(.98); } }
  .panel.is-floating { --shadow: 0 0 0 .5px rgb(0 0 0 / .06), 0 4px 10px rgb(0 0 0 / .08), 0 24px 56px rgb(0 0 0 / .18); }
  .status { position: absolute; left: 50%; bottom: 8px; max-width: calc(100% - 20px); padding: 5px 9px; border-radius: 7px; background: var(--fg); color: var(--surface); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: 0; transform: translate(-50%, 4px); transition: opacity .15s, transform .15s; pointer-events: none; }
  .status.is-visible { opacity: 1; transform: translate(-50%, 0); }
  .status.is-error { background: var(--danger); color: #fff; }

  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { transition: none !important; animation: none !important; }
  }
`

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
/** Deep-merge current values over saved ones; arrays and values are replaced. */
function mergeSaved(saved: unknown, current: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(saved)) return current
  const output: Record<string, unknown> = { ...saved }
  for (const [key, value] of Object.entries(current))
    output[key] = isRecord(value) && isRecord(saved[key]) ? mergeSaved(saved[key], value) : value
  return output
}
