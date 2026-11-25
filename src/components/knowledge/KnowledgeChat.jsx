import React, { useCallback, useEffect, useRef, useState } from "react";
import { MessageCircle, Send, X, Loader2, Trash2, ArrowRight, Headphones } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import IconTooltipButton from "@/components/IconTooltipButton";
import { answerSupport } from "@/lib/supportAgent";
import { API_ORIGIN } from "@/lib/deploymentConfig";

export default function KnowledgeChat() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [supportStatus, setSupportStatus] = useState(null);
  const [showLiveStart, setShowLiveStart] = useState(false);
  const [visitorName, setVisitorName] = useState("");
  const [liveStarting, setLiveStarting] = useState(false);
  const [liveError, setLiveError] = useState("");
  const [liveSession, setLiveSession] = useState(null);
  const location = useLocation();
  const topic = useRef(null);
  const input = useRef(null);
  const launcher = useRef(null);
  const end = useRef(null);
  const pending = useRef(false);
  const lastSeqRef = useRef(0);
  const seenSeqsRef = useRef(new Set());
  const pendingVisitorTextsRef = useRef([]);

  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  useEffect(() => { if (open) end.current?.scrollIntoView({ block: "nearest" }); }, [messages, busy, open, showLiveStart, liveSession]);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    fetch(`${API_ORIGIN}/api/v1/support/status`, { signal: AbortSignal.timeout(4000) })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && typeof data.enabled === "boolean") {
          setSupportStatus(data);
        }
      })
      .catch(() => {
        if (!cancelled) setSupportStatus(null);
      });
    return () => { cancelled = true; };
  }, [open]);

  const clearLiveState = useCallback(() => {
    setLiveSession(null);
    setShowLiveStart(false);
    lastSeqRef.current = 0;
    seenSeqsRef.current = new Set();
    pendingVisitorTextsRef.current = [];
  }, []);

  const pollLiveMessages = useCallback(async (session) => {
    const active = session || liveSession;
    if (!active?.token) return;
    try {
      const res = await fetch(`${API_ORIGIN}/api/v1/support/messages?after=${lastSeqRef.current}`, {
        headers: { "X-Support-Token": active.token },
        signal: AbortSignal.timeout(8000),
      });
      if (res.status === 401 || res.status === 410) {
        clearLiveState();
        setMessages((items) => [
          ...items,
          { role: "assistant", text: "真人客服對話已因離線逾時或結束而關閉，對話內容已從伺服器清除。" },
        ]);
        return;
      }
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      const incoming = Array.isArray(data.messages) ? data.messages : [];
      if (!incoming.length) return;
      const appended = [];
      for (const msg of incoming) {
        if (typeof msg.seq === "number") {
          lastSeqRef.current = Math.max(lastSeqRef.current, msg.seq);
          if (seenSeqsRef.current.has(msg.seq)) continue;
          seenSeqsRef.current.add(msg.seq);
        }
        if (msg.sender === "visitor") {
          const idx = pendingVisitorTextsRef.current.indexOf(msg.body);
          if (idx !== -1) {
            pendingVisitorTextsRef.current.splice(idx, 1);
            continue;
          }
          appended.push({ role: "user", text: msg.body, seq: msg.seq });
        } else {
          appended.push({
            role: "assistant",
            text: msg.body,
            senderLabel: `LINE 真人客服 #${active.ticket}`,
            seq: msg.seq,
          });
        }
      }
      if (appended.length) {
        setMessages((items) => [...items, ...appended]);
      }
    } catch {
      // Ignore transient polling errors; next tick will retry.
    }
  }, [clearLiveState, liveSession]);

  useEffect(() => {
    if (!liveSession?.token) return undefined;
    const timer = setInterval(() => {
      void pollLiveMessages(liveSession);
    }, 5000);
    return () => clearInterval(timer);
  }, [liveSession, pollLiveMessages]);

  function close() { setOpen(false); launcher.current?.focus(); }

  async function startLiveSupport(event) {
    event.preventDefault();
    const trimmed = visitorName.trim();
    if (!trimmed || liveStarting) return;
    setLiveStarting(true);
    setLiveError("");
    try {
      const res = await fetch(`${API_ORIGIN}/api/v1/support/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, website: "" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        throw new Error(data.message || "目前無法開啟線上客服，請稍後再試。");
      }
      lastSeqRef.current = 0;
      seenSeqsRef.current = new Set();
      pendingVisitorTextsRef.current = [];
      setLiveSession({
        token: data.token,
        ticket: data.ticket,
        name: trimmed,
        offlineSeconds: data.offline_seconds || supportStatus?.offline_seconds || 90,
      });
      setShowLiveStart(false);
      setVisitorName("");
      setMessages((items) => [
        ...items,
        {
          role: "assistant",
          senderLabel: `LINE 真人客服 #${data.ticket}`,
          text: `已接通 LINE 真人客服（單號 #${data.ticket}）。請直接輸入您的問題，客服回覆將會顯示於此視窗。`,
        },
      ]);
      input.current?.focus();
    } catch (err) {
      setLiveError(err.message || "目前無法開啟線上客服，請稍後再試。");
    } finally {
      setLiveStarting(false);
    }
  }

  async function endLiveSupport({ silent = false } = {}) {
    const active = liveSession;
    clearLiveState();
    if (active?.token) {
      try {
        await fetch(`${API_ORIGIN}/api/v1/support/end`, {
          method: "POST",
          headers: { "X-Support-Token": active.token },
        });
      } catch {
        // Best-effort close.
      }
    }
    if (!silent) {
      setMessages((items) => [
        ...items,
        { role: "assistant", text: "已結束本次 LINE 真人客服對話，伺服器紀錄已清除；您仍可繼續使用自動客服。" },
      ]);
    }
  }

  async function submit(event) {
    event.preventDefault();
    const text = query.trim();
    if (!text || pending.current) return;
    pending.current = true;
    setBusy(true);
    setLiveError("");
    setQuery("");

    if (liveSession?.token) {
      pendingVisitorTextsRef.current.push(text);
      setMessages((items) => [...items.slice(-38), { role: "user", text }]);
      try {
        const res = await fetch(`${API_ORIGIN}/api/v1/support/messages`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Support-Token": liveSession.token,
          },
          body: JSON.stringify({ text, website: "" }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 || res.status === 410) {
          clearLiveState();
          setMessages((items) => [
            ...items,
            { role: "assistant", text: data.message || "真人客服對話已結束，請重新轉接或使用自動客服。" },
          ]);
        } else if (!res.ok) {
          setMessages((items) => [
            ...items,
            { role: "assistant", text: data.message || "客服訊息暫時無法送出，請稍後再試。" },
          ]);
        } else {
          await pollLiveMessages(liveSession);
        }
      } catch {
        setMessages((items) => [...items, { role: "assistant", text: "網路連線異常，訊息暫時無法送出，請稍後重試。" }]);
      } finally {
        pending.current = false;
        setBusy(false);
      }
      return;
    }

    setMessages((items) => [...items.slice(-38), { role: "user", text }]);
    try {
      if (supportStatus?.enabled && /真人|人工客服|聯絡客服|找客服|客訴/.test(text.toLowerCase())) {
        const replyText = supportStatus.accepting
          ? "LINE 真人客服目前已開放，請點擊上方的「轉接 LINE 真人客服」並輸入您的稱呼即可開始即時對話。"
          : "今日線上客服已達服務上限，暫停受理新訊息，請改寄 service@stylematchai.com。";
        if (supportStatus.accepting) setShowLiveStart(true);
        setMessages((items) => [...items, { role: "assistant", text: replyText }]);
      } else {
        const response = answerSupport(text, { pathname: location.pathname, previousTopic: topic.current });
        topic.current = response.topic;
        setMessages((items) => [...items, { role: "assistant", ...response }]);
      }
    } catch {
      setMessages((items) => [...items, { role: "assistant", text: "目前無法處理問題，請稍後重試。" }]);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function handleClear() {
    if (liveSession) {
      await endLiveSupport({ silent: true });
    }
    setMessages([]);
    setLiveError("");
    topic.current = null;
  }

  const maxChars = liveSession ? (supportStatus?.max_message_chars || 500) : 1000;

  return <div className="fixed bottom-4 right-4 z-[60]" style={{ bottom: "max(1rem, env(safe-area-inset-bottom))" }}>
    {open && <section role="dialog" aria-modal="false" aria-labelledby="knowledge-chat-title" onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } }} className="mb-3 flex h-[min(600px,calc(100dvh-104px))] w-[min(400px,calc(100vw-32px))] flex-col overflow-hidden rounded-lg border border-stone-200 bg-white shadow-xl">
      <header className="flex shrink-0 items-center justify-between border-b p-4">
        <h2 id="knowledge-chat-title" className="font-semibold">StyleMatch 網站客服</h2>
        <div className="flex gap-1"><button title="清除對話" aria-label="清除對話" disabled={busy} onClick={handleClear} className="p-2 disabled:opacity-40"><Trash2 size={18} /></button><button title="關閉對話" aria-label="關閉對話" onClick={close} className="p-2"><X size={20} /></button></div>
      </header>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-stone-50 px-4 py-2 text-xs text-stone-600">
        {liveSession ? (
          <>
            <span>LINE 真人客服連線中（#{liveSession.ticket}）· 離線 {liveSession.offlineSeconds} 秒後自動清除</span>
            <button type="button" onClick={() => endLiveSupport()} className="font-medium text-rose-700 underline underline-offset-2">結束真人客服</button>
          </>
        ) : (
          <>
            <span>自動客服 · 請勿提供密碼或付款資料。</span>
            {supportStatus?.enabled && supportStatus?.accepting && (
              <IconTooltipButton
                variant="ghost"
                size="icon"
                onClick={() => { setLiveError(""); setShowLiveStart((v) => !v); }}
                label="轉接 LINE 真人客服"
                className="h-7 w-7 text-teal-800 hover:bg-teal-50 hover:text-teal-900"
                icon={<Headphones size={14} />}
              />
            )}
            {supportStatus?.enabled && !supportStatus?.accepting && (
              <span className="text-amber-700">今日真人客服已達上限</span>
            )}
          </>
        )}
      </div>
      {showLiveStart && !liveSession && (
        <form onSubmit={startLiveSupport} className="shrink-0 space-y-2 border-b bg-teal-50/70 px-4 py-3 text-xs">
          <p className="font-medium text-teal-950">請輸入稱呼以建立 LINE 真人客服單（對話不跨工作階段保留）：</p>
          <div className="flex gap-2">
            <input
              type="text"
              value={visitorName}
              onChange={(event) => setVisitorName(event.target.value)}
              maxLength={30}
              placeholder="例如：王先生 / 林小姐"
              aria-label="訪客稱呼"
              className="min-w-0 flex-1 rounded border border-teal-200 bg-white px-2.5 py-1.5 text-sm text-stone-900"
              required
            />
            <button type="submit" disabled={liveStarting || !visitorName.trim()} className="rounded bg-teal-800 px-3 py-1.5 font-medium text-white disabled:opacity-40">
              {liveStarting ? "連線中…" : "開始對話"}
            </button>
            <button type="button" onClick={() => setShowLiveStart(false)} className="rounded border border-stone-300 bg-white px-2.5 py-1.5 text-stone-700">
              取消
            </button>
          </div>
          {liveError && <p className="text-rose-700">{liveError}</p>}
        </form>
      )}
      <div role="log" aria-live="polite" aria-relevant="additions" className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 text-sm">
        {!messages.length && <div className="space-y-3 text-stone-600"><p>您好！想了解如何測風格、取得提案，或遇到操作問題？</p><div className="flex flex-wrap gap-2">{["如何開始風格測驗？", "方案有什麼差別？", "生圖失敗怎麼辦？", "這一頁怎麼使用？"].map(text => <button key={text} className="text-left text-sm text-teal-800 underline underline-offset-4" onClick={() => { setQuery(text); input.current?.focus(); }}>{text}</button>)}</div></div>}
        {messages.map((message, i) => <div key={message.seq ?? i} className={`break-words rounded-md p-3 ${message.role === "user" ? "ml-6 bg-teal-50 text-teal-950" : "bg-stone-50 text-stone-800"}`}>
          <p className="mb-1 text-xs font-semibold">{message.role === "user" ? "您" : (message.senderLabel || "網站客服")}</p><p className="whitespace-pre-wrap leading-6">{message.text}</p>
          {message.actions?.map(action => <Link key={action.to} to={action.to} onClick={close} className="mt-3 flex items-center gap-1 text-teal-800 underline"><ArrowRight size={16} />{action.title}</Link>)}
          {message.source && <p className="mt-2 text-xs text-stone-500">依據：{message.source}</p>}
        </div>)}
        {busy && <p role="status" className="flex items-center gap-2 text-stone-500"><Loader2 size={16} className="animate-spin" />正在處理…</p>}<div ref={end} />
      </div>
      <form onSubmit={submit} className="flex shrink-0 items-end gap-2 border-t p-3">
        <textarea ref={input} aria-label="客服問題" placeholder={liveSession ? "輸入訊息傳送給 LINE 真人客服" : "請描述您需要的協助"} rows={2} maxLength={maxChars} value={query} onChange={(event) => setQuery(event.target.value)} className="min-w-0 flex-1 resize-none rounded-md border p-2 text-sm" />
        <button type="submit" title="送出問題" aria-label="送出問題" disabled={busy || !query.trim()} className="rounded-md bg-teal-800 p-3 text-white disabled:opacity-40"><Send size={18} /></button>
      </form>
    </section>}
    <button ref={launcher} title={open ? "關閉網站客服" : "開啟網站客服"} aria-label={open ? "關閉網站客服" : "開啟網站客服"} aria-expanded={open} onClick={() => open ? close() : setOpen(true)} className="ml-auto flex h-12 w-12 items-center justify-center rounded-full bg-teal-800 text-white shadow-lg hover:bg-teal-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-700 sm:h-14 sm:w-14"><MessageCircle className="h-6 w-6 sm:h-[26px] sm:w-[26px]" /></button>
  </div>;
}
