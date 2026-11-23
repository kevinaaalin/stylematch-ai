import React, { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useAuth } from "@/lib/authContext";
import GoogleSignInButton from "@/components/auth/GoogleSignInButton";
import { CheckCircle2, AlertCircle, Loader2, Mail, Lock, User, Sparkles } from "lucide-react";

export default function AuthModal() {
  const {
    isAuthModalOpen,
    closeAuthModal,
    authModalTab,
    setAuthModalTab,
    login,
    register,
    verifyEmail,
    resendCode,
    loginWithGoogle,
    requestPasswordReset,
    resetPassword,
    pendingVerificationEmail,
    authRedirectError,
    clearAuthRedirectError,
    user,
  } = useAuth();

  // Login form state
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  // Register form state
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");

  // Password reset state
  const [resetEmail, setResetEmail] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [resetCodeSent, setResetCodeSent] = useState(false);

  // Verification state
  const [verifyCode, setVerifyCode] = useState("");
  const [countdown, setCountdown] = useState(0);

  // Status
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  useEffect(() => {
    setError("");
    setSuccessMsg("");
    if (!isAuthModalOpen) {
      clearAuthRedirectError?.();
    }
  }, [authModalTab, isAuthModalOpen]);

  const displayError = error || authRedirectError;

  const handleGoogleCredential = async (credential) => {
    setError("");
    clearAuthRedirectError?.();
    setLoading(true);
    try {
      await loginWithGoogle(credential);
    } catch (err) {
      setError(err.message || "Google 登入失敗，請稍後再試。");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let timer;
    if (countdown > 0) {
      timer = setTimeout(() => setCountdown(countdown - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [countdown]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError("");
    clearAuthRedirectError?.();
    setLoading(true);
    try {
      await login(loginEmail, loginPassword);
    } catch (err) {
      setError(err.message || "登入失敗，請確認帳號與密碼。");
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await register(regEmail, regPassword, regName);
      if (res.dev_code) setVerifyCode(res.dev_code);
      if (res.email_sent === false && !res.dev_code) {
        setError("註冊成功，但驗證信暫時無法寄出，請稍後點選「重新寄送」。");
      } else {
        setSuccessMsg("註冊成功！驗證信已寄出，請查收並輸入 6 位數驗證碼。");
      }
      setCountdown(60);
    } catch (err) {
      setError(err.message || "註冊失敗，請重試。");
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await verifyEmail(verifyCode);
      setSuccessMsg("電子信箱驗證成功！即將為您導向...");
      setTimeout(() => {
        closeAuthModal();
      }, 1200);
    } catch (err) {
      setError(err.message || "驗證碼錯誤或已過期。");
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (countdown > 0) return;
    setError("");
    try {
      const res = await resendCode();
      if (res.dev_code) setVerifyCode(res.dev_code);
      setSuccessMsg("驗證碼已重新寄發至您的信箱！");
      setCountdown(60);
    } catch (err) {
      setError(err.message || "重新寄送失敗，請稍後再試。");
    }
  };

  const handleRequestReset = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await requestPasswordReset(resetEmail);
      if (res.dev_code) setResetCode(res.dev_code);
      setResetCodeSent(true);
      setSuccessMsg(res.message || "若此信箱已註冊，重設密碼驗證碼已寄出。");
      setCountdown(60);
    } catch (err) {
      setError(err.message || "無法寄送重設驗證碼，請稍後再試。");
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await resetPassword(resetEmail, resetCode, resetNewPassword);
      setLoginEmail(resetEmail);
      setLoginPassword("");
      setResetCode("");
      setResetNewPassword("");
      setResetCodeSent(false);
      setAuthModalTab("login");
      setTimeout(() => setSuccessMsg(res.message || "密碼已重設，請以新密碼登入。"), 0);
    } catch (err) {
      setError(err.message || "重設密碼失敗，請確認驗證碼。");
    } finally {
      setLoading(false);
    }
  };

  const effectiveEmail = pendingVerificationEmail || user?.email || regEmail || loginEmail;

  return (
    <Dialog open={isAuthModalOpen} onOpenChange={(open) => !open && closeAuthModal()}>
      <DialogContent className="sm:max-w-[440px] bg-white text-stone-900 border-stone-200 shadow-xl">
        <DialogHeader className="text-center">
          <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-amber-100 text-amber-800">
            <Sparkles className="h-5 w-5" />
          </div>
          <DialogTitle className="text-xl font-bold text-stone-900">
            {authModalTab === "verify" ? "驗證電子信箱" : authModalTab === "reset" ? "重設密碼" : "StyleMatch AI 會員中心"}
          </DialogTitle>
          <DialogDescription className="text-xs text-stone-500">
            {authModalTab === "verify"
              ? `請先驗證 Email 才能使用付費與正式專案功能。驗證碼已寄發至 ${effectiveEmail}，未收到可點「重新寄送驗證碼」。`
              : authModalTab === "reset"
              ? "輸入註冊信箱索取驗證碼，再設定新密碼"
              : "登入以管理您的個人空間、設計提案、AI 彩現圖檔與雲端專案"}
          </DialogDescription>
        </DialogHeader>

        {displayError && (
          <Alert variant="destructive" className="py-2 text-xs">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{displayError}</AlertDescription>
          </Alert>
        )}

        {successMsg && (
          <Alert className="py-2 text-xs bg-emerald-50 border-emerald-200 text-emerald-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <AlertDescription>{successMsg}</AlertDescription>
          </Alert>
        )}

        <Tabs value={authModalTab} onValueChange={setAuthModalTab} className="w-full">
          {!["verify", "reset"].includes(authModalTab) && (
            <TabsList className="grid w-full grid-cols-2 bg-stone-100">
              <TabsTrigger value="login" className="data-[state=active]:bg-white">登入</TabsTrigger>
              <TabsTrigger value="register" className="data-[state=active]:bg-white">註冊會員</TabsTrigger>
            </TabsList>
          )}

          {/* 登入分頁 */}
          <TabsContent value="login">
            <form onSubmit={handleLogin} className="space-y-4 pt-2">
              <div className="space-y-1">
                <Label htmlFor="login-email" className="text-xs font-semibold text-stone-700">電子信箱</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
                  <Input
                    id="login-email"
                    type="email"
                    placeholder="name@example.com"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    required
                    className="pl-9"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <Label htmlFor="login-password" className="text-xs font-semibold text-stone-700">密碼</Label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetEmail(loginEmail);
                      setAuthModalTab("reset");
                    }}
                    className="text-xs font-semibold text-amber-700 hover:underline"
                  >
                    忘記密碼？
                  </button>
                </div>
                <div className="relative">
                  <Lock className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
                  <Input
                    id="login-password"
                    type="password"
                    placeholder="••••••••"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    required
                    className="pl-9"
                  />
                </div>
              </div>

              <Button type="submit" disabled={loading} className="w-full bg-stone-900 hover:bg-stone-800 text-white">
                {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />登入中...</> : "會員登入"}
              </Button>
            </form>

            <div className="space-y-4">
              <div className="relative my-4">
                <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-stone-200" /></div>
                <div className="relative flex justify-center text-xs uppercase"><span className="bg-white px-2 text-stone-400">或使用其他方式</span></div>
              </div>

              <GoogleSignInButton
                uxMode="redirect"
                onCredential={handleGoogleCredential}
                onError={(err) => setError(err.message)}
                comingSoonLabel="Google 登入即將開放"
              />

              <p className="text-center text-[11px] text-stone-500">
                登入即表示同意<a href="#/Terms" onClick={closeAuthModal} className="mx-0.5 text-amber-700 hover:underline">服務條款</a>與<a href="#/Privacy" onClick={closeAuthModal} className="mx-0.5 text-amber-700 hover:underline">隱私權政策</a>
              </p>
            </div>
          </TabsContent>

          {/* 註冊分頁 */}
          <TabsContent value="register">
            <form onSubmit={handleRegister} className="space-y-4 pt-2">
              <div className="space-y-1">
                <Label htmlFor="reg-name" className="text-xs font-semibold text-stone-700">姓名 / 暱稱</Label>
                <div className="relative">
                  <User className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
                  <Input
                    id="reg-name"
                    type="text"
                    placeholder="陳小明"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    required
                    className="pl-9"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="reg-email" className="text-xs font-semibold text-stone-700">電子信箱</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
                  <Input
                    id="reg-email"
                    type="email"
                    placeholder="name@example.com"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    required
                    className="pl-9"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="reg-password" className="text-xs font-semibold text-stone-700">密碼 (至少 8 碼)</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
                  <Input
                    id="reg-password"
                    type="password"
                    placeholder="••••••••"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    required
                    minLength={8}
                    maxLength={128}
                    className="pl-9"
                  />
                </div>
              </div>

              <Button type="submit" disabled={loading} className="w-full bg-stone-900 hover:bg-stone-800 text-white">
                {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />註冊中...</> : "註冊並索取驗證碼"}
              </Button>

              <p className="text-center text-xs text-stone-500">
                點擊註冊即表示您同意 StyleMatch AI<a href="#/Terms" onClick={closeAuthModal} className="mx-0.5 text-amber-700 hover:underline">服務條款</a>與<a href="#/Privacy" onClick={closeAuthModal} className="mx-0.5 text-amber-700 hover:underline">隱私權政策</a>。
              </p>
            </form>
          </TabsContent>

          {/* 重設密碼分頁 */}
          <TabsContent value="reset">
            <form onSubmit={resetCodeSent ? handleResetPassword : handleRequestReset} className="space-y-3 pt-2">
              <div className="space-y-1">
                <Label htmlFor="reset-email" className="text-xs font-semibold text-stone-700">註冊信箱</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
                  <Input
                    id="reset-email"
                    type="email"
                    placeholder="name@example.com"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    required
                    className="pl-9"
                  />
                </div>
              </div>

              {resetCodeSent && (
                <>
                  <div className="space-y-1">
                    <Label htmlFor="reset-code" className="text-xs font-semibold text-stone-700">6 位數驗證碼</Label>
                    <Input
                      id="reset-code"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value)}
                      className="text-center tracking-widest font-mono"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="reset-new-password" className="text-xs font-semibold text-stone-700">新密碼 (至少 8 碼)</Label>
                    <div className="relative">
                      <Lock className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
                      <Input
                        id="reset-new-password"
                        type="password"
                        value={resetNewPassword}
                        onChange={(e) => setResetNewPassword(e.target.value)}
                        required
                        minLength={8}
                        maxLength={128}
                        className="pl-9"
                      />
                    </div>
                  </div>
                </>
              )}

              <Button type="submit" disabled={loading} className="w-full bg-stone-900 hover:bg-stone-800 text-white">
                {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {resetCodeSent ? "設定新密碼" : "寄送重設驗證碼"}
              </Button>

              <div className="flex items-center justify-between text-xs">
                <Button type="button" variant="ghost" size="sm" onClick={() => setAuthModalTab("login")} className="text-stone-500 hover:text-stone-800">
                  返回登入
                </Button>
                {resetCodeSent && (
                  <Button type="button" variant="ghost" size="sm" disabled={countdown > 0 || loading} onClick={handleRequestReset} className="text-amber-700 hover:text-amber-800">
                    {countdown > 0 ? `重新寄送 (${countdown}s)` : "重新寄送驗證碼"}
                  </Button>
                )}
              </div>
            </form>
          </TabsContent>

          {/* 驗證碼分頁 */}
          <TabsContent value="verify">
            <form onSubmit={handleVerify} className="space-y-4 pt-2">
              <div className="rounded-md bg-stone-50 p-3 text-xs text-stone-600 border border-stone-200">
                請輸入寄送至 <strong className="text-stone-900">{effectiveEmail}</strong> 的 6 位數安全驗證碼（15 分鐘有效）。
              </div>

              <div className="space-y-1">
                <Label htmlFor="verify-code" className="text-xs font-semibold text-stone-700">6 位數驗證碼</Label>
                <Input
                  id="verify-code"
                  type="text"
                  maxLength={6}
                  placeholder="例如：123456"
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value)}
                  className="text-center text-lg tracking-widest font-mono"
                  required
                />
              </div>

              <Button type="submit" disabled={loading || verifyCode.length < 6} className="w-full bg-amber-600 hover:bg-amber-700 text-white">
                {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />驗證中...</> : "完成信箱驗證"}
              </Button>

              <div className="flex items-center justify-between text-xs pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setAuthModalTab("login")}
                  className="text-stone-500 hover:text-stone-800"
                >
                  返回登入
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={countdown > 0}
                  onClick={handleResend}
                  className="text-amber-700 hover:text-amber-800"
                >
                  {countdown > 0 ? `重新寄送 (${countdown}s)` : "重新寄送驗證碼"}
                </Button>
              </div>
            </form>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
