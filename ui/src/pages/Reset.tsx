import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { apiFetch } from "../lib/api";

export default function Reset() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [sentMessage, setSentMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";

  const handleRequestSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    setSentMessage("");
    const trimmedEmail = email.trim();
    if (!trimmedEmail) return;

    setLoading(true);
    try {
      await apiFetch("/api/auth/forgot", {
        method: "POST",
        body: JSON.stringify({ email: trimmedEmail }),
      });
      setSentMessage(
        "If an account exists for that email, a password reset link has been sent.",
      );
      setEmail("");
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Could not send reset email",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResetSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    if (!token) {
      setError("Invalid or missing reset token.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setLoading(true);
    try {
      await apiFetch("/api/auth/reset", {
        method: "POST",
        body: JSON.stringify({ token, password }),
      });
      window.location.assign("/app");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Reset failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B100E] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#121916] rounded-xl border border-[#26312D] p-8">
        <h2 className="text-2xl font-bold text-[#EAF0ED] mb-2 text-center">
          Reset your password
        </h2>
        <p className="text-sm text-[#8A9A94] mb-6 text-center">
          {token
            ? "Choose a new password for your Clipforge account."
            : "Enter your account email and we will send you a reset link."}
        </p>

        {!token ? (
          <form onSubmit={handleRequestSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="reset-email"
                className="block text-sm font-medium text-[#B7C4BE] mb-1"
              >
                Email
              </label>
              <input
                id="reset-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-4 py-2.5 bg-[#0B100E] border border-[#26312D] rounded-lg text-[#EAF0ED] placeholder-[#8A9A94] focus:outline-none focus:ring-2 focus:ring-[#17C37B] focus:border-transparent transition"
              />
            </div>

            {error && (
              <div className="text-sm text-[#F2555A] bg-[#2A1315] border border-[#4A2024] rounded-lg p-3">
                {error}
              </div>
            )}

            {sentMessage && !error && (
              <div className="text-sm text-[#17C37B] bg-[#10241B] border border-[#1E4634] rounded-lg p-3">
                {sentMessage}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 bg-[#17C37B] text-[#07110C] font-semibold rounded-lg hover:bg-[#B9E15B] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {loading ? "Sending link..." : "Send reset link"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleResetSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="password"
                className="block text-sm font-medium text-[#B7C4BE] mb-1"
              >
                New password
              </label>
              <input
                id="password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-4 py-2.5 bg-[#0B100E] border border-[#26312D] rounded-lg text-[#EAF0ED] placeholder-[#8A9A94] focus:outline-none focus:ring-2 focus:ring-[#17C37B] focus:border-transparent transition"
              />
            </div>
            <div>
              <label
                htmlFor="confirm"
                className="block text-sm font-medium text-[#B7C4BE] mb-1"
              >
                Confirm password
              </label>
              <input
                id="confirm"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="w-full px-4 py-2.5 bg-[#0B100E] border border-[#26312D] rounded-lg text-[#EAF0ED] placeholder-[#8A9A94] focus:outline-none focus:ring-2 focus:ring-[#17C37B] focus:border-transparent transition"
              />
            </div>

            {error && (
              <div className="text-sm text-[#F2555A] bg-[#2A1315] border border-[#4A2024] rounded-lg p-3">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 bg-[#17C37B] text-[#07110C] font-semibold rounded-lg hover:bg-[#B9E15B] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {loading ? "Resetting..." : "Reset password"}
            </button>
          </form>
        )}

        <div className="mt-6 text-center text-sm text-[#8A9A94]">
          <Link
            to="/login"
            className="text-[#17C37B] hover:underline font-medium"
          >
            Back to sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
