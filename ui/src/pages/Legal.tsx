import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { apiFetch } from "../lib/api";

interface LegalMeta {
  page: string;
  title: string;
  desc: string;
  contact?: string;
  site?: string;
  name?: string;
  law?: string;
}

interface LegalProps {
  page: "privacy" | "terms" | "acceptable-use" | string;
}

export default function Legal({ page }: LegalProps) {
  const [meta, setMeta] = useState<LegalMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setMeta(null);

    apiFetch<LegalMeta>(`/api/legal/${encodeURIComponent(page)}`)
      .then((data) => {
        if (active) setMeta(data);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load legal page",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B100E] flex items-center justify-center p-4">
        <div className="w-full max-w-3xl animate-pulse space-y-4">
          <div className="h-8 bg-[#1A2320] rounded w-3/4" />
          <div className="h-4 bg-[#1A2320] rounded w-full" />
          <div className="h-4 bg-[#1A2320] rounded w-5/6" />
          <div className="h-4 bg-[#1A2320] rounded w-1/2" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-[#0B100E] flex items-center justify-center p-4">
        <div className="w-full max-w-3xl bg-[#121916] rounded-xl border border-[#26312D] p-8 space-y-4">
          <h2 className="text-2xl font-bold text-[#F2555A]">Error</h2>
          <p className="text-[#B7C4BE]">{error}</p>
          <Link
            to="/"
            className="inline-block text-sm text-[#17C37B] hover:underline"
          >
            ← Back to Clipforge
          </Link>
        </div>
      </div>
    );
  }

  if (!meta) return null;

  const orgName = meta.name || "Clipforge";
  const siteUrl = meta.site || window.location.origin;
  const governingLaw = meta.law || "applicable local law";

  return (
    <div className="min-h-screen bg-[#0B100E] py-12 px-4">
      <div className="max-w-3xl mx-auto">
        <article className="bg-[#121916] rounded-xl border border-[#26312D] p-8 md:p-12">
          <header className="mb-8">
            <h1 className="text-3xl md:text-4xl font-bold text-[#EAF0ED] mb-4">
              {meta.title}
            </h1>
            <p className="text-lg text-[#B7C4BE]">{meta.desc}</p>
          </header>

          <div className="max-w-none text-[#B7C4BE] space-y-6 leading-relaxed">
            <p>
              This policy applies to{" "}
              <strong className="text-[#EAF0ED]">{orgName}</strong> ({siteUrl}).
              {meta.contact ? ` For questions, contact ${meta.contact}.` : ""}
            </p>
            <p>This agreement is governed by {governingLaw}.</p>
          </div>

          <footer className="mt-10 pt-8 border-t border-[#26312D] text-sm text-[#8A9A94] flex flex-wrap items-center justify-between gap-4">
            <Link to="/" className="text-[#17C37B] hover:underline">
              ← Back to Clipforge
            </Link>
            <div className="flex items-center gap-4">
              <Link to="/privacy" className="hover:text-[#EAF0ED]">
                Privacy
              </Link>
              <Link to="/terms" className="hover:text-[#EAF0ED]">
                Terms
              </Link>
              <Link to="/acceptable-use" className="hover:text-[#EAF0ED]">
                Acceptable Use
              </Link>
            </div>
          </footer>
        </article>
      </div>
    </div>
  );
}
