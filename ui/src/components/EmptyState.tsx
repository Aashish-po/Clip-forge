interface EmptyStateProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  CTAText?: string;
  onCTA?: () => void;
  className?: string;
}

export function EmptyState({
  title,
  subtitle,
  icon,
  CTAText = "Try again",
  onCTA,
  className,
}: EmptyStateProps) {
  return (
    <div className={`empty ${className || ""}`}>
      {icon && (
        <div className="w-14 h-14 rounded-full mx-auto mb-4">{icon}</div>
      )}
      <h3 className="text-xl font-medium text-fg mb-2">{title}</h3>
      {subtitle && (
        <p className="text-fg-secondary mb-6 max-w-md mx-auto">{subtitle}</p>
      )}
      {onCTA && (
        <button
          type="button"
          className="inline-flex items-center gap-2 bg-primary-500 text-ink font-semibold px-5 py-2.5 rounded-[10px] text-sm transition-colors hover:bg-primary-hover"
          onClick={onCTA}
        >
          {CTAText}
        </button>
      )}
    </div>
  );
}
