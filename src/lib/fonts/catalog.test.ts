import { describe, expect, it } from 'vitest'
import {
  coversSubsets, extractGoogleFontUrl, googleCssUrl, nearestVariant, parseGoogleMetadata, parseVariantCode, rowToEntry,
  type FontVariant,
} from './catalog'

describe('Google Fonts metadata', () => {
  const metadata = `)]}'\n${JSON.stringify({
    familyMetadataList: [
      { family: 'Roboto', category: 'Sans Serif', fonts: { '400': {}, '700': {}, '400i': {} }, subsets: ['menu', 'latin', 'cyrillic'] },
      { family: 'Abel', category: 'Sans Serif', fonts: { '400': {} } },
      { family: 'Broken', category: 'Serif', fonts: { regular: {} } },
      { notAFamily: true },
    ],
  })}`

  it('reads families, categories, variant codes and subsets, sorted, ignoring anything malformed', () => {
    expect(parseGoogleMetadata(metadata)).toEqual([
      ['Abel', 'Sans Serif', ['400'], []],
      // "menu" is the subset Google uses for the family's name only, not a script.
      ['Roboto', 'Sans Serif', ['400', '700', '400i'], ['latin', 'cyrillic']],
    ])
  })

  it('knows which families cover the scripts a text needs', () => {
    const roboto = rowToEntry(['Roboto', 'Sans Serif', ['400'], ['latin', 'cyrillic']])
    expect(roboto.subsets).toEqual(['latin', 'cyrillic'])
    expect(coversSubsets(roboto, ['cyrillic'])).toBe(true)
    expect(coversSubsets(roboto, ['cyrillic', 'devanagari'])).toBe(false)
    expect(coversSubsets(roboto, [])).toBe(true)
    // Rows from before subsets were sent, and uploads, have no subsets: they are not filtered out.
    const old = rowToEntry(['Abel', 'Sans Serif', ['400']])
    expect(old.subsets).toBeUndefined()
    expect(coversSubsets(old, ['devanagari'])).toBe(true)
  })

  it('rejects a response without the family list', () => {
    expect(() => parseGoogleMetadata('{"something": []}')).toThrow('familyMetadataList')
  })

  it('turns rows into entries with sorted variants', () => {
    expect(rowToEntry(['Roboto', 'Sans Serif', ['700', '400i', '400']]).variants).toEqual([
      { weight: 400, style: 'normal' }, { weight: 400, style: 'italic' }, { weight: 700, style: 'normal' },
    ])
  })

  it('parses variant codes', () => {
    expect(parseVariantCode('400')).toEqual({ weight: 400, style: 'normal' })
    expect(parseVariantCode('700i')).toEqual({ weight: 700, style: 'italic' })
    expect(parseVariantCode('regular')).toBeNull()
    expect(parseVariantCode('40')).toBeNull()
  })
})

describe('nearestVariant', () => {
  const v = (weight: number, style: FontVariant['style'] = 'normal'): FontVariant => ({ weight, style })

  it('prefers the same style, then the closest weight, heavier on a tie', () => {
    const variants = [v(300), v(500), v(700), v(400, 'italic')]
    expect(nearestVariant(variants, v(500))).toEqual(v(500))
    expect(nearestVariant(variants, v(600))).toEqual(v(700))
    expect(nearestVariant(variants, v(400))).toEqual(v(500))
    expect(nearestVariant(variants, v(700, 'italic'))).toEqual(v(400, 'italic'))
    expect(nearestVariant([v(400)], v(700, 'italic'))).toEqual(v(400))
    expect(nearestVariant([], v(400))).toBeNull()
  })
})

describe('Google Fonts CSS', () => {
  it('builds a CSS2 URL for one static instance', () => {
    expect(googleCssUrl('Playfair Display', { weight: 700, style: 'italic' }))
      .toBe('https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@1,700')
    expect(googleCssUrl('M PLUS 1p', { weight: 400, style: 'normal' }))
      .toBe('https://fonts.googleapis.com/css2?family=M+PLUS+1p:ital,wght@0,400')
  })

  it('extracts the single TrueType URL from the CSS', () => {
    const css = "@font-face {\n  font-family: 'Inter';\n  src: url(https://fonts.gstatic.com/s/inter/v20/abc.ttf) format('truetype');\n}"
    expect(extractGoogleFontUrl(css)).toBe('https://fonts.gstatic.com/s/inter/v20/abc.ttf')
  })

  it('refuses CSS that points anywhere but fonts.gstatic.com over https', () => {
    expect(() => extractGoogleFontUrl('src: url(https://evil.example/x.ttf)')).toThrow('Unexpected font host')
    expect(() => extractGoogleFontUrl('src: url(http://fonts.gstatic.com/x.ttf)')).toThrow('Unexpected font host')
  })

  it('refuses CSS with no file or several files', () => {
    expect(() => extractGoogleFontUrl('')).toThrow('found 0')
    expect(() => extractGoogleFontUrl('src: url(https://fonts.gstatic.com/a.ttf) src: url(https://fonts.gstatic.com/b.ttf)')).toThrow('found 2')
  })
})
