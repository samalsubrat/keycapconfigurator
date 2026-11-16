/**
 * Lines that keep their on-screen width at any zoom: selection outlines and
 * the keycap-top guides. `vector-effect: non-scaling-stroke` keeps them from
 * scaling with the SVG's own fit to the page, but not with the CSS zoom of
 * the design canvas (use-canvas-zoom.ts); these classes divide that out. The
 * canvas sets ZOOM_VARIABLE; elsewhere (template pages) it is unset and the
 * width is as given.
 */

export const ZOOM_VARIABLE = '--kc-zoom'
export const SCREEN_STROKE_1 = 'kc-screen-stroke-1'
export const SCREEN_STROKE_2 = 'kc-screen-stroke-2'
export const SCREEN_STROKE_3 = 'kc-screen-stroke-3'

export const SCREEN_STROKE_CSS = [
  `.${SCREEN_STROKE_1}{stroke-width:calc(1px / var(${ZOOM_VARIABLE}, 1))}`,
  `.${SCREEN_STROKE_2}{stroke-width:calc(2px / var(${ZOOM_VARIABLE}, 1))}`,
  `.${SCREEN_STROKE_3}{stroke-width:calc(3px / var(${ZOOM_VARIABLE}, 1))}`,
].join('')
