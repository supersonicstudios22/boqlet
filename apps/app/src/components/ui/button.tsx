import { useId, type ReactNode } from "react"
import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { ButtonHint } from "@/components/ui/button-hint"
import { cn } from "@/lib/utils"
import { LoadingMark } from "@/components/shell/logo"

const buttonVariants = cva(
  // The disabled look: a dashed outline in muted text on the public pages (`classic:`, D318); 50 % opacity in the
  // signed-in app (`technical:`, P64). Both keep the reason (`reason`) and no hover or press feedback.
  "group/button inline-flex shrink-0 items-center justify-center rounded-md border border-transparent bg-clip-padding text-xs/relaxed font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring active:not-aria-[haspopup]:not-disabled:translate-y-px disabled:cursor-not-allowed classic:disabled:border-dashed classic:disabled:border-input classic:disabled:bg-transparent classic:disabled:font-medium classic:disabled:text-muted-foreground technical:disabled:opacity-50 aria-pressed:border-link aria-pressed:bg-selection aria-pressed:font-semibold aria-pressed:text-link aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 aria-busy:cursor-progress [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        // P55: the primary is the next step, one per screen, in the brand purple. Secondary has a
        // 3:1 control border (--input); quiet ("ghost") is for toolbars and menus. Disabled is a
        // dashed outline in muted text at every level; a toggle that is on (aria-pressed) is selected,
        // never primary.
        default: "bg-action font-semibold text-action-foreground hover:bg-action-hover",
        // Secondary. Public pages: a 3:1 control border (--input). Signed-in app (P64): bg-control with the soft
        // border-strong; the label identifies the button.
        outline:
          "border-input hover:border-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover aria-expanded:text-foreground technical:border-border-strong technical:bg-control technical:hover:border-border-strong",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-hover aria-expanded:bg-hover aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-hover hover:text-foreground aria-expanded:bg-hover aria-expanded:text-foreground",
        // A red fill with its foreground (4.9:1 light, 5.6:1 dark), darker or lighter on hover; the
        // shared full-strength focus ring (TF-162).
        destructive:
          "bg-destructive font-semibold text-destructive-foreground hover:bg-[color-mix(in_oklch,var(--destructive),var(--foreground)_12%)]",
        link: "text-link underline-offset-4 hover:underline disabled:border-transparent",
      },
      size: {
        default:
          "h-control gap-1.5 px-3 text-ui has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-4",
        xs: "h-5 gap-1 rounded-sm px-2 text-[0.625rem] has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-2.5",
        sm: "h-6 gap-1 px-2 text-xs/relaxed has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        lg: "h-control gap-1 px-2.5 text-xs/relaxed has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-4",
        icon: "size-control [&_svg:not([class*='size-'])]:size-4",
        "icon-xs": "size-5 rounded-sm [&_svg:not([class*='size-'])]:size-2.5",
        "icon-sm": "size-6 [&_svg:not([class*='size-'])]:size-3",
        "icon-lg": "size-control [&_svg:not([class*='size-'])]:size-4",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

/**
 * The look of a button that is off but keeps the focus (`aria-disabled`, for a reason given as a hint): the same
 * dashed outline in muted text as `disabled:`, and no hover or press feedback.
 */
const offLook =
  "aria-disabled:cursor-not-allowed classic:aria-disabled:border-dashed classic:aria-disabled:border-input classic:aria-disabled:bg-transparent classic:aria-disabled:font-medium classic:aria-disabled:text-muted-foreground classic:aria-disabled:hover:border-input classic:aria-disabled:hover:bg-transparent classic:aria-disabled:hover:text-muted-foreground technical:aria-disabled:opacity-50 aria-disabled:active:translate-y-0"

type ButtonProps = ButtonPrimitive.Props &
  VariantProps<typeof buttonVariants> & {
    /**
     * Why the button is disabled (design guidelines, "Disabled actions say why"; QA BUG-126). Shown only while it is
     * disabled, and always its accessible description. Give it only for a state that waits for the person (a name
     * still to give, nothing selected, nothing changed), not while the button's own request runs: pass `false` then,
     * which keeps the button's place in the tree.
     */
    reason?: ReactNode
    /**
     * Where the reason shows. `beside`: visible text after the button, the default for a primary. `hint`: the
     * button's tooltip, on hover and on keyboard focus (the button keeps the focus: `aria-disabled`, not the native
     * `disabled`), the default for every other level, where text beside each button would crowd a toolbar or a row.
     */
    reasonAs?: "beside" | "hint"
    /** Classes for the wrapper that holds the button and a reason beside it (its place in the layout: `ml-auto`). */
    reasonClassName?: string
    /** The button's own request runs: the logo's loading mark before the label, `aria-busy`, and the button off (P64 states). */
    loading?: boolean
  }

function Button({
  className,
  variant = "default",
  size = "default",
  reason,
  reasonAs,
  reasonClassName,
  loading,
  ...rest
}: ButtonProps) {
  const reasonId = useId()
  const props: ButtonPrimitive.Props = loading
    ? {
        ...rest,
        disabled: true,
        "aria-busy": true,
        children: (
          <>
            <LoadingMark decorative mono />
            {rest.children as ReactNode}
          </>
        ),
      }
    : rest
  if (reason === undefined) {
    return <ButtonPrimitive data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />
  }
  const shown = props.disabled && reason !== null && reason !== false && reason !== "" ? reason : null
  const describedBy = [props["aria-describedby"], shown ? reasonId : ""].filter(Boolean).join(" ") || undefined
  if ((reasonAs ?? (variant === "default" ? "beside" : "hint")) === "beside") {
    return (
      <span data-slot="button-reason" className={cn("inline-flex max-w-full flex-wrap items-center gap-x-3 gap-y-1", reasonClassName)}>
        <ButtonPrimitive data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} aria-describedby={describedBy} />
        {shown && (
          <span id={reasonId} className="text-ui font-normal whitespace-normal text-muted-foreground">
            {shown}
          </span>
        )}
      </span>
    )
  }
  // A hint: the tooltip needs the pointer and the focus, which a natively disabled button gives to neither.
  return (
    <>
      <ButtonHint content={shown}>
        <ButtonPrimitive
          data-slot="button"
          className={cn(buttonVariants({ variant, size }), offLook, className)}
          {...props}
          focusableWhenDisabled
          aria-describedby={describedBy}
        />
      </ButtonHint>
      {shown && (
        <span id={reasonId} hidden>
          {shown}
        </span>
      )}
    </>
  )
}

export { Button, buttonVariants }
