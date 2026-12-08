'use client'

import React, { useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from "@/components/ui/button-group"
import { InputGroup, InputGroupInput, InputGroupAddon } from '@/components/ui/input-group'
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndVertical, AlignStartVertical, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, Bold, Dices, FlipHorizontal2, FlipVertical2, ImagePlus, Italic, Maximize, Minimize, Plus, RotateCwSquare, TextAlignCenter, TextAlignEnd, TextAlignStart, Trash2, Underline, Upload, VectorSquare } from 'lucide-react'
import ColorPicker from './ColorPicker'
import IconPicker from './IconPicker'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox"
import { hasVariant, nearestVariant, variantKey, type FontStyle } from '@/lib/fonts/catalog'
import { coversSubsets } from '@/lib/fonts/catalog'
import { addFontFiles, familyVariants, getLoadedFont, useFontStore } from '@/lib/fonts/font-store'
import { legendRuns, runsNeedShaping } from '@/lib/fonts/legend-outline'
import { scriptsOf, subsetOfScript } from '@/lib/fonts/scripts'
import { useShaper } from '@/lib/fonts/shaping'
import { legendFontSpec } from '@/lib/fonts/legend-outline'
import {
  BOARD_PICTURE_LAYER_ID, BOARD_PICTURE_LIMITS, boardBounds, isBoardPictureSelected, placeBoardPicture, removeBoardPicture,
  setBoardPictureBox, setBoardPictureFile, setBoardPictureOpacity,
} from '@/lib/board-picture'
import { applyColorway, COLORWAYS, shuffleColorway, type Colorway } from '@/lib/colorways'
import { PICTURE_ACCEPT } from '@/lib/images/load-picture'
import { addPictureFile, removeLayers, replacePictureFile } from '@/lib/layers'
import {
  alignGroups, groupArtwork, groupPosition, measureGroups, moveGroups, placePictures, resizeGroups,
  type AlignMode, type OverridePatches,
} from '@/lib/legend-geometry'
import { iconFill, keyFill, legendStyle, resolveSelection, summarize, type LegendStyle, type ResolvedSelection } from '@/lib/selection'
import type { DesignModel, ThemeColorKey } from '@/lib/svg/design-model'
import { editorStore, useEditorStore } from '@/store/editor-store'
import type { ElementStyleOverride, SVGTheme } from '../types'

// ── Helpers: hex conversion between the store (#rrggbb) and the picker (RRGGBB) ──
const stripHash = (c: string) => {
  const hex = c.replace('#', '')
  const full = hex.length === 3 ? hex.split('').map(ch => ch + ch).join('') : hex
  return full.toUpperCase()
}
const addHash = (c: string) => c.startsWith('#') ? c : `#${c.toLowerCase()}`

const NOTHING_SELECTED: ResolvedSelection = { keys: [], legends: [], icons: [], images: [] }
/** Longest legend text a design file accepts (design-file.ts). */
const MAX_LEGEND_TEXT = 200
const MIXED = '__mixed__'
const NOT_AVAILABLE = 'Not available yet'
const round2 = (n: number) => Math.round(n * 100) / 100
const WEIGHT_NAMES: Record<number, string> = {
  100: 'Thin', 200: 'Extra-light', 300: 'Light', 400: 'Normal', 500: 'Medium',
  600: 'Semi-bold', 700: 'Bold', 800: 'Extra-bold', 900: 'Black',
}
const FALLBACK_WEIGHTS = [400, 500, 600, 700]
const FONT_SIZES = [8, 10, 12, 14, 16, 20, 24, 28, 32]

const KEY_COLORS: { key: ThemeColorKey; label: string }[] = [
  { key: 'accentColor', label: 'Accent' },
  { key: 'modifierColor', label: 'Modifiers' },
  { key: 'alphaColor', label: 'Alphas' },
  { key: 'navColor', label: 'Navigation' },
]

/**
 * Align buttons: across the key (left, centre, right) and down it (top,
 * middle, bottom). While text is selected the across-the-key ones are the
 * Typography section's text alignment instead, so each shows only once.
 */
const ALIGN_BUTTONS: { mode: AlignMode; label: string; Icon: React.ComponentType }[][] = [
  [
    { mode: 'left', label: 'Align left', Icon: AlignStartVertical },
    { mode: 'hcenter', label: 'Align horizontal centres', Icon: AlignCenterVertical },
    { mode: 'right', label: 'Align right', Icon: AlignEndVertical },
  ],
  [
    { mode: 'top', label: 'Align top', Icon: AlignVerticalJustifyStart },
    { mode: 'vcenter', label: 'Align vertical centres', Icon: AlignCenterHorizontal },
    { mode: 'bottom', label: 'Align bottom', Icon: AlignVerticalJustifyEnd },
  ],
]

/** Text alignment in Typography: the across-the-key Align buttons, as text-align icons. */
const TEXT_ALIGN_BUTTONS: { mode: AlignMode; label: string; Icon: React.ComponentType }[] = [
  { mode: 'left', label: 'Align left', Icon: TextAlignStart },
  { mode: 'hcenter', label: 'Align horizontal centres', Icon: TextAlignCenter },
  { mode: 'right', label: 'Align right', Icon: TextAlignEnd },
]

// ── Number field: shows a shared value, "Mixed", or nothing ──
interface NumberFieldProps {
  label: React.ReactNode
  name: string
  value: number | undefined
  mixed: boolean
  disabled: boolean
  /** Shown when disabled (for example "…" while a font loads). */
  disabledPlaceholder?: string
  title?: string
  onCommit?: (value: number) => void
  className?: string
}

