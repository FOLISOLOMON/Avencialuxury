"use client";

import React, { forwardRef } from "react";
import { cn } from "@/lib/utils";
import { Loader2 } from "lucide-react";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "destructive" | "gold";
export type ButtonSize = "sm" | "md" | "lg" | "icon";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = "primary",
      size = "md",
      isLoading = false,
      leftIcon,
      rightIcon,
      disabled,
      children,
      type = "button",
      ...props
    },
    ref
  ) => {
    const baseStyles =
      "inline-flex items-center justify-center font-medium transition-all duration-150 select-none disabled:opacity-50 disabled:pointer-events-none active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-champagne/60 focus-visible:ring-offset-1 ring-offset-background";

    const variantStyles: Record<ButtonVariant, string> = {
      primary:
        "bg-[#451E2D] text-[#F3EBDD] hover:bg-[#2F131E] active:bg-[#240E17] shadow-xs font-semibold dark:bg-[#B69A65] dark:text-[#2F131E] dark:hover:bg-[#C3A876]",
      gold:
        "bg-[#B69A65] text-[#2F131E] hover:bg-[#C3A876] active:bg-[#9B804E] shadow-xs font-bold",
      secondary:
        "bg-secondary text-secondary-foreground hover:bg-secondary/80 border border-border font-medium",
      outline:
        "border border-border bg-card hover:bg-secondary text-foreground font-medium",
      ghost:
        "text-foreground hover:bg-secondary hover:text-foreground font-medium",
      destructive:
        "bg-destructive text-destructive-foreground hover:bg-destructive/90 shadow-xs font-semibold",
    };

    const sizeStyles: Record<ButtonSize, string> = {
      sm: "h-8 px-3.5 text-xs rounded-xl gap-1.5",
      md: "h-10 px-4 text-sm rounded-xl gap-2",
      lg: "h-11 sm:h-12 px-5 text-sm sm:text-base rounded-xl gap-2.5 font-semibold",
      icon: "h-10 w-10 p-0 rounded-xl shrink-0",
    };

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || isLoading}
        className={cn(baseStyles, variantStyles[variant], sizeStyles[size], className)}
        {...props}
      >
        {isLoading ? (
          <Loader2 className="w-4 h-4 animate-spin text-current shrink-0" />
        ) : (
          leftIcon && <span className="shrink-0 flex items-center">{leftIcon}</span>
        )}
        {children}
        {!isLoading && rightIcon && (
          <span className="shrink-0 flex items-center">{rightIcon}</span>
        )}
      </button>
    );
  }
);

Button.displayName = "Button";
