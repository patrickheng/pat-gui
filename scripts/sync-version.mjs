// Runs from the npm `version` lifecycle (npm version patch|minor|major):
// writes the new version into the install snippets and the demo badge, so docs never lag a release.
import { readFileSync, writeFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const { version } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))
const semver = String.raw`\d+\.\d+\.\d+(?:-[\w.]+)?`
const rules = [
  [new RegExp(String.raw`/v${semver}/pat-gui-${semver}\.tgz`, 'g'), `/v${version}/pat-gui-${version}.tgz`],
  [new RegExp(String.raw`<span class="version">${semver}</span>`, 'g'), `<span class="version">${version}</span>`],
]

for (const file of ['README.md', 'AGENTS.md', 'demo/docs.js', 'demo/index.html']) {
  const url = new URL(file, root)
  const before = readFileSync(url, 'utf8')
  const after = rules.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), before)
  if (after !== before) writeFileSync(url, after)
}
console.log(`docs synced to ${version}`)
