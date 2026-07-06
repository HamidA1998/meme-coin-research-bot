---
name: Meme Scout Control
description: Visual identity for a live meme-coin wallet intelligence and guarded copy-trading dashboard.
colors:
  background: "#0a0d0f"
  surface: "#11161a"
  surfaceRaised: "#171f24"
  surfaceSubtle: "#0f1417"
  text: "#edf4ef"
  textMuted: "#8ea19a"
  border: "#243039"
  primary: "#48f2a6"
  primaryMuted: "#173c2e"
  warning: "#f5bd4f"
  danger: "#ff6464"
  info: "#5db7ff"
  accent: "#b6f06f"
typography:
  fontFamily: "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
  monoFamily: "JetBrains Mono, SFMono-Regular, Menlo, Consolas, monospace"
  baseSize: "14px"
  lineHeight: "1.5"
rounded:
  sm: "6px"
  md: "8px"
  lg: "10px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  xxl: "32px"
components:
  button:
    rounded: "{rounded.sm}"
    backgroundColor: "{colors.primary}"
    textColor: "#07100b"
    height: "34px"
    padding: "0 12px"
  panel:
    rounded: "{rounded.md}"
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    padding: "{spacing.lg}"
  table:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    typography: "{typography.baseSize}"
---

## Overview

Meme Scout Control is an operational trading cockpit, not a marketing site. The UI should feel fast, disciplined, and built for repeated scanning under pressure. It should prioritize account quality, live risk state, source-trade evidence, and execution controls.

## Colors

Use a neutral dark base with green as the primary action and confidence color. Warning and danger colors must be reserved for risk limits, drawdown, blocked trades, and kill-switch state. Avoid decorative gradients and large single-hue washes.

## Typography

Use compact, legible sans-serif typography for dashboard chrome and tabular data. Use monospaced text for wallet addresses, token mints, signatures, and transaction IDs. Keep headings restrained; this is a control surface, not a hero page.

## Layout

Use a left navigation rail, top status bar, metric strip, and dense content regions. Tables and timelines are preferred over card grids for repeated trading records. Panels may frame separate tools, but do not nest panels inside panels.

## Elevation & Depth

Depth should be subtle: borders, small shadows, and slightly raised surfaces. Avoid floating glass effects, glow-heavy surfaces, or decorative bokeh.

## Shapes

Use 6-10px radii. Controls should be compact and stable. Buttons, segmented filters, and toggles must not resize as labels change.

## Components

Core components include wallet leaderboard rows, risk-budget meters, copy-trade queue rows, launch feed events, execution status chips, venue filters, and kill-switch controls. Every trade action must show a reason trail and a risk gate outcome.

## Do's and Don'ts

Do show why a wallet or trade is eligible. Do keep all money-moving controls visually distinct. Do make blocked trades visible, because avoided losses matter. Don't promise profits, hide risk caps, or make the dashboard feel like a casino.
