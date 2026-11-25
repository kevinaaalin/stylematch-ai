import * as React from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const HasTooltipProviderContext = React.createContext(false);

const WRAPPER_LAYOUT_CLASS_RE =
  /^(?:[a-z0-9-]+:)*(?:block|inline-block|flex|inline-flex|w-.+|min-w-.+|max-w-.+|flex-(?:1|auto|initial|none)|grow(?:-\d+)?|shrink(?:-\d+)?|basis-.+|self-.+|col-span-.+)$/;

function extractDisabledWrapperClasses(className) {
  if (!className || typeof className !== "string") return "";
  return className
    .trim()
    .split(/\s+/)
    .filter((token) => WRAPPER_LAYOUT_CLASS_RE.test(token))
    .join(" ");
}

/**
 * App-level tooltip provider so sibling `IconTooltipButton` instances share hover delay state.
 */
export function IconTooltipProvider({ delayDuration = 150, skipDelayDuration = 300, disableHoverableContent = true, children }) {
  return (
    <HasTooltipProviderContext.Provider value={true}>
      <TooltipPrimitive.Provider
        delayDuration={delayDuration}
        skipDelayDuration={skipDelayDuration}
        disableHoverableContent={disableHoverableContent}
      >
        {children}
      </TooltipPrimitive.Provider>
    </HasTooltipProviderContext.Provider>
  );
}

/**
 * Icon-only button whose accessible `label` (and optional keyboard `shortcut`) appears in a
 * portaled floating tooltip on hover and keyboard focus. Never sets a native `title` attribute.
 */
export const IconTooltipButton = React.forwardRef(function IconTooltipButton(
  {
    label,
    icon = null,
    shortcut = "",
    side = "top",
    align = "center",
    sideOffset = 6,
    delayDuration = 150,
    variant = "outline",
    size = "icon",
    asChild = false,
    disabled = false,
    type,
    className,
    tooltipClassName,
    portalContainer,
    title: _ignoredTitle,
    children,
    ...props
  },
  ref
) {
  const hasProvider = React.useContext(HasTooltipProviderContext);

  const buttonNode = (
    <Button
      ref={ref}
      variant={variant}
      size={size}
      asChild={asChild}
      disabled={disabled}
      type={asChild ? type : type ?? "button"}
      aria-label={label}
      className={className}
      {...props}
    >
      {asChild ? children : icon ?? children}
    </Button>
  );

  const disabledWrapperClass = disabled ? cn("inline-flex", extractDisabledWrapperClasses(className)) : "";
  const triggerTarget = disabled ? <span className={disabledWrapperClass}>{buttonNode}</span> : buttonNode;

  const tooltip = (
    <TooltipPrimitive.Root delayDuration={delayDuration} disableHoverableContent>
      <TooltipPrimitive.Trigger asChild>{triggerTarget}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal container={portalContainer}>
        <TooltipPrimitive.Content
          side={side}
          align={align}
          sideOffset={sideOffset}
          data-testid="icon-tooltip-content"
          onEscapeKeyDown={(event) => {
            // Allow page-level Escape shortcuts (e.g. closing AdminOutputs preview) to proceed
            // even when Radix DismissableLayer closes this non-modal tooltip and calls preventDefault().
            event.__iconTooltipDismissed = true;
          }}
          className={cn(
            "pointer-events-none z-[70] inline-flex items-center gap-1.5 overflow-hidden rounded-md bg-stone-900 px-2.5 py-1 text-xs font-medium text-stone-50 shadow-md animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[side=bottom]:slide-in-from-top-1 data-[side=left]:slide-in-from-right-1 data-[side=right]:slide-in-from-left-1 data-[side=top]:slide-in-from-bottom-1",
            tooltipClassName
          )}
        >
          <span>{label}</span>
          {shortcut ? (
            <kbd className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-[10px] leading-none text-stone-200">
              {shortcut}
            </kbd>
          ) : null}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );

  if (hasProvider) {
    return tooltip;
  }

  return (
    <TooltipPrimitive.Provider delayDuration={delayDuration} disableHoverableContent>
      {tooltip}
    </TooltipPrimitive.Provider>
  );
});

IconTooltipButton.displayName = "IconTooltipButton";

export default IconTooltipButton;
