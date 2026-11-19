import type { StoreApi } from 'zustand/vanilla'
import type { DesignModel, ThemeColorKey } from '@/lib/svg/design-model'
import type { EditorState } from '@/store/editor-store'

/**
 * Colorways: a whole colour scheme in one step. A colorway sets the four Key
 * Colors (alphas, modifiers, accents, navigation) and the colour of every
 * legend and icon, chosen per key to read well on its cap. Keys given their
 * own cap colour keep it; their legends take whichever of the colorway's
 * legend colours reads best on that cap. Pictures keep their colours.
 *
 * Every legend colour a colorway gives has a contrast of at least 4.5:1
 * (WCAG AA for text) with its cap.
 */

export type CapColours = Record<ThemeColorKey, string>

export interface Colorway {
  id: string
  name: string
  caps: CapColours
  /** Legend colour per cap group. */
  legends: CapColours
}

/** The contrast legends must reach on their cap. */
export const MIN_LEGEND_CONTRAST = 4.5

const scheme = (id: string, name: string, alpha: string, modifier: string, accent: string, nav: string, ink: [string, string, string, string]): Colorway => ({
  id,
  name,
  caps: { alphaColor: alpha, modifierColor: modifier, accentColor: accent, navColor: nav },
  legends: { alphaColor: ink[0], modifierColor: ink[1], accentColor: ink[2], navColor: ink[3] },
})

export const COLORWAYS: readonly Colorway[] = [
  scheme('arctic', 'Arctic', '#f4f6f8', '#c9d3dc', '#1f62b8', '#c9d3dc', ['#1f2a37', '#1f2a37', '#ffffff', '#1f2a37']),
  scheme('midnight', 'Midnight', '#1c1f26', '#2b303b', '#6a46f0', '#2b303b', ['#e6e8ee', '#e6e8ee', '#ffffff', '#e6e8ee']),
  scheme('retro', 'Retro', '#e9e1cf', '#b9ae98', '#b8432e', '#b9ae98', ['#3a352c', '#2c2820', '#fff7e8', '#2c2820']),
  scheme('sakura', 'Sakura', '#fbeef1', '#f2c6d2', '#b8325f', '#f2c6d2', ['#5a2a3a', '#4a1f2d', '#ffffff', '#4a1f2d']),
  scheme('matcha', 'Matcha', '#eef1e4', '#c4d0a6', '#4f6b30', '#c4d0a6', ['#2f3a22', '#2f3a22', '#f4f7ec', '#2f3a22']),
  scheme('carbon', 'Carbon', '#2a2a2a', '#3d3d3d', '#ff6a13', '#3d3d3d', ['#f2f2f2', '#f2f2f2', '#1a1a1a', '#f2f2f2']),
  scheme('ocean', 'Ocean', '#e6f4f7', '#2f6f86', '#0b3c5d', '#2f6f86', ['#0b3c5d', '#ffffff', '#ffffff', '#ffffff']),
  scheme('sunset', 'Sunset', '#fff1e0', '#f6a04d', '#b8352b', '#f6a04d', ['#5b2a12', '#3b1a08', '#ffffff', '#3b1a08']),
]

// ── Colour arithmetic ───────────────────────────────────────

function channels(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return [0, 0, 0]
  return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16)) as [number, number, number]
}

/** WCAG relative luminance of a #rrggbb colour. */
export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map(v => v / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio of two colours, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** `top` painted at `opacity` (0–1) over `bottom`, as #rrggbb. */
export function blend(top: string, bottom: string, opacity: number): string {
  const t = channels(top), b = channels(bottom)
  return `#${t.map((v, i) => Math.round(v * opacity + b[i] * (1 - opacity)).toString(16).padStart(2, '0')).join('')}`
}

/** The candidate that reads best on `cap`. */
export function bestInk(cap: string, candidates: readonly string[]): string {
  let best = candidates[0] ?? '#000000'
  for (const c of candidates) if (contrastRatio(c, cap) > contrastRatio(best, cap)) best = c
  return best
}

function hsl(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => {
    const k = (n + hue / 30) % 12
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
  }
  return `#${[f(0), f(8), f(4)].map(v => v.toString(16).padStart(2, '0')).join('')}`
}

/** A small seeded random generator (mulberry32), so a shuffle can be repeated. */
function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The legend colour for a cap: a tinted ink when it reads well, else black or white (one of which always reaches 4.58:1). */
function inkFor(cap: string, tinted: readonly string[]): string {
  const ink = bestInk(cap, tinted)
  return contrastRatio(ink, cap) >= MIN_LEGEND_CONTRAST ? ink : bestInk(cap, ['#000000', '#ffffff'])
}

/**
 * A new harmonious colorway from a seed: light or dark caps in one hue, an
 * accent from the opposite side of the colour wheel, and legends that read
 * well on each.
 */
export function shuffleColorway(seed: number): Colorway {
  const next = random(seed)
  const between = (lo: number, hi: number) => lo + (hi - lo) * next()
  const hue = between(0, 360)
  const accentHue = hue + [180, 150, 210, 30][Math.floor(next() * 4)]
  const dark = next() < 0.4
  const alpha = dark ? hsl(hue, between(0.12, 0.25), between(0.13, 0.19)) : hsl(hue, between(0.2, 0.4), between(0.9, 0.95))
  const modifier = dark ? hsl(hue, between(0.12, 0.25), between(0.25, 0.32)) : hsl(hue, between(0.25, 0.45), between(0.7, 0.8))
  const accent = hsl(accentHue, between(0.6, 0.85), dark ? between(0.55, 0.62) : between(0.42, 0.52))
  const nav = next() < 0.5 ? modifier : alpha
  const inks = [hsl(hue, 0.35, 0.14), hsl(hue, 0.25, 0.95)]
  const caps: CapColours = { alphaColor: alpha, modifierColor: modifier, accentColor: accent, navColor: nav }
  return {
    id: `shuffle-${seed >>> 0}`,
    name: 'Shuffled',
    caps,
    legends: {
      alphaColor: inkFor(alpha, inks),
      modifierColor: inkFor(modifier, inks),
      accentColor: inkFor(accent, inks),
      navColor: inkFor(nav, inks),
    },
  }
}

/**
 * Apply a colorway to the design (the composed design) as one undo step:
 * the Key Colors, and every legend's and icon's colour.
 */
export function applyColorway(store: StoreApi<EditorState>, design: DesignModel, colorway: Colorway): void {
  const inks = Object.values(colorway.legends)
  store.getState().applyPatch(draft => {
    Object.assign(draft.theme, colorway.caps)
    for (const key of design.keys) {
      const own = draft.overrides[key.id]?.fill
      const cap = own ?? (key.themeColor ? colorway.caps[key.themeColor] : key.fill)
      // A key with its own cap colour (or none from the theme) takes the colorway ink that reads best on it.
      const ink = key.themeColor && own === undefined ? colorway.legends[key.themeColor] : inkFor(cap, inks)
      for (const id of [...key.legendIds, ...key.icons.map(icon => icon.id)]) {
        draft.overrides[id] = { ...draft.overrides[id], fill: ink }
      }
    }
  })
}
