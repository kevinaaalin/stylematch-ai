import React, { createContext, useContext, useEffect, useState } from "react";
import { API_ORIGIN } from "./deploymentConfig.js";

const AuthContext = createContext(null);

const TOKEN_KEY = "stylematch_token";
const USER_KEY = "stylematch_user";

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) || "");
  const [user, setUser] = useState(() => {
    try {
      const stored = localStorage.getItem(USER_KEY);
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState("login");
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState("");

  const saveSession = (newToken, newUser) => {
    if (newToken) {
      localStorage.setItem(TOKEN_KEY, newToken);
      setToken(newToken);
    }
    if (newUser) {
      localStorage.setItem(USER_KEY, JSON.stringify(newUser));
      setUser(newUser);
    }
  };

  const clearSession = () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setToken("");
    setUser(null);
  };

  const authFetch = async (endpoint, options = {}) => {
    const url = endpoint.startsWith("http") ? endpoint : `${API_ORIGIN}${endpoint}`;
    const headers = {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    };
    const response = await fetch(url, { ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.message || data.error || `請求失敗 (${response.status})`);
      error.status = response.status;
      error.code = data.code;
      error.data = data;
      throw error;
    }
    return data;
  };

  const refreshProfile = async (currentToken = token) => {
    if (!currentToken) {
      setLoading(false);
      return null;
    }
    try {
      const data = await authFetch("/api/v1/user/profile", {
        headers: { Authorization: `Bearer ${currentToken}` },
      });
      if (data.user) {
        saveSession(null, data.user);
        return data;
      }
    } catch (err) {
      if (err.status === 401) {
        clearSession();
      }
    } finally {
      setLoading(false);
    }
    return null;
  };

  useEffect(() => {
    if (token) {
      refreshProfile(token);
    } else {
      setLoading(false);
    }
  }, []);

  // Server-side member gate (401 / 403 EMAIL_NOT_VERIFIED) opens the matching auth step.
  useEffect(() => {
    const onGate = (event) => {
      const code = event.detail?.code;
      if (code === "EMAIL_NOT_VERIFIED") {
        setAuthModalTab("verify");
        setIsAuthModalOpen(true);
      } else if (code === "UNAUTHORIZED") {
        setAuthModalTab("login");
        setIsAuthModalOpen(true);
      }
    };
    window.addEventListener("stylematch:member-gate", onGate);
    return () => window.removeEventListener("stylematch:member-gate", onGate);
  }, []);

  const openAuthModal = (tab = "login", email = "") => {
    setAuthModalTab(tab);
    if (email) setPendingVerificationEmail(email);
    setIsAuthModalOpen(true);
  };

  const closeAuthModal = () => {
    setIsAuthModalOpen(false);
  };

  const login = async (email, password) => {
    const res = await authFetch("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    if (res.token && res.user) {
      saveSession(res.token, res.user);
      closeAuthModal();
    }
    return res;
  };

  const register = async (email, password, name) => {
    const res = await authFetch("/api/v1/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password, name }),
    });
    if (res.token && res.user) {
      saveSession(res.token, res.user);
      setPendingVerificationEmail(email);
      setAuthModalTab("verify");
    }
    return res;
  };

  const verifyEmail = async (code, explicitEmail = "") => {
    const targetEmail = explicitEmail || pendingVerificationEmail || user?.email || "";
    const res = await authFetch("/api/v1/auth/verify-email", {
      method: "POST",
      body: JSON.stringify({ code, email: targetEmail }),
    });
    if (res.user) {
      saveSession(res.token, res.user);
    }
    return res;
  };

  const resendCode = async (explicitEmail = "") => {
    const targetEmail = explicitEmail || pendingVerificationEmail || user?.email || "";
    return authFetch("/api/v1/auth/resend-code", {
      method: "POST",
      body: JSON.stringify({ email: targetEmail }),
    });
  };

  const loginWithGoogle = async (credential) => {
    const res = await authFetch("/api/v1/auth/google", {
      method: "POST",
      body: JSON.stringify({ credential }),
    });
    if (res.token && res.user) {
      saveSession(res.token, res.user);
      closeAuthModal();
    }
    return res;
  };

  const updateProfile = async ({ name, avatar_url }) => {
    const res = await authFetch("/api/v1/user/profile", {
      method: "PUT",
      body: JSON.stringify({ name, avatar_url }),
    });
    if (res.user) {
      saveSession(null, res.user);
    }
    return res;
  };

  const changePassword = async (old_password, new_password) => {
    const res = await authFetch("/api/v1/user/change-password", {
      method: "POST",
      body: JSON.stringify({ old_password, new_password }),
    });
    if (res.token) {
      saveSession(res.token, null);
    }
    return res;
  };

  const bindGoogle = async (credential) => {
    return authFetch("/api/v1/user/bind/google", {
      method: "POST",
      body: JSON.stringify({ credential }),
    });
  };

  const fetchUserProjects = async () => {
    return authFetch("/api/v1/user/projects");
  };

  const syncUserProjects = async (projects, styleTests) => {
    return authFetch("/api/v1/user/projects/sync", {
      method: "POST",
      body: JSON.stringify({ projects, styleTests }),
    });
  };

  const fetchUserGenerations = async () => {
    return authFetch("/api/v1/user/generations");
  };

  const requestPasswordReset = async (email) => {
    return authFetch("/api/v1/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  };

  const resetPassword = async (email, code, new_password) => {
    return authFetch("/api/v1/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ email, code, new_password }),
    });
  };

  const logout = async () => {
    if (token) {
      try {
        await authFetch("/api/v1/auth/logout", { method: "POST", body: "{}" });
      } catch {
        // The local session is cleared regardless of the network result.
      }
    }
    clearSession();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        isAuthenticated: Boolean(token && user),
        isAuthModalOpen,
        authModalTab,
        pendingVerificationEmail,
        openAuthModal,
        closeAuthModal,
        setAuthModalTab,
        login,
        register,
        verifyEmail,
        resendCode,
        loginWithGoogle,
        updateProfile,
        changePassword,
        bindGoogle,
        fetchUserProjects,
        syncUserProjects,
        fetchUserGenerations,
        refreshProfile,
        logout,
        requestPasswordReset,
        resetPassword,
        authFetch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
