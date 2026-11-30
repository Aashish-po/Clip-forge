import { useEffect } from "react";
import { apiFetch } from "../lib/api";

export default function Logout() {
  useEffect(() => {
    let active = true;
    apiFetch("/api/auth/logout", { method: "POST", credentials: "include" })
      .then(() => {
        if (active) window.location.href = "/login";
      })
      .catch(() => {
        if (active) window.location.href = "/login";
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-bg flex flex-col items-center justify-center">
      <div className="animate-spin rounded-full h-10 w-10 border-3 border-line border-t-primary-500 mb-4" />
      <p className="text-fg-muted">Logging out…</p>
    </div>
  );
}
