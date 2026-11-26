import React, { useCallback, useEffect, useRef, useState } from "react";
import { Maximize2, Minus, Plus, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { clampFrustumCameraState, computeFrustumCameraBounds } from "@/lib/panoramaFrustumClamp";
import { normalizeViewerConstraints } from "@/lib/panoramaFormHelpers";

let pannellumLoader;
const publicAssetUrl = (path) => `${import.meta.env.BASE_URL}${path.replace(/^\/+/, "")}`;

function loadPannellum() {
  if (window.pannellum) return Promise.resolve(window.pannellum);
  if (pannellumLoader) return pannellumLoader;

  pannellumLoader = new Promise((resolve, reject) => {
    if (!document.getElementById("pannellum-local-css")) {
      const stylesheet = document.createElement("link");
      stylesheet.id = "pannellum-local-css";
      stylesheet.rel = "stylesheet";
      stylesheet.href = publicAssetUrl("vendor/pannellum/pannellum.css");
      document.head.appendChild(stylesheet);
    }

    const existingScript = document.getElementById("pannellum-local-script");
    if (existingScript) {
      existingScript.addEventListener("load", () => resolve(window.pannellum), { once: true });
      existingScript.addEventListener("error", reject, { once: true });
      return;
    }

    const script = document.createElement("script");
    script.id = "pannellum-local-script";
    script.src = publicAssetUrl("vendor/pannellum/pannellum.js");
    script.async = true;
    script.addEventListener("load", () => resolve(window.pannellum), { once: true });
    script.addEventListener("error", reject, { once: true });
    document.head.appendChild(script);
  });

  return pannellumLoader;
}

export default function PanoramaViewer({
  imageUrl,
  title,
  initialLongitude = 0,
  initialLatitude = 0,
  initialFov = 100,
  minFov = 35,
  maxFov = 120,
  viewerConstraints = null,
}) {
  const { pitchLocked, minPitchDeg, maxPitchDeg, badgeLabel } = normalizeViewerConstraints(viewerConstraints);
  const viewerRef = useRef(null);
  const containerRef = useRef(null);
  const instanceRef = useRef(null);
  const getAspect = useCallback(() => {
    const el = containerRef.current || viewerRef.current;
    if (el && el.clientWidth > 0 && el.clientHeight > 0) return el.clientWidth / el.clientHeight;
    return 4 / 3;
  }, []);
  const initialBounds = computeFrustumCameraBounds({
    aspect: 4 / 3,
    minFov,
    maxFov,
    defaultFov: initialFov,
    viewerConstraints,
    fovMode: "horizontal",
  });
  const clampedInitialLat = Math.max(initialBounds.safeMinPitchDeg, Math.min(initialBounds.safeMaxPitchDeg, initialLatitude));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [fovBounds, setFovBounds] = useState(() => ({ minFov: initialBounds.minFov, maxFov: initialBounds.maxFov }));
  const [currentFov, setCurrentFov] = useState(() => initialBounds.defaultFov);

  useEffect(() => {
    let disposed = false;
    let instance;
    let resizeObserver = null;

    setLoading(true);
    setError("");

    const syncFrustumBounds = () => {
      const inst = instanceRef.current;
      if (!inst) return;
      inst.resize();
      if (!pitchLocked) return;
      const clamped = clampFrustumCameraState({
        pitchDeg: inst.getPitch(),
        fovDeg: inst.getHfov(),
        aspect: getAspect(),
        minFov,
        maxFov,
        defaultFov: initialFov,
        viewerConstraints,
        fovMode: "horizontal",
      });
      inst.setHfovBounds([clamped.minFov, clamped.maxFov]);
      if (Math.abs(inst.getHfov() - clamped.fovDeg) > 0.05) inst.setHfov(clamped.fovDeg, 0);
      if (Math.abs(inst.getPitch() - clamped.pitchDeg) > 0.05) inst.setPitch(clamped.pitchDeg, 0);
      setFovBounds({ minFov: clamped.minFov, maxFov: clamped.maxFov });
      setCurrentFov(clamped.fovDeg);
    };

    loadPannellum()
      .then((pannellum) => {
        if (disposed || !containerRef.current || !pannellum) return;

        const liveBounds = computeFrustumCameraBounds({
          aspect: getAspect(),
          minFov,
          maxFov,
          defaultFov: initialFov,
          viewerConstraints,
          fovMode: "horizontal",
        });
        const startPitch = Math.max(liveBounds.safeMinPitchDeg, Math.min(liveBounds.safeMaxPitchDeg, initialLatitude));
        setFovBounds({ minFov: liveBounds.minFov, maxFov: liveBounds.maxFov });
        setCurrentFov(liveBounds.defaultFov);

        instance = pannellum.viewer(containerRef.current, {
          type: "equirectangular",
          panorama: imageUrl,
          autoLoad: true,
          pitch: startPitch,
          yaw: initialLongitude,
          ...(pitchLocked ? { minPitch: minPitchDeg, maxPitch: maxPitchDeg, avoidShowingBackground: true } : {}),
          hfov: liveBounds.defaultFov,
          minHfov: liveBounds.minFov,
          maxHfov: liveBounds.maxFov,
          showZoomCtrl: false,
          showFullscreenCtrl: false,
          keyboardZoom: true,
          compass: false,
          backgroundColor: [17, 19, 15],
        });
        instanceRef.current = instance;
        instance.on("load", () => {
          if (!disposed) {
            setLoading(false);
            syncFrustumBounds();
          }
        });
        instance.on("zoomchange", (nextHfov) => {
          if (disposed) return;
          if (!pitchLocked) {
            setCurrentFov(nextHfov);
            return;
          }
          const clamped = clampFrustumCameraState({
            pitchDeg: instance.getPitch(),
            fovDeg: nextHfov,
            aspect: getAspect(),
            minFov,
            maxFov,
            defaultFov: initialFov,
            viewerConstraints,
            fovMode: "horizontal",
          });
          setFovBounds({ minFov: clamped.minFov, maxFov: clamped.maxFov });
          setCurrentFov(clamped.fovDeg);
          if (Math.abs(instance.getPitch() - clamped.pitchDeg) > 0.05) instance.setPitch(clamped.pitchDeg, 0);
        });
        instance.on("error", () => {
          if (!disposed) {
            setLoading(false);
            setError("環景載入失敗，請重新整理後再試。");
          }
        });
        if (typeof ResizeObserver !== "undefined" && containerRef.current) {
          resizeObserver = new ResizeObserver(syncFrustumBounds);
          resizeObserver.observe(containerRef.current);
        }
      })
      .catch(() => {
        if (!disposed) {
          setLoading(false);
          setError("互動檢視器載入失敗。");
        }
      });

    document.addEventListener("fullscreenchange", syncFrustumBounds);
    window.addEventListener("resize", syncFrustumBounds);

    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      document.removeEventListener("fullscreenchange", syncFrustumBounds);
      window.removeEventListener("resize", syncFrustumBounds);
      instanceRef.current = null;
      instance?.destroy();
    };
  }, [imageUrl, initialFov, initialLatitude, clampedInitialLat, initialLongitude, maxFov, minFov, pitchLocked, minPitchDeg, maxPitchDeg, getAspect, viewerConstraints]);

  const changeZoom = (amount) => {
    const instance = instanceRef.current;
    if (!instance) return;
    const clamped = clampFrustumCameraState({
      pitchDeg: instance.getPitch(),
      fovDeg: instance.getHfov() + amount,
      aspect: getAspect(),
      minFov,
      maxFov,
      defaultFov: initialFov,
      viewerConstraints,
      fovMode: "horizontal",
    });
    if (pitchLocked) {
      instance.setHfovBounds([clamped.minFov, clamped.maxFov]);
      if (Math.abs(instance.getPitch() - clamped.pitchDeg) > 0.05) instance.setPitch(clamped.pitchDeg, 250);
    }
    instance.setHfov(clamped.fovDeg, 250);
    setFovBounds({ minFov: clamped.minFov, maxFov: clamped.maxFov });
    setCurrentFov(clamped.fovDeg);
  };

  const resetView = () => {
    const instance = instanceRef.current;
    if (!instance) return;
    const clamped = clampFrustumCameraState({
      pitchDeg: initialLatitude,
      fovDeg: initialFov,
      aspect: getAspect(),
      minFov,
      maxFov,
      defaultFov: initialFov,
      viewerConstraints,
      fovMode: "horizontal",
    });
    const bounds = computeFrustumCameraBounds({
      aspect: getAspect(),
      minFov,
      maxFov,
      defaultFov: initialFov,
      viewerConstraints,
      fovMode: "horizontal",
    });
    if (pitchLocked) instance.setHfovBounds([bounds.minFov, bounds.maxFov]);
    instance.lookAt(clamped.pitchDeg, initialLongitude, bounds.defaultFov, 400);
    setFovBounds({ minFov: bounds.minFov, maxFov: bounds.maxFov });
    setCurrentFov(bounds.defaultFov);
  };

  const enterFullscreen = async () => {
    if (!viewerRef.current?.requestFullscreen) return;
    await viewerRef.current.requestFullscreen();
  };

  return (
    <div ref={viewerRef} className="relative aspect-[4/3] w-full overflow-hidden rounded-md bg-[#11130f]">
      <div ref={containerRef} className="h-full w-full" aria-label={title} />

      <div className="pointer-events-none absolute left-16 top-5 flex flex-wrap items-center gap-2">
        <p className="rounded bg-stone-950/60 px-3 py-1.5 text-sm font-semibold text-white backdrop-blur-sm">
          {title}
        </p>
        {pitchLocked && (
          <span
            data-testid="pano360-pitch-lock-pill"
            className="rounded bg-amber-500/25 px-2 py-1 text-xs font-medium text-amber-200 ring-1 ring-amber-400/40 backdrop-blur-sm"
          >
            {badgeLabel}
          </span>
        )}
      </div>
      <p className="pointer-events-none absolute right-4 top-5 hidden rounded bg-stone-950/45 px-3 py-1.5 text-xs text-white backdrop-blur-sm sm:block">
        拖曳觀看，滾輪縮放
      </p>

      <div className="absolute left-3 top-3 flex flex-col gap-1 rounded-md bg-white/90 p-1 shadow backdrop-blur">
        <Button size="icon" variant="ghost" className="h-8 w-8 text-stone-950 hover:bg-stone-200 disabled:opacity-40" disabled={currentFov <= fovBounds.minFov + 0.5} onClick={() => changeZoom(-10)} title="放大">
          <Plus className="h-4 w-4" />
        </Button>
        <Button size="icon" variant="ghost" className="h-8 w-8 text-stone-950 hover:bg-stone-200 disabled:opacity-40" disabled={currentFov >= fovBounds.maxFov - 0.5} onClick={() => changeZoom(10)} title="縮小">
          <Minus className="h-4 w-4" />
        </Button>
        <Button size="icon" variant="ghost" className="h-8 w-8 text-stone-950 hover:bg-stone-200" onClick={resetView} title="重設視角">
          <RotateCcw className="h-4 w-4" />
        </Button>
        <Button size="icon" variant="ghost" className="h-8 w-8 text-stone-950 hover:bg-stone-200" onClick={enterFullscreen} title="全螢幕">
          <Maximize2 className="h-4 w-4" />
        </Button>
      </div>

      {loading && <div className="pointer-events-none absolute inset-0 grid place-items-center bg-[#11130f] text-sm text-white/70">正在載入空間</div>}
      {error && <div className="absolute inset-0 grid place-items-center bg-[#11130f] p-6 text-center text-sm text-rose-200">{error}</div>}
    </div>
  );
}
