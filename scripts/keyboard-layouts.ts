/**
 * Generates src/lib/keyboard/cldr-layouts.json: keyboard layouts for the
 * Language and Sub-legend pickers, from the Unicode CLDR keyboard data, and
 * the Google Fonts family that draws each layout's script.
 *
 *   pnpm keyboards:generate <path to CLDR's keyboards folder> [path to Google Fonts metadata JSON]
 *
 * Get the CLDR data (release 43 is the last with the full set of platform
 * layouts) with:
 *
 *   git clone --depth 1 --filter=blob:none --sparse -b release-43 https://github.com/unicode-org/cldr.git
 *   git -C cldr sparse-checkout set keyboards
 *
 * Without a metadata path, https://fonts.google.com/metadata/fonts is fetched.
 *
 * Only the 47 keys of the main block that carry characters are kept (number
 * row, three letter rows, the ANSI backslash key). Touch-screen (Android)
 * layouts are left out. A layout identical to an earlier one of the same
 * language is left out too.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { scriptOfChar, subsetOfScript, THEME_SCRIPTS, type ScriptName } from '../src/lib/fonts/scripts'

const ROOT = resolve(import.meta.dirname, '..')
const OUT_FILE = resolve(ROOT, 'src/lib/keyboard/cldr-layouts.json')
const CLDR_VERSION = '43'
const METADATA_URL = 'https://fonts.google.com/metadata/fonts'

/** Key positions kept, in this order (ISO 9995 names; D13 is the ANSI backslash key). */
const POSITIONS = [
  'E00', 'E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07', 'E08', 'E09', 'E10', 'E11', 'E12',
  'D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09', 'D10', 'D11', 'D12', 'D13',
  'C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08', 'C09', 'C10', 'C11',
  'B01', 'B02', 'B03', 'B04', 'B05', 'B06', 'B07', 'B08', 'B09', 'B10',
]
/** The letter keys, which decide a layout's script. */
const LETTERS = POSITIONS.filter(p => /^(D0[1-9]|D10|C0[1-9]|B0[1-7])$/.test(p))

/** Platforms in order of preference when two layouts of one language are the same. */
const PLATFORMS = ['chromeos', 'windows', 'osx', 'und'] as const
const PLATFORM_NAMES: Record<string, string> = { chromeos: 'ChromeOS', windows: 'Windows', osx: 'macOS', und: '' }

interface Layout {
  id: string
  locale: string
  language: string
  name: string
  platform: string
  script: ScriptName
  keys: [string, string][]
}

/** An attribute's value in a tag's text; CLDR files use both double and single quotes. */
function attr(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\b${name}=(?:"([^"]*)"|'([^']*)')`).exec(tag)
  return m ? m[1] ?? m[2] : undefined
}

function decode(value: string): string {
  return value
    .replace(/\\u\{([0-9a-fA-F]+)\}/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, '&')
}

/** A printable value: no control characters, not only whitespace. Anything else counts as no character. */
function printable(value: string): string {
  if (/[\u0000-\u001f\u007f-\u009f]/.test(value) || value.trim() === '') return ''
  return value
}

/** Modifier sets of a keyMap: alternatives separated by spaces, modifiers joined with "+", optional ones ending "?". */
function requiredSets(modifiers: string | undefined): string[][] {
  if (modifiers === undefined || modifiers.trim() === '') return [[]]
  return modifiers.trim().split(/\s+/).map(alt => alt.split('+').filter(m => m !== '' && !m.endsWith('?')))
}

const isBase = (sets: string[][]): boolean => sets.some(set => set.length === 0)
const isShift = (sets: string[][]): boolean => sets.some(set => set.length === 1 && /^(shift|shiftL|shiftR|anyShift)$/.test(set[0]))

function readMap(body: string): Map<string, string> {
  const map = new Map<string, string>()
  for (const m of body.matchAll(/<map\b([^>]*)\/?>/g)) {
    const iso = attr(m[1], 'iso')
    const to = attr(m[1], 'to')
    if (iso && to !== undefined && !map.has(iso)) map.set(iso, printable(decode(to)))
  }
  return map
}

