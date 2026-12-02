import {
  bezier, button, createControls, folder, fps, interval, knob, list, mat4, monitor, number,
  quat, radio, select, separator, spring, springAt, springDuration, ease, easeAt, tabs, text, toggle, vec2, vec3,
} from '../dist/index.js'
import { mountPanel } from '../dist/ui.js'
import { sections } from './docs.js'

// Theme: light by default, remembered per browser.
const themeButton = document.querySelector('.theme')
const panels = []
let onThemeChange   // set once the playground panel exists
let theme = 'light'
try { theme = localStorage.getItem('pat-gui:theme') === 'dark' ? 'dark' : 'light' } catch { /* storage blocked */ }
const applyTheme = () => {
  document.documentElement.dataset.theme = theme
  for (const panel of panels) panel.setTheme(theme)
  onThemeChange?.()
}
themeButton.addEventListener('click', () => {
  theme = theme === 'dark' ? 'light' : 'dark'
  try { localStorage.setItem('pat-gui:theme', theme) } catch { /* storage blocked */ }
  applyTheme()
})

// Playground -------------------------------------------------------------------
const scene = createControls('demo-scene', {
  dark: toggle(false, { label: 'Dark panel' }),
  themeLine: separator(),
  shape: folder({
    accent: '#3459df',
    form: radio('soft', { Circle: 'circle', Soft: 'soft', Square: 'square' }),
    scale: number(1, { min: 0.5, max: 1.5 }),
    rotation: knob(18, { min: -180, max: 180, step: 1, unit: '°' }),
    labelLine: separator('Label'),
    caption: text('Playground'),
  }, { open: true }),
  motion: {
    enabled: true,
    duration: number(0.6, { min: 0.1, max: 2, step: 0.05, unit: 's', hidden: (v) => v.motion.preset === 'spring' }),
    preset: select('spring', { Spring: 'spring', 'GSAP ease': 'ease', Bézier: 'custom', Linear: 'linear' }, { hint: 'Which curve drives the motion' }),
    bounce: spring({ stiffness: 220, damping: 14 }, { hidden: (v) => v.motion.preset !== 'spring' }),
    pop: ease('power.inOut(1, 3)', { hidden: (v) => v.motion.preset !== 'ease' }),
    easing: bezier([0.2, 0.8, 0.2, 1], { hidden: (v) => v.motion.preset !== 'custom' }),
  },
  pages: tabs({
    space: {
      position: vec2([0, 0], { min: -100, max: 100, step: 1, unit: 'px' }),
      direction: vec3({ x: 0, y: 1, z: 0 }, { min: -1, max: 1 }),
    },
    transform: {
      rotation3d: quat(),
      path: list([[-80, 40], [0, -60], [80, 40]], { min: -150, max: 150, step: 1, maxItems: 8, unit: 'px' }),
      model: mat4(),
    },
    grid: {
      visible: true,
      size: number(36, { min: 12, max: 80, step: 1, unit: 'px' }),
      opacity: number(0.12, { min: 0, max: 0.6, disabled: (v) => !v.grid.visible }),
      band: interval([0.25, 0.75], { min: 0, max: 1 }),
    },
    stats: {
      frame: fps(),
      distance: monitor(0, { graph: true, min: 0, max: 150, unit: 'px' }),
      events: monitor('—', { lines: 4, interval: 300 }),
    },
  }),
  line: separator(),
  randomize: button('Randomize'),
})

const values = scene.values
const stage = document.querySelector('#stage')
const band = document.querySelector('#band')
const caption = document.querySelector('#caption')
const path = document.querySelector('#path polyline')

function render(live = false) {
  const { shape, motion, space, grid, transform } = values
  // A spring becomes a CSS linear() easing that lasts until it settles.
  const springing = motion.preset === 'spring'
  const springTime = springing ? springDuration(motion.bounce) : 0
  const sampled = (at) => `linear(${Array.from({ length: 41 }, (_, i) => at(i / 40).toFixed(3)).join(', ')})`
  const easing = springing ? sampled((x) => springAt(motion.bounce, x * springTime))
    : motion.preset === 'ease' ? sampled((x) => easeAt(motion.pop, x))
    : motion.preset === 'linear' ? 'linear' : `cubic-bezier(${motion.easing})`
  // Dragging plays the same curve, only short enough to stay under the pointer: the spring still
  // shows its bounce, without the shape trailing a whole second behind the knob.
  const full = motion.enabled ? (springing ? springTime : motion.duration) : 0
  const css = {
    '--accent-color': shape.accent, '--scale': shape.scale,
    '--rotation': `${motion.enabled ? shape.rotation : 0}deg`,
    '--duration': `${live ? Math.min(full * 0.4, 0.25) : full}s`, '--easing': easing,
    '--grid-size': `${grid.size}px`, '--grid-opacity': grid.visible ? grid.opacity : 0,
    '--radius': { circle: '50%', soft: '28%', square: '6%' }[shape.form],
    '--x': `${space.position[0]}px`, '--y': `${space.position[1]}px`,
  }
  for (const [name, value] of Object.entries(css)) stage.style.setProperty(name, value)
  const [qx, qy, qz, qw] = transform.rotation3d
  const half = Math.acos(Math.min(1, Math.max(-1, qw)))
  const sin = Math.sin(half) || 1
  stage.style.setProperty('--rotate3d', `rotate3d(${qx / sin}, ${qy / sin}, ${qz / sin}, ${2 * half}rad)`)
  path.setAttribute('points', transform.path.map(([x, y]) => `${x},${y}`).join(' '))
  band.style.left = `${grid.band[0] * 100}%`
  band.style.width = `${(grid.band[1] - grid.band[0]) * 100}%`
  caption.textContent = `${shape.caption} · position [${space.position.join(', ')}]`
  values.stats.distance = Math.round(Math.hypot(...space.position))
}

