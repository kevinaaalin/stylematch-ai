import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchAdminConsoleData,
  fetchGrantExpiries,
  fetchIpAudit,
  fetchUsageCosts,
  submitMemberTopup,
  updateMemberRole,
} from "../../api/adminPointsApi.js";

const INITIAL_SUMMARY = {
  total_members: 0,
  admin_count: 0,
  total_balance: 0,
  total_topped_up: 0,
  total_spent: 0,
};

/** Determine whether the current admin user's own wallet should be refreshed after a top-up/adjustment. */
export function shouldSyncSelfWallet(user, { userId = "", email = "" } = {}) {
  if (!userId && !email) return true;
  if (userId && user?.user_id && userId === user.user_id) return true;
  if (email && user?.email && email.toLowerCase() === user.email.toLowerCase()) return true;
  return false;
}

/** Build the next console draft state when jumping from IP audit to manual bonus supplement. */
export function buildManualSupplementDraft(member) {
  return {
    activeTab: "members",
    adjustTarget: member || null,
    adjustAmount: "100",
    adjustNote: "管理員人工審核補發年底測試點數",
    emailInput: member?.email || "",
  };
}

/** Execute quick email top-up validation, API submission, console reload, and self-wallet sync. */
export async function executeQuickEmailTopup({
  email = "",
  amount,
  note = "",
  loadConsoleData = async () => {},
  syncSelfWallet = async () => {},
}) {
  const trimmedEmail = String(email || "").trim();
  const parsedAmount = Number(amount);
  if (!trimmedEmail) {
    return { ok: false, notice: { type: "error", text: "請輸入會員 Email。" } };
  }
  if (!Number.isInteger(parsedAmount) || parsedAmount === 0) {
    return { ok: false, notice: { type: "error", text: "點數異動值必須為非零整數。" } };
  }
  const res = await submitMemberTopup({
    email: trimmedEmail,
    amount: parsedAmount,
    note: String(note || "").trim(),
  });
  await Promise.all([loadConsoleData(), syncSelfWallet(res?.user_id || "", res?.email || trimmedEmail)]);
  return {
    ok: true,
    response: res,
    notice: {
      type: "success",
      text: `已成功為 ${res.email} ${parsedAmount > 0 ? `儲值 +${parsedAmount}` : `調整 ${parsedAmount}`} 點（目前餘額：${res.wallet?.balance ?? 0} 點）。`,
    },
  };
}

/** Execute member ID top-up/adjustment, console reload, and conditional self-wallet sync. */
export async function executeMemberIdTopup({
  member,
  amount,
  note,
  successText,
  loadConsoleData = async () => {},
  syncSelfWallet = async () => {},
}) {
  const res = await submitMemberTopup({
    userId: member.user_id,
    amount,
    note,
  });
  await Promise.all([loadConsoleData(), syncSelfWallet(member.user_id, member.email)]);
  return {
    ok: true,
    response: res,
    notice: {
      type: "success",
      text: successText(res),
    },
  };
}

/**
 * Consolidated state and async mutation hook for AdminPoints tabs, top-up/adjust forms, and self-wallet sync.
 */
