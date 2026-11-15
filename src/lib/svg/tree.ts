/**
 * Plain, serialisable SVG element tree.
 *
 * SVGs are parsed once into this shape; everything else (models, rendering,
 * the audit script) works on the tree and never on SVG strings.
 */
export interface SvgNode {
  tag: string
  attrs: Record<string, string>
  children: SvgNode[]
  /** Text nodes directly inside this element, concatenated. */
  text: string
}

function fromElement(el: Element): SvgNode {
  const attrs: Record<string, string> = {}
  for (const attr of Array.from(el.attributes)) attrs[attr.name] = attr.value
  let text = ''
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === 3 || child.nodeType === 4) text += child.nodeValue ?? ''
  }
  return { tag: el.tagName, attrs, children: Array.from(el.children).map(fromElement), text }
}

/** Parse an SVG document with the platform DOMParser (browser or jsdom). */
export function parseSvg(source: string): SvgNode {
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
  const root = doc.documentElement
  if (root.tagName !== 'svg') throw new Error('Not an SVG document')
  return fromElement(root)
}

/** All descendants in document order (the node itself is not included). */
export function descendants(node: SvgNode): SvgNode[] {
  const out: SvgNode[] = []
  const visit = (parent: SvgNode) => {
    for (const child of parent.children) {
      out.push(child)
      visit(child)
    }
  }
  visit(node)
  return out
}

export function findById(root: SvgNode, id: string): SvgNode | undefined {
  return descendants(root).find(node => node.attrs.id === id)
}

/** Readable content of a <text> node: its tspans joined, else its own text. */
export function textContent(node: SvgNode): string {
  const spans = descendants(node).filter(d => d.tag === 'tspan')
  if (spans.length > 0) return spans.map(s => s.text).join('')
  return node.text.trim()
}

/** Leaf elements (no element children) below a node. */
export function leaves(node: SvgNode): SvgNode[] {
  return descendants(node).filter(d => d.children.length === 0)
}
