'use client'

import React from 'react'
import { sheetOfPage } from '@/lib/svg/template-model'
import type { SvgModels } from '@/lib/svg/use-svg-models'
import { useEditorStore } from '@/store/editor-store'
import DesignCanvas from './DesignCanvas'
import ExportButton from './ExportButton'
import TemplateCanvas from './TemplateCanvas'

interface MainAreaProps {
    models: SvgModels | null;
    error: string | null;
}

const MainArea = ({ models, error }: MainAreaProps) => {
    const activePage = useEditorStore(s => s.activePage)
    const sheet = sheetOfPage(activePage)

    return (
        <div className="relative flex flex-col flex-1 h-lvh">
            {error && <div className="p-4 text-sm text-destructive">Error: {error}</div>}
            {!error && !models && <span className="p-4 text-sm text-muted-foreground">Loading SVG...</span>}
            {models && !sheet && <DesignCanvas model={models.design} />}
            {models && sheet && (
                <>
                    <div className="absolute right-3 top-3 z-10">
                        <ExportButton models={models} sheet={sheet} />
                    </div>
                    <TemplateCanvas design={models.design} template={models.templates[sheet]} />
                </>
            )}
        </div>
    )
}

export default MainArea
