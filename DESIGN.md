# IRON — Design System Specification

## Visual Direction

IRON uses a calm, high-trust institutional palette designed for extended placement-day operations across dense data tables, coordinator batching consoles, recruiter scoring panels, and the public student portal.

## Core 4-Color Palette

| Token | Hex | Role | Usage Rules |
| --- | --- | --- | --- |
| `--color-forest` | `#395144` | Primary brand | Header chrome, hero surface, primary buttons, headings, active role tabs. |
| `--color-moss` | `#4E6C50` | Secondary action | Hover state for primary actions, icons, focus rings (`:focus-visible`), active borders. |
| `--color-bronze` | `#AA8B56` | Restrained accent | Active nav underlines, subtle decorative accents, chart series highlight. **Use `--color-bronze-text` (`#765B30`) for readable text on light surfaces.** |
| `--color-ivory` | `#F0EBCE` | Warm surface | Hero CTA button fill, "How it works" panel, emblem badges, active highlights on dark forest headers. **Never render ivory as text on white surfaces.** |

## Derived Neutral & Semantic Tokens

| Token | Hex | Contrast & Purpose |
| --- | --- | --- |
| `--color-text-primary` | `#1F2B24` | Primary body text (~14.7:1 on white, ~13.9:1 on page). |
| `--color-text-secondary` | `#525E54` | Labels, captions, helper text (~6.7:1 on white, ~6.2:1 on page). |
| `--color-surface` | `#FFFFFF` | Cards, tables, modals, form inputs. |
| `--color-page` | `#F6F7F4` | Global light canvas, table headers, subtle filter bars. |
| `--color-border` | `#DDE3DA` | Single-level hairline borders separating structure without heavy shadows. |
| `--color-focus` | `#4E6C50` | 2px visible keyboard focus outline with 2px offset. |
| `--color-bronze-text` | `#765B30` | Accessible darkened bronze (~5.8:1 on white) for eyebrows, warnings, and HOLD metadata. |

### Semantic Status Colors

Status badges preserve clear operational separation while harmonizing with the core palette:
- **Positive (`ELIGIBLE`, `SELECTED`, `PLACED`, `ACTIVE`, `ONGOING`)**: Emerald `#065F46` text / `#ECFDF5` surface / `#A7F3D0` border.
- **Attention / Pending (`HOLD`, `PENDING`, `UPCOMING`, `DRAFT`, `LIMITED`, `OVERRIDDEN`)**: Darkened bronze `#6A4F22` text / `#FBF6E6` surface / `#E2D5B3` border.
- **Negative / Closed (`REJECTED`, `NOT_ELIGIBLE`, `CANCELLED`, `EXPIRED`, `CLOSED`)**: Rose `#881337` text / `#FFF1F2` surface / `#FECDD3` border.
- **Neutral (`COMPLETED`, `SUBMITTED`, `FROZEN`, `UNLIMITED`, `APPLIED`, `IN_PROGRESS`)**: Forest-slate `#3F4A41` text / `#F2F4F0` surface / `#D5DDD2` border.

## Typography

- **Sans (`--font-sans`)**: `IBM Plex Sans`, system-ui, sans-serif — headings, body copy, labels, navigation.
- **Mono (`--font-mono`)**: `IBM Plex Mono`, ui-monospace, monospace — roll numbers, CGPA, CTC packages, batch counts, IST timestamps.
- **Tabular Numerals**: `.tabular-nums` applied to all numeric KPI cards, tables, and counters for vertical alignment.

## Layout & Spacing Principles

- **Max container width**: `1440px` centered with responsive padding (`px-4 sm:px-6 lg:px-8`).
- **Elevation**: Single-level hairline borders (`1px solid #DDE3DA`) preferred over nested shadows or thick left accent strips.
- **Metadata**: Unboxed inline text with `·` or `/` separators for static data; compact rectangular-soft badges reserved exclusively for dynamic status values.
- **Radii**: `rounded-xl` (`12px`) for cards/panels/modals, `rounded-lg` (`8px`) for buttons/inputs, `rounded-md` (`6px`) for status badges and compact controls.
- **Motion & Accessibility**: Transitions `<= 200ms` on color/opacity/transform, full `prefers-reduced-motion: reduce` support, ≥40px touch targets on primary interactive controls, and visible `focus-visible` outlines.

## Shared Components

- **`Header`**: Two-tier deep forest (`#395144` / `#2F4439`) navigation bar with bronze active underline indicator and warm ivory primary login CTA.
- **`Modal` / `ConfirmDialog`**: High-contrast forest title, warm ivory logo badge, subtle hairline borders, Escape-key close, and accessible backdrop.
- **`StatusBadge`**: Semantic dot + compact label with consistent contrast across public, coordinator, HR, and TPO tables.
- **Edit Drive Status Banner**: Full-width corner-to-corner notice inside the Edit Drive modal warning when marking a drive `COMPLETED` or `CANCELLED` (or confirming reactivation back to `UPCOMING`/`ONGOING`).
