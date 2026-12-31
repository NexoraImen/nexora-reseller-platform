import { useEffect, useRef, useState } from "react";
import type { SubscriptionStatus, SubscriptionTemplateId } from "../types";
import { FallbackVisual } from "../components/FallbackVisual";
import type { SceneController } from "./engine";

let cachedWebGLSupport: boolean | null = null;

function isWebGLSupported(): boolean {
  if (cachedWebGLSupport !== null) return cachedWebGLSupport;
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  try {
    const testCanvas = document.createElement("canvas");
    const gl =
      testCanvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false }) ||
      testCanvas.getContext("webgl", { failIfMajorPerformanceCaveat: false });
    cachedWebGLSupport = Boolean(gl);
    if (gl && "getExtension" in gl) {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
    return cachedWebGLSupport;
  } catch {
    cachedWebGLSupport = false;
    return false;
  }
}

export function SceneStage({
  template,
  status,
  remainingPercent,
  tall = false,
  className = "",
}: {
  template: SubscriptionTemplateId;
  status: SubscriptionStatus;
  remainingPercent: number | null;
  tall?: boolean;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [webglReady, setWebglReady] = useState(false);
  const [fallbackMode, setFallbackMode] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let controller: SceneController | null = null;
    let observer: ResizeObserver | null = null;

    const host = hostRef.current;
    if (!host) return undefined;

    if (!isWebGLSupported()) {
      setFallbackMode(true);
      setWebglReady(false);
      return undefined;
    }

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

    // Lazy-load Three.js engine AFTER critical subscription metrics have painted
    import("./engine")
      .then(({ mountThreeScene }) => {
        if (cancelled || !hostRef.current) return;
        try {
          controller = mountThreeScene({
            container: hostRef.current,
            template,
            status,
            remainingPercent,
            reducedMotion,
            onContextLost: () => {
              if (!cancelled) {
                setFallbackMode(true);
                setWebglReady(false);
              }
            },
          });
          setFallbackMode(false);
          setWebglReady(true);

          if (typeof ResizeObserver !== "undefined") {
            observer = new ResizeObserver((entries) => {
              const entry = entries[0];
              if (!entry || !controller) return;
              controller.resize(entry.contentRect.width, entry.contentRect.height);
            });
            observer.observe(hostRef.current);
          }
        } catch {
          if (!cancelled) {
            setFallbackMode(true);
            setWebglReady(false);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFallbackMode(true);
          setWebglReady(false);
        }
      });

    return () => {
      cancelled = true;
      observer?.disconnect();
      controller?.dispose();
    };
  }, [template, status, remainingPercent]);

  return (
    <div
      className={`sub-3d-stage ${tall ? "sub-3d-stage--tall" : ""} ${className}`}
      data-scene-ready={webglReady ? "webgl" : fallbackMode ? "fallback" : "hydrating"}
    >
      {/* Always render instant vector fallback underneath while WebGL hydrates or if WebGL fails */}
      {(!webglReady || fallbackMode) && (
        <div className="absolute inset-0">
          <FallbackVisual
            template={template}
            status={status}
            remainingPercent={remainingPercent}
          />
        </div>
      )}
      <div
        ref={hostRef}
        className={`absolute inset-0 transition-opacity duration-300 ${
          webglReady && !fallbackMode ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        aria-hidden="true"
      />
    </div>
  );
}
