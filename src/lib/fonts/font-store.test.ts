import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildFixtureFont } from '@/test/fixture-font'
import { variantKey } from './catalog'
import {
  addFontBytes, ensureFont, familyVariants, fontStore, getLoadedFont, loadFontCatalog, resetFonts, setFontFetcher,
} from './font-store'

beforeEach(() => {
  resetFonts()
})

afterEach(() => {
  setFontFetcher(null)
})

describe('uploaded fonts', () => {
  it('reads family, weight and style from the font itself', () => {
    expect(addFontBytes(buildFixtureFont('Acme Sans', 700, 'italic'), 'a.ttf')).toEqual({ family: 'Acme Sans', weight: 700, style: 'italic' })
    expect(getLoadedFont('Acme Sans', 700, 'italic')).toBeDefined()
    expect(fontStore.getState().variants[variantKey('Acme Sans', 700, 'italic')]).toBe('ready')
  })

  it('collects several files of one family into one entry', () => {
    addFontBytes(buildFixtureFont('Acme Sans', 700, 'normal'))
    addFontBytes(buildFixtureFont('Acme Sans', 400, 'normal'))
    addFontBytes(buildFixtureFont('Acme Sans', 400, 'normal'))
    expect(fontStore.getState().uploaded).toEqual([{
      family: 'Acme Sans', source: 'upload', variants: [{ weight: 400, style: 'normal' }, { weight: 700, style: 'normal' }],
    }])
  })

  it('combines uploaded and Google variants of the same family', () => {
    fontStore.setState({ google: [{ family: 'Inter', source: 'google', variants: [{ weight: 400, style: 'normal' }] }] })
    addFontBytes(buildFixtureFont('Inter', 650, 'normal'))
    expect(familyVariants('Inter')).toEqual([{ weight: 400, style: 'normal' }, { weight: 650, style: 'normal' }])
    expect(familyVariants('Nope')).toBeNull()
  })

  it('refuses files that are not fonts', () => {
    expect(() => addFontBytes(new TextEncoder().encode('hello').buffer, 'x.txt')).toThrow('x.txt: not a TTF, OTF or WOFF font')
  })
})

describe('loading Google fonts', () => {
  const ttf = (bytes: ArrayBuffer) => new Response(bytes, { status: 200, headers: { 'Content-Type': 'font/ttf' } })

  it('fetches a variant once through the app route and parses it', async () => {
    const fetcher = vi.fn(async (url: string) => {
      expect(url).toBe('/api/fonts/file?family=Open+Sans&weight=600&style=italic')
      return ttf(buildFixtureFont('Open Sans', 600, 'italic'))
    })
    setFontFetcher(fetcher)
    const [a, b] = await Promise.all([ensureFont('Open Sans', 600, 'italic'), ensureFont('Open Sans', 600, 'italic')])
    expect(a).toBe(b)
    await ensureFont('Open Sans', 600, 'italic')
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(getLoadedFont('Open Sans', 600, 'italic')).toBe(a)
    expect(fontStore.getState().variants[variantKey('Open Sans', 600, 'italic')]).toBe('ready')
  })

  it('records the server error when a variant cannot be loaded', async () => {
    setFontFetcher(async () => Response.json({ error: 'Open Sans has no 950 normal' }, { status: 404 }))
    await expect(ensureFont('Open Sans', 950, 'normal')).rejects.toThrow('Open Sans 950 normal: Open Sans has no 950 normal')
    const key = variantKey('Open Sans', 950, 'normal')
    expect(fontStore.getState().variants[key]).toBe('error')
    expect(fontStore.getState().errors[key]).toBe('Open Sans has no 950 normal')
  })

  it('does not ask Google for a family it does not have once the catalogue is loaded', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url === '/api/fonts') return Response.json([['Inter', 'Sans Serif', ['400']]])
      return new Response(null, { status: 500 })
    })
    setFontFetcher(fetcher)
    await loadFontCatalog()
    await expect(ensureFont('My Upload', 400, 'normal')).rejects.toThrow('not loaded')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('reports the catalogue as unavailable when the list cannot be fetched', async () => {
    setFontFetcher(async () => new Response(null, { status: 502 }))
    await loadFontCatalog()
    expect(fontStore.getState().catalogStatus).toBe('error')
    expect(fontStore.getState().catalogError).toBe('Font list: HTTP 502')
  })

  it('loads the catalogue', async () => {
    setFontFetcher(async () => Response.json([['Abel', 'Sans Serif', ['400']], ['Inter', 'Sans Serif', ['400', '700i']]]))
    await loadFontCatalog()
    expect(fontStore.getState().catalogStatus).toBe('ready')
    expect(familyVariants('Inter')).toEqual([{ weight: 400, style: 'normal' }, { weight: 700, style: 'italic' }])
  })

  it('does nothing when loading is disabled', async () => {
    setFontFetcher(null)
    await expect(ensureFont('Inter', 400, 'normal')).rejects.toThrow('disabled')
  })
})
