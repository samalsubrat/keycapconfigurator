import type { StoreApi } from 'zustand/vanilla'
import type { AddedLayer, ElementStyleOverride, KeyLayers, LayerEdits, PictureData } from '@/app/types'
import { getLoadedFont } from '@/lib/fonts/font-store'
import { loadPicture } from '@/lib/images/load-picture'
import { MAX_DESIGN_PICTURE_BYTES, pictureBytes } from '@/lib/images/picture-data'
import { applyKeyboard, DEFAULT_KEYBOARD, type KeyboardSettings } from '@/lib/keyboard/apply'
import { alignGroups, measureGroups, type FontLookup } from '@/lib/legend-geometry'
import {
  DEFAULT_ARTWORK_FILL, defaultParts, keyName, partId,
  type DesignIcon, type DesignImage, type DesignKey, type DesignLegend, type DesignModel, type KeyPart,
} from '@/lib/svg/design-model'
import { centreOf } from '@/lib/svg/geometry'
import type { EditorState } from '@/store/editor-store'

/**
 * Layers of a key, as in a drawing program: text, icons and pictures can be
 * added to a key, any layer can be deleted, and layers can be restacked.
 *
 * The artwork file is never changed. The document keeps only what the user
 * did, per key (`LayerEdits`: layers added, artwork layers removed, a
 * stacking order). `composeDesign` applies that to the parsed artwork and
 * gives a design model of the same shape, so the canvas, the panels, the
 * template pages and the export need no second code path: an added text
 * layer is a legend, an added icon is an icon, and both are styled through
 * overrides under their own id like everything else.
 */

/** What a new text layer says, and its font size in SVG units. */
export const ADDED_TEXT = 'Text'
export const ADDED_TEXT_SIZE = 14
/** The lucide icon a new icon layer starts as, and the side of its live area in SVG units. */
export const ADDED_ICON = 'star'
export const ADDED_ICON_SIDE = 16
/** Layers that can be added to one key. */
export const MAX_ADDED_LAYERS = 20

const ADDED_ID = /^(.+)-add([1-9]\d*)$/

/** The key an added layer's id belongs to, and its number; null for any other id. */
export function parseAddedId(id: string): { keyId: string; n: number } | null {
  const m = ADDED_ID.exec(id)
  return m ? { keyId: m[1], n: Number(m[2]) } : null
}

export const addedLayerId = (keyId: string, n: number): string => `${keyId}-add${n}`

const round = (n: number): number => Math.round(n * 1000) / 1000

// ── Composing the design ────────────────────────────────────

function textLegend(key: DesignKey, id: string): DesignLegend {
  const c = centreOf(key.box)
  // Roughly centred for a typical font. Adding the layer centres it exactly
  // (addLayer), which needs the font to be loaded; this is where it sits otherwise.
  const anchor = {
    x: round(c.x - ADDED_TEXT.length * ADDED_TEXT_SIZE * 0.28),
    y: round(c.y + ADDED_TEXT_SIZE * 0.36),
  }
  return {
    id,
    node: { tag: 'text', attrs: { transform: `translate(${anchor.x} ${anchor.y})` }, children: [], text: ADDED_TEXT },
    text: ADDED_TEXT,
    className: '',
    fontSize: ADDED_TEXT_SIZE,
    anchor,
    origin: anchor,
    spans: [{ text: ADDED_TEXT, x: 0, y: 0, letterSpacing: 0, flows: false }],
    letterSpacing: 0,
    classFill: null,
    rowGroup: key.rowGroup,
    keyId: key.id,
  }
}

function lucideIcon(key: DesignKey, id: string): DesignIcon {
  const c = centreOf(key.box)
  return {
    id,
    keyId: key.id,
    node: { tag: 'g', attrs: {}, children: [], text: '' },
    box: { x: round(c.x - ADDED_ICON_SIDE / 2), y: round(c.y - ADDED_ICON_SIDE / 2), w: ADDED_ICON_SIDE, h: ADDED_ICON_SIDE },
    defaultFill: DEFAULT_ARTWORK_FILL,
    lucide: ADDED_ICON,
  }
}

function pictureImage(key: DesignKey, layer: Extract<AddedLayer, { kind: 'image' }>): DesignImage {
  // The whole picture, as large as fits inside the key, centred.
  const scale = Math.min(key.box.w / layer.width, key.box.h / layer.height)
  const w = round(layer.width * scale)
  const h = round(layer.height * scale)
  const c = centreOf(key.box)
  return {
    id: layer.id,
    keyId: key.id,
    box: { x: round(c.x - w / 2), y: round(c.y - h / 2), w, h },
    src: layer.src,
    width: layer.width,
    height: layer.height,
    name: layer.name,
  }
}

