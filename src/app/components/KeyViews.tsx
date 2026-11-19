'use client'

import React, { memo, useId } from 'react'
import { namespaceClass } from '@/lib/svg/css'
import { DESIGN_PREFIX, partId, type DesignIcon, type DesignImage, type DesignKey } from '@/lib/svg/design-model'
import { useIcon } from '@/lib/icons/lucide'
import { iconBox, iconFill, iconName, iconTransform, imageTransform, lucidePlacement } from '@/lib/selection'
import { LUCIDE_PRESENTATION, LucideShapes } from './LucideShapes'
import { SCREEN_STROKE_1, SCREEN_STROKE_2, SCREEN_STROKE_3 } from './screen-strokes'
import type { KeyTop } from '@/lib/svg/key-tops'
import { useEditorStore } from '@/store/editor-store'
import { BoardPictureSlice, useBoardPictureOn } from './BoardPictureView'
import LegendView from './LegendView'
import SvgNodeView from './SvgNodeView'

// Per-key components. Each subscribes to its own slice of the store, so an
// edit re-renders only the keys it touches.

/** The colour a key cap is drawn with: its override, else its theme colour, else the file's. */
const useCapFill = (keyModel: DesignKey): string => useEditorStore(
  s => s.overrides[keyModel.id]?.fill ?? (keyModel.themeColor ? s.theme[keyModel.themeColor] : keyModel.fill),
)

