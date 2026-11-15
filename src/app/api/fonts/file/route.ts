import { FontRequestError, getGoogleFontFile, resolveGoogleVariant } from '@/lib/fonts/google-server'

/**
 * GET /api/fonts/file?family=Inter&weight=600&style=normal
 * → the TrueType file of that Google Fonts instance. Only families, weights
 * and styles listed in the catalogue are fetched.
 */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams
  try {
    const { family, variant } = await resolveGoogleVariant(params.get('family'), params.get('weight'), params.get('style'))
    const bytes = await getGoogleFontFile(family, variant)
    return new Response(bytes, {
      headers: {
        'Content-Type': 'font/ttf',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    })
  } catch (err) {
    const status = err instanceof FontRequestError ? err.status : 502
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status })
  }
}
