import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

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

// Renders the official Google Identity Services button. The ID token is passed to onCredential
// and verified server-side. Without VITE_GOOGLE_CLIENT_ID the button stays in its coming-soon state.
export default function GoogleSignInButton({ onCredential, onError, text = "signin_with", comingSoonLabel = "Google 登入即將開放", compact = false }) {
  const containerRef = useRef(null);
  const callbackRef = useRef(onCredential);
  const errorRef = useRef(onError);
  const [ready, setReady] = useState(false);
  callbackRef.current = onCredential;
  errorRef.current = onError;

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return undefined;
    let cancelled = false;
    loadGis()
      .then(() => {
        if (cancelled || !containerRef.current) return;
        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: (response) => callbackRef.current?.(response.credential),
          ux_mode: "popup",
          auto_select: false,
          cancel_on_tap_outside: true,
        });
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
  }, [text, compact]);

  if (!GOOGLE_CLIENT_ID) {
    return (
      <Button type="button" variant="outline" disabled aria-disabled="true" className={compact ? "h-7 px-2 text-[11px]" : "w-full border-stone-200"}>
        {comingSoonLabel}
      </Button>
    );
  }

  return (
    <div className={compact ? "flex shrink-0 justify-end" : "w-full"}>
      <div ref={containerRef} aria-label={compact ? "連結 Google 帳號" : undefined} className={compact ? "h-8 w-8 overflow-hidden" : "w-full min-h-[40px] flex justify-center"} />
      {!ready && <span className="sr-only">Google 登入載入中</span>}
    </div>
  );
}
