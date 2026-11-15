import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { ALIGN_INSET } from '@/lib/legend-geometry'
import { editorStore } from '@/store/editor-store'
import { buildFixtureFont, FIXTURE } from '@/test/fixture-font'
import { loadDesignModel } from '@/test/fixtures'
import RightBar from './RightBar'

const design = loadDesignModel()
const state = () => editorStore.getState()

const KEY_A = 'key-r4c02'        // svg-text-31 "A", 15.69px
const KEY_ESC = 'key-r1c01'      // svg-text-87 "Esc", 10px
const KEY_BRACE = 'key-r3c12'    // svg-text-26 "{" and svg-text-29 "["
const KEY_CAPS = 'key-r4c01'     // icon only

function legend(id: string) {
  const l = design.legendById.get(id)
  if (!l) throw new Error(`fixture: legend ${id} missing`)
  return l
}
function key(id: string) {
  const k = design.keyById.get(id)
  if (!k) throw new Error(`fixture: key ${id} missing`)
  return k
}
const A = legend('svg-text-31')
const ESC = legend('svg-text-87')

/**
 * Expected glyph box of a single-run legend set in the fixture font
 * (every glyph: advance 600, ink 50–550, height 700 per 1000 em).
 */
function fixtureBox(text: string, size: number) {
  const em = size / FIXTURE.unitsPerEm
  return {
    x: FIXTURE.inkLeft * em,
    y: -FIXTURE.capHeight * em,
    w: ((text.length - 1) * FIXTURE.advance + FIXTURE.inkRight - FIXTURE.inkLeft) * em,
    h: FIXTURE.capHeight * em,
  }
}

const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name)
const select = (name: string) => screen.getByLabelText<HTMLSelectElement>(name)
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
const selectIds = (...ids: string[]) => act(() => state().select(ids))
const commit = (name: string, value: string) => {
  fireEvent.change(field(name), { target: { value } })
  fireEvent.blur(field(name))
}

beforeEach(() => {
  editorStore.setState(editorStore.getInitialState(), true)
  render(<RightBar design={design} />)
})

describe('RightBar with nothing selected', () => {
  it('disables the selection-bound controls', () => {
    for (const name of ['X position', 'Y position', 'Angle', 'Width', 'Height']) {
      expect(field(name).disabled, name).toBe(true)
      expect(field(name).value, name).toBe('')
    }
    for (const name of ['Font weight', 'Font size']) expect(select(name).disabled, name).toBe(true)
    expect(field('Font family').disabled).toBe(true)
    for (const name of ['Bold', 'Italic', 'Rotate 90°', 'Flip horizontal', 'Flip vertical', 'Align left', 'Align vertical centres']) {
      expect(button(name).disabled, name).toBe(true)
    }
    expect(screen.getByTestId('character-fill').firstElementChild?.className).toContain('pointer-events-none')
    expect(screen.getByTestId('selected-key-color').lastElementChild?.className).toContain('pointer-events-none')
  })

  it('keeps the theme key colours editable', () => {
    const accent = screen.getAllByLabelText<HTMLInputElement>('Hex colour')[1]
    fireEvent.change(accent, { target: { value: '112233' } })
    expect(state().theme.accentColor).toBe('#112233')
  })
})

