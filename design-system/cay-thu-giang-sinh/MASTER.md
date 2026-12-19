# Design System Master — Cây Thông Thư Giáng Sinh

## Visual Direction
Cinematic, tactile, intimate winter night. The 3D procedural spruce tree illuminated by warm 2700K fairy lights and cool moonlight rim lighting is always the hero centerpiece. 2D chrome uses restrained frosted obsidian glass, hairline antique-gold borders, serif editorial headings, and crisp Vietnamese typography.

## Color Tokens
- `--color-night`: `#050914` (primary backdrop)
- `--color-night-mid`: `#0b1426` (elevated dark surface)
- `--color-glass`: `rgba(9, 17, 34, 0.72)` (frosted obsidian overlay, blur 14px)
- `--color-glass-strong`: `rgba(10, 18, 35, 0.86)` (modals/drawers)
- `--color-gold`: `#e8c070` (primary warm metallic accent)
- `--color-gold-bright`: `#f7dda0` (highlights & focus ring)
- `--color-wine`: `#8b1e2e` (royal crimson primary CTA accent)
- `--color-wine-hover`: `#a32537`
- `--color-snow`: `#f5f7fa` (primary text — contrast > 15:1 on `#050914`)
- `--color-frost`: `#c2cddc` (secondary text — contrast > 10:1 on `#050914`)
- `--color-frost-muted`: `#96a6bc` (helper/meta text — contrast > 6.5:1 on `#0b1426`)
- `--color-border`: `rgba(232, 192, 112, 0.22)`
- `--color-error`: `#fca5a5` (accessible red on dark surface — contrast > 8:1)
- `--color-success`: `#86efac` (accessible green on dark surface — contrast > 10:1)

## Typography (Vietnamese Diacritics Required)
- Display / Editorial Heading: `Cormorant Garamond`, Georgia, serif (`text-wrap: balance`)
- UI / Body / Labels: `Be Vietnam Pro`, system-ui, sans-serif (`tabular-nums` for counts)
- Handwriting / Script (Letter Bodies):
  - Preloaded: `Dancing Script`
  - Lazy-loaded on Composer / Reader open: `Charm`, `Patrick Hand`, `Lora`

## Motion Tokens (Emil Kowalski Craft)
- `--ease-out`: `cubic-bezier(0.23, 1, 0.32, 1)` (entering/exiting, feedback)
- `--ease-in-out`: `cubic-bezier(0.77, 0, 0.175, 1)` (on-screen morphs)
- `--ease-drawer`: `cubic-bezier(0.32, 0.72, 0, 1)` (sheets/drawers)
- Button press feedback: `transform: scale(0.97)` over `140ms var(--ease-out)`
- Popovers/Modals: enter from `scale(0.95) + opacity: 0` (never `scale(0)`); exit faster than enter (`200ms` exit vs `320ms` enter)
- Hover transforms strictly gated behind `@media (hover: hover) and (pointer: fine)`
- `prefers-reduced-motion: reduce`: replace spatial motion with gentle `opacity` crossfade; pause auto-rotation, pendulum sway, and snow drift

## Layout & Accessibility
- Mobile-first from `360px`; full-bleed `100dvh` with `env(safe-area-inset-*)`
- Minimum pointer/touch target: `44px × 44px`, minimum `8px` gap between controls
- Visible `:focus-visible` ring (`2px solid #f7dda0`, offset `2px`) on every interactive element
- All icon-only buttons have explicit Vietnamese `aria-label`; decorative SVGs have `aria-hidden="true"`
- Modals/drawers enforce `role="dialog"`, `aria-modal="true"`, `overscroll-behavior: contain`, focus trap, `Escape` dismissal, and focus restoration
- No emoji used as structural UI icons (use `lucide-react` 1.5px stroke SVGs + bespoke star mark)
