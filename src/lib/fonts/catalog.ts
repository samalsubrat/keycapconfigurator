/**
 * Font catalogue types and the pure helpers shared by the server routes and
 * the client font store. No I/O here.
 */

export type FontStyle = 'normal' | 'italic'

export interface FontVariant {
  weight: number
  style: FontStyle
}

export type FontSource = 'google' | 'upload'

export interface FontFamilyEntry {
  family: string
  source: FontSource
  /** Google Fonts category ("Sans Serif", "Serif", …); absent for uploads. */
  category?: string
  /** Every weight/style the family actually has, sorted. */
  variants: FontVariant[]
  /** The Google Fonts subsets (scripts) the family covers, such as "latin" or "devanagari"; absent when unknown (uploads). */
  subsets?: string[]
}

/**
 * Compact form sent by /api/fonts: [family, category, variant codes such as
 * "400", "700i", subsets such as "latin", "devanagari"]. Rows from before
 * subsets were sent have no fourth element.
 */
export type CatalogRow = [string, string, string[], string[]?]

export function variantKey(family: string, weight: number, style: FontStyle): string {
  return `${family}|${weight}|${style}`
}

export function sortVariants(variants: FontVariant[]): FontVariant[] {
  return [...variants].sort((a, b) => a.weight - b.weight || (a.style === b.style ? 0 : a.style === 'normal' ? -1 : 1))
}

/** "400" → 400 normal, "700i" → 700 italic. Returns null for anything else. */
export function parseVariantCode(code: string): FontVariant | null {
  const m = /^(\d{3})(i?)$/.exec(code)
  if (!m) return null
  return { weight: Number(m[1]), style: m[2] === 'i' ? 'italic' : 'normal' }
}

export function variantCode(variant: FontVariant): string {
  return `${variant.weight}${variant.style === 'italic' ? 'i' : ''}`
}

export function rowToEntry([family, category, codes, subsets]: CatalogRow): FontFamilyEntry {
  const variants = codes.flatMap(code => {
    const v = parseVariantCode(code)
    return v ? [v] : []
  })
  const entry: FontFamilyEntry = { family, source: 'google', category, variants: sortVariants(variants) }
  if (subsets) entry.subsets = subsets
  return entry
}

/**
 * Whether a family can draw text that needs these subsets. A family whose
 * subsets are unknown (an upload) counts as able: the export still checks
 * every glyph.
 */
export function coversSubsets(entry: FontFamilyEntry, subsets: readonly string[]): boolean {
  return entry.subsets === undefined || subsets.every(subset => entry.subsets?.includes(subset))
}

/**
 * Turn Google's font metadata (https://fonts.google.com/metadata/fonts) into
 * catalogue rows. The response starts with an anti-XSSI prefix on some
 * deployments; anything before the first "{" is ignored.
 */
export function parseGoogleMetadata(text: string): CatalogRow[] {
  const json: unknown = JSON.parse(text.slice(text.indexOf('{')))
  if (typeof json !== 'object' || json === null || !('familyMetadataList' in json)) {
    throw new Error('Google Fonts metadata: familyMetadataList missing')
  }
  const list = json.familyMetadataList
  if (!Array.isArray(list)) throw new Error('Google Fonts metadata: familyMetadataList is not a list')
  const rows: CatalogRow[] = []
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue
    const family = 'family' in item && typeof item.family === 'string' ? item.family : null
    const category = 'category' in item && typeof item.category === 'string' ? item.category : ''
    const fonts = 'fonts' in item && typeof item.fonts === 'object' && item.fonts !== null ? Object.keys(item.fonts) : []
    const codes = fonts.filter(code => parseVariantCode(code) !== null)
    const subsets = 'subsets' in item && Array.isArray(item.subsets)
      ? item.subsets.filter((s: unknown): s is string => typeof s === 'string' && s !== 'menu')
      : []
    if (family && codes.length > 0) rows.push([family, category, codes, subsets])
  }
  return rows.sort((a, b) => a[0].localeCompare(b[0]))
}

/**
 * The variant to use when `wanted` is not available: same style if possible,
 * then the closest weight (ties go to the heavier one, as CSS does above 500).
 */
export function nearestVariant(variants: FontVariant[], wanted: FontVariant): FontVariant | null {
  if (variants.length === 0) return null
  const sameStyle = variants.filter(v => v.style === wanted.style)
  const pool = sameStyle.length > 0 ? sameStyle : variants
  let best = pool[0]
  for (const v of pool) {
    const d = Math.abs(v.weight - wanted.weight)
    const bestD = Math.abs(best.weight - wanted.weight)
    if (d < bestD || (d === bestD && v.weight > best.weight)) best = v
  }
  return best
}

export function hasVariant(variants: FontVariant[], weight: number, style: FontStyle): boolean {
  return variants.some(v => v.weight === weight && v.style === style)
}

// ── Google Fonts CSS API (used by the server route) ──────────

/** CSS2 API URL for one static instance of a family. */
export function googleCssUrl(family: string, variant: FontVariant): string {
  const name = encodeURIComponent(family).replace(/%20/g, '+')
  return `https://fonts.googleapis.com/css2?family=${name}:ital,wght@${variant.style === 'italic' ? 1 : 0},${variant.weight}`
}

/**
 * The single TrueType URL in a CSS2 response. Throws unless there is exactly
 * one, served over https from fonts.gstatic.com, so the server never fetches
 * anything else.
 */
export function extractGoogleFontUrl(css: string): string {
  const urls = [...css.matchAll(/src:\s*url\(([^)]+)\)/g)].map(m => m[1].trim().replace(/^['"]|['"]$/g, ''))
  if (urls.length !== 1) throw new Error(`Expected one font file in the CSS, found ${urls.length}`)
  const url = new URL(urls[0])
  if (url.protocol !== 'https:' || url.hostname !== 'fonts.gstatic.com') {
    throw new Error(`Unexpected font host: ${url.hostname}`)
  }
  return url.toString()
}