describe('Position', () => {
  it('shows the top-left of the legend in the key frame, and its size', () => {
    selectIds(KEY_A)
    const box = fixtureBox('A', 15.69)
    // Shown to two decimals.
    expect(Number(field('X position').value)).toBeCloseTo(A.origin.x + box.x - key(KEY_A).box.x, 2)
    expect(Number(field('Y position').value)).toBeCloseTo(A.origin.y + box.y - key(KEY_A).box.y, 2)
    expect(Number(field('Width').value)).toBeCloseTo(box.w, 2)
    expect(Number(field('Height').value)).toBeCloseTo(box.h, 2)
    expect(field('Angle').value).toBe('0')
    expect(screen.getByText('Selected: A')).toBeDefined()
  })

  it('treats the legends of one key as one group, so a two-legend key is not "Mixed"', () => {
    selectIds(KEY_BRACE)
    expect(field('X position').value).not.toBe('')
    expect(field('X position').placeholder).not.toBe('Mixed')
    expect(field('Y position').value).not.toBe('')
  })

  it('moves the legend so its top-left lands on the typed X and Y, as one undo step each', () => {
    selectIds(KEY_A)
    const box = fixtureBox('A', 15.69)
    const k = key(KEY_A).box
    commit('X position', '20')
    fireEvent.change(field('Y position'), { target: { value: '5' } })
    fireEvent.keyDown(field('Y position'), { key: 'Enter' })
    const o = state().overrides['svg-text-31']
    expect(A.origin.x + (o?.dx ?? 0) + box.x - k.x).toBeCloseTo(20, 2)
    expect(A.origin.y + (o?.dy ?? 0) + box.y - k.y).toBeCloseTo(5, 2)
    expect(field('X position').value).toBe('20')
    expect(field('Y position').value).toBe('5')
  })

  it('moves both legends of a key together, keeping their spacing', () => {
    selectIds(KEY_BRACE)
    const before = Number(field('X position').value)
    commit('X position', String(before + 4))
    expect(state().overrides['svg-text-26']?.dx).toBeCloseTo(4, 2)
    expect(state().overrides['svg-text-29']?.dx).toBeCloseTo(4, 2)
  })

  it('applies the same key-frame X to several keys', () => {
    selectIds(KEY_A, KEY_ESC)
    commit('X position', '10')
    expect(field('X position').value).toBe('10')
    const aBox = fixtureBox('A', 15.69), escBox = fixtureBox('Esc', 10)
    expect(A.origin.x + (state().overrides['svg-text-31']?.dx ?? 0) + aBox.x - key(KEY_A).box.x).toBeCloseTo(10, 2)
    expect(ESC.origin.x + (state().overrides['svg-text-87']?.dx ?? 0) + escBox.x - key(KEY_ESC).box.x).toBeCloseTo(10, 2)
  })

  it('ignores an X that is not a number', () => {
    selectIds(KEY_A)
    const shown = field('X position').value
    commit('X position', 'abc')
    expect(state().overrides).toEqual({})
    expect(field('X position').value).toBe(shown)
  })

  it('aligns the legend inside its key', () => {
    selectIds(KEY_A)
    const k = key(KEY_A).box
    fireEvent.click(button('Align left'))
    expect(Number(field('X position').value)).toBeCloseTo(ALIGN_INSET.x, 2)
    fireEvent.click(button('Align right'))
    expect(Number(field('X position').value) + Number(field('Width').value)).toBeCloseTo(k.w - ALIGN_INSET.x, 1)
    fireEvent.click(button('Align horizontal centres'))
    expect(Number(field('X position').value) + Number(field('Width').value) / 2).toBeCloseTo(k.w / 2, 1)
    fireEvent.click(button('Align top'))
    expect(Number(field('Y position').value)).toBeCloseTo(ALIGN_INSET.y, 2)
    fireEvent.click(button('Align bottom'))
    expect(Number(field('Y position').value) + Number(field('Height').value)).toBeCloseTo(k.h - ALIGN_INSET.y, 1)
    fireEvent.click(button('Align vertical centres'))
    expect(Number(field('Y position').value) + Number(field('Height').value) / 2).toBeCloseTo(k.h / 2, 1)
  })

  it('aligns every selected key within its own key', () => {
    selectIds(KEY_A, KEY_ESC)
    fireEvent.click(button('Align left'))
    expect(field('X position').value).toBe(String(ALIGN_INSET.x))
  })

  it('sets the angle, rotates by 90° and flips', () => {
    selectIds(KEY_A)
    commit('Angle', '-90')
    expect(state().overrides['svg-text-31']).toEqual({ rotation: 270 })
    fireEvent.click(button('Rotate 90°'))
    expect(state().overrides['svg-text-31']).toEqual({ rotation: 0 })
    fireEvent.click(button('Flip horizontal'))
    fireEvent.click(button('Flip vertical'))
    expect(state().overrides['svg-text-31']).toMatchObject({ flipX: true, flipY: true })
    fireEvent.click(button('Flip horizontal'))
    expect(state().overrides['svg-text-31']).toMatchObject({ flipX: false, flipY: true })
  })
})

