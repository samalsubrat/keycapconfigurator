// ─── Shared types for the keycap configurator ──────────────

/** Pages are editor state, not routes. */
export type PageId = 'design' | 'r1-r2' | 'r3-r4';

export interface LayerNode {
    id: string;
    name: string;
    type: 'group' | 'layer';
    /** What a design layer draws, for its glyph in the panel and its live name. */
    kind?: 'text' | 'icon' | 'image';
    children?: LayerNode[];
}

/**
 * Per-element overrides, keyed by design element id.
 *
 * Legend ids (`svg-text-N`, and added text layers) use every field except
 * `icon`. Key ids (`key-rNcNN`) use `fill` only, as the keycap colour. Icon
 * ids (`key-rNcNN-iconN`, and added icon layers) use `icon` and the position,
 * size, rotation, flip, fill and opacity fields. Added pictures use the
 * position, size, rotation, flip and opacity fields.
 */
export interface ElementStyleOverride {
    fill?: string;          // fill colour (#rrggbb)
    opacity?: number;       // fill opacity, 0–100
    fontFamily?: string;
    fontWeight?: number;
    fontSize?: number;
    fontStyle?: 'normal' | 'italic';
    text?: string;          // replacement legend text
    dx?: number;            // offset from the legend's original position, in SVG units
    dy?: number;
    rotation?: number;      // degrees, clockwise, about the centre of the legend's key
    flipX?: boolean;        // mirrored left-right about the centre of the legend's key
    flipY?: boolean;        // mirrored top-bottom about the centre of the legend's key
    scaleX?: number;        // horizontal stretch about the text origin (Layout W, proportions unlocked)
    scaleY?: number;        // vertical stretch about the text origin (Layout H, proportions unlocked)
    icon?: string;          // icons only: a lucide icon name replacing the file's artwork (src/lib/icons/lucide.ts)
}

/** Element id → individual overrides */
export type ElementOverrides = Record<string, ElementStyleOverride>;

// ── Layers the user adds to, removes from or reorders on a key ──

/** A picture stored with the design: PNG or JPEG bytes as a data URL, and its pixel size. */
export interface PictureData {
    src: string;
    width: number;
    height: number;
    /** The uploaded file's name, shown as the layer's name. */
    name: string;
}

/**
 * A layer added to a key. Its id is `<key id>-add<N>`. A text layer starts as
 * "Text" and an icon layer as a lucide icon; everything the user then changes
 * (text, icon, colour, font, position, size) is an override under the layer's
 * id, exactly as for the artwork's own legends and icons.
 */
export type AddedLayer =
    | { id: string; kind: 'text' }
    | { id: string; kind: 'icon' }
    | ({ id: string; kind: 'image' } & PictureData);

/** What the user changed about the layers of one key. Empty lists are left out. */
export interface KeyLayers {
    /** Layers added to the key, oldest first. */
    added?: AddedLayer[];
    /** Legends and icons of the artwork that were deleted from the key. */
    removed?: string[];
    /**
     * Stacking order, back to front, once the user has reordered the key's
     * layers. Layers missing from it (added later) take their default place:
     * pictures at the back, text and icons at the front.
     */
    order?: string[];
}

/** Key id → the layer changes of that key. Keys without changes have no entry. */
export type LayerEdits = Record<string, KeyLayers>;

// ── Colour/font theme ───────────────────────────────────────
export interface SVGTheme {
    accentColor: string      // cls-1: ESC, arrows, Enter-area keys
    modifierColor: string    // cls-3: F-keys, Ctrl/Alt/Super, numpad top
    alphaColor: string       // cls-6: main alphanumeric keys
    navColor: string         // cls-7: nav cluster - Ins/Home/PgUp etc.
    fontFamily: string
    fontWeight: number
}

export const defaultTheme: SVGTheme = {
    accentColor: '#ffffff',
    modifierColor: '#ffffff',
    alphaColor: '#ffffff',
    navColor: '#ffffff',
    fontFamily: 'Inter',
    fontWeight: 600,
}

/** Map y-coordinate ranges (in SVG units) to row names. Order is the layer order. */
export const ROW_BOUNDARIES: { maxY: number; id: string; name: string }[] = [
    { maxY: 70, id: 'fn-row', name: 'R4 Keycaps (Function)' },
    { maxY: 155, id: 'num-row', name: 'R4 Keycaps (Number)' },
    { maxY: 215, id: 'r3-row', name: 'R3 Keycaps (QWERTY)' },
    { maxY: 260, id: 'r2-row', name: 'R2 Keycaps (Caps)' },
    { maxY: 330, id: 'shift-row', name: 'R1 Keycaps (Shift)' },
    { maxY: 500, id: 'r1-row', name: 'R1 Keycaps (Bottom)' },
];

/** Classify a design element by its y-coordinate into a row group */
export function classifyRow(y: number): { id: string; name: string } {
    for (const b of ROW_BOUNDARIES) {
        if (y < b.maxY) return { id: b.id, name: b.name };
    }
    return { id: 'r1-row', name: 'R1 Keycaps (Bottom)' };
}

/** Extract the y-coordinate from an SVG transform="translate(x y)" string */
export function parseTranslateY(transform: string): number | null {
    // Handles: translate(123.45 67.89) or translate(123.45, 67.89)
    const m = transform.match(/translate\(\s*[\d.-]+[\s,]+([\d.-]+)\s*\)/);
    return m ? parseFloat(m[1]) : null;
}
