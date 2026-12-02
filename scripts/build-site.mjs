// Builds the static GitHub Pages site into site/ from demo/ and dist/.
// Same layout as the local demo server, so every path in the demo stays relative:
//   index.html, tests/index.html, demo/*.js, dist/*.js
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const out = new URL('site/', root)
const { version } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))

rmSync(out, { recursive: true, force: true })
mkdirSync(new URL('demo/', out), { recursive: true })
mkdirSync(new URL('dist/', out), { recursive: true })
mkdirSync(new URL('tests/', out), { recursive: true })

const index = readFileSync(new URL('demo/index.html', root), 'utf8')
  .replace(/<span class="version">[^<]*<\/span>/, `<span class="version">${version}</span>`)
writeFileSync(new URL('index.html', out), index)
cpSync(new URL('demo/ui-tests.html', root), new URL('tests/index.html', out))
for (const file of ['demo.js', 'docs.js', 'ui-tests.js']) cpSync(new URL(`demo/${file}`, root), new URL(`demo/${file}`, out))
// Only the runtime files: no source maps or type declarations on the public site.
for (const file of ['index.js', 'ui.js']) {
  const code = readFileSync(new URL(`dist/${file}`, root), 'utf8').replace(/\n\/\/# sourceMappingURL=.*\n?$/, '\n')
  writeFileSync(new URL(`dist/${file}`, out), code)
}
writeFileSync(new URL('.nojekyll', out), '')

console.log(`site/ built for pat-gui ${version}`)
