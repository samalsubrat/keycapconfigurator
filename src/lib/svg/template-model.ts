import type { LayerNode, PageId } from '@/app/types'
import { namespaceCss, parseStyles, styleOf, styleText } from './css'
import { centreOf, cluster, elementBox, type Box } from './geometry'
import { findById, type SvgNode } from './tree'

export type SheetId = 'R1-R2' | 'R3-R4'
export const SHEET_IDS: readonly SheetId[] = ['R1-R2', 'R3-R4']

export function isSheetId(value: string): value is SheetId {
  return value === 'R1-R2' || value === 'R3-R4'
}

interface SheetConfig {
  page: Exclude<PageId, 'design'>
  file: string
  /** Class prefix when the sheet is rendered inline. */
  prefix: string
  /** ids of the top-level groups, as they are in the file. */
  holes: string
  colors: string
  grid: string
  /**
   * Group holding a sample legend drawn into the first slot (R1-R2 has a live
   * "A" in Calibri). The design legends replace it, so it starts hidden.
   */
  sample?: string
}

export const SHEETS: Record<SheetId, SheetConfig> = {
  'R1-R2': { page: 'r1-r2', file: 'R1-R2.svg', prefix: 'r12_', holes: 'Holes', colors: 'Colors', grid: 'Grids', sample: 'Layer_10' },
  'R3-R4': { page: 'r3-r4', file: 'R3-R4.svg', prefix: 'r34_', holes: 'Hole', colors: 'Colors', grid: 'Grid' },
}

/** Layer id of a top-level template group, from the sheet and the group's id. */
export function groupLayerIdOf(sheet: SheetId, groupId: string): string {
  return `${sheet}:group:${groupId}`
}

/** Layers hidden when the editor starts: the sample legends of the sheets. */
export const DEFAULT_HIDDEN_LAYER_IDS: readonly string[] = SHEET_IDS.flatMap(sheet => {
  const sample = SHEETS[sheet].sample
  return sample ? [groupLayerIdOf(sheet, sample)] : []
})

export function sheetOfPage(page: PageId): SheetId | null {
  return SHEET_IDS.find(sheet => SHEETS[sheet].page === page) ?? null
}

/**
 * Slot labels, one array per band, left to right.
 *
 * The labels in the template files are stroked line work, not text, so they
 * cannot be read by code. They were read BY EYE from a render of each sheet.
 * `pnpm audit:svg` checks this transcription against the files (band and
 * column counts, and that slots sharing a label have label line work of the
 * same extent) and fails if it no longer fits.
 */
const rep = (n: number, label: string): string[] => Array.from({ length: n }, () => label)
export const SLOT_LABELS: Record<SheetId, string[][]> = {
  'R1-R2': [
    rep(10, 'R2'),
    [...rep(4, 'R2'), 'R2-1.75', 'R2-2.25', ...rep(3, 'R1')],
    rep(10, 'R1'),
    [...rep(5, 'R1'), 'R1-2.25', 'R1-2', 'ADD'],
    [...rep(6, 'R1-1.25'), 'R1-2.75'],
    [...rep(3, 'R1-1.25'), 'Enter', 'R1-6.25'],
  ],
  'R3-R4': [
    rep(10, 'R4'),
    rep(10, 'R4'),
    rep(10, 'R4'),
    [...rep(7, 'R4'), 'R4-2.0', 'R3'],
    rep(10, 'R3'),
    [...rep(7, 'R3'), ...rep(2, 'R3-1.5')],
  ],
}

export interface TemplateSlot {
  /** `<sheet>:b<band>c<column>`, from the rect's position on the sheet. */
  id: string
  sheet: SheetId
  band: number
  col: number
  /** Position among the children of the colours group. */
  docIndex: number
  node: SvgNode
  /** The rect's geometry. Its visible shape is this grown by half the stroke. */
  box: Box
  className: string
  fill: string
  strokeWidth: number
  /** Label drawn under the slot (transcribed, see SLOT_LABELS). */
  label: string
}

