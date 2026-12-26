---
name: "Ладно"
description: "Современное приложение для общих дел, личного ритма и благодарностей"
colors:
  paper: "#F4F6FA"
  surface: "#FFFFFF"
  ink: "#182132"
  muted: "#596579"
  green: "#2459DA"
  pink: "#D96087"
  terracotta: "#975108"
  line: "#DFE5EF"
  error: "#B42318"
  action-soft: "#E9EFFF"
  action-hover: "#DFE8FF"
  action-pressed: "#D3DFFF"
  action-ink: "#244BA8"
  gratitude-soft: "#FBEAF0"
  gratitude-ink: "#922A4C"
typography:
  display: { fontFamily: "Inter, sans-serif", fontSize: "clamp(28px, 7vw, 36px)", fontWeight: 600, lineHeight: 1.15, letterSpacing: "-0.025em" }
  headline: { fontFamily: "Inter, sans-serif", fontSize: "19px", fontWeight: 600, lineHeight: 1.3 }
  body: { fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 400, lineHeight: 1.48 }
  label: { fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: 600, lineHeight: 1.45 }
  meta: { fontFamily: "Inter, sans-serif", fontSize: "13px", fontWeight: 400, lineHeight: 1.48 }
rounded:
  control: "12px"
  navigation: "13px"
  compact-card: "14px"
  card: "16px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  xxl: "32px"
components:
  button-primary: { backgroundColor: "{colors.green}", textColor: "{colors.surface}", typography: "{typography.label}", rounded: "{rounded.control}", padding: "12px 16px", height: "48px" }
  button-secondary: { backgroundColor: "{colors.surface}", textColor: "{colors.green}", typography: "{typography.label}", rounded: "{rounded.control}", padding: "10px 14px", height: "44px" }
  input: { backgroundColor: "{colors.surface}", textColor: "{colors.ink}", typography: "{typography.body}", rounded: "{rounded.control}", padding: "10px 12px", height: "48px" }
  card: { backgroundColor: "{colors.surface}", textColor: "{colors.ink}", rounded: "{rounded.card}", padding: "16px" }
  quick-action: { backgroundColor: "{colors.action-soft}", textColor: "{colors.ink}", rounded: "{rounded.card}", padding: "24px 42px 16px 16px", height: "136px" }
  chip: { backgroundColor: "{colors.surface}", textColor: "{colors.ink}", typography: "{typography.label}", rounded: "{rounded.pill}", padding: "9px 13px", height: "44px" }
  gratitude-preview: { backgroundColor: "{colors.gratitude-soft}", textColor: "{colors.gratitude-ink}", rounded: "{rounded.compact-card}", padding: "16px" }
---

# Design System: Ладно

## Overview

**Creative North Star: "Общие дела, ясный ритм"**

Ладно is a modern Operate interface for two partners managing household actions. Cool gray backgrounds, white work surfaces, clear blue actions, and concise Inter typography make frequent tasks easy to scan and complete. Pink gives gratitude a recognizable place without turning the application into a decorative notebook.

The fixed light theme emphasizes explicit people, actions, and outcomes. A personal daily streak and six achievements recognize participation; gratitude remains visible as a feed with unread state. These signals support regular use without ranking the partners or changing contribution percentages.

The user-requested redesign replaces the previous warm paper, serif, and handwritten direction. It uses straight aligned layouts, restrained borders, and short feedback tied to confirmed server results.

**Key Characteristics:**
- Cool gray canvas and white surfaces with fine borders.
- Blue for action, navigation, focus, and personal progress; pink for gratitude.
- Inter throughout, including titles, numbers, and brief supporting copy.
- Named performers and senders, with color serving only as a supporting cue.
- Compact personal progress and a dedicated gratitude feed.

## Colors

Cool neutrals establish the working surface; blue makes action clear, while pink distinguishes appreciation.

