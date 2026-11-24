"use client";

import { useCallback, useEffect, useState } from "react";
import { MailPlus, RefreshCw, Save, ShieldCheck, UserRound, Users, Send } from "lucide-react";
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
    e.preventDefault(); setError(""); setMessage(""); setInviting(true);
    const { data, error: inviteError } = await createClient().functions.invoke("admin-invite-user", {
      body: { email: inviteEmail, full_name: inviteName, role: inviteRole },
    });
    if (inviteError || data?.error) {
      setError(data?.error || inviteError?.message || "Undangan gagal dikirim.");
    } else {
      setMessage("Undangan berhasil dikirim ke " + inviteEmail + ". Minta pengguna memeriksa inbox dan folder spam.");
      setInviteEmail(""); setInviteName(""); setInviteRole("apoteker"); setInviteOpen(false);
      await loadUsers();
    }
    setInviting(false);
  }

  const activeCount = users.filter((u) => u.active).length;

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
          <div className="invite-form-head"><div><b>Undang pengguna baru</b><p>Undangan akan dikirim melalui email untuk membuat password akun.</p></div><button type="button" className="invite-close" onClick={() => setInviteOpen(false)} aria-label="Tutup">×</button></div>
          <div className="invite-fields">
            <label>Nama lengkap<input value={inviteName} onChange={(e) => setInviteName(e.target.value)} required minLength={2} maxLength={120} placeholder="Nama petugas" /></label>
            <label>Email aktif<input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} required placeholder="nama@contoh.com" /></label>
            <label>Role awal<select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}>{Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          </div>
          <div className="invite-form-footer"><span>Pengguna akan terhubung otomatis ke fasilitas ini.</span><button className="users-invite-button" type="submit" disabled={inviting}><Send /> {inviting ? "Mengirim..." : "Kirim Undangan"}</button></div>
        </form>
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
                        <td><button className="user-save" disabled={!changed || saving === u.user_id} onClick={() => void saveUser(u.user_id)}>{saving === u.user_id ? "Menyimpan..." : <><Save /> Simpan</>}</button></td>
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