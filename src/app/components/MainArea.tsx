'use client'

import React from 'react'
import type { DesignModel } from '@/lib/svg/design-model'
import type { KeyTop } from '@/lib/svg/key-tops'
import { sheetOfPage } from '@/lib/svg/template-model'
import type { SvgModels } from '@/lib/svg/use-svg-models'
import { useEditorStore } from '@/store/editor-store'
import DesignCanvas from './DesignCanvas'
import ExportButton from './ExportButton'
import Preflight from './Preflight'
import SelectMenu from './SelectMenu'
import DesignHistoryMenu from './DesignHistoryMenu'
import TemplateCanvas from './TemplateCanvas'

interface MainAreaProps {
    models: SvgModels | null;
    /** The design as edited: the artwork with the document's layer changes. */
    design: DesignModel | null;
    /** Each key's top face, for the design page. */
    tops: ReadonlyMap<string, KeyTop> | null;
    error: string | null;
}

const MainArea = ({ models, design, tops, error }: MainAreaProps) => {
    const activePage = useEditorStore(s => s.activePage)
    const sheet = sheetOfPage(activePage)

    return (
        <div className="relative flex flex-col flex-1 h-lvh">
            {error && <div className="p-4 text-sm text-destructive">Error: {error}</div>}
            {!error && !models && <span className="p-4 text-sm text-muted-foreground">Loading SVG...</span>}
            {models && design && (
                <div className="absolute left-3 top-3 z-20 flex items-start gap-2">
                    <Preflight design={design} tops={tops} />
                    {/* Group selection works on the design page, where keys are picked. */}
                    {!sheet && <SelectMenu design={design} />}
                    {!sheet && <DesignHistoryMenu artwork={models.design} />}
                </div>
            )}
            {models && design && !sheet && <DesignCanvas model={design} tops={tops ?? undefined} />}
            {models && design && sheet && (
                <>
                    <div className="absolute right-3 top-3 z-10">
                        <ExportButton models={models} sheet={sheet} />
                    </div>
                    <TemplateCanvas design={design} template={models.templates[sheet]} />
                </>
            )}
        </div>
    )
}

export default MainArea
