-- ============================================================================
-- SICEKAS v3.0 - SUPABASE (POSTGRESQL) SCHEMA
-- Project: sicekas (yziuynztkwxaabisygng)
-- ============================================================================

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  no_urut INTEGER,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL DEFAULT 'bankot2026',
  nip TEXT UNIQUE NOT NULL,
  nip_full TEXT,
  nama TEXT NOT NULL,
  jabatan TEXT NOT NULL,
  golongan TEXT NOT NULL DEFAULT 'BLUD',
  role TEXT NOT NULL DEFAULT 'Petugas Puskesmas',
  avatar TEXT DEFAULT 'MF',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_sessions (
  token TEXT PRIMARY KEY,
  user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  nip TEXT,
  nama TEXT,
  role TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS jadwal_kegiatan (
  id TEXT PRIMARY KEY,
  tanggal DATE NOT NULL,
  bulan INTEGER NOT NULL,
  tahun INTEGER NOT NULL,
  nama_kegiatan TEXT NOT NULL,
  keterangan TEXT,
  lokasi TEXT,
  petugas_nip TEXT NOT NULL,
  petugas_nama TEXT NOT NULL,
  petugas_jabatan TEXT,
  rekan_kolaborasi TEXT,
  status TEXT NOT NULL DEFAULT 'Disetujui',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS kolaborasi_request (
  id TEXT PRIMARY KEY,
  from_nip TEXT NOT NULL,
  from_nama TEXT NOT NULL,
  from_jabatan TEXT,
  from_username TEXT,
  to_nip TEXT,
  to_nama TEXT NOT NULL,
  to_jabatan TEXT,
  to_username TEXT,
  tanggal DATE NOT NULL,
  bulan INTEGER NOT NULL,
  tahun INTEGER NOT NULL,
  no_kegiatan INTEGER NOT NULL,
  nama_kegiatan TEXT NOT NULL,
  keterangan TEXT,
  lokasi TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS poa_bulanan (
  id TEXT PRIMARY KEY,
  tanggal DATE,
  bulan INTEGER NOT NULL,
  tahun INTEGER NOT NULL,
  petugas_nip TEXT NOT NULL,
  petugas_nama TEXT NOT NULL,
  petugas_jabatan TEXT,
  program_kesehatan TEXT DEFAULT 'BOK Puskesmas',
  uraian_kegiatan TEXT NOT NULL,
  keterangan TEXT,
  target_sasaran TEXT,
  lokasi_pelaksanaan TEXT,
  vol_kegiatan INTEGER DEFAULT 1,
  satuan TEXT DEFAULT 'Kegiatan',
  anggaran_bok DOUBLE PRECISION DEFAULT 0,
  sumber_dana TEXT DEFAULT 'BOK Puskesmas',
  status TEXT DEFAULT 'Aktif',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tppol_jaspel (
  id TEXT PRIMARY KEY,
  bulan INTEGER NOT NULL,
  tahun INTEGER NOT NULL,
  petugas_nip TEXT NOT NULL,
  petugas_nama TEXT NOT NULL,
  petugas_jabatan TEXT NOT NULL,
  skor_kehadiran DOUBLE PRECISION DEFAULT 100.0,
  skor_pelayanan DOUBLE PRECISION DEFAULT 95.0,
  skor_administrasi DOUBLE PRECISION DEFAULT 90.0,
  skor_perilaku DOUBLE PRECISION DEFAULT 95.0,
  total_skor DOUBLE PRECISION DEFAULT 95.0,
  catatan TEXT,
  form_data TEXT,
  status_verifikasi TEXT DEFAULT 'Terverifikasi',
  verified_by TEXT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sppd_lpt (
  id TEXT PRIMARY KEY,
  no_surat TEXT NOT NULL,
  tanggal_surat DATE NOT NULL,
  petugas_nip TEXT NOT NULL,
  petugas_nama TEXT NOT NULL,
  maksud_perjalanan TEXT NOT NULL,
  tempat_tujuan TEXT NOT NULL,
  tanggal_berangkat DATE NOT NULL,
  tanggal_kembali DATE NOT NULL,
  lama_hari INTEGER DEFAULT 1,
  alat_angkut TEXT DEFAULT 'Kendaraan Pribadi / Umum',
  hasil_kegiatan TEXT,
  kendala_masalah TEXT,
  saran_tindak_lanjut TEXT,
  foto_dokumentasi TEXT,
  pengikut_data TEXT DEFAULT '[]',
  created_by_username TEXT,
  created_by_nama TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sppd_templates (
  id TEXT PRIMARY KEY,
  template_type TEXT NOT NULL DEFAULT 'sppd',
  nama_template TEXT NOT NULL,
  username TEXT NOT NULL,
  no_surat TEXT,
  tgl_berangkat TEXT,
  tgl_kembali TEXT,
  pegawai_nama TEXT,
  pegawai_nip TEXT,
  maksud_kegiatan TEXT,
  tempat_berangkat TEXT,
  tempat_tujuan TEXT,
  pengikut_data TEXT,
  lpt_data TEXT,
  dok_data TEXT,
  created_by_nama TEXT,
  is_favorite INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  timestamp TIMESTAMPTZ DEFAULT NOW(),
  user_nip TEXT,
  user_nama TEXT,
  category TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT,
  status TEXT DEFAULT 'SUCCESS',
  ip_address TEXT DEFAULT '127.0.0.1'
);

CREATE TABLE IF NOT EXISTS foto_upload_logs (
  id TEXT PRIMARY KEY,
  file_key TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_size BIGINT DEFAULT 0,
  mime_type TEXT DEFAULT 'image/jpeg',
  url TEXT NOT NULL,
  uploaded_by TEXT DEFAULT 'Petugas',
  uploaded_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pengajuan_cuti (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  petugas_nip TEXT NOT NULL,
  petugas_nama TEXT NOT NULL,
  jabatan TEXT,
  golongan TEXT,
  status_kepegawaian TEXT NOT NULL,
  is_asn INTEGER NOT NULL DEFAULT 0,
  jenis_cuti TEXT NOT NULL DEFAULT 'Cuti Tahunan',
  tanggal_mulai TEXT NOT NULL,
  tanggal_selesai TEXT NOT NULL,
  jumlah_hari INTEGER NOT NULL,
  tahun INTEGER NOT NULL,
  alasan TEXT,
  alamat_selama_cuti TEXT,
  no_hp TEXT,
  lampiran_url TEXT,
  status_acc TEXT NOT NULL DEFAULT 'Belum ACC Kepala Puskesmas',
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  catatan_acc TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cuti_penyesuaian (
  id TEXT PRIMARY KEY,
  tahun INTEGER NOT NULL,
  username TEXT NOT NULL,
  petugas_nip TEXT,
  petugas_nama TEXT,
  terpakai_awal INTEGER DEFAULT 0,
  carry_over_override INTEGER,
  catatan TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE jadwal_kegiatan ENABLE ROW LEVEL SECURITY;
ALTER TABLE kolaborasi_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE poa_bulanan ENABLE ROW LEVEL SECURITY;
ALTER TABLE tppol_jaspel ENABLE ROW LEVEL SECURITY;
ALTER TABLE sppd_lpt ENABLE ROW LEVEL SECURITY;
ALTER TABLE sppd_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE foto_upload_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE pengajuan_cuti ENABLE ROW LEVEL SECURITY;
ALTER TABLE cuti_penyesuaian ENABLE ROW LEVEL SECURITY;
