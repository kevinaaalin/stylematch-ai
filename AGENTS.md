# AGENTS.md — StyleMatch AI

## UI Button Convention (Icon+Text -> Icon-Only + Hover Tooltip)

- **Icon + text buttons**: Every UI action button that pairs an icon with a text label MUST use `src/components/IconTooltipButton.jsx` (`IconTooltipButton`), rendering **only the icon** visually inside the button while presenting the label text (plus optional keyboard `shortcut`) inside a portaled floating tooltip on hover and keyboard focus.
- **Accessibility & no duplicate native tooltips**: Every `IconTooltipButton` MUST supply a clear `label` (which sets `aria-label={label}`) and MUST NOT set a native HTML `title` attribute so the browser never renders a second overlapping tooltip.
- **Portal & disabled behavior**: `IconTooltipButton` portals tooltips outside `overflow-y-auto` / `overflow-hidden` containers (passing `portalContainer` only when inside a fullscreen element) and wraps disabled triggers so hover tooltips remain readable on disabled controls. App-level `IconTooltipProvider` is mounted in `src/App.jsx` with a built-in fallback provider for isolated/SSR tests.
- **Pure text-only buttons**: Buttons without an icon (pure text-only buttons such as `返回點數後台` or `載入更多`) MUST remain untouched — do not add icons or hide their text.
