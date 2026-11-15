'use client'

import { useState, useCallback } from "react";
import LeftBar from "./components/LeftBar";
import MainArea from "./components/MainArea";
import { type LayerNode, type ElementOverrides, type ElementStyleOverride } from "./types";
import RightBar from "./components/RightBar";
import { defaultTheme, type SVGTheme } from "./components/InlineSVG";

export type PageId = 'design' | 'r1-r2' | 'r3-r4';

export default function Home() {
  const [activePage, setActivePage] = useState<PageId>('design');
  const [svgLayers, setSvgLayers] = useState<LayerNode[]>([]);
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  const [theme, setTheme] = useState<SVGTheme>({ ...defaultTheme });
  const [selectedKeycapId, setSelectedKeycapId] = useState<string | null>(null);
  const [elementOverrides, setElementOverrides] = useState<ElementOverrides>(new Map());

  const handleLayersExtracted = useCallback((layers: LayerNode[]) => {
    setSvgLayers(layers);
  }, []);

  const handleHiddenIdsChange = useCallback((ids: Set<string>) => {
    setHiddenIds(ids);
  }, []);

  const handleThemeChange = useCallback((updated: SVGTheme) => {
    setTheme(updated);
  }, []);

  const handleKeycapDoubleClick = useCallback((elementId: string) => {
    setSelectedKeycapId(elementId);
  }, []);

  const handleCanvasClick = useCallback(() => {
    setSelectedKeycapId(null);
  }, []);

  const handleElementOverrideChange = useCallback((id: string, override: ElementStyleOverride) => {
    setElementOverrides(prev => {
      const next = new Map(prev);
      const existing = next.get(id) || {};
      next.set(id, { ...existing, ...override });
      return next;
    });
  }, []);

  // Find the name of the selected keycap from layers
  const selectedKeycapName = (() => {
    if (!selectedKeycapId) return null;
    for (const group of svgLayers) {
      const child = group.children?.find(c => c.id === selectedKeycapId);
      if (child) return child.name;
    }
    return null;
  })();

  return (
    <div className="flex h-screen overflow-hidden">
      <LeftBar
        activePage={activePage}
        onPageChange={setActivePage}
        svgLayers={svgLayers}
        hiddenIds={hiddenIds}
        onHiddenIdsChange={handleHiddenIdsChange}
        externalSelectedId={selectedKeycapId}
      />
      <MainArea
        activePage={activePage}
        onLayersExtracted={handleLayersExtracted}
        hiddenElementIds={hiddenIds}
        theme={theme}
        selectedKeycapId={selectedKeycapId}
        elementOverrides={elementOverrides}
        onKeycapDoubleClick={handleKeycapDoubleClick}
        onCanvasClick={handleCanvasClick}
      />
      <RightBar
        theme={theme}
        onThemeChange={handleThemeChange}
        selectedKeycapId={selectedKeycapId}
        selectedKeycapName={selectedKeycapName}
        elementOverrides={elementOverrides}
        onElementOverrideChange={handleElementOverrideChange}
      />
    </div>
  );
}
