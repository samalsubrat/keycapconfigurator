import type { ElementOverrides, ElementStyleOverride, SVGTheme } from '@/app/types'
import { isIconName } from '@/lib/icons/lucide'
import type { DesignModel } from '@/lib/svg/design-model'

/**
 * The saved form of a design: what autosave keeps in the browser and what
 * "Download design" writes. One format serves both, so a downloaded file and
 * a restored session can never disagree.
 *
 * Only the document is saved (name, theme, overrides). Selection, hidden
 * layers, the active page and undo history are view state and stay out.
 */

export const DESIGN_FILE_FORMAT = 'keycap-configurator.design'
/** Bump when the shape changes, and add a step to `migrate`. */
export const DESIGN_FILE_VERSION = 1

export interface SavedDesign {
  name: string
  theme: SVGTheme
  overrides: ElementOverrides
}

interface DesignFileV1 extends SavedDesign {
  format: typeof DESIGN_FILE_FORMAT
  version: 1
}

export type ElementKind = 'key' | 'legend' | 'icon'
/** What an override id refers to in the current artwork, or null if it is not there. */
export type ElementKindOf = (id: string) => ElementKind | null

export function elementKindOf(model: DesignModel): ElementKindOf {
  return id => model.keyById.has(id) ? 'key'
    : model.legendById.has(id) ? 'legend'
      : model.iconById.has(id) ? 'icon'
        : null
}

export function serializeDesign(design: SavedDesign): string {
  const file: DesignFileV1 = {
    format: DESIGN_FILE_FORMAT,
    version: DESIGN_FILE_VERSION,
    name: design.name,
    theme: design.theme,
    overrides: design.overrides,
  }
  return JSON.stringify(file, null, 2)
}

export type ParseResult =
  | {
    ok: true
    design: SavedDesign
    /** Override ids that are not in the current artwork and were left out. */
    droppedIds: string[]
  }
  | { ok: false; error: string }

const HEX = /^#[0-9a-fA-F]{6}$/
const MAX_NAME = 200
const MAX_TEXT = 200

type Check = (value: unknown) => boolean
const isColour = (v: unknown): v is string => typeof v === 'string' && HEX.test(v)
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isPositive = (v: unknown): v is number => isFiniteNumber(v) && v > 0
const isWeight = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 1000
const isFamily = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= MAX_NAME
const isBoolean: Check = v => typeof v === 'boolean'

const OVERRIDE_FIELDS: Record<keyof ElementStyleOverride, Check> = {
  fill: isColour,
  opacity: v => isFiniteNumber(v) && v >= 0 && v <= 100,
  fontFamily: isFamily,
  fontWeight: isWeight,
  fontSize: isPositive,
  fontStyle: v => v === 'normal' || v === 'italic',
  text: v => typeof v === 'string' && v.length <= MAX_TEXT,
  dx: isFiniteNumber,
  dy: isFiniteNumber,
  rotation: isFiniteNumber,
  flipX: isBoolean,
  flipY: isBoolean,
  scaleX: isPositive,
  scaleY: isPositive,
  icon: v => typeof v === 'string' && isIconName(v),
}

/** Override fields each kind of element takes (README, "Element ids"). */
const FIELDS_OF: Record<ElementKind, ReadonlySet<string>> = {
  key: new Set(['fill']),
  icon: new Set(['icon', 'fill', 'opacity', 'dx', 'dy', 'rotation', 'flipX', 'flipY', 'scaleX', 'scaleY']),
  legend: new Set(Object.keys(OVERRIDE_FIELDS).filter(name => name !== 'icon')),
}