/** Whether a #rrggbb (or #rgb) colour is dark (relative luminance below one half). */
export function isDark(colour: string): boolean {
  const hex = colour.replace('#', '')
  const full = hex.length === 3 ? hex.split('').map(ch => ch + ch).join('') : hex
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return false
  const [r, g, b] = [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5
}

/**
 * The top face of a keycap (key-tops.ts): a rounded outline, light on a dark
 * cap and dark on a light one, with a faint tint, over a thin halo in the
 * other colour, so it shows on any cap colour and over pictures and legends.
 */
export const KeyTopOutline = memo(function KeyTopOutline({ keyModel, top }: { keyModel: DesignKey; top: KeyTop }) {
  const dark = isDark(useCapFill(keyModel))
  const ink = dark ? '#ffffff' : '#000000'
  const halo = dark ? '#000000' : '#ffffff'
  const { x, y, w, h } = top.box
  return (
    <g data-key-top-for={keyModel.id}>
      <rect
        data-key-top-halo={keyModel.id}
        x={x} y={y} width={w} height={h} rx={top.r}
        fill="none" className={SCREEN_STROKE_3}
        stroke={halo} strokeOpacity={0.5} strokeWidth={3} vectorEffect="non-scaling-stroke"
      />
      <rect
        data-key-top={keyModel.id}
        x={x} y={y} width={w} height={h} rx={top.r}
        fill={ink} fillOpacity={0.05}
        className={SCREEN_STROKE_1}
        stroke={ink} strokeOpacity={0.45} strokeWidth={1} vectorEffect="non-scaling-stroke"
      />
    </g>
  )
})

/** The keycap shape, filled with its override, theme or file colour. */
export const KeyCap = memo(function KeyCap({ keyModel }: { keyModel: DesignKey }) {
  const fill = useCapFill(keyModel)
  return (
    <path
      data-key-id={keyModel.id}
      className={namespaceClass(keyModel.className, DESIGN_PREFIX)}
      d={keyModel.node.attrs.d}
      style={{ fill, cursor: 'pointer' }}
    />
  )
})

interface IconViewProps {
  icon: DesignIcon
  keyModel: DesignKey
  /** Draw the selection outline (design page only). */
  showSelection: boolean
}

/**
 * One icon, drawn from the parsed tree plus its overrides (position, size,
 * colour), or as a lucide icon: when its override names one, or when it was
 * added in the editor (such an icon has no artwork of its own).
 */
export const IconView = memo(function IconView({ icon, keyModel, showSelection }: IconViewProps) {
  const override = useEditorStore(s => s.overrides[icon.id])
  const hidden = useEditorStore(s => s.hiddenIds.includes(icon.id))
  const selected = useEditorStore(s => showSelection && s.selection.includes(icon.id))
  const name = iconName(icon, override)
  const replacement = useIcon(name)
  const transform = iconTransform(icon, keyModel, override)
  const box = iconBox(icon, override)
  const { x, y, w, h } = box
  const opacity = override?.opacity !== undefined ? override.opacity / 100 : undefined
  // A replacement that failed to load falls back to the file's artwork (the panel shows the error).
  const lucide = replacement !== undefined && replacement.status !== 'error'
  return (
    <g
      data-icon-id={icon.id}
      transform={transform || undefined}
      style={{
        display: hidden ? 'none' : undefined,
        fillOpacity: lucide ? undefined : opacity,
        opacity: lucide ? opacity : undefined,
      }}
    >
      {!lucide && (
        <SvgNodeView node={icon.node} prefix={DESIGN_PREFIX} paint={override?.fill !== undefined ? { fill: override.fill } : undefined} />
      )}
      {replacement?.status === 'ready' && (
        <g
          data-lucide-icon={name}
          transform={lucidePlacement(box)}
          style={{ color: iconFill(icon, override) }}
          {...LUCIDE_PRESENTATION}
        >
          <LucideShapes node={replacement.node} />
        </g>
      )}
      {selected && (
        <rect
          data-outline-for={icon.id}
          x={x - 2} y={y - 2} width={w + 4} height={h + 4}
          className={SCREEN_STROKE_2}
          rx={3} fill="none" stroke="#3b82f6" strokeWidth={2} vectorEffect="non-scaling-stroke" pointerEvents="none"
        />
      )}
    </g>
  )
})

interface ImageViewProps {
  image: DesignImage
  keyModel: DesignKey
  /** Id of the clip path that crops the picture to its key's outline. */
  clipId: string
  /** Draw the selection outline (design page only). */
  showSelection: boolean
}

/**
 * One picture, stretched over its box and cropped to its key's outline. The
 * crop stays with the key: only the picture inside it moves, turns and scales.
 */
export const ImageView = memo(function ImageView({ image, keyModel, clipId, showSelection }: ImageViewProps) {
  const override = useEditorStore(s => s.overrides[image.id])
  const hidden = useEditorStore(s => s.hiddenIds.includes(image.id))
  const selected = useEditorStore(s => showSelection && s.selection.includes(image.id))
  const transform = imageTransform(image, keyModel, override) || undefined
  const { x, y, w, h } = image.box
  return (
    <g data-image-id={image.id} style={{ display: hidden ? 'none' : undefined }}>
      <g clipPath={`url(#${clipId})`}>
        <image
          href={image.src}
          x={x} y={y} width={w} height={h}
          preserveAspectRatio="none"
          transform={transform}
          opacity={override?.opacity !== undefined ? override.opacity / 100 : undefined}
        />
      </g>
      {selected && (
        <rect
          data-outline-for={image.id}
          transform={transform}
          x={x} y={y} width={w} height={h}
          className={SCREEN_STROKE_2}
          fill="none" stroke="#3b82f6" strokeWidth={2} vectorEffect="non-scaling-stroke" pointerEvents="none"
        />
      )}
    </g>
  )
})

interface KeyContentProps {
  keyModel: DesignKey
  /** Design page: clickable, with selection outlines. Template pages: neither. */
  interactive: boolean
}

/**
 * Everything printed on a key: its part of the board picture (at the back),
 * then its layers, painted back to front.
 */
export const KeyContent = memo(function KeyContent({ keyModel, interactive }: KeyContentProps) {
  const hidden = useEditorStore(s => s.hiddenIds.includes(keyModel.id))
  const board = useBoardPictureOn(keyModel)
  const clipId = useId()
  return (
    <g
      data-key-id={keyModel.id}
      style={{ display: hidden ? 'none' : undefined, cursor: interactive ? 'pointer' : undefined }}
    >
      {(keyModel.images.length > 0 || board) && (
        <clipPath id={clipId} data-key-clip={keyModel.id}>
          <path d={keyModel.node.attrs.d} />
        </clipPath>
      )}
      {board && <BoardPictureSlice keyModel={keyModel} clipId={clipId} />}
      {keyModel.parts.map(part => (
        part.kind === 'legend'
          ? <LegendView key={partId(part)} legend={part.legend} keyModel={keyModel} showSelection={interactive} />
          : part.kind === 'icon'
            ? <IconView key={partId(part)} icon={part.icon} keyModel={keyModel} showSelection={interactive} />
            : <ImageView key={partId(part)} image={part.image} keyModel={keyModel} clipId={clipId} showSelection={interactive} />
      ))}
    </g>
  )
})

/** Blue outline around a selected key. */
export const KeySelectionOutline = memo(function KeySelectionOutline({ keyModel }: { keyModel: DesignKey }) {
  const selected = useEditorStore(s => s.selection.includes(keyModel.id))
  if (!selected) return null
  const { x, y, w, h } = keyModel.box
  return (
    <rect
      data-selected-key={keyModel.id}
      x={x}
      y={y}
      width={w}
      height={h}
      rx={3}
      fill="none"
      stroke="#3b82f6"
      strokeWidth={2}
      className={SCREEN_STROKE_2}
      vectorEffect="non-scaling-stroke"
    />
  )
})