### Primary
- **Action Blue** (`green`): primary buttons, links, active navigation, focus rings, completed days, and the first participant's contribution. The legacy key remains for configuration compatibility; its current value is blue.
- **Action Tint / Hover / Pressed** (`action-soft`, `action-hover`, `action-pressed`): quick action surfaces and their interaction states.
- **Action Ink** (`action-ink`): readable supporting text on blue tints.

### Secondary
- **Gratitude Pink** (`pink`): appreciation accents and the second participant's contribution.
- **Gratitude Tint / Ink** (`gratitude-soft`, `gratitude-ink`): incoming thanks, reaction selection, and appreciation icons. Use the dark ink for readable labels.

### Tertiary
- **Support Amber** (`terracotta`): limited supporting emphasis, including demo labeling. The CSS alias is `--terra`; this is not a paper or terracotta material direction.

### Neutral
- **Cool Canvas** (`paper`): page background and quiet inset surfaces; the legacy key does not imply a paper texture.
- **White Surface** (`surface`): cards, forms, popovers, drawers, modals, and navigation.
- **Deep Slate** (`ink`): primary copy and dark notices.
- **Muted Slate** (`muted`): metadata, helper copy, and inactive navigation.
- **Cool Divider** (`line`): boundaries, field borders, and empty progress tracks.
- **Error Red** (`error`): validation and destructive meaning, accompanied by text.

**The Named People Rule.** Participant and reaction colors always appear with names or explicit labels; color never identifies a better contribution.

**The Readable Gratitude Rule.** Pink tint surfaces use dark gratitude text; white text is reserved for a sufficiently dark solid control or badge.

## Typography

**Display and Body Font:** Inter (sans-serif fallback), locally supplied with Cyrillic and Latin coverage, regular and semibold weights.

Use one family across titles, labels, data, and gratitude. Hierarchy comes from size, weight, spacing, and contrast. Do not reintroduce serif titles or handwritten annotations.

### Hierarchy
- **Display** (`display`): screen titles; the compact wordmark uses 25px semibold Inter.
- **Headline** (`headline`): grouped section headings, reducing to 18px on compact screens.
- **Body** (`body`): action names, forms, explanations, and inputs. Numeric output uses tabular numerals where comparison matters.
- **Label** (`label`): controls and field labels.
- **Metadata** (`meta`): units, time, and supporting context; 11–12px is limited to short secondary labels such as weekday names and timestamps.

## Layout

The primary verification viewport is 390 × 844px, with support from 320 to 1440px. Mobile uses 16px side padding, reducing to 12px at 340px and below. The content container caps at 1200px; from 768px it gains 32px side padding and supports a main column plus an activity rail. At 1024px the shell adds a 220px sidebar, with 40px main side padding.

Five destinations retain visible Russian labels. Below 1024px they occupy fixed bottom navigation with safe-area padding; above it they move into the sidebar. Content reserves space for fixed controls. Quick actions use two columns, with a one-column fallback at 340px and below. Long names wrap, and the page itself never scrolls horizontally.

Touch targets are at least 44 × 44px; principal buttons and inputs are at least 48px high. Inputs use 16px text. Respect `100dvh`, safe-area insets, and scrolling with the keyboard open. The Today composition is recorded in `.impeccable/today.md`, separate from reusable visual rules.

## Elevation & Depth

White cards are flat at rest, separated by cool one-pixel borders. Blue and pink tonal surfaces indicate purpose. Shadows belong to fixed controls, not every content block.

### Shadow Vocabulary
- **Navigation lift** (`0 -4px 20px rgba(24, 33, 50, 0.04)`): fixed bottom navigation.
- **Action lift** (`0 8px 22px rgba(36, 89, 218, 0.22)`): floating add action.

**The Flat Surface Rule.** Use borders and tonal separation for content; reserve shadows for floating or fixed controls.

## Shapes

