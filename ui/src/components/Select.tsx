import React from "react";

interface SelectProps {
  label: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}

export function Select({ label, options, value, onChange, disabled = false, className }: SelectProps) {
  return (
    <div className="row">
      <div className="text-sm text-fg-secondary">{label}</div>
      <select
        value={value}
        onChange={(e: React.ChangeEvent<HTMLSelectElement>) => onChange(e.target.value)}
        disabled={disabled}
        className={`bg-[--bg] border border-line rounded-md px-3 py-2 text-sm text-[--text-primary] focus:outline-none focus:border-primary-400 transition-colors ${className}`}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}