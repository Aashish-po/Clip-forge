import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiFetch } from "../lib/api";

export default function Signup() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setLoading(true);
    try {
      await apiFetch("/api/auth/signup", {
        method: "POST",
        body: JSON.stringify({
          email: email.trim(),
          password,
          name: name.trim(),
        }),
      });
      navigate("/app");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Signup failed";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B100E] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#121916] rounded-xl border border-[#26312D] p-8">
        <h2 className="text-2xl font-bold text-[#EAF0ED] mb-6 text-center">
          Create an account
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
              htmlFor="name"
              className="block text-sm font-medium text-[#B7C4BE] mb-1"
            >
              Name
            </label>
            <input
              id="name"
              type="text"
              required
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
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
              minLength={8}
              autoComplete="new-password"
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
            {loading ? "Creating account..." : "Create account"}
          </button>
        </form>

        <div className="mt-6 text-center text-sm text-[#8A9A94]">
          Already have an account?{" "}
          <Link
            to="/login"
            className="text-[#17C37B] hover:underline font-medium"
          >
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
