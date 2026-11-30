import React from "react";

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  optionalAction?: React.ReactNode;
}

export function PageHeader({ title, subtitle, optionalAction }: PageHeaderProps) {
  return (
    <section className="page-head">
      <div className="flex flex-col sm:flex-row items-start gap-4">
        <div>
          <h1 className={`text-2xl font-bold tracking-tight text-fg mb-1 ${subtitle ? "mb-2" : ""}`}>
            {title}
          </h1>
          {subtitle && (
            <p className="text-sm text-fg-secondary">
              {subtitle}
            </p>
          )}
        </div>
        {optionalAction ? (
          <div className="self-end">
            {optionalAction}
          </div>
        ) : null}
      </div>
    </section>
  );
}