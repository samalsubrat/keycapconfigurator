'use client'

import React, { createContext, memo, useContext } from 'react'
import { BOARD_PICTURE_LAYER_ID, overlaps } from '@/lib/board-picture'
import type { DesignKey } from '@/lib/svg/design-model'
import { useEditorStore, type EditorState } from '@/store/editor-store'

/**
 * The board picture on screen (src/lib/board-picture.ts). Each canvas holds
 * the picture once, in its <defs> (BoardPictureDef, under an id the canvas
 * provides through BoardPictureContext), and every key shows it through a
 * <use> cropped to the key's outline (BoardPictureSlice, in KeyContent). On a
 * template page the key's content is carried into its slot, and the key's
 * part of the picture with it.
 */

/** Id of the canvas's board picture definition; null outside a canvas that has one. */
export const BoardPictureContext = createContext<string | null>(null)

/** The board picture itself, for a canvas's <defs>. Nothing while there is none. */
export const BoardPictureDef = memo(function BoardPictureDef({ id }: { id: string }) {
  const picture = useEditorStore(s => s.boardPicture)
  if (!picture) return null
  const { x, y, w, h } = picture.box
  return (
    <image
      id={id}
      data-board-picture=""
      href={picture.src}
      x={x} y={y} width={w} height={h}
      preserveAspectRatio="none"
      opacity={picture.opacity !== 100 ? picture.opacity / 100 : undefined}
    />
  )
})

/** Whether the board picture is shown, and reaches this key. */
const showsOn = (s: EditorState, key: DesignKey): boolean =>
  s.boardPicture !== null && !s.hiddenIds.includes(BOARD_PICTURE_LAYER_ID) && overlaps(s.boardPicture.box, key.box)

/** Whether a key shows a part of the board picture on this canvas. */
export function useBoardPictureOn(key: DesignKey): boolean {
  const ref = useContext(BoardPictureContext)
  const shown = useEditorStore(s => showsOn(s, key))
  return ref !== null && shown
}

/** The part of the board picture under a key, cropped to the key's outline (`clipId`). */
export const BoardPictureSlice = memo(function BoardPictureSlice({ keyModel, clipId }: { keyModel: DesignKey; clipId: string }) {
  const ref = useContext(BoardPictureContext)
  if (!ref) return null
  return (
    <g data-board-picture-for={keyModel.id} clipPath={`url(#${clipId})`}>
      <use href={`#${ref}`} />
    </g>
  )
})
