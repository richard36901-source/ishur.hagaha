# ishur.io · the design language of the client screens

One source: `assets/controls.css` (look) · `assets/icons.js` (icons, the chevron) · `assets/dialog.js` (dialog + toast behaviour) · `assets/menu.js` (dropdown + date popover).
Living reference: **`design-system.html`** (every component, light + dark, RTL). `design.html` is NOT the reference: it is the live invitation-brief form customers post from.

Rules for everything: radius 8px (`--ic-r`; only the switch, a radio dot are round) · touch target 44px · heights 44 default / 36 compact · weight 600 on anything pressable · colours only from the page variables (`--green --green2 --green4 --ink --ink2 --ink3 --bdr --bdr2 --card --bg2 --err`), so dark follows · logical properties (RTL + LTR) · one class of specificity, so a page can still place a component.

## Components

| Component | Markup | Notes |
|---|---|---|
| **Switch** | `<label class="ic-switch"><input type="checkbox" aria-label="…"><i></i></label>` | EVERY on/off choice. 44×26 pill, our green when on. |
| Checkbox / radio | `<label class="ic-check"><input type="checkbox"> <span>…</span></label>` · `.ic-radio` · or `<body class="ic-scope">` | Checkbox = agreeing / multi-select. Radio = one of 3+. |
| Segmented | `.ic-seg` | Only for 3+ exclusive choices on one line. Never for on/off. |
| Stepper | `.ic-step` | Counts. |
| **Button** | `<button class="ic-btn ic-btn-primary">` | Kinds: `ic-btn-primary` (filled green) · `ic-btn-secondary` (outlined) · `ic-btn-ghost` (text) · `ic-btn-danger`. Size: default 44 · `ic-btn-sm` 36. `ic-btn-icon` square, icon only (needs `aria-label`). `ic-btn-inverse` = the same button on the dark page header. `ic-btn-block` full width. Icon + label: put `<svg class="ic">` first; the gap is the button's. Works on `<a>`. Group: `.ic-acts`. |
| **Chevron** | `<svg class="ic-chev" aria-hidden="true"><use href="#ic-chevron"/></svg>` or `IshurIcons.chev()` | Points down. `ic-chev-up`, `ic-chev-go` (forward; flips with dir), `ic-chev-back`. Inside `[aria-expanded=true]` it turns up by itself. Folding, go-to rows (`.ic-go`), select / menu triggers, back. |
| Text input / textarea | `.ic-input` · `.ic-textarea` | 16px text (no iOS zoom). Label `.ic-label`, hint `.ic-hint`, wrapper `.ic-field`. |
| Select trigger | a plain `<select>` + `assets/menu.js` → `.im-btn` (same look) · hand-made trigger: `<button class="ic-select">text ${chev}</button>` | Never a native grey menu. |
| Date trigger | `<input type="date">` + `assets/menu.js` → `.im-btn.im-date` · hand-made: `.ic-date` | |
| Row | `<div class="ic-row"><span class="ic-row-l">Label<small>hint</small></span> control</div>` | Label at the start, control at the end. |
| **Chip** | status: `<span class="ic-chip ic-chip-yes">` (`-yes -no -maybe -wait`) · filter: `<button class="ic-chip" aria-pressed="true">` | One geometry for both. Long phrases wrap inside. |
| Badge | `.ic-badge` (`ic-badge-gold`, `ic-badge-alert`) | Counts / tags beside a title. |
| Tile | `.ic-tiles > .ic-tile > .ic-tile-v + .ic-tile-l` | A filtering tile is `<button class="ic-tile" aria-pressed>`. |
| Card + section header | `.ic-card > .ic-sec-h + .ic-card-b` · sub-block `.ic-block > .ic-block-t` | Folding header: whole row is the trigger, chevron at the end, summary `.ic-sec-sum`. |
| **Dialog** | `IshurDialog.open({ id, title, html, foot })` → `.ic-dlg-bg > .ic-dlg > .ic-dlg-h + .ic-dlg-b (+ .ic-dlg-f)` + `.ic-dlg-x` | Centred on every screen, ✕ in the corner, backdrop click, Esc closes the top one only, focus trap, internal scroll, safe areas. Older popup: `IshurDialog.adopt(box, close)`. `ic-dlg-wide` = 34rem. |
| Menu | `.ic-menu > .ic-menu-i` (button or link, 44px rows) | A popover list of actions: the account menu, a guest's ⋯ menu, the event switcher. |
| Option card | `<button class="ic-opt" aria-pressed="true"><b>title</b><span>line</span></button>` | One of a few exclusive options that each need a sentence. |
| Toast | `IshurDialog.toast('נשמר ✓')` → `.ic-toast` | One line, no action. |
| Help "?" | `<button class="ic-help" aria-label="הסבר">?</button>` | Opens a dialog with the explanation. |

## Do / don't

- Do use a **switch** for on/off. Don't use two radios, a segmented pair or a checkbox for a setting.
- Do give every block its own save button (primary, at the end of the block). One primary per block.
- Don't write `▼ ▾ › » ←` in text: use the chevron. Don't draw a second arrow.
- Don't dock a popup to the bottom of the phone: every popup is the centred dialog.
- Don't style a button inline (`style="background:…"`): pick a kind.
- Don't add a new radius, height or weight. If a component is missing, add it to `controls.css` and to `design-system.html`.
- Status words come from `assets/terms.js`; strings go through `assets/i18n` (8 languages).

## Icons (`assets/icons.js`, `<svg class="ic"><use href="#ic-NAME"/></svg>` or `IshurIcons.svg('NAME')`)

phone install qr globe palette bus chair printer wallet calendar refresh download share heart video gift trophy sliders gear image hourglass alert utensils help clipboard star user folder file chat check pen car ticket pin plus up down trash sparkle play **chevron** link clock filter

## Pages outside the board

- `<body class="ic-ui">`: the page is on the design language but is not the board. `assets/menu.js` draws the select trigger above and opens its list centred on a phone; the temporary aliases below stay off, so the page's own class names are never restyled.
- Back office (`next/*.html`): `/assets/controls.css` then `/next/assets/ic-admin.css` (points `--green --bdr --green4 …` at the pages' `--pine --line --rail`, light and dark). The sidebar `next/assets/adminbar.js` keeps its own look.
- Folding questions on the site: `<details><summary>question <svg class="ic-chev">…</svg></summary>`; the chevron turns up when the question is open. Pages without `assets/icons.js` draw the same path inline (`M6.5 9.5 12 15l5.5-5.5`).
- The regression net for the site and the back office: `scripts/design-lang-pages-check.mjs`.

## Temporary aliases (same look, older names; new code must not use them)

Written only by `assets/board-modules.js` and mapped in `controls.css` under "TEMPORARY ALIASES" (prefix `body.ic-board`, the board only: `<body class="ic-scope ic-board">`): `.btn` → secondary sm · `.buy` → primary sm · `.jr-help` → `.ic-help` · `.jr-mini` → secondary icon sm · `.wa-bg/.wa-pop` → the dialog (centred, also on phones). `assets/menu.js` keeps its own `.im-btn` / `.im-pop`; on a page with `body.ic-board` the trigger takes the select look and the list opens centred on phones.

The regression net: `scripts/board-modular-check.mjs` section E fails when a visible button on the board is not one of these components, when a component has two computed looks, when a native control shows, when an arrow glyph is in the text, or when a dialog is not the centred one.
