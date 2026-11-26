import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2, Maximize2, Minimize2, Minus, Plus, RotateCcw, RotateCw } from "lucide-react";
import IconTooltipButton from "@/components/IconTooltipButton";
import { clampFrustumCameraState, computeFrustumCameraBounds } from "@/lib/panoramaFrustumClamp";
import { normalizeViewerConstraints } from "@/lib/panoramaFormHelpers";
import { fetchAdminOutputImage } from "@/lib/structuredSpaceApi";

const MIN_FOV = 35;
const MAX_FOV = 110;
const DEFAULT_FOV = 75;
const DEFAULT_YAW = 0;
const DEFAULT_PITCH = 0;
const AUTO_ROTATE_DEG_PER_SEC = 8;

const VERTEX_SHADER_SRC = `
attribute vec2 aPosition;
varying vec2 vNdc;
void main() {
  vNdc = aPosition;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `
precision highp float;
uniform sampler2D uTexture;
uniform float uYaw;
uniform float uPitch;
uniform float uTanHalfFov;
uniform float uAspect;
varying vec2 vNdc;

const float PI = 3.14159265358979323846;

void main() {
  vec3 dirCam = normalize(vec3(vNdc.x * uAspect * uTanHalfFov, vNdc.y * uTanHalfFov, 1.0));

  float cp = cos(uPitch);
  float sp = sin(uPitch);
  float y1 = dirCam.y * cp + dirCam.z * sp;
  float z1 = -dirCam.y * sp + dirCam.z * cp;
  float x1 = dirCam.x;

  float cy = cos(uYaw);
  float sy = sin(uYaw);
  float wx = x1 * cy + z1 * sy;
  float wy = y1;
  float wz = -x1 * sy + z1 * cy;

  float lon = atan(wx, wz);
  float lat = asin(clamp(wy, -1.0, 1.0));
  float u = fract(0.5 + lon / (2.0 * PI));
  float v = clamp(0.5 - lat / PI, 0.0005, 0.9995);

  gl_FragColor = texture2D(uTexture, vec2(u, v));
}
`;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizeYaw(deg) {
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod;
}

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("無法建立 WebGL 着色器");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || "Shader compile error";
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

function defaultLoadImage(path) {
  let cancelled = false;
  const promise = fetchAdminOutputImage(path).then((url) => {
    if (cancelled) {
      URL.revokeObjectURL(url);
      throw new Error("cancelled");
    }
    return url;
  });
  return {
    promise,
    cancel() {
      cancelled = true;
    },
  };
}

/**
 * Interactive WebGL equirectangular 360° panorama viewer for admin output previews.
 * Fetches authenticated images via `loadImage`, supports drag/touch/wheel/controls,
 * cleans up WebGL contexts on unmount, and falls back to 2D <img> if WebGL fails.
 */
export default function AdminPanorama360Viewer({
  path = "",
  src = "",
  loadImage = defaultLoadImage,
  alt = "360° 互動環景預覽",
  title = "360° 互動環景",
  viewerConstraints = null,
  className = "",
}) {
  const { pitchLocked, minPitchDeg, maxPitchDeg, badgeLabel } = normalizeViewerConstraints(viewerConstraints);
  const constraintsRef = useRef(viewerConstraints);
  constraintsRef.current = viewerConstraints;
  const viewerRef = useRef(null);
  const canvasRef = useRef(null);
  const getAspect = useCallback(() => {
    const canvas = canvasRef.current;
    if (canvas && canvas.clientWidth > 0 && canvas.clientHeight > 0) return canvas.clientWidth / canvas.clientHeight;
    if (canvas && canvas.width > 0 && canvas.height > 0) return canvas.width / canvas.height;
    const viewer = viewerRef.current;
    if (viewer && viewer.clientWidth > 0 && viewer.clientHeight > 0) return viewer.clientWidth / viewer.clientHeight;
    return 16 / 9;
  }, []);
  const initialBounds = computeFrustumCameraBounds({
    aspect: 16 / 9,
    minFov: MIN_FOV,
    maxFov: MAX_FOV,
    defaultFov: DEFAULT_FOV,
    viewerConstraints,
    fovMode: "vertical",
  });
  const cameraRef = useRef({
    yaw: DEFAULT_YAW,
    pitch: clamp(DEFAULT_PITCH, initialBounds.safeMinPitchDeg, initialBounds.safeMaxPitchDeg),
    fov: initialBounds.defaultFov,
  });
  const dragRef = useRef({ active: false, pointerId: null, lastX: 0, lastY: 0 });
  const autoRotateRef = useRef(false);
  const dirtyRef = useRef(true);

  const [objectSrc, setObjectSrc] = useState(src || "");
  const [loading, setLoading] = useState(Boolean(path || src));
  const [fetchError, setFetchError] = useState("");
  const [webglFallback, setWebglFallback] = useState(false);
  const [fallbackNotice, setFallbackNotice] = useState("");
  const [displayFov, setDisplayFov] = useState(() => Math.round(initialBounds.defaultFov));
  const [fovRange, setFovRange] = useState(() => ({ minFov: initialBounds.minFov, maxFov: initialBounds.maxFov }));
  const [autoRotate, setAutoRotate] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const applyCameraState = useCallback(
    (nextPitch, nextFov) => {
      const clamped = clampFrustumCameraState({
        pitchDeg: nextPitch,
        fovDeg: nextFov,
        aspect: getAspect(),
        minFov: MIN_FOV,
        maxFov: MAX_FOV,
        defaultFov: DEFAULT_FOV,
        viewerConstraints: constraintsRef.current,
        fovMode: "vertical",
      });
      cameraRef.current.pitch = clamped.pitchDeg;
      cameraRef.current.fov = clamped.fovDeg;
      dirtyRef.current = true;
      setDisplayFov(Math.round(clamped.fovDeg));
      setFovRange((prev) =>
        Math.abs(prev.minFov - clamped.minFov) < 1e-4 && Math.abs(prev.maxFov - clamped.maxFov) < 1e-4
          ? prev
          : { minFov: clamped.minFov, maxFov: clamped.maxFov },
      );
      return clamped;
    },
    [getAspect],
  );

  const syncFov = useCallback(
    (nextFov) => {
      applyCameraState(cameraRef.current.pitch, nextFov);
    },
    [applyCameraState],
  );

  useEffect(() => {
    autoRotateRef.current = autoRotate;
    dirtyRef.current = true;
  }, [autoRotate]);

  useEffect(() => {
    const resetBounds = computeFrustumCameraBounds({
      aspect: getAspect(),
      minFov: MIN_FOV,
      maxFov: MAX_FOV,
      defaultFov: DEFAULT_FOV,
      viewerConstraints: constraintsRef.current,
      fovMode: "vertical",
    });
    cameraRef.current = {
      yaw: DEFAULT_YAW,
      pitch: clamp(DEFAULT_PITCH, resetBounds.safeMinPitchDeg, resetBounds.safeMaxPitchDeg),
      fov: resetBounds.defaultFov,
    };
    dirtyRef.current = true;
    setDisplayFov(Math.round(resetBounds.defaultFov));
    setFovRange({ minFov: resetBounds.minFov, maxFov: resetBounds.maxFov });
    setAutoRotate(false);
    setWebglFallback(false);
    setFallbackNotice("");
    setFetchError("");

    if (src) {
      setObjectSrc(src);
      setLoading(true);
      return undefined;
    }
    if (!path) {
      setObjectSrc("");
      setLoading(false);
      return undefined;
    }

    let revoked = false;
    let acquiredUrl = "";
    setObjectSrc("");
    setLoading(true);

    const job = loadImage(path);
    job.promise
      .then((url) => {
        if (revoked) {
          URL.revokeObjectURL(url);
          return;
        }
        acquiredUrl = url;
        setObjectSrc(url);
      })
      .catch((err) => {
        if (!revoked && err?.message !== "cancelled") {
          setLoading(false);
          setFetchError(err?.message || "環景圖片載入失敗");
        }
      });

    return () => {
      revoked = true;
      job.cancel?.();
      if (acquiredUrl) URL.revokeObjectURL(acquiredUrl);
    };
  }, [path, src, loadImage]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement && document.fullscreenElement === viewerRef.current));
      applyCameraState(cameraRef.current.pitch, cameraRef.current.fov);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, [applyCameraState]);

  useEffect(() => {
    if (!objectSrc || fetchError) return undefined;

    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    let disposed = false;
    let rafId = 0;
    let gl = null;
    let program = null;
    let vs = null;
    let fs = null;
    let buffer = null;
    let texture = null;
    let resizeObserver = null;
    const img = new Image();
    img.decoding = "async";

    const cleanupGl = () => {
      if (!gl) return;
      try {
        if (texture) gl.deleteTexture(texture);
        if (buffer) gl.deleteBuffer(buffer);
        if (program) gl.deleteProgram(program);
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      } catch {
        // Ignore cleanup errors on already-lost contexts.
      }
      gl = null;
      texture = null;
      buffer = null;
      program = null;
      vs = null;
      fs = null;
    };

    const triggerFallback = (reason) => {
      if (disposed) return;
      cleanupGl();
      setWebglFallback(true);
      setFallbackNotice(reason || "無法啟用 WebGL 3D 環景加速，已切換為 2D 平面檢視。");
      setLoading(false);
    };

    const handleContextLost = (event) => {
      event.preventDefault();
      triggerFallback("WebGL 繪圖裝置已釋放，已切換為 2D 平面檢視。");
    };

    const handleWheel = (event) => {
      event.preventDefault();
      syncFov(cameraRef.current.fov + event.deltaY * 0.05);
    };

    canvas.addEventListener("webglcontextlost", handleContextLost, false);
    canvas.addEventListener("wheel", handleWheel, { passive: false });

    const resizeCanvas = () => {
      if (!canvas || !gl) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextWidth = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const nextHeight = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== nextWidth || canvas.height !== nextHeight) {
        canvas.width = nextWidth;
        canvas.height = nextHeight;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      applyCameraState(cameraRef.current.pitch, cameraRef.current.fov);
    };

    img.onload = () => {
      if (disposed) return;
      try {
        gl =
          canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" }) ||
          canvas.getContext("webgl", { antialias: true, alpha: false }) ||
          canvas.getContext("experimental-webgl", { antialias: true, alpha: false });
        if (!gl) {
          triggerFallback("此瀏覽器環境無法建立 WebGL，已切換為 2D 平面檢視。");
          return;
        }

        vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
        fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
        program = gl.createProgram();
        if (!program) throw new Error("無法建立 WebGL Program");
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
          throw new Error(gl.getProgramInfoLog(program) || "WebGL program link error");
        }
        gl.useProgram(program);

        buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
        const posLoc = gl.getAttribLocation(program, "aPosition");
        gl.enableVertexAttribArray(posLoc);
        gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

        let uploadSource = img;
        const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
        if (img.naturalWidth > maxTexSize || img.naturalHeight > maxTexSize) {
          const scale = Math.min(maxTexSize / img.naturalWidth, maxTexSize / img.naturalHeight);
          const offscreen = document.createElement("canvas");
          offscreen.width = Math.max(1, Math.floor(img.naturalWidth * scale));
          offscreen.height = Math.max(1, Math.floor(img.naturalHeight * scale));
          const ctx = offscreen.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0, offscreen.width, offscreen.height);
            uploadSource = offscreen;
          }
        }

        texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, uploadSource);

        const uTexture = gl.getUniformLocation(program, "uTexture");
        const uYaw = gl.getUniformLocation(program, "uYaw");
        const uPitch = gl.getUniformLocation(program, "uPitch");
        const uTanHalfFov = gl.getUniformLocation(program, "uTanHalfFov");
        const uAspect = gl.getUniformLocation(program, "uAspect");
        gl.uniform1i(uTexture, 0);

        resizeCanvas();
        if (typeof ResizeObserver !== "undefined") {
          resizeObserver = new ResizeObserver(resizeCanvas);
          resizeObserver.observe(canvas);
        }

        setLoading(false);
        dirtyRef.current = true;
        let prevTime = performance.now();

        const renderFrame = (now) => {
          if (disposed || !gl || gl.isContextLost()) return;
          const dt = Math.min(0.1, Math.max(0, (now - prevTime) / 1000));
          prevTime = now;

          if (autoRotateRef.current && !dragRef.current.active) {
            cameraRef.current.yaw = normalizeYaw(cameraRef.current.yaw + AUTO_ROTATE_DEG_PER_SEC * dt);
            dirtyRef.current = true;
          }

          if (dirtyRef.current) {
            dirtyRef.current = false;
            const { yaw, pitch, fov } = cameraRef.current;
            const aspect = canvas.height > 0 ? canvas.width / canvas.height : 16 / 9;
            gl.uniform1f(uYaw, (yaw * Math.PI) / 180);
            gl.uniform1f(uPitch, (pitch * Math.PI) / 180);
            gl.uniform1f(uTanHalfFov, Math.tan(((fov * Math.PI) / 180) * 0.5));
            gl.uniform1f(uAspect, aspect);
            gl.drawArrays(gl.TRIANGLES, 0, 6);
          }

          rafId = requestAnimationFrame(renderFrame);
        };

        rafId = requestAnimationFrame(renderFrame);
      } catch (err) {
        triggerFallback(err?.message ? `WebGL 載入失敗（${err.message}），已切換為 2D 平面檢視。` : undefined);
      }
    };

    img.onerror = () => {
      if (!disposed) {
        setLoading(false);
        setFetchError("環景圖片解碼失敗");
      }
    };

    img.src = objectSrc;

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      canvas.removeEventListener("webglcontextlost", handleContextLost, false);
      canvas.removeEventListener("wheel", handleWheel, { passive: false });
      img.onload = null;
      img.onerror = null;
      img.src = "";
      cleanupGl();
    };
  }, [objectSrc, fetchError, syncFov, applyCameraState]);

  const handlePointerDown = (event) => {
    if (webglFallback || loading || fetchError) return;
    if (event.button !== undefined && event.button !== 0 && event.pointerType === "mouse") return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = {
      active: true,
      pointerId: event.pointerId,
      lastX: event.clientX,
      lastY: event.clientY,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (event) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== event.pointerId) return;
    const dx = event.clientX - dragRef.current.lastX;
    const dy = event.clientY - dragRef.current.lastY;
    dragRef.current.lastX = event.clientX;
    dragRef.current.lastY = event.clientY;

    const rect = canvasRef.current?.getBoundingClientRect();
    const height = Math.max(rect?.height || 480, 120);
    const degPerPx = cameraRef.current.fov / height;
    cameraRef.current.yaw = normalizeYaw(cameraRef.current.yaw - dx * degPerPx);
    const clamped = clampFrustumCameraState({
      pitchDeg: cameraRef.current.pitch + dy * degPerPx,
      fovDeg: cameraRef.current.fov,
      aspect: getAspect(),
      minFov: MIN_FOV,
      maxFov: MAX_FOV,
      defaultFov: DEFAULT_FOV,
      viewerConstraints: constraintsRef.current,
      fovMode: "vertical",
    });
    cameraRef.current.pitch = clamped.pitchDeg;
    dirtyRef.current = true;
  };

  const endDrag = (event) => {
    if (!dragRef.current.active) return;
    if (event.pointerId !== undefined && dragRef.current.pointerId !== event.pointerId) return;
    dragRef.current.active = false;
    dragRef.current.pointerId = null;
    setIsDragging(false);
    dirtyRef.current = true;
  };

  const resetView = () => {
    const bounds = computeFrustumCameraBounds({
      aspect: getAspect(),
      minFov: MIN_FOV,
      maxFov: MAX_FOV,
      defaultFov: DEFAULT_FOV,
      viewerConstraints: constraintsRef.current,
      fovMode: "vertical",
    });
    cameraRef.current = { yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH, fov: bounds.defaultFov };
    applyCameraState(DEFAULT_PITCH, bounds.defaultFov);
  };

  useEffect(() => {
    applyCameraState(cameraRef.current.pitch, cameraRef.current.fov);
  }, [pitchLocked, minPitchDeg, maxPitchDeg, applyCameraState]);

  const toggleFullscreen = async () => {
    const el = viewerRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      await document.exitFullscreen?.();
    } else if (el.requestFullscreen) {
      await el.requestFullscreen();
    }
  };

  return (
    <div
      ref={viewerRef}
      data-testid="admin-panorama-360-viewer"
      className={`relative w-full overflow-hidden rounded-lg border border-stone-200 bg-stone-950 select-none ${
        isFullscreen ? "h-screen rounded-none border-0" : className || "h-[420px] sm:h-[520px]"
      }`}
    >
      {webglFallback && objectSrc ? (
        <div className="flex h-full w-full flex-col bg-stone-950">
          <div className="flex items-center gap-2 border-b border-amber-500/30 bg-amber-950/80 px-3 py-1.5 text-xs text-amber-200">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{fallbackNotice}</span>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center p-2">
            <img src={objectSrc} alt={alt} className="max-h-full max-w-full object-contain" />
          </div>
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          aria-label={title}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
          style={{ touchAction: "none" }}
          className={`block h-full w-full ${isDragging ? "cursor-grabbing" : "cursor-grab"}`}
        />
      )}

      {!webglFallback && !fetchError && (
        <>
          <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2 rounded-md bg-stone-950/70 px-2.5 py-1 text-xs text-stone-100 backdrop-blur-sm">
            <span className="font-semibold">360° 互動環景</span>
            <span className="hidden text-stone-300 sm:inline">· 拖曳旋轉、滾輪縮放</span>
            {pitchLocked && (
              <span
                data-testid="pano360-pitch-lock-pill"
                className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-medium text-amber-200 ring-1 ring-amber-400/30"
              >
                {badgeLabel}
              </span>
            )}
          </div>

          <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-lg border border-white/15 bg-stone-950/80 p-1 text-white shadow-lg backdrop-blur-md">
            <IconTooltipButton
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-white hover:bg-white/15 hover:text-white disabled:opacity-40"
              onClick={() => syncFov(cameraRef.current.fov - 10)}
              disabled={displayFov <= Math.round(fovRange.minFov)}
              label="放大"
              shortcut="+"
              portalContainer={isFullscreen ? viewerRef.current : undefined}
              icon={<Plus className="h-4 w-4" />}
            />
            <span className="min-w-[3.25rem] text-center font-mono text-[11px] text-stone-200" aria-label="目前視角">
              {displayFov}°
            </span>
            <IconTooltipButton
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-white hover:bg-white/15 hover:text-white disabled:opacity-40"
              onClick={() => syncFov(cameraRef.current.fov + 10)}
              disabled={displayFov >= Math.round(fovRange.maxFov)}
              label="縮小"
              shortcut="-"
              portalContainer={isFullscreen ? viewerRef.current : undefined}
              icon={<Minus className="h-4 w-4" />}
            />
            <span className="mx-0.5 h-4 w-px bg-white/20" aria-hidden="true" />
            <IconTooltipButton
              variant="ghost"
              size="icon"
              aria-pressed={autoRotate}
              className={`h-8 w-8 ${
                autoRotate ? "bg-amber-500 text-stone-950 hover:bg-amber-400 hover:text-stone-950" : "text-white hover:bg-white/15 hover:text-white"
              }`}
              onClick={() => setAutoRotate((v) => !v)}
              label={autoRotate ? "暫停自動旋轉" : "自動旋轉"}
              portalContainer={isFullscreen ? viewerRef.current : undefined}
              icon={<RotateCw className={`h-4 w-4 ${autoRotate && !isDragging ? "animate-spin" : ""}`} style={{ animationDuration: "6s" }} />}
            />
            <IconTooltipButton
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-white hover:bg-white/15 hover:text-white"
              onClick={resetView}
              label="重設視角"
              portalContainer={isFullscreen ? viewerRef.current : undefined}
              icon={<RotateCcw className="h-4 w-4" />}
            />
            <IconTooltipButton
              variant="ghost"
              size="icon"
              aria-pressed={isFullscreen}
              className="h-8 w-8 text-white hover:bg-white/15 hover:text-white"
              onClick={toggleFullscreen}
              label={isFullscreen ? "退出全螢幕" : "全螢幕"}
              portalContainer={isFullscreen ? viewerRef.current : undefined}
              icon={isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            />
          </div>
        </>
      )}

      {loading && !fetchError && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-stone-950/90 text-xs text-stone-200">
          <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
          <span>載入 360° 互動環景中...</span>
        </div>
      )}

      {fetchError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-stone-950 p-6 text-center text-sm text-rose-300">
          <AlertCircle className="h-6 w-6" />
          <span>{fetchError}</span>
        </div>
      )}
    </div>
  );
}
