import { beforeEach, describe, expect, it } from 'vitest'
import { defaultTheme } from '@/app/types'
import { createEditorStore } from '@/store/editor-store'
import { fixturePicture } from '@/test/fixture-picture'
import { loadDesignModel } from '@/test/fixtures'
import { savedDesignOf, type SavedDesign } from './design-file'
import {
  isBlankDesign, loadVersions, MAX_VERSIONS, memoryVersionStorage, openVersion, recordVersion, setVersionStorage, startOver, versionsStore,
} from './versions'

const artwork = loadDesignModel()
const blank: SavedDesign = {
  name: 'Keycap Configurator', theme: defaultTheme, overrides: {}, layers: {},
  keyboard: { language: null, subLegend: null }, profile: 'cherry', boardPicture: null, fonts: [],
}
const edited = (n: number): SavedDesign => ({ ...blank, name: `Design ${n}`, overrides: { 'svg-text-31': { text: String(n) } } })

beforeEach(() => {
  setVersionStorage(memoryVersionStorage())
})

describe('recent versions', () => {
  it('tells a blank design from one with changes, whatever its name', () => {
    expect(isBlankDesign(blank)).toBe(true)
    expect(isBlankDesign({ ...blank, name: 'Renamed' })).toBe(true)
    expect(isBlankDesign(edited(1))).toBe(false)
    expect(isBlankDesign({ ...blank, profile: 'dsa' })).toBe(false)
    expect(isBlankDesign({ ...blank, theme: { ...defaultTheme, alphaColor: '#000000' } })).toBe(false)
    expect(isBlankDesign({ ...blank, boardPicture: { ...fixturePicture(4, 4), box: { x: 0, y: 0, w: 1, h: 1 }, opacity: 100 } })).toBe(false)
  })

  it('keep the last three, newest first, and never a blank design', async () => {
    expect(await recordVersion(blank, 'saved')).toEqual([])
    for (let n = 1; n <= MAX_VERSIONS + 1; n++) await recordVersion(edited(n), 'saved', 1000 * n)
    const versions = await loadVersions()
    expect(versions.map(v => v.name)).toEqual(['Design 4', 'Design 3', 'Design 2'])
    expect(versions[0]).toMatchObject({ reason: 'saved', savedAt: 4000 })
    expect(versionsStore.getState().versions).toEqual(versions)
  })

  it('do not keep the same design twice: saving it again only brings it to the top', async () => {
    await recordVersion(edited(1), 'saved', 1000)
    await recordVersion(edited(2), 'saved', 2000)
    await recordVersion(edited(1), 'before-reset', 3000)
    const versions = await loadVersions()
    expect(versions.map(v => [v.name, v.reason, v.savedAt])).toEqual([['Design 1', 'before-reset', 3000], ['Design 2', 'saved', 2000]])
  })

  it('open as one undo step, and a version that cannot be read is reported', async () => {
    const [version] = await recordVersion(edited(7), 'saved')
    const store = createEditorStore()
    store.getState().setOverride(['svg-text-87'], { fill: '#ff0000' })
    expect(openVersion(store, artwork, version)).toBe(true)
    expect(store.getState()).toMatchObject({ designName: 'Design 7', overrides: { 'svg-text-31': { text: '7' } } })
    expect(store.getState().notice).toMatchObject({ kind: 'info', text: expect.stringContaining('Opened the version') })
    store.getState().undo()
    expect(store.getState().overrides).toEqual({ 'svg-text-87': { fill: '#ff0000' } })
    expect(openVersion(store, artwork, { ...version, text: '{"broken":' })).toBe(false)
    expect(store.getState().notice).toMatchObject({ kind: 'error' })
  })

  it('survive a storage that refuses to save, for this session', async () => {
    setVersionStorage({ load: async () => [], save: async () => { throw new Error('full') } })
    expect((await recordVersion(edited(1), 'saved')).map(v => v.name)).toEqual(['Design 1'])
  })
})

describe('startOver', () => {
  it('clears every change as one undo step, keeps the name, and deselects', () => {
    const store = createEditorStore()
    store.getState().setDesignName('Ocean')
    store.getState().setTheme({ alphaColor: '#123456' })
    store.getState().setProfile('xda')
    store.getState().setKeyboard({ language: 'de-t-k0-chromeos' })
    store.getState().applyPatch(draft => {
      draft.layers['key-r4c02'] = { added: [{ id: 'key-r4c02-add1', kind: 'text' }] }
      draft.boardPicture = { ...fixturePicture(4, 4), box: { x: 0, y: 0, w: 10, h: 10 }, opacity: 100 }
    })
    store.getState().select('key-r4c02')
    const steps = store.getState().history.past.length
    expect(startOver(store)).toBe(true)
    expect(isBlankDesign(savedDesignOf(store.getState()))).toBe(true)
    expect(store.getState().designName).toBe('Ocean')
    expect(store.getState().selection).toEqual([])
    expect(store.getState().history.past).toHaveLength(steps + 1)
    store.getState().undo()
    expect(store.getState()).toMatchObject({ profile: 'xda', keyboard: { language: 'de-t-k0-chromeos' } })
    expect(store.getState().boardPicture).not.toBeNull()
  })

  it('does nothing to a blank design', () => {
    const store = createEditorStore()
    expect(startOver(store)).toBe(false)
    expect(store.getState().history.past).toHaveLength(0)
  })
})
