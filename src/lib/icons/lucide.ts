import type { IconNode } from 'lucide-react'
import dynamicIconImports from 'lucide-react/dynamicIconImports'
import { useEffect, useSyncExternalStore } from 'react'
import catalog from './lucide-catalog.json'

/**
 * Lucide icons for key artwork.
 *
 * An icon element of the design (`key-rRcCC-iconN`) can be replaced by a
 * lucide icon through its `icon` override (a lucide name such as
 * "arrow-right"). Each icon's shape data (lucide's IconNode) is loaded on
 * demand from lucide-react's per-icon modules, so the full set is never in
 * the main bundle. The same data draws the picker, the canvas, the template
 * pages and the export, so they always agree.
 */

export type { IconNode }

export const LUCIDE_VERSION: string = catalog.version
/** Canonical icon names, one per glyph, sorted. */
export const ICON_NAMES: readonly string[] = catalog.names
const ALIASES: Readonly<Record<string, string>> = catalog.aliases

/** Any name lucide-react can load, canonical or alias. */
export function isIconName(name: string): name is keyof typeof dynamicIconImports {
  return Object.hasOwn(dynamicIconImports, name)
}

/** The canonical name for a name or alias. */
export function canonicalIconName(name: string): string {
  return Object.hasOwn(ALIASES, name) ? ALIASES[name] : name
}

/** Icons that fit keycaps, shown first when nothing is searched. All exist in the catalogue (tested). */
export const KEYCAP_ICONS: readonly string[] = [
  'arrow-left', 'arrow-right', 'arrow-up', 'arrow-down',
  'chevron-left', 'chevron-right', 'chevron-up', 'chevron-down',
  'arrow-big-left', 'arrow-big-right', 'arrow-big-up', 'arrow-big-down',
  'arrow-big-up-dash', 'corner-down-left', 'arrow-left-to-line', 'arrow-right-to-line',
  'arrow-up-to-line', 'arrow-down-to-line', 'delete', 'space', 'command', 'option',
  'lock', 'lock-open', 'house', 'power', 'search', 'settings', 'keyboard',
  'volume-2', 'volume-x', 'play', 'pause', 'skip-back', 'skip-forward',
  'sun', 'moon', 'zap', 'star', 'heart', 'sparkles', 'flame', 'smile',
  'plus', 'minus', 'x', 'divide', 'equal', 'asterisk', 'percent', 'hash', 'at-sign',
  'circle', 'square', 'triangle', 'diamond',
]

/**
 * Icons matching a search, best first: exact name, then names starting with
 * the query, then names containing it (aliases count, and show their
 * canonical icon). An empty query lists the keycap icons, then the rest.
 */
export function searchIcons(query: string, limit: number): { names: string[]; total: number } {
  const q = query.trim().toLowerCase().replace(/\s+/g, '-')
  if (!q) {
    const rest = ICON_NAMES.filter(n => !KEYCAP_ICONS.includes(n))
    const all = [...KEYCAP_ICONS, ...rest]
    return { names: all.slice(0, limit), total: all.length }
  }
  const exact: string[] = [], prefix: string[] = [], contains: string[] = []
  const seen = new Set<string>()
  const consider = (name: string, target: string) => {
    if (seen.has(target)) return
    const bucket = name === q ? exact : name.startsWith(q) ? prefix : name.includes(q) ? contains : null
    if (!bucket) return
    seen.add(target)
    bucket.push(target)
  }
  for (const name of ICON_NAMES) consider(name, name)
  for (const [alias, target] of Object.entries(ALIASES)) consider(alias, target)
  const all = [...exact, ...prefix, ...contains]
  return { names: all.slice(0, limit), total: all.length }
}

// ── Loading ────────────────────────────────────────────────────

type IconState = { status: 'loading' } | { status: 'ready'; node: IconNode } | { status: 'error'; message: string }

const states = new Map<string, IconState>()
const pending = new Map<string, Promise<IconNode>>()
const listeners = new Set<() => void>()
let version = 0

function publish(name: string, state: IconState): void {
  states.set(name, state)
  version++
  for (const listener of listeners) listener()
}

/** Load an icon's shape data (once). Rejects for names lucide does not have. */
export function ensureIcon(name: string): Promise<IconNode> {
  const state = states.get(name)
  if (state?.status === 'ready') return Promise.resolve(state.node)
  const running = pending.get(name)
  if (running) return running
  if (!isIconName(name)) {
    publish(name, { status: 'error', message: `Lucide has no icon "${name}"` })
    return Promise.reject(new Error(`Lucide has no icon "${name}"`))
  }
  publish(name, { status: 'loading' })
  const load = dynamicIconImports[name]()
    .then(mod => {
      publish(name, { status: 'ready', node: mod.__iconNode })
      return mod.__iconNode
    })
    .catch((err: unknown) => {
      const message = `Icon "${name}" could not be loaded: ${err instanceof Error ? err.message : String(err)}`
      publish(name, { status: 'error', message })
      throw new Error(message)
    })
    .finally(() => pending.delete(name))
  pending.set(name, load)
  return load
}

/** The icon's shape data if it has loaded, else undefined. */
export function getLoadedIcon(name: string): IconNode | undefined {
  const state = states.get(name)
  return state?.status === 'ready' ? state.node : undefined
}

export function iconLoadError(name: string): string | undefined {
  const state = states.get(name)
  return state?.status === 'error' ? state.message : undefined
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/**
 * An icon's load state for rendering; starts loading it if needed.
 * Returns undefined for no name.
 */
export function useIcon(name: string | undefined): IconState | undefined {
  useSyncExternalStore(subscribe, () => version, () => version)
  useEffect(() => {
    // Failures are kept in the state and shown by the caller.
    if (name !== undefined) ensureIcon(name).catch(() => {})
  }, [name])
  if (name === undefined) return undefined
  return states.get(name) ?? LOADING
}

const LOADING: IconState = { status: 'loading' }

/** Forget every loaded icon. Tests only. */
export function resetIcons(): void {
  states.clear()
  pending.clear()
  version++
}
