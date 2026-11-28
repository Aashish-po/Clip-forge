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
    <div className="min-h-screen bg-[#0B100E] flex flex-col items-center justify-center">
      <div className="animate-spin rounded-full h-10 w-10 border-3 border-[#26312D] border-t-[#17C37B] mb-4" />
      <p className="text-[#8A9A94]">Logging out...</p>
    </div>
  );
}
