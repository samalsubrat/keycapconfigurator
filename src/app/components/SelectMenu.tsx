'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, SquareDashedMousePointer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ROW_BOUNDARIES } from '@/app/types'
import type { DesignKey, DesignModel, ThemeColorKey } from '@/lib/svg/design-model'
import { editorStore, useEditorStore } from '@/store/editor-store'

/**
 * Select many keycaps at once by group: every key, a colour group (alphas,
 * modifiers, accents, navigation), a row, a size, or the keys like the ones
 * selected. Each choice shows how many keycaps it selects. Shift-click adds
 * the group to the selection instead of replacing it.
 */

export interface KeyGroup {
  id: string
  label: string
  keyIds: string[]
}

export interface KeyGroupSection {
  title: string
  groups: KeyGroup[]
}

const COLOUR_GROUPS: { key: ThemeColorKey; label: string }[] = [
  { key: 'alphaColor', label: 'Alphas' },
  { key: 'modifierColor', label: 'Modifiers' },
  { key: 'accentColor', label: 'Accents' },
  { key: 'navColor', label: 'Navigation' },
]

const sizeOf = (key: DesignKey): string => (key.hUnits === 1 ? `${key.wUnits}u` : `${key.wUnits} × ${key.hUnits}u`)
const ids = (keys: DesignKey[]): string[] => keys.map(k => k.id)

/** The groups the menu offers, for this design and selection. Empty groups are left out. */
export function keyGroups(design: DesignModel, selectedKeys: readonly DesignKey[]): KeyGroupSection[] {
  const nonEmpty = (groups: KeyGroup[]) => groups.filter(g => g.keyIds.length > 0)
  const sizes = [...new Set(design.keys.map(sizeOf))]
    .map(size => ({ size, keys: design.keys.filter(k => sizeOf(k) === size) }))
    .sort((a, b) => a.keys[0].wUnits * a.keys[0].hUnits - b.keys[0].wUnits * b.keys[0].hUnits)
  const sections: KeyGroupSection[] = [
    { title: 'Keyboard', groups: [{ id: 'all', label: 'All keys', keyIds: ids(design.keys) }] },
    {
      title: 'Colour group',
      groups: nonEmpty(COLOUR_GROUPS.map(({ key, label }) => ({ id: `colour:${key}`, label, keyIds: ids(design.keys.filter(k => k.themeColor === key)) }))),
    },
    {
      title: 'Row',
      groups: nonEmpty(ROW_BOUNDARIES.map(row => ({ id: `row:${row.id}`, label: row.name, keyIds: ids(design.keys.filter(k => k.rowGroup.id === row.id)) }))),
    },
    { title: 'Size', groups: sizes.map(({ size, keys }) => ({ id: `size:${size}`, label: size, keyIds: ids(keys) })) },
  ]
  if (selectedKeys.length > 0) {
    const selectedSizes = new Set(selectedKeys.map(sizeOf))
    const selectedColours = new Set(selectedKeys.map(k => k.themeColor))
    sections.push({
      title: 'Like the selection',
      groups: [
        { id: 'like:size', label: 'Same size', keyIds: ids(design.keys.filter(k => selectedSizes.has(sizeOf(k)))) },
        { id: 'like:colour', label: 'Same colour group', keyIds: ids(design.keys.filter(k => selectedColours.has(k.themeColor))) },
      ],
    })
  }
  return sections
}

const SelectMenu = ({ design }: { design: DesignModel }) => {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const selection = useEditorStore(s => s.selection)
  const selectedKeys = useMemo(() => {
    const owners = new Set<string>()
    for (const id of selection) {
      const keyId = design.keyById.has(id) ? id
        : design.legendById.get(id)?.keyId ?? design.iconById.get(id)?.keyId ?? design.imageById.get(id)?.keyId ?? null
      if (keyId) owners.add(keyId)
    }
    return design.keys.filter(k => owners.has(k.id))
  }, [design, selection])
  const sections = useMemo(() => keyGroups(design, selectedKeys), [design, selectedKeys])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const pick = (group: KeyGroup, add: boolean) => {
    const { select } = editorStore.getState()
    select(group.keyIds, add ? 'add' : 'replace')
    setOpen(false)
  }

  return (
    <div ref={rootRef} className='relative' data-testid='select-menu'>
      <Button
        variant='outline' size='sm' className='bg-white'
        aria-expanded={open} aria-haspopup='menu'
        title='Select many keycaps at once: by colour group, row or size. Or drag across empty canvas.'
        onClick={() => setOpen(o => !o)}
      >
        <SquareDashedMousePointer /> Select <ChevronDown className='size-3.5' />
      </Button>
      {open && (
        <div role='menu' aria-label='Select keycaps' className='absolute left-0 top-10 z-30 w-64 max-h-[70vh] overflow-y-auto rounded-md border border-gray-300 bg-white p-1 text-sm shadow-lg'>
          <p className='px-2 py-1 text-xs text-muted-foreground'>Shift-click to add to the selection.</p>
          {sections.map(section => (
            <div key={section.title} role='group' aria-label={section.title} className='py-1'>
              <p className='px-2 pt-1 text-xs font-semibold text-gray-500'>{section.title}</p>
              {section.groups.map(group => (
                <button
                  key={group.id}
                  type='button'
                  role='menuitem'
                  data-group={group.id}
                  className='flex w-full cursor-pointer items-center justify-between gap-2 rounded-sm px-2 py-1 text-left hover:bg-gray-100'
                  onClick={e => pick(group, e.shiftKey)}
                >
                  <span className='truncate'>{group.label}</span>
                  <span className='shrink-0 tabular-nums text-xs text-muted-foreground'>{group.keyIds.length}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default SelectMenu
