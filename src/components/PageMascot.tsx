"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const DIRECTIONS = "https://d2ol7oe51mr4n9.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/0992446b-d8ae-4de6-ba5a-28b7b1418390.webp";
const REACTIONS = "https://d2ol7oe51mr4n9.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/e3691ba0-88a5-4bf7-b45c-baf80052817d.webp";
const POS = ["0%", "50%", "100%"];
const REACTION_NAMES = ["Senang", "Mengirim hati", "Berkilau", "Terkejut", "Antusias", "Malu", "Mengantuk", "Pusing", "Tertawa"];

export default function PageMascot() {
  const pathname = usePathname();
  const foxRef = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  const [reactionLabel, setReactionLabel] = useState("");
  const look = useRef({ col: 1, row: 1 });
  const reaction = useRef(0);
  const reactTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let alive = true;
    const protectedRoute = pathname === "/dashboard" || pathname === "/inventory" || pathname === "/receipts" || pathname.startsWith("/dashboard/");
    if (!protectedRoute) return;
    createClient().auth.getUser().then(({ data }) => { if (alive) setVisible(Boolean(data.user)); });
    return () => { alive = false; };
  }, [pathname]);

  useEffect(() => {
    const a = new Image(); a.src = DIRECTIONS;
    const b = new Image(); b.src = REACTIONS;
    return () => { if (reactTimer.current) clearTimeout(reactTimer.current); };
  }, []);

  useEffect(() => {
    if (!visible) return;
    const fox = foxRef.current;
    if (!fox) return;
    const show = (col: number, row: number) => { fox.style.backgroundPosition = `${POS[col]} ${POS[row]}`; };
    const aim = (x: number, y: number) => {
      const r = fox.getBoundingClientRect();
      const dx = x - (r.left + r.width / 2);
      const dy = y - (r.top + r.height * .45);
      const dist = Math.hypot(dx, dy);
      if (dist < r.width * .22) look.current = { col: 1, row: 1 };
      else {
        const nx = dx / dist, ny = dy / dist;
        look.current = { col: nx < -.38 ? 0 : nx > .38 ? 2 : 1, row: ny < -.38 ? 0 : ny > .38 ? 2 : 1 };
      }
      if (!reactTimer.current) show(look.current.col, look.current.row);
    };
    const onMove = (e: PointerEvent) => aim(e.clientX, e.clientY);
    const onLeave = () => { look.current = { col: 1, row: 1 }; if (!reactTimer.current) show(1, 1); };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, [visible]);

  function react() {
    const fox = foxRef.current;
    if (!fox) return;
    reaction.current = (reaction.current + 1) % 9;
    const index = reaction.current;
    fox.classList.add("is-reacting");
    fox.style.backgroundPosition = `${POS[index % 3]} ${POS[Math.floor(index / 3)]}`;
    setReactionLabel(REACTION_NAMES[index]);
    fox.classList.remove("is-poked");
    void fox.offsetWidth;
    fox.classList.add("is-poked");
    if (reactTimer.current) clearTimeout(reactTimer.current);
    reactTimer.current = setTimeout(() => {
      reactTimer.current = null;
      fox.classList.remove("is-reacting");
      fox.classList.remove("is-poked");
      fox.style.backgroundPosition = `${POS[look.current.col]} ${POS[look.current.row]}`;
      setReactionLabel("");
    }, 1100);
  }

  const protectedRoute = pathname === "/dashboard" || pathname === "/inventory" || pathname === "/receipts" || pathname.startsWith("/dashboard/");
  if (!protectedRoute || !visible) return null;
  return <aside className={`page-mascot-dock${pathname === "/receipts" ? " is-receipts-page" : ""}${pathname === "/inventory" ? " is-inventory-page" : ""}`} aria-label="Maskot interaktif SENAPHARM">
    <span className="page-mascot-hint" aria-live="polite">{reactionLabel || "Hai! Sentuh aku"}</span>
    <button ref={foxRef} className="page-mascot-fox" type="button" aria-label="Sentuh maskot rubah untuk melihat reaksinya" onClick={react} />
  </aside>;
}

