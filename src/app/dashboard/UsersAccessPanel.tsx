"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Save, ShieldCheck, UserRound, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type FacilityUser = {
  user_id: string;
  email: string | null;
  full_name: string | null;
  role: string;
  active: boolean;
  facility_id: string;
  created_at: string;
};

type Draft = { role: string; active: boolean };

const roleLabels: Record<string, string> = {
  admin: "Administrator",
  apoteker: "Apoteker",
  petugas_gudang: "Petugas Gudang",
  viewer: "Viewer (hanya lihat)",
};

export default function UsersAccessPanel() {
  const [users, setUsers] = useState<FacilityUser[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError("");
    setMessage("");
    const { data, error: loadError } = await createClient().rpc("admin_list_facility_users");
    if (loadError) {
      setError(loadError.message || "Tidak dapat memuat daftar pengguna.");
      setUsers([]);
    } else {
      const rows = (data || []) as FacilityUser[];
      setUsers(rows);
      setDrafts(Object.fromEntries(rows.map((u) => [u.user_id, { role: u.role, active: u.active }])));
    }
    setLoading(false);
  }, []);

  useEffect(() => { void loadUsers(); }, [loadUsers]);

  function changeDraft(userId: string, patch: Partial<Draft>) {
    setDrafts((current) => ({
      ...current,
      [userId]: { ...(current[userId] || { role: "viewer", active: true }), ...patch },
    }));
  }

  async function saveUser(userId: string) {
    const draft = drafts[userId];
    if (!draft) return;
    setSaving(userId);
    setError("");
    setMessage("");
    const { error: saveError } = await createClient().rpc("admin_update_facility_user", {
      p_user_id: userId,
      p_role: draft.role,
      p_active: draft.active,
    });
    if (saveError) {
      setError(saveError.message || "Perubahan akses gagal disimpan.");
    } else {
      setUsers((current) => current.map((u) => u.user_id === userId ? { ...u, ...draft } : u));
      setMessage("Hak akses pengguna berhasil diperbarui.");
    }
    setSaving(null);
  }

  const activeCount = users.filter((u) => u.active).length;

  return (
    <section className="panel users-panel">
      <div className="users-toolbar">
        <div><h3>Daftar pengguna fasilitas</h3><p>Profil pengguna UPTD Puskesmas Senayang dari Supabase.</p></div>
        <button className="users-refresh" onClick={() => void loadUsers()} disabled={loading}><RefreshCw /> Muat ulang</button>
      </div>

      {error && <div className="users-alert error" role="alert">{error}</div>}
      {message && <div className="users-alert success" role="status">{message}</div>}

      {loading ? <div className="users-loading">Memuat pengguna dari Supabase...</div> : (
        <>
          <div className="users-summary">
            <div className="users-summary-icon"><Users /></div>
            <div><b>{users.length} akun terdaftar</b><small>Dalam fasilitas yang sama</small></div>
            <div className="users-summary-count"><b>{activeCount}</b><small>Aktif</small></div>
          </div>

          {users.length === 0 ? (
            <div className="users-empty"><UserRound /><b>Belum ada profil pengguna</b><p>Pastikan akun sudah memiliki profil pada tabel profiles dan berada pada fasilitas ini.</p></div>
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
                        <td>
                          <select aria-label={"Role " + (u.email || u.user_id)} value={draft.role} onChange={(e) => changeDraft(u.user_id, { role: e.target.value })}>
                            {Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                          </select>
                        </td>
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

      <div className="users-footnote"><ShieldCheck /><span>Hanya administrator aktif pada fasilitas yang sama yang dapat mengubah role dan status. Administrator tidak dapat menonaktifkan atau menurunkan role akunnya sendiri.</span></div>
      <div className="users-invite-note"><b>Penambahan akun baru</b><p>Undangan akun belum diaktifkan. Pembuatan akun harus melalui alur server yang aman dan tidak boleh menggunakan service-role key di browser.</p></div>
    </section>
  );
}