interface ComposedKey {
  key: DesignKey
  removedLegendIds: string[]
  removedIconIds: string[]
  addedLegends: DesignLegend[]
  addedIcons: DesignIcon[]
}

function composeKey(base: DesignModel, key: DesignKey, edits: KeyLayers): ComposedKey {
  const removed = new Set(edits.removed ?? [])
  const fileLegends = key.legendIds.flatMap(id => (removed.has(id) ? [] : base.legendById.get(id) ?? []))
  const fileIcons = key.icons.filter(icon => !removed.has(icon.id))

  const addedLegends: DesignLegend[] = []
  const addedIcons: DesignIcon[] = []
  const images: DesignImage[] = []
  // Added text and icons, in the order they were added: each new one goes in front.
  const addedParts: KeyPart[] = []
  for (const layer of edits.added ?? []) {
    if (layer.kind === 'text') {
      const legend = textLegend(key, layer.id)
      addedLegends.push(legend)
      addedParts.push({ kind: 'legend', legend })
    } else if (layer.kind === 'icon') {
      const icon = lucideIcon(key, layer.id)
      addedIcons.push(icon)
      addedParts.push({ kind: 'icon', icon })
    } else {
      images.push(pictureImage(key, layer))
    }
  }

  let parts: KeyPart[] = [...defaultParts(fileLegends, fileIcons, images), ...addedParts]
  if (edits.order) {
    const byId = new Map(parts.map(part => [partId(part), part]))
    const ordered = [...new Set(edits.order)].flatMap(id => byId.get(id) ?? [])
    const listed = new Set(ordered.map(partId))
    const unlisted = parts.filter(part => !listed.has(partId(part)))
    // Layers the order does not know (added after it was made) keep their default place.
    parts = [...unlisted.filter(part => part.kind === 'image'), ...ordered, ...unlisted.filter(part => part.kind !== 'image')]
  }

  const composed: DesignKey = {
    ...key,
    legendIds: [...fileLegends, ...addedLegends].map(legend => legend.id),
    icons: [...fileIcons, ...addedIcons],
    images,
    parts,
  }
  composed.name = keyName(composed, fileLegends)
  return {
    key: composed,
    removedLegendIds: key.legendIds.filter(id => removed.has(id)),
    removedIconIds: key.icons.filter(icon => removed.has(icon.id)).map(icon => icon.id),
    addedLegends,
    addedIcons,
  }
}

// A key's layer changes keep their identity while that key is not edited
// (the store updates immutably), so a composed key is built once and every
// other key keeps its objects: an edit re-renders only the key it touches.
const composedKeys = new WeakMap<KeyLayers, { base: DesignModel; baseKey: DesignKey; composed: ComposedKey }>()

/**
 * The design as edited: the parsed artwork with the Language and Sub-legend
 * settings applied (src/lib/keyboard/apply.ts), then each key's layer
 * changes. Returns the artwork itself when there are none.
 */
export function composeDesign(artwork: DesignModel, edits: LayerEdits, keyboard: KeyboardSettings = DEFAULT_KEYBOARD): DesignModel {
  const base = applyKeyboard(artwork, keyboard)
  if (!base.keys.some(key => Object.hasOwn(edits, key.id))) return base
  const legendById = new Map(base.legendById)
  const iconById = new Map(base.iconById)
  const imageById = new Map<string, DesignImage>()

  const keys = base.keys.map(key => {
    if (!Object.hasOwn(edits, key.id)) return key
    const keyEdits = edits[key.id]
    let entry = composedKeys.get(keyEdits)
    if (!entry || entry.base !== base || entry.baseKey !== key) {
      entry = { base, baseKey: key, composed: composeKey(base, key, keyEdits) }
      composedKeys.set(keyEdits, entry)
    }
    const { composed } = entry
    for (const id of composed.removedLegendIds) legendById.delete(id)
    for (const id of composed.removedIconIds) iconById.delete(id)
    for (const legend of composed.addedLegends) legendById.set(legend.id, legend)
    for (const icon of composed.addedIcons) iconById.set(icon.id, icon)
    for (const image of composed.key.images) imageById.set(image.id, image)
    return composed.key
  })

  return {
    ...base,
    keys,
    legends: [...legendById.values()],
    keyById: new Map(keys.map(key => [key.id, key])),
    legendById,
    iconById,
    imageById,
  }
}

