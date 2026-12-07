# Device, browser, and assistive technology matrix (`SIN-311`)

This matrix separates automated Chromium checks completed on Linux/macOS hosts from the remaining physical device, cross-browser, and screen-reader verification required before general launch (`SIN-311`).

## Automated Chromium baseline (verified)

- **Northline Spend Desk** (`SIN-304`, `SIN-308`): desktop (`1280x720`) and phone (`390x844`) Chromium keyboard-only navigation (`Tab`, `Enter`, `Space`, arrows), focus recovery, Spanish translation walkthrough, and alternate `midnight` / custom theme contrast checks verified. See [flagship-browser-check.md](flagship-browser-check.md) and [themes.md](themes.md).
- **Hospital Facilities Desk** (`SIN-304`, `SIN-308`): desktop and phone Chromium verification of `Filters & sort` disclosure, overview metric drill-down, exclusive maintenance lock, and dark theme contrast.
- **Volunteer Signups & Pallattu packages** (`SIN-304`, `SIN-708`): Spanish locale flow verified in Chromium; genuine `@pallattu/table@0.5.0`, `@pallattu/charts@0.5.0`, and `@pallattu/deck@0.5.0` bundles verified in Chromium with fallback HTML tables intact.

## Real-device and assistive technology sign-off (`Pending`)

| Environment | Keyboard focus & trap check | 200% zoom & overflow | Color contrast | Data table / fallback reading | Touch target size | Form validation & error announcement | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| macOS Desktop Safari | Pending | Pending | Pending | Pending | N/A | Pending | Pending |
| Windows Desktop Edge / Firefox | Pending | Pending | Pending | Pending | N/A | Pending | Pending |
| iOS Safari (physical iPhone) | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| Android Chrome (physical phone) | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| macOS VoiceOver + Safari | Pending | N/A | N/A | Pending | N/A | Pending | Pending |
| Windows NVDA + Firefox/Chrome | Pending | N/A | N/A | Pending | N/A | Pending | Pending |
