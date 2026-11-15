'use client'

import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react'
import Image from 'next/image';
import { ChevronRight, Pencil, Redo2, Undo2, Eye, EyeOff, Image as ImageIcon, Shapes, Type } from 'lucide-react';
import { Input } from '@/components/ui/input';
import {
    Combobox,
    ComboboxContent,
    ComboboxEmpty,
    ComboboxInput,
    ComboboxItem,
    ComboboxList,
} from "@/components/ui/combobox"
import { type LayerNode, type PageId } from '../types';
import type { DesignModel } from '@/lib/svg/design-model';
import { selectCanRedo, selectCanUndo, useEditorStore } from '@/store/editor-store';
import DesignFileControls from './DesignFileControls';
import LayerToolbar from './LayerToolbar';

/** The glyph in front of a design layer's name, by what the layer draws. */
const KIND_GLYPH = { text: Type, icon: Shapes, image: ImageIcon } as const;

// ─── Helpers ────────────────────────────────────────────────────────────

function updateNodeName(nodes: LayerNode[], id: string, newName: string): LayerNode[] {
    return nodes.map(node => {
        if (node.id === id) return { ...node, name: newName };
        if (node.children) return { ...node, children: updateNodeName(node.children, id, newName) };
        return node;
    });
}

function getFlatVisibleIds(nodes: LayerNode[], expandedIds: Set<string>): string[] {
    const result: string[] = [];
    for (const node of nodes) {
        result.push(node.id);
        if (node.type === 'group' && expandedIds.has(node.id) && node.children) {
            result.push(...getFlatVisibleIds(node.children, expandedIds));
        }
    }
    return result;
}

function findLayer(nodes: LayerNode[], id: string): LayerNode | undefined {
    for (const node of nodes) {
        if (node.id === id) return node;
        const found = node.children ? findLayer(node.children, id) : undefined;
        if (found) return found;
    }
    return undefined;
}

function getDescendantIds(node: LayerNode): string[] {
    return (node.children ?? []).flatMap(child => [child.id, ...getDescendantIds(child)]);
}

/** Ids of every group that has one of the targets somewhere below it. */
function getAncestorIds(nodes: LayerNode[], targets: Set<string>): string[] {
    const result: string[] = [];
    for (const node of nodes) {
        if (!node.children) continue;
        if (getDescendantIds(node).some(id => targets.has(id))) result.push(node.id);
        result.push(...getAncestorIds(node.children, targets));
    }
    return result;
}

// ─── RenameInput ────────────────────────────────────────────────────────
// Mounted only while a row is being renamed, so its draft value starts from
// the current name on every rename without syncing state in an effect.

interface RenameInputProps {
    initialName: string;
    onFinish: (newName: string) => void;
    onCancel: () => void;
}

const RenameInput: React.FC<RenameInputProps> = ({ initialName, onFinish, onCancel }) => {
    const inputRef = useRef<HTMLInputElement>(null);
    const [value, setValue] = useState(initialName);

    useEffect(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
    }, []);

    return (
        <input
            ref={inputRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
                if (e.key === 'Enter') onFinish(value);
                else if (e.key === 'Escape') onCancel();
            }}
            onBlur={() => onFinish(value)}
            className='text-sm bg-white text-black border border-gray-300 rounded -ml-2 pl-2 pr-1  h-full outline-none flex-1 min-w-0'
            onClick={(e) => e.stopPropagation()}
        />
    );
};

// ─── LayerRow (recursive) ───────────────────────────────────────────────

interface LayerRowProps {
    node: LayerNode;
    depth: number;
    expandedIds: Set<string>;
    selectedIds: Set<string>;
    hiddenIds: Set<string>;
    hoveredId: string | null;
    renamingId: string | null;
    /** Layers the user renamed in the panel; their name no longer follows their text. */
    renamedIds: ReadonlySet<string>;
    onToggleExpand: (id: string) => void;
    onSelect: (id: string, e: React.MouseEvent) => void;
    onToggleVisibility: (id: string) => void;
    onSetHovered: (id: string | null) => void;
    onStartRename: (id: string) => void;
    onFinishRename: (id: string, newName: string) => void;
    onCancelRename: () => void;
}