export function useAdminPointsConsole({
  user = null,
  isAuthenticated = false,
  isAdmin = false,
  refreshPoints = null,
  refreshUser = null,
} = {}) {
  const adjustPanelRef = useRef(null);
  const [activeTab, setActiveTab] = useState("members");

  const [summary, setSummary] = useState(INITIAL_SUMMARY);
  const [members, setMembers] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [txTypeFilter, setTxTypeFilter] = useState("");
  const [loadingData, setLoadingData] = useState(false);
  const [actionBusyId, setActionBusyId] = useState("");
  const [notice, setNotice] = useState({ type: "", text: "" });

  const [usageCosts, setUsageCosts] = useState(null);
  const [costsLoading, setCostsLoading] = useState(false);
  const [costsError, setCostsError] = useState("");

  const [ipAudit, setIpAudit] = useState(null);
  const [ipAuditLoading, setIpAuditLoading] = useState(false);
  const [ipAuditError, setIpAuditError] = useState("");

  const [grantExpiries, setGrantExpiries] = useState([]);
  const [grantExpiriesError, setGrantExpiriesError] = useState("");

  const [emailInput, setEmailInput] = useState("");
  const [emailAmount, setEmailAmount] = useState("100");
  const [emailNote, setEmailNote] = useState("公會委員測試點數");
  const [emailBusy, setEmailBusy] = useState(false);

  const [adjustTarget, setAdjustTarget] = useState(null);
  const [adjustAmount, setAdjustAmount] = useState("100");
  const [adjustNote, setAdjustNote] = useState("公會委員測試點數");
  const [adjustBusy, setAdjustBusy] = useState(false);

  const searchQueryRef = useRef(searchQuery);
  searchQueryRef.current = searchQuery;
  const txTypeFilterRef = useRef(txTypeFilter);
  txTypeFilterRef.current = txTypeFilter;

  const syncSelfWallet = useCallback(
    (userId = "", email = "") => {
      const fn = typeof refreshPoints === "function" ? refreshPoints : refreshUser;
      if (typeof fn !== "function") return Promise.resolve();
      return shouldSyncSelfWallet(user, { userId, email }) ? fn() : Promise.resolve();
    },
    [refreshPoints, refreshUser, user],
  );

  const loadConsoleData = useCallback(
    async (q = searchQueryRef.current, txType = txTypeFilterRef.current) => {
      if (!isAuthenticated || !isAdmin) return;
      setLoadingData(true);
      try {
        const data = await fetchAdminConsoleData({ q, txType, txLimit: 120 });
        setSummary(data.summary || INITIAL_SUMMARY);
        setMembers(Array.isArray(data.members) ? data.members : []);
        setTransactions(Array.isArray(data.transactions) ? data.transactions : []);
      } catch (err) {
        setNotice({ type: "error", text: err?.message || "載入點數管理資料失敗" });
      } finally {
        setLoadingData(false);
      }
    },
    [isAuthenticated, isAdmin],
  );

  const loadUsageCosts = useCallback(async () => {
    if (!isAuthenticated || !isAdmin) return;
    setCostsLoading(true);
    setCostsError("");
    try {
      const data = await fetchUsageCosts({ limit: 100 });
      setUsageCosts(data);
    } catch (err) {
      setCostsError(err?.message || "載入 Token 與運算成本報表失敗");
    } finally {
      setCostsLoading(false);
    }
  }, [isAuthenticated, isAdmin]);

  const loadIpAudit = useCallback(async () => {
    if (!isAuthenticated || !isAdmin) return;
    setIpAuditLoading(true);
    setIpAuditError("");
    try {
      const data = await fetchIpAudit({ limit: 100 });
      setIpAudit(data);
    } catch (err) {
      setIpAuditError(err?.message || "載入 IP 多帳號控管與稽核資料失敗");
    } finally {
      setIpAuditLoading(false);
    }
  }, [isAuthenticated, isAdmin]);

  const loadGrantExpiries = useCallback(async () => {
    if (!isAuthenticated || !isAdmin) return;
    setGrantExpiriesError("");
    try {
      const data = await fetchGrantExpiries();
      setGrantExpiries(Array.isArray(data?.expiries) ? data.expiries : []);
    } catch (err) {
      setGrantExpiriesError(err?.message || "載入贈點到期設定失敗");
    }
  }, [isAuthenticated, isAdmin]);

  const openManualBonusAdjust = useCallback((member) => {
    const draft = buildManualSupplementDraft(member);
    setActiveTab(draft.activeTab);
    setAdjustTarget(draft.adjustTarget);
    setAdjustAmount(draft.adjustAmount);
    setAdjustNote(draft.adjustNote);
    if (draft.emailInput) {
      setEmailInput(draft.emailInput);
    }
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        adjustPanelRef.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      }, 60);
    }
  }, []);

  const openCustomAdjust = useCallback((member) => {
    setAdjustTarget(member);
    setAdjustAmount("100");
    setAdjustNote("公會委員測試點數");
  }, []);

  const closeAdjustPanel = useCallback(() => {
    setAdjustTarget(null);
  }, []);

  const handleRefreshActive = useCallback(() => {
    if (activeTab === "costs") loadUsageCosts();
    else if (activeTab === "ip-audit") loadIpAudit();
    else loadConsoleData();
  }, [activeTab, loadConsoleData, loadIpAudit, loadUsageCosts]);

  useEffect(() => {
    if (isAuthenticated && isAdmin) {
      loadConsoleData(searchQueryRef.current, txTypeFilter);
      loadGrantExpiries();
    }
  }, [isAuthenticated, isAdmin, txTypeFilter, loadConsoleData, loadGrantExpiries]);

  useEffect(() => {
    if (!isAuthenticated || !isAdmin) return;
    if (activeTab === "costs" && !usageCosts && !costsLoading) loadUsageCosts();
    else if (activeTab === "ip-audit" && !ipAudit && !ipAuditLoading) loadIpAudit();
  }, [activeTab, isAuthenticated, isAdmin, usageCosts, costsLoading, ipAudit, ipAuditLoading, loadUsageCosts, loadIpAudit]);

  const handleSearchSubmit = useCallback(
    (e) => {
      e?.preventDefault?.();
      loadConsoleData(searchQueryRef.current, txTypeFilterRef.current);
    },
    [loadConsoleData],
  );

  const handleQuickEmailTopup = useCallback(
    async (e) => {
      e?.preventDefault?.();
      setNotice({ type: "", text: "" });
      setEmailBusy(true);
      try {
        const result = await executeQuickEmailTopup({
          email: emailInput,
          amount: emailAmount,
          note: emailNote,
          loadConsoleData,
          syncSelfWallet,
        });
        setNotice(result.notice);
        if (result.ok) setEmailInput("");
      } catch (err) {
        setNotice({ type: "error", text: err?.message || "Email 儲值失敗" });
      } finally {
        setEmailBusy(false);
      }
    },
    [emailAmount, emailInput, emailNote, loadConsoleData, syncSelfWallet],
  );

  const handleQuickMemberTopup = useCallback(
    async (member, amount) => {
      setNotice({ type: "", text: "" });
      setActionBusyId(`${member.user_id}:${amount}`);
      try {
        const result = await executeMemberIdTopup({
          member,
          amount,
          note: `管理員快速儲值 (+${amount} 點)`,
          successText: (res) => `已為 ${member.email} 儲值 +${amount} 點，最新餘額 ${res.wallet?.balance ?? 0} 點。`,
          loadConsoleData,
          syncSelfWallet,
        });
        setNotice(result.notice);
      } catch (err) {
        setNotice({ type: "error", text: err?.message || "快速儲值失敗" });
      } finally {
        setActionBusyId("");
      }
    },
    [loadConsoleData, syncSelfWallet],
  );

  const handleCustomAdjustSubmit = useCallback(
    async (e) => {
      e?.preventDefault?.();
      if (!adjustTarget) return;
      setNotice({ type: "", text: "" });
      const parsedAmount = Number(adjustAmount);
      if (!Number.isInteger(parsedAmount) || parsedAmount === 0) {
        setNotice({ type: "error", text: "點數調整數值必須為非零整數。" });
        return;
      }
      setAdjustBusy(true);
      try {
        const result = await executeMemberIdTopup({
          member: adjustTarget,
          amount: parsedAmount,
          note: adjustNote.trim() || (parsedAmount > 0 ? "管理員手動儲值" : "管理員手動扣除調整"),
          successText: (res) =>
            `已更新 ${adjustTarget.email} 點數 ${parsedAmount > 0 ? `+${parsedAmount}` : parsedAmount} 點，最新餘額 ${res.wallet?.balance ?? 0} 點。`,
          loadConsoleData,
          syncSelfWallet,
        });
        setNotice(result.notice);
        setAdjustTarget(null);
      } catch (err) {
        setNotice({ type: "error", text: err?.message || "點數調整失敗" });
      } finally {
        setAdjustBusy(false);
      }
    },
    [adjustAmount, adjustNote, adjustTarget, loadConsoleData, syncSelfWallet],
  );

  const handleRoleUpdate = useCallback(
    async (member, patch) => {
      setNotice({ type: "", text: "" });
      setActionBusyId(`role:${member.user_id}`);
      try {
        await updateMemberRole(member.user_id, patch);
        setNotice({ type: "success", text: `已更新 ${member.email} 的角色／方案設定。` });
        await loadConsoleData();
      } catch (err) {
        setNotice({ type: "error", text: err?.message || "更新會員權限失敗" });
      } finally {
        setActionBusyId("");
      }
    },
    [loadConsoleData],
  );

  return {
    activeTab,
    setActiveTab,
    summary,
    members,
    transactions,
    searchQuery,
    setSearchQuery,
    txTypeFilter,
    setTxTypeFilter,
    loadingData,
    actionBusyId,
    notice,
    setNotice,
    usageCosts,
    costsLoading,
    costsError,
    ipAudit,
    ipAuditLoading,
    ipAuditError,
    grantExpiries,
    grantExpiriesError,
    emailInput,
    setEmailInput,
    emailAmount,
    setEmailAmount,
    emailNote,
    setEmailNote,
    emailBusy,
    adjustTarget,
    adjustAmount,
    setAdjustAmount,
    adjustNote,
    setAdjustNote,
    adjustBusy,
    adjustPanelRef,
    isRefreshing: loadingData || costsLoading || ipAuditLoading,
    loadConsoleData,
    loadUsageCosts,
    loadIpAudit,
    loadGrantExpiries,
    openManualBonusAdjust,
    openCustomAdjust,
    closeAdjustPanel,
    handleRefreshActive,
    handleSearchSubmit,
    handleQuickEmailTopup,
    handleQuickMemberTopup,
    handleCustomAdjustSubmit,
    handleRoleUpdate,
  };
}