const THEME_FIELD_NAMES: ReadonlySet<string> = new Set<keyof SVGTheme>([
  'accentColor', 'modifierColor', 'alphaColor', 'navColor', 'fontFamily', 'fontWeight',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isOverrideField(name: string): name is keyof ElementStyleOverride {
  return Object.hasOwn(OVERRIDE_FIELDS, name)
}

/** Bring an older file up to the current version. There is only version 1 so far. */
function migrate(file: Record<string, unknown>, version: number): Record<string, unknown> {
  if (version === DESIGN_FILE_VERSION) return file
  throw new Error(`no migration from version ${version}`)
}

class Invalid extends Error {}

function readTheme(value: unknown): SVGTheme {
  if (!isRecord(value)) throw new Invalid('"theme" must be an object')
  for (const name of Object.keys(value)) {
    if (!THEME_FIELD_NAMES.has(name)) throw new Invalid(`theme has an unknown field "${name}"`)
  }
  const read = <T>(name: keyof SVGTheme, guard: (v: unknown) => v is T): T => {
    const v = value[name]
    if (!guard(v)) throw new Invalid(`theme.${name} is missing or invalid`)
    return v
  }
  return {
    accentColor: read('accentColor', isColour),
    modifierColor: read('modifierColor', isColour),
    alphaColor: read('alphaColor', isColour),
    navColor: read('navColor', isColour),
    fontFamily: read('fontFamily', isFamily),
    fontWeight: read('fontWeight', isWeight),
  }
}

function readOverrides(value: unknown, kindOf: ElementKindOf): { overrides: ElementOverrides; droppedIds: string[] } {
  if (!isRecord(value)) throw new Invalid('"overrides" must be an object')
  const overrides: ElementOverrides = {}
  const droppedIds: string[] = []
  for (const [id, raw] of Object.entries(value)) {
    if (!isRecord(raw)) throw new Invalid(`overrides["${id}"] must be an object`)
    const kind = kindOf(id)
    if (kind === null) {
      droppedIds.push(id)
      continue
    }
    const override: ElementStyleOverride = {}
    for (const [name, v] of Object.entries(raw)) {
      if (!isOverrideField(name)) throw new Invalid(`overrides["${id}"] has an unknown field "${name}"`)
      if (!FIELDS_OF[kind].has(name)) throw new Invalid(`overrides["${id}"].${name} does not apply to ${kind === 'icon' ? 'an' : 'a'} ${kind}`)
      if (!OVERRIDE_FIELDS[name](v)) throw new Invalid(`overrides["${id}"].${name} is invalid`)
      Object.assign(override, { [name]: v })
    }
    if (Object.keys(override).length > 0) overrides[id] = override
  }
  return { overrides, droppedIds }
}

/**
 * Read a saved design, checking every value. A file that is not a design,
 * comes from a newer version, or has a malformed value is refused as a whole
 * (nothing is half-applied). Overrides for elements the current artwork does
 * not have are left out and listed, so a design survives artwork changes.
 */
export function parseDesign(text: string, kindOf: ElementKindOf): ParseResult {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false, error: 'The file is not valid JSON.' }
  }
  if (!isRecord(data) || data.format !== DESIGN_FILE_FORMAT) {
    return { ok: false, error: 'The file is not a keycap design.' }
  }
  const version = data.version
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, error: 'The design file has no valid version.' }
  }
  if (version > DESIGN_FILE_VERSION) {
    return { ok: false, error: `The design was saved by a newer version of the app (format ${version}).` }
  }
  try {
    const file = migrate(data, version)
    for (const name of Object.keys(file)) {
      if (!['format', 'version', 'name', 'theme', 'overrides'].includes(name)) throw new Invalid(`unknown field "${name}"`)
    }
    const name = file.name
    if (typeof name !== 'string' || name.length > MAX_NAME) throw new Invalid('"name" must be text')
    const theme = readTheme(file.theme)
    const { overrides, droppedIds } = readOverrides(file.overrides, kindOf)
    return { ok: true, design: { name, theme, overrides }, droppedIds }
  } catch (err) {
    return { ok: false, error: `The design file is invalid: ${err instanceof Error ? err.message : String(err)}.` }
  }
}

/** A file name for a design: its name made safe, or a default. */
export function designFileName(name: string): string {
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return `${slug || 'keycap-design'}.json`
}
