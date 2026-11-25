import React, { createContext, useContext, useEffect, useState } from "react";
import { API_ORIGIN } from "./deploymentConfig.js";

const AuthContext = createContext(null);

const TOKEN_KEY = "stylematch_token";
const USER_KEY = "stylematch_user";

const DEFAULT_POINTS_PRICING = {
  ai_txt2img: { key: "ai_txt2img", cost: 10, label: "純文字文生圖 / StyleMix / 參考圖產生", unit: "點 / 次" },
  ai_img2img: { key: "ai_img2img", cost: 10, label: "參考圖生圖 / 平面圖視覺化", unit: "點 / 次" },
  ai_restyle: { key: "ai_restyle", cost: 10, label: "實景照片改風格 (Interior Restyle)", unit: "點 / 次" },
  ai_staging: { key: "ai_staging", cost: 10, label: "空屋虛擬佈置 (Virtual Staging)", unit: "點 / 次" },
  ai_direction_fill: { key: "ai_direction_fill", cost: 10, label: "補生成四方向參考圖（依生成方向張數計）", unit: "點 / 張", per_image: true },
  ai_panorama_360: { key: "ai_panorama_360", cost: 15, label: "360° 環景草案拼接與高解析解鎖", unit: "點 / 次" },
  proposal_draft: { key: "proposal_draft", cost: 30, label: "設計提案草稿", unit: "點 / 次" },
};

// Fallback only; the server /api/v1/points/pricing `single_proposal` payload is authoritative.
const DEFAULT_SINGLE_PROPOSAL_PRICING = { plan_id: "single", price_twd: 999, list_price_twd: 1999, promo_active: true };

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
  const [pointsPricing, setPointsPricing] = useState(DEFAULT_POINTS_PRICING);
  const [singleProposalPricing, setSingleProposalPricing] = useState(DEFAULT_SINGLE_PROPOSAL_PRICING);
  const [pointsEnforced, setPointsEnforced] = useState(true);
  const [firstLoginBonusInfo, setFirstLoginBonusInfo] = useState(null);
  const [expiringPoints, setExpiringPoints] = useState([]);
  const [firstLoginBonusNotice, setFirstLoginBonusNotice] = useState(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState("login");
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState("");
  const [authRedirectError, setAuthRedirectError] = useState("");

  const dismissFirstLoginBonusNotice = () => {
    setFirstLoginBonusNotice(null);
  };

  const applyFirstLoginBonus = (bonus) => {
    if (!bonus || typeof bonus !== "object") return;
    const awarded = Number(bonus.awarded ?? 0);
    if (awarded > 0 || bonus.status === "blocked_ip_cap") {
      setFirstLoginBonusNotice({
        awarded,
        status: bonus.status || (awarded > 0 ? "granted" : "blocked_ip_cap"),
        message: typeof bonus.message === "string" ? bonus.message : "",
      });
    }
  };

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
    setFirstLoginBonusNotice(null);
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

  const refreshPoints = async (currentToken = token) => {
    if (!currentToken) return null;
    try {
      const data = await authFetch("/api/v1/user/points", {
        headers: { Authorization: `Bearer ${currentToken}` },
      });
      if (data.pricing) setPointsPricing(data.pricing);
      if (data.enforced !== undefined) setPointsEnforced(Boolean(data.enforced));
      if (data.first_login_bonus) setFirstLoginBonusInfo(data.first_login_bonus);
      setExpiringPoints(Array.isArray(data.expiring_points) ? data.expiring_points : []);
      if (data.wallet) {
        setUser((prev) => {
          if (!prev) return prev;
          const next = { ...prev, points_balance: Number(data.wallet.balance ?? 0) };
          localStorage.setItem(USER_KEY, JSON.stringify(next));
          return next;
        });
      }
      return data;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    fetch(`${API_ORIGIN}/api/v1/points/pricing`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.pricing) setPointsPricing(data.pricing);
        if (data?.single_proposal?.price_twd) setSingleProposalPricing(data.single_proposal);
        if (data?.enforced !== undefined) setPointsEnforced(Boolean(data.enforced));
        if (data?.first_login_bonus) setFirstLoginBonusInfo(data.first_login_bonus);
      })
      .catch(() => {});

    let googleAuthCode = "";
    let googleAuthError = "";
    let returnTo = "";
    try {
      const currentUrl = new URL(window.location.href);
      googleAuthCode = currentUrl.searchParams.get("google_auth_code") || "";
      googleAuthError = currentUrl.searchParams.get("google_auth_error") || "";
      if (googleAuthCode || googleAuthError) {
        currentUrl.searchParams.delete("google_auth_code");
        currentUrl.searchParams.delete("google_auth_error");
        const cleaned = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`;
        window.history.replaceState({}, "", cleaned);
      }
      returnTo = window.sessionStorage.getItem("stylematch_google_return_to") || "";
      if (googleAuthCode || googleAuthError) {
        window.sessionStorage.removeItem("stylematch_google_return_to");
      }
    } catch {
      // ignore URL / sessionStorage errors
    }

    if (googleAuthError) {
      setAuthRedirectError(googleAuthError);
      setAuthModalTab("login");
      setIsAuthModalOpen(true);
      if (token) {
        refreshProfile(token);
      } else {
        setLoading(false);
      }
      return;
    }

    if (googleAuthCode) {
      (async () => {
        try {
          const res = await fetch(`${API_ORIGIN}/api/v1/auth/google/exchange`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code: googleAuthCode }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data.message || data.error || "Google 登入交換失敗，請重新登入。");
          }
          if (data.token && data.user) {
            saveSession(data.token, data.user);
            applyFirstLoginBonus(data.first_login_bonus);
            setAuthRedirectError("");
            setIsAuthModalOpen(false);
            if (returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//")) {
              try {
                const target = new URL(returnTo, window.location.origin);
                const currentRel = `${window.location.pathname}${window.location.search}${window.location.hash}`;
                const targetRel = `${target.pathname}${target.search}${target.hash}`;
                if (target.origin === window.location.origin && targetRel !== currentRel) {
                  window.history.replaceState({}, "", targetRel);
                  window.dispatchEvent(new PopStateEvent("popstate"));
                  window.dispatchEvent(new HashChangeEvent("hashchange"));
                }
              } catch {
                // ignore malformed return path
              }
            }
            await refreshPoints(data.token);
          }
        } catch (err) {
          setAuthRedirectError(err.message || "Google 登入失敗，請稍後再試。");
          setAuthModalTab("login");
          setIsAuthModalOpen(true);
        } finally {
          setLoading(false);
        }
      })();
      return;
    }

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
    applyFirstLoginBonus(res.first_login_bonus);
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
    applyFirstLoginBonus(res.first_login_bonus);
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
    applyFirstLoginBonus(res.first_login_bonus);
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
        isAdmin: Boolean(user?.is_admin),
        pointsBalance: Number(user?.points_balance ?? 0),
        pointsPricing,
        singleProposalPricing,
        pointsEnforced,
        firstLoginBonusInfo,
        expiringPoints: token && user ? expiringPoints : [],
        firstLoginBonusNotice,
        dismissFirstLoginBonusNotice,
        refreshPoints,
        isAuthModalOpen,
        authModalTab,
        pendingVerificationEmail,
        authRedirectError,
        clearAuthRedirectError: () => setAuthRedirectError(""),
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