Controls use the `control` radius, standard cards use `card`, and gratitude previews and achievements use `compact-card`. Filters and reaction controls use pills; avatars, weekday markers, and count badges use circles. Keep forms, lists, and charts level. Paper textures, rotated cards, stickers, and polaroid treatments do not belong to the current visual direction.

## Components

### Buttons

Primary actions use blue fill and white labels. Secondary actions use blue text on a white, light-blue, or transparent surface. Use direct Russian action copy. Keep focus visible with a 3px blue outline and 3px offset; disabled and saving states prevent repeated submissions without losing the user's context.

### Chips

Filters are bordered pills with an explicit pressed state; selected filters use blue fill and white text. Gratitude reactions use labeled icons and pink selection with dark text. Hover is an enhancement, never the only way to discover or operate a control.

### Cards / Containers

Standard cards use white fill, a cool border, the card radius, and 16px padding. Dense history uses separators. Quick actions use the blue tint without a shadow. The gratitude feed uses a white container with compact rows and pink icon circles.

### Inputs / Fields

Fields use white fill, a cool border, the control radius, 48px minimum height, and 16px input text. Keep labels and focus visible. Preserve entered values and explain recovery for validation, offline, conflict, and expired-session states.

### Navigation

Five labeled destinations use muted text at rest and a blue tint, blue text, and semibold weight when active. The Today header includes a separate “Спасибо” entry to `/activity`; gratitude does not displace an existing main destination.

### Quick Action and Confirmation

The large completion control and independent 44 × 44px details control are siblings, never nested buttons. Show title, unit, amount where relevant, and performer or payer context before the tap. Completed events display actual performer names derived from positive allocations; the recorder or assignee does not stand in for the performer.

The signature interaction is a short check confirmation after the server accepts completion. Keep repeat and undo explicit. The confirmation surface arrives over 280ms and its check animates over 360ms; quick actions and reactions use 140ms state transitions. All animation runs only when reduced motion is not requested; reduced-motion users receive the same static confirmation and status text.

### Gratitude Feed

Show the sender, reaction meaning, associated action, time, and unread label. The header preview appears only when there is unread incoming gratitude. The full feed offers an explicit “Прочитано” action and pagination; viewing the page alone does not silently acknowledge new items. An empty feed explains how to thank a partner and links to the action journal.

### Personal Progress and Achievements

A compact streak and seven-day strip show the current user's active contribution days in Moscow time. The detail view presents six achievements with readable criteria, progress, and a check for completion. Personal counts, a shared household milestone, and received gratitude provide encouragement without a leaderboard. Canceled actions and deleted reactions do not count. Streaks and achievements never change contribution percentages.

### Contribution Bar

Blue and pink segments accompany both participant names and exact values. Explain coverage and exclusions in text. Empty or incomplete data produces an explanatory state rather than a fabricated split. Personal rating perspectives remain independent.

## Do's and Don'ts

### Do:
- **Do** source the brand palette from `config/brand.json`, including themed portal content.
- **Do** use Inter throughout and cool gray, white, blue, and pink according to their semantic roles.
- **Do** show actual performer names and gratitude sender names.
- **Do** keep frequent completion easy to reach and progress compact.
- **Do** show unread gratitude only when it exists, with an explicit read action.
- **Do** confirm success only after the server accepts the action and honor reduced motion.
- **Do** preserve independent rating perspectives, coverage explanations, and historical records.

### Don't:
- **Don't** reintroduce the warm notebook palette, serif headings, handwritten notes, paper textures, or rotated decoration.
- **Don't** turn streaks or achievements into partner rankings, debt, fairness scores, or a compulsory 50/50 target.
- **Don't** let gratitude or achievements alter base contribution percentages.
- **Don't** show technical IDs, database versions, transaction states, or idempotency keys in product flows.
- **Don't** fabricate percentages, completed days, unread counts, or achievement progress.
- **Don't** require hover or swipe for an essential action, or let fixed navigation cover the final row.
