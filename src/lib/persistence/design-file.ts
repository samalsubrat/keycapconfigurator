import type { AddedLayer, BoardPicture, ElementOverrides, ElementStyleOverride, KeycapProfile, KeyLayers, LayerEdits, SVGTheme } from '@/app/types'
import { base64Bytes, base64ToBytes } from '@/lib/base64'
import { BOARD_PICTURE_LIMITS } from '@/lib/board-picture'
import { inspectFontBytes, MAX_SAVED_FONT_BYTES, MAX_SAVED_FONTS, savedFontsOf, type SavedFont } from '@/lib/fonts/font-store'
import { isIconName } from '@/lib/icons/lucide'
import { MAX_DESIGN_PICTURE_BYTES, pictureBytes, pictureProblem } from '@/lib/images/picture-data'
import { DEFAULT_KEYBOARD, keyOfSubLegend, subLegendId, type KeyboardSettings } from '@/lib/keyboard/apply'
import { positionOfKey } from '@/lib/keyboard/board'
import { layoutById } from '@/lib/keyboard/layouts'
import { composeDesign, MAX_ADDED_LAYERS, parseAddedId, pictureLayer } from '@/lib/layers'
import { DEFAULT_PROFILE, isKeycapProfile } from '@/lib/profiles'
import type { DesignModel } from '@/lib/svg/design-model'

/**
 * The saved form of a design: what autosave keeps in the browser and what
 * "Download design" writes. One format serves both, so a downloaded file and
 * a restored session can never disagree.
 *
 * Only the document is saved (name, theme, overrides, layer changes with
 * their pictures, Language and Sub-legend, keycap profile, board picture),
 * with the uploaded fonts it uses.
 * Selection, hidden layers, the active page and undo history are view state
 * and stay out.
 *
 * Versions: 1 had no `layers`; 2 added it; 3 added `keyboard`; 4 added
 * `profile` and `boardPicture`; 5 added `fonts`.
 */

export const DESIGN_FILE_FORMAT = 'keycap-configurator.design'
/** Bump when the shape changes, and add a step to `migrate`. */
export const DESIGN_FILE_VERSION = 5

export interface SavedDesign {
  name: string
  theme: SVGTheme
  overrides: ElementOverrides
  layers: LayerEdits
  keyboard: KeyboardSettings
  profile: KeycapProfile
  boardPicture: BoardPicture | null
  /** The uploaded fonts the design uses, so it opens with them anywhere. */
  fonts: SavedFont[]
}

interface DesignFileV5 extends SavedDesign {
  format: typeof DESIGN_FILE_FORMAT
  version: 5
}

/** Font families the design names: the theme's and those of every legend override. */
export function familiesUsed(theme: SVGTheme, overrides: ElementOverrides): Set<string> {
  const families = new Set([theme.fontFamily])
  for (const override of Object.values(overrides)) if (override.fontFamily) families.add(override.fontFamily)
  return families
}

/**
 * The saved part of the editor's state: what autosave and "Save file" write,
 * with the uploaded fonts of the families it uses (font-store.ts).
 */
export function savedDesignOf(state: Omit<SavedDesign, 'name' | 'fonts'> & { designName: string }): SavedDesign {
  return {
    name: state.designName,
    theme: state.theme,
    overrides: state.overrides,
    layers: state.layers,
    keyboard: state.keyboard,
    profile: state.profile,
    boardPicture: state.boardPicture,
    fonts: savedFontsOf(familiesUsed(state.theme, state.overrides)),
  }
}

export type ElementKind = 'key' | 'legend' | 'icon' | 'image'
/** What an override id refers to in a design, or null if it is not there. */
export type ElementKindOf = (id: string) => ElementKind | null

/**
 * The kind of each id in a design. A key's sub-legend id counts as a legend
 * even while the Sub-legend setting is off, so its edits survive switching
 * sub-legends off and on.
 */
export function elementKindOf(model: DesignModel): ElementKindOf {
  return id => model.keyById.has(id) ? 'key'
    : model.legendById.has(id) ? 'legend'
      : model.iconById.has(id) ? 'icon'
        : model.imageById.has(id) ? 'image'
          : keyOfSubLegend(id) !== null && model.keyById.has(keyOfSubLegend(id) ?? '') ? 'legend'
            : null
}

export function serializeDesign(design: SavedDesign): string {
  const file: DesignFileV5 = {
    format: DESIGN_FILE_FORMAT,
    version: 5,
    name: design.name,
    theme: design.theme,
    overrides: design.overrides,
    layers: design.layers,
    keyboard: design.keyboard,
    profile: design.profile,
    boardPicture: design.boardPicture,
    fonts: design.fonts,
  }
  return JSON.stringify(file, null, 2)
}

