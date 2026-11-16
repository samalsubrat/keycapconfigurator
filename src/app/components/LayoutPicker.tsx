'use client'

import React from 'react'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@/components/ui/combobox'
import { LAYOUTS, layoutLabel, type KeyboardLayout } from '@/lib/keyboard/layouts'
import { editorStore, useEditorStore } from '@/store/editor-store'

/** A layout as listed: its label, with its script named when that is not Latin (so "Devanagari" finds Hindi, Marathi and Nepali). */
function optionLabel(layout: KeyboardLayout): string {
  const label = layoutLabel(layout)
  const script = layout.script.replace(/_/g, ' ')
  return layout.script === 'Latin' || label.includes(script) ? label : `${label} · ${script}`
}

const OPTIONS: { id: string; label: string }[] = (() => {
  const seen = new Set<string>()
  return LAYOUTS.map(layout => {
    let label = optionLabel(layout)
    if (seen.has(label)) label = `${label} [${layout.id}]`
    seen.add(label)
    return { id: layout.id, label }
  })
})()
const LABEL_OF = new Map(OPTIONS.map(o => [o.id, o.label]))
const ID_OF = new Map(OPTIONS.map(o => [o.label, o.id]))

/** The Language choice that keeps the artwork's own legends. */
export const ARTWORK_LANGUAGE = 'English (US) — as drawn'
/** The Sub-legend choice for none. */
export const NO_SUB_LEGEND = 'None'

interface LayoutPickerProps {
  setting: 'language' | 'subLegend'
}

/**
 * The Language or Sub-legend picker: every keyboard layout, searchable by
 * language, layout name or script. Each change is one undo step.
 */
const LayoutPicker = ({ setting }: LayoutPickerProps) => {
  const current = useEditorStore(s => s.keyboard[setting])
  const off = setting === 'language' ? ARTWORK_LANGUAGE : NO_SUB_LEGEND
  const items = [off, ...OPTIONS.map(o => o.label)]
  const value = current === null ? off : LABEL_OF.get(current) ?? off
  const title = setting === 'language' ? 'Language' : 'Sub-legend'

  return (
    <Combobox
      items={items}
      value={value}
      onValueChange={(next) => {
        if (typeof next !== 'string' || next === value) return
        editorStore.getState().setKeyboard({ [setting]: next === off ? null : ID_OF.get(next) ?? null })
      }}
    >
      <div className='relative' title={value}>
        <span className='absolute top-1 left-3 text-xs text-muted-foreground z-10'>{title}</span>
        <ComboboxInput
          aria-label={title}
          placeholder={setting === 'language' ? 'Search languages' : 'Search sub-legends'}
          className='h-12 [&_input]:pt-4 bg-gray-100'
        />
      </div>
      <ComboboxContent className='w-80'>
        <ComboboxEmpty>No layouts found.</ComboboxEmpty>
        <ComboboxList>
          {(item: string) => (
            <ComboboxItem key={item} value={item}>
              {item}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

export default LayoutPicker
