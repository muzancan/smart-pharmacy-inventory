"use client";

import { useEffect, useRef } from "react";

type Particle = { x: number; y: number; vx: number; vy: number; radius: number; phase: number };
type Ripple = { x: number; y: number; born: number };

const PARTICLE_COUNT = 110;
const LINK_RADIUS = 166;
const INTERACTION_RADIUS = 154;
const MAX_RIPPLES = 3;

export default function MolecularParticleField({ illuminated = false }: { illuminated?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d", { alpha: true });
    if (!canvas || !context) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pointer = { x: -1000, y: -1000, active: false, movedAt: 0, lastRippleAt: 0 };
    const particles: Particle[] = [];
    const ripples: Ripple[] = [];
    let width = 0, height = 0, dpr = 1, raf = 0, running = false, lastTime = 0;

    const random = (min: number, max: number) => min + Math.random() * (max - min);
    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = width + "px";
      canvas.style.height = height + "px";
      context.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (!particles.length) {
        for (let i = 0; i < PARTICLE_COUNT; i++) {
          particles.push({
            x: random(0, width), y: random(0, height),
            vx: random(-0.16, 0.16), vy: random(-0.14, 0.14),
            radius: random(0.9, 1.9), phase: random(0, Math.PI * 2),
          });
        }
      } else {
        particles.forEach(p => {
          p.x = Math.min(width, p.x);
          p.y = Math.min(height, p.y);
        });
      }
    };

    const addPointer = (x: number, y: number) => {
      const now = performance.now();
      const distance = Math.hypot(x - pointer.x, y - pointer.y);
      if (distance > 30 && now - pointer.lastRippleAt > 105 && ripples.length < MAX_RIPPLES) {
        ripples.push({ x, y, born: now });
        pointer.lastRippleAt = now;
      }
      pointer.x = x;
      pointer.y = y;
      pointer.active = true;
      pointer.movedAt = now;
    };

    const onPointerMove = (event: PointerEvent) => addPointer(event.clientX, event.clientY);
    const onPointerDown = (event: PointerEvent) => addPointer(event.clientX, event.clientY);
    const onPointerLeave = () => {
      pointer.active = false;
      pointer.x = -1000;
      pointer.y = -1000;
    };

    const draw = (time: number) => {
      const delta = Math.min((time - (lastTime || time)) / 16.67, 2);
      lastTime = time;
      context.clearRect(0, 0, width, height);

      const pointerVisible = pointer.active && time - pointer.movedAt < 1500;
      if (!pointerVisible) pointer.active = false;
      const baseAlpha = illuminated ? 0.68 : 0.36;
      const bondAlpha = illuminated ? 0.25 : 0.13;

      if (pointerVisible) {
        const glow = context.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, INTERACTION_RADIUS * 1.25);
        glow.addColorStop(0, illuminated ? "rgba(239,177,112,.12)" : "rgba(230,163,96,.065)");
        glow.addColorStop(0.5, "rgba(193,125,70,.025)");
        glow.addColorStop(1, "rgba(193,125,70,0)");
        context.fillStyle = glow;
        context.fillRect(pointer.x - INTERACTION_RADIUS * 1.25, pointer.y - INTERACTION_RADIUS * 1.25, INTERACTION_RADIUS * 2.5, INTERACTION_RADIUS * 2.5);
      }

      for (const p of particles) {
        p.phase += 0.0055 * delta;
        p.x += (p.vx + Math.sin(p.phase) * 0.014) * delta;
        p.y += (p.vy + Math.cos(p.phase * 0.83) * 0.012) * delta;
        if (p.x < -10) p.x = width + 10;
        if (p.x > width + 10) p.x = -10;
        if (p.y < -10) p.y = height + 10;
        if (p.y > height + 10) p.y = -10;

        if (pointerVisible) {
          const dx = p.x - pointer.x, dy = p.y - pointer.y;
          const distanceSquared = dx * dx + dy * dy;
          if (distanceSquared > 1 && distanceSquared < INTERACTION_RADIUS * INTERACTION_RADIUS) {
            const distance = Math.sqrt(distanceSquared);
            const force = (1 - distance / INTERACTION_RADIUS) * 0.62;
            p.vx += (dx / distance) * force * 0.045;
            p.vy += (dy / distance) * force * 0.045;
          }
        }
        p.vx *= 0.996;
        p.vy *= 0.996;
        p.vx = Math.max(-0.34, Math.min(0.34, p.vx));
        p.vy = Math.max(-0.34, Math.min(0.34, p.vy));
      }

      for (let i = 0; i < particles.length; i++) {
        const a = particles[i];
        for (let j = i + 1; j < particles.length; j++) {
          const b = particles[j];
          const dx = a.x - b.x, dy = a.y - b.y;
          const distanceSquared = dx * dx + dy * dy;
          if (distanceSquared >= LINK_RADIUS * LINK_RADIUS) continue;
          const distance = Math.sqrt(distanceSquared);
          const midpointX = (a.x + b.x) * 0.5, midpointY = (a.y + b.y) * 0.5;
          const near = pointerVisible
            ? Math.max(0, 1 - Math.hypot(midpointX - pointer.x, midpointY - pointer.y) / INTERACTION_RADIUS)
            : 0;
          context.strokeStyle = `rgba(205,147,94,${(1 - distance / LINK_RADIUS) * (bondAlpha + near * 0.36)})`;
          context.lineWidth = 0.55 + near * 0.45;
          context.beginPath();
          context.moveTo(a.x, a.y);
          context.lineTo(b.x, b.y);
          context.stroke();
        }
      }

      for (const p of particles) {
        const near = pointerVisible
          ? Math.max(0, 1 - Math.hypot(p.x - pointer.x, p.y - pointer.y) / INTERACTION_RADIUS)
          : 0;
        context.beginPath();
        context.fillStyle = `rgba(235,178,119,${baseAlpha + near * 0.38 + Math.sin(p.phase) * 0.035})`;
        context.shadowColor = `rgba(225,153,89,${(illuminated ? 0.36 : 0.18) + near * 0.42})`;
        context.shadowBlur = (illuminated ? 6 : 2.8) + near * 9;
        context.arc(p.x, p.y, p.radius + near * 0.55, 0, Math.PI * 2);
        context.fill();
      }
      context.shadowBlur = 0;

      for (let i = ripples.length - 1; i >= 0; i--) {
        const ripple = ripples[i];
        const age = (time - ripple.born) / 820;
        if (age >= 1) { ripples.splice(i, 1); continue; }
        context.beginPath();
        context.arc(ripple.x, ripple.y, 8 + age * 72, 0, Math.PI * 2);
        context.strokeStyle = `rgba(222,158,100,${(1 - age) * (illuminated ? 0.24 : 0.14)})`;
        context.lineWidth = 0.9;
        context.stroke();
      }
      raf = window.requestAnimationFrame(draw);
    };

    const start = () => {
      if (running || document.hidden || reducedMotion.matches) return;
      running = true;
      lastTime = 0;
      raf = window.requestAnimationFrame(draw);
    };
    const stop = () => {
      running = false;
      window.cancelAnimationFrame(raf);
    };
    const onVisibility = () => document.hidden ? stop() : start();
    const onMotionPreference = () => reducedMotion.matches ? stop() : start();

    resize();
    window.addEventListener("resize", resize, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerleave", onPointerLeave, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    reducedMotion.addEventListener("change", onMotionPreference);
    start();

    return () => {
      stop();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerleave", onPointerLeave);
      document.removeEventListener("visibilitychange", onVisibility);
      reducedMotion.removeEventListener("change", onMotionPreference);
    };
  }, [illuminated]);

  return <canvas ref={canvasRef} className={`molecular-particle-field ${illuminated ? "is-illuminated" : ""}`} aria-hidden="true" />;
}