export type ParseResult =
  | {
    ok: true
    design: SavedDesign
    /** Ids (of overrides, of keys with layer changes, of removed layers) that are not in the current artwork and were left out. */
    droppedIds: string[]
  }
  | { ok: false; error: string }

const HEX = /^#[0-9a-fA-F]{6}$/
const MAX_NAME = 200
const MAX_TEXT = 200

type Check = (value: unknown) => boolean
const isColour = (v: unknown): v is string => typeof v === 'string' && HEX.test(v)
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isPositive = (v: unknown): v is number => isFiniteNumber(v) && v > 0
const isWeight = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 1000
const isFamily = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= MAX_NAME
const isBoolean: Check = v => typeof v === 'boolean'

const OVERRIDE_FIELDS: Record<keyof ElementStyleOverride, Check> = {
  fill: isColour,
  opacity: v => isFiniteNumber(v) && v >= 0 && v <= 100,
  fontFamily: isFamily,
  fontWeight: isWeight,
  fontSize: isPositive,
  fontStyle: v => v === 'normal' || v === 'italic',
  text: v => typeof v === 'string' && v.length <= MAX_TEXT,
  dx: isFiniteNumber,
  dy: isFiniteNumber,
  rotation: isFiniteNumber,
  flipX: isBoolean,
  flipY: isBoolean,
  scaleX: isPositive,
  scaleY: isPositive,
  icon: v => typeof v === 'string' && isIconName(v),
}

const PLACEMENT_FIELDS = ['opacity', 'dx', 'dy', 'rotation', 'flipX', 'flipY', 'scaleX', 'scaleY']

/** Override fields each kind of element takes (README, "Element ids"). */
const FIELDS_OF: Record<ElementKind, ReadonlySet<string>> = {
  key: new Set(['fill']),
  icon: new Set(['icon', 'fill', ...PLACEMENT_FIELDS]),
  image: new Set(PLACEMENT_FIELDS),
  legend: new Set(Object.keys(OVERRIDE_FIELDS).filter(name => name !== 'icon')),
}

const KIND_NAME: Record<ElementKind, string> = { key: 'a key', legend: 'a legend', icon: 'an icon', image: 'a picture' }

const THEME_FIELD_NAMES: ReadonlySet<string> = new Set<keyof SVGTheme>([
  'accentColor', 'modifierColor', 'alphaColor', 'navColor', 'fontFamily', 'fontWeight',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isOverrideField(name: string): name is keyof ElementStyleOverride {
  return Object.hasOwn(OVERRIDE_FIELDS, name)
}

class Invalid extends Error {}

/** Bring an older file up to the current version, one step per version. */
function migrate(file: Record<string, unknown>, version: number): Record<string, unknown> {
  let current = file
  let v = version
  if (v === 1) {
    // Version 1 had no layer changes.
    if (Object.hasOwn(current, 'layers')) throw new Invalid('unknown field "layers"')
    current = { ...current, version: 2, layers: {} }
    v = 2
  }
  if (v === 2) {
    // Version 2 had no Language or Sub-legend: the artwork's own legends, no sub-legends.
    if (Object.hasOwn(current, 'keyboard')) throw new Invalid('unknown field "keyboard"')
    current = { ...current, version: 3, keyboard: { ...DEFAULT_KEYBOARD } }
    v = 3
  }
  if (v === 3) {
    // Version 3 had no keycap profile (the default one) and no board picture.
    for (const name of ['profile', 'boardPicture']) {
      if (Object.hasOwn(current, name)) throw new Invalid(`unknown field "${name}"`)
    }
    current = { ...current, version: 4, profile: DEFAULT_PROFILE, boardPicture: null }
    v = 4
  }
  if (v === 4) {
    // Version 4 kept no fonts.
    if (Object.hasOwn(current, 'fonts')) throw new Invalid('unknown field "fonts"')
    current = { ...current, version: 5, fonts: [] }
    v = 5
  }
  if (v === DESIGN_FILE_VERSION) return current
  throw new Invalid(`no migration from version ${version}`)
}

function readTheme(value: unknown): SVGTheme {
  if (!isRecord(value)) throw new Invalid('"theme" must be an object')
  for (const name of Object.keys(value)) {
    if (!THEME_FIELD_NAMES.has(name)) throw new Invalid(`theme has an unknown field "${name}"`)
  }
  const read = <T>(name: keyof SVGTheme, guard: (v: unknown) => v is T): T => {
    const v = value[name]
    if (!guard(v)) throw new Invalid(`theme.${name} is missing or invalid`)
    return v
  }
  return {
    accentColor: read('accentColor', isColour),
    modifierColor: read('modifierColor', isColour),
    alphaColor: read('alphaColor', isColour),
    navColor: read('navColor', isColour),
    fontFamily: read('fontFamily', isFamily),
    fontWeight: read('fontWeight', isWeight),
  }
}

function readOverrides(value: unknown, kindOf: ElementKindOf): { overrides: ElementOverrides; droppedIds: string[] } {
  if (!isRecord(value)) throw new Invalid('"overrides" must be an object')
  const overrides: ElementOverrides = {}
  const droppedIds: string[] = []
  for (const [id, raw] of Object.entries(value)) {
    if (!isRecord(raw)) throw new Invalid(`overrides["${id}"] must be an object`)
    const kind = kindOf(id)
    if (kind === null) {
      droppedIds.push(id)
      continue
    }
    const override: ElementStyleOverride = {}
    for (const [name, v] of Object.entries(raw)) {
      if (!isOverrideField(name)) throw new Invalid(`overrides["${id}"] has an unknown field "${name}"`)
      if (!FIELDS_OF[kind].has(name)) throw new Invalid(`overrides["${id}"].${name} does not apply to ${KIND_NAME[kind]}`)
      if (!OVERRIDE_FIELDS[name](v)) throw new Invalid(`overrides["${id}"].${name} is invalid`)
      Object.assign(override, { [name]: v })
    }
    if (Object.keys(override).length > 0) overrides[id] = override
  }
  return { overrides, droppedIds }
}

const KEY_LAYER_FIELDS = ['added', 'removed', 'order']
/** More ids than any key's layer lists can hold. */
const MAX_LAYER_IDS = 200

function readIds(value: unknown, where: string): string[] {
  if (!Array.isArray(value) || value.length > MAX_LAYER_IDS) throw new Invalid(`${where} must be a list of ids`)
  const ids: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || ids.includes(item)) throw new Invalid(`${where} must be a list of different ids`)
    ids.push(item)
  }
  return ids
}

