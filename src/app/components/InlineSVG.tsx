'use client'

import React, { useRef, useEffect, useState } from 'react'
import { extractLayersFromSVG, type LayerNode, type ElementOverrides } from '../types'

// ── Color/Font configuration ────────────────────────────────
export interface SVGTheme {
  accentColor: string      // cls-1: ESC, arrows, Enter-area keys
  modifierColor: string    // cls-3: F-keys, Ctrl/Alt/Super, numpad top
  alphaColor: string       // cls-6: main alphanumeric keys
  navColor: string         // cls-7: nav cluster - Ins/Home/PgUp etc.
  fontFamily: string
  fontWeight: number
}

export const defaultTheme: SVGTheme = {
  accentColor: '#ffffff',
  modifierColor: '#ffffff',
  alphaColor: '#ffffff',
  navColor: '#ffffff',
  fontFamily: 'Inter',
  fontWeight: 600,
}

// ── InlineSVG component ─────────────────────────────────────
interface InlineSVGProps {
  src: string
  theme: SVGTheme
  className?: string
  hiddenElementIds?: Set<string>
  selectedKeycapId?: string | null
  elementOverrides?: ElementOverrides
  onLayersExtracted?: (layers: LayerNode[]) => void
  onKeycapDoubleClick?: (elementId: string) => void
  onCanvasClick?: () => void
}

const InlineSVG: React.FC<InlineSVGProps> = ({
  src, theme, className, hiddenElementIds,
  selectedKeycapId, elementOverrides,
  onLayersExtracted, onKeycapDoubleClick, onCanvasClick,
}) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const [svgContent, setSvgContent] = useState<string | null>(null)
  const elementMapRef = useRef<Map<string, Element>>(new Map())
  const layersExtractedRef = useRef(false)

  // Fetch SVG once
  useEffect(() => {
    let cancelled = false
    fetch(src)
      .then((res) => res.text())
      .then((text) => {
        if (!cancelled) setSvgContent(text)
      })
      .catch(console.error)
    return () => { cancelled = true }
  }, [src])

  // Inject SVG and apply theme
  useEffect(() => {
    if (!containerRef.current || !svgContent) return

    const parser = new DOMParser()
    const doc = parser.parseFromString(svgContent, 'image/svg+xml')
    const svg = doc.querySelector('svg')
    if (!svg) return

    svg.setAttribute('width', '100%')
    svg.setAttribute('height', '100%')
    svg.style.display = 'block'

    applyColorOverrides(svg, theme)
    applyFontOverrides(svg, theme)

    containerRef.current.innerHTML = ''
    containerRef.current.appendChild(svg)

    // Extract layers only once after first injection
    if (!layersExtractedRef.current && onLayersExtracted) {
      const { layers, elementMap } = extractLayersFromSVG(svg)
      elementMapRef.current = elementMap
      onLayersExtracted(layers)
      layersExtractedRef.current = true
    } else {
      // Re-tag elements for the new DOM
      retagElements(svg, elementMapRef.current)
    }

    // ── Double-click handler on text elements ──
    const allTagged = svg.querySelectorAll('[data-layer-id]')
    allTagged.forEach((el) => {
      const textEl = el as SVGElement
      textEl.style.cursor = 'pointer'
      textEl.addEventListener('dblclick', (e) => {
        e.stopPropagation()
        const id = textEl.getAttribute('data-layer-id')
        if (id && onKeycapDoubleClick) {
          onKeycapDoubleClick(id)
        }
      })
    })

    // A keycap is made of a background path plus its text legend.  When the
    // background is double-clicked, select the closest legend so either part
    // of the cap opens the same individual-keycap inspector.
    svg.addEventListener('dblclick', (e) => {
      const target = e.target as Element
      if (target.closest('[data-layer-id]')) return

      const viewBox = svg.viewBox.baseVal
      const bounds = svg.getBoundingClientRect()
      if (!bounds.width || !bounds.height) return
      const x = viewBox.x + ((e.clientX - bounds.left) / bounds.width) * viewBox.width
      const y = viewBox.y + ((e.clientY - bounds.top) / bounds.height) * viewBox.height

      let closestId: string | null = null
      let closestDistance = Number.POSITIVE_INFINITY
      allTagged.forEach((el) => {
        try {
          const box = (el as SVGGraphicsElement).getBBox()
          const dx = x - (box.x + box.width / 2)
          const dy = y - (box.y + box.height / 2)
          const distance = dx * dx + dy * dy
          if (distance < closestDistance) {
            closestDistance = distance
            closestId = el.getAttribute('data-layer-id')
          }
        } catch {
          // Ignore non-rendered text elements.
        }
      })
      if (closestId) onKeycapDoubleClick?.(closestId)
    })

    // ── Click on canvas background to deselect ──
    svg.addEventListener('click', (e) => {
      const target = e.target as Element
      // Only deselect if clicking svg root or non-text background elements
      if (!target.closest('[data-layer-id]')) {
        onCanvasClick?.()
      }
    })
  }, [svgContent, theme, onLayersExtracted, onKeycapDoubleClick, onCanvasClick])

  // Apply visibility whenever hiddenElementIds changes
  useEffect(() => {
    if (!containerRef.current) return
    const svg = containerRef.current.querySelector('svg')
    if (!svg) return

    const allTagged = svg.querySelectorAll('[data-layer-id]')
    allTagged.forEach((el) => {
      const id = el.getAttribute('data-layer-id')
      if (!id) return
      const htmlEl = el as SVGElement
      if (hiddenElementIds?.has(id)) {
        htmlEl.style.display = 'none'
      } else {
        htmlEl.style.display = ''
      }
    })
  }, [hiddenElementIds])

  // Apply selection highlight
  useEffect(() => {
    if (!containerRef.current) return
    const svg = containerRef.current.querySelector('svg')
    if (!svg) return

    // Remove all existing outlines
    svg.querySelectorAll('[data-outline-for]').forEach(el => el.remove())

    if (!selectedKeycapId) return

    const textEl = svg.querySelector(`[data-layer-id="${selectedKeycapId}"]`) as SVGGraphicsElement | null
    if (!textEl) return

    try {
      const bbox = textEl.getBBox()
      const pad = 4
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
      rect.setAttribute('x', String(bbox.x - pad))
      rect.setAttribute('y', String(bbox.y - pad))
      rect.setAttribute('width', String(bbox.width + pad * 2))
      rect.setAttribute('height', String(bbox.height + pad * 2))
      rect.setAttribute('rx', '3')
      rect.setAttribute('fill', 'none')
      rect.setAttribute('stroke', '#3b82f6')
      rect.setAttribute('stroke-width', '2')
      rect.setAttribute('data-outline-for', selectedKeycapId)
      rect.setAttribute('transform', textEl.getAttribute('transform') || '')
      textEl.parentElement?.insertBefore(rect, textEl)
    } catch {
      // getBBox can throw if element is hidden
    }
  }, [selectedKeycapId, theme]) // re-run after theme since theme rebuilds DOM

  // Apply per-element style overrides
  useEffect(() => {
    if (!containerRef.current || !elementOverrides || elementOverrides.size === 0) return
    const svg = containerRef.current.querySelector('svg')
    if (!svg) return

    elementOverrides.forEach((override, id) => {
      const el = svg.querySelector(`[data-layer-id="${id}"]`) as SVGElement | null
      if (!el) return
      if (override.fill) el.style.fill = override.fill
      if (override.fontFamily) el.style.fontFamily = `${override.fontFamily}, sans-serif`
      if (override.fontWeight) el.style.fontWeight = String(override.fontWeight)
      if (override.fontSize) el.style.fontSize = `${override.fontSize}px`
      if (override.fontStyle) el.style.fontStyle = override.fontStyle
    })
  }, [elementOverrides, theme]) // re-run after theme since theme rebuilds DOM

  return <div ref={containerRef} className={className} />
}

