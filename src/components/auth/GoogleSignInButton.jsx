import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { API_ORIGIN } from "@/lib/deploymentConfig";

export const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";
const GIS_SRC = "https://accounts.google.com/gsi/client";

let gisPromise = null;
function loadGis() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!gisPromise) {
    gisPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = GIS_SRC;
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => {
        gisPromise = null;
        reject(new Error("Google 登入服務載入失敗，請稍後再試。"));
      };
      document.head.appendChild(script);
    });
  }
  return gisPromise;
}

function persistGoogleReturnPath() {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("google_auth_code");
    url.searchParams.delete("google_auth_error");
    const rel = `${url.pathname}${url.search}${url.hash}`;
    if (rel.startsWith("/") && !rel.startsWith("//")) {
      window.sessionStorage.setItem("stylematch_google_return_to", rel);
    }
  } catch {
    // ignore storage errors
  }
}

// Renders the official Google Identity Services button. Supports both redirect (for Safari/iOS)
// and popup (e.g. inline profile identity binding).
export default function GoogleSignInButton({
  onCredential,
  onError,
  onBeforeRedirect,
  uxMode = "popup",
  text = "signin_with",
  comingSoonLabel = "Google 登入即將開放",
  compact = false,
}) {
  const containerRef = useRef(null);
  const callbackRef = useRef(onCredential);
  const errorRef = useRef(onError);
  const beforeRedirectRef = useRef(onBeforeRedirect);
  const [ready, setReady] = useState(false);
  callbackRef.current = onCredential;
  errorRef.current = onError;
  beforeRedirectRef.current = onBeforeRedirect;

  const baseOrigin = (API_ORIGIN || (typeof window !== "undefined" ? window.location.origin : "")).replace(/\/$/, "");
  const loginUri = `${baseOrigin}/api/v1/auth/google/callback`;
  const isRedirect = uxMode === "redirect";

  const handleBeforeRedirect = () => {
    if (!isRedirect) return;
    beforeRedirectRef.current?.();
    persistGoogleReturnPath();
  };

  useEffect(() => {
    if (isRedirect) {
      persistGoogleReturnPath();
    }
  }, [isRedirect]);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return undefined;
    let cancelled = false;
    loadGis()
      .then(() => {
        if (cancelled || !containerRef.current) return;
        const initConfig = {
          client_id: GOOGLE_CLIENT_ID,
          ux_mode: isRedirect ? "redirect" : "popup",
          itp_support: true,
          auto_select: false,
          cancel_on_tap_outside: true,
        };
        if (isRedirect) {
          initConfig.login_uri = loginUri;
        } else {
          initConfig.callback = (response) => callbackRef.current?.(response.credential);
        }
        window.google.accounts.id.initialize(initConfig);
        // Compact rows (profile binding) use the official square icon button: the standard
        // button has a 200px minimum width and overflows narrow single-screen cards.
        const options = compact
          ? { type: "icon", theme: "outline", size: "medium", shape: "square", locale: "zh-TW" }
          : {
              type: "standard",
              theme: "outline",
              size: "large",
              text,
              shape: "rectangular",
              logo_alignment: "center",
              width: Math.min(400, Math.max(200, Math.round(containerRef.current.clientWidth || 280))),
              locale: "zh-TW",
            };
        window.google.accounts.id.renderButton(containerRef.current, options);
        setReady(true);
      })
      .catch((error) => errorRef.current?.(error));
    return () => {
      cancelled = true;
    };
  }, [text, compact, isRedirect, loginUri]);

  if (!GOOGLE_CLIENT_ID) {
    return (
      <Button type="button" variant="outline" disabled aria-disabled="true" className={compact ? "h-7 px-2 text-[11px]" : "w-full border-stone-200"}>
        {comingSoonLabel}
      </Button>
    );
  }

  return (
    <div
      className={compact ? "flex shrink-0 justify-end" : "w-full"}
      onPointerDown={handleBeforeRedirect}
      onClick={handleBeforeRedirect}
    >
      <div ref={containerRef} aria-label={compact ? "連結 Google 帳號" : undefined} className={compact ? "h-8 w-8 overflow-hidden" : "w-full min-h-[40px] flex justify-center"} />
      {!ready && <span className="sr-only">Google 登入載入中</span>}
    </div>
  );
}