function readAddedLayer(value: unknown, keyId: string, where: string): AddedLayer {
  if (!isRecord(value)) throw new Invalid(`${where} must be an object`)
  const { id, kind } = value
  if (typeof id !== 'string' || parseAddedId(id)?.keyId !== keyId) throw new Invalid(`${where}.id is not a layer id of ${keyId}`)
  const fields = kind === 'image' ? ['id', 'kind', 'src', 'width', 'height', 'name'] : ['id', 'kind']
  for (const name of Object.keys(value)) {
    if (!fields.includes(name)) throw new Invalid(`${where} has an unknown field "${name}"`)
  }
  if (kind === 'text' || kind === 'icon') return { id, kind }
  if (kind !== 'image') throw new Invalid(`${where}.kind is invalid`)
  const { src, width, height, name } = value
  if (typeof src !== 'string' || !isFiniteNumber(width) || !isFiniteNumber(height) || typeof name !== 'string') {
    throw new Invalid(`${where} is not a complete picture`)
  }
  const layer = pictureLayer(id, { src, width, height, name })
  const problem = pictureProblem(layer)
  if (problem) throw new Invalid(`${where} cannot be used: ${problem}`)
  return layer
}

function readLayers(value: unknown, base: DesignModel): { layers: LayerEdits; droppedIds: string[] } {
  if (!isRecord(value)) throw new Invalid('"layers" must be an object')
  const layers: LayerEdits = {}
  const droppedIds: string[] = []
  let pictureTotal = 0
  for (const [keyId, raw] of Object.entries(value)) {
    const where = `layers["${keyId}"]`
    if (!isRecord(raw)) throw new Invalid(`${where} must be an object`)
    for (const name of Object.keys(raw)) {
      if (!KEY_LAYER_FIELDS.includes(name)) throw new Invalid(`${where} has an unknown field "${name}"`)
    }
    const key = base.keyById.get(keyId)
    if (!key) {
      droppedIds.push(keyId)
      continue
    }
    const entry: KeyLayers = {}

    if (raw.added !== undefined) {
      if (!Array.isArray(raw.added) || raw.added.length > MAX_ADDED_LAYERS) {
        throw new Invalid(`${where}.added must be a list of at most ${MAX_ADDED_LAYERS} layers`)
      }
      const added: AddedLayer[] = []
      raw.added.forEach((item: unknown, i: number) => {
        const layer = readAddedLayer(item, keyId, `${where}.added[${i}]`)
        if (added.some(other => other.id === layer.id)) throw new Invalid(`${where}.added has "${layer.id}" twice`)
        if (layer.kind === 'image') pictureTotal += pictureBytes(layer.src)
        added.push(layer)
      })
      if (added.length > 0) entry.added = added
    }

    // A key that types a character may have its sub-legend removed, whatever the Sub-legend setting.
    const own = new Set([...key.legendIds, ...key.icons.map(icon => icon.id), ...(positionOfKey(key.id) ? [subLegendId(key.id)] : [])])
    if (raw.removed !== undefined) {
      const removed: string[] = []
      for (const id of readIds(raw.removed, `${where}.removed`)) {
        if (own.has(id)) removed.push(id)
        else droppedIds.push(id)
      }
      if (removed.length > 0) entry.removed = removed
    }

    if (raw.order !== undefined) {
      // An order may name layers that no longer exist; they are simply not in it.
      const present = new Set([...own, ...(entry.added ?? []).map(layer => layer.id)])
      for (const id of entry.removed ?? []) present.delete(id)
      const order = readIds(raw.order, `${where}.order`).filter(id => present.has(id))
      if (order.length > 0) entry.order = order
    }

    if (Object.keys(entry).length > 0) layers[keyId] = entry
  }
  if (pictureTotal > MAX_DESIGN_PICTURE_BYTES) throw new Invalid('the pictures are larger than a design can hold')
  return { layers, droppedIds }
}