scene.onChange(({ path: changed, last }) => {
  render(!last)
  if (last && changed) values.stats.events = `${changed} → ${JSON.stringify(scene.get(changed))}`
})
scene.onAction('randomize', () => {
  scene.set('shape.scale', Math.round(65 + Math.random() * 80) / 100)
  scene.set('shape.rotation', Math.round(-160 + Math.random() * 320))
  scene.set('space.position', [0, 0].map(() => Math.round(-60 + Math.random() * 120)))
})

// The playground panel stays under the top bar and scrolls when taller than the window.
const main = mountPanel(scene, { title: 'Playground', persist: true, toggleKey: 'g', theme, expanded: innerWidth > 860, margin: { top: 68 } })
panels.push(main)
// The toggle themes this panel alone; switching the site theme moves it with the page.
scene.onChange(({ path: changed }) => { if (changed === 'dark') main.setTheme(values.dark ? 'dark' : 'light') })
onThemeChange = () => scene.set('dark', theme === 'dark')
render()

// Docs -------------------------------------------------------------------------
const sidebar = document.querySelector('#sidebar')
const article = document.querySelector('#docs')
const escape = (value) => value.replace(/[&<>]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char])
// A tiny highlighter: comments, strings, numbers, and the library's functions. URLs stay plain.
const highlight = (code) => escape(code).replace(
  /(https?:\/\/[^\s'`]+)|(\/\/[^\n]*|#[^\n]*)|('[^'\n]*'|`[^`\n]*`)|\b(\d+(?:\.\d+)?)\b|\b(createControls|mountPanel|number|knob|toggle|text|color|select|radio|vec2|vec3|vec4|quat|mat3|mat4|matrix|list|interval|bezier|spring|springAt|ease|easeFn|easeAt|monitor|button|separator|fps|folder|tabs|bind|onChange|onAction|onSchemaChange|addFolder|addButton|addSeparator|refresh|load|set|reset|add|remove|update)\b/g,
  (match, url, comment, string, digits, keyword) =>
    url ? url
      : comment ? `<span class="tok-c">${comment}</span>`
      : string ? `<span class="tok-s">${string}</span>`
      : digits ? `<span class="tok-n">${digits}</span>`
      : `<span class="tok-k">${keyword}</span>`,
)

let currentCategory = ''
for (const section of sections) {
  if (section.category !== currentCategory) {
    currentCategory = section.category
    sidebar.insertAdjacentHTML('beforeend', `<h4>${escape(currentCategory)}</h4>`)
    article.insertAdjacentHTML('beforeend', `<h3 class="category-title">${escape(currentCategory)}</h3>`)
  }
  sidebar.insertAdjacentHTML('beforeend', `<a href="#${section.id}">${escape(section.title)}</a>`)
  const element = document.createElement('section')
  element.className = 'doc'
  element.id = section.id
  element.innerHTML = `<h2>${escape(section.title)}</h2>${section.body ?? ''}`
  if (section.code || section.schema) {
    const example = document.createElement('div')
    example.className = section.schema ? 'example' : 'example code-only'
    if (section.code) {
      const code = document.createElement('div')
      code.className = 'code'
      code.innerHTML = `<pre><code>${highlight(section.code)}</code></pre><button class="copy" type="button">Copy</button>`
      code.querySelector('.copy').addEventListener('click', async (event) => {
        try { await navigator.clipboard.writeText(section.code); event.target.textContent = 'Copied' } catch { event.target.textContent = 'Select and copy' }
        setTimeout(() => { event.target.textContent = 'Copy' }, 1400)
      })
      example.append(code)
    }
    if (section.schema) {
      const live = document.createElement('div')
      live.className = 'live'
      live.innerHTML = '<p class="live-label">Live</p>'
      example.append(live)
      const controls = createControls(`docs-${section.id}`, section.schema())
      panels.push(mountPanel(controls, { container: live, title: section.title, theme, width: 280 }))
      section.live?.(controls)
    }
    element.append(example)
  }
  article.append(element)
}

// Highlight the section in view.
const links = new Map([...sidebar.querySelectorAll('a')].map((link) => [link.hash.slice(1), link]))
const observer = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue
    for (const link of links.values()) link.classList.remove('is-current')
    links.get(entry.target.id)?.classList.add('is-current')
  }
}, { rootMargin: '-20% 0px -70% 0px' })
for (const section of article.querySelectorAll('.doc')) observer.observe(section)

// "Get started" scrolls quickly, but not in one jump: the native smooth scroll is too slow over this distance.
const started = document.querySelector('.cta.primary')
started?.addEventListener('click', (event) => {
  const target = document.querySelector(started.hash)
  if (!target || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  event.preventDefault()
  const from = scrollY
  const distance = target.getBoundingClientRect().top - 72
  const duration = Math.min(650, Math.max(260, Math.abs(distance) / 4))
  const start = performance.now()
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration)
    scrollTo(0, from + distance * (1 - (1 - t) ** 3))   // ease out
    if (t < 1) requestAnimationFrame(step)
    else history.replaceState(null, '', started.hash)
  }
  requestAnimationFrame(step)
})

applyTheme()
