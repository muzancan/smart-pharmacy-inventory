"use client";

import { useCallback, useEffect, useState } from "react";
import { MailPlus, RefreshCw, Save, ShieldCheck, UserRound, Users, Send, Copy, Check, KeyRound, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type FacilityUser = {
  user_id: string; email: string | null; full_name: string | null;
  role: string; active: boolean; facility_id: string; created_at: string;
};
type Draft = { role: string; active: boolean };

const roleLabels: Record<string, string> = {
  admin: "Administrator", apoteker: "Apoteker",
  petugas_gudang: "Petugas Gudang", viewer: "Viewer (hanya lihat)",
};

export default function UsersAccessPanel() {
  const [users, setUsers] = useState<FacilityUser[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState("apoteker");
  const [inviting, setInviting] = useState(false);
  const [issuedCredential, setIssuedCredential] = useState<{ email: string; full_name: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true); setError(""); setMessage("");
    const { data, error: loadError } = await createClient().rpc("admin_list_facility_users");
    if (loadError) { setError(loadError.message || "Tidak dapat memuat daftar pengguna."); setUsers([]); }
    else {
      const rows = (data || []) as FacilityUser[];
      setUsers(rows);
      setDrafts(Object.fromEntries(rows.map((u) => [u.user_id, { role: u.role, active: u.active }])));
    }
    setLoading(false);
  }, []);

  useEffect(() => { void loadUsers(); }, [loadUsers]);

  function changeDraft(userId: string, patch: Partial<Draft>) {
    setDrafts((current) => ({ ...current, [userId]: { ...(current[userId] || { role: "viewer", active: true }), ...patch } }));
  }

  async function saveUser(userId: string) {
    const draft = drafts[userId]; if (!draft) return;
    setSaving(userId); setError(""); setMessage("");
    const { error: saveError } = await createClient().rpc("admin_update_facility_user", {
      p_user_id: userId, p_role: draft.role, p_active: draft.active,
    });
    if (saveError) setError(saveError.message || "Perubahan akses gagal disimpan.");
    else {
      setUsers((current) => current.map((u) => u.user_id === userId ? { ...u, ...draft } : u));
      setMessage("Hak akses pengguna berhasil diperbarui.");
    }
    setSaving(null);
  }

  async function sendInvite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError(""); setMessage(""); setIssuedCredential(null); setCopied(false); setInviting(true);
    const { data, error: inviteError } = await createClient().functions.invoke("admin-invite-user", {
      body: { email: inviteEmail, full_name: inviteName, role: inviteRole },
    });
    if (inviteError || data?.error) {
      setError(data?.error || inviteError?.message || "Undangan gagal dikirim.");
    } else {
      if (!data?.temporary_password) { setError("Undangan terkirim tetapi password sementara tidak diterima. Hubungi administrator sistem."); }
      else {
        setIssuedCredential({ email: data.email || inviteEmail, full_name: data.full_name || inviteName, password: data.temporary_password });
        setMessage("Undangan email berhasil dikirim. Password sementara tersedia di bawah; sampaikan secara pribadi kepada pengguna.");
        setInviteEmail(""); setInviteName(""); setInviteRole("apoteker"); setInviteOpen(false);
        await loadUsers();
      }
    }
    setInviting(false);
  }

  const activeCount = users.filter((u) => u.active).length;

  async function deleteUser(user: FacilityUser) {
    if (user.role === "admin") { setError("Role Administrator tidak dapat dihapus melalui fitur ini."); return; }
    const label = user.full_name || user.email || user.user_id;
    if (!window.confirm('Hapus pengguna "' + label + '"? Akun login dan profil akses fasilitas akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.')) return;
    setDeleting(user.user_id); setError(""); setMessage("");
    const { data, error: deleteError } = await createClient().functions.invoke("admin-delete-facility-user", { body: { user_id: user.user_id } });
    if (deleteError || data?.error || !data?.success) setError(data?.error || deleteError?.message || "Pengguna gagal dihapus.");
    else {
      setUsers((current) => current.filter((item) => item.user_id !== user.user_id));
      setDrafts((current) => { const next = { ...current }; delete next[user.user_id]; return next; });
      setMessage("Pengguna " + label + " berhasil dihapus.");
    }
    setDeleting(null);
  }

  async function copyCredential() {
    if (!issuedCredential) return;
    const text = `Akses SENAPHARM
Email: ${issuedCredential.email}
Password sementara: ${issuedCredential.password}
Login: https://smart-pharmacy-inventory-alpha.vercel.app
Setelah login, segera ganti password.`;
    try { await navigator.clipboard.writeText(text); setCopied(true); }
    catch { setError("Clipboard tidak tersedia. Salin password secara manual."); }
  }

  return (
    <section className="panel users-panel">
      <div className="users-toolbar">
        <div><h3>Daftar pengguna fasilitas</h3><p>Profil pengguna UPTD Puskesmas Senayang dari Supabase.</p></div>
        <div className="users-toolbar-actions">
          <button className="users-refresh" onClick={() => void loadUsers()} disabled={loading}><RefreshCw /> Muat ulang</button>
          <button className="users-invite-button" onClick={() => { setInviteOpen((v) => !v); setError(""); }}><MailPlus /> Undang Pengguna</button>
        </div>
      </div>

      {error && <div className="users-alert error" role="alert">{error}</div>}
      {message && <div className="users-alert success" role="status">{message}</div>}

      {inviteOpen && (
        <form className="invite-form" onSubmit={sendInvite}>
          <div className="invite-form-head"><div><b>Undang pengguna baru</b><p>Email undangan dikirim otomatis dan password sementara dibuat khusus untuk akun ini.</p></div><button type="button" className="invite-close" onClick={() => setInviteOpen(false)} aria-label="Tutup">×</button></div>
          <div className="invite-fields">
            <label>Nama lengkap<input value={inviteName} onChange={(e) => setInviteName(e.target.value)} required minLength={2} maxLength={120} placeholder="Nama petugas" /></label>
            <label>Email aktif<input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} required placeholder="nama@contoh.com" /></label>
            <label>Role awal<select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}>{Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          </div>
          <div className="invite-form-footer"><span>Pengguna akan terhubung otomatis ke fasilitas ini.</span><button className="users-invite-button" type="submit" disabled={inviting}><Send /> {inviting ? "Mengirim..." : "Kirim Undangan"}</button></div>
        </form>
      )}

      {issuedCredential && (
        <div className="issued-credential" role="status">
          <div className="issued-credential-head"><KeyRound /><div><b>Akun berhasil dibuat</b><small>Password sementara hanya ditampilkan pada sesi ini. Bagikan melalui kanal pribadi.</small></div></div>
          <div className="issued-credential-row"><span>Nama</span><b>{issuedCredential.full_name}</b></div>
          <div className="issued-credential-row"><span>Email</span><b>{issuedCredential.email}</b></div>
          <div className="issued-credential-password"><span>Password sementara</span><strong>{issuedCredential.password}</strong></div>
          <button type="button" className="users-invite-button credential-copy" onClick={() => void copyCredential()}>{copied ? <Check /> : <Copy />}{copied ? "Tersalin" : "Salin data akses"}</button>
          <p>Pengguna harus membuka email undangan untuk mengaktifkan akun, lalu mengganti password sementara setelah masuk.</p>
        </div>
      )}

      {loading ? <div className="users-loading">Memuat pengguna dari Supabase...</div> : (
        <>
          <div className="users-summary">
            <div className="users-summary-icon"><Users /></div>
            <div><b>{users.length} akun terdaftar</b><small>Dalam fasilitas yang sama</small></div>
            <div className="users-summary-count"><b>{activeCount}</b><small>Aktif</small></div>
          </div>
          {users.length === 0 ? (
            <div className="users-empty"><UserRound /><b>Belum ada profil pengguna</b><p>Undang pengguna baru untuk mulai memberikan akses aplikasi.</p></div>
          ) : (
            <div className="users-table-wrap">
              <table className="users-table">
                <thead><tr><th>Pengguna</th><th>Role</th><th>Status</th><th>Aksi</th></tr></thead>
                <tbody>
                  {users.map((u) => {
                    const draft = drafts[u.user_id] || { role: u.role, active: u.active };
                    const changed = draft.role !== u.role || draft.active !== u.active;
                    return (
                      <tr key={u.user_id}>
                        <td><div className="user-cell"><span className="user-avatar">{(u.full_name || u.email || "U").slice(0, 1).toUpperCase()}</span><span><b>{u.full_name || "Nama belum diisi"}</b><small>{u.email || u.user_id}</small></span></div></td>
                        <td><select aria-label={"Role " + (u.email || u.user_id)} value={draft.role} onChange={(e) => changeDraft(u.user_id, { role: e.target.value })}>{Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></td>
                        <td><label className="user-active-toggle"><input type="checkbox" checked={draft.active} onChange={(e) => changeDraft(u.user_id, { active: e.target.checked })} /><span>{draft.active ? "Aktif" : "Nonaktif"}</span></label></td>
                        <td><div className="user-row-actions"><button className="user-save" disabled={!changed || saving === u.user_id || deleting === u.user_id} onClick={() => void saveUser(u.user_id)}>{saving === u.user_id ? "Menyimpan..." : <><Save /> Simpan</>}</button>{u.role !== "admin" && <button type="button" className="user-delete" disabled={deleting === u.user_id || saving === u.user_id} onClick={() => void deleteUser(u)} aria-label={"Hapus " + (u.full_name || u.email || "pengguna")} title="Hapus pengguna">{deleting === u.user_id ? <span>Menghapus...</span> : <><Trash2 /> Hapus</>}</button>}</div></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <div className="users-footnote"><ShieldCheck /><span>Hanya administrator aktif pada fasilitas yang sama yang dapat mengundang pengguna dan mengubah role/status. Kunci rahasia Supabase hanya digunakan di sisi server.</span></div>
    </section>
  );
}