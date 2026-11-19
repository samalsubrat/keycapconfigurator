import type { StoreApi } from 'zustand/vanilla'
import type { BoardPicture, PictureData } from '@/app/types'
import { cropPicture, loadPicture, type PixelRect } from '@/lib/images/load-picture'
import type { PictureLimits } from '@/lib/images/picture-data'
import type { DesignKey, DesignModel } from '@/lib/svg/design-model'
import type { Box } from '@/lib/svg/geometry'
import type { EditorState, PatchOptions } from '@/store/editor-store'

/**
 * The board picture: one picture laid over the whole keyboard. It is not a
 * layer of any key. Each key shows the part of it that lies under the key,
 * cropped to the key's outline and behind the key's own layers, so a single
 * artwork wraps the whole set. The template pages carry each key's part into
 * its slot with the key (placeOnTemplate), and the export cuts the picture
 * into one piece per key (boardPictureSlices), each cropped the same way.
 *
 * It is part of the document (`boardPicture`): adding, replacing, placing and
 * removing it are undo steps, and it is saved with the design.
 */

/** Layer id of the board picture on the design page (view state: shown, or hidden with the layer). */
export const BOARD_PICTURE_LAYER_ID = 'design:board-picture'

/**
 * A board picture is larger than a picture on one key: about 250 dpi across
 * a full-size board at 4096 pixels. Larger uploads are scaled down to fit.
 * The data stays within 3 MB (4 million characters as base64) because
 * browsers keep about 5.2 million characters per site, and the autosave must
 * still hold the design with its board picture.
 */
export const BOARD_PICTURE_LIMITS: PictureLimits = { side: 4096, bytes: 3_000_000 }

export type BoardPlacement = 'fit' | 'fill'

const round3 = (n: number): number => Math.round(n * 1000) / 1000

/** The area the keys cover: the union of their boxes, in design units. */
export function boardBounds(design: DesignModel): Box {
  if (design.keys.length === 0) return { x: 0, y: 0, w: 1, h: 1 }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const { box } of design.keys) {
    x0 = Math.min(x0, box.x)
    y0 = Math.min(y0, box.y)
    x1 = Math.max(x1, box.x + box.w)
    y1 = Math.max(y1, box.y + box.h)
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/**
 * Where a picture of this pixel size lies on the board, centred on it:
 * `fit` shows the whole picture inside the board, `fill` covers the whole
 * board (and the keys' outlines crop the rest). Proportions are kept.
 */
export function placeOnBoard(picture: { width: number; height: number }, bounds: Box, mode: BoardPlacement): Box {
  const scaleX = bounds.w / picture.width
  const scaleY = bounds.h / picture.height
  const scale = mode === 'fit' ? Math.min(scaleX, scaleY) : Math.max(scaleX, scaleY)
  const w = picture.width * scale
  const h = picture.height * scale
  return {
    x: round3(bounds.x + (bounds.w - w) / 2),
    y: round3(bounds.y + (bounds.h - h) / 2),
    w: round3(w),
    h: round3(h),
  }
}

/** Whether two boxes share some area (touching edges do not count). */
export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/** A new board picture covering the board. */
export function newBoardPicture(picture: PictureData, bounds: Box, opacity = 100): BoardPicture {
  return {
    src: picture.src,
    width: picture.width,
    height: picture.height,
    name: picture.name,
    box: placeOnBoard(picture, bounds, 'fill'),
    opacity,
  }
}

export interface BoardSlice {
  /** The pixels of the picture that cover the area: whole pixels, so the cut never resamples. */
  pixels: PixelRect
  /** Where those pixels lie, in design units. */
  box: Box
}

// Positions that are whole pixels up to rounding noise are taken as whole.
const EPSILON = 1e-6

/**
 * The part of the board picture that covers `area` (a key's box): the whole
 * pixels it touches, and where they lie. Null when the picture does not
 * reach the area.
 */
export function boardSlice(picture: BoardPicture, area: Box): BoardSlice | null {
  const { box } = picture
  const perUnitX = picture.width / box.w
  const perUnitY = picture.height / box.h
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v))
  const px0 = clamp(Math.floor((area.x - box.x) * perUnitX + EPSILON), picture.width)
  const px1 = clamp(Math.ceil((area.x + area.w - box.x) * perUnitX - EPSILON), picture.width)
  const py0 = clamp(Math.floor((area.y - box.y) * perUnitY + EPSILON), picture.height)
  const py1 = clamp(Math.ceil((area.y + area.h - box.y) * perUnitY - EPSILON), picture.height)
  if (px1 - px0 < 1 || py1 - py0 < 1) return null
  return {
    pixels: { x: px0, y: py0, w: px1 - px0, h: py1 - py0 },
    box: {
      x: box.x + px0 / perUnitX,
      y: box.y + py0 / perUnitY,
      w: (px1 - px0) / perUnitX,
      h: (py1 - py0) / perUnitY,
    },
  }
}

