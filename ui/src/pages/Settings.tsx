import { useState, useEffect, useCallback, type FormEvent } from "react";
import { apiFetch } from "../lib/api";

interface ProviderItem {
  id: string;
  name: string;
  api_key: string;
  enabled: boolean;
}

interface OAuthConnectionItem {
  provider: string;
  status: "connected" | "disconnected";
  last_connected: string | null;
}

interface WebhookConfig {
  url: string;
  events: string[];
}

const WEBHOOK_EVENTS = [
  "clip.created",
  "clip.updated",
  "clip.published",
  "job.completed",
] as const;

export default function SettingsPage() {
  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddProvider, setShowAddProvider] = useState(false);
  const [newProvider, setNewProvider] = useState({
    id: "",
    name: "",
    api_key: "",
    enabled: true,
  });
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [oauthConnections, setOAuthConnections] = useState<
    OAuthConnectionItem[]
  >([]);
  const [webhookConfig, setWebhookConfig] = useState<WebhookConfig>({
    url: "",
    events: ["clip.created"],
  });
  const [errorMsg, setErrorMsg] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  const loadData = useCallback(async () => {
    try {
      const [providersResult, oauthResult] = await Promise.all([
        apiFetch<ProviderItem[]>("/api/providers"),
        apiFetch<OAuthConnectionItem[]>("/api/oauth-connections"),
      ]);
      setProviders(Array.isArray(providersResult) ? providersResult : []);
      setOAuthConnections(Array.isArray(oauthResult) ? oauthResult : []);
    } catch (err: unknown) {
      console.error("Failed to load settings data", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const interval = window.setInterval(() => {
      void loadData();
    }, 30000);
    return () => window.clearInterval(interval);
  }, [loadData]);

  const handleCreateProvider = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusyAction("create-provider");
    setErrorMsg("");
    setStatusMsg("");
    try {
      await apiFetch("/api/providers", {
        method: "POST",
        body: JSON.stringify({
          id: newProvider.id.trim(),
          name: newProvider.name.trim(),
          api_key: newProvider.api_key.trim(),
          enabled: newProvider.enabled,
        }),
      });
      setNewProvider({ id: "", name: "", api_key: "", enabled: true });
      setShowAddProvider(false);
      setStatusMsg("AI provider added.");
      await loadData();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to create provider",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleProvider = async (provider: ProviderItem) => {
    setBusyAction(`toggle:${provider.id}`);
    setErrorMsg("");
    setStatusMsg("");
    try {
      await apiFetch(`/api/providers/${encodeURIComponent(provider.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled: !provider.enabled }),
      });
      setStatusMsg(
        `${provider.name} ${!provider.enabled ? "enabled" : "disabled"}.`,
      );
      await loadData();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to update provider",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteProvider = async (id: string) => {
    setBusyAction(`delete:${id}`);
    setErrorMsg("");
    setStatusMsg("");
    try {
      await apiFetch(`/api/providers/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      setConfirmDeleteId(null);
      setStatusMsg("Provider deleted.");
      await loadData();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to delete provider",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleWebhookTest = async () => {
    const trimmedUrl = webhookConfig.url.trim();
    if (!trimmedUrl) {
      setErrorMsg("Enter a webhook URL before testing.");
      return;
    }
    setBusyAction("test-webhook");
    setErrorMsg("");
    setStatusMsg("");
    try {
      await apiFetch("/api/webhooks/test", {
        method: "POST",
        body: JSON.stringify({
          url: trimmedUrl,
          events: webhookConfig.events,
        }),
      });
      setStatusMsg(`Test payload sent to ${trimmedUrl}.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Webhook test failed");
    } finally {
      setBusyAction(null);
    }
  };

  if (loading) {
    return (
      <div className="p-10 text-sm text-[#EAF0ED]">Loading settings...</div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      {errorMsg && (
        <div className="bg-[#2A1315] border border-[#4A2024] text-[#F2555A] rounded-lg px-4 py-3 text-sm">
          {errorMsg}
        </div>
      )}

      {statusMsg && !errorMsg && (
        <div className="bg-[#10241B] border border-[#1E4634] text-[#17C37B] rounded-lg px-4 py-3 text-sm">
          {statusMsg}
        </div>
      )}

      {/* Providers Section */}
      <div className="bg-[#121916] border border-[#26312D] rounded-lg p-6 md:p-8">
        <div className="flex items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-[#EAF0ED]">
              AI Providers
            </h2>
            <p className="text-sm text-[#8A9A94] mt-1">
              Manage LLM and vision providers used for clip scoring and
              captions.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setErrorMsg("");
              setShowAddProvider(true);
            }}
            className="bg-[#17C37B] hover:bg-[#2FD38C] text-[#07110C] font-semibold px-4 py-2 rounded-md text-sm transition-colors"
          >
            + Add Provider
          </button>
        </div>

        {providers.length === 0 ? (
          <p className="text-sm text-[#657770]">No providers configured</p>
        ) : (
          <ul className="space-y-2">
            {providers.map((provider) => {
              const isConfirming = confirmDeleteId === provider.id;
              return (
                <li
                  key={provider.id}
                  className="flex flex-wrap items-center gap-3 px-4 py-3 bg-[#0B100E] rounded-lg border border-[#26312D]"
                >
                  <span
                    className={`font-medium ${
                      provider.enabled ? "text-[#17C37B]" : "text-[#8A9A94]"
                    }`}
                  >
                    {provider.name}
                  </span>
                  <span className="text-xs text-[#8A9A94]">
                    {provider.enabled ? "Active" : "Inactive"}
                  </span>

                  <div className="ml-auto flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction === `toggle:${provider.id}`}
                      onClick={() => void handleToggleProvider(provider)}
                      className={`px-2.5 py-1 bg-transparent border rounded text-xs cursor-pointer disabled:opacity-50 ${
                        provider.enabled
                          ? "border-[#26312D] text-[#B7C4BE] hover:border-[#657770]"
                          : "border-[#17C37B] text-[#17C37B] hover:bg-[#17C37B]/10"
                      }`}
                    >
                      {provider.enabled ? "Disable" : "Enable"}
                    </button>

                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          disabled={busyAction === `delete:${provider.id}`}
                          onClick={() => void handleDeleteProvider(provider.id)}
                          className="px-2.5 py-1 bg-[#2A1315] border border-[#F2555A] text-[#F2555A] rounded text-xs font-medium cursor-pointer disabled:opacity-50"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2.5 py-1 bg-transparent border border-[#26312D] text-[#8A9A94] rounded text-xs cursor-pointer"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(provider.id)}
                        className="px-2.5 py-1 bg-transparent border border-[#F2555A]/60 text-[#F2555A] hover:border-[#F2555A] rounded text-xs cursor-pointer"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {showAddProvider && (
          <div className="mt-6 bg-[#0B100E] border border-[#657770] rounded-lg p-6 max-w-md">
            <h3 className="text-xl font-bold tracking-tight text-[#EAF0ED] mb-4">
              Add New AI Provider
            </h3>
            <form onSubmit={(e) => void handleCreateProvider(e)}>
              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="provider-id"
                    className="block text-sm font-medium text-[#EAF0ED] mb-1"
                  >
                    Provider ID
                  </label>
                  <input
                    id="provider-id"
                    type="text"
                    value={newProvider.id}
                    onChange={(e) =>
                      setNewProvider({ ...newProvider, id: e.target.value })
                    }
                    className="w-full bg-[#0B100E] border border-[#657770] rounded-md px-3 py-2 text-sm text-[#EAF0ED] focus:outline-none focus:border-[#00c0ff] transition-colors"
                    required
                  />
                  <small className="text-xs text-[#657770]">
                    Unique identifier for the provider (e.g., openai, anthropic)
                  </small>
                </div>
                <div>
                  <label
                    htmlFor="provider-name"
                    className="block text-sm font-medium text-[#EAF0ED] mb-1"
                  >
                    Provider Name
                  </label>
                  <input
                    id="provider-name"
                    type="text"
                    value={newProvider.name}
                    onChange={(e) =>
                      setNewProvider({ ...newProvider, name: e.target.value })
                    }
                    className="w-full bg-[#0B100E] border border-[#657770] rounded-md px-3 py-2 text-sm text-[#EAF0ED] focus:outline-none focus:border-[#00c0ff] transition-colors"
                    required
                  />
                </div>
                <div>
                  <label
                    htmlFor="provider-api-key"
                    className="block text-sm font-medium text-[#EAF0ED] mb-1"
                  >
                    API Key
                  </label>
                  <input
                    id="provider-api-key"
                    type="password"
                    value={newProvider.api_key}
                    onChange={(e) =>
                      setNewProvider({
                        ...newProvider,
                        api_key: e.target.value,
                      })
                    }
                    className="w-full bg-[#0B100E] border border-[#657770] rounded-md px-3 py-2 text-sm text-[#EAF0ED] focus:outline-none focus:border-[#00c0ff] transition-colors"
                    required
                  />
                  <small className="text-xs text-[#657770]">
                    Your API key for this provider
                  </small>
                </div>
                <div>
                  <label
                    htmlFor="provider-enabled"
                    className="block text-sm font-medium text-[#EAF0ED] mb-1"
                  >
                    Enabled
                  </label>
                  <select
                    id="provider-enabled"
                    value={newProvider.enabled ? "true" : "false"}
                    onChange={(e) =>
                      setNewProvider({
                        ...newProvider,
                        enabled: e.target.value === "true",
                      })
                    }
                    className="w-full bg-[#0B100E] border border-[#657770] rounded-md px-3 py-2 text-sm text-[#EAF0ED] focus:outline-none focus:border-[#00c0ff] transition-colors"
                  >
                    <option value="true">Yes</option>
                    <option value="false">No</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-3 mt-6">
                <button
                  type="button"
                  onClick={() => setShowAddProvider(false)}
                  className="px-4 py-2 text-sm font-medium rounded-md text-[#EAF0ED] border border-[#657770] hover:bg-[#1A2320]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction === "create-provider"}
                  className="bg-[#00c0ff] hover:bg-[#26cfff] text-[#07110C] font-semibold px-5 py-2 rounded-md text-sm transition-colors disabled:opacity-50"
                >
                  {busyAction === "create-provider" ? "Creating..." : "Create"}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* OAuth Connections Section */}
        <div className="mt-6 bg-[#0B100E] border border-[#26312D] rounded-lg p-6">
          <h3 className="text-base font-medium text-[#EAF0ED] mb-4">
            OAuth Connections
          </h3>
          {oauthConnections.length === 0 ? (
            <p className="text-sm text-[#657770]">
              No OAuth connections configured
            </p>
          ) : (
            <ul className="space-y-3">
              {oauthConnections.map((conn) => (
                <li
                  key={conn.provider}
                  className="flex items-center gap-3 px-4 py-2.5 bg-[#121916] rounded-md border border-[#26312D]"
                >
                  <span
                    className={`font-medium ${
                      conn.status === "connected"
                        ? "text-[#17C37B]"
                        : "text-[#8A9A94]"
                    }`}
                  >
                    {conn.provider}
                  </span>
                  <span className="text-xs text-[#8A9A94]">{conn.status}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Webhooks Section */}
      <div className="bg-[#121916] border border-[#26312D] rounded-lg p-6">
        <h2 className="text-2xl font-bold tracking-tight text-[#EAF0ED] mb-4">
          Webhook Triggers
        </h2>

        <p className="text-sm text-[#8A9A94] mb-4">
          Configure webhooks for automated workflows. Receive notifications when
          clips are created, status changes, or other events occur.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
          <div>
            <label
              htmlFor="webhook-url"
              className="block text-sm text-[#8A9A94] mb-1"
            >
              Webhook URL
            </label>
            <input
              id="webhook-url"
              type="url"
              value={webhookConfig.url}
              onChange={(e) =>
                setWebhookConfig({ ...webhookConfig, url: e.target.value })
              }
              className="w-full bg-[#0B100E] border border-[#657770] rounded-md px-3 py-2 text-sm text-[#EAF0ED] focus:outline-none focus:border-[#00c0ff] transition-colors"
              placeholder="https://example.com/webhook"
            />
          </div>
          <div>
            <label
              htmlFor="webhook-events"
              className="block text-sm text-[#8A9A94] mb-1"
            >
              Events
            </label>
            <select
              id="webhook-events"
              multiple
              value={webhookConfig.events}
              className="w-full bg-[#0B100E] border border-[#26312D] rounded-md text-[#B7C4BE] px-3 py-2 text-sm"
              onChange={(e) => {
                const selected = Array.from(e.target.selectedOptions).map(
                  (opt) => opt.value,
                );
                setWebhookConfig({ ...webhookConfig, events: selected });
              }}
            >
              {WEBHOOK_EVENTS.map((ev) => (
                <option key={ev} value={ev}>
                  {ev}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex justify-end gap-3 mt-6">
          <button
            type="button"
            onClick={() =>
              setWebhookConfig({ url: "", events: ["clip.created"] })
            }
            className="px-4 py-2 text-sm font-medium rounded-md text-[#EAF0ED] border border-[#657770] hover:bg-[#1A2320]"
          >
            Reset
          </button>
          <button
            type="button"
            disabled={busyAction === "test-webhook"}
            onClick={() => void handleWebhookTest()}
            className="bg-[#00c0ff] hover:bg-[#26cfff] text-[#07110C] font-semibold px-5 py-2 rounded-md text-sm transition-colors disabled:opacity-50"
          >
            {busyAction === "test-webhook" ? "Testing..." : "Test Webhook"}
          </button>
        </div>
      </div>
    </div>
  );
}
