import React from "react";

interface BadgeProps {
  variant?: "primary" | "secondary" | "danger" | "installed" | "downloading";
  className?: string;
  children: React.ReactNode;
}

export function Badge({
  variant = "primary",
  className,
  children,
}: BadgeProps) {
  const variantStyles = {
    primary: "bg-primary-400 text-primary-400 text-xs px-2 py-0.5 rounded",
    secondary: "bg-(--surface) text-fg text-xs px-2 py-0.5 rounded",
    danger: "bg-danger text-danger text-xs px-2 py-0.5 rounded",
    installed: "bg-bg border border-line text-sm rounded-lg px-3 py-1.5",
    downloading: "bg-bg border border-line text-sm rounded-lg px-3 py-1.5",
  };

  return (
    <span className={`${variantStyles[variant]} ${className}`}>{children}</span>
  );
}