/** Holds the text being typed; remounted (via key) whenever the outside value changes. */
function NumberFieldInput({ label, name, value, mixed, disabled, disabledPlaceholder, title, onCommit, className }: NumberFieldProps) {
  const shown = value === undefined ? '' : String(round2(value))
  const [draft, setDraft] = useState(shown)

  const commit = () => {
    const parsed = Number(draft)
    if (draft.trim() !== '' && Number.isFinite(parsed) && draft !== shown) onCommit?.(parsed)
    else setDraft(shown)
  }

  return (
    <InputGroup className={className ?? 'max-h-8'} title={title}>
      <InputGroupInput
        aria-label={name}
        inputMode="decimal"
        placeholder={disabled ? disabledPlaceholder ?? '—' : mixed ? 'Mixed' : '—'}
        value={disabled ? '' : draft}
        disabled={disabled}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') commit() }}
      />
      <InputGroupAddon align="inline-start">{label}</InputGroupAddon>
    </InputGroup>
  )
}

function NumberField(props: NumberFieldProps) {
  return <NumberFieldInput key={`${props.value ?? ''}|${props.mixed}|${props.disabled}`} {...props} />
}

// ── Text field: the legend's text; commits on Enter or blur, like the number fields ──
interface TextFieldProps {
  value: string | undefined
  mixed: boolean
  disabled: boolean
  onCommit: (value: string) => void
}

function TextFieldInput({ value, mixed, disabled, onCommit }: TextFieldProps) {
  const shown = value ?? ''
  const [draft, setDraft] = useState(shown)
  const commit = () => { if (draft !== shown) onCommit(draft) }
  return (
    <InputGroup className='max-h-8'>
      <InputGroupInput
        aria-label="Legend text"
        maxLength={MAX_LEGEND_TEXT}
        placeholder={disabled ? '—' : mixed ? 'Mixed' : 'Text'}
        value={disabled ? '' : draft}
        disabled={disabled}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') commit() }}
      />
    </InputGroup>
  )
}

function TextField(props: TextFieldProps) {
  return <TextFieldInput key={`${props.value ?? ''}|${props.mixed}|${props.disabled}`} {...props} />
}

// ── Board picture: one picture over the whole board (src/lib/board-picture.ts) ──
/**
 * Add, replace, place and remove the board picture. It does not depend on the
 * selection: there is one per design. X and Y are measured from the top-left
 * corner of the keys; W and H keep the picture's proportions.
 */
