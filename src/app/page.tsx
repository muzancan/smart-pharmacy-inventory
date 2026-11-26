"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { Eye, EyeOff, LockKeyhole, Mail, ShieldCheck, Lightbulb, Package2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import MolecularParticleField from "./MolecularParticleField";
import LoginFishField from "./LoginFishField";
import LoadingDots from "./LoadingDots";

export default function LoginPage() {
  const router = useRouter();
  const [lightOn, setLightOn] = useState(false);
  const [pullOffset, setPullOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const pullStart = useRef({ x: 0, y: 0 });
  const pullOrigin = useRef({ x: 0, y: 0 });
  const pullActive = useRef(false);
  const [email, setEmail] = useState("pratama.apn@gmail.com");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function signIn(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const { data, error } = await createClient().auth.signInWithPassword({ email, password });
    if (error) {
      const message = error.message.toLowerCase().includes("email not confirmed") ? "Email belum dikonfirmasi. Buka tautan aktivasi terbaru dari email undangan Anda." : error.message;
      setError(message);
      setLoading(false);
      return;
    }
    if (data.user?.user_metadata?.must_change_password === true) router.replace("/update-password");
    else router.push("/dashboard");
    router.refresh();
  }

  const toggleLight = () => {
    setLightOn((value) => !value);
    setError("");
  };

  const handlePullStart = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    pullActive.current = true;
    pullStart.current = { x: e.clientX, y: e.clientY };
    pullOrigin.current = pullOffset;
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePullMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!pullActive.current) return;
    const dx = e.clientX - pullStart.current.x;
    const dy = e.clientY - pullStart.current.y;
    setPullOffset({
      x: Math.max(-78, Math.min(78, pullOrigin.current.x + dx)),
      y: Math.max(-24, Math.min(112, pullOrigin.current.y + dy)),
    });
  };

  const handlePullEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!pullActive.current) return;
    pullActive.current = false;
    setIsDragging(false);
    if (pullOffset.y >= 28) toggleLight();
    setPullOffset({ x: 0, y: 0 });
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  return (
    <main className={`lamp-login ${lightOn ? "is-lit" : "is-dark"}`}>
      <MolecularParticleField illuminated={lightOn} />
      {lightOn && <LoginFishField />}
      <motion.div className="room-glow" animate={{ opacity: lightOn ? 1 : 0 }} transition={{ duration: 1.05, ease: "easeInOut" }} />
      <div className="lamp-brand">
        <div className="lamp-brand-mark"><Package2 size={19} /></div>
        <div><b>SENAPHARM</b><span>UPTD PUSKESMAS SENAYANG</span></div>
      </div>

      <div className="lamp-stage">
        <section className="lamp-scene" aria-label="Lampu dan sakelar">
          <div className="scene-caption">
            <span className="scene-kicker">SMART PHARMACY INVENTORY</span>
            <h1>Persediaan terkendali.<br /><em>Pelayanan lebih pasti.</em></h1>
            <p>Ruang kerja farmasi digital UPTD Puskesmas Senayang.</p>
          </div>
          <motion.div className="lamp-beam" animate={{ opacity: lightOn ? .95 : 0, scaleY: lightOn ? 1 : .72 }} transition={{ duration: .95, ease: [0.22, 1, .36, 1] }} />
          <motion.div className="floor-glow" animate={{ opacity: lightOn ? .85 : 0, scale: lightOn ? 1 : .7 }} transition={{ duration: .9 }} />
          <div className="floor-line" />
          <div className={`floor-lamp ${lightOn ? "lamp-is-on" : "lamp-is-off"}`}>
            <motion.div className="lamp-shade" animate={{ filter: lightOn ? "brightness(1.35) drop-shadow(0 0 42px rgba(255,190,105,.9))" : "brightness(.30) drop-shadow(0 0 2px rgba(255,190,105,.08))" }} transition={{ duration: .75 }}>
              <span />
            </motion.div>
            <div className="lamp-neck" />
            <div className="lamp-joint" />
            <div className="lamp-pole" />
            <svg className={`lamp-switch-wire ${isDragging ? "cord-dragging" : ""}`} viewBox="0 0 280 300" aria-hidden="true"><path d={`M 122 104 C ${122 + pullOffset.x * 0.18} 145, ${145 + pullOffset.x * 0.72} ${170 + pullOffset.y * 0.45}, ${150 + pullOffset.x} ${206 + pullOffset.y}`} /></svg>
            <motion.button
              type="button"
              className={`lamp-pull ${isDragging ? "is-dragging" : ""}`}
              onPointerDown={handlePullStart}
              onPointerMove={handlePullMove}
              onPointerUp={handlePullEnd}
              onPointerCancel={handlePullEnd}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleLight(); } }}
              aria-label={lightOn ? "Tarik dan tahan tali ke bawah untuk mematikan lampu" : "Tarik dan tahan tali ke bawah untuk menyalakan lampu"}
              aria-pressed={lightOn}
              animate={{ x: pullOffset.x, y: pullOffset.y + (lightOn && !isDragging ? 3 : 0) }}
              transition={isDragging ? { duration: 0 } : { type: "spring", stiffness: 300, damping: 20 }}
              title={lightOn ? "Tarik ke bawah untuk mematikan lampu" : "Tarik ke bawah untuk menyalakan lampu"}
              style={{ touchAction: "none" }}
            ><span /></motion.button>
            <div className="lamp-base" />
          </div>
          <div className="lamp-instruction">
            <span className={lightOn ? "instruction-dot active" : "instruction-dot"} />
            {lightOn ? "LAMPU MENYALA · TARIK KEMBALI UNTUK MEMATIKAN" : "TARIK TALI SAKELAR UNTUK MENYALAKAN LAMPU"}
          </div>
        </section>

        <section className={`lamp-form-area ${lightOn ? "form-illuminated" : "form-in-dark"}`} aria-label="Formulir login">
          <AnimatePresence mode="wait">
            {lightOn ? (
              <motion.div key="login-card" className="lamp-login-card"
                initial={{ opacity: 0, y: 28, scale: .965, filter: "blur(12px)" }}
                animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
                exit={{ opacity: 0, y: 18, scale: .985, filter: "blur(10px)" }}
                transition={{ duration: .72, ease: [0.22, 1, .36, 1] }}>
                <div className="form-eyebrow">SENAPHARM ACCESS</div>
                <h2>Selamat datang.<br /><em>Senang melihat Anda kembali.</em></h2>
                <p className="form-subtitle">Masuk untuk melanjutkan ke ruang kerja farmasi.</p>
                <form onSubmit={signIn}>
                  <label htmlFor="login-email">EMAIL</label>
                  <div className="lamp-field"><Mail size={16} /><input id="login-email" type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required placeholder="nama@instansi.go.id" /></div>
                  <div className="lamp-label-row"><label htmlFor="login-password">PASSWORD</label><Link href="/forgot-password">Lupa password?</Link></div>
                  <div className="lamp-field"><LockKeyhole size={16} /><input id="login-password" type={show ? "text" : "password"} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required placeholder="Masukkan password" /><button type="button" className="lamp-eye" onClick={() => setShow(v => !v)} aria-label={show ? "Sembunyikan password" : "Tampilkan password"}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button></div>
                  {error && <div className="lamp-error" role="alert">{error}</div>}
                  <button className="lamp-submit" disabled={loading}>{loading ? <><LoadingDots label="Memverifikasi..." /> </> : <>Masuk ke Dashboard <span>→</span></>}</button>
                </form>
                <div className="lamp-secure"><ShieldCheck size={15} /> Login aman dengan Supabase Authentication</div>
                <div className="lamp-contact">Butuh akses? Hubungi administrator fasilitas Anda.</div>
              </motion.div>
            ) : (
              <motion.div key="dark-hint" className="dark-hint"
                initial={{ opacity: 0, filter: "blur(5px)" }}
                animate={{ opacity: .82, filter: "blur(0px)" }}
                exit={{ opacity: 0, filter: "blur(5px)" }}
                transition={{ duration: .45 }}>
                <Lightbulb size={26} strokeWidth={1.3} />
                <p>Ruang kerja Anda menunggu.</p>
                <span>Tarik sakelar lampu untuk membuka akses SENAPHARM.</span>
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      </div>
      <footer className="lamp-footer"><span>SMART INVENTORY · BETTER PHARMACY SERVICE</span><span>© 2026 SENAPHARM</span></footer>
    </main>
  );
}
