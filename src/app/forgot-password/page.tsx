"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Mail, Package2, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("pratama.apn@gmail.com");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function sendReset(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true); setError(""); setMessage("");
    const redirectTo = `${window.location.origin}/update-password`;
    const { error } = await createClient().auth.resetPasswordForEmail(email, { redirectTo });
    setLoading(false);
    if (error) { setError(error.message); return; }
    setMessage("Jika alamat email terdaftar, tautan pemulihan akan dikirim. Periksa kotak masuk dan folder Spam.");
  }

  return <main className="login-shell">
    <div className="login-art">
      <div className="art-top"><div className="brand-mark"><Package2 /></div><span>SMART PHARMACY <b>INVENTORY</b></span></div>
      <div className="art-copy"><div className="eyebrow"><i /> ACCOUNT SECURITY</div><h1>Akses akun<br /><em>kembali aman.</em></h1><p>Gunakan email akun terdaftar untuk menerima tautan pemulihan password.</p><div className="feature-pills"><span><ShieldCheck /> Pemulihan aman</span></div></div>
      <div className="art-footer"><span>UPTD PUSKESMAS SENAYANG</span><span>© 2026 · SMART PHARMACY</span></div>
    </div>
    <section className="login-panel"><div className="login-card">
      <div className="mobile-brand"><div className="brand-mark"><Package2 /></div> SMART PHARMACY INVENTORY</div>
      <div className="welcome-tag">PEMULIHAN AKUN</div><h2>Lupa password?</h2>
      <p className="muted">Masukkan email akun Anda. Kami akan mengirim tautan untuk membuat password baru.</p>
      <form onSubmit={sendReset}><label>Email</label><div className="field"><Mail /><input type="email" value={email} onChange={e=>setEmail(e.target.value)} required placeholder="nama@instansi.go.id" /></div>
        {error && <div className="error-box">{error}</div>}{message && <div className="success-box">{message}</div>}
        <button className="submit-button" disabled={loading}>{loading ? "Mengirim..." : "Kirim tautan pemulihan"} <ArrowRight /></button>
      </form>
      <div className="secure-note"><ShieldCheck /> Tautan pemulihan hanya dapat digunakan melalui email Anda.</div>
      <div className="login-bottom"><Link className="text-button" href="/"><ArrowLeft size={14} /> Kembali ke halaman masuk</Link></div>
    </div></section>
  </main>;
}