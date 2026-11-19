import type { ElementOverrides, KeyLayers, LayerEdits } from '@/app/types'
import { serializeDesign, type SavedDesign } from './design-file'

/**
 * Sharing a design by link. The design file (design-file.ts) is compressed
 * (deflate) and written into the link's fragment, `#design=<base64url>`. The
 * fragment never leaves the browser: opening the link sends nothing about
 * the design to any server. Opening it reads the text back and goes through
 * parseDesign like any design file, so a link is checked field by field.
 *
 * Pictures and uploaded fonts are left out of links (they would make them
 * megabytes long): picture layers, their edits, the board picture and the
 * saved font files. The person sharing is told how many.
 */

export const SHARE_PARAM = 'design'
/** A shared design is refused if its text would be longer than this once unpacked (a design without pictures is far smaller). */
export const MAX_SHARED_TEXT = 4_000_000

/** The design without its pictures and font files, and how many of each were left out. */
export function withoutPictures(design: SavedDesign): { design: SavedDesign; pictures: number; fonts: number } {
  let pictures = design.boardPicture ? 1 : 0
  const dropped = new Set<string>()
  const layers: LayerEdits = {}
  for (const [keyId, entry] of Object.entries(design.layers)) {
    const added = (entry.added ?? []).filter(layer => {
      if (layer.kind !== 'image') return true
      dropped.add(layer.id)
      pictures++
      return false
    })
    const next: KeyLayers = {}
    if (added.length > 0) next.added = added
    if (entry.removed) next.removed = entry.removed
    const order = entry.order?.filter(id => !dropped.has(id))
    if (order && order.length > 0) next.order = order
    if (Object.keys(next).length > 0) layers[keyId] = next
  }
  const overrides: ElementOverrides = {}
  for (const [id, override] of Object.entries(design.overrides)) if (!dropped.has(id)) overrides[id] = override
  return { design: { ...design, layers, overrides, boardPicture: null, fonts: [] }, pictures, fonts: design.fonts.length }
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4))
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes
  } catch {
    return null
  }
}

async function compress(text: string): Promise<Uint8Array> {
  const body = new Response(text).body
  if (!body) throw new Error('nothing to compress')
  return new Uint8Array(await new Response(body.pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())
}

/** Unpack at most MAX_SHARED_TEXT bytes; null for data that is not deflate or unpacks larger. */
async function decompress(bytes: Uint8Array): Promise<string | null> {
  try {
    const stream = new Response(bytes.slice().buffer).body?.pipeThrough(new DecompressionStream('deflate-raw'))
    if (!stream) return null
    const reader = stream.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_SHARED_TEXT) {
        await reader.cancel()
        return null
      }
      chunks.push(value)
    }
    const all = new Uint8Array(total)
    let at = 0
    for (const chunk of chunks) { all.set(chunk, at); at += chunk.byteLength }
    return new TextDecoder('utf-8', { fatal: true }).decode(all)
  } catch {
    return null
  }
}

/** The fragment (`design=…`, without "#") that holds the design, and how many pictures it leaves out. */
export async function shareFragment(design: SavedDesign): Promise<{ fragment: string; pictures: number; fonts: number }> {
  const { design: shared, pictures, fonts } = withoutPictures(design)
  // Compact JSON: the file format's indentation is only for people reading files.
  const text = JSON.stringify(JSON.parse(serializeDesign(shared)))
  return { fragment: `${SHARE_PARAM}=${toBase64Url(await compress(text))}`, pictures, fonts }
}

/** A full link to this page holding the design. */
export async function shareLink(design: SavedDesign, base: string): Promise<{ url: string; pictures: number; fonts: number }> {
  const { fragment, pictures, fonts } = await shareFragment(design)
  return { url: `${base.split('#')[0]}#${fragment}`, pictures, fonts }
}

export type SharedText = { status: 'none' } | { status: 'ok'; text: string } | { status: 'invalid' }

/**
 * The design text a location fragment holds (with or without its "#"):
 * none when the fragment is not a shared design, invalid when it is one that
 * cannot be read. The text still has to go through parseDesign.
 */
export async function readShareFragment(hash: string): Promise<SharedText> {
  const fragment = hash.startsWith('#') ? hash.slice(1) : hash
  const prefix = `${SHARE_PARAM}=`
  if (!fragment.startsWith(prefix)) return { status: 'none' }
  const bytes = fromBase64Url(fragment.slice(prefix.length))
  if (!bytes || bytes.length === 0) return { status: 'invalid' }
  const text = await decompress(bytes)
  return text === null ? { status: 'invalid' } : { status: 'ok', text }
}
