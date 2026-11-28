// Owned shadcn button. Changed from upstream: named transitions including `scale`, a 0.96
// press under motion-safe instead of a translate, solid hover tokens instead of /80 fills,
// 40-44px controls (44px on coarse pointers), and call variants for the tower GO / NO-GO.
import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import Link from "next/link"
import type { ComponentProps } from "react"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-sm border border-transparent bg-clip-padding font-medium whitespace-nowrap outline-hidden transition-[background-color,color,box-shadow,scale] duration-150 ease-out select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive motion-safe:not-disabled:not-data-disabled:not-aria-[haspopup]:active:scale-[0.96] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[1.125em]",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary-hover",
        secondary:
          "bg-secondary text-secondary-foreground shadow-border hover:bg-secondary-hover hover:shadow-border-hover aria-expanded:bg-secondary-hover",
        outline:
          "border-input bg-transparent text-foreground hover:bg-secondary aria-expanded:bg-secondary",
        ghost: "text-foreground hover:bg-secondary aria-expanded:bg-secondary",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive-hover",
        go: "bg-go text-on-go hover:bg-go-hover",
        "no-go": "bg-no-go text-on-no-go hover:bg-no-go-hover",
        link: "text-primary underline decoration-1 underline-offset-4 hover:text-primary-hover",
      },
      size: {
        default:
          "h-10 gap-2 px-4 text-body-sm has-[>svg:first-child]:ps-3.5 pointer-coarse:h-11",
        sm: "h-8 gap-1.5 px-3 text-sm has-[>svg:first-child]:ps-2.5 pointer-coarse:h-10",
        lg: "h-11 gap-2 px-5 text-base has-[>svg:first-child]:ps-4.5 pointer-coarse:h-12",
        xl: "h-14 gap-2.5 px-7 text-lg font-semibold has-[>svg:first-child]:ps-6.5",
        icon: "size-10 pointer-coarse:size-11",
        "icon-sm": "size-8 pointer-coarse:size-10",
        "icon-lg": "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

/** Navigation styled as a button. It stays a real link, so it keeps link semantics and new-tab clicks. */
function ButtonLink({
  className,
  variant = "default",
  size = "default",
  ...props
}: ComponentProps<typeof Link> & VariantProps<typeof buttonVariants>) {
  return (
    <Link
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, ButtonLink, buttonVariants }