const LayerRow: React.FC<LayerRowProps> = ({
    node, depth, expandedIds, selectedIds, hiddenIds,
    hoveredId, renamingId, renamedIds, onToggleExpand, onSelect,
    onToggleVisibility, onSetHovered, onStartRename,
    onFinishRename, onCancelRename,
}) => {
    // A text layer is named after what it says now, unless the user renamed it.
    const liveText = useEditorStore(s => (node.kind === 'text' ? s.overrides[node.id]?.text : undefined));
    const shownName = renamedIds.has(node.id) || liveText === undefined ? node.name : liveText === '' ? '(empty)' : liveText;
    const Glyph = node.kind ? KIND_GLYPH[node.kind] : null;
    const isGroup = node.type === 'group';
    const isExpanded = expandedIds.has(node.id);
    const isSelected = selectedIds.has(node.id);
    const isHidden = hiddenIds.has(node.id);
    const isHovered = hoveredId === node.id;
    const isRenaming = renamingId === node.id;

    const paddingLeft = depth * 16 + 4;

    let bgClass = '';
    if (isSelected) bgClass = 'bg-gray-200 text-black font-medium';
    else if (isHovered) bgClass = 'bg-gray-100 ';

    return (
        <>
            <div
                data-layer-selected={isSelected || undefined}
                className={`flex items-center text-sm h-7 cursor-default select-none rounded-sm ${bgClass} ${isHidden ? 'opacity-40' : ''}`}
                style={{ paddingLeft }}
                onMouseEnter={() => onSetHovered(node.id)}
                onMouseLeave={() => onSetHovered(null)}
                onClick={(e) => {
                    e.stopPropagation();
                    onSelect(node.id, e);
                }}
                onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (!isGroup || depth > 0) onStartRename(node.id);
                }}
            >
                {/* Chevron */}
                {isGroup ? (
                    <span
                        className='shrink-0 mr-0.5 cursor-pointer'
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleExpand(node.id);
                        }}
                    >
                        <ChevronRight className={`size-3 transition-transform duration-200 ease-in-out ${isExpanded ? 'rotate-90' : 'rotate-0'} ${isSelected ? 'text-black' : ''}`} />
                    </span>
                ) : (
                    <span className='w-3 shrink-0 mr-0.5' />
                )}

                {Glyph && <Glyph className='size-3 shrink-0 mr-1 text-gray-500' aria-hidden='true' />}

                {/* Name / rename input */}
                {isRenaming ? (
                    <RenameInput
                        initialName={shownName}
                        onFinish={(newName) => onFinishRename(node.id, newName)}
                        onCancel={onCancelRename}
                    />
                ) : (
                    <span className='truncate flex-1'>{shownName}</span>
                )}

                {/* Visibility toggle (visible on hover or when hidden) */}
                {(isHovered || isHidden) && !isRenaming && (
                    <span
                        className='ml-auto mr-1 shrink-0 cursor-pointer'
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleVisibility(node.id);
                        }}
                    >
                        {isHidden
                            ? <EyeOff className={`size-3.5 ${isSelected ? 'text-black' : 'text-gray-400'}`} />
                            : <Eye className={`size-3.5 ${isSelected ? 'text-black' : 'text-gray-500'}`} />
                        }
                    </span>
                )}
            </div>

            {/* Children */}
            {isGroup && isExpanded && node.children?.map(child => (
                <LayerRow
                    key={child.id}
                    node={child}
                    depth={depth + 1}
                    expandedIds={expandedIds}
                    selectedIds={selectedIds}
                    hiddenIds={hiddenIds}
                    hoveredId={hoveredId}
                    renamingId={renamingId}
                    renamedIds={renamedIds}
                    onToggleExpand={onToggleExpand}
                    onSelect={onSelect}
                    onToggleVisibility={onToggleVisibility}
                    onSetHovered={onSetHovered}
                    onStartRename={onStartRename}
                    onFinishRename={onFinishRename}
                    onCancelRename={onCancelRename}
                />
            ))}
        </>
    );
};

// ─── LeftBar ────────────────────────────────────────────────────────────

const PAGES: { id: PageId; name: string }[] = [
    { id: 'design', name: 'Design' },
    { id: 'r1-r2', name: 'R1-R2 Template' },
    { id: 'r3-r4', name: 'R3-R4 Template' },
];

