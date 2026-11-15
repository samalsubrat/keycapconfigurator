# Reference configurator: observed data model (Phase R3)

**No request or response body was captured.** R1's inspection window saw no requests, and R2's `observe_web_session` keeps navigation metadata only. So this file describes **structure inferred from the UI and from static analysis**, with no values and no JSON shapes. Every field is tagged.

## Configuration (INFERRED)

```
Design
├── name                       text                         OBSERVED: editable name field (E2)
├── setup                                                   INFERRED: Setup tab (E2) and URL parameter names (E4)
│   ├── profile                identifier                   INFERRED (E4 "profile")
│   ├── language               identifier                   INFERRED (E4 "language")
│   └── layout                 identifier or custom layout  INFERRED (E4 "customLayout", "standard")
└── keys[]                     one per physical key         OBSERVED: an id attribute on each key element (E2)
    ├── id                     key identifier               OBSERVED (attribute exists; values not recorded)
    ├── code?                  possibly a scan code         UNKNOWN (an extra attribute on 105 of 106 keys)
    ├── capColour              palette swatch or hex        INFERRED (D1–D3)
    └── legends[]              ordered list                 OBSERVED: list per key; reorderable (E2)
        ├── kind               text | icon                  OBSERVED: Add Text / Add Icon (E2)
        ├── content            text, or an icon reference   INFERRED
        ├── font?              family, weight, size         UNKNOWN (controls not shown at rest)
        ├── colour             palette swatch or hex        INFERRED
        └── transform          x, y, size, rotation,        OBSERVED: fields and buttons (E2)
                               flipX, flipY
```

## Persistence and transport (structure only)

| Item | Structure | Tag | Evidence |
| --- | --- | --- | --- |
| Local store | One IndexedDB database. Object stores are UNKNOWN | OBSERVED (name only) | E2 |
| Cookie preferences | One `localStorage` key | OBSERVED (key only) | E2 |
| Shared design | A server resource fetched through `/api/keycaps/shared-designs` | OBSERVED (static call) | E4 |
| URL seeding | Query parameters `share`, `preset`, `profile`, `language`, `customLayout` | INFERRED, low confidence | E4 |
| Font files | `/api/configurator/font-object/<hash>.woff2` | OBSERVED | E2 |

## How it differs from our model

These differences are inputs to the gap analysis.

- **Legends.** The reference treats legends as an *ordered, editable list per key*. Our app's legends are fixed by the artwork, and we store per-element overrides (`ElementOverrides` in `src/app/types.ts`).
- **Colour.** The reference colours point at palette swatches. Ours are free hex values.
