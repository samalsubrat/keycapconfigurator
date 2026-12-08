import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { slotMap } from '@/lib/slot-map'
import { buildDesignModel, type DesignModel } from '@/lib/svg/design-model'
import { attachKeyTops, keyTops } from '@/lib/svg/key-tops'
import { buildTemplateModel, SHEETS, type SheetId, type TemplateModel } from '@/lib/svg/template-model'
import { parseSvg } from '@/lib/svg/tree'

/** The real artwork from public/, parsed once per test run. */
const read = (file: string): string => readFileSync(resolve(process.cwd(), 'public', file), 'utf8')

let design: DesignModel | undefined
const templates = new Map<SheetId, TemplateModel>()

/** The design as the app loads it: parsed, with each key's top face attached. */
export function loadDesignModel(): DesignModel {
  if (!design) {
    const artwork = buildDesignModel(parseSvg(read('FullPreview.svg')))
    design = attachKeyTops(artwork, keyTops(artwork, { 'R1-R2': loadTemplateModel('R1-R2'), 'R3-R4': loadTemplateModel('R3-R4') }, slotMap))
  }
  return design
}

export function loadTemplateModel(sheet: SheetId): TemplateModel {
  let model = templates.get(sheet)
  if (!model) {
    model = buildTemplateModel(parseSvg(read(SHEETS[sheet].file)), sheet)
    templates.set(sheet, model)
  }
  return model
}

export function readPublicFile(file: string): string {
  return read(file)
}
