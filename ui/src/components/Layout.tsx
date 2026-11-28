import { NavLink, Outlet } from "react-router-dom";
import { useState, useRef, useEffect } from "react";

const navClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
    isActive
      ? "bg-[#1A2320] text-[#00c0ff] border-l-2 border-[#00c0ff]"
      : "text-[#B7C4BE] hover:bg-[#121916] hover:text-[#EAF0ED]"
  }`;

export default function Layout() {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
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
    <div className="flex h-screen bg-[#0B100E] text-[#EAF0ED] overflow-hidden font-sans">
      {/* Sidebar */}
      <aside className="w-56 border-r border-[#26312D] flex flex-col bg-[#0B100E] shrink-0">
        {/* Brand */}
        <div className="p-4 border-b border-[#26312D] flex items-center gap-3">
          <div className="w-8 h-8 rounded bg-gradient-to-br from-[#00c0ff] to-[#b9e15b] flex items-center justify-center font-bold text-[#07110C]">
            CF
          </div>
          <div>
            <h1 className="font-bold text-sm tracking-wide">ClipGrid</h1>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          <NavLink to="/app" end className={navClass}>
            <span>🏠</span> Dashboard
          </NavLink>
          <NavLink to="/app/library" className={navClass}>
            <span>📁</span> Library
          </NavLink>
          <NavLink to="/app/studio" className={navClass}>
            <span>✂️</span> Editor
          </NavLink>
          <NavLink to="/app/autopilot" className={navClass}>
            <span>⚡</span> Scheduler
          </NavLink>
          <NavLink to="/app/settings" className={navClass}>
            <span>⚙️</span> Settings
          </NavLink>
        </nav>

        {/* System footer - hidden on mobile, shown on desktop */}
        <div className="hidden md:flex p-4 border-t border-[#26312D] text-xs text-[#8A9A94] items-center justify-between">
          <span className="flex items-center gap-2">
            <span className="inline-block w-2 h-2 rounded-full bg-[#00c0ff]"></span>
            Local Node
          </span>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col overflow-hidden bg-[#0B100E]">
        {/* Top Header */}
        <header className="h-14 border-b border-[#26312D] flex items-center justify-between px-4 md:px-6 bg-[#0B100E] shrink-0">
          {/* Left side - page title area (empty for now, content provides context) */}
          <div className="flex-1" />

          {/* Right side - User dropdown */}
          <div className="relative" ref={dropdownRef}>
            <button
              onClick={() => setDropdownOpen(!dropdownOpen)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-md text-sm text-[#B7C4BE] hover:bg-[#121916] hover:text-[#EAF0ED] transition-colors"
            >
              <span className="w-7 h-7 rounded-full bg-[#1A2320] flex items-center justify-center text-xs font-medium text-[#EAF0ED]">
                U
              </span>
              <span className="hidden sm:inline">Account</span>
              <svg
                className={`w-4 h-4 transition-transform ${dropdownOpen ? "rotate-180" : ""}`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 9l-7 7-7-7"
                />
              </svg>
            </button>

            {/* Dropdown menu */}
            {dropdownOpen && (
              <div className="absolute right-0 top-full mt-2 w-56 bg-[#121916] border border-[#26312D] rounded-lg shadow-lg z-50">
                <div className="p-3 border-b border-[#26312D]">
                  <p className="text-xs text-[#8A9A94] uppercase tracking-wide">
                    Workspace
                  </p>
                  <p className="text-sm text-[#EAF0ED] font-medium mt-1">
                    Local
                  </p>
                </div>
                <div className="p-3 border-b border-[#26312D]">
                  <p className="text-xs text-[#8A9A94] uppercase tracking-wide">
                    System Status
                  </p>
                  <p className="text-sm text-[#00c0ff] font-medium mt-1 flex items-center gap-2">
                    <span className="inline-block w-2 h-2 rounded-full bg-[#00c0ff]"></span>
                    Online
                  </p>
                </div>
                <div className="p-2">
                  <a
                    href="/admin"
                    className="block px-3 py-2 text-sm text-[#B7C4BE] hover:bg-[#1A2320] hover:text-[#EAF0ED] rounded-md transition-colors"
                  >
                    Admin
                  </a>
                  <a
                    href="/logout"
                    className="block px-3 py-2 text-sm text-[#F2555A] hover:bg-[#1A2320] rounded-md transition-colors"
                  >
                    Sign out
                  </a>
                </div>
              </div>
            )}
          </div>
        </header>

        {/* Page Content */}
        <div className="flex-1 overflow-y-auto p-4 md:p-6">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
