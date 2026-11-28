import { useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch } from "../lib/api";
import type { FormEvent } from "react";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), password }),
      });
      window.location.assign("/app");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Login failed";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B100E] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#121916] rounded-xl border border-[#26312D] p-8">
        <h2 className="text-2xl font-bold text-[#EAF0ED] mb-6 text-center">
          Sign in to Clipforge
        </h2>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="email"
              className="block text-sm font-medium text-[#B7C4BE] mb-1"
            >
              Email
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-2.5 bg-[#0B100E] border border-[#26312D] rounded-lg text-[#EAF0ED] placeholder-[#8A9A94] focus:outline-none focus:ring-2 focus:ring-[#17C37B] focus:border-transparent transition"
            />
          </div>
          <div>
            <label
              htmlFor="password"
              className="block text-sm font-medium text-[#B7C4BE] mb-1"
            >
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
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
            {loading ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <div className="mt-6 text-center text-sm text-[#8A9A94]">
          Don&apos;t have an account?{" "}
          <Link
            to="/signup"
            className="text-[#17C37B] hover:underline font-medium"
          >
            Sign up
          </Link>
        </div>
        <div className="mt-2 text-center text-sm text-[#8A9A94]">
          <Link to="/reset" className="text-[#17C37B] hover:underline">
            Forgot password?
          </Link>
        </div>
      </div>
    </div>
  );
}