export interface TemplateModel {
  sheet: SheetId
  viewBox: string
  /** The file's stylesheet with class names prefixed. */
  css: string
  /** Top-level groups in file order. */
  groups: SvgNode[]
  holesGroup: SvgNode
  colorsGroup: SvgNode
  slots: TemplateSlot[]
  slotById: Map<string, TemplateSlot>
}

export function buildTemplateModel(root: SvgNode, sheet: SheetId): TemplateModel {
  const config = SHEETS[sheet]
  const styles = parseStyles(root)
  const group = (id: string): SvgNode => {
    const node = findById(root, id)
    if (!node) throw new Error(`${config.file}: group #${id} not found`)
    return node
  }
  const colorsGroup = group(config.colors)

  const slots: TemplateSlot[] = []
  colorsGroup.children.forEach((node, docIndex) => {
    if (node.tag !== 'rect') return
    const box = elementBox(node)
    if (!box) return
    slots.push({
      id: '', sheet, band: 0, col: 0, docIndex, node, box,
      className: node.attrs.class ?? '',
      fill: styleOf(styles, node, 'fill') ?? '',
      strokeWidth: parseFloat(styleOf(styles, node, 'stroke-width') ?? '0'),
      label: '',
    })
  })

  const bands = cluster(slots, slot => centreOf(slot.box).y, 20)
  const labels = SLOT_LABELS[sheet]
  if (labels.length !== bands.length) {
    throw new Error(`${config.file}: ${bands.length} slot bands in the file, ${labels.length} in SLOT_LABELS`)
  }
  bands.forEach((band, b) => {
    band.sort((a, c) => a.box.x - c.box.x)
    if (labels[b].length !== band.length) {
      throw new Error(`${config.file}: band ${b + 1} has ${band.length} slots in the file, ${labels[b].length} in SLOT_LABELS`)
    }
    band.forEach((slot, c) => {
      slot.band = b + 1
      slot.col = c + 1
      slot.id = `${sheet}:b${b + 1}c${c + 1}`
      slot.label = labels[b][c]
    })
  })
  const ordered = bands.flat()

  return {
    sheet,
    viewBox: root.attrs.viewBox ?? '',
    css: namespaceCss(styleText(root), config.prefix),
    groups: root.children.filter(node => node.tag === 'g'),
    holesGroup: group(config.holes),
    colorsGroup,
    slots: ordered,
    slotById: new Map(ordered.map(slot => [slot.id, slot])),
  }
}

/** Layer id of a top-level template group. */
export function groupLayerId(sheet: SheetId, node: SvgNode): string {
  return groupLayerIdOf(sheet, node.attrs.id ?? '')
}

/**
 * Layer tree for a template page: slots, registration marks, base art.
 * Slot layers use slot ids; the other layers use group layer ids.
 */
export function buildTemplateLayers(model: TemplateModel): LayerNode[] {
  const baseArt = model.groups.filter(node => node !== model.holesGroup && node !== model.colorsGroup)
  return [
    {
      id: `${model.sheet}:slots`,
      name: 'Slots',
      type: 'group',
      children: model.slots.map(slot => ({ id: slot.id, name: `${slot.label} · b${slot.band}c${slot.col}`, type: 'layer' })),
    },
    { id: groupLayerId(model.sheet, model.holesGroup), name: 'Registration marks', type: 'layer' },
    {
      id: `${model.sheet}:base-art`,
      name: 'Base art',
      type: 'group',
      children: baseArt.map(node => ({
        id: groupLayerId(model.sheet, node),
        name: node.attrs.id !== undefined && node.attrs.id === SHEETS[model.sheet].sample
          ? 'Sample legend'
          : node.attrs['data-name'] ?? node.attrs.id ?? node.tag,
        type: 'layer',
      })),
    },
  ]
}
