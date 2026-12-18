import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-[13.5px] font-semibold tracking-[-0.01em] ring-offset-background transition-all duration-200 ease-out active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#163D32]/40 dark:focus-visible:ring-[#E4B169]/50 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-[#163D32] text-[#FAF9F6] hover:bg-[#1E4F41] dark:bg-[#2A6B57] dark:hover:bg-[#35836B] shadow-[0_1px_2px_rgba(16,23,20,0.14),0_4px_12px_-4px_rgba(22,61,50,0.32)]",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90 shadow-sm",
        outline: "border border-[var(--dds-border-strong)] bg-[var(--dds-bg-surface)] text-[var(--dds-ink-primary)] hover:bg-[var(--dds-bg-subtle)] shadow-[0_1px_2px_rgba(16,23,20,0.04)]",
        secondary: "bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-primary)] hover:bg-[var(--dds-border-subtle)]",
        ghost: "text-[var(--dds-ink-secondary)] hover:bg-[var(--dds-bg-subtle)] hover:text-[var(--dds-ink-primary)]",
        link: "text-[#163D32] dark:text-[#E4B169] underline-offset-4 hover:underline",
        hero: "bg-[#FAF9F6] text-[#101714] hover:bg-white shadow-[0_12px_28px_-8px_rgba(0,0,0,0.35)] font-semibold",
        heroOutline: "border border-white/30 bg-white/10 text-[#FAF9F6] backdrop-blur-md hover:bg-white/20 hover:border-white/50",
        gold: "bg-[#C68B3C] text-[#101714] hover:bg-[#B87E31] shadow-[0_4px_14px_-4px_rgba(198,139,60,0.45)] font-semibold",
        teal: "bg-[#163D32] text-[#FAF9F6] hover:bg-[#1E4F41] shadow-sm",
        floating: "bg-[#163D32] text-[#FAF9F6] shadow-[0_16px_36px_-10px_rgba(16,23,20,0.4)] hover:bg-[#1E4F41] rounded-full",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 rounded-lg px-3 text-xs",
        lg: "h-12 rounded-xl px-7 text-sm",
        xl: "h-13 rounded-xl px-8 text-[15px]",
        icon: "h-10 w-10 rounded-xl",
        iconLg: "h-12 w-12 rounded-xl",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
