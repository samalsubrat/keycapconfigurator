'use client'

import { useCallback, useEffect, useMemo } from "react";
import LeftBar from "./components/LeftBar";
import MainArea from "./components/MainArea";
import RightBar from "./components/RightBar";
import { loadFontCatalog } from "@/lib/fonts/font-store";
import { commandOf, isOwnedByControl, runCommand } from "@/lib/keyboard-shortcuts";
import { useDesignAutosave } from "@/lib/persistence/use-design-autosave";
import { useSharedDesign } from "@/lib/persistence/use-shared-design";
import { BOARD_PICTURE_LAYER_ID } from "@/lib/board-picture";
import { composeDesign } from "@/lib/layers";
import { keyOfSlot, slotMap } from "@/lib/slot-map";
import { resolveSelection } from "@/lib/selection";
import { buildDesignLayers, type DesignModel } from "@/lib/svg/design-model";
import { KEY_TOPS_LAYER_ID, keyTops } from "@/lib/svg/key-tops";
import { buildTemplateLayers, sheetOfPage } from "@/lib/svg/template-model";
import { useSvgModels } from "@/lib/svg/use-svg-models";
import { editorStore, useEditorStore } from "@/store/editor-store";

/** Design element ids a design-page layer stands for: itself, or the keys of a row group. */
function designIdsOfLayer(design: DesignModel, layerId: string): string[] {
  // The board picture is selected as itself (it is then moved by dragging on the canvas, or with the arrow keys).
  if (layerId === BOARD_PICTURE_LAYER_ID) return [layerId];
  if (design.keyById.has(layerId) || design.legendById.has(layerId) || design.iconById.has(layerId) || design.imageById.has(layerId)) return [layerId];
  return design.keys.filter(key => key.rowGroup.id === layerId).map(key => key.id);
}

export default function Home() {
  const { models, error } = useSvgModels();
  const activePage = useEditorStore(s => s.activePage);
  const selection = useEditorStore(s => s.selection);
  const layerEdits = useEditorStore(s => s.layers);
  const keyboard = useEditorStore(s => s.keyboard);
  const boardPictureName = useEditorStore(s => s.boardPicture?.name ?? null);
  const sheet = sheetOfPage(activePage);

  // The artwork as parsed, and the design as edited: the artwork with the
  // layers the user added, removed or reordered (see src/lib/layers.ts).
  const artwork = models?.design ?? null;
  const design = useMemo(() => (artwork ? composeDesign(artwork, layerEdits, keyboard) : null), [artwork, layerEdits, keyboard]);
  // Each keycap's top face, from the templates (the key shapes never change, so once per load).
  const tops = useMemo(() => (models ? keyTops(models.design, models.templates, slotMap) : null), [models]);

  // The Layers panel is derived from the active page's SVG, so it is page-scoped.
  const layers = useMemo(() => {
    if (!models || !design) return [];
    if (sheet) return buildTemplateLayers(models.templates[sheet]);
    // The keycap tops are a guide: one layer, first, to show or hide them all.
    // The board picture lies over every key: one layer, after them, while there is one.
    return [
      { id: KEY_TOPS_LAYER_ID, name: 'Keycap tops', type: 'layer' as const },
      ...(boardPictureName !== null
        ? [{ id: BOARD_PICTURE_LAYER_ID, name: `Board picture · ${boardPictureName || 'picture'}`, type: 'layer' as const, kind: 'image' as const }]
        : []),
      ...buildDesignLayers(design),
    ];
  }, [models, design, sheet, boardPictureName]);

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
      const designIds = ids.flatMap(id => designIdsOfLayer(design, id));
      // A guide layer (the keycap tops) selects nothing, and leaves the selection as it is.
      if (ids.length > 0 && designIds.length === 0) return;
      select(designIds);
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
  // A shared link's design opens over it, as one undo step.
  useSharedDesign(artwork);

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
      <MainArea models={models} design={design} tops={tops} error={error} />
      <RightBar design={design} />
    </div>
  );
}
