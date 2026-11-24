"use client";
import { useEffect, useRef } from "react";
type Particle = { x: number; y: number; vx: number; vy: number; radius: number; phase: number };
export default function MolecularParticleField() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current, ctx = canvas?.getContext("2d", { alpha: true });
    if (!canvas || !ctx) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pointer = { x: -1000, y: -1000, active: false, movedAt: 0, lastX: -1000, lastY: -1000 };
    const particles: Particle[] = [], ripples: { x: number; y: number; born: number }[] = [];
    const count = 58, linkRange = 142, mouseRange = 138;
    let width = 0, height = 0, dpr = 1, raf = 0, running = false, lastTime = 0;
    const random = (min: number, max: number) => min + Math.random() * (max - min);
    const resize = () => {
      width = window.innerWidth; height = window.innerHeight; dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
      canvas.style.width = String(width) + "px"; canvas.style.height = String(height) + "px"; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!particles.length) for (let i = 0; i < count; i++) particles.push({
        x: random(0, width), y: random(0, height), vx: random(-.19, .19), vy: random(-.17, .17),
        radius: random(1.05, 2.15), phase: random(0, Math.PI * 2),
      });
    };
    const onPointerMove = (event: PointerEvent) => {
      const x = event.clientX, y = event.clientY;
      if (Math.hypot(x - pointer.lastX, y - pointer.lastY) > 34 && ripples.length < 3) ripples.push({ x, y, born: performance.now() });
      pointer.x = x; pointer.y = y; pointer.lastX = x; pointer.lastY = y; pointer.active = true; pointer.movedAt = performance.now();
    };
    const onPointerLeave = () => { pointer.active = false; pointer.x = -1000; pointer.y = -1000; };
    const draw = (time: number) => {
      const delta = Math.min((time - (lastTime || time)) / 16.67, 2); lastTime = time; ctx.clearRect(0, 0, width, height);
      const pointerVisible = pointer.active && time - pointer.movedAt < 1800;
      if (!pointerVisible) pointer.active = false;
      if (pointerVisible) {
        const glow = ctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, mouseRange * 1.3);
        glow.addColorStop(0, "rgba(230,163,96,.075)"); glow.addColorStop(.48, "rgba(193,125,70,.025)"); glow.addColorStop(1, "rgba(193,125,70,0)");
        ctx.fillStyle = glow; ctx.fillRect(pointer.x - mouseRange * 1.3, pointer.y - mouseRange * 1.3, mouseRange * 2.6, mouseRange * 2.6);
      }
      for (const p of particles) {
        p.phase += .006 * delta; p.x += (p.vx + Math.sin(p.phase) * .018) * delta; p.y += (p.vy + Math.cos(p.phase * .83) * .016) * delta;
        if (p.x < -12) p.x = width + 12; if (p.x > width + 12) p.x = -12; if (p.y < -12) p.y = height + 12; if (p.y > height + 12) p.y = -12;
        if (pointerVisible) {
          const dx = p.x - pointer.x, dy = p.y - pointer.y, distance = Math.hypot(dx, dy);
          if (distance > .1 && distance < mouseRange) {
            const force = (1 - distance / mouseRange) * .78; p.vx += (dx / distance) * force * .055; p.vy += (dy / distance) * force * .055;
          }
        }
        p.vx *= .995; p.vy *= .995; p.vx = Math.max(-.42, Math.min(.42, p.vx)); p.vy = Math.max(-.42, Math.min(.42, p.vy));
      }
      for (let i = 0; i < particles.length; i++) {
        const a = particles[i];
        for (let j = i + 1; j < particles.length; j++) {
          const b = particles[j], dx = a.x - b.x, dy = a.y - b.y, distance = Math.hypot(dx, dy);
          if (distance >= linkRange) continue;
          const near = pointerVisible ? Math.max(0, 1 - Math.hypot((a.x + b.x) / 2 - pointer.x, (a.y + b.y) / 2 - pointer.y) / mouseRange) : 0;
          ctx.strokeStyle = "rgba(205,147,94," + ((1 - distance / linkRange) * (.105 + near * .34)) + ")";
          ctx.lineWidth = .65 + near * .45; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
      for (const p of particles) {
        const near = pointerVisible ? Math.max(0, 1 - Math.hypot(p.x - pointer.x, p.y - pointer.y) / mouseRange) : 0;
        ctx.beginPath(); ctx.fillStyle = "rgba(235,178,119," + (.34 + near * .5 + Math.sin(p.phase) * .07) + ")";
        ctx.shadowColor = "rgba(225,153,89," + (.18 + near * .48) + ")"; ctx.shadowBlur = 3 + near * 9;
        ctx.arc(p.x, p.y, p.radius + near * .65, 0, Math.PI * 2); ctx.fill();
      }
      ctx.shadowBlur = 0;
      for (let i = ripples.length - 1; i >= 0; i--) {
        const ripple = ripples[i], age = (time - ripple.born) / 780;
        if (age >= 1) { ripples.splice(i, 1); continue; }
        ctx.beginPath(); ctx.arc(ripple.x, ripple.y, 10 + age * 76, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(222,158,100," + ((1 - age) * .22) + ")"; ctx.lineWidth = 1; ctx.stroke();
      }
      raf = window.requestAnimationFrame(draw);
    };
    const start = () => { if (running || document.hidden || reducedMotion.matches) return; running = true; lastTime = 0; raf = window.requestAnimationFrame(draw); };
    const stop = () => { running = false; window.cancelAnimationFrame(raf); };
    const onVisibility = () => document.hidden ? stop() : start(), onMotion = () => reducedMotion.matches ? stop() : start();
    resize(); window.addEventListener("resize", resize, { passive: true }); window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerleave", onPointerLeave, { passive: true }); document.addEventListener("visibilitychange", onVisibility);
    reducedMotion.addEventListener("change", onMotion); start();
    return () => {
      stop(); window.removeEventListener("resize", resize); window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerleave", onPointerLeave); document.removeEventListener("visibilitychange", onVisibility);
      reducedMotion.removeEventListener("change", onMotion);
    };
  }, []);
  return <canvas ref={canvasRef} className="molecular-particle-field" aria-hidden="true" />;
}