interface LeftBarProps {
    /** Layer tree of the active page (derived from that page's SVG). */
    layers: LayerNode[];
    /** Ids of the layers that stand for the current selection on this page. */
    layerSelection: string[];
    /** The user picked these layers; the page decides what that selects. */
    onLayerSelect: (ids: string[]) => void;
    /** The design as edited (artwork plus layer changes), once loaded; the layer tools work on it. */
    design?: DesignModel | null;
    /** The parsed artwork itself, once loaded; design files are checked against it. */
    artwork?: DesignModel | null;
}

const LeftBar = ({ layers: pageLayers, layerSelection, onLayerSelect, design = null, artwork = null }: LeftBarProps) => {
    const activePage = useEditorStore(s => s.activePage);
    const setActivePage = useEditorStore(s => s.setActivePage);
    const hiddenList = useEditorStore(s => s.hiddenIds);
    const setHiddenIds = useEditorStore(s => s.setHiddenIds);
    const undo = useEditorStore(s => s.undo);
    const redo = useEditorStore(s => s.redo);
    const canUndo = useEditorStore(selectCanUndo);
    const canRedo = useEditorStore(selectCanRedo);
    const showKeycapUnits = useEditorStore(s => s.showKeycapUnits);
    const setShowKeycapUnits = useEditorStore(s => s.setShowKeycapUnits);

    const projectName = useEditorStore(s => s.designName);
    const setProjectName = useEditorStore(s => s.setDesignName);
    const projectNameRef = useRef<HTMLInputElement>(null);
    const frameworks = ["Cherry", "OEM", "DSA", "XDA", "MDA"]
    const language = ["English", "Hindi", "German", "Japanese", "Chinese"]
    const subLegends = ["None", "Devanagari", "Japanese", "Roman"]
    const keycapUnits = ["Hide", "Show"]

    // ── Layers (page-scoped: derived from the active page's SVG) ─────
    // Names shown in the panel = derived layers + local renames
    const [renames, setRenames] = useState<Map<string, string>>(new Map());
    const layers = useMemo(() => {
        let result = pageLayers;
        renames.forEach((name, id) => {
            result = updateNodeName(result, id, name);
        });
        return result;
    }, [pageLayers, renames]);
    const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
    const renamedIds = useMemo(() => new Set(renames.keys()), [renames]);
    const selectedIds = useMemo(() => new Set(layerSelection), [layerSelection]);
    const hiddenIds = useMemo(() => new Set(hiddenList), [hiddenList]);

    const [hoveredId, setHoveredId] = useState<string | null>(null);
    const [renamingId, setRenamingId] = useState<string | null>(null);
    const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);

    // Adjusted during render when the page or selection changes, instead of in an effect:
    // - A new page starts with every layer group collapsed.
    // - On the same page, a new selection (for example from the canvas)
    //   expands the groups that contain it, so the selected layers are visible.
    const selectionKey = layerSelection.join('|');
    const [syncedSelectionKey, setSyncedSelectionKey] = useState('');
    const [syncedPage, setSyncedPage] = useState(activePage);
    if (syncedPage !== activePage) {
        setSyncedPage(activePage);
        setSyncedSelectionKey(selectionKey);
        setExpandedIds(new Set());
        setHoveredId(null);
        setRenamingId(null);
        setLastSelectedId(null);
    } else if (syncedSelectionKey !== selectionKey) {
        setSyncedSelectionKey(selectionKey);
        const missing = getAncestorIds(layers, selectedIds).filter(id => !expandedIds.has(id));
        if (missing.length > 0) setExpandedIds(new Set([...expandedIds, ...missing]));
    }

    // Keep the first selected layer in view inside the scrolling list (for
    // example after picking a key on the canvas expanded its group).
    const layersScrollRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const row = layersScrollRef.current?.querySelector('[data-layer-selected]');
        if (row instanceof HTMLElement && typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' });
    }, [selectionKey, activePage]);

    const toggleExpand = useCallback((id: string) => {
        setExpandedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const handleSelect = useCallback((id: string, e: React.MouseEvent) => {
        if (renamingId) return;

        if (e.ctrlKey || e.metaKey) {
            // Toggle individual selection
            const next = new Set(selectedIds);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            onLayerSelect([...next]);
            setLastSelectedId(id);
        } else if (e.shiftKey && lastSelectedId) {
            // Range selection
            const visibleIds = getFlatVisibleIds(layers, expandedIds);
            const startIdx = visibleIds.indexOf(lastSelectedId);
            const endIdx = visibleIds.indexOf(id);
            if (startIdx !== -1 && endIdx !== -1) {
                const [from, to] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
                onLayerSelect(visibleIds.slice(from, to + 1));
            }
        } else {
            // Single selection
            onLayerSelect([id]);
            setLastSelectedId(id);
        }
    }, [renamingId, lastSelectedId, layers, expandedIds, selectedIds, onLayerSelect]);

    const toggleVisibility = useCallback((id: string) => {
        const next = new Set(hiddenIds);
        const shouldHide = !hiddenIds.has(id);
        // A group takes all of its descendants with it
        const node = findLayer(layers, id);
        for (const target of [id, ...(node ? getDescendantIds(node) : [])]) {
            if (shouldHide) next.add(target);
            else next.delete(target);
        }
        setHiddenIds([...next]);
    }, [layers, hiddenIds, setHiddenIds]);

    const startRename = useCallback((id: string) => {
        setRenamingId(id);
    }, []);

    const finishRename = useCallback((id: string, newName: string) => {
        if (newName.trim()) {
            setRenames(prev => new Map(prev).set(id, newName.trim()));
        }
        setRenamingId(null);
    }, []);

    const cancelRename = useCallback(() => {
        setRenamingId(null);
    }, []);

    const clearSelection = useCallback(() => {
        if (!renamingId) onLayerSelect([]);
    }, [renamingId, onLayerSelect]);

    return (
        <>
            <div className='bg-white w-64 border-r border-gray-300 h-lvh rounded-lg shadow-lg flex flex-col overflow-hidden'>
                {/* header  */}
                <div className='border-b border-gray-300  p-3 shrink-0'>
                    <div className='flex justify-between items-center pl-2 mb-2'>
                        <Image src='/logo.png' alt='Keycap Configurator' width={102} height={36} priority />
                        <div className='flex gap-1 items-center justify-center'>
                            <button type='button' aria-label='Undo' title='Undo (Ctrl+Z)' disabled={!canUndo} onClick={undo} className='text-gray-500 enabled:hover:text-black enabled:cursor-pointer disabled:opacity-40 transition-all duration-300'>
                                <Undo2 className='size-5' />
                            </button>
                            <button type='button' aria-label='Redo' title='Redo (Ctrl+Shift+Z)' disabled={!canRedo} onClick={redo} className='text-gray-500 enabled:hover:text-black enabled:cursor-pointer disabled:opacity-40 transition-all duration-300'>
                                <Redo2 className='size-5' />
                            </button>
                        </div>
                    </div>
                    <div className='relative mb-2'>
                        <Input
                            ref={projectNameRef}
                            placeholder="Enter name"
                            aria-label='Design name'
                            maxLength={200}
                            value={projectName}
                            onChange={(e) => setProjectName(e.target.value)}
                            className='pr-8 border-transparent shadow-none focus-visible:border-ring'
                        />
                        <button
                            type='button'
                            aria-label='Rename design'
                            className='text-gray-500 hover:text-black cursor-pointer absolute right-2 top-1/2 -translate-y-1/2'
                            onClick={() => projectNameRef.current?.focus()}
                        >
                            <Pencil className='size-4' />
                        </button>
                    </div>
                    <DesignFileControls design={artwork} />
                    {/* <h1 className='font-semibold px-2 py-1 bg-gray-200/60 rounded-sm flex justify-between items-center'>Ratna<Pencil className='size-5 text-gray-600'/></h1> */}
                </div>

                {/* selections */}
                <div className='border-b border-gray-300  p-3 grid grid-cols-2 gap-1 shrink-0'>
                    <Combobox items={language} defaultValue="English">
                        <div className='relative' >
                            <span className='absolute top-1 left-3 text-xs text-muted-foreground z-10'>Language</span>
                            <ComboboxInput placeholder="Select a language" className='h-12 [&_input]:pt-4 bg-gray-100' />
                        </div>
                        <ComboboxContent >
                            <ComboboxEmpty>No items found.</ComboboxEmpty>
                            <ComboboxList>
                                {(item) => (
                                    <ComboboxItem key={item} value={item}>
                                        {item}
                                    </ComboboxItem>
                                )}
                            </ComboboxList>
                        </ComboboxContent>
                    </Combobox>
                    <Combobox items={frameworks} defaultValue="Cherry">
                        <div className='relative'>
                            <span className='absolute top-1 left-3 text-xs text-muted-foreground z-10'>Profile</span>
                            <ComboboxInput placeholder="Select a profile" className='h-12 [&_input]:pt-4 bg-gray-100' />
                        </div>
                        <ComboboxContent>
                            <ComboboxEmpty>No items found.</ComboboxEmpty>
                            <ComboboxList>
                                {(item) => (
                                    <ComboboxItem key={item} value={item}>
                                        {item}
                                    </ComboboxItem>
                                )}
                            </ComboboxList>
                        </ComboboxContent>
                    </Combobox>
                    <Combobox items={subLegends} defaultValue="None">
                        <div className='relative'>
                            <span className='absolute top-1 left-3 text-xs text-muted-foreground z-10'>Sub-legend</span>
                            <ComboboxInput placeholder="Select a Sub-legend" className='h-12 [&_input]:pt-4 bg-gray-100' />
                        </div>
                        <ComboboxContent>
                            <ComboboxEmpty>No items found.</ComboboxEmpty>
                            <ComboboxList>
                                {(item) => (
                                    <ComboboxItem key={item} value={item}>
                                        {item}
                                    </ComboboxItem>
                                )}
                            </ComboboxList>
                        </ComboboxContent>
                    </Combobox>
                    <Combobox
                        items={keycapUnits}
                        value={showKeycapUnits ? 'Show' : 'Hide'}
                        onValueChange={(value) => { if (value !== null) setShowKeycapUnits(value === 'Show') }}
                    >
                        <div className='relative'>
                            <span className='absolute top-1 left-3 text-xs text-muted-foreground z-10'>Keycap Units</span>
                            <ComboboxInput placeholder="Display units" className='h-12 [&_input]:pt-4 bg-gray-100' />
                        </div>
                        <ComboboxContent>
                            <ComboboxEmpty>No items found.</ComboboxEmpty>
                            <ComboboxList>
                                {(item) => (
                                    <ComboboxItem key={item} value={item}>
                                        {item}
                                    </ComboboxItem>
                                )}
                            </ComboboxList>
                        </ComboboxContent>
                    </Combobox>

                </div>

                {/* Pages  */}
                <div className='p-3 space-y-2 shrink-0'>
                    <h1 className='text-black font-semibold text-sm'>Pages</h1>
                    {PAGES.map(page => (
                        <button
                            key={page.id}
                            type='button'
                            aria-current={activePage === page.id ? 'page' : undefined}
                            className={`block w-full text-left -ml-1 pl-2 py-1 text-sm rounded-sm cursor-pointer ${activePage === page.id ? 'bg-gray-200 font-medium' : 'text-gray-700 hover:bg-gray-100'}`}
                            onClick={() => setActivePage(page.id)}
                        >
                            {page.name}
                        </button>
                    ))}
                </div>


                {/* layers: take the remaining height and scroll, so Pages stays visible  */}
                <div
                    className='border-b border-gray-300 pt-3 pl-3 flex flex-col gap-2 flex-1 min-h-0'
                    onMouseDown={(e) => {
                        // Only clear if clicking directly on the container, not on a layer row
                        if (e.target === e.currentTarget) {
                            clearSelection();
                        }
                    }}
                    data-layers-container
                >
                    <div className='flex items-center justify-between pr-2 shrink-0'>
                        <h1 className='text-black font-semibold text-sm'>Layers</h1>
                        <LayerToolbar design={design} />
                    </div>
                    <div
                        ref={layersScrollRef}
                        className='space-y-0.5 flex-1 min-h-0 overflow-y-auto pr-3 pb-3'
                        data-layers-scroll
                        onMouseDown={(e) => {
                            // Empty space below the rows clears the selection too.
                            if (e.target === e.currentTarget) clearSelection();
                        }}
                    >
                        {layers.map(node => (
                            <LayerRow
                                key={node.id}
                                node={node}
                                depth={0}
                                expandedIds={expandedIds}
                                selectedIds={selectedIds}
                                hiddenIds={hiddenIds}
                                hoveredId={hoveredId}
                                renamingId={renamingId}
                                renamedIds={renamedIds}
                                onToggleExpand={toggleExpand}
                                onSelect={handleSelect}
                                onToggleVisibility={toggleVisibility}
                                onSetHovered={setHoveredId}
                                onStartRename={startRename}
                                onFinishRename={finishRename}
                                onCancelRename={cancelRename}
                            />
                        ))}
                    </div>
                </div>

            </div>
        </>
    )
}

export default LeftBar