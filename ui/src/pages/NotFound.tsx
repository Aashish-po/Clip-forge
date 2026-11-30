import { Link } from "react-router-dom";

export default function NotFound() {
  return (
    <div className="min-h-screen bg-bg flex items-center justify-center p-4">
      <div className="text-center max-w-md space-y-4">
        <h1 className="text-6xl font-bold text-primary-400">404</h1>
        <p className="text-fg-secondary text-base">Page not found.</p>
        <div className="flex items-center justify-center gap-6 pt-2 text-sm">
          <Link to="/" className="text-primary-400 hover:underline font-medium">
            Back home
          </Link>
          <Link to="/app" className="text-fg-muted hover:text-fg">
            Open Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
