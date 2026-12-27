import { useState } from "react";
import { useAuth } from "../lib/auth.jsx";
import { ROLE_LABELS } from "../lib/format.js";
import { IconInbox, IconLogout, IconMenu, IconPlusCircle, IconUsers } from "./Icons.jsx";

export function AppShell({ path, navigate, title, children }) {
  const { staff, logout } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const navItems = [];
  if (staff?.role === "INTAKE") {
    navItems.push(
      { label: "Service Requests", to: "/requests", icon: <IconInbox />, match: (p) => p === "/" || (p.startsWith("/requests") && p !== "/requests/new") },
      { label: "New Request", to: "/requests/new", icon: <IconPlusCircle />, match: (p) => p === "/requests/new" },
      { label: "Customers", to: "/customers", icon: <IconUsers />, match: (p) => p.startsWith("/customers") },
    );
  } else if (staff?.role === "COORDINATOR") {
    navItems.push(
      { label: "Service Queue", to: "/requests", icon: <IconInbox />, match: (p) => p === "/" || p.startsWith("/requests") },
      { label: "Customers", to: "/customers", icon: <IconUsers />, match: (p) => p.startsWith("/customers") },
    );
  } else {
    navItems.push(
      { label: "My Assigned Work", to: "/requests", icon: <IconInbox />, match: (p) => p === "/" || p.startsWith("/requests") },
    );
  }

  const handleNav = (to) => {
    setDrawerOpen(false);
    navigate(to);
  };

  const initials = (staff?.staffRef || staff?.role || "ST").slice(0, 2).toUpperCase();

  return (
    <div className="app-shell">
      {drawerOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`sidebar ${drawerOpen ? "open" : ""}`} aria-label="Main navigation">
        <div className="sidebar-header">
          <div className="brand-mark">SF</div>
          <div>
            <div className="sidebar-title">ServiceFlow</div>
            <div className="sidebar-subtitle">Service Operations</div>
          </div>
        </div>

        <nav className="sidebar-nav">
          <div className="nav-section-label">Workspace</div>
          {navItems.map((item) => (
            <button
              key={item.to}
              type="button"
              className={`nav-link ${item.match(path) ? "active" : ""}`}
              onClick={() => handleNav(item.to)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-user">
            <div className="user-avatar">{initials}</div>
            <div className="user-meta">
              <div className="user-ref">{staff?.staffRef || `Staff #${staff?.staffId}`}</div>
              <div className="user-role">{ROLE_LABELS[staff?.role] || staff?.role}</div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost-dark btn-sm"
            onClick={() => logout()}
          >
            <IconLogout />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setDrawerOpen((prev) => !prev)}
              aria-label="Toggle navigation menu"
            >
              <IconMenu />
            </button>
            <span className="topbar-title">{title}</span>
          </div>
          <div className="topbar-right">
            <span className="badge badge-closed">
              {ROLE_LABELS[staff?.role] || staff?.role}
            </span>
          </div>
        </header>

        <main className="content">{children}</main>
      </div>
    </div>
  );
}
