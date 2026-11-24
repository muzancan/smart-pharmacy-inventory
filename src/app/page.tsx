"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import { Activity, ArrowRight, Eye, EyeOff, HeartPulse, LockKeyhole, Mail, Package2, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("pratama.apn@gmail.com");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function signIn(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const { error } = await createClient().auth.signInWithPassword({ email, password });
    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }
    router.push("/dashboard");
    router.refresh();
  }

  return (
    <main className="login-shell">
      <div className="login-art">
        <div className="art-top"><div className="brand-mark"><Package2 /></div><span>SMART PHARMACY <b>INVENTORY</b></span></div>
        <div className="art-copy">
          <div className="eyebrow"><i /> DIGITAL PHARMACY OPERATIONS</div>
          <h1>Persediaan terkendali.<br /><em>Pelayanan lebih pasti.</em></h1>
          <p>Kelola obat dan BMHP dalam satu ruang kerja yang terintegrasi, akurat, dan mudah digunakan.</p>
          <div className="feature-pills"><span><ShieldCheck /> Audit trail</span><span><Activity /> Stok real-time</span><span><HeartPulse /> FEFO ready</span></div>
        </div>
        <div className="art-footer"><span>UPTD PUSKESMAS SENAYANG</span><span>© 2026 · SMART PHARMACY</span></div>
      </div>
      <section className="login-panel">
        <motion.div className="login-card" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .5 }}>
          <div className="mobile-brand"><div className="brand-mark"><Package2 /></div> SMART PHARMACY INVENTORY</div>
          <div className="welcome-tag">SELAMAT DATANG KEMBALI</div>
          <h2>Masuk ke akun Anda</h2>
          <p className="muted">Gunakan akun terdaftar untuk melanjutkan ke ruang kerja.</p>
          <form onSubmit={signIn}>
            <label>Email</label>
            <div className="field"><Mail /><input type="email" value={email} onChange={e => setEmail(e.target.value)} required placeholder="nama@instansi.go.id" /></div>
            <div className="label-row"><label>Password</label><Link className="text-button" href="/forgot-password">Lupa password?</Link></div>
            <div className="field"><LockKeyhole /><input type={show ? "text" : "password"} value={password} onChange={e => setPassword(e.target.value)} required placeholder="Masukkan password" /><button type="button" className="icon-button" onClick={() => setShow(!show)}>{show ? <EyeOff /> : <Eye />}</button></div>
            {error && <div className="error-box">{error}</div>}
            <button className="submit-button" disabled={loading}>{loading ? "Memverifikasi..." : "Masuk ke Dashboard"} <ArrowRight /></button>
          </form>
          <div className="secure-note"><ShieldCheck /> Login aman dengan Supabase Authentication</div>
          <div className="login-bottom">Butuh akses? Hubungi administrator fasilitas Anda.</div>
        </motion.div>
      </section>
    </main>
  );
}
