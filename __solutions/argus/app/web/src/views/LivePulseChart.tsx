import { useEffect, useRef } from "react";
import { bucketEvents } from "../lib/pulse";
import type { EventRow } from "../lib/types";

export function LivePulseChart({ events, windowMs, nowMs }: { events: EventRow[]; windowMs: number; nowMs: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth, h = cv.clientHeight;
    cv.width = w * dpr; cv.height = h * dpr;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    const buckets = bucketEvents(events, nowMs, windowMs);
    const max = Math.max(1, ...buckets);
    const bw = w / 60;
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, "#D97757"); grad.addColorStop(1, "#8B5CF6");
    ctx.fillStyle = grad;
    buckets.forEach((c, i) => {
      const bh = (c / max) * (h - 2);
      ctx.fillRect(i * bw + 0.5, h - bh, bw - 1, bh);
    });
  }, [events, windowMs, nowMs]);
  return <canvas ref={ref} className="h-16 w-full" />;
}