/** The key a layer (legend, icon or picture) sits on. */
export function keyOfLayer(design: DesignModel, id: string): DesignKey | undefined {
  const keyId = design.legendById.get(id)?.keyId ?? design.iconById.get(id)?.keyId ?? design.imageById.get(id)?.keyId
  return keyId ? design.keyById.get(keyId) : undefined
}

/** Whether an id is a layer of the design: a legend, an icon or a picture, but not a key. */
export function isLayerId(design: DesignModel, id: string): boolean {
  return design.legendById.has(id) || design.iconById.has(id) || design.imageById.has(id)
}

// ── Editing (recipes on a draft of the layer edits) ─────────

/** Remove a key's entry, or its lists, once they are empty. */
function tidy(edits: LayerEdits, keyId: string): void {
  const entry = edits[keyId]
  if (!entry) return
  if (entry.added?.length === 0) delete entry.added
  if (entry.removed?.length === 0) delete entry.removed
  if (entry.order?.length === 0) delete entry.order
  if (!entry.added && !entry.removed && !entry.order) delete edits[keyId]
}

function nextAddedId(edits: LayerEdits, keyId: string): string {
  const taken = (edits[keyId]?.added ?? []).map(layer => parseAddedId(layer.id)?.n ?? 0)
  return addedLayerId(keyId, Math.max(0, ...taken) + 1)
}

function insertLayer(edits: LayerEdits, keyId: string, layer: AddedLayer): void {
  const entry = (edits[keyId] ??= {})
  ;(entry.added ??= []).push(layer)
}

/** A picture layer holding exactly the picture's stored fields. */
export function pictureLayer(id: string, picture: PictureData): Extract<AddedLayer, { kind: 'image' }> {
  return { id, kind: 'image', src: picture.src, width: picture.width, height: picture.height, name: picture.name }
}

/** Total file size of the pictures in the design. */
export function designPictureBytes(edits: LayerEdits): number {
  let total = 0
  for (const entry of Object.values(edits)) {
    for (const layer of entry.added ?? []) if (layer.kind === 'image') total += pictureBytes(layer.src)
  }
  return total
}

// ── Commands ────────────────────────────────────────────────

export type NewLayer = { kind: 'text' } | { kind: 'icon' } | { kind: 'image'; picture: PictureData }

type Store = StoreApi<EditorState>

const fail = (store: Store, text: string): null => {
  store.getState().setNotice({ kind: 'error', text })
  return null
}

/**
 * Add a layer to a key, as one undo step, and select it. Text and icons are
 * centred on the key; a picture is fitted inside it, behind the other layers.
 * Returns the new layer's id, or null (with a notice) when it cannot be added.
 */
export function addLayer(store: Store, design: DesignModel, keyId: string, layer: NewLayer, fontOf: FontLookup = getLoadedFont): string | null {
  const state = store.getState()
  const key = design.keyById.get(keyId)
  if (!key) return null
  if ((state.layers[keyId]?.added?.length ?? 0) >= MAX_ADDED_LAYERS) {
    return fail(store, `A key can hold ${MAX_ADDED_LAYERS} added layers. Delete one to add another.`)
  }
  if (layer.kind === 'image' && designPictureBytes(state.layers) + pictureBytes(layer.picture.src) > MAX_DESIGN_PICTURE_BYTES) {
    return fail(store, 'This design already holds as many pictures as it can. Delete one to add another.')
  }

  const id = nextAddedId(state.layers, keyId)
  const added: AddedLayer = layer.kind === 'image' ? pictureLayer(id, layer.picture) : { id, kind: layer.kind }

  // New text is centred on its key by measuring it, as the align buttons do.
  let override: ElementStyleOverride = {}
  if (added.kind === 'text') {
    const group = { key, legends: [textLegend(key, id)], icons: [], images: [] }
    const measured = measureGroups([group], state.overrides, state.theme, fontOf)
    if (measured.ok) {
      override = { ...alignGroups(measured.groups, 'hcenter').get(id), ...alignGroups(measured.groups, 'vcenter').get(id) }
    }
  }

  state.applyPatch(draft => {
    insertLayer(draft.layers, keyId, added)
    if (Object.keys(override).length > 0) draft.overrides[id] = override
  })
  store.getState().select(id)
  return id
}

