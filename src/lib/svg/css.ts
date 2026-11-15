import { descendants, type SvgNode } from './tree'

/** class name → declarations, merged across every rule that names the class. */
export type ClassStyles = Map<string, Record<string, string>>

export function styleText(root: SvgNode): string {
  return descendants(root).filter(node => node.tag === 'style').map(node => node.text).join('\n')
}

export function parseStyles(root: SvgNode): ClassStyles {
  const styles: ClassStyles = new Map()
  for (const [, selectorList, body] of styleText(root).matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const decls: Record<string, string> = {}
    for (const decl of body.split(';')) {
      const colon = decl.indexOf(':')
      if (colon === -1) continue
      decls[decl.slice(0, colon).trim()] = decl.slice(colon + 1).trim()
    }
    for (const selector of selectorList.split(',')) {
      const name = selector.trim().replace(/^\./, '')
      styles.set(name, { ...styles.get(name), ...decls })
    }
  }
  return styles
}

/** A style property from the node's classes, falling back to its attribute. */
export function styleOf(styles: ClassStyles, node: SvgNode, prop: string): string | undefined {
  for (const cls of (node.attrs.class ?? '').split(/\s+/)) {
    const value = styles.get(cls)?.[prop]
    if (value !== undefined) return value
  }
  return node.attrs[prop]
}

/**
 * Prefix every `cls-` class in a stylesheet so several inline SVGs can share
 * one document without their rules colliding.
 */
export function namespaceCss(css: string, prefix: string): string {
  return css.replace(/\.cls-/g, `.${prefix}cls-`)
}

/** Prefix every `cls-` class in a class attribute value. */
export function namespaceClass(value: string | undefined, prefix: string): string | undefined {
  if (value === undefined) return undefined
  return value.replace(/\bcls-/g, `${prefix}cls-`)
}
