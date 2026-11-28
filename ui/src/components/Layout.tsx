import { NavLink, Outlet } from "react-router-dom";
import { useState, useRef, useEffect } from "react";

const navItems = [
  { to: "/app", end: true, label: "Dashboard", icon: "◆" },
  { to: "/app/inbox", label: "Inbox", icon: "📥" },
  { to: "/app/live", label: "Live Console", icon: "●" },
  { to: "/app/library", label: "Library", icon: "📁" },
  { to: "/app/studio", label: "Editor", icon: "✂" },
  { to: "/app/autopilot", label: "Scheduler", icon: "⚡" },
  { to: "/app/settings", label: "Settings", icon: "⚙" },
];

const navClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-colors border-l-2 ${
    isActive
      ? "bg-surface-2 text-primary-400 border-primary-500"
      : "text-fg-secondary hover:bg-surface-2 hover:text-fg border-transparent"
  }`;

export default function Layout() {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  return (
    <div className="flex h-screen bg-bg text-fg overflow-hidden font-sans">
      <aside className="w-56 border-r border-line flex flex-col bg-bg shrink-0">
        <div className="p-4 border-b border-line flex items-center gap-3">
          <img src="/logo-light.svg" alt="Clip Grid" className="h-8 w-auto" />
          <h1 className="font-bold text-sm tracking-wide">
            <span className="text-fg">Clip</span>{" "}
            <span className="text-primary-400">Grid</span>
          </h1>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={navClass}
              aria-label={item.label}
            >
              <span aria-hidden="true">{item.icon}</span> {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="hidden md:flex p-4 border-t border-line text-xs text-fg-muted items-center justify-between">
          <span className="flex items-center gap-2">
            <span className="inline-block w-2 h-2 rounded-full bg-primary-500"></span>
            Local Node
          </span>
        </div>
      </aside>

      <main className="flex-1 flex flex-col overflow-hidden bg-bg">
        <header className="h-14 border-b border-line flex items-center justify-between px-4 md:px-6 bg-bg shrink-0">
          <div className="flex-1" />

          <div className="relative" ref={dropdownRef}>
            <button
              onClick={() => setDropdownOpen(!dropdownOpen)}
              aria-expanded={dropdownOpen}
              aria-haspopup="menu"
              className="flex items-center gap-2 px-3 py-1.5 rounded-md text-sm text-fg-secondary hover:bg-surface-2 hover:text-fg transition-colors"
            >
              <span className="w-7 h-7 rounded-full bg-surface-2 flex items-center justify-center text-xs font-medium text-fg">
                U
              </span>
              <span className="hidden sm:inline">Account</span>
              <svg
                className={`w-4 h-4 transition-transform ${dropdownOpen ? "rotate-180" : ""}`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 9l-7 7-7-7"
                />
              </svg>
            </button>

            {dropdownOpen && (
              <div className="absolute right-0 top-full mt-2 w-56 bg-surface-1 border border-line rounded-lg z-50">
                <div className="p-3 border-b border-line">
                  <p className="text-xs text-fg-muted uppercase tracking-wide">
                    Workspace
                  </p>
                  <p className="text-sm text-fg font-medium mt-1">Local</p>
                </div>
                <div className="p-3 border-b border-line">
                  <p className="text-xs text-fg-muted uppercase tracking-wide">
                    System Status
                  </p>
                  <p className="text-sm text-primary-400 font-medium mt-1 flex items-center gap-2">
                    <span className="inline-block w-2 h-2 rounded-full bg-primary-500"></span>
                    Online
                  </p>
                </div>
                <div className="p-2">
                  <a
                    href="/admin"
                    className="block px-3 py-2 text-sm text-fg-secondary hover:bg-surface-2 hover:text-fg rounded-md transition-colors"
                  >
                    Admin
                  </a>
                  <a
                    href="/logout"
                    className="block px-3 py-2 text-sm text-danger hover:bg-surface-2 rounded-md transition-colors"
                  >
                    Sign out
                  </a>
                </div>
              </div>
            )}
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-4 md:p-6">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