// Re-tag elements after SVG re-injection (theme change)
function retagElements(svg: SVGSVGElement, oldMap: Map<string, Element>) {
  const texts = svg.querySelectorAll('text')
  const newMap = new Map<string, Element>()

  texts.forEach((text, idx) => {
    const elId = `svg-text-${idx}`
    text.setAttribute('data-layer-id', elId)
    newMap.set(elId, text)
  })

  // Update the ref in-place
  oldMap.clear()
  for (const [k, v] of newMap) oldMap.set(k, v)
}

function applyColorOverrides(svg: SVGSVGElement, theme: SVGTheme) {
  const styleEl = svg.querySelector('style')
  if (!styleEl) return
  let css = styleEl.textContent || ''

  css = css.replace(
    /\.cls-1\s*\{[^}]*fill:\s*#[0-9a-fA-F]+/,
    `.cls-1 {\n            fill: ${theme.accentColor}`
  )
  css = css.replace(
    /\.cls-3\s*\{[^}]*fill:\s*#[0-9a-fA-F]+/,
    `.cls-3 {\n            fill: ${theme.modifierColor}`
  )
  css = css.replace(
    /\.cls-6\s*\{[^}]*fill:\s*#[0-9a-fA-F]+/,
    `.cls-6 {\n            fill: ${theme.alphaColor}`
  )
  css = css.replace(
    /\.cls-7\s*\{[^}]*fill:\s*#[0-9a-fA-F]+/,
    `.cls-7 {\n            fill: ${theme.navColor}`
  )
  css = css.replace(
    /font-family:\s*[^;]+/g,
    `font-family: ${theme.fontFamily}-SemiBold, ${theme.fontFamily}`
  )
  css = css.replace(
    /font-weight:\s*\d+/g,
    `font-weight: ${theme.fontWeight}`
  )
  css = css.replace(
    /'wght'\s*\d+/g,
    `'wght' ${theme.fontWeight}`
  )
  styleEl.textContent = css
}

function applyFontOverrides(svg: SVGSVGElement, theme: SVGTheme) {
  const texts = svg.querySelectorAll('text')
  texts.forEach((text) => {
    text.style.fontFamily = `${theme.fontFamily}, sans-serif`
    text.style.fontWeight = String(theme.fontWeight)
  })
}

export { InlineSVG }
export default InlineSVG