function BoardPictureSection({ design }: { design: DesignModel | null }) {
  const picture = useEditorStore(s => s.boardPicture)
  const hidden = useEditorStore(s => s.hiddenIds.includes(BOARD_PICTURE_LAYER_ID))
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const bounds = useMemo(() => (design ? boardBounds(design) : null), [design])

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0]
    // Clear the input so choosing the same file again still fires a change.
    e.currentTarget.value = ''
    if (!file || !design) return
    setBusy(true)
    try {
      await setBoardPictureFile(editorStore, design, file)
    } finally {
      setBusy(false)
    }
  }

  const box = picture?.box
  const placed = picture !== null && bounds !== null && box !== undefined
  const move = (axis: 'x' | 'y', value: number) => {
    if (!box || !bounds) return
    setBoardPictureBox(editorStore, { ...box, [axis]: value + bounds[axis] })
  }
  const resize = (side: 'w' | 'h', value: number) => {
    if (!box || !(value > 0)) return
    const scale = value / box[side]
    setBoardPictureBox(editorStore, { ...box, w: box.w * scale, h: box.h * scale })
  }

  return (
    <div className='space-y-2  p-3 border-b border-gray-300' data-testid="board-picture">
      <div>
        <h1 className='text-black font-semibold text-sm'>Board picture</h1>
        <p className='text-xs text-muted-foreground'>
          {picture
            ? `${picture.name || 'Picture'} · ${picture.width} × ${picture.height} px${hidden ? ' · hidden' : ''}`
            : 'One picture across the whole board: each key prints the part under it.'}
        </p>
      </div>
      {picture && (
        <div className='rounded-md border border-gray-300 bg-gray-100 p-1' data-testid="board-picture-preview">
          <svg viewBox={`0 0 ${picture.width} ${picture.height}`} className='block h-20 w-full' role="img" aria-label={`Preview of ${picture.name || 'the board picture'}`}>
            <image href={picture.src} width={picture.width} height={picture.height} />
          </svg>
        </div>
      )}
      <div className='flex gap-1.5'>
        <Button
          variant="outline" size="sm" className='flex-1' disabled={!design || busy}
          title={`PNG, JPEG or WebP. Pictures larger than ${BOARD_PICTURE_LIMITS.side} pixels are scaled down.`}
          onClick={() => fileRef.current?.click()}
        >
          <ImagePlus /> {busy ? 'Reading picture…' : picture ? 'Replace board picture' : 'Add board picture'}
        </Button>
        {picture && (
          <Button
            variant="outline" size="sm" aria-label="Remove board picture" title="Remove the board picture"
            onClick={() => removeBoardPicture(editorStore)}
          >
            <Trash2 />
          </Button>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept={PICTURE_ACCEPT}
        hidden
        aria-label="Board picture file"
        data-testid="board-picture-upload"
        onChange={e => { void onFile(e) }}
      />
      {placed && (
        <>
          <ButtonGroup className='h-8 w-full'>
            <Button
              variant="outline" size="sm" className='flex-1' title="Show the whole picture over the board"
              aria-label="Fit board picture"
              onClick={() => { if (design) placeBoardPicture(editorStore, design, 'fit') }}
            >
              <Minimize /> Fit
            </Button>
            <Button
              variant="outline" size="sm" className='flex-1' title="Cover the whole board; the keys' outlines crop the rest"
              aria-label="Fill board with picture"
              onClick={() => { if (design) placeBoardPicture(editorStore, design, 'fill') }}
            >
              <Maximize /> Fill
            </Button>
          </ButtonGroup>
          <div className='flex gap-1.5 justify-between max-w-full'>
            <NumberField
              label="X" name="Board picture X" value={round2(box.x - bounds.x)} mixed={false} disabled={false}
              title="Distance from the left edge of the keys" onCommit={value => move('x', value)}
            />
            <NumberField
              label="Y" name="Board picture Y" value={round2(box.y - bounds.y)} mixed={false} disabled={false}
              title="Distance from the top edge of the keys" onCommit={value => move('y', value)}
            />
          </div>
          <div className='flex gap-1.5 justify-between max-w-full'>
            <NumberField
              label="W" name="Board picture width" value={round2(box.w)} mixed={false} disabled={false}
              title="Width of the picture (the height follows)" onCommit={value => resize('w', value)}
            />
            <NumberField
              label="H" name="Board picture height" value={round2(box.h)} mixed={false} disabled={false}
              title="Height of the picture (the width follows)" onCommit={value => resize('h', value)}
            />
          </div>
          <NumberField
            label="%" name="Board picture opacity" value={picture.opacity} mixed={false} disabled={false}
            title="Opacity, 0 to 100" onCommit={value => setBoardPictureOpacity(editorStore, value)}
          />
        </>
      )}
    </div>
  )
}

// ── Colorways: a whole colour scheme in one step (src/lib/colorways.ts) ──
/** A colorway as a little row of caps, each with an "A" in its legend colour. */
function ColorwaySwatch({ colorway }: { colorway: Colorway }) {
  const groups = ['alphaColor', 'modifierColor', 'accentColor', 'navColor'] as const
  return (
    <span className='flex h-6 w-full overflow-hidden rounded-sm border border-gray-300' aria-hidden='true'>
      {groups.map(group => (
        <span
          key={group}
          className='flex flex-1 items-center justify-center text-[10px] font-semibold leading-none'
          style={{ background: colorway.caps[group], color: colorway.legends[group] }}
        >
          A
        </span>
      ))}
    </span>
  )
}

/**
 * The colorways. While the board picture covers the caps, a colorway can only
 * show through its legend colours, and the section says so.
 */
function Colorways({ design, legendsOnly }: { design: DesignModel | null; legendsOnly: boolean }) {
  const apply = (colorway: Colorway) => { if (design) applyColorway(editorStore, design, colorway) }
  return (
    <div className='space-y-1.5' data-testid='colorways'>
      <div className='flex items-center justify-between'>
        <h3 className='text-black font-semibold text-sm'>{legendsOnly ? 'Colorways: legend colours' : 'Colorways'}</h3>
        <Button
          variant='ghost' size='xs' disabled={!design}
          title='A new colour scheme, with legends that read well on every cap'
          onClick={() => apply(shuffleColorway(Math.floor(Math.random() * 2 ** 32)))}
        >
          <Dices className='size-3.5' /> Shuffle
        </Button>
      </div>
      {legendsOnly && (
        <p className='text-xs text-muted-foreground' data-testid='colorways-note'>
          The board picture covers the caps, so a colorway here changes the legend and icon colours only.
        </p>
      )}
      <div className='grid grid-cols-4 gap-1'>
        {COLORWAYS.map(colorway => (
          <button
            key={colorway.id}
            type='button'
            disabled={!design}
            aria-label={`Colorway ${colorway.name}`}
            title={legendsOnly ? `${colorway.name}: sets every legend's and icon's colour (one undo step)` : `${colorway.name}: sets the key colours and every legend's colour (one undo step)`}
            className='cursor-pointer rounded-sm p-0.5 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50'
            onClick={() => apply(colorway)}
          >
            <ColorwaySwatch colorway={colorway} />
            <span className='block truncate pt-0.5 text-[10px] text-muted-foreground'>{colorway.name}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

interface RightBarProps {
  /** The design as edited (the artwork with the document's layer changes); null while the SVGs are loading. */
  design: DesignModel | null
}

const RightBar = ({ design }: RightBarProps) => {
  const theme = useEditorStore(s => s.theme)
  const overrides = useEditorStore(s => s.overrides)
  const selection = useEditorStore(s => s.selection)
  const boardCoversCaps = useEditorStore(s => s.boardPicture !== null && !s.hiddenIds.includes(BOARD_PICTURE_LAYER_ID))
  // Re-render when fonts load, so measurements and variant lists update.
  const fontStatus = useFontStore(s => s.variants)
  const fontErrors = useFontStore(s => s.errors)
  const catalogStatus = useFontStore(s => s.catalogStatus)
  const catalogError = useFontStore(s => s.catalogError)
  const googleFonts = useFontStore(s => s.google)
  const uploadedFonts = useFontStore(s => s.uploaded)

  const [constrain, setConstrain] = useState(true)
  /** Show every font, not only those that cover the selected text's scripts. */
  const [allFonts, setAllFonts] = useState(false)
  const [uploadMessage, setUploadMessage] = useState<string | null>(null)
  const uploadRef = useRef<HTMLInputElement>(null)
  const pictureRef = useRef<HTMLInputElement>(null)
  /** What the picture file dialog was opened for: a new layer on a key, or a new picture for a layer. */
  const pictureJob = useRef<{ add: string } | { replace: string } | null>(null)

  // ── What the selection stands for ──
  // Selected ids are key ids and layer ids. Legend controls edit the selected
  // legends plus every legend of a selected key; key controls edit the keys.
  const { keys, legends, icons: selectedIcons, images: selectedImages } = useMemo(
    () => (design ? resolveSelection(design, selection) : NOTHING_SELECTED),
    [design, selection],
  )
  const keyIds = keys.map(k => k.id)
  const legendIds = legends.map(l => l.id)
  const hasKeys = keys.length > 0
  const hasLegends = legends.length > 0
  // Legends and icons take a colour; pictures do not.
  const paintIds = [...legendIds, ...selectedIcons.map(i => i.id)]
  const imageIds = selectedImages.map(i => i.id)
  // Legends, icons and pictures: what Position, Layout, angle, flips and opacity act on.
  const artworkIds = [...paintIds, ...imageIds]
  const hasArtwork = artworkIds.length > 0

  // ── Geometry of the selected legend groups (needs their fonts) ──
  const groups = useMemo(
    () => (design ? groupArtwork(design, legends, selectedIcons, selectedImages) : []),
    [design, legends, selectedIcons, selectedImages],
  )
  // Text in scripts such as Devanagari is measured with the text shaper, loaded when first needed.
  const needsShaper = legends.some(l => runsNeedShaping(legendRuns(l, overrides[l.id])))
  const shaper = useShaper(needsShaper)
  const measured = useMemo(
    () => measureGroups(groups, overrides, theme, getLoadedFont),
    // fontStatus changes when a font finishes loading, shaper.ready when the shaper does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groups, overrides, theme, fontStatus, shaper.ready],
  )
  const metrics = measured.ok ? measured.groups : []
  const canMeasure = hasArtwork && measured.ok
  const geometryHint = !hasArtwork ? undefined
    : needsShaper && shaper.error ? shaper.error
    : !measured.ok && measured.reason === 'loading' ? 'Loading font…'
      : !measured.ok ? 'Nothing to measure (empty legend)'
        : undefined
  const geometryPlaceholder = hasArtwork && !measured.ok && measured.reason === 'loading' ? '…' : '—'

  const posX = summarize(metrics.map(m => round2(groupPosition(m).x)))
  const posY = summarize(metrics.map(m => round2(groupPosition(m).y)))
  const width = summarize(metrics.map(m => round2(m.box.w)))
  const height = summarize(metrics.map(m => round2(m.box.h)))

  const styles = legends.map(l => legendStyle(l, overrides[l.id], theme))
  const of = <K extends keyof LegendStyle>(name: K) => summarize(styles.map(s => s[name]))
  // Shared by legends, icons and pictures (the colour: legends and icons only).
  const boxOverrides = [...selectedIcons, ...selectedImages].map(i => overrides[i.id])
  const both = <T,>(fromLegends: T[], fromBoxes: T[]) => summarize([...fromLegends, ...fromBoxes])
  const rotation = both(styles.map(s => s.rotation), boxOverrides.map(o => o?.rotation ?? 0))
  const flipX = both(styles.map(s => s.flipX), boxOverrides.map(o => o?.flipX ?? false))
  const flipY = both(styles.map(s => s.flipY), boxOverrides.map(o => o?.flipY ?? false))
  const fill = both(styles.map(s => s.fill), selectedIcons.map(i => iconFill(i, overrides[i.id])))
  const opacity = both(styles.map(s => s.opacity), boxOverrides.map(o => o?.opacity ?? 100))
  const legendText = summarize(legends.map(l => overrides[l.id]?.text ?? l.text))
  const fontFamily = of('fontFamily'), fontWeight = of('fontWeight')
  const fontSize = of('fontSize'), fontStyle = of('fontStyle')
  const keyColor = summarize(keys.map(k => keyFill(k, overrides, theme)))

  const selectionName = selection.length === 0 || !hasKeys
    ? null
    : selection.length === 1
      ? design?.legendById.get(selection[0])?.text ?? keys[0].name
      : `${selection.length} elements`

  // ── Edits (all go through the store, so they are undoable) ──
  const setLegends = (override: ElementStyleOverride) => editorStore.getState().setOverride(legendIds, override)
  const updateLegends = (update: (current: ElementStyleOverride, id: string) => ElementStyleOverride) =>
    editorStore.getState().updateOverrides(legendIds, update)
  const setArtwork = (override: ElementStyleOverride) => editorStore.getState().setOverride(artworkIds, override)
  const updateArtwork = (update: (current: ElementStyleOverride, id: string) => ElementStyleOverride) =>
    editorStore.getState().updateOverrides(artworkIds, update)
  const applyPatches = (patches: OverridePatches) => {
    if (patches.size === 0) return
    editorStore.getState().updateOverrides([...patches.keys()], (_current, id) => patches.get(id) ?? {})
  }

  const updateThemeColor = (key: ThemeColorKey, hex: string) => {
    const patch: Partial<SVGTheme> = {}
    patch[key] = addHash(hex)
    editorStore.getState().setTheme(patch)
  }

  const shownFillHex = stripHash(fill.value ?? '#000000')
  const shownOpacity = opacity.value ?? 100
  const changeLegendFill = (hex: string, nextOpacity: number) => {
    // The picker reports colour and opacity together; apply only what moved,
    // so changing opacity on a mixed selection does not flatten its colours.
    const patch: ElementStyleOverride = {}
    if (hex !== shownFillHex || (fill.mixed && nextOpacity === shownOpacity)) patch.fill = addHash(hex)
    if (nextOpacity !== shownOpacity) patch.opacity = nextOpacity
    // One step for everything selected; a picture takes the opacity but has no colour.
    const withoutColour: ElementStyleOverride = patch.opacity !== undefined ? { opacity: patch.opacity } : {}
    updateArtwork((_current, id) => (imageIds.includes(id) ? withoutColour : patch))
  }

  /** Change the text of every selected legend; typing the original text back removes the override. */
  const changeText = (value: string) => {
    updateLegends((_current, id) => ({ text: value === design?.legendById.get(id)?.text ? undefined : value }))
  }

  // ── Pictures ──
  // A picture layer selected on its own gets a new picture; otherwise a new
  // picture layer goes on the one key the selection touches.
  const onlyImage = selection.length === 1 && selectedImages.length === 1 && selectedImages[0].id === selection[0]
    ? selectedImages[0]
    : null
  const pictureKeyId = keys.length === 1 ? keys[0].id : null
  const canPickPicture = onlyImage !== null || pictureKeyId !== null
  const pickPicture = () => {
    pictureJob.current = onlyImage ? { replace: onlyImage.id } : pictureKeyId ? { add: pictureKeyId } : null
    pictureRef.current?.click()
  }
  const onPictureFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0]
    // Clear the input so choosing the same file again still fires a change.
    e.currentTarget.value = ''
    const job = pictureJob.current
    if (!file || !job || !design) return
    if ('replace' in job) void replacePictureFile(editorStore, job.replace, file)
    else void addPictureFile(editorStore, design, job.add, file)
  }

  // ── Fonts ──
  const shownFamily = fontFamily.value ?? theme.fontFamily
  const variants = hasLegends && !fontFamily.mixed
    ? familyVariants(shownFamily, googleFonts, uploadedFonts)
    : null
  // Scripts of the selected text other than Latin: the font list offers the fonts that cover them.
  const textScripts = useMemo(() => {
    const scripts = new Set(legends.flatMap(l => scriptsOf(overrides[l.id]?.text ?? l.text)))
    scripts.delete('Latin')
    return [...scripts]
  }, [legends, overrides])
  const neededSubsets = useMemo(() => [...new Set(textScripts.map(subsetOfScript))], [textScripts])
  const filterFonts = neededSubsets.length > 0 && !allFonts
  const familyNames = useMemo(() => {
    const entries = [...uploadedFonts, ...googleFonts].filter(e => !filterFonts || coversSubsets(e, neededSubsets))
    return [...new Set(entries.map(e => e.family))]
  }, [uploadedFonts, googleFonts, filterFonts, neededSubsets])
  const familyItems = !fontFamily.mixed && fontFamily.value !== undefined && !familyNames.includes(fontFamily.value)
    ? [fontFamily.value, ...familyNames]
    : familyNames

  const weightOptions = (() => {
    const weights = variants ? [...new Set(variants.map(v => v.weight))] : FALLBACK_WEIGHTS
    if (fontWeight.value !== undefined && !weights.includes(fontWeight.value)) weights.push(fontWeight.value)
    return weights.sort((a, b) => a - b).map(w => ({ value: w, label: WEIGHT_NAMES[w] ?? String(w) }))
  })()
  const sizeOptions = fontSize.value !== undefined && fontSize.value !== null && !FONT_SIZES.includes(fontSize.value)
    ? [...FONT_SIZES, fontSize.value].sort((a, b) => a - b)
    : FONT_SIZES
  const canUse = (weight: number, style: FontStyle) => variants === null || hasVariant(variants, weight, style)
  const currentWeight = fontWeight.value ?? theme.fontWeight
  const currentStyle: FontStyle = fontStyle.value ?? 'normal'
  const boldTarget = fontWeight.value === 700 ? 400 : 700
  const boldAvailable = canUse(boldTarget, currentStyle) || canUse(boldTarget, 'normal')
  const italicTarget: FontStyle = fontStyle.value === 'italic' ? 'normal' : 'italic'
  const italicAvailable = fontWeight.mixed ? italicTarget === 'normal' : canUse(currentWeight, italicTarget)

  /** Change the family of every selected legend, keeping the closest weight and style it has. */
  const changeFamily = (family: string) => {
    const familyVars = familyVariants(family, googleFonts, uploadedFonts)
    updateLegends((current, id) => {
      const legend = design?.legendById.get(id)
      if (!legend) return { fontFamily: family }
      const spec = legendFontSpec(legend, current, theme)
      const v = familyVars ? nearestVariant(familyVars, { weight: spec.weight, style: spec.style }) : null
      return v ? { fontFamily: family, fontWeight: v.weight, fontStyle: v.style } : { fontFamily: family }
    })
  }

  const changeWeight = (weight: number) => {
    updateLegends((current, id) => {
      const legend = design?.legendById.get(id)
      const style = legend ? legendFontSpec(legend, current, theme).style : 'normal'
      return variants && style === 'italic' && !hasVariant(variants, weight, 'italic')
        ? { fontWeight: weight, fontStyle: 'normal' }
        : { fontWeight: weight }
    })
  }

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    const { added, errors } = await addFontFiles(Array.from(files))
    const parts = added.map(f => `${f.family} ${WEIGHT_NAMES[f.weight] ?? f.weight}${f.style === 'italic' ? ' Italic' : ''}`)
    setUploadMessage([parts.length > 0 ? `Added: ${parts.join(', ')}` : '', ...errors].filter(Boolean).join(' · '))
    if (uploadRef.current) uploadRef.current.value = ''
  }

  const selectedFontError = (() => {
    for (const l of legends) {
      const spec = legendFontSpec(l, overrides[l.id], theme)
      const error = fontErrors[variantKey(spec.family, spec.weight, spec.style)]
      if (fontStatus[variantKey(spec.family, spec.weight, spec.style)] === 'error' && error) {
        return `${spec.family} ${spec.weight}${spec.style === 'italic' ? ' italic' : ''}: ${error}`
      }
    }
    return null
  })()

  // ── What the panel shows: the controls for what is selected, first ──
  const boardSelected = isBoardPictureSelected(selection)
  const allIn = (map: ReadonlyMap<string, unknown> | undefined) => selection.length > 0 && map !== undefined && selection.every(id => map.has(id))
  const onlyIcons = allIn(design?.iconById)
  const onlyImages = allIn(design?.imageById)
  const onlyLegends = allIn(design?.legendById)
  const keySelected = selection.some(id => design?.keyById.has(id) ?? false)
  const keysWithOwnColour = keys.filter(k => overrides[k.id]?.fill !== undefined).length

  const positionSection = <>
        <div className='space-y-2  p-3 border-b border-gray-300'>
          <h1 className='text-black font-semibold text-sm'>Position</h1>

          <div className='flex justify-between '>
            {/* With text selected, left / centre / right live in Typography. */}
            {ALIGN_BUTTONS.filter((_row, i) => i === 1 || !hasLegends).map((row, i) => (
              <ButtonGroup key={i} className='h-8'>
                {row.map(({ mode, label, Icon }) => (
                  <Button
                    key={mode} variant="outline" size="sm" aria-label={label} title={geometryHint ?? label}
                    disabled={!canMeasure}
                    onClick={() => applyPatches(alignGroups(metrics, mode))}
                  >
                    <Icon />
                  </Button>
                ))}
              </ButtonGroup>
            ))}
          </div>

          {/* X and Y: top-left of the legends, in the key's frame */}
          <div className='flex gap-1.5 justify-between max-w-full'>
            <NumberField
              label="X" name="X position" value={posX.value} mixed={posX.mixed} disabled={!canMeasure}
              disabledPlaceholder={geometryPlaceholder} title={geometryHint ?? 'Distance from the left edge of the key'}
              onCommit={value => applyPatches(moveGroups(metrics, 'x', value))}
            />
            <NumberField
              label="Y" name="Y position" value={posY.value} mixed={posY.mixed} disabled={!canMeasure}
              disabledPlaceholder={geometryPlaceholder} title={geometryHint ?? 'Distance from the top edge of the key'}
              onCommit={value => applyPatches(moveGroups(metrics, 'y', value))}
            />
          </div>

          {/* Angle and flip */}
          <div className='flex gap-1.5 justify-between max-w-full items-center'>
            <NumberField
              className='overflow-hidden h-8'
              label={<img src="/Angle.svg" alt="" className='text-muted-foreground max-h-5' style={{ filter: 'invert(0.5)' }} />}
              name="Angle" value={rotation.value} mixed={rotation.mixed} disabled={!hasArtwork}
              onCommit={value => setArtwork({ rotation: ((value % 360) + 360) % 360 })}
            />

            <ButtonGroup className='h-full'>
              <Button
                variant="outline" size="sm" aria-label="Rotate 90°" disabled={!hasArtwork}
                onClick={() => updateArtwork(current => ({ rotation: ((current.rotation ?? 0) + 90) % 360 }))}
              >
                <RotateCwSquare />
              </Button>
              <Button
                variant="outline" size="sm" aria-label="Flip horizontal" aria-pressed={flipX.value === true} disabled={!hasArtwork}
                onClick={() => setArtwork({ flipX: flipX.mixed ? true : !flipX.value })}
              >
                <FlipHorizontal2 />
              </Button>
              <Button
                variant="outline" size="sm" aria-label="Flip vertical" aria-pressed={flipY.value === true} disabled={!hasArtwork}
                onClick={() => setArtwork({ flipY: flipY.mixed ? true : !flipY.value })}
              >
                <FlipVertical2 />
              </Button>
            </ButtonGroup>
          </div>
        </div>
    </>

  const layoutSection = <>
        {/* Layout: size of the legends */}
        <div className='space-y-2  p-3  border-b border-gray-300'>
          <h1 className='text-black font-semibold text-sm'>Layout</h1>
          <div className='flex gap-1.5 justify-between max-w-full'>
            <NumberField
              label="W" name="Width" value={width.value} mixed={width.mixed} disabled={!canMeasure}
              disabledPlaceholder={geometryPlaceholder} title={geometryHint ?? 'Width of the legends'}
              onCommit={value => applyPatches(resizeGroups(metrics, 'w', value, constrain))}
            />
            <NumberField
              label="H" name="Height" value={height.value} mixed={height.mixed} disabled={!canMeasure}
              disabledPlaceholder={geometryPlaceholder} title={geometryHint ?? 'Height of the legends'}
              onCommit={value => applyPatches(resizeGroups(metrics, 'h', value, constrain))}
            />

            <Button
              variant={constrain ? 'secondary' : 'ghost'} size="sm"
              aria-label="Constrain proportions" aria-pressed={constrain}
              title={constrain ? 'Proportions locked: W and H scale the font' : 'Proportions unlocked: W and H stretch the legend'}
              onClick={() => setConstrain(c => !c)}
            >
              <VectorSquare />
            </Button>
          </div>
        </div>
    </>

  const fillSection = <>
        {/* Fill  */}
        <div className='space-y-2  p-3  border-b border-gray-300'>
          <div className='flex justify-between'>
            <div>
              <h1 className='text-black font-semibold text-sm'>Character Fill</h1>
              <p className='text-xs text-muted-foreground'>{selectionName ? `Selected: ${selectionName}` : 'Click a keycap to edit it'}</p>
            </div>
            <Button variant="ghost" size="xs" disabled title={NOT_AVAILABLE}>
              <Plus className="size-4" />
            </Button>
          </div>
          {/* Color and opacity */}
          <div className='flex justify-between max-w-full items-center gap-1.5 -mt-2' data-testid="character-fill">
            <ColorPicker
              hex={shownFillHex}
              opacity={shownOpacity}
              mixed={fill.mixed}
              onChange={changeLegendFill}
              className={!hasArtwork ? 'pointer-events-none opacity-50' : ''}
            />
          </div>
          {hasArtwork && paintIds.length === 0 && (
            <p className='text-xs text-muted-foreground'>A picture keeps its own colours; only the opacity applies.</p>
          )}
        </div>
    </>

  const keyFillSection = (
    <div className='space-y-2  p-3 border-b border-gray-300' data-testid="key-fill">
      <div className='flex items-start justify-between gap-2'>
        <div>
          <h1 className='text-black font-semibold text-sm'>Key Fill</h1>
          <p className='text-xs text-muted-foreground'>The colour of the selected keycap{keys.length === 1 ? '' : 's'}</p>
        </div>
        <Button
          variant="ghost" size="xs" disabled={keysWithOwnColour === 0}
          title="Go back to the key's colour from Key Colors (nothing selected)"
          onClick={() => editorStore.getState().setOverride(keyIds, { fill: undefined })}
        >
          Use theme colour
        </Button>
      </div>
      <div data-testid="selected-key-color">
        <ColorPicker
          hex={stripHash(keyColor.value ?? '#ffffff')}
          opacity={100}
          mixed={keyColor.mixed}
          onChange={(h) => editorStore.getState().setOverride(keyIds, { fill: addHash(h) })}
          hideOpacity
        />
      </div>
    </div>
  )

  const keyboardColorsSection = (
    <div className='space-y-3  p-3 border-b border-gray-300'>
      <Colorways design={design} legendsOnly={boardCoversCaps} />
      <div className="space-y-1.5" data-testid="key-colors">
        <h3 className="text-black font-semibold text-sm">Key Colors</h3>
        {boardCoversCaps && (
          <p className='text-xs text-muted-foreground'>Under the board picture; they still paint the template slots.</p>
        )}
        {KEY_COLORS.map(({ key, label }) => (
          <div key={key} className="grid grid-cols-2 items-center">
            <p className="text-xs text-muted-foreground col-span-1">{label}</p>
            <ColorPicker
              hex={stripHash(theme[key])}
              opacity={100}
              onChange={(h) => updateThemeColor(key, h)}
              className="col-span-1"
              hideOpacity
            />
          </div>
        ))}
      </div>
    </div>
  )

  const typographySection = <>
        {/* Typography  */}
        <div className='space-y-2  p-3 border-b border-gray-300'>
          <div>
            <h1 className='text-black font-semibold text-sm'>Typography</h1>
            <p className='text-xs text-muted-foreground'>{selectionName ? `Editing ${selectionName}` : 'Select a keycap to enable controls'}</p>
          </div>

          {/* the text itself */}
          <TextField value={legendText.value} mixed={legendText.mixed} disabled={!hasLegends} onCommit={changeText} />

          {/* font family  */}
          <div className='space-y-1'>
            <div className='flex items-center justify-between'>
              <span className='text-xs text-muted-foreground'>Font family</span>
              <Button
                variant="ghost" size="xs" aria-label="Upload font" title="Upload fonts (TTF, OTF or WOFF). They are saved with the design."
                onClick={() => uploadRef.current?.click()}
              >
                <Upload className="size-3.5" /> Upload
              </Button>
              <input
                ref={uploadRef}
                type="file"
                accept=".ttf,.otf,.woff,font/ttf,font/otf,font/woff"
                multiple
                hidden
                data-testid="font-upload"
                onChange={e => { void handleUpload(e.target.files) }}
              />
            </div>
            <Combobox
              items={familyItems}
              limit={100}
              value={!hasLegends || fontFamily.mixed ? null : shownFamily}
              onValueChange={(value) => { if (typeof value === 'string' && value !== shownFamily) changeFamily(value) }}
              disabled={!hasLegends}
            >
              <ComboboxInput
                aria-label="Font family"
                placeholder={!hasLegends ? '—' : fontFamily.mixed ? 'Mixed' : 'Search fonts'}
                disabled={!hasLegends}
                className='h-8 w-full'
              />
              <ComboboxContent>
                <ComboboxEmpty>No fonts found.</ComboboxEmpty>
                <ComboboxList>
                  {(item: string) => (
                    <ComboboxItem key={item} value={item}>
                      {item}
                    </ComboboxItem>
                  )}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
            {neededSubsets.length > 0 && catalogStatus === 'ready' && (
              <p className='text-xs text-muted-foreground' data-testid="font-script-filter">
                {filterFonts
                  ? `${familyNames.length} font${familyNames.length === 1 ? '' : 's'} with ${textScripts.map(s => s.replace(/_/g, ' ')).join(' and ')}. `
                  : 'All fonts. '}
                <button type='button' className='underline cursor-pointer' onClick={() => setAllFonts(v => !v)}>
                  {filterFonts ? 'Show all fonts' : 'Only fonts for this text'}
                </button>
              </p>
            )}
            {catalogStatus === 'loading' && <p className='text-xs text-muted-foreground'>Loading Google Fonts…</p>}
            {catalogStatus === 'error' && <p className='text-xs text-destructive'>Google Fonts unavailable ({catalogError}). Uploaded fonts still work.</p>}
            {uploadMessage && <p className='text-xs text-muted-foreground' data-testid="upload-message">{uploadMessage}</p>}
            {selectedFontError && <p className='text-xs text-destructive'>{selectedFontError}</p>}
          </div>

          {/* font properties */}
          <div className='grid grid-cols-2 gap-1.5 justify-between max-w-full'>

            <select
              aria-label="Font weight"
              className='h-8 rounded-md border border-gray-300 bg-white px-2 text-sm disabled:cursor-not-allowed disabled:opacity-50'
              disabled={!hasLegends}
              value={fontWeight.mixed ? MIXED : fontWeight.value ?? theme.fontWeight}
              onChange={(e) => changeWeight(Number(e.target.value))}
            >
              {fontWeight.mixed && <option value={MIXED} disabled>Mixed</option>}
              {weightOptions.map(w => <option key={w.value} value={w.value}>{w.label}</option>)}
            </select>
            <select
              aria-label="Font size"
              className='h-8 rounded-md border border-gray-300 bg-white px-2 text-sm disabled:cursor-not-allowed disabled:opacity-50'
              disabled={!hasLegends}
              value={fontSize.mixed ? MIXED : fontSize.value ?? ''}
              onChange={(e) => setLegends({ fontSize: Number(e.target.value) })}
            >
              <option value="" disabled>Size</option>
              {fontSize.mixed && <option value={MIXED} disabled>Mixed</option>}
              {sizeOptions.map(size => <option key={size} value={size}>{size}px</option>)}
            </select>
          </div>

          <div className='flex justify-between '>
            {/* Left  */}
            <ButtonGroup className='h-8'>
              <Button
                variant="outline" size="sm" aria-label="Bold" aria-pressed={fontWeight.value === 700}
                disabled={!hasLegends || !boldAvailable}
                title={hasLegends && !boldAvailable ? `${shownFamily} has no ${WEIGHT_NAMES[boldTarget]} weight` : undefined}
                onClick={() => changeWeight(boldTarget)}
              >
                <Bold />
              </Button>
              <Button
                variant="outline" size="sm" aria-label="Italic" aria-pressed={fontStyle.value === 'italic'}
                disabled={!hasLegends || !italicAvailable}
                title={hasLegends && !italicAvailable ? `${shownFamily} has no italic at this weight` : undefined}
                onClick={() => setLegends({ fontStyle: italicTarget })}
              >
                <Italic />
              </Button>
              <Button variant="outline" size="sm" disabled title={NOT_AVAILABLE}>
                <Underline />
              </Button>
            </ButtonGroup>

            {/* Right  */}
            {/* Text alignment: the same lines as Position's Align (the key's insets and centre). */}
            <ButtonGroup className='h-8' aria-label="Text alignment">
              {TEXT_ALIGN_BUTTONS.map(({ mode, label, Icon }) => (
                <Button
                  key={mode} variant="outline" size="sm" aria-label={label} title={geometryHint ?? label}
                  disabled={!canMeasure}
                  onClick={() => applyPatches(alignGroups(metrics, mode))}
                >
                  <Icon />
                </Button>
              ))}
            </ButtonGroup>
          </div>

        </div>
    </>

  const pictureSection = <>
        {/* Picture: add one to the selected key, or replace and place the selected ones */}
        <div className='space-y-2  p-3 border-b border-gray-300'>
          <div>
            <h1 className='text-black font-semibold text-sm'>Picture</h1>
            <p className='text-xs text-muted-foreground'>
              {onlyImage ? onlyImage.name || 'Picture' : selectedImages.length > 0 ? `${selectedImages.length} picture${selectedImages.length === 1 ? '' : 's'} on the selection` : 'Select one key to put a picture on it'}
            </p>
          </div>
          {onlyImage && (
            <div className='rounded-md border border-gray-300 bg-gray-100 p-1' data-testid="picture-preview">
              <svg viewBox={`0 0 ${onlyImage.width} ${onlyImage.height}`} className='block h-24 w-full' role="img" aria-label={`Preview of ${onlyImage.name || 'the picture'}`}>
                <image href={onlyImage.src} width={onlyImage.width} height={onlyImage.height} />
              </svg>
              <p className='pt-1 text-center text-xs text-muted-foreground'>{onlyImage.width} × {onlyImage.height} px</p>
            </div>
          )}
          <div className='flex gap-1.5'>
            <Button
              variant="outline" size="sm" className='flex-1' disabled={!canPickPicture}
              title={canPickPicture ? 'PNG, JPEG or WebP. Large pictures are scaled down to print resolution.' : 'Select one key first'}
              onClick={pickPicture}
            >
              <ImagePlus /> {onlyImage ? 'Replace picture' : 'Add picture'}
            </Button>
            {selectedImages.length > 0 && (
              <Button
                variant="outline" size="sm"
                aria-label={selectedImages.length === 1 ? 'Delete picture' : 'Delete pictures'}
                title={selectedImages.length === 1 ? 'Delete this picture (one undo step)' : `Delete these ${selectedImages.length} pictures (one undo step)`}
                onClick={() => { if (design) removeLayers(editorStore, design, imageIds) }}
              >
                <Trash2 />
              </Button>
            )}
          </div>
          <input
            ref={pictureRef}
            type="file"
            accept={PICTURE_ACCEPT}
            hidden
            aria-label="Picture file"
            data-testid="picture-upload"
            onChange={onPictureFile}
          />
          <ButtonGroup className='h-8 w-full'>
            <Button
              variant="outline" size="sm" className='flex-1' disabled={selectedImages.length === 0}
              title="Show the whole picture inside the key"
              onClick={() => { if (design) applyPatches(placePictures(selectedImages, design, 'fit')) }}
            >
              <Minimize /> Fit
            </Button>
            <Button
              variant="outline" size="sm" className='flex-1' disabled={selectedImages.length === 0}
              title="Cover the whole key; the key's outline crops the rest"
              onClick={() => { if (design) applyPatches(placePictures(selectedImages, design, 'fill')) }}
            >
              <Maximize /> Fill
            </Button>
          </ButtonGroup>
        </div>
    </>

  const iconsSection = <>
        {/* Icons: replace the selected keys' icons with lucide icons */}
        <div className='space-y-2  p-3 border-b border-gray-300'>
          <h1 className='text-black font-semibold text-sm'>Icons</h1>
          <IconPicker icons={selectedIcons} overrides={overrides} />
        </div>
    </>

  const done = (
    <Button variant="ghost" size="xs" onClick={() => editorStore.getState().clearSelection()} title="Deselect (Escape)">
      Done
    </Button>
  )
  const header = (title: string, detail: string, withDone: boolean) => (
    <div className='flex items-start justify-between gap-2 border-b border-gray-300 bg-gray-50 px-3 py-2' data-testid="panel-header">
      <div className='min-w-0'>
        <h1 className='truncate text-sm font-semibold text-black'>{title}</h1>
        <p className='text-xs text-muted-foreground'>{detail}</p>
      </div>
      {withDone && done}
    </div>
  )

  type Section = [string, React.ReactNode]
  const sections: Section[] = boardSelected
    ? [
      ['header', header('Board picture', 'Drag on any key to move it; the arrow keys nudge it and Delete removes it.', true)],
      ['board', <BoardPictureSection key="board" design={design} />],
    ]
    : !hasKeys
      ? [
        ['header', header('Whole keyboard', 'These apply to every key. Click a keycap to edit it, or drag across empty canvas to select several.', false)],
        ['colours', keyboardColorsSection],
        ['board', <BoardPictureSection key="board" design={design} />],
      ]
      : [
        ['header', keys.length === 1
          ? header(selectionName ?? 'Selection', '1 keycap selected', true)
          : header(`${keys.length} keycaps selected`, 'Each change applies to all of them.', true)],
        // What was clicked comes first, so its controls need no scrolling.
        ...(onlyIcons ? [['icons', iconsSection] as Section] : []),
        ...(onlyImages ? [['picture', pictureSection] as Section] : []),
        ...(keySelected ? [['key-fill', keyFillSection] as Section] : []),
        ...(!onlyImages ? [['fill', fillSection] as Section] : []),
        ...(onlyLegends ? [['typography', typographySection] as Section] : []),
        ['position', positionSection],
        ['layout', layoutSection],
        ...(onlyImages ? [['fill', fillSection] as Section] : []),
        ...(!onlyLegends && hasLegends ? [['typography', typographySection] as Section] : []),
        ...(!onlyIcons && selectedIcons.length > 0 ? [['icons', iconsSection] as Section] : []),
        ...(!onlyImages && (canPickPicture || selectedImages.length > 0) ? [['picture', pictureSection] as Section] : []),
      ]

  return (
    <div className='bg-white w-64 border-l border-gray-300 h-dvh rounded-lg shadow-lg flex flex-col overflow-hidden'>
      <div className='flex-1 min-h-0 overflow-y-auto' data-testid="panel-scroll">
        {sections.map(([name, node]) => <React.Fragment key={name}>{node}</React.Fragment>)}
      </div>
      {/* Always in reach, whatever the panel shows. */}
      <div className='shrink-0 border-t border-gray-300 bg-white p-3' data-testid="cart-bar">
        <Button className='w-full'>
          Add to Cart
        </Button>
      </div>
    </div>
  )
}

export default RightBar