describe('Layout', () => {
  it('scales the font when W is set with proportions locked, keeping the top-left', () => {
    selectIds(KEY_A)
    const x = field('X position').value, y = field('Y position').value
    const w = Number(field('Width').value)
    expect(button('Constrain proportions').getAttribute('aria-pressed')).toBe('true')
    commit('Width', String(w * 2))
    expect(state().overrides['svg-text-31']?.fontSize).toBeCloseTo(15.69 * 2, 1)
    expect(Number(field('Width').value)).toBeCloseTo(w * 2, 1)
    expect(Number(field('Height').value)).toBeCloseTo(fixtureBox('A', 15.69).h * 2, 1)
    expect(field('X position').value).toBe(x)
    expect(field('Y position').value).toBe(y)
  })

  it('stretches one axis when proportions are unlocked', () => {
    selectIds(KEY_A)
    const h = field('Height').value
    const w = Number(field('Width').value)
    fireEvent.click(button('Constrain proportions'))
    commit('Width', String(w * 1.5))
    const o = state().overrides['svg-text-31']
    // W was typed from the two-decimal display, so the factor is 1.5 to about 0.1 %.
    expect(o?.scaleX).toBeCloseTo(1.5, 2)
    expect(o?.scaleY).toBeUndefined()
    expect(o?.fontSize).toBeUndefined()
    expect(Number(field('Width').value)).toBeCloseTo(w * 1.5, 1)
    expect(field('Height').value).toBe(h)
  })

  it('resizes a two-legend key as one group', () => {
    selectIds(KEY_BRACE)
    const h = Number(field('Height').value)
    commit('Height', String(h * 0.5))
    const size26 = legend('svg-text-26').fontSize ?? NaN
    const size29 = legend('svg-text-29').fontSize ?? NaN
    expect(state().overrides['svg-text-26']?.fontSize).toBeCloseTo(size26 * 0.5, 1)
    expect(state().overrides['svg-text-29']?.fontSize).toBeCloseTo(size29 * 0.5, 1)
    expect(Number(field('Height').value)).toBeCloseTo(h * 0.5, 1)
  })

  it('ignores a size that is zero or negative', () => {
    selectIds(KEY_A)
    commit('Width', '0')
    commit('Height', '-3')
    expect(state().overrides).toEqual({})
  })
})

