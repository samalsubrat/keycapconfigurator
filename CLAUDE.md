# Keycap Configurator

## Overview

This is a Next.js 16 App Router application for interactively configuring keyboard keycap SVG artwork. The main experience is a client-side editor with:

- A left layer navigator for keyboard rows and individual keycaps.
- A central SVG preview/editor.
- A right panel for theme and per-keycap style overrides.
- Supporting views for the R1/R2 and R3/R4 keycap groups.

## Project Structure

- `src/app/page.tsx` - client-side application state and editor composition.
- `src/app/components/` - editor UI and SVG-related components.
- `src/app/types.ts` - shared layer and style override types plus SVG row classification.
- `src/lib/` - reusable utilities, including SVG class namespacing.
- `public/` - static SVG artwork.
- `src/components/ui/` - reusable shadcn/Radix-style UI primitives.

Use the `@/*` TypeScript alias for imports from `src`.

## Development

Use pnpm:

```bash
pnpm install
pnpm dev
pnpm lint
pnpm build
```

`pnpm-workspace.yaml` explicitly allows the required dependency build scripts for `msw`, `sharp`, and `unrs-resolver`. Preserve those approvals when updating dependencies.

## Implementation Conventions

- Keep editor interactions in client components and preserve the state flow from `page.tsx` into the left, center, and right panels.
- Use the shared types in `src/app/types.ts` for layer trees and per-element style overrides instead of duplicating shapes.
- Treat SVG text element IDs and row classification as part of the editor's interaction model; changes to SVG parsing should preserve stable IDs and row ordering.
- Namespace CSS classes when injecting multiple inline SVGs so their styles do not collide.
- Prefer existing UI primitives in `src/components/ui/` and existing Tailwind/shadcn styling patterns before adding new primitives.
- Keep TypeScript strictness intact and avoid unnecessary type assertions.
- Update metadata in `src/app/layout.tsx` when changing the product identity or page title.

## Validation

Run `pnpm lint` for source changes. Run `pnpm build` for changes affecting routing, rendering, SVG processing, dependencies, or production behavior.
