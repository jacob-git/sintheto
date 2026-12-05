# Design-system themes

Themes are host configuration, not part of the app blueprint. The same JSON, records, routes, and actions run in either theme:

```sh
node src/cli.mjs serve ./apps --theme midnight
node src/cli.mjs serve ./apps --theme-file examples/midnight-theme.json
```

Open the Equipment Requests app to see the example's workflow-specific styling. Omitting the flags uses the light theme. Embedded hosts can pass the same preset name or JSON object as the `theme` option to `createAppServer`.

A theme file accepts `base` (`light` or `midnight`, default `light`), global `tokens`, and `components`. Component overrides are keyed by registered capability type (for example `workflow` or `entity-list`). They apply only within that rendered component; a nested capability's overrides take precedence for the tokens it sets. Optional capabilities must be enabled by the host before their types can be used in a theme.

| Tokens | Use |
| --- | --- |
| `canvas`, `surface` | App background and panel/control backgrounds; `canvas` is global only. |
| `text`, `muted`, `accent` | Main, secondary, and interactive text. |
| `border`, `inputBorder`, `focus` | Panel outlines, input borders, and keyboard focus ring. |
| `accentSurface`, `accentText` | Selected rows and emphasis backgrounds, plus button text. |
| `radius` | Panel corner radius, an integer from 0 to 32 CSS pixels. |

Colors must use six-digit hex. Unknown or malformed values stop startup. Custom palettes should be checked for contrast against their actual backgrounds. Tokens style Sintheto's app shell and built-in markup, not the workspace homepage or internal styles owned by optional UI packs. Registered components can opt into the same contract using the `--sin-*` CSS variables (e.g. `--sin-accent-surface`).