/** The script most of the letter keys are in. */
function scriptOf(keys: [string, string][]): ScriptName {
  const counts = new Map<ScriptName, number>()
  for (const position of LETTERS) {
    const [base] = keys[POSITIONS.indexOf(position)]
    for (const ch of base) {
      const script = scriptOfChar(ch)
      if (script) counts.set(script, (counts.get(script) ?? 0) + 1)
    }
  }
  const best = [...counts].sort((a, b) => b[1] - a[1])[0]
  return best ? best[0] : 'Latin'
}

const displayNames = new Intl.DisplayNames(['en'], { type: 'language' })

/** Languages the runtime's locale data has no English name for. */
const LANGUAGE_NAMES: Record<string, string> = { hyw: 'Western Armenian', khb: 'Lü', lis: 'Lisu', srb: 'Sora' }

function languageName(locale: string): string {
  if (locale === 'mn-Mong') return 'Mongolian (traditional script)'
  const [code] = locale.split('-')
  const name = displayNames.of(locale) ?? locale
  const own = LANGUAGE_NAMES[code]
  return own && name.startsWith(code) ? own + name.slice(code.length) : name
}

function readLayouts(cldrKeyboards: string): Layout[] {
  const layouts: Layout[] = []
  const seen = new Map<string, Set<string>>()
  for (const platform of PLATFORMS) {
    // Touch-screen layouts (also kept under und/) are not physical keyboards.
    // Sorted without the extension, so a plain layout ("en-t-k0-chromeos") comes before its
    // variants and is the one kept when a variant has the same characters.
    const files = readdirSync(join(cldrKeyboards, platform))
      .filter(f => f.endsWith('.xml') && !f.startsWith('_') && !f.includes('-android'))
      .sort((a, b) => a.slice(0, -4).localeCompare(b.slice(0, -4), 'en'))
    for (const file of files) {
      const text = readFileSync(join(cldrKeyboards, platform, file), 'utf8')
      const tag = /<keyboard\b([^>]*)>/.exec(text)?.[1]
      const id = tag ? attr(tag, 'locale') : undefined
      if (!id) throw new Error(`${platform}/${file}: no keyboard locale`)
      let base: Map<string, string> | null = null
      let shift: Map<string, string> | null = null
      for (const m of text.matchAll(/<keyMap\b([^>]*)>([\s\S]*?)<\/keyMap>/g)) {
        const sets = requiredSets(attr(m[1], 'modifiers'))
        if (!base && isBase(sets)) base = readMap(m[2])
        else if (!shift && isShift(sets)) shift = readMap(m[2])
      }
      if (!base) continue
      const value = (map: Map<string, string> | null, position: string): string =>
        map ? (position === 'D13' ? map.get('D13') ?? map.get('C12') ?? '' : map.get(position) ?? '') : ''
      const keys = POSITIONS.map((p): [string, string] => [value(base, p), value(shift, p)])
      const letters = LETTERS.filter(p => keys[POSITIONS.indexOf(p)][0] !== '').length
      if (letters < LETTERS.length / 2) continue

      // A layout filed under two platforms (dz-t-k0-windows is also under und/) is kept once.
      if (layouts.some(layout => layout.id === id)) continue
      const locale = id.split('-t-')[0]
      const signature = JSON.stringify(keys)
      const known = seen.get(locale) ?? new Set<string>()
      if (known.has(signature)) continue
      known.add(signature)
      seen.set(locale, known)

      const nameTag = /<name\b([^>]*)>/.exec(text)?.[1]
      const name = decode((nameTag ? attr(nameTag, 'value') : undefined) ?? id)
      const language = languageName(locale)
      layouts.push({ id, locale, language, name, platform: PLATFORM_NAMES[platform], script: scriptOf(keys), keys })
    }
  }
  return layouts.sort((a, b) => a.language.localeCompare(b.language) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

interface GoogleFamily { family: string; subsets: string[]; fonts: Record<string, unknown>; popularity: number }

async function readGoogleFamilies(source: string | undefined): Promise<GoogleFamily[]> {
  const text = source ? readFileSync(source, 'utf8') : await (await fetch(METADATA_URL)).text()
  const json: unknown = JSON.parse(text.slice(text.indexOf('{')))
  if (typeof json !== 'object' || json === null || !('familyMetadataList' in json) || !Array.isArray(json.familyMetadataList)) {
    throw new Error('Google Fonts metadata: familyMetadataList missing')
  }
  return json.familyMetadataList.flatMap((item: unknown): GoogleFamily[] => {
    if (typeof item !== 'object' || item === null) return []
    const family = 'family' in item && typeof item.family === 'string' ? item.family : null
    const subsets = 'subsets' in item && Array.isArray(item.subsets) ? item.subsets.filter((s): s is string => typeof s === 'string') : []
    const fonts = 'fonts' in item && typeof item.fonts === 'object' && item.fonts !== null ? { ...item.fonts } : {}
    const popularity = 'popularity' in item && typeof item.popularity === 'number' ? item.popularity : Infinity
    return family ? [{ family, subsets, fonts, popularity }] : []
  })
}

export interface ScriptFont { family: string; subset: string; weights: number[] }

/** The family that draws a script: "Noto Sans <Script>" where Google has it, else another Noto, else the most popular. */
function scriptFonts(scripts: Set<ScriptName>, families: GoogleFamily[]): Record<string, ScriptFont> {
  const out: Record<string, ScriptFont> = {}
  const preferred: Partial<Record<ScriptName, string>> = { Hiragana: 'Noto Sans JP', Katakana: 'Noto Sans JP', Hangul: 'Noto Sans KR', Han: 'Noto Sans TC', Bopomofo: 'Noto Sans TC', Nko: 'Noto Sans NKo', Phags_Pa: 'Noto Sans PhagsPa' }
  for (const script of [...scripts].sort()) {
    if (THEME_SCRIPTS.has(script)) continue
    const subset = subsetOfScript(script)
    const candidates = families.filter(f => f.subsets.includes(subset))
    const wanted = preferred[script] ?? `Noto Sans ${script.replace(/_/g, ' ')}`
    const pick = candidates.find(f => f.family === wanted)
      ?? candidates.find(f => f.family.startsWith('Noto Sans '))
      ?? candidates.find(f => f.family.startsWith('Noto Serif '))
      ?? [...candidates].sort((a, b) => a.popularity - b.popularity)[0]
    if (!pick) throw new Error(`No Google Fonts family has the "${subset}" subset (script ${script})`)
    const weights = Object.keys(pick.fonts).filter(code => /^\d{3}$/.test(code)).map(Number).sort((a, b) => a - b)
    if (weights.length === 0) throw new Error(`${pick.family} has no upright weights`)
    out[script] = { family: pick.family, subset, weights }
  }
  return out
}

async function main(): Promise<void> {
  const [cldrKeyboards, metadata] = process.argv.slice(2)
  if (!cldrKeyboards) throw new Error('Usage: pnpm keyboards:generate <CLDR keyboards folder> [Google Fonts metadata JSON]')
  const layouts = readLayouts(resolve(cldrKeyboards))
  // Scripts of the hand-entered standard layouts (src/lib/keyboard/standard-layouts.ts) need fonts too.
  const scripts = new Set<ScriptName>([...layouts.map(l => l.script), 'Hiragana', 'Hangul', 'Bopomofo', 'Han'])
  const fonts = scriptFonts(scripts, await readGoogleFamilies(metadata))
  const data = {
    source: `Unicode CLDR ${CLDR_VERSION} keyboard data (Unicode License v3, see UNICODE-LICENSE.txt); fonts from the Google Fonts catalogue`,
    positions: POSITIONS,
    scriptFonts: fonts,
    layouts,
  }
  writeFileSync(OUT_FILE, `${JSON.stringify(data)}\n`)
  console.log(`${layouts.length} layouts, ${new Set(layouts.map(l => l.locale)).size} languages, ${scripts.size} scripts → ${OUT_FILE}`)
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
