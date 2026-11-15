import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildDesignModel, type DesignModel } from '@/lib/svg/design-model'
import { buildTemplateModel, SHEETS, type SheetId, type TemplateModel } from '@/lib/svg/template-model'
import { parseSvg } from '@/lib/svg/tree'

/** The real artwork from public/, parsed once per test run. */
const read = (file: string): string => readFileSync(resolve(process.cwd(), 'public', file), 'utf8')

let design: DesignModel | undefined
const templates = new Map<SheetId, TemplateModel>()

export function loadDesignModel(): DesignModel {
  design ??= buildDesignModel(parseSvg(read('FullPreview.svg')))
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