describe('Typography', () => {
  it('shows the font of the selected legend', () => {
    selectIds(KEY_A)
    expect(field('Font family').value).toBe('Inter')
    expect(select('Font weight').value).toBe('600')
    expect(select('Font size').value).toBe('15.69')
  })

  it('offers only the weights the family has', () => {
    selectIds(KEY_A)
    expect(Array.from(select('Font weight').options).map(o => o.value)).toEqual(['400', '500', '600', '700'])
    act(() => state().setOverride(['svg-text-31'], { fontFamily: 'Georgia', fontWeight: 400 }))
    expect(Array.from(select('Font weight').options).map(o => o.value)).toEqual(['400', '700'])
  })

  it('switches family to the nearest weight and style the new family has', () => {
    selectIds(KEY_A)
    act(() => state().setOverride(['svg-text-31'], { fontStyle: 'italic' }))
    // Inter 600 italic → Lobster has only 400 normal.
    const input = field('Font family')
    fireEvent.change(input, { target: { value: 'Lob' } })
    fireEvent.click(screen.getByRole('option', { name: 'Lobster' }))
    expect(state().overrides['svg-text-31']).toEqual({ fontStyle: 'normal', fontFamily: 'Lobster', fontWeight: 400 })
  })

  it('disables Bold and Italic when the family lacks them', () => {
    selectIds(KEY_A)
    act(() => state().setOverride(['svg-text-31'], { fontFamily: 'Lobster', fontWeight: 400 }))
    expect(button('Bold').disabled).toBe(true)
    expect(button('Italic').disabled).toBe(true)
    act(() => state().setOverride(['svg-text-31'], { fontFamily: 'Georgia' }))
    expect(button('Bold').disabled).toBe(false)
    expect(button('Italic').disabled).toBe(false)
  })

  it('writes typography edits to the legend of the key', () => {
    selectIds(KEY_A)
    fireEvent.change(select('Font size'), { target: { value: '24' } })
    fireEvent.click(button('Italic'))
    fireEvent.click(button('Bold'))
    expect(state().overrides['svg-text-31']).toEqual({ fontSize: 24, fontStyle: 'italic', fontWeight: 700 })
    expect(button('Italic').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(button('Bold'))
    expect(state().overrides['svg-text-31']?.fontWeight).toBe(400)
  })

  it('adds an uploaded font to the family list', async () => {
    const file = new File([buildFixtureFont('My Upload', 700, 'italic')], 'MyUpload-BoldItalic.ttf', { type: 'font/ttf' })
    fireEvent.change(screen.getByTestId('font-upload'), { target: { files: [file] } })
    await waitFor(() => expect(screen.getByTestId('upload-message').textContent).toBe('Added: My Upload Bold Italic'))

    selectIds(KEY_A)
    fireEvent.change(field('Font family'), { target: { value: 'My Up' } })
    fireEvent.click(screen.getByRole('option', { name: 'My Upload' }))
    expect(state().overrides['svg-text-31']).toEqual({ fontFamily: 'My Upload', fontWeight: 700, fontStyle: 'italic' })
    expect(Array.from(select('Font weight').options).map(o => o.value)).toEqual(['700'])
  })

  it('reports a file that is not a font', async () => {
    const file = new File(['not a font'], 'notes.txt')
    fireEvent.change(screen.getByTestId('font-upload'), { target: { files: [file] } })
    await waitFor(() => expect(screen.getByTestId('upload-message').textContent).toContain('notes.txt: not a TTF, OTF or WOFF font'))
  })
})

describe('Fill and several elements', () => {
  it('sets the character fill of the legend and the colour of the key separately', () => {
    selectIds(KEY_A)
    const fillHex = within(screen.getByTestId('character-fill')).getByLabelText('Hex colour')
    fireEvent.change(fillHex, { target: { value: 'FF0000' } })
    const keyHex = within(screen.getByTestId('selected-key-color')).getByLabelText('Hex colour')
    fireEvent.change(keyHex, { target: { value: '00FF00' } })
    expect(state().overrides).toEqual({ 'svg-text-31': { fill: '#ff0000' }, [KEY_A]: { fill: '#00ff00' } })
  })

  it('shows Mixed where the values differ and the value where they agree', () => {
    selectIds(KEY_A, KEY_ESC)
    expect(select('Font size').value).toBe('__mixed__')
    expect(select('Font size').selectedOptions[0].textContent).toBe('Mixed')
    expect(field('Width').placeholder).toBe('Mixed')
    expect(field('Font family').value).toBe('Inter')
    expect(screen.getByText('Selected: 2 elements')).toBeDefined()
  })

  it('shows Mixed for a colour the legends disagree on', () => {
    act(() => state().setOverride(['svg-text-31'], { fill: '#ff0000' }))
    selectIds(KEY_A, KEY_ESC)
    const fillHex = within(screen.getByTestId('character-fill')).getByLabelText<HTMLInputElement>('Hex colour')
    expect(fillHex.value).toBe('')
    expect(fillHex.placeholder).toBe('Mixed')
  })

  it('applies one edit to every selected legend as a single undo step', () => {
    selectIds(KEY_A, KEY_ESC)
    const before = state().history.past.length
    fireEvent.change(select('Font size'), { target: { value: '20' } })
    expect(state().overrides['svg-text-31']).toEqual({ fontSize: 20 })
    expect(state().overrides['svg-text-87']).toEqual({ fontSize: 20 })
    expect(state().history.past.length).toBe(before + 1)
  })

  it('edits both legends of a key, or only the selected one', () => {
    selectIds(KEY_BRACE)
    fireEvent.change(select('Font size'), { target: { value: '16' } })
    expect(state().overrides['svg-text-26']).toEqual({ fontSize: 16 })
    expect(state().overrides['svg-text-29']).toEqual({ fontSize: 16 })

    selectIds('svg-text-29')
    fireEvent.click(button('Italic'))
    expect(state().overrides['svg-text-29']).toEqual({ fontSize: 16, fontStyle: 'italic' })
    expect(state().overrides['svg-text-26']).toEqual({ fontSize: 16 })
  })

})

describe('icons', () => {
  const capsIcon = () => {
    const icon = key(KEY_CAPS).icons[0]
    if (!icon) throw new Error('fixture: Caps Lock has no icon')
    return icon
  }

  it('enables position, layout, angle and colour for an icon key, but not typography', () => {
    selectIds(KEY_CAPS)
    const icon = capsIcon()
    expect(Number(field('X position').value)).toBeCloseTo(icon.box.x - key(KEY_CAPS).box.x, 2)
    expect(Number(field('Y position').value)).toBeCloseTo(icon.box.y - key(KEY_CAPS).box.y, 2)
    expect(Number(field('Width').value)).toBeCloseTo(icon.box.w, 2)
    expect(Number(field('Height').value)).toBeCloseTo(icon.box.h, 2)
    expect(field('Angle').disabled).toBe(false)
    expect(button('Align left').disabled).toBe(false)
    expect(screen.getByTestId('character-fill').firstElementChild?.className).not.toContain('pointer-events-none')
    expect(field('Font family').disabled).toBe(true)
    expect(select('Font size').disabled).toBe(true)
    expect(button('Bold').disabled).toBe(true)
  })

  it('moves and aligns the icon', () => {
    selectIds(KEY_CAPS)
    const icon = capsIcon()
    commit('X position', '20')
    expect(state().overrides[icon.id]?.dx).toBeCloseTo(key(KEY_CAPS).box.x + 20 - icon.box.x, 2)
    fireEvent.click(button('Align horizontal centres'))
    expect(Number(field('X position').value) + Number(field('Width').value) / 2).toBeCloseTo(key(KEY_CAPS).box.w / 2, 1)
  })

  it('resizes the icon evenly with proportions locked, or on one axis when unlocked', () => {
    selectIds(KEY_CAPS)
    const icon = capsIcon()
    const x = field('X position').value
    commit('Width', String(icon.box.w * 2))
    expect(state().overrides[icon.id]?.scaleX).toBeCloseTo(2, 2)
    expect(state().overrides[icon.id]?.scaleY).toBeCloseTo(2, 2)
    expect(Number(field('Height').value)).toBeCloseTo(icon.box.h * 2, 1)
    expect(field('X position').value).toBe(x)

    fireEvent.click(button('Constrain proportions'))
    commit('Height', String(icon.box.h))
    expect(state().overrides[icon.id]?.scaleX).toBeCloseTo(2, 2)
    expect(state().overrides[icon.id]?.scaleY).toBeCloseTo(1, 2)
  })

  it('colours the icon, and shows its default black', () => {
    selectIds(KEY_CAPS)
    const hex = within(screen.getByTestId('character-fill')).getByLabelText<HTMLInputElement>('Hex colour')
    expect(hex.value).toBe('000000')
    fireEvent.change(hex, { target: { value: '00AA00' } })
    expect(state().overrides[capsIcon().id]).toEqual({ fill: '#00aa00' })
  })

  it('rotates and flips the icon', () => {
    selectIds(KEY_CAPS)
    fireEvent.click(button('Rotate 90°'))
    fireEvent.click(button('Flip horizontal'))
    expect(state().overrides[capsIcon().id]).toEqual({ rotation: 90, flipX: true })
  })

  it('treats legends and icons alike in a mixed selection', () => {
    selectIds(KEY_A, KEY_CAPS)
    const hex = within(screen.getByTestId('character-fill')).getByLabelText('Hex colour')
    fireEvent.change(hex, { target: { value: 'FF0000' } })
    expect(state().overrides['svg-text-31']).toEqual({ fill: '#ff0000' })
    expect(state().overrides[capsIcon().id]).toEqual({ fill: '#ff0000' })
    fireEvent.click(button('Align left'))
    expect(field('X position').value).toBe(String(ALIGN_INSET.x))
  })
})

describe('icon picker', () => {
  const capsIcon = () => {
    const icon = key(KEY_CAPS).icons[0]
    if (!icon) throw new Error('fixture: Caps Lock has no icon')
    return icon
  }
  const iconTile = (name: string) => within(screen.getByRole('group', { name: 'Icons' })).getByRole<HTMLButtonElement>('button', { name })

  it('is disabled until a key with an icon is selected', () => {
    expect(iconTile('arrow-left').disabled).toBe(true)
    selectIds(KEY_A)
    expect(iconTile('arrow-left').disabled).toBe(true)
    expect(screen.getByText(/Select a key with an icon/)).toBeDefined()
    selectIds(KEY_CAPS)
    expect(iconTile('arrow-left').disabled).toBe(false)
    expect(screen.getByTestId('current-icon').textContent).toBe('Original artwork')
  })

  it('replaces the icon with the picked one, as one undo step, and goes back to the original', () => {
    selectIds(KEY_CAPS)
    fireEvent.click(iconTile('arrow-big-up'))
    expect(state().overrides[capsIcon().id]).toEqual({ icon: 'arrow-big-up' })
    expect(state().history.past).toHaveLength(1)
    expect(iconTile('arrow-big-up').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('current-icon').textContent).toBe('arrow-big-up')

    fireEvent.click(screen.getByRole('button', { name: /Original/ }))
    expect(state().overrides[capsIcon().id]?.icon).toBeUndefined()
    expect(screen.getByTestId('current-icon').textContent).toBe('Original artwork')
  })

  it('finds icons by search, and says when nothing matches', () => {
    selectIds(KEY_CAPS)
    fireEvent.change(screen.getByLabelText('Search icons'), { target: { value: 'house' } })
    expect(iconTile('house')).toBeDefined()
    fireEvent.change(screen.getByLabelText('Search icons'), { target: { value: 'zzzz-nothing' } })
    expect(screen.getByText(/No icons match/)).toBeDefined()
  })

  it('replaces every selected icon at once, and shows Mixed when they differ', () => {
    const enter = design.keys.find(k => k.icons.length > 0 && k.id !== KEY_CAPS)
    if (!enter) throw new Error('fixture: no second icon key')
    selectIds(KEY_CAPS, enter.id)
    act(() => state().setOverride([capsIcon().id], { icon: 'lock' }))
    expect(screen.getByTestId('current-icon').textContent).toBe('Mixed')
    fireEvent.click(iconTile('arrow-left'))
    for (const icon of [capsIcon(), ...enter.icons]) expect(state().overrides[icon.id]?.icon).toBe('arrow-left')
  })

  it('measures a replaced icon by its square live area, so position and size keep working', () => {
    selectIds(KEY_CAPS)
    fireEvent.click(iconTile('arrow-big-up'))
    const side = Math.max(capsIcon().box.w, capsIcon().box.h)
    expect(Number(field('Width').value)).toBeCloseTo(side, 1)
    expect(Number(field('Height').value)).toBeCloseTo(side, 1)
    commit('Width', String(side * 2))
    expect(state().overrides[capsIcon().id]).toMatchObject({ icon: 'arrow-big-up', scaleX: 2, scaleY: 2 })
  })
})
