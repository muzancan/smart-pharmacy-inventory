"use client";

import { useEffect, useRef } from "react";

type Fish = {
  x: number; y: number; vx: number; vy: number; size: number;
  phase: number; speed: number; hue: number; targetX: number; targetY: number;
};

export default function LoginFishField() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pointer = { x: innerWidth * .55, y: innerHeight * .48, active: false };
    const fish: Fish[] = [];
    let width = 0, height = 0, dpr = 1, raf = 0, last = 0, visible = true;

    const makeFish = (i: number): Fish => ({
      x: width * (.35 + Math.random() * .55),
      y: height * (.18 + Math.random() * .68),
      vx: (Math.random() - .5) * .5, vy: (Math.random() - .5) * .3,
      size: [38, 29, 22][i], phase: Math.random() * Math.PI * 2,
      speed: .45 + Math.random() * .35, hue: i === 1 ? 28 : 164 + Math.random() * 15,
      targetX: width * .5, targetY: height * .5,
    });

    const resize = () => {
      width = innerWidth; height = innerHeight; dpr = Math.min(devicePixelRatio || 1, 1.6);
      canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
      canvas.style.width = width + "px"; canvas.style.height = height + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!fish.length) for (let i = 0; i < 3; i++) fish.push(makeFish(i));
    };

    const onPointer = (e: PointerEvent) => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.active = true; };
    const onLeave = () => { pointer.active = false; };
    const drawFish = (f: Fish, t: number) => {
      const angle = Math.atan2(f.vy, f.vx);
      const wag = Math.sin(t * .004 * f.speed + f.phase) * f.size * .16;
      ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(angle);
      ctx.globalAlpha = .82;
      ctx.shadowColor = "rgba(5,35,28,.25)"; ctx.shadowBlur = 14;
      // Tail and fins
      ctx.fillStyle = f.hue < 60 ? "#f1a45e" : "rgba(180,246,224,.88)";
      ctx.beginPath(); ctx.moveTo(-f.size * .58, 0);
      ctx.quadraticCurveTo(-f.size * .95, -f.size * .48 + wag, -f.size * 1.18, -f.size * .48 + wag);
      ctx.quadraticCurveTo(-f.size * 1.04, 0, -f.size * 1.18, f.size * .48 - wag);
      ctx.quadraticCurveTo(-f.size * .82, f.size * .4 - wag, -f.size * .58, 0); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = f.hue < 60 ? "#fff0d9" : "rgba(218,255,241,.94)";
      ctx.beginPath(); ctx.ellipse(0, 0, f.size * .72, f.size * .34, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = f.hue < 60 ? "#e77c42" : "rgba(24,150,119,.82)";
      ctx.beginPath(); ctx.ellipse(f.size * .05, 0, f.size * .47, f.size * .27, 0, 0, Math.PI * 2); ctx.fill();
      // Koi markings
      ctx.fillStyle = f.hue < 60 ? "#fff8e9" : "rgba(235,255,247,.92)";
      ctx.beginPath(); ctx.ellipse(-f.size * .2, -f.size * .08, f.size * .16, f.size * .1, -.3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(f.size * .23, f.size * .1, f.size * .13, f.size * .08, .3, 0, Math.PI * 2); ctx.fill();
      // Pectoral fin
      ctx.fillStyle = f.hue < 60 ? "rgba(235,128,67,.7)" : "rgba(164,232,204,.8)";
      ctx.beginPath(); ctx.moveTo(-f.size * .05, f.size * .18);
      ctx.quadraticCurveTo(f.size * .08, f.size * .56, f.size * .34, f.size * .27); ctx.closePath(); ctx.fill();
      // Eye
      ctx.fillStyle = "#163c34"; ctx.beginPath(); ctx.arc(f.size * .49, -f.size * .08, Math.max(1.4, f.size * .035), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    };

    const frame = (time: number) => {
      const dt = Math.min((time - (last || time)) / 16.67, 2); last = time;
      ctx.clearRect(0, 0, width, height);
      fish.forEach((f, i) => {
        const driftX = Math.cos(time * .00022 + f.phase) * 105;
        const driftY = Math.sin(time * .00031 + f.phase) * 75;
        const tx = pointer.active ? pointer.x + (i - 1) * 95 : width * (.48 + i * .12) + driftX;
        const ty = pointer.active ? pointer.y + Math.sin(time * .001 + f.phase) * 65 : height * (.45 + (i - 1) * .17) + driftY;
        f.vx += (tx - f.x) * .00042 * dt; f.vy += (ty - f.y) * .00042 * dt;
        f.vx *= .992; f.vy *= .992;
        const max = f.speed * 1.25;
        const v = Math.hypot(f.vx, f.vy);
        if (v > max) { f.vx = f.vx / v * max; f.vy = f.vy / v * max; }
        f.x += f.vx * dt; f.y += f.vy * dt;
        f.x = Math.max(-80, Math.min(width + 80, f.x));
        f.y = Math.max(-80, Math.min(height + 80, f.y));
        drawFish(f, time);
      });
      raf = requestAnimationFrame(frame);
    };
    const start = () => { if (visible && !reduce.matches) raf = requestAnimationFrame(frame); };
    const stop = () => cancelAnimationFrame(raf);
    const onVisibility = () => { visible = !document.hidden; stop(); start(); };
    resize(); start();
    window.addEventListener("resize", resize, { passive: true });
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("pointerleave", onLeave, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    reduce.addEventListener("change", onVisibility);
    return () => {
      stop(); window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
      reduce.removeEventListener("change", onVisibility);
    };
  }, []);

  return <canvas ref={canvasRef} className="login-fish-field" aria-hidden="true" />;
}