/**
 * Delete layers (legends, icons, pictures), as one undo step: added layers
 * are taken out again, the artwork's own are marked removed. Their overrides
 * go with them. Key ids are ignored: a key itself cannot be deleted. The keys
 * of the deleted layers are selected afterwards. Returns false if nothing was
 * deleted.
 *
 * `design` is the composed design.
 */
export function removeLayers(store: Store, design: DesignModel, ids: readonly string[]): boolean {
  const targets = [...new Set(ids)].flatMap(id => {
    const key = isLayerId(design, id) ? keyOfLayer(design, id) : undefined
    return key ? [{ id, keyId: key.id }] : []
  })
  if (targets.length === 0) return false
  const state = store.getState()
  state.applyPatch(draft => {
    for (const { id, keyId } of targets) {
      const entry = (draft.layers[keyId] ??= {})
      const index = entry.added?.findIndex(layer => layer.id === id) ?? -1
      if (index !== -1) entry.added?.splice(index, 1)
      else if (!entry.removed?.includes(id)) (entry.removed ??= []).push(id)
      if (entry.order) entry.order = entry.order.filter(other => other !== id)
      delete draft.overrides[id]
      tidy(draft.layers, keyId)
    }
  })
  store.getState().select([...new Set(targets.map(target => target.keyId))])
  return true
}

export type StackDirection = 'forward' | 'backward'

/** Where a layer is in its key's stack: 0 is the back. Null for anything that is not a layer on a key. */
export function stackPosition(design: DesignModel, id: string): { key: DesignKey; index: number; count: number } | null {
  const key = isLayerId(design, id) ? keyOfLayer(design, id) : undefined
  if (!key) return null
  const index = key.parts.findIndex(part => partId(part) === id)
  return index === -1 ? null : { key, index, count: key.parts.length }
}

export function canMoveLayer(design: DesignModel, id: string, direction: StackDirection): boolean {
  const position = stackPosition(design, id)
  if (!position) return false
  return direction === 'forward' ? position.index < position.count - 1 : position.index > 0
}

/**
 * Move a layer one step forward (towards the front) or backward in its key's
 * stack, as one undo step. Returns false at either end.
 *
 * `design` is the composed design.
 */
export function moveLayer(store: Store, design: DesignModel, id: string, direction: StackDirection): boolean {
  const position = stackPosition(design, id)
  if (!position || !canMoveLayer(design, id, direction)) return false
  const order = position.key.parts.map(partId)
  const other = position.index + (direction === 'forward' ? 1 : -1)
  ;[order[position.index], order[other]] = [order[other], order[position.index]]
  const keyId = position.key.id
  store.getState().applyPatch(draft => {
    (draft.layers[keyId] ??= {}).order = order
  })
  return true
}

/**
 * Replace the picture of a picture layer, as one undo step. Its position,
 * size and rotation settings are kept. Returns false (with a notice when the
 * design is full) if it was not replaced.
 */
export function replacePicture(store: Store, id: string, picture: PictureData): boolean {
  const state = store.getState()
  const keyId = parseAddedId(id)?.keyId
  const current = keyId ? state.layers[keyId]?.added?.find(layer => layer.id === id) : undefined
  if (!keyId || current?.kind !== 'image') return false
  if (designPictureBytes(state.layers) - pictureBytes(current.src) + pictureBytes(picture.src) > MAX_DESIGN_PICTURE_BYTES) {
    fail(store, 'This design already holds as many pictures as it can. Delete one to add another.')
    return false
  }
  state.applyPatch(draft => {
    const added = draft.layers[keyId]?.added
    const index = added?.findIndex(layer => layer.id === id) ?? -1
    if (added && index !== -1) added[index] = pictureLayer(id, picture)
  })
  return true
}

/**
 * Read an image file and add it to a key as a picture layer. A file that
 * cannot be used is reported as a notice. Returns the new layer's id, or null.
 */
export async function addPictureFile(store: Store, design: DesignModel, keyId: string, file: File): Promise<string | null> {
  const result = await loadPicture(file)
  if (!result.ok) return fail(store, result.error)
  return addLayer(store, design, keyId, { kind: 'image', picture: result.picture })
}

/** Read an image file and put it in place of a picture layer's picture. */
export async function replacePictureFile(store: Store, id: string, file: File): Promise<boolean> {
  const result = await loadPicture(file)
  if (!result.ok) {
    fail(store, result.error)
    return false
  }
  return replacePicture(store, id, result.picture)
}
