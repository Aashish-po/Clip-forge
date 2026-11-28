import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import { apiFetch } from "../lib/api";

interface AdminUserRow {
  id: string;
  email: string;
  name?: string;
  is_admin?: boolean;
  disabled?: boolean;
  jobs_count?: number;
}

interface AdminOverviewResponse {
  users?: AdminUserRow[];
  stats?: Record<string, number | string>;
}

interface StorageInfoResponse {
  path?: string;
  free_gb?: number;
  used_gb?: number;
  can_open?: boolean;
}

interface SpeechModelRow {
  lang: string;
  state: string;
  size_mb: number;
}

interface SpeechResponse {
  models?: SpeechModelRow[];
}

export default function Admin() {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [stats, setStats] = useState<Record<string, number | string>>({});
  const [storageInfo, setStorageInfo] = useState<StorageInfoResponse | null>(
    null,
  );
  const [speechModels, setSpeechModels] = useState<SpeechModelRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [deleteConfirmEmail, setDeleteConfirmEmail] = useState<
    Record<string, string>
  >({});
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadAdminData = useCallback(async () => {
    setError("");
    try {
      const [ov, st, sp] = await Promise.all([
        apiFetch<AdminOverviewResponse>("/api/admin/overview"),
        apiFetch<StorageInfoResponse>("/api/storage"),
        apiFetch<SpeechResponse>("/api/speech"),
      ]);
      setUsers(Array.isArray(ov.users) ? ov.users : []);
      setStats(ov.stats ?? {});
      setStorageInfo(st);
      setSpeechModels(Array.isArray(sp.models) ? sp.models : []);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to load admin overview",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  const handleToggleDisabled = async (u: AdminUserRow) => {
    const key = `disable:${u.id}`;
    setBusyKey(key);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/api/admin/users/${encodeURIComponent(u.id)}/disabled`, {
        method: "POST",
        body: JSON.stringify({ disabled: !u.disabled }),
      });
      setNotice(
        `${u.email} has been ${!u.disabled ? "disabled" : "re-enabled"}.`,
      );
      await loadAdminData();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to update user status",
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteUser = async (u: AdminUserRow) => {
    const typed = (deleteConfirmEmail[u.id] ?? "").trim();
    if (!typed) {
      setError(`Type ${u.email} to confirm account deletion.`);
      return;
    }
    const key = `delete:${u.id}`;
    setBusyKey(key);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/api/admin/users/${encodeURIComponent(u.id)}/delete`, {
        method: "POST",
        body: JSON.stringify({ confirm: typed }),
      });
      setDeleteConfirmEmail((prev) => ({ ...prev, [u.id]: "" }));
      setNotice(`Deleted account ${u.email}.`);
      await loadAdminData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete user");
    } finally {
      setBusyKey(null);
    }
  };

  const handleInstallSpeech = async (lang: string) => {
    const key = `install:${lang}`;
    setBusyKey(key);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/api/speech/${encodeURIComponent(lang)}`, {
        method: "POST",
      });
      setNotice(`Installed speech model (${lang}).`);
      await loadAdminData();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : `Failed to install ${lang}`,
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleUninstallSpeech = async (lang: string) => {
    const key = `uninstall:${lang}`;
    setBusyKey(key);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/api/speech/${encodeURIComponent(lang)}`, {
        method: "DELETE",
      });
      setNotice(`Uninstalled speech model (${lang}).`);
      await loadAdminData();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : `Failed to uninstall ${lang}`,
      );
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B100E] text-[#EAF0ED] p-6">
      <div className="max-w-6xl mx-auto space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#EAF0ED]">
              Admin Panel
            </h1>
            <p className="text-sm text-[#B7C4BE] mt-1">
              Manage accounts, server storage, and local speech models.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void loadAdminData()}
              disabled={loading}
              className="px-4 py-2 rounded-lg bg-[#121916] border border-[#26312D] text-sm text-[#EAF0ED] hover:border-[#17C37B] transition-colors disabled:opacity-50"
            >
              Refresh
            </button>
            <Link
              to="/app"
              className="px-4 py-2 rounded-lg bg-[#17C37B] text-[#07110C] text-sm font-semibold hover:bg-[#2FD38C] transition-colors"
            >
              Back to App
            </Link>
          </div>
        </div>

        {error && (
          <div className="bg-[#2A1315] border border-[#4A2024] text-[#F2555A] rounded-lg p-4 text-sm">
            {error}
          </div>
        )}

        {notice && (
          <div className="bg-[#10241B] border border-[#1E4634] text-[#17C37B] rounded-lg p-4 text-sm">
            {notice}
          </div>
        )}

        {/* Overview Stats */}
        {Object.keys(stats).length > 0 && (
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {Object.entries(stats).map(([k, v]) => (
              <div
                key={k}
                className="bg-[#121916] border border-[#26312D] rounded-xl p-4"
              >
                <p className="text-xs text-[#8A9A94] uppercase tracking-wider">
                  {k.replace(/_/g, " ")}
                </p>
                <p className="text-xl font-bold text-[#EAF0ED] mt-1">
                  {String(v)}
                </p>
              </div>
            ))}
          </section>
        )}

        {/* Users Section */}
        <section className="bg-[#121916] border border-[#26312D] rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-semibold text-[#EAF0ED]">Accounts</h2>

          {loading ? (
            <p className="text-sm text-[#8A9A94]">Loading users…</p>
          ) : users.length === 0 ? (
            <p className="text-sm text-[#8A9A94]">No user records found.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#26312D] text-xs text-[#8A9A94]">
                    <th className="py-2.5 pr-4">User</th>
                    <th className="py-2.5 px-4">Role</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 pl-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#26312D]">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-[#EAF0ED]">
                          {u.email}
                        </div>
                        <div className="text-xs text-[#8A9A94]">
                          {u.name ? `${u.name} • ` : ""}
                          {u.id}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#B7C4BE]">
                        {u.is_admin ? "Admin" : "Member"}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <span
                          className={`px-2 py-0.5 rounded ${
                            u.disabled
                              ? "bg-[#2A1315] text-[#F2555A]"
                              : "bg-[#10241B] text-[#17C37B]"
                          }`}
                        >
                          {u.disabled ? "Disabled" : "Active"}
                        </span>
                      </td>
                      <td className="py-3 pl-4 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={busyKey === `disable:${u.id}`}
                            onClick={() => void handleToggleDisabled(u)}
                            className="px-3 py-1.5 rounded-md bg-[#1A2320] border border-[#26312D] text-xs text-[#EAF0ED] hover:border-[#17C37B] disabled:opacity-50"
                          >
                            {u.disabled ? "Enable" : "Disable"}
                          </button>
                          <input
                            type="text"
                            aria-label={`Confirm email for ${u.email}`}
                            placeholder="Type email to delete"
                            value={deleteConfirmEmail[u.id] ?? ""}
                            onChange={(e) =>
                              setDeleteConfirmEmail((prev) => ({
                                ...prev,
                                [u.id]: e.target.value,
                              }))
                            }
                            className="w-40 px-2.5 py-1.5 rounded-md bg-[#0B100E] border border-[#26312D] text-xs text-[#EAF0ED] placeholder-[#8A9A94]"
                          />
                          <button
                            type="button"
                            disabled={busyKey === `delete:${u.id}`}
                            onClick={() => void handleDeleteUser(u)}
                            className="px-3 py-1.5 rounded-md bg-[#2A1315] border border-[#4A2024] text-xs text-[#F2555A] hover:bg-[#3A181B] disabled:opacity-50"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Storage & Speech Models Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-[#121916] border border-[#26312D] rounded-xl p-6 space-y-3">
            <h2 className="text-lg font-semibold text-[#EAF0ED]">Storage</h2>
            {storageInfo ? (
              <div className="space-y-1.5 text-sm text-[#B7C4BE]">
                <p>
                  <span className="text-[#8A9A94]">Data Folder: </span>
                  <span className="font-mono text-xs text-[#EAF0ED]">
                    {storageInfo.path || "Default"}
                  </span>
                </p>
                {typeof storageInfo.used_gb === "number" && (
                  <p>
                    <span className="text-[#8A9A94]">Used: </span>
                    {storageInfo.used_gb.toFixed(2)} GB
                  </p>
                )}
                {typeof storageInfo.free_gb === "number" && (
                  <p>
                    <span className="text-[#8A9A94]">Free: </span>
                    {storageInfo.free_gb.toFixed(2)} GB
                  </p>
                )}
              </div>
            ) : (
              <p className="text-sm text-[#8A9A94]">
                Storage details unavailable.
              </p>
            )}
          </section>

          <section className="bg-[#121916] border border-[#26312D] rounded-xl p-6 space-y-4">
            <h2 className="text-lg font-semibold text-[#EAF0ED]">
              Speech Models
            </h2>
            {speechModels.length === 0 ? (
              <p className="text-sm text-[#8A9A94]">
                No speech models reported.
              </p>
            ) : (
              <div className="space-y-2.5">
                {speechModels.map((m) => (
                  <div
                    key={m.lang}
                    className="flex items-center justify-between gap-3 bg-[#0B100E] border border-[#26312D] rounded-lg px-4 py-2.5 text-sm"
                  >
                    <div>
                      <span className="font-medium text-[#EAF0ED] uppercase">
                        {m.lang}
                      </span>
                      <span className="text-xs text-[#8A9A94] ml-2">
                        {m.size_mb} MB • {m.state}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyKey === `install:${m.lang}`}
                        onClick={() => void handleInstallSpeech(m.lang)}
                        className="px-3 py-1 rounded bg-[#17C37B] text-[#07110C] text-xs font-semibold hover:bg-[#2FD38C] disabled:opacity-50"
                      >
                        Install
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === `uninstall:${m.lang}`}
                        onClick={() => void handleUninstallSpeech(m.lang)}
                        className="px-3 py-1 rounded bg-[#1A2320] border border-[#26312D] text-xs text-[#EAF0ED] hover:border-[#F2555A] disabled:opacity-50"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
