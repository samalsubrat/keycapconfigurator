import { describe, expect, it } from 'vitest'
import { SCRIPTS, THEME_SCRIPTS } from '@/lib/fonts/scripts'
import { loadDesignModel } from '@/test/fixtures'
import data from './cldr-layouts.json'
import { KEY_POSITIONS } from './board'
import { printedLines } from './apply'
import { fontOfScript, LAYOUTS, layoutById, layoutLabel, scriptFonts } from './layouts'
import { STANDARD_LAYOUTS } from './standard-layouts'

const artwork = loadDesignModel()

describe('keyboard layouts', () => {
  it('offers every CLDR layout and the standard ones, each once', () => {
    expect(LAYOUTS).toHaveLength(data.layouts.length + STANDARD_LAYOUTS.length)
    expect(new Set(LAYOUTS.map(l => l.id)).size).toBe(LAYOUTS.length)
    expect(data.layouts.length).toBeGreaterThan(350)
    expect(new Set(LAYOUTS.map(l => l.locale)).size).toBeGreaterThan(145)
    const scripts = new Set(LAYOUTS.map(l => l.script))
    expect(scripts.size).toBeGreaterThanOrEqual(42)
    for (const script of ['Latin', 'Cyrillic', 'Devanagari', 'Bengali', 'Arabic', 'Thai', 'Hiragana', 'Hangul', 'Bopomofo', 'Han'] as const) {
      expect(scripts.has(script), script).toBe(true)
    }
    expect(LAYOUTS.every(l => (SCRIPTS as readonly string[]).includes(l.script))).toBe(true)
  })

  it('is listed by language, then layout name', () => {
    const languages = LAYOUTS.map(l => l.language)
    expect([...languages].sort((a, b) => a.localeCompare(b, 'en'))).toEqual(languages)
    expect(layoutLabel(layoutById('hi-t-k0-windows') ?? LAYOUTS[0])).toBe('Hindi — Devanagari - INSCRIPT (Windows)')
    expect(layoutLabel(layoutById('std-ja-kana') ?? LAYOUTS[0])).toBe('Japanese — Kana (JIS X 6002)')
  })

  it('knows a font for every script the theme font does not draw, and none for those it does', () => {
    for (const layout of LAYOUTS) {
      const font = fontOfScript(layout.script)
      if (THEME_SCRIPTS.has(layout.script)) expect(font, layout.id).toBeNull()
      else expect(font?.weights.length, layout.id).toBeGreaterThan(0)
    }
    expect(fontOfScript('Devanagari')?.family).toBe('Noto Sans Devanagari')
    expect(fontOfScript('Hiragana')?.family).toBe('Noto Sans JP')
    expect(fontOfScript('Hangul')?.family).toBe('Noto Sans KR')
    expect(fontOfScript('Bopomofo')?.family).toBe('Noto Sans TC')
    expect(Object.keys(scriptFonts()).length).toBeGreaterThan(35)
  })

  it('has the complete Devanagari InScript layout, on all 47 character keys', () => {
    const inscript = layoutById('hi-t-k0-windows')
    if (!inscript) throw new Error('InScript missing')
    expect(inscript.script).toBe('Devanagari')
    for (const position of KEY_POSITIONS.values()) expect(inscript.keys.get(position)?.base, position).not.toBe('')
    expect(inscript.keys.get('D06')).toEqual({ base: 'ब', shift: 'भ' })
    expect(inscript.keys.get('E07')).toEqual({ base: '7', shift: 'क्ष' })
    expect(inscript.keys.get('C04')).toEqual({ base: 'ि', shift: 'इ' })
    // Marathi and Nepali are Devanagari too.
    for (const id of ['mr-t-k0-windows', 'ne-t-k0-windows', 'hi-t-k0-osx']) expect(layoutById(id)?.script).toBe('Devanagari')
  })

  it('has the standard kana, Hangul, Zhuyin and Cangjie layouts', () => {
    expect(layoutById('std-ja-kana')?.keys.get('C01')).toEqual({ base: 'ち', shift: '' })
    expect(layoutById('std-ja-kana')?.keys.get('E03')).toEqual({ base: 'あ', shift: 'ぁ' })
    expect(layoutById('std-ja-kana')?.keys.size).toBe(46)
    expect(layoutById('std-ko-dubeolsik')?.keys.get('D01')).toEqual({ base: 'ㅂ', shift: 'ㅃ' })
    expect(layoutById('std-ko-dubeolsik')?.keys.size).toBe(26)
    expect(layoutById('std-zh-zhuyin')?.keys.get('E01')).toEqual({ base: 'ㄅ', shift: '' })
    expect(layoutById('std-zh-zhuyin')?.keys.size).toBe(41)
    expect(layoutById('std-zh-cangjie')?.keys.get('C01')).toEqual({ base: '日', shift: '' })
    expect(layoutById('std-zh-cangjie')?.keys.size).toBe(26)
  })

  it('keeps only the 47 character keys of the board, in the board\'s positions', () => {
    expect(new Set(data.positions)).toEqual(new Set(KEY_POSITIONS.values()))
    expect(KEY_POSITIONS.size).toBe(47)
    for (const layout of STANDARD_LAYOUTS) {
      for (const position of Object.keys(layout.keys)) expect(data.positions, `${layout.id} ${position}`).toContain(position)
    }
  })
})

describe('the board', () => {
  /** The artwork's legends of a key, as top and bottom lines (a one-line key has only a top line). */
  function artworkLines(keyId: string): string[] {
    const key = artwork.keyById.get(keyId)
    if (!key) throw new Error(`no key ${keyId}`)
    const spans = key.legendIds
      .flatMap(id => {
        const legend = artwork.legendById.get(id)
        return legend ? legend.spans.map(span => ({ text: span.text, y: legend.anchor.y + span.y })) : []
      })
      .sort((a, b) => a.y - b.y)
    // The artwork prints typographic quotes on the ' key.
    return spans.map(s => s.text.replace('”', '"').replace('’', "'"))
  }

  it('maps each character key of the artwork to the position of its US English character', () => {
    const us = layoutById('en-t-k0-chromeos')
    if (!us) throw new Error('US layout missing')
    for (const [keyId, position] of KEY_POSITIONS) {
      const chars = us.keys.get(position)
      if (!chars) throw new Error(`US has no ${position}`)
      const printed = printedLines(chars)
      const expected = [printed?.top, printed?.bottom].filter(t => t)
      expect(artworkLines(keyId), `${keyId} (${position})`).toEqual(expected)
    }
  })
})