const MAX_LAYOUT_ID = 100

/**
 * The Language and Sub-legend settings. A layout this version of the app
 * does not have is switched off and listed with the left-out ids.
 */
function readKeyboard(value: unknown): { keyboard: KeyboardSettings; droppedIds: string[] } {
  if (!isRecord(value)) throw new Invalid('"keyboard" must be an object')
  for (const name of Object.keys(value)) {
    if (name !== 'language' && name !== 'subLegend') throw new Invalid(`keyboard has an unknown field "${name}"`)
  }
  const droppedIds: string[] = []
  const read = (name: 'language' | 'subLegend'): string | null => {
    const v = value[name]
    if (v === null) return null
    if (typeof v !== 'string' || v === '' || v.length > MAX_LAYOUT_ID) throw new Invalid(`keyboard.${name} must be a layout id or null`)
    if (layoutById(v)) return v
    droppedIds.push(v)
    return null
  }
  return { keyboard: { language: read('language'), subLegend: read('subLegend') }, droppedIds }
}

const MAX_PROFILE_ID = 100

/**
 * The keycap profile. A profile this version of the app does not have is
 * replaced by the default one and listed with the left-out ids.
 */
function readProfile(value: unknown): { profile: KeycapProfile; droppedIds: string[] } {
  if (isKeycapProfile(value)) return { profile: value, droppedIds: [] }
  if (typeof value !== 'string' || value === '' || value.length > MAX_PROFILE_ID) throw new Invalid('"profile" must be a keycap profile')
  return { profile: DEFAULT_PROFILE, droppedIds: [value] }
}

const BOARD_PICTURE_FIELDS = ['src', 'width', 'height', 'name', 'box', 'opacity']
const BOX_FIELDS = ['x', 'y', 'w', 'h']

/** The board picture, or null. Its data is checked like any picture's, against the board picture's limits. */
function readBoardPicture(value: unknown): BoardPicture | null {
  if (value === null) return null
  if (!isRecord(value)) throw new Invalid('"boardPicture" must be an object or null')
  for (const name of Object.keys(value)) {
    if (!BOARD_PICTURE_FIELDS.includes(name)) throw new Invalid(`boardPicture has an unknown field "${name}"`)
  }
  const { src, width, height, name, box, opacity } = value
  if (typeof src !== 'string' || !isFiniteNumber(width) || !isFiniteNumber(height) || typeof name !== 'string') {
    throw new Invalid('boardPicture is not a complete picture')
  }
  if (!isRecord(box)) throw new Invalid('boardPicture.box must be an object')
  for (const field of Object.keys(box)) {
    if (!BOX_FIELDS.includes(field)) throw new Invalid(`boardPicture.box has an unknown field "${field}"`)
  }
  const { x, y, w, h } = box
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isPositive(w) || !isPositive(h)) {
    throw new Invalid('boardPicture.box must hold x, y and a positive w and h')
  }
  if (!isFiniteNumber(opacity) || opacity < 0 || opacity > 100) throw new Invalid('boardPicture.opacity must be from 0 to 100')
  const picture: BoardPicture = { src, width, height, name, box: { x, y, w, h }, opacity }
  const problem = pictureProblem(picture, BOARD_PICTURE_LIMITS)
  if (problem) throw new Invalid(`boardPicture cannot be used: ${problem}`)
  return picture
}

