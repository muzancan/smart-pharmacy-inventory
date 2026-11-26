"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Package2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function UpdatePasswordPage() {
  const supabase = useMemo(() => createClient(), []);
  const started = useRef(false);
  const [ready, setReady] = useState(false);
  const [flow, setFlow] = useState<"activation" | "recovery">("recovery");
  const [checking, setChecking] = useState(true);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    let alive = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!alive) return;
      if ((event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") && session) {
        setReady(true);
        setChecking(false);
        setError("");
      }
    });

    async function establishRecoverySession() {
      if (started.current) return;
      started.current = true;
      const url = new URL(window.location.href);
      const activationFlow = url.searchParams.get("flow") === "activation";
      setFlow(activationFlow ? "activation" : "recovery");
      const code = url.searchParams.get("code");
      const tokenHash = url.searchParams.get("token_hash");
      const tokenType = url.searchParams.get("type");

      // Supabase email templates may send a token_hash instead of a PKCE code.
      if (tokenHash && (tokenType === "recovery" || tokenType === "email" || tokenType === "invite")) {
        const { data, error } = await supabase.auth.verifyOtp({
          token_hash: tokenHash,
          type: tokenType === "invite" ? "invite" : tokenType === "email" ? "email" : "recovery",
        });
        if (!alive) return;
        if (error || !data.session) {
          setError(activationFlow ? "Tautan aktivasi tidak valid atau sudah kedaluwarsa. Minta administrator mengirim undangan baru." : "Tautan pemulihan tidak valid atau sudah kedaluwarsa. Minta tautan pemulihan baru.");
        } else {
          setReady(true);
          window.history.replaceState({}, document.title, "/update-password");
        }
        setChecking(false);
        return;
      }

      if (code) {
        const { data, error } = await supabase.auth.exchangeCodeForSession(code);
        if (!alive) return;
        if (error || !data.session) setError(activationFlow ? "Tautan aktivasi tidak dapat diverifikasi atau sudah digunakan. Minta administrator mengirim undangan baru." : "Tautan pemulihan tidak dapat diverifikasi atau sudah kedaluwarsa. Minta tautan pemulihan baru.");
        else {
          setReady(true);
          window.history.replaceState({}, document.title, "/update-password");
        }
        setChecking(false);
        return;
      }

      // Support legacy implicit-flow recovery links carrying tokens in the URL hash.
      const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
      if (hash.get("access_token") && hash.get("refresh_token")) {
        const { error } = await supabase.auth.setSession({
          access_token: hash.get("access_token")!,
          refresh_token: hash.get("refresh_token")!,
        });
        if (!alive) return;
        if (error) setError(activationFlow ? "Tautan aktivasi tidak valid atau sudah kedaluwarsa. Minta administrator mengirim undangan baru." : "Tautan pemulihan tidak valid atau sudah kedaluwarsa. Minta tautan pemulihan baru.");
        else setReady(true);
        setChecking(false);
        return;
      }

      const { data } = await supabase.auth.getSession();
      if (!alive) return;
      if (data.session) setReady(true);
      else setError(activationFlow ? "Sesi aktivasi belum terdeteksi. Buka tautan undangan terbaru dari email Anda." : "Sesi pemulihan belum terdeteksi. Buka tautan terbaru dari email pemulihan.");
      setChecking(false);
    }

    establishRecoverySession();
    return () => { alive = false; subscription.unsubscribe(); };
  }, [supabase]);

  async function updatePassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError(""); setSuccess("");
    if (!ready) { setError(flow === "activation" ? "Sesi aktivasi belum aktif. Minta undangan baru kepada administrator." : "Sesi pemulihan belum aktif. Minta tautan pemulihan baru."); return; }
    if (password.length < 8) { setError("Password minimal 8 karakter."); return; }
    if (password !== confirm) { setError("Konfirmasi password belum sama."); return; }
    setLoading(true);
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) { setLoading(false); setError("Sesi akun tidak ditemukan. Silakan buka kembali tautan undangan atau pemulihan."); return; }
    const { error } = await supabase.auth.updateUser({ password, data: { ...userData.user.user_metadata, must_change_password: false } });
    setLoading(false);
    if (error) { setError(error.message); return; }
    setSuccess(flow === "activation" ? "Aktivasi akun berhasil. Password sudah dibuat. Silakan masuk ke SENAPHARM." : "Password berhasil diperbarui. Silakan masuk menggunakan password baru.");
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
      <div className="welcome-tag">{flow === "activation" ? "AKTIVASI AKUN" : "PEMULIHAN PASSWORD"}</div><h2>{flow === "activation" ? "Aktifkan akun" : "Password baru"}</h2>
      <p className="muted">{flow === "activation" ? "Verifikasi undangan dan buat password untuk mulai menggunakan SENAPHARM." : "Buat password baru untuk akun Smart Pharmacy Inventory."}</p>
      {checking && <div className="secure-note">{flow === "activation" ? "Memverifikasi undangan akun..." : "Memverifikasi tautan pemulihan..."}</div>}
      {!ready && !checking && <div className="error-box">{error || "Sesi pemulihan belum terdeteksi. Minta tautan baru."}</div>}
      <form onSubmit={updatePassword}>
        <label>Password baru</label><div className="field"><LockKeyhole /><input type={show?"text":"password"} value={password} onChange={e=>setPassword(e.target.value)} required minLength={8} placeholder="Minimal 8 karakter" /><button type="button" className="icon-button" onClick={()=>setShow(!show)}>{show?<EyeOff/>:<Eye/>}</button></div>
        <label>Konfirmasi password</label><div className="field"><LockKeyhole /><input type="password" value={confirm} onChange={e=>setConfirm(e.target.value)} required minLength={8} placeholder="Ulangi password baru" /></div>
        {error && ready && <div className="error-box">{error}</div>}{success && <div className="success-box">{success}</div>}
        <button className="submit-button" disabled={!ready || loading || !!success}>{loading?"Menyimpan...":"Simpan password baru"} <ArrowRight /></button>
      </form>
      <div className="login-bottom"><Link className="text-button" href="/">Kembali ke halaman masuk</Link></div>
    </div></section>
  </main>;
}
