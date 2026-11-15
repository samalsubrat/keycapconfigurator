'use client'

import React, { useRef } from 'react'
import { ArrowDown, ArrowUp, ImagePlus, Shapes, Trash2, Type } from 'lucide-react'
import { PICTURE_ACCEPT } from '@/lib/images/load-picture'
import {
  addLayer, addPictureFile, canMoveLayer, isLayerId, moveLayer, removeLayers, type StackDirection,
} from '@/lib/layers'
import { resolveSelection } from '@/lib/selection'
import type { DesignModel } from '@/lib/svg/design-model'
import { editorStore, useEditorStore } from '@/store/editor-store'

interface ToolButtonProps {
  label: string
  /** Shown instead of the label while the button is disabled. */
  hint: string
  disabled: boolean
  onClick: () => void
  children: React.ReactNode
}

function ToolButton({ label, hint, disabled, onClick, children }: ToolButtonProps) {
  return (
    <button
      type='button'
      aria-label={label}
      title={disabled ? hint : label}
      disabled={disabled}
      onClick={onClick}
      className='flex size-6 items-center justify-center rounded-sm text-gray-600 enabled:cursor-pointer enabled:hover:bg-gray-100 enabled:hover:text-black disabled:opacity-35'
    >
      {children}
    </button>
  )
}

/**
 * The layer tools of the design page: add a text, an icon or a picture to
 * the selected key, restack the selected layer, delete the selected layers.
 * Every action is one undo step.
 */
const LayerToolbar = ({ design }: { /** The design as edited; null while the artwork loads. */ design: DesignModel | null }) => {
  const selection = useEditorStore(s => s.selection)
  const onDesignPage = useEditorStore(s => s.activePage === 'design')
  const fileRef = useRef<HTMLInputElement>(null)
  /** The key the file dialog was opened for. */
  const pictureKey = useRef<string | null>(null)

  const active = design !== null && onDesignPage
  // Layers are added to one key: the selected key, or the key of the selected layers.
  const keys = active ? resolveSelection(design, selection).keys : []
  const targetKey = keys.length === 1 ? keys[0] : null
  const selectedLayers = active ? selection.filter(id => isLayerId(design, id)) : []
  const moving = selectedLayers.length === 1 ? selectedLayers[0] : null

  const addHint = !active ? 'Layers are edited on the Design page' : 'Select one key to add a layer to it'
  const layerHint = !active ? 'Layers are edited on the Design page' : 'Select a layer inside a key'

  const add = (kind: 'text' | 'icon') => {
    if (design && targetKey) addLayer(editorStore, design, targetKey.id, { kind })
  }
  const move = (direction: StackDirection) => {
    if (design && moving) moveLayer(editorStore, design, moving, direction)
  }
  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0]
    // Clear the input so choosing the same file again still fires a change.
    e.currentTarget.value = ''
    const keyId = pictureKey.current
    if (file && design && keyId) void addPictureFile(editorStore, design, keyId, file)
  }

  return (
    <div role='toolbar' aria-label='Layer tools' className='flex items-center gap-0.5'>
      <ToolButton label='Add text' hint={addHint} disabled={!targetKey} onClick={() => add('text')}>
        <Type className='size-3.5' />
      </ToolButton>
      <ToolButton label='Add icon' hint={addHint} disabled={!targetKey} onClick={() => add('icon')}>
        <Shapes className='size-3.5' />
      </ToolButton>
      <ToolButton
        label='Add picture' hint={addHint} disabled={!targetKey}
        onClick={() => {
          pictureKey.current = targetKey?.id ?? null
          fileRef.current?.click()
        }}
      >
        <ImagePlus className='size-3.5' />
      </ToolButton>
      <input
        ref={fileRef}
        type='file'
        accept={PICTURE_ACCEPT}
        className='hidden'
        aria-label='Picture to add'
        data-testid='layer-picture-input'
        onChange={onFile}
      />
      <span className='mx-0.5 h-4 w-px bg-gray-300' aria-hidden='true' />
      <ToolButton
        label='Bring forward' hint={moving ? 'Already at the front' : 'Select one layer inside a key'}
        disabled={!design || !moving || !canMoveLayer(design, moving, 'forward')}
        onClick={() => move('forward')}
      >
        <ArrowUp className='size-3.5' />
      </ToolButton>
      <ToolButton
        label='Send backward' hint={moving ? 'Already at the back' : 'Select one layer inside a key'}
        disabled={!design || !moving || !canMoveLayer(design, moving, 'backward')}
        onClick={() => move('backward')}
      >
        <ArrowDown className='size-3.5' />
      </ToolButton>
      <ToolButton
        label='Delete layer' hint={layerHint} disabled={selectedLayers.length === 0}
        onClick={() => { if (design) removeLayers(editorStore, design, selectedLayers) }}
      >
        <Trash2 className='size-3.5' />
      </ToolButton>
    </div>
  )
}

export default LayerToolbar