const FONT_FIELDS = ['family', 'weight', 'style', 'data']

/**
 * The saved fonts. Each must be a font file within the limits that really
 * is the variant it says (its own tables are read, as for an upload).
 */
function readFonts(value: unknown): SavedFont[] {
  if (!Array.isArray(value) || value.length > MAX_SAVED_FONTS) throw new Invalid(`"fonts" must be a list of at most ${MAX_SAVED_FONTS} fonts`)
  const fonts: SavedFont[] = []
  value.forEach((item: unknown, i: number) => {
    const where = `fonts[${i}]`
    if (!isRecord(item)) throw new Invalid(`${where} must be an object`)
    for (const name of Object.keys(item)) {
      if (!FONT_FIELDS.includes(name)) throw new Invalid(`${where} has an unknown field "${name}"`)
    }
    const { family, weight, style, data } = item
    if (!isFamily(family) || !isWeight(weight) || (style !== 'normal' && style !== 'italic') || typeof data !== 'string') {
      throw new Invalid(`${where} is not a complete font`)
    }
    if (base64Bytes(data) > MAX_SAVED_FONT_BYTES) throw new Invalid(`${where} is larger than ${MAX_SAVED_FONT_BYTES / 1_000_000} MB`)
    const bytes = base64ToBytes(data)
    if (!bytes || bytes.length === 0) throw new Invalid(`${where}.data is not base64`)
    let found
    try {
      found = inspectFontBytes(bytes.slice().buffer, family)
    } catch (err) {
      throw new Invalid(`${where} cannot be used: ${err instanceof Error ? err.message : String(err)}`)
    }
    if (found.family !== family || found.weight !== weight || found.style !== style) {
      throw new Invalid(`${where} is ${found.family} ${found.weight} ${found.style}, not ${family} ${weight} ${style}`)
    }
    if (fonts.some(f => f.family === family && f.weight === weight && f.style === style)) throw new Invalid(`${where} is saved twice`)
    fonts.push({ family, weight, style, data })
  })
  return fonts
}

/**
 * Read a saved design, checking every value. A file that is not a design,
 * comes from a newer version, or has a malformed value is refused as a whole
 * (nothing is half-applied). Overrides for elements the current artwork does
 * not have are left out and listed, so a design survives artwork changes.
 *
 * `base` is the parsed artwork. The file's own Language, Sub-legend and
 * layer changes are applied to it first, so overrides of added layers and
 * sub-legends are checked like any other.
 */
export function parseDesign(text: string, base: DesignModel): ParseResult {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false, error: 'The file is not valid JSON.' }
  }
  if (!isRecord(data) || data.format !== DESIGN_FILE_FORMAT) {
    return { ok: false, error: 'The file is not a keycap design.' }
  }
  const version = data.version
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, error: 'The design file has no valid version.' }
  }
  if (version > DESIGN_FILE_VERSION) {
    return { ok: false, error: `The design was saved by a newer version of the app (format ${version}).` }
  }
  try {
    const file = migrate(data, version)
    for (const name of Object.keys(file)) {
      if (!['format', 'version', 'name', 'theme', 'overrides', 'layers', 'keyboard', 'profile', 'boardPicture', 'fonts'].includes(name)) throw new Invalid(`unknown field "${name}"`)
    }
    const name = file.name
    if (typeof name !== 'string' || name.length > MAX_NAME) throw new Invalid('"name" must be text')
    const theme = readTheme(file.theme)
    const keyboard = readKeyboard(file.keyboard)
    const profile = readProfile(file.profile)
    const boardPicture = readBoardPicture(file.boardPicture)
    const fonts = readFonts(file.fonts)
    const read = readLayers(file.layers, base)
    const { overrides, droppedIds } = readOverrides(file.overrides, elementKindOf(composeDesign(base, read.layers, keyboard.keyboard)))
    return {
      ok: true,
      design: { name, theme, overrides, layers: read.layers, keyboard: keyboard.keyboard, profile: profile.profile, boardPicture, fonts },
      droppedIds: [...keyboard.droppedIds, ...profile.droppedIds, ...read.droppedIds, ...droppedIds],
    }
  } catch (err) {
    return { ok: false, error: `The design file is invalid: ${err instanceof Error ? err.message : String(err)}.` }
  }
}

/** A file name for a design: its name made safe, or a default. */
export function designFileName(name: string): string {
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return `${slug || 'keycap-design'}.json`
}
