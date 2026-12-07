# Design-system themes

Themes are host configuration, not part of the app blueprint. The same JSON, records, routes, and actions run in either theme:

```sh
node src/cli.mjs serve ./apps --theme midnight
node src/cli.mjs serve ./apps --theme-file examples/midnight-theme.json
```

Open the Equipment Requests app to see the example's workflow-specific styling. The showcase uses the palettes in [flagship-themes.json](../examples/flagship-themes.json) for its four demos. The same palette catalog styles Studio app previews, including Asset Register, Church Ministry Hub, Admin Operations Desk, and Team Resource Hub. Studio controls keep the default violet palette. With no flags, `serve` applies those palettes to recognized bundled examples and uses the light theme for other apps. Either CLI flag applies its theme to every app in that run.

Embedded hosts can pass a preset or theme object as `theme` in `createAppServer`. To set a theme for an individual app, pass `appThemes` keyed by app ID, such as `{ northline: { density: 'compact' } }`. Apps without an entry use the host's `theme`.

A theme file accepts `base` (`light` or `midnight`, default `light`), global `tokens`, and `components`. Set `typography` to `humanist` to use the alternate system font stack. Set `density` to `compact` to tighten panel gaps and record spacing. The defaults are `system` and `comfortable`. Component overrides are keyed by registered capability type (for example `workflow` or `entity-list`). They apply only within that rendered component; a nested capability's overrides take precedence for the tokens it sets. Optional capabilities must be enabled by the host before their types can be used in a theme.

| Tokens | Use |
| --- | --- |
| `canvas`, `surface` | App background and panel/control backgrounds; `canvas` is global only. |
| `navigationSurface` | App navigation background, which defaults to `surface`. This is a global token. |
| `text`, `muted`, `accent` | Main, secondary, and interactive text. |
| `border`, `inputBorder`, `focus` | Panel outlines, input borders, and keyboard focus ring. |
| `accentSurface`, `accentText` | Selected rows and emphasis backgrounds, plus button text. |
| `radius` | Panel corner radius, an integer from 0 to 32 CSS pixels. |

Colors must use six-digit hex. Unknown or malformed values stop startup. Custom palettes should be checked for contrast against their actual backgrounds. Tokens style Sintheto's app shell and built-in markup, not the workspace homepage or internal styles owned by optional UI packs. Registered components can opt into the same contract using the `--sin-*` CSS variables (e.g. `--sin-accent-surface`).

## Bundled themes and browser coverage

| Workspace | Theme and layout | Checked in Studio |
| --- | --- | --- |
| Northline Spend Desk | Slate and indigo, compact | Purchase register and status labels |
| Hospital Facilities Desk | Cool neutrals and teal, humanist type | Equipment availability and tagged records |
| Service Desk | Warm neutrals and blue, compact | Request queue and assignment controls |
| Customer Onboarding | Terracotta and sand, humanist type | Launch queue and rollout status |
| Asset Register | Olive and pale green, compact | Repair intake |
| Church Ministry Hub | Cranberry and lavender, humanist type | Volunteer assignments and arrival detail |
| Admin Operations Desk | Ochre and parchment, compact | Review-only queue and confirmed approval |
| Team Resource Hub | Ink blue and paper, editorial shell | Policy navigation and search |

Checked the read-only starter and the working copy at 1280 and 390 CSS
pixels in Chromium. Keyboard focus stayed visible when navigating to each
task. The Studio shell and custom drafts kept the default palette.
The automated suite checks contrast across all eight palettes and verifies
the theme tokens in each starter's preview. Physical devices and
assistive technology have a separate acceptance gate.


## Use your own table component

A trusted host can override the table inside the built-in `entity-list`
capability without changing any app JSON. Run the dependency-free example:

```sh
node examples/customer-table-host.mjs
```

Go to `http://127.0.0.1:3000/directory`, add a few directory entries, then open
the list. The example uses a separate demo data directory by default.

Set `renderers: { entityTableV1: yourTable }` on `createAppServer`. The renderer
receives a frozen model with `caption`, ordered `headers`, and current-page
`rows`. Each row includes display `cells`, a `selected` flag, a relative
`href`, and a plain-text `linkLabel`. Use the provided `escape(text)` helper
when emitting labels or cells as HTML, and `renderRecordLink(row)` for the
accessible built-in selection link.

Return a synchronous HTML string with a semantic table and keyboard-accessible
row links. This slot replaces just the table; the runtime still handles
search, filtering, sorting, pagination, mobile cards, details, validation,
and writes. No storage handles or action handlers are passed to the renderer.
The host explicitly registers trusted server-side code; app JSON cannot
register a renderer, supply code, or load a module. This does not add support for
third-party client scripts or override the website homepage.
