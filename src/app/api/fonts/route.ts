import { getGoogleCatalog } from '@/lib/fonts/google-server'

/** GET /api/fonts → the Google Fonts catalogue as compact rows (see CatalogRow). */
export async function GET(): Promise<Response> {
  try {
    const rows = await getGoogleCatalog()
    return Response.json(rows, { headers: { 'Cache-Control': 'public, max-age=86400' } })
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 })
  }
}
