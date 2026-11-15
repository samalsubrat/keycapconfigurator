'use client'

import { useCallback, useEffect, useMemo } from "react";
import LeftBar from "./components/LeftBar";
import MainArea from "./components/MainArea";
import RightBar from "./components/RightBar";
import { loadFontCatalog } from "@/lib/fonts/font-store";
import { commandOf, isOwnedByControl, runCommand } from "@/lib/keyboard-shortcuts";
import { useDesignAutosave } from "@/lib/persistence/use-design-autosave";
import { composeDesign } from "@/lib/layers";
import { keyOfSlot, slotMap } from "@/lib/slot-map";
import { resolveSelection } from "@/lib/selection";
import { buildDesignLayers, type DesignModel } from "@/lib/svg/design-model";
import { buildTemplateLayers, sheetOfPage } from "@/lib/svg/template-model";
import { useSvgModels } from "@/lib/svg/use-svg-models";
import { editorStore, useEditorStore } from "@/store/editor-store";

/** Design element ids a design-page layer stands for: itself, or the keys of a row group. */
function designIdsOfLayer(design: DesignModel, layerId: string): string[] {
  if (design.keyById.has(layerId) || design.legendById.has(layerId) || design.iconById.has(layerId) || design.imageById.has(layerId)) return [layerId];
  return design.keys.filter(key => key.rowGroup.id === layerId).map(key => key.id);
}

export default function Home() {
  const { models, error } = useSvgModels();
  const activePage = useEditorStore(s => s.activePage);
  const selection = useEditorStore(s => s.selection);
  const layerEdits = useEditorStore(s => s.layers);
  const sheet = sheetOfPage(activePage);

  // The artwork as parsed, and the design as edited: the artwork with the
  // layers the user added, removed or reordered (see src/lib/layers.ts).
  const artwork = models?.design ?? null;
  const design = useMemo(() => (artwork ? composeDesign(artwork, layerEdits) : null), [artwork, layerEdits]);

  // The Layers panel is derived from the active page's SVG, so it is page-scoped.
  const layers = useMemo(() => {
    if (!models || !design) return [];
    return sheet ? buildTemplateLayers(models.templates[sheet]) : buildDesignLayers(design);
  }, [models, design, sheet]);

  // Layers that stand for the current selection: the design ids themselves on
  // the design page, the slots of the selected keys on a template page.
  const layerSelection = useMemo(() => {
    if (!design) return [];
    if (!sheet) return selection;
    return resolveSelection(design, selection).keys.flatMap(key => {
      const ref = slotMap[key.id];
      return ref && ref.sheet === sheet ? [ref.slotId] : [];
    });
  }, [design, sheet, selection]);

  const handleLayerSelect = useCallback((ids: string[]) => {
    if (!models || !design) return;
    const { select } = editorStore.getState();
    if (!sheet) {
      select(ids.flatMap(id => designIdsOfLayer(design, id)));
      return;
    }
    // Template pages are read-only: picking a slot selects the design key
    // printed in it. Other layers (grid, registration marks) select nothing.
    const slotIds = ids.filter(id => models.templates[sheet].slotById.has(id));
    if (ids.length > 0 && slotIds.length === 0) return;
    select(slotIds.flatMap(id => keyOfSlot.get(id) ?? []));
  }, [models, design, sheet]);

  // The Google Fonts catalogue, for the font picker.
  useEffect(() => {
    void loadFontCatalog();
  }, []);

  // Autosave to this browser, restoring the last design once the artwork is parsed.
  useDesignAutosave(artwork);

  // Editor shortcuts (see keyboard-shortcuts.ts), except while a field or a
  // widget that handles its own keys has focus.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isOwnedByControl(e.target)) return;
      const command = commandOf(e);
      if (command && runCommand(command, editorStore, design)) e.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [design]);

  return (
    <div className="flex h-screen overflow-hidden">
      <LeftBar layers={layers} layerSelection={layerSelection} onLayerSelect={handleLayerSelect} design={design} artwork={artwork} />
      <MainArea models={models} design={design} error={error} />
      <RightBar design={design} />
    </div>
  );
}
