import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium transition-colors duration-fast",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary/10 text-primary-text",
        secondary: "border-transparent bg-muted text-muted-foreground",
        outline: "border-border text-foreground",
        success: "border-transparent bg-success/10 text-success-text",
        warning: "border-transparent bg-warning/10 text-warning-text",
        destructive: "border-transparent bg-destructive/10 text-destructive-text",
        info: "border-transparent bg-info/10 text-info-text",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export function Badge({ className, variant, ...props }: React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof badgeVariants>) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}
