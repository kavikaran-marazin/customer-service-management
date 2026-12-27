import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  api,
  clearSession,
  getStoredStaff,
  getStoredToken,
  saveSession,
  setUnauthorizedHandler,
} from "./api.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => getStoredToken());
  const [staff, setStaff] = useState(() => getStoredStaff());
  const [initializing, setInitializing] = useState(() => Boolean(getStoredToken()));
  const [sessionMessage, setSessionMessage] = useState("");

  const logout = useCallback((message = "") => {
    clearSession();
    setToken(null);
    setStaff(null);
    setSessionMessage(message);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      logout("Your session has expired. Please sign in again.");
    });
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  useEffect(() => {
    let active = true;
    const storedToken = getStoredToken();
    if (!storedToken) {
      return undefined;
    }

    api
      .getProfile(storedToken)
      .then((res) => {
        if (!active) return;
        const storedStaff = getStoredStaff();
        const mergedStaff = {
          staffId: res.user.staffId,
          role: res.user.role,
          staffRef: storedStaff?.staffRef || `Staff #${res.user.staffId}`,
        };
        setStaff(mergedStaff);
        setToken(storedToken);
      })
      .catch((err) => {
        if (!active) return;
        if (err.status === 401 || err.status === 403) {
          logout("Your session has expired. Please sign in again.");
        }
      })
      .finally(() => {
        if (active) setInitializing(false);
      });

    return () => {
      active = false;
    };
  }, [logout]);

  const login = useCallback(async (email, password) => {
    const res = await api.login(email, password);
    saveSession(res.token, res.staff);
    setToken(res.token);
    setStaff(res.staff);
    setSessionMessage("");
    return res.staff;
  }, []);

  const clearSessionMessage = useCallback(() => {
    setSessionMessage("");
  }, []);

  const value = useMemo(
    () => ({
      token,
      staff,
      isAuthenticated: Boolean(token && staff),
      initializing,
      sessionMessage,
      clearSessionMessage,
      login,
      logout,
    }),
    [token, staff, initializing, sessionMessage, clearSessionMessage, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