// ── Commands (each one undo step) ──────────────────────────

type Store = StoreApi<EditorState>

/** Show the board picture again if its layer was hidden (view state, not an undo step). */
function unhide(store: Store): void {
  const { hiddenIds, setHiddenIds } = store.getState()
  if (hiddenIds.includes(BOARD_PICTURE_LAYER_ID)) setHiddenIds(hiddenIds.filter(id => id !== BOARD_PICTURE_LAYER_ID))
}

/**
 * Read an image file and make it the board picture, covering the board
 * (`design` is the composed design). A picture already there is replaced;
 * its opacity is kept. A file that cannot be used is reported as a notice.
 */
export async function setBoardPictureFile(store: Store, design: DesignModel, file: File): Promise<boolean> {
  const result = await loadPicture(file, BOARD_PICTURE_LIMITS)
  if (!result.ok) {
    store.getState().setNotice({ kind: 'error', text: result.error })
    return false
  }
  const bounds = boardBounds(design)
  store.getState().applyPatch(draft => {
    draft.boardPicture = newBoardPicture(result.picture, bounds, draft.boardPicture?.opacity ?? 100)
  })
  unhide(store)
  return true
}

/** Whether the board picture itself is what is selected (selected from its layer). */
export function isBoardPictureSelected(selection: readonly string[]): boolean {
  return selection.length === 1 && selection[0] === BOARD_PICTURE_LAYER_ID
}

/** Remove the board picture (and take it out of the selection). Returns false if there was none. */
export function removeBoardPicture(store: Store): boolean {
  if (!store.getState().boardPicture) return false
  store.getState().applyPatch(draft => { draft.boardPicture = null })
  const { selection, select } = store.getState()
  if (selection.includes(BOARD_PICTURE_LAYER_ID)) select(selection.filter(id => id !== BOARD_PICTURE_LAYER_ID))
  return true
}

/** Fit the board picture inside the board, or make it cover the board. */
export function placeBoardPicture(store: Store, design: DesignModel, mode: BoardPlacement): void {
  const bounds = boardBounds(design)
  store.getState().applyPatch(draft => {
    if (draft.boardPicture) draft.boardPicture.box = placeOnBoard(draft.boardPicture, bounds, mode)
  })
}

/**
 * Move or resize the board picture (design units; the size must be
 * positive). Quick changes merge into one step; a canvas drag passes its own
 * gesture step.
 */
export function setBoardPictureBox(store: Store, box: Box, options: PatchOptions = { coalesceKey: 'board-picture:box' }): void {
  if (![box.x, box.y, box.w, box.h].every(Number.isFinite) || box.w <= 0 || box.h <= 0) return
  store.getState().applyPatch(
    draft => {
      if (draft.boardPicture) draft.boardPicture.box = { x: round3(box.x), y: round3(box.y), w: round3(box.w), h: round3(box.h) }
    },
    options,
  )
}

/** Set the board picture's opacity (0–100, clamped). */
export function setBoardPictureOpacity(store: Store, opacity: number): void {
  if (!Number.isFinite(opacity)) return
  const value = Math.min(100, Math.max(0, Math.round(opacity)))
  store.getState().applyPatch(
    draft => {
      if (draft.boardPicture) draft.boardPicture.opacity = value
    },
    { coalesceKey: 'board-picture:opacity' },
  )
}

// ── Export ──────────────────────────────────────────────────

/** One key's piece of the board picture, as written into the export. */
export interface BoardPictureSlice {
  /** The piece's own data, as a PNG data URL. */
  src: string
  /** Where it lies, in design units (the key's frame, before it is carried into its slot). */
  box: Box
  /** 0–100. */
  opacity: number
}

/**
 * Cut the board picture into one piece per key that it reaches, at its own
 * resolution and as PNG (so the cut loses nothing): each piece holds the
 * whole pixels under the key's box, and the export crops it to the key's
 * outline as on screen. Keys it does not reach get none.
 */
export async function boardPictureSlices(picture: BoardPicture, keys: readonly DesignKey[]): Promise<Map<string, BoardPictureSlice>> {
  const cuts = keys.flatMap(key => {
    const slice = overlaps(picture.box, key.box) ? boardSlice(picture, key.box) : null
    return slice ? [{ key, slice }] : []
  })
  if (cuts.length === 0) return new Map()
  const sources = await cropPicture(picture.src, cuts.map(cut => cut.slice.pixels), BOARD_PICTURE_LIMITS.bytes)
  return new Map(cuts.map((cut, i) => [cut.key.id, { src: sources[i], box: cut.slice.box, opacity: picture.opacity }]))
}
