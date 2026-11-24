"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Package2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function UpdatePasswordPage() {
  const supabase = useMemo(() => createClient(), []);
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" && session) setReady(true);
    });
    supabase.auth.getSession().then(({ data }) => { if (data.session) setReady(true); });
    return () => subscription.unsubscribe();
  }, [supabase]);

  async function updatePassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError(""); setSuccess("");
    if (password.length < 8) { setError("Password minimal 8 karakter."); return; }
    if (password !== confirm) { setError("Konfirmasi password belum sama."); return; }
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (error) { setError(error.message); return; }
    setSuccess("Password berhasil diperbarui. Silakan masuk menggunakan password baru.");
    await supabase.auth.signOut();
  }

  return <main className="login-shell">
    <div className="login-art">
      <div className="art-top"><div className="brand-mark"><Package2 /></div><span>SMART PHARMACY <b>INVENTORY</b></span></div>
      <div className="art-copy"><div className="eyebrow"><i /> ACCOUNT SECURITY</div><h1>Buat password<br /><em>yang baru.</em></h1><p>Gunakan password yang kuat dan tidak digunakan pada layanan lain.</p></div>
      <div className="art-footer"><span>UPTD PUSKESMAS SENAYANG</span><span>© 2026 · SMART PHARMACY</span></div>
    </div>
    <section className="login-panel"><div className="login-card">
      <div className="mobile-brand"><div className="brand-mark"><Package2 /></div> SMART PHARMACY INVENTORY</div>
      <div className="welcome-tag">PENGATURAN PASSWORD</div><h2>Password baru</h2>
      <p className="muted">Buat password baru untuk akun Smart Pharmacy Inventory.</p>
      {!ready && <div className="error-box">Sesi pemulihan belum terdeteksi. Buka tautan terbaru dari email pemulihan. Jika tautan kedaluwarsa, minta tautan baru.</div>}
      <form onSubmit={updatePassword}>
        <label>Password baru</label><div className="field"><LockKeyhole /><input type={show?"text":"password"} value={password} onChange={e=>setPassword(e.target.value)} required minLength={8} placeholder="Minimal 8 karakter" /><button type="button" className="icon-button" onClick={()=>setShow(!show)}>{show?<EyeOff/>:<Eye/>}</button></div>
        <label>Konfirmasi password</label><div className="field"><LockKeyhole /><input type="password" value={confirm} onChange={e=>setConfirm(e.target.value)} required minLength={8} placeholder="Ulangi password baru" /></div>
        {error && <div className="error-box">{error}</div>}{success && <div className="success-box">{success}</div>}
        <button className="submit-button" disabled={!ready || loading || !!success}>{loading?"Menyimpan...":"Simpan password baru"} <ArrowRight /></button>
      </form>
      <div className="login-bottom"><Link className="text-button" href="/">Kembali ke halaman masuk</Link></div>
    </div></section>
  </main>;
}