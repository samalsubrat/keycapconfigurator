'use client'

import { useCallback, useEffect, useMemo } from "react";
import LeftBar from "./components/LeftBar";
import MainArea from "./components/MainArea";
import RightBar from "./components/RightBar";
import { loadFontCatalog } from "@/lib/fonts/font-store";
import { keyOfSlot, slotMap } from "@/lib/slot-map";
import { resolveSelection } from "@/lib/selection";
import { buildDesignLayers, type DesignModel } from "@/lib/svg/design-model";
import { buildTemplateLayers, sheetOfPage } from "@/lib/svg/template-model";
import { useSvgModels } from "@/lib/svg/use-svg-models";
import { editorStore, useEditorStore } from "@/store/editor-store";

/** Design element ids a design-page layer stands for: itself, or the keys of a row group. */
function designIdsOfLayer(design: DesignModel, layerId: string): string[] {
  if (design.keyById.has(layerId) || design.legendById.has(layerId) || design.iconById.has(layerId)) return [layerId];
  return design.keys.filter(key => key.rowGroup.id === layerId).map(key => key.id);
}

function isTextEntry(target: EventTarget | null): boolean {
  return target instanceof HTMLElement
    && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

export default function Home() {
  const { models, error } = useSvgModels();
  const activePage = useEditorStore(s => s.activePage);
  const selection = useEditorStore(s => s.selection);
  const sheet = sheetOfPage(activePage);

  // The Layers panel is derived from the active page's SVG, so it is page-scoped.
  const layers = useMemo(() => {
    if (!models) return [];
    return sheet ? buildTemplateLayers(models.templates[sheet]) : buildDesignLayers(models.design);
  }, [models, sheet]);

  // Layers that stand for the current selection: the design ids themselves on
  // the design page, the slots of the selected keys on a template page.
  const layerSelection = useMemo(() => {
    if (!models) return [];
    if (!sheet) return selection;
    return resolveSelection(models.design, selection).keys.flatMap(key => {
      const ref = slotMap[key.id];
      return ref && ref.sheet === sheet ? [ref.slotId] : [];
    });
  }, [models, sheet, selection]);

  const handleLayerSelect = useCallback((ids: string[]) => {
    if (!models) return;
    const { select } = editorStore.getState();
    if (!sheet) {
      select(ids.flatMap(id => designIdsOfLayer(models.design, id)));
      return;
    }
    // Template pages are read-only: picking a slot selects the design key
    // printed in it. Other layers (grid, registration marks) select nothing.
    const slotIds = ids.filter(id => models.templates[sheet].slotById.has(id));
    if (ids.length > 0 && slotIds.length === 0) return;
    select(slotIds.flatMap(id => keyOfSlot.get(id) ?? []));
  }, [models, sheet]);

  // The Google Fonts catalogue, for the font picker.
  useEffect(() => {
    void loadFontCatalog();
  }, []);

  // Undo / redo shortcuts, except while typing in a field.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || isTextEntry(e.target)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        editorStore.getState().undo();
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        editorStore.getState().redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="flex h-screen overflow-hidden">
      <LeftBar layers={layers} layerSelection={layerSelection} onLayerSelect={handleLayerSelect} />
      <MainArea models={models} error={error} />
      <RightBar design={models?.design ?? null} />
    </div>
  );
}
