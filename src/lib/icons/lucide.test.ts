import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { iconBox, lucidePlacement } from '@/lib/selection'
import { parseTransform } from '@/lib/svg/geometry'
import { loadDesignModel } from '@/test/fixtures'
import {
  canonicalIconName, ensureIcon, getLoadedIcon, ICON_NAMES, isIconName, KEYCAP_ICONS, LUCIDE_VERSION, searchIcons,
} from './lucide'
import catalog from './lucide-catalog.json'

describe('icon catalogue', () => {
  it('matches the installed lucide-react (run `pnpm icons:catalog` after an upgrade)', () => {
    const pkg: unknown = JSON.parse(readFileSync(resolve(process.cwd(), 'node_modules/lucide-react/package.json'), 'utf8'))
    expect(typeof pkg === 'object' && pkg !== null && 'version' in pkg ? pkg.version : null).toBe(LUCIDE_VERSION)
  })

  it('lists loadable names only, each glyph once', () => {
    expect(ICON_NAMES.length).toBeGreaterThan(1000)
    expect(new Set(ICON_NAMES).size).toBe(ICON_NAMES.length)
    for (const name of ICON_NAMES) expect(isIconName(name)).toBe(true)
    for (const [alias, target] of Object.entries(catalog.aliases)) {
      expect(isIconName(alias)).toBe(true)
      expect(ICON_NAMES).toContain(target)
      expect(ICON_NAMES).not.toContain(alias)
    }
  })

  it('offers keycap icons that all exist', () => {
    for (const name of KEYCAP_ICONS) expect(ICON_NAMES).toContain(name)
  })

  it('resolves aliases to their canonical icon', () => {
    expect(canonicalIconName('home')).toBe('house')
    expect(canonicalIconName('arrow-right')).toBe('arrow-right')
    expect(isIconName('no-such-icon')).toBe(false)
    expect(isIconName('constructor')).toBe(false)
  })
})

describe('searchIcons', () => {
  it('starts with the keycap icons when nothing is searched', () => {
    const { names, total } = searchIcons('', 10)
    expect(names).toEqual(KEYCAP_ICONS.slice(0, 10))
    expect(total).toBe(ICON_NAMES.length)
  })

  it('ranks the exact name first, then prefixes, then other matches', () => {
    const { names } = searchIcons('arrow right', 50)
    expect(names[0]).toBe('arrow-right')
    const firstContains = names.findIndex(n => !n.startsWith('arrow-right'))
    expect(names.slice(firstContains).every(n => !n.startsWith('arrow-right'))).toBe(true)
  })

  it('finds icons by alias, showing the canonical icon once', () => {
    const { names } = searchIcons('home', 50)
    expect(names).toContain('house')
    expect(names).not.toContain('home')
    expect(new Set(names).size).toBe(names.length)
  })

  it('reports the total beyond the limit, and nothing for no match', () => {
    const { names, total } = searchIcons('arrow', 5)
    expect(names).toHaveLength(5)
    expect(total).toBeGreaterThan(5)
    expect(searchIcons('zzzz-no-icon', 5)).toEqual({ names: [], total: 0 })
  })
})

describe('loading icons', () => {
  it('loads an icon\'s shapes once', async () => {
    const node = await ensureIcon('arrow-right')
    expect(node.map(([tag]) => tag)).toEqual(['path', 'path'])
    expect(getLoadedIcon('arrow-right')).toBe(node)
    expect(await ensureIcon('arrow-right')).toBe(node)
  })

  it('refuses names lucide does not have', async () => {
    await expect(ensureIcon('no-such-icon')).rejects.toThrow('Lucide has no icon "no-such-icon"')
    expect(getLoadedIcon('no-such-icon')).toBeUndefined()
  })
})

describe('placement of a replacement icon', () => {
  const icon = loadDesignModel().keyById.get('key-r4c01')?.icons[0]
  if (!icon) throw new Error('no Caps Lock icon')

  it('keeps the file artwork box without a replacement', () => {
    expect(iconBox(icon, undefined)).toBe(icon.box)
    expect(iconBox(icon, { fill: '#000000' })).toBe(icon.box)
  })

  it('uses a square as wide as the artwork\'s longer side, centred on it', () => {
    const box = iconBox(icon, { icon: 'arrow-right' })
    const side = Math.max(icon.box.w, icon.box.h)
    expect(box.w).toBeCloseTo(side, 6)
    expect(box.h).toBeCloseTo(side, 6)
    expect(box.x + box.w / 2).toBeCloseTo(icon.box.x + icon.box.w / 2, 6)
    expect(box.y + box.h / 2).toBeCloseTo(icon.box.y + icon.box.h / 2, 6)
  })

  it('maps lucide\'s 20-unit live area (2 to 22) onto that square', () => {
    const box = iconBox(icon, { icon: 'arrow-right' })
    const m = parseTransform(lucidePlacement(box))
    const at = (x: number, y: number) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] })
    const tl = at(2, 2), br = at(22, 22)
    expect(tl.x).toBeCloseTo(box.x, 2)
    expect(tl.y).toBeCloseTo(box.y, 2)
    expect(br.x).toBeCloseTo(box.x + box.w, 2)
    expect(br.y).toBeCloseTo(box.y + box.h, 2)
  })
})
