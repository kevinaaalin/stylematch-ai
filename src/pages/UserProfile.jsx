import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/lib/authContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  User,
  Mail,
  Lock,
  ShieldCheck,
  CheckCircle2,
  Smartphone,
  MessageSquare,
  Loader2,
  ArrowRight,
} from "lucide-react";
import { createPageUrl } from "@/utils";
import GoogleSignInButton, { GOOGLE_CLIENT_ID } from "@/components/auth/GoogleSignInButton";

export default function UserProfile() {
  const {
    user,
    isAuthenticated,
    loading: authLoading,
    openAuthModal,
    updateProfile,
    changePassword,
    bindGoogle,
    authFetch,
  } = useAuth();

  const [activeTab, setActiveTab] = useState("profile");
  const [name, setName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMessage, setProfileMessage] = useState({ type: "", text: "" });

  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState({ type: "", text: "" });

  const [identities, setIdentities] = useState([]);
  const [bindMessage, setBindMessage] = useState({ type: "", text: "" });
  const [phoneInput, setPhoneInput] = useState("");
  const [phoneOtp, setPhoneOtp] = useState("");
  const [phoneStep, setPhoneStep] = useState("idle");
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [phoneDevCode, setPhoneDevCode] = useState("");
  const [phoneMessage, setPhoneMessage] = useState({ type: "", text: "" });
  const [lineIdInput, setLineIdInput] = useState("");
  const [lineDisplayName, setLineDisplayName] = useState("");
  const [lineBusy, setLineBusy] = useState(false);
  const [lineMessage, setLineMessage] = useState({ type: "", text: "" });

  const handleSendPhoneOtp = async (e) => {
    e.preventDefault();
    setPhoneMessage({ type: "", text: "" });
    setPhoneDevCode("");
    setPhoneBusy(true);
    try {
      const res = await authFetch("/api/v1/user/bind/phone/send", {
        method: "POST",
        body: JSON.stringify({ phone: phoneInput }),
      });
      setPhoneStep("verify");
      if (res.dev_code) setPhoneDevCode(res.dev_code);
      setPhoneMessage({ type: "success", text: res.message || "驗證碼已送出" });
    } catch (err) {
      setPhoneMessage({ type: "error", text: err.message || "簡訊驗證碼發送失敗" });
    } finally {
      setPhoneBusy(false);
    }
  };

  const handleVerifyPhoneOtp = async (e) => {
    e.preventDefault();
    setPhoneMessage({ type: "", text: "" });
    setPhoneBusy(true);
    try {
      const res = await authFetch("/api/v1/user/bind/phone/verify", {
        method: "POST",
        body: JSON.stringify({ phone: phoneInput, code: phoneOtp }),
      });
      setPhoneStep("idle");
      setPhoneOtp("");
      setPhoneDevCode("");
      setPhoneMessage({ type: "success", text: res.message || "手機號碼綁定成功！" });
      await loadIdentities();
    } catch (err) {
      setPhoneMessage({ type: "error", text: err.message || "簡訊驗證碼驗證失敗" });
    } finally {
      setPhoneBusy(false);
    }
  };

  const handleBindLine = async (e) => {
    e.preventDefault();
    setLineMessage({ type: "", text: "" });
    setLineBusy(true);
    try {
      const res = await authFetch("/api/v1/user/bind/line", {
        method: "POST",
        body: JSON.stringify({ line_user_id: lineIdInput, display_name: lineDisplayName }),
      });
      setLineIdInput("");
      setLineDisplayName("");
      setLineMessage({ type: "success", text: res.message || "LINE 官方帳號連動綁定成功！" });
      await loadIdentities();
    } catch (err) {
      setLineMessage({ type: "error", text: err.message || "LINE 綁定失敗" });
    } finally {
      setLineBusy(false);
    }
  };

  const handleUnbindIdentity = async (provider) => {
    setBindMessage({ type: "", text: "" });
    try {
      const res = await authFetch(`/api/v1/user/identities/${provider}`, { method: "DELETE" });
      setBindMessage({ type: "success", text: res.message || `已解除 ${provider} 綁定` });
      await loadIdentities();
    } catch (err) {
      setBindMessage({ type: "error", text: err.message || "解除綁定失敗" });
    }
  };

  const handleGoogleBind = async (credential) => {
    setBindMessage({ type: "", text: "" });
    try {
      const res = await bindGoogle(credential);
      setBindMessage({ type: "success", text: res.message || "Google 帳號綁定成功！" });
      await loadIdentities();
    } catch (err) {
      setBindMessage({ type: "error", text: err.message || "Google 綁定失敗，請稍後再試。" });
    }
  };

  useEffect(() => {
    if (user) {
      setName(user.name || "");
      setAvatarUrl(user.avatar_url || "");
      loadIdentities();
    }
  }, [user]);

  const loadIdentities = async () => {
    try {
      const data = await authFetch("/api/v1/user/profile");
      if (data.identities) {
        setIdentities(data.identities);
      }
    } catch {
      // ignore
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-[60vh] w-full flex items-center justify-center bg-stone-50">
        <Loader2 className="h-8 w-8 animate-spin text-stone-500" />
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <div className="min-h-[65vh] w-full flex flex-col items-center justify-center bg-stone-50 px-4 select-none">
        <div className="max-w-md w-full rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-amber-800">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-stone-900">請先登入會員帳號</h1>
          <p className="mt-1.5 text-xs sm:text-sm text-stone-600">
            登入後即可維護個人資料、管理密碼與檢視多元身分綁定狀態。
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <Button onClick={() => openAuthModal("login")} className="bg-stone-900 hover:bg-stone-800 text-white text-xs">
              立即登入
            </Button>
            <Button variant="outline" onClick={() => openAuthModal("register")} className="text-xs">
              註冊新帳號
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const isGoogleBound = identities.some((i) => i.provider === "google");

  const handleProfileSubmit = async (e) => {
    e.preventDefault();
    setProfileSaving(true);
    setProfileMessage({ type: "", text: "" });
    try {
      await updateProfile({ name, avatar_url: avatarUrl });
      setProfileMessage({ type: "success", text: "個人基本資料已成功更新！" });
    } catch (err) {
      setProfileMessage({ type: "error", text: err.message || "更新失敗，請稍後再試。" });
    } finally {
      setProfileSaving(false);
    }
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setPasswordMessage({ type: "error", text: "兩次輸入的新密碼不一致。" });
      return;
    }
    if (newPassword.length < 8) {
      setPasswordMessage({ type: "error", text: "新密碼長度至少需 8 個字元。" });
      return;
    }
    setPasswordSaving(true);
    setPasswordMessage({ type: "", text: "" });
    try {
      await changePassword(oldPassword, newPassword);
      setPasswordMessage({ type: "success", text: "密碼變更成功！安全連線已更新。" });
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setPasswordMessage({ type: "error", text: err.message || "變更密碼失敗，請確認原密碼是否正確。" });
    } finally {
      setPasswordSaving(false);
    }
  };

  const tabs = [
    { id: "profile", label: "基本個人資料", icon: User },
    { id: "password", label: "密碼安全維護", icon: Lock },
    { id: "identities", label: "多元身分綁定", icon: ShieldCheck },
  ];

  return (
    <div className="min-h-[calc(100vh-4rem)] w-full flex flex-col justify-between bg-stone-50 select-none">
      {/* Sub-Header */}
      <header className="shrink-0 bg-white border-b border-stone-200 px-3 sm:px-6 py-3">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md bg-stone-900 px-2.5 py-1 text-[11px] font-semibold text-white">
              <User className="h-3 w-3 text-amber-400" /> 會員個人空間
            </span>
            <h1 className="text-sm sm:text-base font-bold text-stone-900">個人資料與帳號設定</h1>
          </div>
          <div className="flex items-center gap-1.5">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                    active ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Stage */}
      <div className="flex-1 w-full max-w-5xl mx-auto px-3 sm:px-6 py-6 flex flex-col justify-center">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
          {/* Left: Compact User Summary (Desktop column) */}
          <div className="hidden md:flex rounded-xl border border-stone-200 bg-white p-4 shadow-sm flex-col justify-between">
            <div className="flex md:flex-col items-center gap-3 md:text-center">
              <div className="flex h-12 w-12 md:h-16 md:w-16 shrink-0 items-center justify-center rounded-full bg-amber-500 text-lg md:text-xl font-bold text-white uppercase">
                {user.name ? user.name.slice(0, 1) : user.email.slice(0, 1)}
              </div>
              <div className="min-w-0">
                <p className="text-sm sm:text-base font-bold text-stone-900 truncate">{user.name || "StyleMatch 會員"}</p>
                <p className="text-xs text-stone-500 truncate">{user.email}</p>
              </div>
            </div>

            <div className="mt-3 pt-3 border-t border-stone-100 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-stone-500">方案級別</span>
                <Badge variant="outline" className="uppercase font-semibold text-stone-800 bg-stone-100 text-[10px]">
                  {user.tier || "FREE"}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-stone-500">信箱認證</span>
                {user.email_verified ? (
                  <span className="flex items-center gap-1 font-medium text-emerald-600">
                    <CheckCircle2 className="h-3.5 w-3.5" /> 已驗證
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => openAuthModal("verify")}
                    className="text-amber-700 hover:underline font-medium"
                  >
                    立即驗證
                  </button>
                )}
              </div>
              <div className="hidden md:flex items-center justify-between">
                <span className="text-stone-500">加入時間</span>
                <span className="text-stone-600">{new Date(user.created_at).toLocaleDateString()}</span>
              </div>
            </div>

            <div className="mt-3 pt-2 border-t border-stone-100">
              <Link to={createPageUrl("MyProjects")}>
                <Button variant="outline" size="sm" className="w-full h-8 text-xs">
                  前往我的專案庫 <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                </Button>
              </Link>
            </div>
          </div>

          {/* Right: Active Setting Panel */}
          <div className="md:col-span-2 rounded-xl border border-stone-200 bg-white p-4 sm:p-5 shadow-sm flex flex-col justify-between">
            {activeTab === "profile" && (
              <form onSubmit={handleProfileSubmit} className="space-y-3">
                <div>
                  <h2 className="text-sm sm:text-base font-bold text-stone-900 flex items-center gap-1.5">
                    <User className="h-4 w-4 text-amber-600" /> 基本個人資料
                  </h2>
                  <p className="text-xs text-stone-500">修改您的顯示名稱與自訂頭像網址</p>
                </div>

                {profileMessage.text && (
                  <Alert
                    className={`py-1.5 text-xs ${
                      profileMessage.type === "success"
                        ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                        : "bg-rose-50 border-rose-200 text-rose-800"
                    }`}
                  >
                    <AlertDescription>{profileMessage.text}</AlertDescription>
                  </Alert>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="profile-name" className="text-xs font-semibold text-stone-700">
                      姓名 / 暱稱
                    </Label>
                    <Input
                      id="profile-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="請輸入姓名"
                      className="h-8 text-xs"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="profile-email" className="text-xs font-semibold text-stone-700">
                      主要電子信箱 (SSOT)
                    </Label>
                    <Input
                      id="profile-email"
                      type="email"
                      value={user.email}
                      disabled
                      className="h-8 text-xs bg-stone-100 text-stone-500"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="profile-avatar" className="text-xs font-semibold text-stone-700">
                    自訂頭像 URL (選填)
                  </Label>
                  <Input
                    id="profile-avatar"
                    type="url"
                    value={avatarUrl}
                    onChange={(e) => setAvatarUrl(e.target.value)}
                    placeholder="https://example.com/avatar.png"
                    className="h-8 text-xs"
                  />
                </div>

                <div className="flex justify-end pt-2">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={profileSaving}
                    className="h-8 bg-stone-900 hover:bg-stone-800 text-white text-xs"
                  >
                    {profileSaving ? "儲存中..." : "儲存個資變更"}
                  </Button>
                </div>
              </form>
            )}

            {activeTab === "password" && (
              <form onSubmit={handlePasswordSubmit} className="space-y-3">
                <div>
                  <h2 className="text-sm sm:text-base font-bold text-stone-900 flex items-center gap-1.5">
                    <Lock className="h-4 w-4 text-amber-600" /> 密碼安全維護
                  </h2>
                  <p className="text-xs text-stone-500">
                    變更密碼後，其他裝置需重新登入。如需刪除帳號，請以註冊信箱來信
                    <a href="mailto:service@stylematchai.com?subject=%E7%94%B3%E8%AB%8B%E5%88%AA%E9%99%A4%20StyleMatch%20AI%20%E5%B8%B3%E8%99%9F" className="mx-0.5 text-amber-700 hover:underline">service@stylematchai.com</a>
                    （<a href="#/Privacy" className="text-amber-700 hover:underline">隱私權政策</a>）。
                  </p>
                </div>

                {passwordMessage.text && (
                  <Alert
                    className={`py-1.5 text-xs ${
                      passwordMessage.type === "success"
                        ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                        : "bg-rose-50 border-rose-200 text-rose-800"
                    }`}
                  >
                    <AlertDescription>{passwordMessage.text}</AlertDescription>
                  </Alert>
                )}

                <div className="space-y-1">
                  <Label htmlFor="old-password" className="text-xs font-semibold text-stone-700">
                    目前密碼
                  </Label>
                  <Input
                    id="old-password"
                    type="password"
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                    placeholder="••••••••"
                    className="h-8 text-xs"
                    required
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="new-password" className="text-xs font-semibold text-stone-700">
                      新密碼 (至少 8 碼)
                    </Label>
                    <Input
                      id="new-password"
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="••••••••"
                      className="h-8 text-xs"
                      required
                      minLength={8}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="confirm-password" className="text-xs font-semibold text-stone-700">
                      確認新密碼
                    </Label>
                    <Input
                      id="confirm-password"
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="••••••••"
                      className="h-8 text-xs"
                      required
                      minLength={8}
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={passwordSaving}
                    className="h-8 bg-stone-900 hover:bg-stone-800 text-white text-xs"
                  >
                    {passwordSaving ? "更新中..." : "變更登入密碼"}
                  </Button>
                </div>
              </form>
            )}

            {activeTab === "identities" && (
              <div className="space-y-2.5">
                <div>
                  <h2 className="text-sm sm:text-base font-bold text-stone-900 flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-amber-600" /> 多元身分綁定中心
                  </h2>
                  <p className="text-xs text-stone-500">所有綁定身分統一對應至您的個人隔離空間</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="flex items-center justify-between p-2.5 rounded-lg border border-stone-200 bg-stone-50">
                    <div className="flex items-center gap-2 min-w-0">
                      <Mail className="h-4 w-4 text-stone-700 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-stone-900">信箱密碼登入</p>
                        <p className="text-[10px] text-stone-500 truncate">{user.email}</p>
                      </div>
                    </div>
                    <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] shrink-0">
                      已啟用
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between p-2.5 rounded-lg border border-stone-200 bg-stone-50">
                    <div className="flex items-center gap-2 min-w-0">
                      <ShieldCheck className="h-4 w-4 text-amber-600 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-stone-900">Google OAuth</p>
                        <p className="text-[10px] text-stone-500 truncate">
                          {bindMessage.text
                            ? bindMessage.text
                            : isGoogleBound ? "已連結 Google" : GOOGLE_CLIENT_ID ? "可連結 Google 帳號" : "Google 綁定即將開放"}
                        </p>
                      </div>
                    </div>
                    {isGoogleBound ? (
                      <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] shrink-0">
                        已綁定
                      </Badge>
                    ) : (
                      <GoogleSignInButton
                        compact
                        text="continue_with"
                        comingSoonLabel="即將開放"
                        onCredential={handleGoogleBind}
                        onError={(err) => setBindMessage({ type: "error", text: err.message })}
                      />
                    )}
                  </div>

                  {(() => {
                    const phoneIdent = identities.find((i) => i.provider === "phone");
                    const lineIdent = identities.find((i) => i.provider === "line");
                    const canUnbind = identities.length > 1;
                    return (
                      <>
                        <div className="p-3 rounded-lg border border-stone-200 bg-stone-50 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <Smartphone className="h-4 w-4 text-amber-600 shrink-0" />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-stone-900">手機簡訊 OTP</p>
                                <p className="text-[10px] text-stone-500 truncate">
                                  {phoneIdent ? `已綁定：${phoneIdent.provider_uid}` : "輸入手機號碼接收 6 位數 OTP 驗證碼"}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {phoneIdent ? (
                                <>
                                  <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]">已綁定</Badge>
                                  {canUnbind && (
                                    <Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-[10px] text-rose-600" onClick={() => handleUnbindIdentity("phone")}>
                                      解除
                                    </Button>
                                  )}
                                </>
                              ) : (
                                <Badge variant="outline" className="text-[10px] bg-white">可立即綁定</Badge>
                              )}
                            </div>
                          </div>
                          {!phoneIdent && (
                            <form onSubmit={phoneStep === "verify" ? handleVerifyPhoneOtp : handleSendPhoneOtp} className="flex flex-wrap items-center gap-2">
                              <Input
                                type="tel"
                                value={phoneInput}
                                onChange={(e) => setPhoneInput(e.target.value)}
                                placeholder="例如 0912345678"
                                disabled={phoneBusy || phoneStep === "verify"}
                                className="h-8 text-xs flex-1 min-w-[140px] bg-white"
                              />
                              {phoneStep === "verify" && (
                                <Input
                                  type="text"
                                  value={phoneOtp}
                                  onChange={(e) => setPhoneOtp(e.target.value)}
                                  placeholder="6 位數驗證碼"
                                  disabled={phoneBusy}
                                  className="h-8 text-xs w-28 bg-white"
                                />
                              )}
                              <Button type="submit" size="sm" disabled={phoneBusy} className="h-8 text-xs bg-stone-900 text-white hover:bg-stone-800">
                                {phoneBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : phoneStep === "verify" ? "驗證綁定" : "寄送 OTP"}
                              </Button>
                              {phoneStep === "verify" && (
                                <Button type="button" size="sm" variant="ghost" className="h-8 text-xs" onClick={() => { setPhoneStep("idle"); setPhoneOtp(""); }}>
                                  重新輸入
                                </Button>
                              )}
                            </form>
                          )}
                          {phoneDevCode && (
                            <p className="text-[11px] rounded bg-amber-50 border border-amber-200 px-2 py-1 text-amber-800">
                              測試模式驗證碼：<strong>{phoneDevCode}</strong>（未設定電信商簡訊閘道時自動顯示）
                            </p>
                          )}
                          {phoneMessage.text && (
                            <p className={`text-[11px] ${phoneMessage.type === "error" ? "text-rose-600" : "text-emerald-700"}`}>{phoneMessage.text}</p>
                          )}
                        </div>

                        <div className="p-3 rounded-lg border border-stone-200 bg-stone-50 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <MessageSquare className="h-4 w-4 text-emerald-600 shrink-0" />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-stone-900">LINE 官方連動</p>
                                <p className="text-[10px] text-stone-500 truncate">
                                  {lineIdent ? `已連結：${lineIdent.provider_uid}` : "綁定您的 LINE 識別碼以接收專案通知"}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {lineIdent ? (
                                <>
                                  <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]">已綁定</Badge>
                                  {canUnbind && (
                                    <Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-[10px] text-rose-600" onClick={() => handleUnbindIdentity("line")}>
                                      解除
                                    </Button>
                                  )}
                                </>
                              ) : (
                                <Badge variant="outline" className="text-[10px] bg-white">可立即連動</Badge>
                              )}
                            </div>
                          </div>
                          {!lineIdent && (
                            <form onSubmit={handleBindLine} className="flex flex-wrap items-center gap-2">
                              <Input
                                type="text"
                                value={lineIdInput}
                                onChange={(e) => setLineIdInput(e.target.value)}
                                placeholder="輸入 LINE ID / User ID"
                                disabled={lineBusy}
                                className="h-8 text-xs flex-1 min-w-[140px] bg-white"
                              />
                              <Input
                                type="text"
                                value={lineDisplayName}
                                onChange={(e) => setLineDisplayName(e.target.value)}
                                placeholder="顯示名稱（選填）"
                                disabled={lineBusy}
                                className="h-8 text-xs w-32 bg-white"
                              />
                              <Button type="submit" size="sm" disabled={lineBusy} className="h-8 text-xs bg-emerald-700 text-white hover:bg-emerald-800">
                                {lineBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : "綁定 LINE"}
                              </Button>
                            </form>
                          )}
                          {lineMessage.text && (
                            <p className={`text-[11px] ${lineMessage.type === "error" ? "text-rose-600" : "text-emerald-700"}`}>{lineMessage.text}</p>
                          )}
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Footer */}
      <footer className="shrink-0 bg-white border-t border-stone-200 px-3 sm:px-6 py-2">
        <div className="max-w-5xl mx-auto flex items-center justify-between text-[11px] text-stone-500">
          <span>帳號主體 ID：{user.user_id?.slice(0, 16)}...</span>
          <Link to={createPageUrl("MyProjects")} className="text-amber-700 hover:underline font-medium">
            返回我的專案控台
          </Link>
        </div>
      </footer>
    </div>
  );
}
