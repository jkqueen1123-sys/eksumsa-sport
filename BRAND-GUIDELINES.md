# EKSUMSA Sports — Brand and UI Guidelines

## Current visual identity

The website's primary colour is **wine**. Use the shared wine / plum / berry / champagne palette rather than the previous green / lime palette.

- Deep wine: `#260B18` — deepest hero and footer surfaces.
- Wine: `#53152E` — primary brand colour.
- Berry: `#8A2D4C` — gradient secondary and interaction colour.
- Plum: `#3B2439` — tertiary gradient depth.
- Rose: `#C5788B` — restrained secondary accent.
- Champagne: `#E6C98F` — highlight, active state and premium accent.
- Warm paper: `#F7F3F1` — page background.
- Warm white: `#FFFCFA` — cards and navigation surfaces.

The approved gradient direction is deep wine → wine → berry, with plum/rose radial accents where useful. Avoid filling every section with a saturated colour; use warm paper, white cards, subtle blush panels and clear contrast.

## Typography

- Headings and display titles: **Barlow Condensed** for a decisive sports-editorial silhouette.
- Body copy, navigation, buttons and form controls: **Instrument Sans** for clarity and a less mechanical feel.
- Editorial italic accents: **Instrument Serif**, used sparingly in selected headline phrases.
- Technical labels, match statistics and metadata: **IBM Plex Mono**.

Use a strong condensed display hierarchy, comfortable body line-height, restrained uppercase labels and tabular numerals for scores/statistics. Keep serif italics limited to a few headline accents; do not use them for long copy.

## Mandatory stylesheet order for every new page

All public and administrative pages must include the shared base and mobile styles, then load the brand theme last:

```html
<link rel="stylesheet" href="/sports-design.css">
<link rel="stylesheet" href="/site-theme.css">
<link rel="stylesheet" href="/mobile-responsive.css">
<link rel="stylesheet" href="/brand-theme.css">
```

The final `brand-theme.css` link is mandatory. It is the site-wide source of truth for tokens, headings, navigation, buttons, cards, hero surfaces, staff pages, and mobile presentation. Do not copy a separate palette into a new page or create a page-specific green colour scheme.

Use the brand tokens (`--wine-950`, `--wine-900`, `--wine-800`, `--wine-700`, `--wine-600`, `--plum`, `--rose`, `--champagne`, `--paper`, `--white`, `--ink`, `--line`, `--muted`). Legacy aliases (`--green`, `--green-2`, `--lime`, `--deep`) remain mapped to wine/champagne for older components.

## Layout standards

- Retain the established EKSUMSA homepage header, navigation, section navigation and footer system.
- New pages should feel like part of one editorial sports platform, not standalone microsites.
- Keep mobile navigation, responsive spacing, touch targets and horizontally scrollable data tables.
- Use wine gradients for major hero surfaces, warm ivory for content zones and champagne for selected accents.
- Do not use the old green/lime combination for new branding.
- Follow the same accessible focus states, semantic headings, reduced-motion support and contrast standards.

## Homepage Directorate attribution

Keep the full wording in a subtle, low-contrast attribution line in the homepage footer, below the standard footer metadata:

> COPYRIGHT 2027 SPORTS DIRECTORATE UNDER THE LEADERSHIP OF AYAMOLOWO BOLUWATIFE AND ATURAMU PROGRESS FOR THE EXCELLENCE FRONTIER

Do not use a full-width announcement bar or let the attribution compete with the homepage hero. Preserve the wording unless the Sports Directorate explicitly changes it.
