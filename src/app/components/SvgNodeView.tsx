'use client'

import React, { createElement, memo } from 'react'
import { namespaceClass } from '@/lib/svg/css'
import type { SvgNode } from '@/lib/svg/tree'

/** SVG attribute names that React spells differently. */
const RENAMED: Record<string, string | undefined> = {
  class: 'className',
  'xlink:href': 'href',
}

function propsOf(node: SvgNode, prefix: string): Record<string, string> {
  const props: Record<string, string> = {}
  for (const [name, value] of Object.entries(node.attrs)) {
    if (name.startsWith('xmlns')) continue
    if (name === 'class') props.className = namespaceClass(value, prefix) ?? value
    else props[RENAMED[name] ?? name] = value
  }
  return props
}

/** Paint that replaces the file's own on every shape of a subtree (inline style beats classes). */
export interface Paint {
  fill?: string
  stroke?: string
}

function render(node: SvgNode, prefix: string, paint: Paint | undefined, key?: number): React.ReactNode {
  // Stylesheets are emitted once, namespaced, by the canvas that owns the SVG.
  if (node.tag === 'style' || node.tag === 'defs') return null
  const children: React.ReactNode[] = node.children.map((child, i) => render(child, prefix, paint, i))
  if (node.children.length === 0 && node.text.trim() !== '') children.push(node.text)
  const props: Record<string, unknown> = { ...propsOf(node, prefix), key }
  if (paint && node.tag !== 'g') props.style = { fill: paint.fill, stroke: paint.stroke }
  return createElement(node.tag, props, ...children)
}

interface SvgNodeViewProps {
  node: SvgNode
  /** Class prefix of the SVG this node came from. */
  prefix: string
  paint?: Paint
}

/**
 * Renders a parsed SVG subtree as React elements, with its classes
 * namespaced. Memoised on the node and paint, so static artwork renders once.
 */
const SvgNodeView = memo(function SvgNodeView({ node, prefix, paint }: SvgNodeViewProps) {
  return <>{render(node, prefix, paint)}</>
}, (a, b) => a.node === b.node && a.prefix === b.prefix && a.paint?.fill === b.paint?.fill && a.paint?.stroke === b.paint?.stroke)

export default SvgNodeView
