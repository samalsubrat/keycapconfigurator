import 'server-only'
import {
  extractGoogleFontUrl, googleCssUrl, parseGoogleMetadata, parseVariantCode,
  type CatalogRow, type FontVariant,
} from './catalog'

/**
 * Server-side access to Google Fonts. The browser cannot ask Google for
 * TrueType files (it always gets WOFF2, which opentype.js cannot read), so
 * the app's own routes fetch them here with a basic user agent.
 */

const METADATA_URL = 'https://fonts.google.com/metadata/fonts'
/** Google serves TrueType to user agents it does not recognise as modern browsers. */
const TTF_USER_AGENT = 'Mozilla/4.0'
const CATALOG_TTL_MS = 24 * 60 * 60 * 1000
const FILE_CACHE_LIMIT = 64

let catalog: { rows: CatalogRow[]; families: Map<string, Set<string>>; loadedAt: number } | null = null
let pendingCatalog: Promise<CatalogRow[]> | null = null
const files = new Map<string, ArrayBuffer>()

export async function getGoogleCatalog(): Promise<CatalogRow[]> {
  if (catalog && Date.now() - catalog.loadedAt < CATALOG_TTL_MS) return catalog.rows
  pendingCatalog ??= (async () => {
    try {
      const res = await fetch(METADATA_URL, { cache: 'no-store' })
      if (!res.ok) throw new Error(`Google Fonts metadata: HTTP ${res.status}`)
      const rows = parseGoogleMetadata(await res.text())
      catalog = {
        rows,
        families: new Map(rows.map(([family, , codes]) => [family, new Set(codes)])),
        loadedAt: Date.now(),
      }
      return rows
    } finally {
      pendingCatalog = null
    }
  })()
  return pendingCatalog
}

export class FontRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

/** Parse and check a font request against the catalogue. */
export async function resolveGoogleVariant(family: string | null, weight: string | null, style: string | null): Promise<{ family: string; variant: FontVariant }> {
  if (!family || !weight || (style !== 'normal' && style !== 'italic')) {
    throw new FontRequestError('Expected family, weight and style=normal|italic', 400)
  }
  const variant = parseVariantCode(`${weight}${style === 'italic' ? 'i' : ''}`)
  if (!variant) throw new FontRequestError(`Invalid weight: ${weight}`, 400)
  await getGoogleCatalog()
  const codes = catalog?.families.get(family)
  if (!codes) throw new FontRequestError(`Not a Google Fonts family: ${family}`, 404)
  if (!codes.has(`${variant.weight}${variant.style === 'italic' ? 'i' : ''}`)) {
    throw new FontRequestError(`${family} has no ${variant.weight} ${variant.style}`, 404)
  }
  return { family, variant }
}

/** The TrueType bytes of one Google Fonts instance (cached in memory). */
export async function getGoogleFontFile(family: string, variant: FontVariant): Promise<ArrayBuffer> {
  const key = `${family}|${variant.weight}|${variant.style}`
  const cached = files.get(key)
  if (cached) return cached

  const cssRes = await fetch(googleCssUrl(family, variant), { headers: { 'User-Agent': TTF_USER_AGENT }, cache: 'no-store' })
  if (!cssRes.ok) throw new FontRequestError(`Google Fonts CSS: HTTP ${cssRes.status}`, 502)
  const fileUrl = extractGoogleFontUrl(await cssRes.text())
  const fileRes = await fetch(fileUrl, { cache: 'no-store' })
  if (!fileRes.ok) throw new FontRequestError(`Google Fonts file: HTTP ${fileRes.status}`, 502)
  const bytes = await fileRes.arrayBuffer()

  files.set(key, bytes)
  if (files.size > FILE_CACHE_LIMIT) {
    const oldest = files.keys().next().value
    if (oldest !== undefined) files.delete(oldest)
  }
  return bytes
}
