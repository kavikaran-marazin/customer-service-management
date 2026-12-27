import { useState } from "react";
import { AlertBanner } from "../components/AlertBanner.jsx";
import { useAuth } from "../lib/auth.jsx";
import { getDefaultRouteForRole } from "../lib/format.js";

export function LoginPage({ navigate }) {
  const { login, sessionMessage, clearSessionMessage } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    clearSessionMessage();

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError("Please enter both your email address and password.");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("Please enter a valid email address.");
      return;
    }

    setSubmitting(true);
    try {
      const staff = await login(trimmedEmail, password);
      navigate(getDefaultRouteForRole(staff.role), { replace: true });
    } catch (err) {
      setError(err.message || "Invalid email or password.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="brand-mark">SF</div>
          <div>
            <h1>ServiceFlow</h1>
            <p>Customer &amp; Service Request Management</p>
          </div>
        </div>

        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          {sessionMessage && !error && (
            <AlertBanner
              variant="warning"
              message={sessionMessage}
              onDismiss={clearSessionMessage}
            />
          )}

          {error && (
            <AlertBanner
              variant="error"
              message={error}
              onDismiss={() => setError("")}
            />
          )}

          <div className="form-field">
            <label htmlFor="login-email">Staff Email</label>
            <input
              id="login-email"
              className="input"
              type="email"
              autoComplete="username"
              placeholder="name@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor="login-password">Password</label>
            <input
              id="login-password"
              className="input"
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={submitting}
            style={{ width: "100%", marginTop: 4, padding: "10px 14px" }}
          >
            {submitting ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <div className="auth-hint">
          <strong>Staff access only.</strong> Sign in with your Intake, Coordinator,
          or Technician credentials provisioned by your administrator.
        </div>
      </div>
    </div>
  );
}
