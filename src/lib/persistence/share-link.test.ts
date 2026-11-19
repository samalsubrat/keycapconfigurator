import { describe, expect, it } from 'vitest'
import { defaultTheme } from '@/app/types'
import { createEditorStore } from '@/store/editor-store'
import { fixturePicture } from '@/test/fixture-picture'
import { loadDesignModel } from '@/test/fixtures'
import { parseDesign, type SavedDesign } from './design-file'
import { MAX_SHARED_TEXT, readShareFragment, SHARE_PARAM, shareFragment, shareLink, withoutPictures } from './share-link'
import { openSharedDesign } from './use-shared-design'

const artwork = loadDesignModel()
const KEY_A = 'key-r4c02'
const picture = fixturePicture(20, 10)

const sample: SavedDesign = {
  name: 'Ocean',
  theme: { ...defaultTheme, alphaColor: '#1188aa' },
  overrides: { 'svg-text-31': { text: 'Ä', fill: '#ffffff' }, [`${KEY_A}-add1`]: { text: 'Hi' }, [`${KEY_A}-add2`]: { dx: 3 } },
  layers: {
    [KEY_A]: {
      added: [{ id: `${KEY_A}-add1`, kind: 'text' }, { id: `${KEY_A}-add2`, kind: 'image', ...picture }],
      order: [`${KEY_A}-add2`, 'svg-text-31', `${KEY_A}-add1`],
    },
    'key-r4c03': { added: [{ id: 'key-r4c03-add1', kind: 'image', ...picture }] },
  },
  keyboard: { language: 'de-t-k0-chromeos', subLegend: null },
  profile: 'xda',
  boardPicture: { ...picture, box: { x: 0, y: 0, w: 100, h: 50 }, opacity: 100 },
  fonts: [],
}

describe('share links', () => {
  it('leave the pictures out, with their edits, and count them', () => {
    const { design, pictures } = withoutPictures(sample)
    expect(pictures).toBe(3)
    expect(design.boardPicture).toBeNull()
    expect(design.layers).toEqual({ [KEY_A]: { added: [{ id: `${KEY_A}-add1`, kind: 'text' }], order: ['svg-text-31', `${KEY_A}-add1`] } })
    expect(Object.keys(design.overrides).sort()).toEqual([`${KEY_A}-add1`, 'svg-text-31'])
    expect(withoutPictures({ ...sample, layers: {}, boardPicture: null }).pictures).toBe(0)
  })

  it('carry everything else, compressed into the fragment, and read back as a design file', async () => {
    const { url, pictures } = await shareLink(sample, 'https://example.test/editor?x=1#old')
    expect(pictures).toBe(3)
    expect(url).toMatch(new RegExp(`^https://example\\.test/editor\\?x=1#${SHARE_PARAM}=[A-Za-z0-9_-]+$`))
    const read = await readShareFragment(url.slice(url.indexOf('#')))
    if (read.status !== 'ok') throw new Error('not read')
    expect(parseDesign(read.text, artwork)).toEqual({ ok: true, design: withoutPictures(sample).design, droppedIds: [] })
    // Much shorter than the design file itself.
    const { fragment } = await shareFragment({ ...sample, layers: {}, boardPicture: null })
    expect(fragment.length).toBeLessThan(400)
  })

  it('tell apart a page without a shared design and a link that is broken', async () => {
    expect(await readShareFragment('')).toEqual({ status: 'none' })
    expect(await readShareFragment('#section-2')).toEqual({ status: 'none' })
    expect(await readShareFragment(`#${SHARE_PARAM}=`)).toEqual({ status: 'invalid' })
    expect(await readShareFragment(`#${SHARE_PARAM}=not*base64`)).toEqual({ status: 'invalid' })
    expect(await readShareFragment(`#${SHARE_PARAM}=AAAAAAAA`)).toEqual({ status: 'invalid' })
    // Cut short when copied.
    const { fragment } = await shareFragment(sample)
    expect(await readShareFragment(`#${fragment.slice(0, fragment.length - 20)}`)).toEqual({ status: 'invalid' })
  })

  it('refuse data that unpacks larger than any design', async () => {
    const body = new Response('a'.repeat(MAX_SHARED_TEXT + 10)).body
    if (!body) throw new Error('no body')
    const bytes = new Uint8Array(await new Response(body.pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())
    let binary = ''
    for (const b of bytes) binary += String.fromCharCode(b)
    const encoded = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    expect(await readShareFragment(`#${SHARE_PARAM}=${encoded}`)).toEqual({ status: 'invalid' })
  })
})

describe('openSharedDesign', () => {
  it('opens the shared design as one undo step, over the design that was open', async () => {
    const store = createEditorStore()
    store.getState().setOverride(['svg-text-87'], { fill: '#ff0000' })
    const { fragment } = await shareFragment(sample)
    expect(await openSharedDesign(`#${fragment}`, store, artwork)).toBe(true)
    expect(store.getState()).toMatchObject({ designName: 'Ocean', profile: 'xda', keyboard: sample.keyboard, boardPicture: null })
    expect(store.getState().notice).toMatchObject({ kind: 'info', text: expect.stringContaining('Opened the shared design “Ocean”') })
    store.getState().undo()
    expect(store.getState().overrides).toEqual({ 'svg-text-87': { fill: '#ff0000' } })
    expect(store.getState().profile).toBe('cherry')
  })

  it('does nothing without a shared design, and reports one it cannot open', async () => {
    const store = createEditorStore()
    expect(await openSharedDesign('#top', store, artwork)).toBe(false)
    expect(store.getState().notice).toBeNull()
    expect(await openSharedDesign(`#${SHARE_PARAM}=zz`, store, artwork)).toBe(false)
    expect(store.getState().notice).toMatchObject({ kind: 'error', text: expect.stringContaining('could not be read') })
    const { fragment } = await shareFragment({ ...sample, name: 'x'.repeat(500) })
    expect(await openSharedDesign(`#${fragment}`, store, artwork)).toBe(false)
    expect(store.getState().notice).toMatchObject({ kind: 'error', text: expect.stringContaining('Could not open the shared design') })
    expect(store.getState().history.past).toHaveLength(0)
  })
})
