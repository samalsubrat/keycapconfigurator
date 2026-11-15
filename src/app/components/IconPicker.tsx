'use client'

import React, { memo, useState } from 'react'
import { RotateCcw, Search } from 'lucide-react'
import type { ElementOverrides } from '@/app/types'
import { Button } from '@/components/ui/button'
import { iconLoadError, searchIcons, useIcon } from '@/lib/icons/lucide'
import { iconName, summarize } from '@/lib/selection'
import type { DesignIcon } from '@/lib/svg/design-model'
import { editorStore } from '@/store/editor-store'
import { LucidePreview } from './LucideShapes'

/** Tiles shown at once; searching narrows the rest. */
export const ICON_GRID_LIMIT = 60

const IconTile = memo(function IconTile({ name, active, disabled, onPick }: {
  name: string
  active: boolean
  disabled: boolean
  onPick: (name: string) => void
}) {
  const state = useIcon(name)
  return (
    <button
      type='button'
      title={name}
      aria-label={name}
      aria-pressed={active}
      disabled={disabled}
      onClick={() => onPick(name)}
      className={`flex aspect-square items-center justify-center rounded-sm border text-gray-700 enabled:cursor-pointer enabled:hover:bg-gray-100 disabled:opacity-40 ${active ? 'border-blue-500 bg-blue-50 text-black' : 'border-transparent'}`}
    >
      {state?.status === 'ready'
        ? <LucidePreview node={state.node} size={18} />
        : <span className='size-[18px] rounded-sm bg-gray-100' aria-hidden='true' />}
    </button>
  )
})

/**
 * Change the selected icons to lucide icons, or go back to what they were:
 * the file's artwork, or the icon an added layer started as. Every pick is
 * one undoable step on all selected icons.
 */
const IconPicker = ({ icons, overrides }: { icons: DesignIcon[]; overrides: ElementOverrides }) => {
  const [query, setQuery] = useState('')
  const ids = icons.map(i => i.id)
  const enabled = ids.length > 0
  const current = summarize(icons.map(i => iconName(i, overrides[i.id]) ?? null))
  const replaced = icons.some(i => overrides[i.id]?.icon !== undefined)
  const { names, total } = searchIcons(query, ICON_GRID_LIMIT)
  const error = current.value ? iconLoadError(current.value) : undefined

  const pick = (name: string) => editorStore.getState().setOverride(ids, { icon: name })
  const reset = () => editorStore.getState().setOverride(ids, { icon: undefined })

  const currentLabel = !enabled ? '—' : current.mixed ? 'Mixed' : current.value ?? 'Original artwork'

  return (
    <div className='space-y-2'>
      <div className='flex items-center justify-between gap-2'>
        <p className='min-w-0 truncate text-xs text-muted-foreground'>
          Current: <span data-testid='current-icon' className='text-black'>{currentLabel}</span>
        </p>
        <Button type='button' variant='outline' size='xs' disabled={!enabled || !replaced} onClick={reset} title='Go back to the icon this layer started with'>
          <RotateCcw /> Original
        </Button>
      </div>
      {!enabled && <p className='text-xs text-muted-foreground'>Select a key with an icon, such as Caps Lock, Enter or an arrow key, or add an icon to a key from the Layers panel.</p>}
      {error && <p role='alert' className='text-xs text-destructive'>{error}</p>}
      <div className='relative'>
        <Search className='pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-gray-400' />
        <input
          type='search'
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder='Search icons'
          aria-label='Search icons'
          disabled={!enabled}
          className='h-8 w-full rounded-md border border-gray-300 bg-white pl-7 pr-2 text-sm outline-none focus-visible:border-ring disabled:opacity-50'
        />
      </div>
      <div role='group' aria-label='Icons' className='grid max-h-56 grid-cols-6 gap-1 overflow-y-auto'>
        {names.map(name => (
          <IconTile key={name} name={name} active={enabled && !current.mixed && current.value === name} disabled={!enabled} onPick={pick} />
        ))}
      </div>
      <p className='text-xs text-muted-foreground'>
        {total === 0 ? 'No icons match.' : total > names.length ? `Showing ${names.length} of ${total}. Search to find more.` : `${total} icon${total === 1 ? '' : 's'}.`}
        {' '}Icons by Lucide (ISC licence).
      </p>
    </div>
  )
}

export default IconPicker
