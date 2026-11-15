/**
 * Generates src/lib/icons/lucide-catalog.json from the installed lucide-react:
 * the canonical icon names (one per glyph) and the alias names that point at
 * them. lucide-react's dynamic import map lists aliases as separate entries
 * that load the same module, so the picker needs this to show each glyph once.
 *
 * Run after upgrading lucide-react: `pnpm icons:catalog`. The catalogue test
 * fails while the file is stale.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const pkg = resolve(root, 'node_modules', 'lucide-react')
const version: unknown = JSON.parse(readFileSync(resolve(pkg, 'package.json'), 'utf8')).version
if (typeof version !== 'string') throw new Error('lucide-react has no version')

const source = readFileSync(resolve(pkg, 'dist', 'esm', 'dynamicIconImports.js'), 'utf8')
const entries = [...source.matchAll(/"([a-z0-9-]+)": \(\) => import\('\.\/icons\/([a-z0-9-]+)\.js'\)/g)]
if (entries.length < 1000) throw new Error(`Only ${entries.length} icons found; has the lucide-react layout changed?`)

const names = new Set<string>()
const aliases: Record<string, string> = {}
for (const [, name, file] of entries) {
  if (name === file) names.add(name)
}
for (const [, name, file] of entries) {
  if (name === file) continue
  if (!names.has(file)) throw new Error(`Alias ${name} points at ${file}, which has no canonical entry`)
  aliases[name] = file
}

const catalog = { version, names: [...names].sort(), aliases }
writeFileSync(resolve(root, 'src', 'lib', 'icons', 'lucide-catalog.json'), `${JSON.stringify(catalog, null, 2)}\n`)
console.log(`lucide-react ${version}: ${catalog.names.length} icons, ${Object.keys(aliases).length} aliases`)
