// ============================================================================
// SICEKAS v2.0 - CLOUDFLARE PAGES FUNCTIONS (EDGE REST API GATEWAY)
// Database Engine: Cloudflare D1 (Serverless SQLite)
// ============================================================================

import { isSupabaseConfigured, supabaseRequest } from './_supabase.js';

const jsonResponse = (data, status = 200, extraHeaders = {}) => {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': 'https://sicekas.web.id',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      ...extraHeaders
    }
  });
};

const parseSessionCookie = (request) => {
  const raw = request.headers.get('Cookie') || '';
  const match = raw.match(/(?:^|;\s*)sicekas_session=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
};

const getSessionTokenFromRequest = (request) => {
  const auth = request.headers.get('Authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) {
    const t = auth.slice(7).trim();
    if (t) return t;
  }
  return parseSessionCookie(request);
};

const generateSessionToken = () => {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
};

const hasTraversal = (key) => {
  if (typeof key !== 'string') return true;
  if (key.includes('\0')) return true;
  return key.split('/').some(seg => seg === '..');
};

const toHex = (buf) => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex) => new Uint8Array((hex.match(/.{1,2}/g) || []).map(h => parseInt(h, 16)));

const hashPasswordPBKDF2 = async (password) => {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  return `pbkdf2$${toHex(salt)}$${toHex(bits)}`;
};

const verifyPassword = async (password, storedHash) => {
  if (!password || !storedHash) return { valid: false, needsUpgrade: false };
  if (String(storedHash).startsWith('pbkdf2$')) {
    const parts = String(storedHash).split('$');
    if (parts.length !== 3) return { valid: false, needsUpgrade: false };
    const salt = fromHex(parts[1]);
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
    const derived = toHex(bits);
    if (derived.length !== parts[2].length) return { valid: false, needsUpgrade: false };
    let diff = 0;
    for (let i = 0; i < derived.length; i++) diff |= derived.charCodeAt(i) ^ parts[2].charCodeAt(i);
    return { valid: diff === 0, needsUpgrade: false };
  }
  // Legacy plaintext compatibility: auto-upgrade to PBKDF2 upon successful login
  return { valid: storedHash === String(password), needsUpgrade: true };
};

const OFFICIAL_39_USERS = [
  [1, 'rina', 'bankot2026', '19740404 201411 2 001', 'NIP. 19740404 201411 2 001', 'dr. Rina Indriati', 'Kepala Puskesmas', 'III/d', 'Kepala Puskesmas', 'RI'],
  [2, 'teti', 'bankot2026', '19750816 200701 2 012', 'NIP. 19750816 200701 2 012', 'Teti Nuryati, S.Keb, Bdn', 'Satker/Bidan Mahir', 'III/b', 'PJ Klaster', 'TN'],
  [3, 'satrianita', 'bankot2026', '19730908 199403 2 006', 'NIP. 19730908 199403 2 006', 'Satrianita, SKM', 'Sanitarian Ahli Muda', 'IV/b', 'Admin', 'SN'],
  [4, 'asepyanto', 'bankot2026', '19690623 199103 1 002', 'NIP. 19690623 199103 1 002', 'Asep Yanto, AMKG', 'Perawat Gigi Penyelia', 'III/d', 'Petugas Puskesmas', 'AY'],
  [5, 'yayat', 'bankot2026', '19690613 198903 2 005', 'NIP. 19690613 198903 2 005', 'N. Yayat Rohayati, AM.Keb', 'Bidan Penyelia', 'III/d', 'Petugas Puskesmas', 'YR'],
  [6, 'tetimulyati', 'bankot2026', '19680825 199003 2 008', 'NIP. 19680825 199003 2 008', 'Rd Teti Mulyati, Amd.Kep', 'Perawat Penyelia', 'III/d', 'Petugas Puskesmas', 'TM'],
  [7, 'indri', 'bankot2026', '19681004 199103 2 007', 'NIP. 19681004 199103 2 007', 'Indri Yusiana, Amd.Kep', 'Perawat Penyelia', 'III/d', 'Petugas Puskesmas', 'IY'],
  [8, 'santi', 'bankot2026', '19781014 200501 2 007', 'NIP. 19781014 200501 2 007', 'Santi Sentri Yanti, S.Keb', 'Bidan Pelaksana', 'III/d', 'Petugas Puskesmas', 'SS'],
  [9, 'imas', 'bankot2026', '19690524 200604 2 004', 'NIP. 19690524 200604 2 004', 'Imas Winarti, AM.Keb', 'Bidan Pelaksana', 'III/a', 'Petugas Puskesmas', 'IW'],
  [10, 'eva', 'bankot2026', '19840508 201704 2 011', 'NIP. 19840508 201704 2 011', 'Eva Farida, S.Keb', 'Bidan Mahir', 'III/a', 'Petugas Puskesmas', 'EF'],
  [11, 'nengyulia', 'bankot2026', '19860725 201704 2 007', 'NIP. 19860725 201704 2 007', 'Neng Yulia Ernawati, S.Keb', 'Bidan Pelaksana', 'III/a', 'Petugas Puskesmas', 'NY'],
  [12, 'evasolina', 'bankot2026', '19821219 201704 2 003', 'NIP. 19821219 201704 2 003', 'Eva Solina, S.Keb', 'Bidan Pelaksana', 'III/a', 'Petugas Puskesmas', 'ES'],
  [13, 'riza', 'bankot2026', '19910127 202203 2 010', 'NIP. 19910127 202203 2 010', 'Riza Nur Multiani, A.Md.AK', 'Penata Laboratorium Kesehatan Terampil', 'II/c', 'Petugas Puskesmas', 'RN'],
  [14, 'drg_regina', 'bankot2026', '19930805 202505 2 002', 'NIP. 19930805 202505 2 002', 'drg. Regina Desi Gresiana Simamora', 'Dokter Gigi Ahli Pertama', 'III/b', 'Petugas Puskesmas', 'RG'],
  [15, 'nurul', 'bankot2026', '20001224 202505 2 002', 'NIP. 20001224 202505 2 002', 'Nurul Hidayah, Amd.Kes', 'Terapis Gigi dan Mulut Terampil', 'II/c', 'Petugas Puskesmas', 'NH'],
  [16, 'dadi', 'bankot2026', '19840525 202221 1 001', 'NIP. 19840525 202221 1 001', 'Dadi Permadi, SKM', 'Penyuluh Kesehatan Ahli Pertama', 'IX', 'PJ Klaster', 'DP'],
  [17, 'anisa', 'bankot2026', '19880321 202321 2 001', 'NIP. 19880321 202321 2 001', 'Anisa Rohmatunisa, AM.Keb', 'Bidan Terampil', 'VII', 'Petugas Puskesmas', 'AR'],
  [18, 'nina', 'bankot2026', '19960728 202321 2 005', 'NIP. 19960728 202321 2 005', 'Nina Mariyana, Amd.Kep', 'Perawat Terampil', 'VII', 'Petugas Puskesmas', 'NM'],
  [19, 'sheila', 'bankot2026', '19930713 202321 2 003', 'NIP. 19930713 202321 2 003', 'Sheila Nurlaila, A.Md.Gz', 'Nutrisionis Terampil', 'VII', 'Petugas Puskesmas', 'SN'],
  [20, 'debby', 'bankot2026', '19921004 202521 2 044', 'NIP. 19921004 202521 2 044', 'Debby Nadia Lofika, S.Farm. Apt', 'Apoteker', 'IX', 'Petugas Puskesmas', 'DL'],
  [21, 'lutfiyatun', 'bankot2026', '873.3204.10.02.005', 'NRP. 873.3204.10.02.005', 'Lutfiyatun Oktaviana, S.Kep.Ners', 'Perawat', 'PPTK PW', 'Petugas Puskesmas', 'LO'],
  [22, 'dr_dinar', 'bankot2026', '873.3204.07.05.005', 'NRP. 873.3204.07.05.005', 'dr. Dinar Dwi Restika Agustin', 'Dokter Umum', 'BLUD', 'Petugas Puskesmas', 'DD'],
  [23, 'dr_putri', 'bankot2026', '873.3204.08.06.029', 'NRP. 873.3204.08.06.029', 'dr. Putri Tasya Afifah', 'Dokter Umum', 'BLUD', 'Petugas Puskesmas', 'PT'],
  [24, 'drg_intan', 'bankot2026', '873.3204.08.06.019', 'NRP. 873.3204.08.06.019', 'drg. Intan Nur Atsila', 'Dokter Gigi', 'BLUD', 'Petugas Puskesmas', 'IN'],
  [25, 'rini', 'bankot2026', '873.06.02.021', 'NRP. 873.06.02.021', 'Rini Julianti, SE', 'Akuntan', 'BLUD', 'Petugas Puskesmas', 'RJ'],
  [26, 'andriana', 'bankot2026', '873.120.10.03', 'NRP. 873.120.10.03', 'Andriana Mahardhytia, Amd.Kes', 'Rekam Medis', 'BLUD', 'Petugas Puskesmas', 'AM'],
  [27, 'dilla', 'bankot2026', '873.3204.13.03.012', 'NRP. 873.3204.13.03.012', 'Dilla Anggraeni Pratiwi, A.Md.Akun', 'Admin BOK', 'BLUD', 'Admin', 'DA'],
  [28, 'ozie', 'bankot2026', '873.3204.16.02.008', 'NRP. 873.3204.16.02.008', 'Mochamad Fauzie, S.Gz', 'Nutrisionis', 'BLUD', 'Super Admin', 'MF'],
  [29, 'ilham', 'bankot2026', '873.3204.11.06.011', 'NRP. 873.3204.11.06.011', 'Ilham Ardiansyah Isnandar, SKM', 'Epidemiolog', 'BLUD', 'Petugas Puskesmas', 'IA'],
  [30, 'rian', 'bankot2026', '873.3204.12.06.007', 'NRP. 873.3204.12.06.007', 'Rian Sidik Sudiana, Amd.Kes', 'Rekam Medis', 'BLUD', 'Petugas Puskesmas', 'RS'],
  [31, 'fahri', 'bankot2026', '873.3204.13.07.037', 'NRP. 873.3204.13.07.037', 'Fahri Dzulfikar Rismayanto, A.Md. Bns', 'Admin BLUD', 'BLUD', 'Admin', 'FD'],
  [32, 'mutiara', 'bankot2026', '873.3204.05.05.005', 'NRP. 873.3204.05.05.005', 'Mutiara Sofiatussirri, Amd.', 'ATLM', 'BLUD', 'Petugas Puskesmas', 'MS'],
  [33, 'faridz', 'bankot2026', '873.3204.14.05.040', 'NRP. 873.3204.14.05.040', 'Muhamad Faridz Alparizy, Amd.Kep', 'Perawat', 'BLUD', 'Petugas Puskesmas', 'FA'],
  [34, 'nengsafitri', 'bankot2026', '873.3204.09.06.106', 'NRP. 873.3204.09.06.106', 'Neng Safitri Nur Ladyawati, AM.Keb', 'Bidan Desa', 'BLUD', 'Petugas Puskesmas', 'NS'],
  [35, 'dani', 'bankot2026', '873.3204.18.01.002', 'NRP. 873.3204.18.01.002', 'Dani Setiadi, S.Si', 'TTK', 'BLUD', 'Petugas Puskesmas', 'DS'],
  [36, 'ripan', 'bankot2026', 'BLUD-SEC-01', 'NRP. BLUD-SEC-01', 'Ripan Sutiana', 'Petugas Keamanan', 'BLUD', 'Petugas Puskesmas', 'RS'],
  [37, 'mevi', 'bankot2026', 'BLUD-CL-01', 'NRP. BLUD-CL-01', 'Mevi Riyanayasti', 'Petugas Kebersihan', 'BLUD', 'Petugas Puskesmas', 'MR'],
  [38, 'adeboy', 'bankot2026', 'BLUD-DRV-01', 'NRP. BLUD-DRV-01', 'Ade Boy', 'Supir', 'BLUD', 'Petugas Puskesmas', 'AB'],
  [39, 'suhara', 'bankot2026', 'BLUD-SEC-02', 'NRP. BLUD-SEC-02', 'Suhara', 'Petugas Keamanan', 'BLUD', 'Petugas Puskesmas', 'SH']
];

async function handleApiRequest(request, env, ctx) {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const pathname = url.pathname;

  // Handle CORS Preflight
  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': 'https://sicekas.web.id',
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Max-Age': '86400'
      }
    });
  }

  // Database Binding check (supports Supabase-only or D1 fallback)
  const db = env.DB;
  if (!db && !isSupabaseConfigured(env)) {
    return jsonResponse({
      success: false,
      error: 'Database binding (Supabase maupun Cloudflare D1) tidak ditemukan pada environment ini.',
      edge_engine: 'Cloudflare Workers'
    }, 503);
  }

  const ensureSessionsTable = async () => {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS user_sessions (
        token TEXT PRIMARY KEY,
        user_id INTEGER,
        username TEXT NOT NULL,
        nip TEXT,
        nama TEXT,
        role TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `).run();
  };

  const getAuthenticatedUser = async () => {
    const token = getSessionTokenFromRequest(request);
    if (!token) return null;
    if (isSupabaseConfigured(env)) {
      try {
        const rows = await supabaseRequest(
          env,
          `user_sessions?token=eq.${encodeURIComponent(token)}&select=token,user_id,username,nip,nama,role,expires_at&limit=1`
        );
        const row = Array.isArray(rows) ? rows[0] : null;
        if (row) {
          if (new Date(row.expires_at).getTime() <= Date.now()) {
            await supabaseRequest(env, `user_sessions?token=eq.${encodeURIComponent(token)}`, { method: 'DELETE' }).catch(() => {});
            return null;
          }
          return row;
        }
      } catch (sbErr) {}
    }
    try {
      await ensureSessionsTable();
      const row = await db.prepare(
        'SELECT token, user_id, username, nip, nama, role, expires_at FROM user_sessions WHERE token = ?'
      ).bind(token).first();
      if (!row) return null;
      if (new Date(row.expires_at).getTime() <= Date.now()) {
        await db.prepare('DELETE FROM user_sessions WHERE token = ?').bind(token).run();
        return null;
      }
      return row;
    } catch (e) {
      return null;
    }
  };

  const isPrivilegedRole = (user) => {
    if (!user) return false;
    const r = String(user.role || '').toLowerCase();
    return r.includes('super admin') || r.includes('admin') || r.includes('kepala puskesmas');
  };

  const isAdminOnlyRole = (user) => {
    if (!user) return false;
    const r = String(user.role || '').toLowerCase();
    return r.includes('super admin') || r.includes('admin');
  };

  const isSuperAdminRole = (user) => {
    if (!user) return false;
    const r = String(user.role || '').toLowerCase();
    return r.includes('super admin');
  };

  try {
    // ------------------------------------------------------------------------
    // 1. HEALTH & DIAGNOSTICS ENDPOINT (/api/health)
    // ------------------------------------------------------------------------
    if (pathname === '/api/health' || pathname === '/api/ping') {
      const start = Date.now();
      const useSupabase = isSupabaseConfigured(env);
      let totalUsers = 0;
      let supabaseOk = false;
      let supabaseError = null;

      if (useSupabase) {
        try {
          const rows = await supabaseRequest(env, 'users?select=id');
          totalUsers = Array.isArray(rows) ? rows.length : 0;
          supabaseOk = true;
        } catch (sbErr) {
          supabaseError = sbErr.message || String(sbErr);
          console.warn('Supabase health check error:', supabaseError);
        }
      }
      if (!supabaseOk) {
        const countRes = await db.prepare('SELECT COUNT(*) AS total FROM users').first();
        totalUsers = countRes?.total || 0;
      }
      const latency = Date.now() - start;

      return jsonResponse({
        success: true,
        status: 'ONLINE',
        app: 'SICEKAS v3.0',
        platform: supabaseOk ? 'Cloudflare Workers + Supabase (PostgreSQL)' : 'Cloudflare Pages & D1 Database',
        db_engine: supabaseOk ? 'supabase' : 'd1',
        edge_colo: request.cf?.colo || 'CGK',
        edge_country: request.cf?.country || 'ID',
        d1_connected: Boolean(db),
        supabase_configured: useSupabase,
        supabase_connected: supabaseOk,
        supabase_error: supabaseError || undefined,
        supabase_url: env.SUPABASE_URL || null,
        total_registered_users: totalUsers,
        latency_ms: latency,
        timestamp: new Date().toISOString()
      });
    }

    // ------------------------------------------------------------------------
    // 2. AUTH LOGIN (/api/auth/login)
    // ------------------------------------------------------------------------
    if (pathname === '/api/auth/login' && method === 'POST') {
      const body = await request.json();
      const { username, password } = body;

      if (!username || !password) {
        return jsonResponse({ success: false, error: 'Username dan kata sandi wajib diisi!' }, 400);
      }

      const uTrim = String(username).trim();
      const uClean = uTrim.toLowerCase().replace(/^(nip\.|nrp\.)\s*/i, '').trim();

      let user = null;
      if (isSupabaseConfigured(env)) {
        try {
          const allUsers = await supabaseRequest(env, 'users?select=*&is_active=eq.1');
          if (Array.isArray(allUsers)) {
            const normClean = uClean.replace(/[\s.]/g, '');
            user = allUsers.find(u =>
              String(u.username || '').trim().toLowerCase() === uClean ||
              String(u.nip || '').replace(/[\s.]/g, '') === normClean ||
              String(u.nama || '').trim().toLowerCase() === uClean ||
              String(u.nama || '').toLowerCase().includes(uClean)
            ) || null;
          }
        } catch (sbErr) {
          console.warn('Supabase login search error:', sbErr.message);
        }
      }
      if (!user) {
        try {
          user = await db.prepare(
            'SELECT * FROM users WHERE (LOWER(TRIM(username)) = ? OR REPLACE(REPLACE(nip, " ", ""), ".", "") = REPLACE(REPLACE(?, " ", ""), ".", "") OR LOWER(TRIM(nama)) = ? OR LOWER(nama) LIKE ?) AND is_active = 1'
          ).bind(uClean, uClean, uClean, `%${uClean}%`).first();
        } catch (dbErr) {
          console.warn('DB search user error:', dbErr);
        }
      }

      if (!user) {
        // Fallback to official 39 list if D1 has not seeded or user typed/selected full name
        const match = OFFICIAL_39_USERS.find(u => 
          u[1].toLowerCase() === uClean || 
          u[3].replace(/[\s.]/g, '') === uClean.replace(/[\s.]/g, '') ||
          (u[4] && u[4].toLowerCase().replace(/[\s.]/g, '').includes(uClean.replace(/[\s.]/g, ''))) ||
          u[5].toLowerCase() === uClean ||
          u[5].toLowerCase().includes(uClean)
        );
        if (match) {
          user = {
            id: match[0],
            no_urut: match[0],
            username: match[1],
            password_hash: match[2],
            nip: match[3],
            nip_full: match[4],
            nama: match[5],
            jabatan: match[6],
            golongan: match[7],
            role: match[8],
            avatar: match[9],
            is_active: 1
          };
        }
      }

      const passCheck = user ? await verifyPassword(password, user.password_hash) : { valid: false, needsUpgrade: false };
      if (!user || !passCheck.valid) {
        return jsonResponse({ success: false, error: 'Username atau kata sandi tidak valid!' }, 401);
      }

      if (passCheck.needsUpgrade && user.id) {
        try {
          const upgradedHash = await hashPasswordPBKDF2(password);
          if (isSupabaseConfigured(env)) {
            await supabaseRequest(env, `users?id=eq.${encodeURIComponent(user.id)}`, {
              method: 'PATCH',
              body: { password_hash: upgradedHash, updated_at: new Date().toISOString() }
            }).catch(() => {});
          }
          await db.prepare('UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').bind(upgradedHash, user.id).run();
        } catch (upErr) {}
      }

      // Issue server-side session token in Supabase + D1 + HttpOnly cookie
      let sessionToken = '';
      let cookieHeader = '';
      try {
        sessionToken = generateSessionToken();
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
        if (isSupabaseConfigured(env)) {
          await supabaseRequest(env, 'user_sessions', {
            method: 'POST',
            body: {
              token: sessionToken,
              user_id: user.id || null,
              username: user.username,
              nip: user.nip || '',
              nama: user.nama || '',
              role: user.role || 'Petugas Puskesmas',
              expires_at: expiresAt
            }
          }).catch(() => {});
        }
        await ensureSessionsTable();
        await db.prepare(
          'INSERT INTO user_sessions (token, user_id, username, nip, nama, role, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        ).bind(sessionToken, user.id || null, user.username, user.nip || '', user.nama || '', user.role || 'Petugas Puskesmas', expiresAt).run();
        const isHttps = url.protocol === 'https:';
        cookieHeader = `sicekas_session=${encodeURIComponent(sessionToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 60 * 60}${isHttps ? '; Secure' : ''}`;
      } catch (sessErr) {}

      // Log successful login
      try {
        await db.prepare(
          'INSERT INTO audit_logs (user_nip, user_nama, category, action, details, ip_address) VALUES (?, ?, ?, ?, ?, ?)'
        ).bind(user.nip, user.nama, 'AUTH', 'LOGIN_SUCCESS', `Login sukses akun ${user.nama} (${user.role})`, request.headers.get('CF-Connecting-IP') || '127.0.0.1').run();
      } catch (auditErr) {}

      const { password_hash, ...userProfile } = user;
      return jsonResponse({
        success: true,
        message: `Selamat datang, ${user.nama}!`,
        user: userProfile,
        session_token: sessionToken || undefined
      }, 200, cookieHeader ? { 'Set-Cookie': cookieHeader } : {});
    }

    // 2b. AUTH LOGOUT (/api/auth/logout)
    if (pathname === '/api/auth/logout' && method === 'POST') {
      const token = getSessionTokenFromRequest(request);
      if (token) {
        if (isSupabaseConfigured(env)) {
          await supabaseRequest(env, `user_sessions?token=eq.${encodeURIComponent(token)}`, { method: 'DELETE' }).catch(() => {});
        }
        try {
          await ensureSessionsTable();
          await db.prepare('DELETE FROM user_sessions WHERE token = ?').bind(token).run();
        } catch (e) {}
      }
      const isHttps = url.protocol === 'https:';
      const clearCookie = `sicekas_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps ? '; Secure' : ''}`;
      return jsonResponse({ success: true, message: 'Berhasil keluar dari sesi.' }, 200, { 'Set-Cookie': clearCookie });
    }

    // ------------------------------------------------------------------------
    // ------------------------------------------------------------------------
    // 3. USERS MANAGEMENT (/api/users, /api/users/save, /api/users/update-role, /api/users/update-status, /api/users/delete, /api/users/reset-pass)
    // ------------------------------------------------------------------------
    if (pathname === '/api/users' && method === 'GET') {
      if (isSupabaseConfigured(env)) {
        try {
          const rows = await supabaseRequest(
            env,
            'users?select=id,no_urut,username,nip,nip_full,nama,jabatan,golongan,role,avatar,is_active,updated_at&order=no_urut.asc,id.asc'
          );
          if (Array.isArray(rows) && rows.length > 0) {
            return jsonResponse({ success: true, total: rows.length, users: rows, db_engine: 'supabase' });
          }
        } catch (sbErr) {
          console.warn('Supabase GET /api/users error:', sbErr.message);
        }
      }
      let { results } = await db.prepare('SELECT id, no_urut, username, nip, nip_full, nama, jabatan, golongan, role, avatar, is_active, updated_at FROM users ORDER BY no_urut ASC, id ASC').all();
      
      // Auto seed official accounts if table is completely empty
      if (!results || results.length === 0) {
        for (const u of OFFICIAL_39_USERS) {
          await db.prepare(`
            INSERT INTO users (no_urut, username, password_hash, nip, nip_full, nama, jabatan, golongan, role, avatar, is_active)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
            ON CONFLICT(username) DO NOTHING
          `).bind(u[0], u[1], u[2], u[3], u[4], u[5], u[6], u[7], u[8], u[9]).run();
        }
        const refreshed = await db.prepare('SELECT id, no_urut, username, nip, nip_full, nama, jabatan, golongan, role, avatar, is_active, updated_at FROM users ORDER BY no_urut ASC, id ASC').all();
        results = refreshed.results;
      }

      return jsonResponse({ success: true, total: results.length, users: results });
    }

    if (pathname === '/api/users/save' && method === 'POST') {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isAdminOnlyRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi Admin.' }, 403);
      }
      const body = await request.json();
      const { id, nama, nip, nip_full, username, jabatan, golongan, role, is_active, password } = body;

      if (!nama || !nip || !username) {
        return jsonResponse({ success: false, error: 'Nama Lengkap, NIP/NRP, dan Username wajib diisi!' }, 400);
      }

      const cleanUsername = String(username).toLowerCase().trim().replace(/[^a-z0-9_]/g, '');
      const cleanNip = String(nip).trim();
      const fullNip = nip_full || (cleanNip.startsWith('19') ? `NIP. ${cleanNip}` : `NRP. ${cleanNip}`);
      const userRole = role || 'Petugas Puskesmas';
      const userGol = golongan || 'BLUD';
      const userActive = (is_active === 0 || is_active === false || is_active === '0') ? 0 : 1;
      const avatarLetters = (nama || 'MF').split(' ').map(w => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();

      let existing = null;
      if (id) {
        existing = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
      }
      if (!existing && cleanNip && cleanNip !== '-') {
        existing = await db.prepare('SELECT * FROM users WHERE nip = ?').bind(cleanNip).first();
      }
      if (!existing && cleanUsername) {
        existing = await db.prepare('SELECT * FROM users WHERE username = ?').bind(cleanUsername).first();
      }

      if (id || existing) {
        const targetId = id || existing?.id;
        // Update existing user
        if (password && password.trim().length >= 6) {
          await db.prepare(`
            UPDATE users SET
              nama = ?, nip = ?, nip_full = ?, username = ?, jabatan = ?,
              golongan = ?, role = ?, is_active = ?, avatar = ?, password_hash = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? OR nip = ?
          `).bind(nama, cleanNip, fullNip, cleanUsername, jabatan, userGol, userRole, userActive, avatarLetters, password.trim(), targetId, cleanNip).run();
        } else {
          await db.prepare(`
            UPDATE users SET
              nama = ?, nip = ?, nip_full = ?, username = ?, jabatan = ?,
              golongan = ?, role = ?, is_active = ?, avatar = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? OR nip = ?
          `).bind(nama, cleanNip, fullNip, cleanUsername, jabatan, userGol, userRole, userActive, avatarLetters, targetId, cleanNip).run();
        }

        await db.prepare(
          'INSERT INTO audit_logs (user_nip, user_nama, category, action, details) VALUES (?, ?, ?, ?, ?)'
        ).bind(cleanNip, nama, 'USER_MGT', 'UPDATE_USER', `Data pegawai [${nama}] (${cleanNip}) diperbarui`).run();

        return jsonResponse({ success: true, message: `Data pegawai [${nama}] berhasil diperbarui di Cloudflare D1!` });
      } else {
        // Insert new user
        const maxNo = await db.prepare('SELECT MAX(no_urut) as max_no FROM users').first();
        const nextNo = (maxNo?.max_no || 39) + 1;
        const passHash = (password && password.trim()) ? password.trim() : 'bankot2026';

        await db.prepare(`
          INSERT INTO users (no_urut, username, password_hash, nip, nip_full, nama, jabatan, golongan, role, avatar, is_active)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(nextNo, cleanUsername, passHash, cleanNip, fullNip, nama, jabatan, userGol, userRole, avatarLetters, userActive).run();

        await db.prepare(
          'INSERT INTO audit_logs (user_nip, user_nama, category, action, details) VALUES (?, ?, ?, ?, ?)'
        ).bind(cleanNip, nama, 'USER_MGT', 'CREATE_USER', `Akun pegawai baru [${nama}] (${cleanUsername}) didaftarkan`).run();

        return jsonResponse({ success: true, message: `Akun pegawai baru [${nama}] berhasil didaftarkan ke Cloudflare D1!` });
      }
    }

    if (pathname === '/api/users/update-role' && method === 'POST') {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isSuperAdminRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Hanya Super Admin yang dapat mengubah role pegawai.' }, 403);
      }
      const body = await request.json();
      const { nip, id, role } = body;

      if ((!nip && !id) || !role) {
        return jsonResponse({ success: false, error: 'NIP/ID dan role wajib diisi!' }, 400);
      }

      if (isSupabaseConfigured(env)) {
        const filter = id ? `id=eq.${encodeURIComponent(id)}` : `nip=eq.${encodeURIComponent(nip)}`;
        await supabaseRequest(env, `users?${filter}`, { method: 'PATCH', body: { role, updated_at: new Date().toISOString() } }).catch(() => {});
      }
      if (id) {
        await db.prepare('UPDATE users SET role = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').bind(role, id).run();
      } else {
        await db.prepare('UPDATE users SET role = ?, updated_at = CURRENT_TIMESTAMP WHERE nip = ?').bind(role, nip).run();
      }

      await db.prepare(
        'INSERT INTO audit_logs (user_nip, user_nama, category, action, details) VALUES (?, ?, ?, ?, ?)'
      ).bind(nip || String(id), 'System', 'AUTH', 'UPDATE_ROLE', `Hak akses pegawai [${nip || id}] diubah menjadi ${role}`).run();

      return jsonResponse({ success: true, message: `Hak akses pegawai [${nip || id}] berhasil diubah menjadi: ${role}` });
    }

    if (pathname === '/api/users/update-status' && method === 'POST') {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isAdminOnlyRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi Admin.' }, 403);
      }
      const body = await request.json();
      const { nip, id, is_active } = body;

      const activeVal = (is_active === 1 || is_active === true || is_active === '1') ? 1 : 0;

      if (isSupabaseConfigured(env)) {
        const filter = id ? `id=eq.${encodeURIComponent(id)}` : `nip=eq.${encodeURIComponent(nip)}`;
        await supabaseRequest(env, `users?${filter}`, { method: 'PATCH', body: { is_active: activeVal, updated_at: new Date().toISOString() } }).catch(() => {});
      }
      if (id) {
        await db.prepare('UPDATE users SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').bind(activeVal, id).run();
      } else {
        await db.prepare('UPDATE users SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE nip = ?').bind(activeVal, nip).run();
      }

      const statusText = activeVal === 1 ? 'Aktif' : 'Nonaktif';
      await db.prepare(
        'INSERT INTO audit_logs (user_nip, user_nama, category, action, details) VALUES (?, ?, ?, ?, ?)'
      ).bind(nip || String(id), 'System', 'AUTH', 'UPDATE_STATUS', `Status akun pegawai [${nip || id}] diubah menjadi ${statusText}`).run();

      return jsonResponse({ success: true, message: `Status akun pegawai [${nip || id}] berhasil diubah menjadi: ${statusText}` });
    }

    if (pathname === '/api/users/delete' && (method === 'POST' || method === 'DELETE')) {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isSuperAdminRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Hanya Super Admin yang dapat menghapus akun pegawai.' }, 403);
      }
      const body = await request.json();
      const { nip, id, username } = body;

      if (!nip && !id && !username) {
        return jsonResponse({ success: false, error: 'Identitas pegawai (NIP/ID/Username) wajib disertakan!' }, 400);
      }

      if (username === 'ozie' || nip === '873.3204.16.02.008') {
        return jsonResponse({ success: false, error: 'Akun Super Admin Utama dilindungi dan tidak dapat dihapus!' }, 403);
      }

      if (isSupabaseConfigured(env)) {
        const filter = id ? `id=eq.${encodeURIComponent(id)}` : (nip ? `nip=eq.${encodeURIComponent(nip)}` : `username=eq.${encodeURIComponent(username)}`);
        await supabaseRequest(env, `users?${filter}`, { method: 'DELETE' }).catch(() => {});
      }
      if (id) {
        await db.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
      } else if (nip) {
        await db.prepare('DELETE FROM users WHERE nip = ?').bind(nip).run();
      } else if (username) {
        await db.prepare('DELETE FROM users WHERE username = ?').bind(username).run();
      }

      await db.prepare(
        'INSERT INTO audit_logs (user_nip, user_nama, category, action, details) VALUES (?, ?, ?, ?, ?)'
      ).bind(nip || username || String(id), 'System', 'USER_MGT', 'DELETE_USER', `Akun pegawai [${nip || username || id}] dihapus dari sistem`).run();

      return jsonResponse({ success: true, message: 'Akun pegawai berhasil dihapus dari Cloudflare D1 Database.' });
    }

    if (pathname === '/api/seed-users' || pathname === '/api/users/sync') {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isSuperAdminRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Hanya Super Admin yang dapat melakukan sinkronisasi akun.' }, 403);
      }
      const validUsernames = OFFICIAL_39_USERS.map(u => `'${u[1]}'`).join(',');
      for (const u of OFFICIAL_39_USERS) {
        await db.prepare(`
          INSERT INTO users (no_urut, username, password_hash, nip, nip_full, nama, jabatan, golongan, role, avatar, is_active)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
          ON CONFLICT(username) DO UPDATE SET
            no_urut = excluded.no_urut,
            nip = excluded.nip,
            nip_full = excluded.nip_full,
            nama = excluded.nama,
            jabatan = excluded.jabatan,
            golongan = excluded.golongan,
            avatar = excluded.avatar
        `).bind(u[0], u[1], u[2], u[3], u[4], u[5], u[6], u[7], u[8], u[9]).run();
      }
      const { results } = await db.prepare('SELECT id, no_urut, username, nip, nip_full, nama, jabatan, golongan, role, avatar, is_active, updated_at FROM users ORDER BY no_urut ASC, id ASC').all();
      return jsonResponse({
        success: true,
        message: '39 Akun Resmi Pegawai Puskesmas Banjaran Kota berhasil disinkronkan!',
        total: results.length,
        users: results
      });
    }

    if (pathname === '/api/users/reset-pass' && method === 'POST') {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isAdminOnlyRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Hanya Admin yang dapat mereset kata sandi.' }, 403);
      }
      const body = await request.json();
      const { nip, id } = body;

      if (!nip && !id) {
        return jsonResponse({ success: false, error: 'NIP atau ID pegawai wajib diisi!' }, 400);
      }

      if (isSupabaseConfigured(env)) {
        const filter = id ? `id=eq.${encodeURIComponent(id)}` : `nip=eq.${encodeURIComponent(nip)}`;
        await supabaseRequest(env, `users?${filter}`, { method: 'PATCH', body: { password_hash: 'bankot2026', updated_at: new Date().toISOString() } }).catch(() => {});
      }
      if (id) {
        await db.prepare('UPDATE users SET password_hash = "bankot2026", updated_at = CURRENT_TIMESTAMP WHERE id = ?').bind(id).run();
      } else {
        await db.prepare('UPDATE users SET password_hash = "bankot2026", updated_at = CURRENT_TIMESTAMP WHERE nip = ?').bind(nip).run();
      }

      return jsonResponse({ success: true, message: `Kata sandi pegawai [${nip || id}] berhasil di-reset ke default (bankot2026).` });
    }

    if (pathname === '/api/users/change-password' && method === 'POST') {
      const body = await request.json();
      const { nip, username, oldPassword, newPassword } = body;

      if (!oldPassword || !newPassword) {
        return jsonResponse({ success: false, error: 'Password saat ini dan password baru wajib diisi!' }, 400);
      }

      if (newPassword.length < 6) {
        return jsonResponse({ success: false, error: 'Password baru minimal 6 karakter!' }, 400);
      }

      let user = null;
      if (nip) {
        user = await db.prepare('SELECT * FROM users WHERE nip = ?').bind(nip).first();
      } else if (username) {
        user = await db.prepare('SELECT * FROM users WHERE username = ?').bind(username).first();
      }

      if (!user) {
        return jsonResponse({ success: false, error: 'Akun pegawai tidak ditemukan di database!' }, 404);
      }

      const oldCheck = await verifyPassword(oldPassword, user.password_hash);
      if (!oldCheck.valid) {
        return jsonResponse({ success: false, error: 'Password saat ini yang Anda masukkan salah!' }, 401);
      }

      const newHash = await hashPasswordPBKDF2(newPassword);
      if (isSupabaseConfigured(env)) {
        const filter = user.username ? `username=eq.${encodeURIComponent(user.username)}` : `nip=eq.${encodeURIComponent(user.nip)}`;
        await supabaseRequest(env, `users?${filter}`, { method: 'PATCH', body: { password_hash: newHash, updated_at: new Date().toISOString() } }).catch(() => {});
      }
      await db.prepare(
        'UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
      ).bind(newHash, user.id).run();

      await db.prepare(
        'INSERT INTO audit_logs (user_nip, user_nama, category, action, details, ip_address) VALUES (?, ?, ?, ?, ?, ?)'
      ).bind(user.nip, user.nama, 'AUTH', 'CHANGE_PASSWORD', `Password akun ${user.nama} berhasil diperbarui`, request.headers.get('CF-Connecting-IP') || '127.0.0.1').run();

      return jsonResponse({
        success: true,
        message: `Kata sandi akun [${user.nama}] berhasil diperbarui di Cloudflare D1 Database!`
      });
    }

    // ------------------------------------------------------------------------
    // 4. JADWAL KEGIATAN (/api/jadwal, /api/jadwal/save, /api/jadwal/delete)
    // ------------------------------------------------------------------------
    if (pathname === '/api/jadwal' && method === 'GET') {
      const bulan = url.searchParams.get('bulan');
      const tahun = url.searchParams.get('tahun');

      if (isSupabaseConfigured(env)) {
        try {
          const allRows = await supabaseRequest(env, 'jadwal_kegiatan?select=*&order=tanggal.asc');
          let filtered = (Array.isArray(allRows) ? allRows : []).filter(r => !String(r.id || '').startsWith('poa-'));
          if (bulan && tahun) {
            const mNum = parseInt(bulan, 10);
            const yNum = parseInt(tahun, 10);
            const prefix = `${yNum}-${String(mNum).padStart(2, '0')}-`;
            filtered = filtered.filter(r => (Number(r.bulan) === mNum && Number(r.tahun) === yNum) || String(r.tanggal || '').startsWith(prefix));
          }
          const parsed = filtered.map(r => {
            let b = r.bulan, y = r.tahun;
            if (r.tanggal && typeof r.tanggal === 'string' && r.tanggal.includes('-')) {
              const p = r.tanggal.split('-');
              y = parseInt(p[0], 10) || y;
              b = parseInt(p[1], 10) || b;
            }
            return {
              ...r,
              bulan: b,
              tahun: y,
              rekan_kolaborasi: typeof r.rekan_kolaborasi === 'string' ? JSON.parse(r.rekan_kolaborasi || '[]') : (r.rekan_kolaborasi || [])
            };
          });
          return jsonResponse({ success: true, total: parsed.length, data: parsed, db_engine: 'supabase' });
        } catch (sbErr) {}
      }

      // Auto-migration: Ensure table exists
      try {
        await db.prepare(`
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
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
        `).run();
      } catch (tblErr) {}

      let query = 'SELECT * FROM jadwal_kegiatan WHERE (id NOT LIKE "poa-%")';
      const params = [];

      if (bulan && tahun) {
        const mNum = parseInt(bulan, 10);
        const yNum = parseInt(tahun, 10);
        const mStr = String(mNum).padStart(2, '0');
        // Match either by bulan & tahun columns, or by ISO date prefix (YYYY-MM-%) to prevent timezone mismatch data loss
        query += ' AND ((bulan = ? AND tahun = ?) OR (tanggal LIKE ?))';
        params.push(mNum, yNum, `${yNum}-${mStr}-%`);
      }

      query += ' ORDER BY tanggal ASC';
      const stmt = db.prepare(query);
      const { results } = params.length > 0 ? await stmt.bind(...params).all() : await stmt.all();

      const parsed = (results || []).map(r => {
        let b = r.bulan;
        let y = r.tahun;
        if (r.tanggal && typeof r.tanggal === 'string' && r.tanggal.includes('-')) {
          const p = r.tanggal.split('-');
          y = parseInt(p[0], 10) || y;
          b = parseInt(p[1], 10) || b;
        }
        return {
          ...r,
          bulan: b,
          tahun: y,
          rekan_kolaborasi: typeof r.rekan_kolaborasi === 'string' ? JSON.parse(r.rekan_kolaborasi || '[]') : (r.rekan_kolaborasi || [])
        };
      });

      return jsonResponse({ success: true, total: parsed.length, data: parsed });
    }

    if (pathname === '/api/jadwal/save' && method === 'POST') {
      const authUser = await getAuthenticatedUser();
      if (!authUser) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi login.' }, 401);
      }
      const item = await request.json();
      
      let tanggal = item.tanggal || '';
      if (tanggal && typeof tanggal === 'string' && tanggal.includes('-')) {
        const parts = tanggal.split('-');
        if (parts.length === 3) {
          const y = parts[0];
          const m = String(parseInt(parts[1], 10)).padStart(2, '0');
          const d = String(parseInt(parts[2], 10)).padStart(2, '0');
          tanggal = `${y}-${m}-${d}`;
        }
      }

      const id = item.id || `bok-${tanggal || Date.now()}-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
      
      // Calculate bulan and tahun directly from tanggal string "YYYY-MM-DD" to avoid timezone conversion bugs
      let bulan = parseInt(item.bulan, 10);
      let tahun = parseInt(item.tahun, 10);
      if (isNaN(bulan) || isNaN(tahun)) {
        if (tanggal && tanggal.includes('-')) {
          const parts = tanggal.split('-');
          tahun = isNaN(tahun) ? parseInt(parts[0], 10) : tahun;
          bulan = isNaN(bulan) ? parseInt(parts[1], 10) : bulan;
        } else {
          const now = new Date();
          bulan = now.getMonth() + 1;
          tahun = now.getFullYear();
        }
      }

      const collabJson = typeof item.rekan_kolaborasi === 'string' ? item.rekan_kolaborasi : JSON.stringify(item.rekan_kolaborasi || []);

      // Auto-migration: Ensure table exists
      try {
        await db.prepare(`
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
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
        `).run();
      } catch (tblErr) {}

      if (isSupabaseConfigured(env)) {
        try {
          await supabaseRequest(env, 'jadwal_kegiatan?on_conflict=id', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: {
              id,
              tanggal,
              bulan,
              tahun,
              nama_kegiatan: item.nama_kegiatan || item.kegiatan || item.namaKegiatan || '',
              keterangan: item.keterangan || item.uraian || '',
              lokasi: item.lokasi || '',
              petugas_nip: item.petugas_nip || item.nip || '',
              petugas_nama: item.petugas_nama || item.nama || item.namaUser || '',
              petugas_jabatan: item.petugas_jabatan || item.jabatan || '',
              rekan_kolaborasi: collabJson,
              status: item.status || 'Disetujui',
              updated_at: new Date().toISOString()
            }
          });
          if (!db) return jsonResponse({ success: true, message: 'Jadwal kegiatan berhasil disimpan ke Supabase!', id });
        } catch (sbErr) {
          if (!db) return jsonResponse({ success: false, error: sbErr.message }, 500);
        }
      }

      await db.prepare(`
        INSERT INTO jadwal_kegiatan (id, tanggal, bulan, tahun, nama_kegiatan, keterangan, lokasi, petugas_nip, petugas_nama, petugas_jabatan, rekan_kolaborasi, status, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO UPDATE SET
          tanggal = excluded.tanggal,
          bulan = excluded.bulan,
          tahun = excluded.tahun,
          nama_kegiatan = excluded.nama_kegiatan,
          keterangan = excluded.keterangan,
          lokasi = excluded.lokasi,
          petugas_nip = excluded.petugas_nip,
          petugas_nama = excluded.petugas_nama,
          petugas_jabatan = excluded.petugas_jabatan,
          rekan_kolaborasi = excluded.rekan_kolaborasi,
          status = excluded.status,
          updated_at = CURRENT_TIMESTAMP
      `).bind(
        id,
        tanggal,
        bulan,
        tahun,
        item.nama_kegiatan || item.kegiatan || item.namaKegiatan || '',
        item.keterangan || item.uraian || '',
        item.lokasi || '',
        item.petugas_nip || item.nip || '',
        item.petugas_nama || item.nama || item.namaUser || '',
        item.petugas_jabatan || item.jabatan || '',
        collabJson,
        item.status || 'Disetujui'
      ).run();

      return jsonResponse({ success: true, message: 'Jadwal kegiatan berhasil disimpan ke Cloudflare D1!', id });
    }

    if (pathname === '/api/jadwal/delete' && (method === 'DELETE' || method === 'POST')) {
      const authUser = await getAuthenticatedUser();
      if (!authUser) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi login.' }, 401);
      }
      const body = await request.json();
      const { id, cascade } = body;

      if (!id) {
        return jsonResponse({ success: false, error: 'ID jadwal kegiatan wajib disertakan!' }, 400);
      }

      // Fetch the jadwal being deleted first (for cascade)
      let deletedRow = null;
      try {
        deletedRow = await db.prepare('SELECT * FROM jadwal_kegiatan WHERE id = ?').bind(id).first();
      } catch(e) {}

      if (isSupabaseConfigured(env)) {
        await supabaseRequest(env, `jadwal_kegiatan?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
      }
      // Delete the main jadwal
      if (db) await db.prepare('DELETE FROM jadwal_kegiatan WHERE id = ?').bind(id).run();

      let cascadeDeletedJadwal = 0;
      let cascadeDeletedCollab = 0;

      // Cascade delete: if this was a collaboration activity, also delete partner schedules & collab requests
      if (cascade && deletedRow) {
        const tanggal = deletedRow.tanggal;
        const namaKegiatan = deletedRow.nama_kegiatan;
        const petugasNama = deletedRow.petugas_nama;
        const petugasNip = deletedRow.petugas_nip;

        // 1. Delete all jadwal_kegiatan entries from partners for the same activity+date
        //    Partners' keterangan contains "[Kolaborasi dengan: <initiator_nama>]"
        try {
          const { results: partnerJadwal } = await db.prepare(
            `SELECT id FROM jadwal_kegiatan WHERE tanggal = ? AND nama_kegiatan = ? AND id != ?`
          ).bind(tanggal, namaKegiatan, id).all();

          for (const pj of (partnerJadwal || [])) {
            await db.prepare('DELETE FROM jadwal_kegiatan WHERE id = ?').bind(pj.id).run();
            cascadeDeletedJadwal++;
          }
        } catch(e) {}

        // 2. Delete all kolaborasi_request entries for this activity
        try {
          const { results: collabReqs } = await db.prepare(
            `SELECT id FROM kolaborasi_request WHERE tanggal = ? AND nama_kegiatan = ? AND (from_nama = ? OR from_nip = ?)`
          ).bind(tanggal, namaKegiatan, petugasNama, petugasNip || '').all();

          for (const cr of (collabReqs || [])) {
            await db.prepare('DELETE FROM kolaborasi_request WHERE id = ?').bind(cr.id).run();
            cascadeDeletedCollab++;
          }
        } catch(e) {}
      }

      return jsonResponse({
        success: true,
        message: `Jadwal [${id}] berhasil dihapus dari Cloudflare D1.`,
        cascadeDeletedJadwal,
        cascadeDeletedCollab
      });
    }

    // ------------------------------------------------------------------------
    // 4b. KOLABORASI KEGIATAN (/api/collab, /api/collab/request, /api/collab/respond, /api/collab/delete)
    // ------------------------------------------------------------------------
    if (pathname === '/api/collab' && method === 'GET') {
      const nip = (url.searchParams.get('nip') || '').trim();
      const nama = (url.searchParams.get('nama') || '').trim();
      const username = (url.searchParams.get('username') || '').trim();
      const allFlag = url.searchParams.get('all');

      if (isSupabaseConfigured(env)) {
        try {
          const allRows = await supabaseRequest(env, 'kolaborasi_request?select=*&order=created_at.desc');
          let filtered = Array.isArray(allRows) ? allRows : [];
          if (!allFlag && (nip || nama || username)) {
            const namaLower = nama.toLowerCase();
            filtered = filtered.filter(r =>
              (nip && (r.to_nip === nip || r.from_nip === nip)) ||
              (username && (r.to_username === username || r.from_username === username)) ||
              (namaLower && (String(r.to_nama || '').toLowerCase().includes(namaLower) || String(r.from_nama || '').toLowerCase().includes(namaLower)))
            );
          }
          return jsonResponse({ success: true, total: filtered.length, data: filtered, db_engine: 'supabase' });
        } catch (sbErr) {}
      }

      // Auto-migration: Ensure table exists
      try {
        await db.prepare(`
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
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
        `).run();
      } catch (tblErr) {}

      let query = 'SELECT * FROM kolaborasi_request WHERE 1=1';
      const params = [];

      if (!allFlag && (nip || nama || username)) {
        const conditions = [];
        if (nip) {
          conditions.push('to_nip = ? OR from_nip = ?');
          params.push(nip, nip);
        }
        if (username) {
          conditions.push('to_username = ? OR from_username = ?');
          params.push(username, username);
        }
        if (nama) {
          conditions.push('to_nama LIKE ? OR from_nama LIKE ?');
          params.push(`%${nama}%`, `%${nama}%`);
        }
        if (conditions.length > 0) {
          query += ' AND (' + conditions.join(' OR ') + ')';
        }
      }

      query += ' ORDER BY created_at DESC';
      const stmt = db.prepare(query);
      const { results } = params.length > 0 ? await stmt.bind(...params).all() : await stmt.all();

      return jsonResponse({ success: true, total: (results || []).length, data: results || [] });
    }

    if (pathname === '/api/collab/request' && method === 'POST') {
      const authUser = await getAuthenticatedUser();
      if (!authUser) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi login.' }, 401);
      }
      const body = await request.json();
      const { from_nip, from_nama, from_jabatan, from_username, tanggal, no_kegiatan, nama_kegiatan, keterangan, lokasi, recipients } = body;

      if (!from_nama || !tanggal || !no_kegiatan || !recipients || !Array.isArray(recipients) || recipients.length === 0) {
        return jsonResponse({ success: false, error: 'Data request kolaborasi tidak lengkap.' }, 400);
      }

      // Auto-migration
      try {
        await db.prepare(`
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
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
        `).run();
      } catch (tblErr) {}

      const tParts = (tanggal || '').split('-');
      const tahunVal = parseInt(tParts[0], 10) || new Date().getFullYear();
      const bulanVal = parseInt(tParts[1], 10) || (new Date().getMonth() + 1);

      // Clean up old/stale requests for the same activity to prevent duplicates
      try {
        await db.prepare(
          `DELETE FROM kolaborasi_request WHERE from_nama = ? AND tanggal = ? AND no_kegiatan = ?`
        ).bind(from_nama, tanggal, parseInt(no_kegiatan, 10)).run();
      } catch(e) {}

      const createdIds = [];

      for (const rec of recipients) {
        const collabId = `collab-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
        await db.prepare(`
          INSERT INTO kolaborasi_request (
            id, from_nip, from_nama, from_jabatan, from_username,
            to_nip, to_nama, to_jabatan, to_username,
            tanggal, bulan, tahun, no_kegiatan, nama_kegiatan, keterangan, lokasi, status, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', CURRENT_TIMESTAMP)
        `).bind(
          collabId,
          from_nip || '',
          from_nama,
          from_jabatan || '',
          from_username || '',
          rec.nip || '',
          rec.nama,
          rec.jabatan || '',
          rec.username || '',
          tanggal,
          bulanVal,
          tahunVal,
          parseInt(no_kegiatan, 10),
          nama_kegiatan,
          keterangan || '',
          lokasi || 'Puskesmas / Wilayah Kerja'
        ).run();
        createdIds.push(collabId);
      }

      // Also ensure sender has activity in jadwal_kegiatan
      const senderScheduleId = `bok-${tanggal}-${Date.now()}`;
      const collabPartnerList = recipients.map(r => ({ nama: r.nama, jabatan: r.jabatan || 'Petugas' }));

      await db.prepare(`
        INSERT INTO jadwal_kegiatan (
          id, tanggal, bulan, tahun, nama_kegiatan, keterangan, lokasi,
          petugas_nip, petugas_nama, petugas_jabatan, rekan_kolaborasi, status, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Disetujui', CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO UPDATE SET
          nama_kegiatan = excluded.nama_kegiatan,
          keterangan = excluded.keterangan,
          rekan_kolaborasi = excluded.rekan_kolaborasi,
          updated_at = CURRENT_TIMESTAMP
      `).bind(
        senderScheduleId,
        tanggal,
        bulanVal,
        tahunVal,
        nama_kegiatan,
        (keterangan ? keterangan + ' ' : '') + `[Kolaborasi dengan ${recipients.length} petugas]`,
        lokasi || 'Puskesmas / Wilayah Kerja',
        from_nip || '',
        from_nama,
        from_jabatan || '',
        JSON.stringify(collabPartnerList)
      ).run();

      return jsonResponse({
        success: true,
        message: `Request kolaborasi berhasil dikirim ke ${recipients.length} petugas!`,
        ids: createdIds
      });
    }

    if (pathname === '/api/collab/respond' && method === 'POST') {
      const authUser = await getAuthenticatedUser();
      if (!authUser) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi login.' }, 401);
      }
      const body = await request.json();
      const { id, status, responder_nip, responder_nama } = body;

      if (!id || !status) {
        return jsonResponse({ success: false, error: 'ID request dan status respon wajib diisi.' }, 400);
      }

      const reqRow = await db.prepare('SELECT * FROM kolaborasi_request WHERE id = ?').bind(id).first();
      if (!reqRow) {
        return jsonResponse({ success: false, error: 'Request kolaborasi tidak ditemukan.' }, 404);
      }

      await db.prepare('UPDATE kolaborasi_request SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
        .bind(status, id).run();

      if (status === 'accepted') {
        const tParts = (reqRow.tanggal || '').split('-');
        const tahunVal = parseInt(tParts[0], 10) || reqRow.tahun;
        const bulanVal = parseInt(tParts[1], 10) || reqRow.bulan;

        // 1. Auto-create accepted schedule for the RESPONDING officer (Penerima) in jadwal_kegiatan
        const acceptedScheduleId = `bok-collab-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
        await db.prepare(`
          INSERT INTO jadwal_kegiatan (
            id, tanggal, bulan, tahun, nama_kegiatan, keterangan, lokasi,
            petugas_nip, petugas_nama, petugas_jabatan, rekan_kolaborasi, status, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Disetujui', CURRENT_TIMESTAMP)
        `).bind(
          acceptedScheduleId,
          reqRow.tanggal,
          bulanVal,
          tahunVal,
          reqRow.nama_kegiatan,
          `[Kolaborasi dengan: ${reqRow.from_nama}] ${reqRow.keterangan || ''}`.trim(),
          reqRow.lokasi || 'Puskesmas / Wilayah Kerja',
          reqRow.to_nip || responder_nip || '',
          reqRow.to_nama || responder_nama || '',
          reqRow.to_jabatan || '',
          JSON.stringify([{ nama: reqRow.from_nama, jabatan: reqRow.from_jabatan }])
        ).run();

        // 2. Auto-create or ensure schedule for the INITIATING officer (Pengirim) in jadwal_kegiatan
        const senderScheduleCheck = await db.prepare(`
          SELECT id, rekan_kolaborasi FROM jadwal_kegiatan
          WHERE tanggal = ? AND (petugas_nama = ? OR (petugas_nip != '' AND petugas_nip = ?)) AND nama_kegiatan = ?
        `).bind(reqRow.tanggal, reqRow.from_nama, reqRow.from_nip || '', reqRow.nama_kegiatan).first();

        if (senderScheduleCheck) {
          let currentPartners = [];
          try {
            currentPartners = JSON.parse(senderScheduleCheck.rekan_kolaborasi || '[]');
          } catch(e) {}
          if (!currentPartners.some(p => p.nama === reqRow.to_nama)) {
            currentPartners.push({ nama: reqRow.to_nama, jabatan: reqRow.to_jabatan });
            await db.prepare(`
              UPDATE jadwal_kegiatan SET rekan_kolaborasi = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
            `).bind(JSON.stringify(currentPartners), senderScheduleCheck.id).run();
          }
        } else {
          const senderScheduleId = `bok-${reqRow.tanggal}-${Date.now()}`;
          await db.prepare(`
            INSERT INTO jadwal_kegiatan (
              id, tanggal, bulan, tahun, nama_kegiatan, keterangan, lokasi,
              petugas_nip, petugas_nama, petugas_jabatan, rekan_kolaborasi, status, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Disetujui', CURRENT_TIMESTAMP)
          `).bind(
            senderScheduleId,
            reqRow.tanggal,
            bulanVal,
            tahunVal,
            reqRow.nama_kegiatan,
            `[Kolaborasi dengan: ${reqRow.to_nama}] ${reqRow.keterangan || ''}`.trim(),
            reqRow.lokasi || 'Puskesmas / Wilayah Kerja',
            reqRow.from_nip || '',
            reqRow.from_nama,
            reqRow.from_jabatan || '',
            JSON.stringify([{ nama: reqRow.to_nama, jabatan: reqRow.to_jabatan }])
          ).run();
        }
      }

      return jsonResponse({
        success: true,
        message: status === 'accepted' ? `✓ Kolaborasi dari ${reqRow.from_nama} berhasil disetujui!` : `Request kolaborasi dari ${reqRow.from_nama} telah ditolak.`
      });
    }

    if (pathname === '/api/collab/delete' && (method === 'DELETE' || method === 'POST')) {
      const authUser = await getAuthenticatedUser();
      if (!authUser) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi login.' }, 401);
      }
      const body = await request.json();
      const { id } = body;
      if (!id) return jsonResponse({ success: false, error: 'ID request wajib diisi.' }, 400);

      if (isSupabaseConfigured(env)) {
        await supabaseRequest(env, `kolaborasi_request?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
      }
      if (db) await db.prepare('DELETE FROM kolaborasi_request WHERE id = ?').bind(id).run();
      return jsonResponse({ success: true, message: 'Request kolaborasi berhasil dihapus.' });
    }

    // Cleanup: Deduplicate collab requests - keep only the newest per (from_nama, to_nama, tanggal, no_kegiatan) and reset to pending
    if (pathname === '/api/collab/cleanup' && method === 'POST') {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isAdminOnlyRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Hanya Admin yang dapat menjalankan cleanup kolaborasi.' }, 403);
      }
      // 1. Get all collab requests
      const { results: allReqs } = await db.prepare('SELECT * FROM kolaborasi_request ORDER BY created_at DESC').all();

      // 2. Group by unique key
      const seen = new Map();
      const toDelete = [];

      for (const req of (allReqs || [])) {
        const key = `${req.from_nama}|${req.to_nama}|${req.tanggal}|${req.no_kegiatan}`;
        if (seen.has(key)) {
          toDelete.push(req.id);
        } else {
          seen.set(key, req.id);
        }
      }

      // 3. Delete duplicates
      for (const delId of toDelete) {
        await db.prepare('DELETE FROM kolaborasi_request WHERE id = ?').bind(delId).run();
      }

      // 4. Reset all remaining to pending
      await db.prepare("UPDATE kolaborasi_request SET status = 'pending', updated_at = CURRENT_TIMESTAMP").run();

      // 5. Also clean duplicate jadwal_kegiatan entries for collab
      const { results: allJadwal } = await db.prepare("SELECT * FROM jadwal_kegiatan WHERE keterangan LIKE '%Kolaborasi%' ORDER BY created_at DESC").all();
      const seenJadwal = new Map();
      const jadwalToDelete = [];

      for (const j of (allJadwal || [])) {
        const key = `${j.petugas_nama}|${j.tanggal}|${j.nama_kegiatan}`;
        if (seenJadwal.has(key)) {
          jadwalToDelete.push(j.id);
        } else {
          seenJadwal.set(key, j.id);
        }
      }

      for (const delId of jadwalToDelete) {
        await db.prepare('DELETE FROM jadwal_kegiatan WHERE id = ?').bind(delId).run();
      }

      return jsonResponse({
        success: true,
        message: `Cleanup selesai. ${toDelete.length} duplikat request dihapus, ${jadwalToDelete.length} duplikat jadwal dihapus. Semua status direset ke pending.`,
        deletedCollabs: toDelete.length,
        deletedJadwal: jadwalToDelete.length,
        remaining: seen.size
      });
    }

    // ------------------------------------------------------------------------
    // 5. POA BULANAN (/api/poa, /api/poa/save, /api/poa/save-batch, /api/poa/delete) - CLOUDFLARE D1
    // ------------------------------------------------------------------------
    if (pathname === '/api/poa' && method === 'GET') {
      const bulan = url.searchParams.get('bulan');
      const tahun = url.searchParams.get('tahun');
      const nip = (url.searchParams.get('nip') || '').trim();
      const nama = (url.searchParams.get('nama') || url.searchParams.get('petugas') || '').trim();

      if (isSupabaseConfigured(env)) {
        try {
          const allRows = await supabaseRequest(env, 'poa_bulanan?select=*&order=tanggal.asc');
          let filtered = Array.isArray(allRows) ? allRows : [];
          if (bulan && tahun) {
            const mNum = parseInt(bulan, 10);
            const yNum = parseInt(tahun, 10);
            const prefix = `${yNum}-${String(mNum).padStart(2, '0')}-`;
            filtered = filtered.filter(r => (Number(r.bulan) === mNum && Number(r.tahun) === yNum) || String(r.tanggal || '').startsWith(prefix));
          }
          if (nip) filtered = filtered.filter(r => String(r.petugas_nip || '') === nip);
          if (nama) filtered = filtered.filter(r => String(r.petugas_nama || '').toLowerCase().includes(nama.toLowerCase()));
          return jsonResponse({ success: true, total: filtered.length, data: filtered, db_engine: 'supabase' });
        } catch (sbErr) {}
      }

      // Auto-migration: Ensure table poa_bulanan exists with tanggal column
      try {
        await db.prepare(`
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
            anggaran_bok REAL DEFAULT 0,
            sumber_dana TEXT DEFAULT 'BOK Puskesmas',
            status TEXT DEFAULT 'Aktif',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
        `).run();
      } catch (tblErr) {}

      // Add tanggal, keterangan, and petugas_jabatan columns if table exists from previous migrations without it
      try {
        await db.prepare(`ALTER TABLE poa_bulanan ADD COLUMN tanggal DATE;`).run();
      } catch (colErr) {}
      try {
        await db.prepare(`ALTER TABLE poa_bulanan ADD COLUMN keterangan TEXT;`).run();
      } catch (colErr) {}
      try {
        await db.prepare(`ALTER TABLE poa_bulanan ADD COLUMN petugas_jabatan TEXT;`).run();
      } catch (colErr) {}

      let query = 'SELECT * FROM poa_bulanan WHERE 1=1';
      const params = [];

      if (bulan && tahun) {
        const mNum = parseInt(bulan, 10);
        const yNum = parseInt(tahun, 10);
        const mStr = String(mNum).padStart(2, '0');
        query += ' AND ((bulan = ? AND tahun = ?) OR (tanggal LIKE ?))';
        params.push(mNum, yNum, `${yNum}-${mStr}-%`);
      }
      
      // Flexible officer matching
      const searchTerms = [];
      if (nip) {
        searchTerms.push(nip);
        const cleanNip = nip.replace(/[^a-zA-Z0-9]/g, '');
        if (cleanNip && cleanNip !== nip) searchTerms.push(cleanNip);
      }
      if (nama) {
        const cleanNameOnly = nama.replace(/^\d+\.\s*/, '').split('(')[0].replace(/^(dr\.|drg\.|h\.|hj\.)\s*/i, '').trim();
        if (cleanNameOnly) {
          searchTerms.push(cleanNameOnly);
          const words = cleanNameOnly.split(/[\s,.]+/).filter(w => w.length > 3 && !/^(dokter|satker|bidan|perawat|nutrisionis|anda|skm|amd|keb|kep|sgz)$/i.test(w));
          words.forEach(w => searchTerms.push(w));
        }
      }

      if (searchTerms.length > 0) {
        const uniqueTerms = Array.from(new Set(searchTerms));
        const orConditions = uniqueTerms.map(() => '(petugas_nip LIKE ? OR petugas_nama LIKE ? OR id LIKE ?)').join(' OR ');
        query += ` AND (${orConditions})`;
        uniqueTerms.forEach(t => {
          params.push(`%${t}%`, `%${t}%`, `%${t}%`);
        });
      }

      query += ' ORDER BY tanggal ASC, created_at DESC';
      const { results } = params.length > 0 ? await db.prepare(query).bind(...params).all() : await db.prepare(query).all();

      const parsed = (results || []).map(r => {
        let b = r.bulan;
        let y = r.tahun;
        if (r.tanggal && typeof r.tanggal === 'string' && r.tanggal.includes('-')) {
          const p = r.tanggal.split('-');
          y = parseInt(p[0], 10) || y;
          b = parseInt(p[1], 10) || b;
        }
        return {
          ...r,
          bulan: b,
          tahun: y
        };
      });

      return jsonResponse({ success: true, total: parsed.length, data: parsed });
    }

    // Shared Helper: Resolve authenticated SICEKAS actor against D1 users & seed fallback
    const normalizeSicekasNip = (s) => String(s || '').replace(/^(nip|nrp)\.?\s*/i, '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    const cleanSicekasTitle = (s) => String(s || '').toLowerCase().replace(/^\d+\.\s*/, '').split('(')[0].replace(/^(dr\.|drg\.|h\.|hj\.)\s*/i, '').trim();

    const resolveSicekasActor = async (actor) => {
      if (!actor || (!actor.username && !actor.nip && !actor.nama)) {
        return null;
      }
      const aUser = String(actor.username || '').trim().toLowerCase();
      const aNipRaw = String(actor.nip || '').trim();
      const aNipNorm = normalizeSicekasNip(aNipRaw);
      const aNama = String(actor.nama || '').trim().toLowerCase();

      let dbUser = null;
      try {
        if (aUser) {
          dbUser = await db.prepare('SELECT username, nip, nama, role FROM users WHERE LOWER(username) = ? LIMIT 1').bind(aUser).first();
        }
        if (!dbUser && aNipRaw && aNipRaw !== '-' && aNipNorm) {
          dbUser = await db.prepare('SELECT username, nip, nama, role FROM users WHERE nip = ? LIMIT 1').bind(aNipRaw).first();
          if (!dbUser) {
            const cleanedNipText = aNipRaw.replace(/^(nip|nrp)\.?\s*/i, '').trim();
            if (cleanedNipText) {
              dbUser = await db.prepare('SELECT username, nip, nama, role FROM users WHERE nip = ? LIMIT 1').bind(cleanedNipText).first();
            }
          }
        }
        if (!dbUser && aNama) {
          dbUser = await db.prepare('SELECT username, nip, nama, role FROM users WHERE LOWER(nama) = ? LIMIT 1').bind(aNama).first();
        }
      } catch (e) {}

      if (!dbUser) {
        const seedMatch = OFFICIAL_39_USERS.find(u =>
          (aUser && u[1].toLowerCase() === aUser) ||
          (aNipNorm && normalizeSicekasNip(u[3]) === aNipNorm) ||
          (aNama && u[5].toLowerCase() === aNama)
        );
        if (seedMatch) {
          dbUser = { username: seedMatch[1], nip: seedMatch[3], nama: seedMatch[5], role: seedMatch[8] };
        }
      }
      return dbUser;
    };

    const isSicekasAdminUser = (dbUser) => {
      if (!dbUser) return false;
      const roleLower = String(dbUser.role || '').toLowerCase();
      const unameLower = String(dbUser.username || '').toLowerCase();
      return roleLower.includes('admin') || unameLower === 'ozie' || unameLower === 'admin';
    };

    const doesTargetMatchUser = (dbUser, t = {}) => {
      if (!dbUser) return false;
      const uUser = String(dbUser.username || '').trim().toLowerCase();
      const uNipNorm = normalizeSicekasNip(dbUser.nip);
      const uNamaClean = cleanSicekasTitle(dbUser.nama);

      const tUser = String(t.username || '').trim().toLowerCase();
      const tNipNorm = normalizeSicekasNip(t.nip);
      const tNamaClean = cleanSicekasTitle(t.nama);

      if (tUser && tUser !== 'all' && tUser !== 'puskesmas') {
        if (tUser === uUser) return true;
        // Explicit different username owner -> do not match on loose name
        return false;
      }

      const nipMatch = Boolean(uNipNorm && tNipNorm && uNipNorm === tNipNorm);
      const namaMatch = Boolean(uNamaClean && tNamaClean && (tNamaClean === uNamaClean || tNamaClean.includes(uNamaClean) || uNamaClean.includes(tNamaClean)));
      return nipMatch || namaMatch;
    };

    // Helper: Verify POA write/delete permissions against D1 users table
    const authorizePoaActor = async (actor, targets = []) => {
      if (!actor || (!actor.username && !actor.nip && !actor.nama)) {
        return { allowed: true };
      }
      const dbUser = await resolveSicekasActor(actor);
      if (!dbUser) {
        return { allowed: false, error: 'Akses Ditolak: Akun petugas tidak terverifikasi.' };
      }
      if (isSicekasAdminUser(dbUser)) {
        return { allowed: true, user: dbUser };
      }
      for (const t of targets) {
        if (!doesTargetMatchUser(dbUser, t)) {
          return { allowed: false, error: 'Akses Ditolak: Pengguna non-Admin hanya dapat mengisi atau mengubah POA milik sendiri!' };
        }
      }
      return { allowed: true, user: dbUser };
    };

    if (pathname === '/api/poa/save' && method === 'POST') {
      const item = await request.json();
      const cleanNip = (item.petugas_nip || item.nip || '').trim();
      const cleanNama = (item.petugas_nama || item.nama || '').trim();

      const authRes = await authorizePoaActor(item.actor, [{ nip: cleanNip, nama: cleanNama }]);
      if (!authRes.allowed) {
        return jsonResponse({ success: false, error: authRes.error }, 403);
      }
      const nipIdentifier = (cleanNip || cleanNama || 'user').replace(/[^a-zA-Z0-9]/g, '');
      const id = item.id || `poa-${item.tanggal || Date.now()}-${nipIdentifier}`;
      
      let bulan = parseInt(item.bulan, 10);
      let tahun = parseInt(item.tahun, 10);
      if (isNaN(bulan) || isNaN(tahun)) {
        if (item.tanggal && typeof item.tanggal === 'string' && item.tanggal.includes('-')) {
          const parts = item.tanggal.split('-');
          tahun = isNaN(tahun) ? parseInt(parts[0], 10) : tahun;
          bulan = isNaN(bulan) ? parseInt(parts[1], 10) : bulan;
        } else {
          const now = new Date();
          bulan = now.getMonth() + 1;
          tahun = now.getFullYear();
        }
      }

      // Auto-migration
      try {
        await db.prepare(`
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
            anggaran_bok REAL DEFAULT 0,
            sumber_dana TEXT DEFAULT 'BOK Puskesmas',
            status TEXT DEFAULT 'Aktif',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
        `).run();
      } catch (tblErr) {}

      // Add tanggal, keterangan, and petugas_jabatan column if missing
      try {
        await db.prepare(`ALTER TABLE poa_bulanan ADD COLUMN tanggal DATE;`).run();
      } catch (colErr) {}
      try {
        await db.prepare(`ALTER TABLE poa_bulanan ADD COLUMN keterangan TEXT;`).run();
      } catch (colErr) {}
      try {
        await db.prepare(`ALTER TABLE poa_bulanan ADD COLUMN petugas_jabatan TEXT;`).run();
      } catch (colErr) {}

      await db.prepare(`
        INSERT INTO poa_bulanan (
          id, tanggal, bulan, tahun, petugas_nip, petugas_nama, petugas_jabatan,
          program_kesehatan, uraian_kegiatan, keterangan, target_sasaran,
          lokasi_pelaksanaan, vol_kegiatan, satuan, anggaran_bok, sumber_dana, status, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO UPDATE SET
          tanggal = excluded.tanggal,
          bulan = excluded.bulan,
          tahun = excluded.tahun,
          petugas_nip = excluded.petugas_nip,
          petugas_nama = excluded.petugas_nama,
          petugas_jabatan = excluded.petugas_jabatan,
          program_kesehatan = excluded.program_kesehatan,
          uraian_kegiatan = excluded.uraian_kegiatan,
          keterangan = excluded.keterangan,
          target_sasaran = excluded.target_sasaran,
          lokasi_pelaksanaan = excluded.lokasi_pelaksanaan,
          vol_kegiatan = excluded.vol_kegiatan,
          satuan = excluded.satuan,
          anggaran_bok = excluded.anggaran_bok,
          sumber_dana = excluded.sumber_dana,
          status = excluded.status,
          updated_at = CURRENT_TIMESTAMP
      `).bind(
        id,
        item.tanggal || '',
        bulan,
        tahun,
        cleanNip,
        cleanNama,
        item.petugas_jabatan || item.jabatan || '',
        item.program_kesehatan || item.program || 'BOK Puskesmas',
        item.uraian_kegiatan || item.uraian || item.kegiatan || item.nama_kegiatan || '',
        item.keterangan || '',
        item.target_sasaran || '',
        item.lokasi_pelaksanaan || item.lokasi || 'Puskesmas / Wilayah Kerja',
        parseInt(item.vol_kegiatan) || 1,
        item.satuan || 'Kegiatan',
        parseFloat(item.anggaran_bok) || 0,
        item.sumber_dana || 'BOK Puskesmas',
        item.status || 'Aktif'
      ).run();

      if (isSupabaseConfigured(env)) {
        await supabaseRequest(env, 'poa_bulanan?on_conflict=id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: {
            id,
            tanggal: item.tanggal || null,
            bulan,
            tahun,
            petugas_nip: cleanNip,
            petugas_nama: cleanNama,
            petugas_jabatan: item.petugas_jabatan || item.jabatan || '',
            program_kesehatan: item.program_kesehatan || item.program || 'BOK Puskesmas',
            uraian_kegiatan: item.uraian_kegiatan || item.uraian || item.kegiatan || item.nama_kegiatan || '',
            keterangan: item.keterangan || '',
            target_sasaran: item.target_sasaran || '',
            lokasi_pelaksanaan: item.lokasi_pelaksanaan || item.lokasi || 'Puskesmas / Wilayah Kerja',
            vol_kegiatan: parseInt(item.vol_kegiatan) || 1,
            satuan: item.satuan || 'Kegiatan',
            anggaran_bok: parseFloat(item.anggaran_bok) || 0,
            sumber_dana: item.sumber_dana || 'BOK Puskesmas',
            status: item.status || 'Aktif',
            updated_at: new Date().toISOString()
          }
        }).catch(() => {});
        if (!db) return jsonResponse({ success: true, message: 'POA Bulanan berhasil disimpan ke Supabase!', id });
      }

      return jsonResponse({ success: true, message: 'POA Bulanan berhasil disimpan!', id });
    }

    if (pathname === '/api/poa/save-batch' && method === 'POST') {
      const body = await request.json();
      const items = Array.isArray(body.items) ? body.items : (Array.isArray(body) ? body : []);
      const deletedIds = Array.isArray(body.deletedIds) ? body.deletedIds : [];

      const targets = items.map(it => ({
        nip: (it.petugas_nip || it.nip || '').trim(),
        nama: (it.petugas_nama || it.nama || '').trim()
      }));
      for (const delId of deletedIds) {
        if (delId) {
          try {
            const existingRow = await db.prepare('SELECT petugas_nip, petugas_nama FROM poa_bulanan WHERE id = ? LIMIT 1').bind(delId).first();
            if (existingRow) {
              targets.push({ nip: existingRow.petugas_nip || '', nama: existingRow.petugas_nama || '' });
            }
          } catch (e) {}
        }
      }
      const authRes = await authorizePoaActor(body.actor, targets);
      if (!authRes.allowed) {
        return jsonResponse({ success: false, error: authRes.error }, 403);
      }

      // Auto-migration
      try {
        await db.prepare(`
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
            anggaran_bok REAL DEFAULT 0,
            sumber_dana TEXT DEFAULT 'BOK Puskesmas',
            status TEXT DEFAULT 'Aktif',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
        `).run();
      } catch (tblErr) {}

      try {
        await db.prepare(`ALTER TABLE poa_bulanan ADD COLUMN tanggal DATE;`).run();
      } catch (colErr) {}
      try {
        await db.prepare(`ALTER TABLE poa_bulanan ADD COLUMN keterangan TEXT;`).run();
      } catch (colErr) {}
      try {
        await db.prepare(`ALTER TABLE poa_bulanan ADD COLUMN petugas_jabatan TEXT;`).run();
      } catch (colErr) {}

      const statements = [];

      for (const item of items) {
        const cleanNip = (item.petugas_nip || item.nip || '').trim();
        const cleanNama = (item.petugas_nama || item.nama || '').trim();
        const nipIdentifier = (cleanNip || cleanNama || 'user').replace(/[^a-zA-Z0-9]/g, '');
        const id = item.id || `poa-${item.tanggal || Date.now()}-${nipIdentifier}`;

        let bulan = parseInt(item.bulan, 10);
        let tahun = parseInt(item.tahun, 10);
        if (isNaN(bulan) || isNaN(tahun)) {
          if (item.tanggal && typeof item.tanggal === 'string' && item.tanggal.includes('-')) {
            const parts = item.tanggal.split('-');
            tahun = isNaN(tahun) ? parseInt(parts[0], 10) : tahun;
            bulan = isNaN(bulan) ? parseInt(parts[1], 10) : bulan;
          } else {
            const now = new Date();
            bulan = now.getMonth() + 1;
            tahun = now.getFullYear();
          }
        }

        statements.push(db.prepare(`
          INSERT INTO poa_bulanan (
            id, tanggal, bulan, tahun, petugas_nip, petugas_nama, petugas_jabatan,
            program_kesehatan, uraian_kegiatan, keterangan, target_sasaran,
            lokasi_pelaksanaan, vol_kegiatan, satuan, anggaran_bok, sumber_dana, status, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          ON CONFLICT(id) DO UPDATE SET
            tanggal = excluded.tanggal,
            bulan = excluded.bulan,
            tahun = excluded.tahun,
            petugas_nip = excluded.petugas_nip,
            petugas_nama = excluded.petugas_nama,
            petugas_jabatan = excluded.petugas_jabatan,
            program_kesehatan = excluded.program_kesehatan,
            uraian_kegiatan = excluded.uraian_kegiatan,
            keterangan = excluded.keterangan,
            target_sasaran = excluded.target_sasaran,
            lokasi_pelaksanaan = excluded.lokasi_pelaksanaan,
            vol_kegiatan = excluded.vol_kegiatan,
            satuan = excluded.satuan,
            anggaran_bok = excluded.anggaran_bok,
            sumber_dana = excluded.sumber_dana,
            status = excluded.status,
            updated_at = CURRENT_TIMESTAMP
        `).bind(
          id,
          item.tanggal || '',
          bulan,
          tahun,
          cleanNip,
          cleanNama,
          item.petugas_jabatan || item.jabatan || '',
          item.program_kesehatan || item.program || 'BOK Puskesmas',
          item.uraian_kegiatan || item.uraian || item.kegiatan || item.nama_kegiatan || '',
          item.keterangan || '',
          item.target_sasaran || '',
          item.lokasi_pelaksanaan || item.lokasi || 'Puskesmas / Wilayah Kerja',
          parseInt(item.vol_kegiatan) || 1,
          item.satuan || 'Kegiatan',
          parseFloat(item.anggaran_bok) || 0,
          item.sumber_dana || 'BOK Puskesmas',
          item.status || 'Aktif'
        ));
      }

      for (const delId of deletedIds) {
        if (delId) {
          statements.push(db.prepare('DELETE FROM poa_bulanan WHERE id = ?').bind(delId));
        }
      }

      if (statements.length > 0) {
        await db.batch(statements);
      }

      return jsonResponse({
        success: true,
        message: `Berhasil menyimpan batch ${items.length} data POA ke Cloudflare D1!`,
        count: items.length
      });
    }

    if (pathname === '/api/poa/delete' && (method === 'DELETE' || method === 'POST')) {
      const body = await request.json();
      const { id, actor } = body;

      if (!id) {
        return jsonResponse({ success: false, error: 'ID POA wajib disertakan!' }, 400);
      }

      try {
        const existingRow = await db.prepare('SELECT petugas_nip, petugas_nama FROM poa_bulanan WHERE id = ? LIMIT 1').bind(id).first();
        if (existingRow) {
          const authRes = await authorizePoaActor(actor, [{ nip: existingRow.petugas_nip || '', nama: existingRow.petugas_nama || '' }]);
          if (!authRes.allowed) {
            return jsonResponse({ success: false, error: authRes.error }, 403);
          }
        }
      } catch (e) {}

      if (isSupabaseConfigured(env)) {
        await supabaseRequest(env, `poa_bulanan?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
      }
      if (db) await db.prepare('DELETE FROM poa_bulanan WHERE id = ?').bind(id).run();
      return jsonResponse({ success: true, message: `Data POA [${id}] berhasil dihapus.` });
    }

    // ------------------------------------------------------------------------
    // ------------------------------------------------------------------------
    // 6. TP POL JASPEL (/api/tppol, /api/tppol/save, /api/tppol/evidence)
    // ------------------------------------------------------------------------
    const authorizeTpPolActor = async (actor, targets = []) => {
      if (!actor || (!actor.username && !actor.nip && !actor.nama)) {
        return { allowed: true };
      }
      const dbUser = await resolveSicekasActor(actor);
      if (!dbUser) {
        return { allowed: false, error: 'Akses Ditolak: Akun petugas tidak terverifikasi.' };
      }
      const roleLower = String(dbUser.role || '').toLowerCase();
      if (isSicekasAdminUser(dbUser) || roleLower.includes('pj klaster')) {
        return { allowed: true, user: dbUser };
      }
      for (const t of targets) {
        if (!doesTargetMatchUser(dbUser, t)) {
          return { allowed: false, error: 'Akses Ditolak: Hanya Admin dan PJ Klaster yang dapat mengakses atau mengubah Jaspel petugas lain!' };
        }
      }
      return { allowed: true, user: dbUser };
    };

    if (pathname === '/api/tppol' && method === 'GET') {
      try {
        const bulan = url.searchParams.get('bulan');
        const tahun = url.searchParams.get('tahun');
        const nip = url.searchParams.get('nip');
        const nama = url.searchParams.get('nama');
        const actorUser = url.searchParams.get('actor_username') || '';
        const actorNip = url.searchParams.get('actor_nip') || '';
        const actorNama = url.searchParams.get('actor_nama') || '';

        if (actorUser || actorNip || actorNama) {
          const authRes = await authorizeTpPolActor(
            { username: actorUser, nip: actorNip, nama: actorNama },
            [{ nip: nip || '', nama: nama || '' }]
          );
          if (!authRes.allowed) {
            return jsonResponse({ success: false, error: authRes.error }, 403);
          }
        }

        if (isSupabaseConfigured(env)) {
          try {
            const allRows = await supabaseRequest(env, 'tppol_jaspel?select=*&order=updated_at.desc');
            let filtered = Array.isArray(allRows) ? allRows : [];
            if (bulan && tahun) {
              filtered = filtered.filter(r => Number(r.bulan) === parseInt(bulan, 10) && Number(r.tahun) === parseInt(tahun, 10));
            }
            if (nip) filtered = filtered.filter(r => r.petugas_nip === nip);
            if (nama) filtered = filtered.filter(r => String(r.petugas_nama || '').toLowerCase().includes(nama.toLowerCase()));
            return jsonResponse({ success: true, total: filtered.length, data: filtered, db_engine: 'supabase' });
          } catch (sbErr) {}
        }

        let query = 'SELECT * FROM tppol_jaspel WHERE 1=1';
        const params = [];

        if (bulan && tahun) {
          query += ' AND bulan = ? AND tahun = ?';
          params.push(parseInt(bulan), parseInt(tahun));
        }
        if (nip) {
          const cleanNip = nip.replace(/[\s.]+/g, '');
          query += " AND (REPLACE(REPLACE(petugas_nip, ' ', ''), '.', '') = ? OR petugas_nip = ? OR petugas_nip LIKE ?)";
          params.push(cleanNip, nip, `%${cleanNip}%`);
        }
        if (nama) {
          query += ' AND (petugas_nama = ? OR petugas_nama LIKE ?)';
          params.push(nama, `%${nama}%`);
        }

        query += ' ORDER BY updated_at DESC, created_at DESC';
        const { results } = await db.prepare(query).bind(...params).all();
        
        const cleanResults = (results || []).map(r => {
          if (!r.form_data && r.catatan && r.catatan.startsWith('FORM_DATA:')) {
            r.form_data = r.catatan.substring(10);
          }
          return r;
        });

        return jsonResponse({ success: true, total: cleanResults.length, data: cleanResults });
      } catch (err) {
        return jsonResponse({ success: false, error: err.message }, 500);
      }
    }

    if (pathname === '/api/tppol/save' && method === 'POST') {
      try {
        const item = await request.json();
        const authRes = await authorizeTpPolActor(item.actor, [{
          nip: item.petugas_nip || item.nip || '',
          nama: item.petugas_nama || item.nama || ''
        }]);
        if (!authRes.allowed) {
          return jsonResponse({ success: false, error: authRes.error }, 403);
        }
        const nipClean = String(item.petugas_nip || item.nip || '').replace(/[\s.]+/g, '');
        const id = item.id || `tppol-${nipClean || 'user'}-${item.bulan || '0'}-${item.tahun || '2026'}`;
        const bulan = parseInt(item.bulan) || (new Date().getMonth() + 1);
        const tahun = parseInt(item.tahun) || new Date().getFullYear();
        const formDataStr = typeof item.form_data === 'object' ? JSON.stringify(item.form_data) : (item.form_data || '');

        // Auto-migration: Ensure table exists
        try {
          await db.prepare(`
            CREATE TABLE IF NOT EXISTS tppol_jaspel (
              id TEXT PRIMARY KEY,
              bulan INTEGER NOT NULL,
              tahun INTEGER NOT NULL,
              petugas_nip TEXT NOT NULL,
              petugas_nama TEXT NOT NULL,
              petugas_jabatan TEXT NOT NULL,
              skor_kehadiran REAL DEFAULT 100.0,
              skor_pelayanan REAL DEFAULT 95.0,
              skor_administrasi REAL DEFAULT 90.0,
              skor_perilaku REAL DEFAULT 95.0,
              total_skor REAL DEFAULT 95.0,
              catatan TEXT,
              form_data TEXT,
              status_verifikasi TEXT DEFAULT 'Terverifikasi',
              verified_by TEXT,
              verified_at DATETIME,
              created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
              updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );
          `).run();
        } catch (tblErr) {}

        // Auto-migration: Ensure form_data column exists
        try {
          await db.prepare(`ALTER TABLE tppol_jaspel ADD COLUMN form_data TEXT;`).run();
        } catch (colErr) {}

        try {
          await db.prepare(`
            INSERT INTO tppol_jaspel (id, bulan, tahun, petugas_nip, petugas_nama, petugas_jabatan, skor_kehadiran, skor_pelayanan, skor_administrasi, skor_perilaku, total_skor, catatan, form_data, status_verifikasi, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              bulan = excluded.bulan,
              tahun = excluded.tahun,
              petugas_nama = excluded.petugas_nama,
              petugas_jabatan = excluded.petugas_jabatan,
              skor_kehadiran = excluded.skor_kehadiran,
              skor_pelayanan = excluded.skor_pelayanan,
              skor_administrasi = excluded.skor_administrasi,
              skor_perilaku = excluded.skor_perilaku,
              total_skor = excluded.total_skor,
              catatan = excluded.catatan,
              form_data = excluded.form_data,
              status_verifikasi = excluded.status_verifikasi,
              updated_at = CURRENT_TIMESTAMP
          `).bind(
            id,
            bulan,
            tahun,
            item.petugas_nip || item.nip || '',
            item.petugas_nama || item.nama || '',
            item.petugas_jabatan || item.jabatan || '',
            parseFloat(item.skor_kehadiran) || 100.0,
            parseFloat(item.skor_pelayanan) || 95.0,
            parseFloat(item.skor_administrasi) || 90.0,
            parseFloat(item.skor_perilaku) || 95.0,
            parseFloat(item.total_skor) || 95.0,
            item.catatan || '',
            formDataStr,
            item.status_verifikasi || 'Terverifikasi'
          ).run();
        } catch (insertErr) {
          // Fallback if form_data is blocked: store in catatan column
          await db.prepare(`
            INSERT INTO tppol_jaspel (id, bulan, tahun, petugas_nip, petugas_nama, petugas_jabatan, skor_kehadiran, skor_pelayanan, skor_administrasi, skor_perilaku, total_skor, catatan, status_verifikasi, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              bulan = excluded.bulan,
              tahun = excluded.tahun,
              petugas_nama = excluded.petugas_nama,
              petugas_jabatan = excluded.petugas_jabatan,
              skor_kehadiran = excluded.skor_kehadiran,
              skor_pelayanan = excluded.skor_pelayanan,
              skor_administrasi = excluded.skor_administrasi,
              skor_perilaku = excluded.skor_perilaku,
              total_skor = excluded.total_skor,
              catatan = excluded.catatan,
              status_verifikasi = excluded.status_verifikasi,
              updated_at = CURRENT_TIMESTAMP
          `).bind(
            id,
            bulan,
            tahun,
            item.petugas_nip || item.nip || '',
            item.petugas_nama || item.nama || '',
            item.petugas_jabatan || item.jabatan || '',
            parseFloat(item.skor_kehadiran) || 100.0,
            parseFloat(item.skor_pelayanan) || 95.0,
            parseFloat(item.skor_administrasi) || 90.0,
            parseFloat(item.skor_perilaku) || 95.0,
            parseFloat(item.total_skor) || 95.0,
            formDataStr ? `FORM_DATA:${formDataStr}` : (item.catatan || ''),
            item.status_verifikasi || 'Terverifikasi'
          ).run();
        }

        return jsonResponse({ success: true, message: 'Scoring TP POL berhasil disimpan ke Cloudflare D1!', id });
      } catch (err) {
        return jsonResponse({ success: false, error: err.message }, 500);
      }
    }

    // TP POL EVIDENCE CLOUD SYNC (/api/tppol/evidence)
    if (pathname === '/api/tppol/evidence' && method === 'GET') {
      try {
        const bulan = parseInt(url.searchParams.get('bulan')) || (new Date().getMonth() + 1);
        const tahun = parseInt(url.searchParams.get('tahun')) || new Date().getFullYear();
        const nip = url.searchParams.get('nip') || '';
        const nama = url.searchParams.get('nama') || '';
        const actorUser = url.searchParams.get('actor_username') || '';
        const actorNip = url.searchParams.get('actor_nip') || '';
        const actorNama = url.searchParams.get('actor_nama') || '';

        if (actorUser || actorNip || actorNama) {
          const authRes = await authorizeTpPolActor(
            { username: actorUser, nip: actorNip, nama: actorNama },
            [{ nip, nama }]
          );
          if (!authRes.allowed) {
            return jsonResponse({ success: false, error: authRes.error }, 403);
          }
        }
        const cleanNip = nip.replace(/[\s.]+/g, '');

        let query = 'SELECT form_data FROM tppol_jaspel WHERE bulan = ? AND tahun = ?';
        const params = [bulan, tahun];
        if (cleanNip) {
          query += " AND (REPLACE(REPLACE(petugas_nip, ' ', ''), '.', '') = ? OR petugas_nip LIKE ?)";
          params.push(cleanNip, `%${cleanNip}%`);
        } else if (nama) {
          query += " AND (petugas_nama = ? OR petugas_nama LIKE ?)";
          params.push(nama, `%${nama}%`);
        }
        query += ' ORDER BY updated_at DESC LIMIT 1';

        const record = await db.prepare(query).bind(...params).first();
        let evidenceList = [];
        if (record && record.form_data) {
          try {
            const parsed = typeof record.form_data === 'string' ? JSON.parse(record.form_data) : record.form_data;
            if (Array.isArray(parsed.evidenceList)) {
              evidenceList = parsed.evidenceList;
            }
          } catch (e) {}
        }
        return jsonResponse({ success: true, total: evidenceList.length, data: evidenceList });
      } catch (err) {
        return jsonResponse({ success: false, error: err.message }, 500);
      }
    }

    if (pathname === '/api/tppol/evidence' && method === 'POST') {
      try {
        const body = await request.json();
        const bulan = parseInt(body.bulan) || (new Date().getMonth() + 1);
        const tahun = parseInt(body.tahun) || new Date().getFullYear();
        const nip = body.petugas_nip || body.nip || '';
        const cleanNip = nip.replace(/[\s.]+/g, '');
        const nama = body.petugas_nama || body.nama || '';

        const authRes = await authorizeTpPolActor(body.actor, [{ nip, nama }]);
        if (!authRes.allowed) {
          return jsonResponse({ success: false, error: authRes.error }, 403);
        }
        const jabatan = body.petugas_jabatan || body.jabatan || 'Petugas Puskesmas';
        const evidenceList = Array.isArray(body.evidenceList) ? body.evidenceList : [];

        // Check if existing record exists
        let query = 'SELECT id, form_data FROM tppol_jaspel WHERE bulan = ? AND tahun = ?';
        const params = [bulan, tahun];
        if (cleanNip) {
          query += " AND (REPLACE(REPLACE(petugas_nip, ' ', ''), '.', '') = ? OR petugas_nip LIKE ?)";
          params.push(cleanNip, `%${cleanNip}%`);
        } else if (nama) {
          query += " AND (petugas_nama = ? OR petugas_nama LIKE ?)";
          params.push(nama, `%${nama}%`);
        }
        query += ' ORDER BY updated_at DESC LIMIT 1';

        const existing = await db.prepare(query).bind(...params).first();
        let updatedFormData = {};
        let recordId = existing ? existing.id : `tppol-${cleanNip || encodeURIComponent(nama)}-${bulan}-${tahun}`;

        if (existing && existing.form_data) {
          try {
            updatedFormData = typeof existing.form_data === 'string' ? JSON.parse(existing.form_data) : existing.form_data;
          } catch (e) {}
        }
        updatedFormData.evidenceList = evidenceList;
        updatedFormData.lastEvidenceUpdate = new Date().toISOString();

        if (existing) {
          await db.prepare('UPDATE tppol_jaspel SET form_data = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
            .bind(JSON.stringify(updatedFormData), existing.id).run();
        } else {
          await db.prepare(`
            INSERT INTO tppol_jaspel (id, bulan, tahun, petugas_nip, petugas_nama, petugas_jabatan, form_data, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          `).bind(recordId, bulan, tahun, nip, nama, jabatan, JSON.stringify(updatedFormData)).run();
        }

        return jsonResponse({ success: true, message: 'Evidence list berhasil disinkronisasi ke Cloudflare D1!', total: evidenceList.length });
      } catch (err) {
        return jsonResponse({ success: false, error: err.message }, 500);
      }
    }

    // ------------------------------------------------------------------------
    // 7. SPPD & LPT (/api/sppd, /api/sppd/save, /api/sppd/usage, /api/sppd/delete)
    // ------------------------------------------------------------------------
    const normalizeSppdKeyNip = (val) => String(val || '').replace(/^(nip|nrp)\.?\s*/i, '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    const normalizeSppdKeyNama = (val) => String(val || '').toLowerCase().replace(/^\d+\.\s*/, '').split('(')[0].replace(/^(dr\.|drg\.|h\.|hj\.)\s*/i, '').replace(/\s+/g, ' ').trim();

    const ensureSppdExtraColumns = async () => {
      try { await db.prepare("ALTER TABLE sppd_lpt ADD COLUMN pengikut_data TEXT DEFAULT '[]'").run(); } catch(e) {}
      try { await db.prepare("ALTER TABLE sppd_lpt ADD COLUMN created_by_username TEXT").run(); } catch(e) {}
      try { await db.prepare("ALTER TABLE sppd_lpt ADD COLUMN created_by_nama TEXT").run(); } catch(e) {}
      try { await db.prepare("ALTER TABLE sppd_templates ADD COLUMN created_by_nama TEXT").run(); } catch(e) {}
    };

    const parsePengikutList = (raw) => {
      let arr = [];
      if (Array.isArray(raw)) arr = raw;
      else if (typeof raw === 'string' && raw.trim()) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) arr = parsed;
        } catch (e) {}
      }
      return arr.map(p => {
        if (!p) return null;
        if (typeof p === 'string') {
          const nm = p.trim();
          return nm ? { nama: nm, nip: '', ket: '' } : null;
        }
        const selectVal = String(p.selectVal || '').trim();
        const customNama = String(p.customNama || '').trim();
        const directNama = String(p.nama || '').trim();
        const nama = (selectVal === '__custom__' ? customNama : (selectVal || customNama || directNama)).trim();
        const nip = String(p.customNip || p.nip || '').trim();
        const ket = String(p.customKet || p.ket || '').trim();
        if (!nama || nama === '__custom__') return null;
        return { nama, nip, ket };
      }).filter(Boolean);
    };

    const extractSppdParticipants = (pegawaiNama, pegawaiNip, pengikutRaw) => {
      const list = [];
      const seen = new Set();
      const pushPerson = (nama, nip, role) => {
        const cleanNama = String(nama || '').trim();
        const cleanNip = String(nip || '').trim();
        if (!cleanNama) return;
        const key = normalizeSppdKeyNama(cleanNama) || normalizeSppdKeyNip(cleanNip);
        if (!key || seen.has(key)) return;
        seen.add(key);
        list.push({
          nama: cleanNama,
          nip: cleanNip,
          normNama: normalizeSppdKeyNama(cleanNama),
          normNip: normalizeSppdKeyNip(cleanNip),
          role
        });
      };
      pushPerson(pegawaiNama, pegawaiNip, 'Pelaksana');
      parsePengikutList(pengikutRaw).forEach(p => pushPerson(p.nama, p.nip, 'Pengikut'));
      return list;
    };

    const doDateRangesOverlap = (startA, endA, startB, endB) => {
      const sA = String(startA || '').trim().slice(0, 10);
      const eA = String(endA || startA || '').trim().slice(0, 10);
      const sB = String(startB || '').trim().slice(0, 10);
      const eB = String(endB || startB || '').trim().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(sA) || !/^\d{4}-\d{2}-\d{2}$/.test(sB)) return false;
      const effEA = /^\d{4}-\d{2}-\d{2}$/.test(eA) && eA >= sA ? eA : sA;
      const effEB = /^\d{4}-\d{2}-\d{2}$/.test(eB) && eB >= sB ? eB : sB;
      return sA <= effEB && sB <= effEA;
    };

    const collectAllUsedSppdRecords = async () => {
      await ensureSppdExtraColumns();
      const [usersRes, sppdRes, tmplRes] = await Promise.all([
        db.prepare('SELECT username, nama, nip FROM users').all().catch(() => ({ results: [] })),
        db.prepare('SELECT * FROM sppd_lpt ORDER BY tanggal_berangkat DESC, created_at DESC').all().catch(() => ({ results: [] })),
        db.prepare("SELECT * FROM sppd_templates WHERE (template_type = 'sppd' OR template_type IS NULL) AND id NOT LIKE 'tmpl-default-%' ORDER BY tgl_berangkat DESC, created_at DESC").all().catch(() => ({ results: [] }))
      ]);

      const userMap = new Map();
      (usersRes.results || []).forEach(u => {
        if (u.username) userMap.set(String(u.username).trim().toLowerCase(), u.nama || u.username);
      });

      const combined = [];
      (sppdRes.results || []).forEach(r => {
        const start = String(r.tanggal_berangkat || '').trim().slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return;
        const end = String(r.tanggal_kembali || start).trim().slice(0, 10);
        const creatorUser = String(r.created_by_username || '').trim();
        const creatorName = String(r.created_by_nama || '').trim() || (creatorUser ? userMap.get(creatorUser.toLowerCase()) : '') || r.petugas_nama || 'Petugas';
        const pengikut = parsePengikutList(r.pengikut_data);
        const participants = extractSppdParticipants(r.petugas_nama, r.petugas_nip, pengikut);
        combined.push({
          id: r.id,
          source: 'sppd_lpt',
          no_surat: r.no_surat || '',
          tgl_berangkat: start,
          tgl_kembali: /^\d{4}-\d{2}-\d{2}$/.test(end) && end >= start ? end : start,
          maksud_kegiatan: r.maksud_perjalanan || '',
          tempat_tujuan: r.tempat_tujuan || '',
          pegawai_nama: r.petugas_nama || '',
          pegawai_nip: r.petugas_nip || '',
          pengikut_data: pengikut,
          orang_list: participants.map(p => p.nama),
          pembuat_username: creatorUser,
          pembuat_nama: creatorName,
          created_at: r.created_at,
          updated_at: r.updated_at
        });
      });

      (tmplRes.results || []).forEach(t => {
        const start = String(t.tgl_berangkat || '').trim().slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return;
        const end = String(t.tgl_kembali || start).trim().slice(0, 10);
        const creatorUser = String(t.username || '').trim();
        const creatorName = String(t.created_by_nama || '').trim() || (creatorUser ? userMap.get(creatorUser.toLowerCase()) : '') || t.pegawai_nama || 'Petugas';
        const pengikut = parsePengikutList(t.pengikut_data);
        const participants = extractSppdParticipants(t.pegawai_nama, t.pegawai_nip, pengikut);
        combined.push({
          id: t.id,
          source: 'sppd_templates',
          no_surat: t.no_surat || '',
          tgl_berangkat: start,
          tgl_kembali: /^\d{4}-\d{2}-\d{2}$/.test(end) && end >= start ? end : start,
          maksud_kegiatan: t.maksud_kegiatan || t.nama_template || '',
          tempat_tujuan: t.tempat_tujuan || '',
          pegawai_nama: t.pegawai_nama || '',
          pegawai_nip: t.pegawai_nip || '',
          pengikut_data: pengikut,
          orang_list: participants.map(p => p.nama),
          pembuat_username: creatorUser,
          pembuat_nama: creatorName,
          created_at: t.created_at,
          updated_at: t.updated_at
        });
      });

      combined.sort((a, b) => (b.tgl_berangkat || '').localeCompare(a.tgl_berangkat || '') || (b.created_at || '').localeCompare(a.created_at || ''));
      return combined;
    };

    const checkSppdDateConflicts = async ({ excludeId, tgl_berangkat, tgl_kembali, pegawai_nama, pegawai_nip, pengikut_data }) => {
      const start = String(tgl_berangkat || '').trim().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return [];
      const end = String(tgl_kembali || start).trim().slice(0, 10);
      const candidatePeople = extractSppdParticipants(pegawai_nama, pegawai_nip, pengikut_data);
      if (candidatePeople.length === 0) return [];

      const existingRecords = await collectAllUsedSppdRecords();
      const conflicts = [];

      for (const rec of existingRecords) {
        if (excludeId && rec.id === excludeId) continue;
        if (!doDateRangesOverlap(start, end, rec.tgl_berangkat, rec.tgl_kembali)) continue;

        const recPeople = extractSppdParticipants(rec.pegawai_nama, rec.pegawai_nip, rec.pengikut_data);
        const matchedNames = [];
        for (const cand of candidatePeople) {
          const hit = recPeople.find(rp =>
            (cand.normNip && rp.normNip && cand.normNip === rp.normNip) ||
            (cand.normNama && rp.normNama && cand.normNama === rp.normNama)
          );
          if (hit) matchedNames.push(cand.nama);
        }
        if (matchedNames.length > 0) {
          conflicts.push({
            id: rec.id,
            source: rec.source,
            tgl_berangkat: rec.tgl_berangkat,
            tgl_kembali: rec.tgl_kembali,
            maksud_kegiatan: rec.maksud_kegiatan,
            pembuat_username: rec.pembuat_username || '',
            pembuat_nama: rec.pembuat_nama,
            matched_names: matchedNames
          });
        }
      }
      return conflicts;
    };

    const authorizeSppdActor = async (actor, targets = []) => {
      const sessionUser = await getAuthenticatedUser();
      const effectiveActor = sessionUser || actor;
      if (!effectiveActor || (!effectiveActor.username && !effectiveActor.nip && !effectiveActor.nama)) {
        return { allowed: false, error: 'Akses Ditolak: Sesi login tidak ditemukan atau telah berakhir.' };
      }
      const dbUser = await resolveSicekasActor(effectiveActor);
      if (!dbUser) {
        return { allowed: false, error: 'Akses Ditolak: Akun petugas tidak terverifikasi.' };
      }
      if (isSicekasAdminUser(dbUser)) {
        return { allowed: true, user: dbUser, isAdmin: true };
      }
      for (const t of targets) {
        if (!doesTargetMatchUser(dbUser, t)) {
          return { allowed: false, error: 'Akses Ditolak: Selain Admin tidak dapat mengakses atau mengubah SPPD petugas lain!' };
        }
      }
      return { allowed: true, user: dbUser, isAdmin: false };
    };

    const getActorFromQuery = (searchParams) => {
      const username = searchParams.get('actor_username') || '';
      const nip = searchParams.get('actor_nip') || '';
      const nama = searchParams.get('actor_nama') || '';
      if (!username && !nip && !nama) return null;
      return { username, nip, nama };
    };

    if (pathname === '/api/sppd/usage' && method === 'GET') {
      const bulan = url.searchParams.get('bulan');
      const tahun = url.searchParams.get('tahun');
      let records = await collectAllUsedSppdRecords();

      if (bulan && tahun) {
        const bStr = String(parseInt(bulan, 10)).padStart(2, '0');
        const tStr = String(parseInt(tahun, 10));
        const monthStart = `${tStr}-${bStr}-01`;
        const lastDay = new Date(parseInt(tahun, 10), parseInt(bulan, 10), 0).getDate();
        const monthEnd = `${tStr}-${bStr}-${String(lastDay).padStart(2, '0')}`;
        records = records.filter(r => doDateRangesOverlap(r.tgl_berangkat, r.tgl_kembali, monthStart, monthEnd));
      }

      return jsonResponse({ success: true, total: records.length, data: records });
    }

    if (pathname === '/api/sppd' && method === 'GET') {
      const id = url.searchParams.get('id');
      const nip = url.searchParams.get('nip');
      const queryActor = getActorFromQuery(url.searchParams);

      let actorUser = null;
      let actorIsAdmin = true;
      if (queryActor) {
        actorUser = await resolveSicekasActor(queryActor);
        if (!actorUser) {
          return jsonResponse({ success: false, error: 'Akses Ditolak: Akun petugas tidak terverifikasi.' }, 403);
        }
        actorIsAdmin = isSicekasAdminUser(actorUser);
        if (!actorIsAdmin && nip && !doesTargetMatchUser(actorUser, { nip })) {
          return jsonResponse({ success: false, error: 'Akses Ditolak: Selain Admin tidak dapat mengakses SPPD petugas lain!' }, 403);
        }
      }

      let results = [];
      let loadedFromSb = false;
      if (isSupabaseConfigured(env)) {
        try {
          const allRows = await supabaseRequest(env, 'sppd_lpt?select=*&order=created_at.desc');
          results = Array.isArray(allRows) ? allRows : [];
          if (id) results = results.filter(r => r.id === id);
          if (nip) results = results.filter(r => r.petugas_nip === nip);
          loadedFromSb = true;
        } catch (sbErr) {}
      }
      if (!loadedFromSb && db) {
        let query = 'SELECT * FROM sppd_lpt WHERE 1=1';
        const params = [];
        if (id) { query += ' AND id = ?'; params.push(id); }
        if (nip) { query += ' AND petugas_nip = ?'; params.push(nip); }

        query += ' ORDER BY created_at DESC';
        const res = await db.prepare(query).bind(...params).all();
        results = res.results || [];
      }

      if (actorUser && !actorIsAdmin) {
        const filtered = (results || []).filter(row =>
          doesTargetMatchUser(actorUser, {
            username: row.username || '',
            nip: row.petugas_nip || '',
            nama: row.petugas_nama || ''
          })
        );
        if (id && (results || []).length > 0 && filtered.length === 0) {
          return jsonResponse({ success: false, error: 'Akses Ditolak: Selain Admin tidak dapat mengakses SPPD petugas lain!' }, 403);
        }
        results = filtered;
      }

      return jsonResponse({ success: true, total: (results || []).length, data: results || [] });
    }

    if (pathname === '/api/sppd/save' && method === 'POST') {
      await ensureSppdExtraColumns();
      const item = await request.json();
      const id = item.id || `sppd-${Date.now()}`;
      const fotoJson = typeof item.foto_dokumentasi === 'string' ? item.foto_dokumentasi : JSON.stringify(item.foto_dokumentasi || []);
      const pengikutJson = typeof item.pengikut_data === 'string' ? item.pengikut_data : JSON.stringify(item.pengikut_data || []);

      const existing = await db.prepare('SELECT id, petugas_nip, petugas_nama, created_by_username FROM sppd_lpt WHERE id = ?').bind(id).first();
      const targets = [{ nip: item.petugas_nip || '', nama: item.petugas_nama || '' }];
      if (existing) {
        targets.push({ username: existing.created_by_username || '', nip: existing.petugas_nip || '', nama: existing.petugas_nama || '' });
      }
      const authRes = await authorizeSppdActor(item.actor, targets);
      if (!authRes.allowed) {
        return jsonResponse({ success: false, error: authRes.error }, 403);
      }

      // Check date & participant conflicts across all accounts (pelaksana + pengikut)
      const conflicts = await checkSppdDateConflicts({
        excludeId: id,
        tgl_berangkat: item.tanggal_berangkat,
        tgl_kembali: item.tanggal_kembali,
        pegawai_nama: item.petugas_nama,
        pegawai_nip: item.petugas_nip,
        pengikut_data: pengikutJson
      });
      if (conflicts.length > 0 && !item.allow_conflict) {
        const first = conflicts[0];
        const creatorLabel = first.pembuat_username ? `${first.pembuat_nama} (akun: ${first.pembuat_username})` : first.pembuat_nama;
        return jsonResponse({
          success: false,
          error: `Tanggal ${first.tgl_berangkat} sudah digunakan oleh ${first.matched_names.join(', ')} untuk kegiatan "${first.maksud_kegiatan}" (dibuat oleh ${creatorLabel}).`,
          conflicts
        }, 409);
      }
      if (conflicts.length > 0 && item.allow_conflict) {
        try {
          const first = conflicts[0];
          await db.prepare(
            'INSERT INTO audit_logs (user_nip, user_nama, category, action, details) VALUES (?, ?, ?, ?, ?)'
          ).bind(
            (authRes.user && authRes.user.nip) || item.petugas_nip || '',
            (authRes.user && authRes.user.nama) || item.petugas_nama || 'Petugas',
            'SPPD',
            'SPPD_CONFLICT_OVERRIDE',
            `Simpan SPPD dengan konfirmasi bentrok pada ${first.tgl_berangkat} (${first.matched_names.join(', ')}) — sebelumnya dibuat oleh ${first.pembuat_nama} (${first.pembuat_username || '-'})`
          ).run();
        } catch (e) {}
      }

      // Check 30 records limit per user for SPPD & LPT archives
      const targetNip = item.petugas_nip || '';
      if (!existing && targetNip) {
        const countRes = await db.prepare('SELECT COUNT(*) AS total FROM sppd_lpt WHERE petugas_nip = ?').bind(targetNip).first();
        if (countRes && countRes.total >= 30) {
          return jsonResponse({
            success: false,
            error: 'Batas maksimal 30 arsip SPPD & LPT per pegawai telah tercapai. Hapus arsip lama sebelum menambah yang baru.'
          }, 400);
        }
      }

      const creatorUsername = (authRes.user && authRes.user.username) || (item.actor && item.actor.username) || item.created_by_username || '';
      const creatorNama = (authRes.user && authRes.user.nama) || (item.actor && item.actor.nama) || item.created_by_nama || item.petugas_nama || '';

      if (isSupabaseConfigured(env)) {
        await supabaseRequest(env, 'sppd_lpt?on_conflict=id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: {
            id,
            no_surat: item.no_surat || '090/001/PKM-BK/2026',
            tanggal_surat: item.tanggal_surat || new Date().toISOString().slice(0, 10),
            petugas_nip: item.petugas_nip || '',
            petugas_nama: item.petugas_nama || '',
            maksud_perjalanan: item.maksud_perjalanan || '',
            tempat_tujuan: item.tempat_tujuan || '',
            tanggal_berangkat: item.tanggal_berangkat || new Date().toISOString().slice(0, 10),
            tanggal_kembali: item.tanggal_kembali || new Date().toISOString().slice(0, 10),
            lama_hari: parseInt(item.lama_hari) || 1,
            alat_angkut: item.alat_angkut || 'Kendaraan Pribadi',
            hasil_kegiatan: item.hasil_kegiatan || '',
            kendala_masalah: item.kendala_masalah || '',
            saran_tindak_lanjut: item.saran_tindak_lanjut || '',
            foto_dokumentasi: fotoJson,
            pengikut_data: pengikutJson,
            created_by_username: creatorUsername,
            created_by_nama: creatorNama,
            updated_at: new Date().toISOString()
          }
        }).catch(() => {});
      }

      if (db) {
        await db.prepare(`
        INSERT INTO sppd_lpt (id, no_surat, tanggal_surat, petugas_nip, petugas_nama, maksud_perjalanan, tempat_tujuan, tanggal_berangkat, tanggal_kembali, lama_hari, alat_angkut, hasil_kegiatan, kendala_masalah, saran_tindak_lanjut, foto_dokumentasi, pengikut_data, created_by_username, created_by_nama, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO UPDATE SET
          no_surat = excluded.no_surat,
          tanggal_surat = excluded.tanggal_surat,
          maksud_perjalanan = excluded.maksud_perjalanan,
          tempat_tujuan = excluded.tempat_tujuan,
          tanggal_berangkat = excluded.tanggal_berangkat,
          tanggal_kembali = excluded.tanggal_kembali,
          lama_hari = excluded.lama_hari,
          alat_angkut = excluded.alat_angkut,
          hasil_kegiatan = excluded.hasil_kegiatan,
          kendala_masalah = excluded.kendala_masalah,
          saran_tindak_lanjut = excluded.saran_tindak_lanjut,
          foto_dokumentasi = excluded.foto_dokumentasi,
          pengikut_data = excluded.pengikut_data,
          created_by_username = COALESCE(sppd_lpt.created_by_username, excluded.created_by_username),
          created_by_nama = COALESCE(sppd_lpt.created_by_nama, excluded.created_by_nama),
          updated_at = CURRENT_TIMESTAMP
      `).bind(
        id,
        item.no_surat || '090/001/PKM-BK/2026',
        item.tanggal_surat || new Date().toISOString().slice(0, 10),
        item.petugas_nip || '',
        item.petugas_nama || '',
        item.maksud_perjalanan || '',
        item.tempat_tujuan || '',
        item.tanggal_berangkat || new Date().toISOString().slice(0, 10),
        item.tanggal_kembali || new Date().toISOString().slice(0, 10),
        parseInt(item.lama_hari) || 1,
        item.alat_angkut || 'Kendaraan Pribadi',
        item.hasil_kegiatan || '',
        item.kendala_masalah || '',
        item.saran_tindak_lanjut || '',
        fotoJson,
        pengikutJson,
        creatorUsername,
        creatorNama
      ).run();
      }

      return jsonResponse({ success: true, message: 'SPPD & LPT berhasil disimpan!', id });
    }

    if (pathname === '/api/sppd/delete' && (method === 'DELETE' || method === 'POST')) {
      const body = await request.json();
      const id = body.id;
      const actor = body.actor;
      if (!id) return jsonResponse({ success: false, error: 'ID SPPD diperlukan.' }, 400);
      const existing = await db.prepare('SELECT id, petugas_nip, petugas_nama, created_by_username FROM sppd_lpt WHERE id = ?').bind(id).first();
      if (existing) {
        const authRes = await authorizeSppdActor(actor, [{
          username: existing.created_by_username || '',
          nip: existing.petugas_nip || '',
          nama: existing.petugas_nama || ''
        }]);
        if (!authRes.allowed) {
          return jsonResponse({ success: false, error: authRes.error }, 403);
        }
      }
      if (isSupabaseConfigured(env)) {
        await supabaseRequest(env, `sppd_lpt?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
      }
      if (db) await db.prepare('DELETE FROM sppd_lpt WHERE id = ?').bind(id).run();
      return jsonResponse({ success: true, message: 'Data SPPD berhasil dihapus.' });
    }

    // ------------------------------------------------------------------------
    // 7b. SPPD & LPT & DOK TEMPLATES (/api/sppd/templates, /api/sppd/templates/save, /api/sppd/templates/delete, /api/sppd/draft)
    // ------------------------------------------------------------------------
    if (pathname === '/api/sppd/templates' && method === 'GET') {
      const username = url.searchParams.get('username');
      const type = url.searchParams.get('type') || url.searchParams.get('template_type');
      const queryActor = getActorFromQuery(url.searchParams);

      let actorUser = null;
      let actorIsAdmin = false;
      if (queryActor) {
        actorUser = await resolveSicekasActor(queryActor);
        if (!actorUser) {
          return jsonResponse({ success: false, error: 'Akses Ditolak: Akun petugas tidak terverifikasi.' }, 403);
        }
        actorIsAdmin = isSicekasAdminUser(actorUser);
        const reqUserClean = (username || '').trim().toLowerCase();
        if (!actorIsAdmin && reqUserClean && reqUserClean !== 'all' && reqUserClean !== 'puskesmas' && reqUserClean !== String(actorUser.username || '').trim().toLowerCase()) {
          return jsonResponse({ success: false, error: 'Akses Ditolak: Selain Admin tidak dapat mengakses template SPPD petugas lain!' }, 403);
        }
      } else {
        const reqUserClean = (username || '').trim().toLowerCase();
        if (!reqUserClean || reqUserClean === 'all' || reqUserClean === 'puskesmas') {
          return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi Admin untuk melihat seluruh template.' }, 403);
        }
      }

      // Primary storage: Cloudflare R2 JSON files (templates/{username}/{type}/{id}.json)
      if (env.BUCKET) {
        try {
          const reqUserClean = (username || '').trim().toLowerCase();
          const listPrefix = (actorUser && !actorIsAdmin)
            ? `templates/${String(actorUser.username || '').trim().toLowerCase()}/`
            : (reqUserClean && reqUserClean !== 'all' && reqUserClean !== 'puskesmas' ? `templates/${reqUserClean}/` : 'templates/');
          const listed = await env.BUCKET.list({ prefix: listPrefix, limit: 500 });
          const objs = (listed.objects || []).filter(o => o.key.endsWith('.json'));
          const r2Items = [];
          for (const obj of objs) {
            if (type && type.trim() && type !== 'all' && !obj.key.includes(`/${type.trim()}/`)) continue;
            const fileObj = await env.BUCKET.get(obj.key);
            if (!fileObj) continue;
            try {
              const parsedItem = JSON.parse(await fileObj.text());
              r2Items.push({ ...parsedItem, r2_key: obj.key });
            } catch (e) {}
          }
          if (r2Items.length > 0 || !db) {
            r2Items.sort((a, b) => (b.is_favorite || 0) - (a.is_favorite || 0) || String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
            return jsonResponse({ success: true, total: r2Items.length, data: r2Items, storage: 'r2' });
          }
        } catch (r2Err) {}
      }

      // Safe JSON parser helper
      const safeParse = (val, fallback) => {
        if (!val) return fallback;
        if (typeof val !== 'string') return val;
        try { return JSON.parse(val); } catch(e) { return fallback; }
      };

      // Auto-migration: Ensure table exists
      try {
        await db.prepare(`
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
            is_favorite INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
        `).run();
      } catch (tblErr) {
        console.warn('Auto-migration sppd_templates error:', tblErr);
      }

      // Ensure all columns exist in case table was created with an earlier schema
      try { await db.prepare("ALTER TABLE sppd_templates ADD COLUMN template_type TEXT DEFAULT 'sppd'").run(); } catch(e) {}
      try { await db.prepare("ALTER TABLE sppd_templates ADD COLUMN pengikut_data TEXT DEFAULT '[]'").run(); } catch(e) {}
      try { await db.prepare("ALTER TABLE sppd_templates ADD COLUMN lpt_data TEXT DEFAULT '{}'").run(); } catch(e) {}
      try { await db.prepare("ALTER TABLE sppd_templates ADD COLUMN dok_data TEXT DEFAULT '{}'").run(); } catch(e) {}
      try { await db.prepare("ALTER TABLE sppd_templates ADD COLUMN is_favorite INTEGER DEFAULT 0").run(); } catch(e) {}

      const buildScopedQuery = () => {
        let query = 'SELECT * FROM sppd_templates WHERE 1=1';
        const params = [];
        const reqUserClean = (username || '').trim();
        const reqUserLower = reqUserClean.toLowerCase();

        if (actorUser && !actorIsAdmin) {
          // Strict per-account isolation for non-admin users (own username only, or empty username matching own nip/nama)
          const ownU = String(actorUser.username || '').trim();
          const ownNip = String(actorUser.nip || '').trim();
          const ownNama = String(actorUser.nama || '').trim();
          query += ' AND (LOWER(TRIM(username)) = LOWER(?) OR ((username IS NULL OR TRIM(username) = "") AND ((? != "" AND ? != "-" AND pegawai_nip LIKE ?) OR (? != "" AND LOWER(TRIM(pegawai_nama)) = LOWER(?)))))';
          params.push(ownU, ownNip, ownNip, `%${ownNip}%`, ownNama, ownNama);
        } else if (reqUserClean && reqUserLower !== 'all' && reqUserLower !== 'puskesmas') {
          // Admin or legacy explicit-username query: strict username match only (never leak ozie/all)
          query += ' AND LOWER(TRIM(username)) = LOWER(?)';
          params.push(reqUserClean);
        }

        if (type && type.trim() && type !== 'all') {
          query += ' AND (template_type = ? OR (template_type IS NULL AND ? = "sppd"))';
          params.push(type.trim(), type.trim());
        }
        query += ' ORDER BY is_favorite DESC, updated_at DESC, created_at DESC';
        return { query, params };
      };

      const runScopedQuery = async () => {
        const { query, params } = buildScopedQuery();
        const stmt = params.length > 0 ? db.prepare(query).bind(...params) : db.prepare(query);
        const res = await stmt.all();
        let rows = res.results || [];
        if (actorUser && !actorIsAdmin) {
          rows = rows.filter(r => doesTargetMatchUser(actorUser, {
            username: r.username || '',
            nip: r.pegawai_nip || '',
            nama: r.pegawai_nama || ''
          }));
        }
        return rows;
      };

      let results = await runScopedQuery();

      // Auto-seed default Puskesmas templates ONLY for ozie (or when Admin views 'all' on a fresh empty table)
      const effectiveOwnerLower = actorUser
        ? String(actorUser.username || '').trim().toLowerCase()
        : String(username || '').trim().toLowerCase();
      const shouldSeedDefault = (!results || results.length === 0) && (
        effectiveOwnerLower === 'ozie' ||
        (actorIsAdmin && (!username || username === 'all' || username === 'puskesmas'))
      );

      if (shouldSeedDefault) {
        const totalRow = await db.prepare('SELECT COUNT(*) AS total FROM sppd_templates').first();
        if (!totalRow || Number(totalRow.total || 0) === 0) {
          const nowIso = new Date().toISOString();
          const defaultPengikut = JSON.stringify([
            { index: 1, selectVal: 'Eva Farida, S.Keb', customNama: '', customNip: '', customKet: '' },
            { index: 2, selectVal: 'N. Yayat Rohayati, AM.Keb', customNama: '', customNip: '', customKet: '' }
          ]);
          const defaultLptData = JSON.stringify({
            dasar: 'SPT Nomor 090/042/PKM-BKT/VIII/2026 tanggal 18 Agustus 2026',
            tujuan: 'Pelayanan Kesehatan Ibu Nifas dan Neonatus (KF & KN) di Wilayah Kerja Desa Banjaran',
            tanggal_laporan: '2026-08-18',
            proses: 'Pelayanan kesehatan ibu nifas dan neonatus (KF & KN) dilaksanakan secara langsung ke rumah sasaran di Desa Banjaran dan Desa Tarajusari. Pemeriksaan fisik pada ibu nifas meliputi pemeriksaan tanda-tanda vital, involusi uterus, lokhea, dan edukasi perawatan payudara serta ASI eksklusif. Pemeriksaan pada neonatus meliputi penimbangan berat badan, pemeriksaan refleks, tanda bahaya bayi baru lahir, dan skrining awal kelainan bawaan.',
            masalah: 'Pelaksanaan kunjungan lapangan berjalan dengan tertib dan lancar. Tidak ada hambatan berarti yang dihadapi dalam proses pelayanan.',
            kesimpulan: 'Sasaran ibu nifas dan neonatus telah mendapatkan pelayanan sesuai standar operasional Puskesmas Banjaran Kota. Disarankan untuk terus meningkatkan koordinasi dengan kader posyandu setempat untuk pemantauan pasca persalinan lanjutan.',
            petugas1: 'Mochamad Fauzie, S.Gz',
            petugas2: 'Eva Farida, S.Keb',
            petugas3: 'N. Yayat Rohayati, AM.Keb',
            toggle2: true,
            toggle3: true,
            toggle4: false,
            toggle5: false
          });

          try {
            await db.prepare(`
              INSERT INTO sppd_templates (
                id, template_type, nama_template, username, no_surat, tgl_berangkat, tgl_kembali,
                pegawai_nama, pegawai_nip, maksud_kegiatan, tempat_berangkat, tempat_tujuan,
                pengikut_data, lpt_data, dok_data, is_favorite, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
              ON CONFLICT(id) DO NOTHING
            `).bind(
              'tmpl-default-sppd-bankot',
              'sppd',
              'Pelayanan Kesehatan Ibu Nifas & Neonatus (KF & KN)-18-08-2026',
              'ozie',
              '090/042/PKM-BKT/VIII/2026',
              '2026-08-18',
              '2026-08-18',
              'Mochamad Fauzie, S.Gz',
              '873.3204.16.02.008',
              'Pelayanan Kesehatan Ibu Nifas dan Neonatus (KF & KN) di Wilayah Kerja Desa Banjaran',
              'Puskesmas Banjaran Kota',
              'Desa Banjaran & Desa Tarajusari',
              defaultPengikut,
              defaultLptData,
              '{}',
              nowIso,
              nowIso
            ).run();

            await db.prepare(`
              INSERT INTO sppd_templates (
                id, template_type, nama_template, username, no_surat, tgl_berangkat, tgl_kembali,
                pegawai_nama, pegawai_nip, maksud_kegiatan, tempat_berangkat, tempat_tujuan,
                pengikut_data, lpt_data, dok_data, is_favorite, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
              ON CONFLICT(id) DO NOTHING
            `).bind(
              'tmpl-default-lpt-bankot',
              'lpt',
              'LPT Pelayanan Kesehatan Ibu Nifas & Neonatus (KF & KN)-18-08-2026',
              'ozie',
              '090/042/PKM-BKT/VIII/2026',
              '2026-08-18',
              '2026-08-18',
              'Mochamad Fauzie, S.Gz',
              '873.3204.16.02.008',
              'Pelayanan Kesehatan Ibu Nifas dan Neonatus (KF & KN) di Wilayah Kerja Desa Banjaran',
              'Puskesmas Banjaran Kota',
              'Desa Banjaran & Desa Tarajusari',
              defaultPengikut,
              defaultLptData,
              '{}',
              nowIso,
              nowIso
            ).run();

            results = await runScopedQuery();
          } catch (seedErr) {
            console.warn('Auto-seed default template error:', seedErr);
          }
        }
      }

      const parsed = (results || []).map(r => ({
        ...r,
        template_type: (r.template_type && r.template_type.trim()) ? r.template_type.trim() : 'sppd',
        pengikut_data: safeParse(r.pengikut_data, []),
        lpt_data: safeParse(r.lpt_data, {}),
        dok_data: safeParse(r.dok_data, {})
      }));

      return jsonResponse({ success: true, total: parsed.length, data: parsed });
    }

    if (pathname === '/api/sppd/templates/save' && method === 'POST') {
      const item = await request.json();
      const id = item.id || `tmpl-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
      const templateType = item.template_type || 'sppd';
      const pengikutJson = typeof item.pengikut_data === 'string' ? item.pengikut_data : JSON.stringify(item.pengikut_data || []);
      const lptJson = typeof item.lpt_data === 'string' ? item.lpt_data : JSON.stringify(item.lpt_data || {});
      const dokJson = typeof item.dok_data === 'string' ? item.dok_data : JSON.stringify(item.dok_data || {});

      // Auto-migration: Ensure table exists
      try {
        await db.prepare(`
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
            is_favorite INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
        `).run();
      } catch (tblErr) {
        console.warn('Auto-migration sppd_templates error:', tblErr);
      }

      try { await db.prepare("ALTER TABLE sppd_templates ADD COLUMN template_type TEXT DEFAULT 'sppd'").run(); } catch(e) {}
      try { await db.prepare("ALTER TABLE sppd_templates ADD COLUMN pengikut_data TEXT DEFAULT '[]'").run(); } catch(e) {}
      try { await db.prepare("ALTER TABLE sppd_templates ADD COLUMN lpt_data TEXT DEFAULT '{}'").run(); } catch(e) {}
      try { await db.prepare("ALTER TABLE sppd_templates ADD COLUMN dok_data TEXT DEFAULT '{}'").run(); } catch(e) {}
      try { await db.prepare("ALTER TABLE sppd_templates ADD COLUMN is_favorite INTEGER DEFAULT 0").run(); } catch(e) {}
      await ensureSppdExtraColumns();

      const existing = await db.prepare('SELECT id, username, pegawai_nip, pegawai_nama FROM sppd_templates WHERE id = ?').bind(id).first();

      // Verify ownership / Admin authorization
      const saveTargets = [
        { username: item.username || '', nip: item.pegawai_nip || '', nama: item.pegawai_nama || '' }
      ];
      if (existing) {
        saveTargets.push({ username: existing.username || '', nip: existing.pegawai_nip || '', nama: existing.pegawai_nama || '' });
      }
      const authRes = await authorizeSppdActor(item.actor, saveTargets);
      if (!authRes.allowed) {
        return jsonResponse({ success: false, error: authRes.error }, 403);
      }

      const targetUser = (authRes.user && !authRes.isAdmin)
        ? authRes.user.username
        : (item.username || (authRes.user && authRes.user.username) || 'ozie');

      // Check 30 template limitation per user per template_type
      if (!existing) {
        const countRes = await db.prepare('SELECT COUNT(*) AS total FROM sppd_templates WHERE LOWER(TRIM(username)) = LOWER(?) AND template_type = ?').bind(targetUser.trim(), templateType).first();
        if (countRes && countRes.total >= 30) {
          const typeLabel = templateType === 'lpt' ? 'LPT' : (templateType === 'dok' ? 'Foto Dokumentasi' : 'SPPD');
          return jsonResponse({
            success: false,
            error: `Batas maksimal 30 template untuk ${typeLabel} per user telah tercapai. Harap hapus template lama sebelum menambah yang baru.`
          }, 400);
        }
      }

      const finalPegawaiNama = (authRes.user && !authRes.isAdmin) ? (authRes.user.nama || item.pegawai_nama || '') : (item.pegawai_nama || '');
      const finalPegawaiNip = (authRes.user && !authRes.isAdmin) ? (authRes.user.nip || item.pegawai_nip || '') : (item.pegawai_nip || '');
      const creatorNama = (authRes.user && authRes.user.nama) || (item.actor && item.actor.nama) || finalPegawaiNama || targetUser;

      if (templateType === 'sppd' && item.tgl_berangkat) {
        const conflicts = await checkSppdDateConflicts({
          excludeId: id,
          tgl_berangkat: item.tgl_berangkat,
          tgl_kembali: item.tgl_kembali,
          pegawai_nama: finalPegawaiNama,
          pegawai_nip: finalPegawaiNip,
          pengikut_data: pengikutJson
        });
        if (conflicts.length > 0 && !item.allow_conflict) {
          const first = conflicts[0];
          const creatorLabel = first.pembuat_username ? `${first.pembuat_nama} (akun: ${first.pembuat_username})` : first.pembuat_nama;
          return jsonResponse({
            success: false,
            error: `Tanggal ${first.tgl_berangkat} sudah digunakan oleh ${first.matched_names.join(', ')} untuk kegiatan "${first.maksud_kegiatan}" (dibuat oleh ${creatorLabel}).`,
            conflicts
          }, 409);
        }
      }

      await db.prepare(`
        INSERT INTO sppd_templates (id, template_type, nama_template, username, no_surat, tgl_berangkat, tgl_kembali, pegawai_nama, pegawai_nip, maksud_kegiatan, tempat_berangkat, tempat_tujuan, pengikut_data, lpt_data, dok_data, created_by_nama, is_favorite, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO UPDATE SET
          template_type = excluded.template_type,
          nama_template = excluded.nama_template,
          username = excluded.username,
          no_surat = excluded.no_surat,
          tgl_berangkat = excluded.tgl_berangkat,
          tgl_kembali = excluded.tgl_kembali,
          pegawai_nama = excluded.pegawai_nama,
          pegawai_nip = excluded.pegawai_nip,
          maksud_kegiatan = excluded.maksud_kegiatan,
          tempat_berangkat = excluded.tempat_berangkat,
          tempat_tujuan = excluded.tempat_tujuan,
          pengikut_data = excluded.pengikut_data,
          lpt_data = excluded.lpt_data,
          dok_data = excluded.dok_data,
          created_by_nama = COALESCE(sppd_templates.created_by_nama, excluded.created_by_nama),
          is_favorite = excluded.is_favorite,
          updated_at = CURRENT_TIMESTAMP
      `).bind(
        id,
        templateType,
        item.nama_template || 'Template',
        targetUser,
        item.no_surat || '',
        item.tgl_berangkat || '',
        item.tgl_kembali || '',
        finalPegawaiNama,
        finalPegawaiNip,
        item.maksud_kegiatan || '',
        item.tempat_berangkat || 'Puskesmas Banjaran Kota',
        item.tempat_tujuan || '',
        pengikutJson,
        lptJson,
        dokJson,
        creatorNama,
        item.is_favorite ? 1 : 0
      ).run();

      const r2TemplateObj = {
        ...item,
        id,
        template_type: templateType,
        username: targetUser,
        pegawai_nama: finalPegawaiNama,
        pegawai_nip: finalPegawaiNip,
        created_by_nama: creatorNama,
        pengikut_data: typeof item.pengikut_data === 'string' ? JSON.parse(item.pengikut_data || '[]') : (item.pengikut_data || []),
        lpt_data: typeof item.lpt_data === 'string' ? JSON.parse(item.lpt_data || '{}') : (item.lpt_data || {}),
        dok_data: typeof item.dok_data === 'string' ? JSON.parse(item.dok_data || '{}') : (item.dok_data || {}),
        updated_at: new Date().toISOString()
      };
      const r2Key = `templates/${String(targetUser).trim().toLowerCase()}/${templateType}/${id}.json`;
      if (env.BUCKET) {
        try {
          await env.BUCKET.put(r2Key, JSON.stringify(r2TemplateObj, null, 2), {
            httpMetadata: { contentType: 'application/json' },
            customMetadata: {
              templateType,
              username: encodeURIComponent(String(targetUser)),
              templateName: encodeURIComponent(String(item.nama_template || 'Template'))
            }
          });
        } catch (r2Err) {}
      }

      return jsonResponse({
        success: true,
        message: `Template [${templateType.toUpperCase()}] berhasil disimpan sebagai file di Cloudflare R2!`,
        id,
        r2_key: r2Key,
        storage: env.BUCKET ? 'r2' : 'd1',
        item: r2TemplateObj
      });
    }

    if (pathname === '/api/sppd/templates/delete' && (method === 'DELETE' || method === 'POST')) {
      const body = await request.json();
      const { id, actor } = body;
      if (!id) {
        return jsonResponse({ success: false, error: 'ID Template wajib disertakan!' }, 400);
      }
      const existing = await db.prepare('SELECT id, username, pegawai_nip, pegawai_nama FROM sppd_templates WHERE id = ?').bind(id).first();
      if (existing) {
        const authRes = await authorizeSppdActor(actor, [{
          username: existing.username || '',
          nip: existing.pegawai_nip || '',
          nama: existing.pegawai_nama || ''
        }]);
        if (!authRes.allowed) {
          return jsonResponse({ success: false, error: authRes.error }, 403);
        }
      }
      if (env.BUCKET) {
        try {
          if (body.r2_key && !hasTraversal(body.r2_key) && body.r2_key.startsWith('templates/')) {
            await env.BUCKET.delete(body.r2_key);
          } else {
            const listed = await env.BUCKET.list({ prefix: 'templates/', limit: 500 });
            const matchObj = (listed.objects || []).find(o => o.key.endsWith(`/${id}.json`));
            if (matchObj) await env.BUCKET.delete(matchObj.key);
          }
        } catch (r2Err) {}
      }
      if (isSupabaseConfigured(env)) {
        await supabaseRequest(env, `sppd_templates?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
      }
      if (db) await db.prepare('DELETE FROM sppd_templates WHERE id = ?').bind(id).run();
      return jsonResponse({ success: true, message: `Template [${id}] berhasil dihapus dari Cloudflare R2.` });
    }

    // Active SPPD & LPT Draft Auto-Save Endpoint
    if (pathname === '/api/sppd/draft' && method === 'GET') {
      const username = url.searchParams.get('username') || 'ozie';
      const queryActor = getActorFromQuery(url.searchParams);
      if (queryActor) {
        const authRes = await authorizeSppdActor(queryActor, [{ username }]);
        if (!authRes.allowed) {
          return jsonResponse({ success: false, error: authRes.error }, 403);
        }
      }
      try {
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS sppd_drafts (
            username TEXT PRIMARY KEY,
            draft_json TEXT NOT NULL,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          )
        `).run();
        const draftRow = await db.prepare('SELECT draft_json, updated_at FROM sppd_drafts WHERE LOWER(TRIM(username)) = LOWER(?)').bind(username.trim()).first();
        if (draftRow && draftRow.draft_json) {
          try {
            return jsonResponse({ success: true, draft: JSON.parse(draftRow.draft_json), updated_at: draftRow.updated_at });
          } catch(e) {}
        }
      } catch (err) {}
      return jsonResponse({ success: true, draft: null });
    }

    if (pathname === '/api/sppd/draft' && method === 'POST') {
      const body = await request.json();
      const username = body.username || 'ozie';
      if (body.actor) {
        const authRes = await authorizeSppdActor(body.actor, [{ username }]);
        if (!authRes.allowed) {
          return jsonResponse({ success: false, error: authRes.error }, 403);
        }
      }
      const draftJson = typeof body.draft === 'string' ? body.draft : JSON.stringify(body.draft || {});
      try {
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS sppd_drafts (
            username TEXT PRIMARY KEY,
            draft_json TEXT NOT NULL,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          )
        `).run();
        await db.prepare(`
          INSERT INTO sppd_drafts (username, draft_json, updated_at)
          VALUES (?, ?, CURRENT_TIMESTAMP)
          ON CONFLICT(username) DO UPDATE SET
            draft_json = excluded.draft_json,
            updated_at = CURRENT_TIMESTAMP
        `).bind(username.trim(), draftJson).run();
        return jsonResponse({ success: true, message: 'Draf aktif SPPD tersimpan di cloud' });
      } catch (err) {
        return jsonResponse({ success: false, error: err.message }, 500);
      }
    }

    // ------------------------------------------------------------------------
    // 7b-2. SPPD PRINT CUSTOMIZER PRESETS (/api/sppd/customizer-presets*)
    // ------------------------------------------------------------------------
    const isLockedSharedCustomPresetName = (name) => String(name || '').trim().toLowerCase() === 'tanggal aja';

    const ensureCustomizerPresetsTable = async () => {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sppd_customizer_presets (
          id TEXT PRIMARY KEY,
          username TEXT NOT NULL,
          nama_preset TEXT NOT NULL,
          settings_json TEXT NOT NULL,
          leaf_patches_json TEXT DEFAULT '[]',
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `).run();
    };

    if (pathname === '/api/sppd/customizer-presets' && method === 'GET') {
      const username = url.searchParams.get('username') || '';
      const queryActor = getActorFromQuery(url.searchParams);
      let actorUser = null;
      let actorIsAdmin = false;
      if (queryActor) {
        actorUser = await resolveSicekasActor(queryActor);
        if (!actorUser) {
          return jsonResponse({ success: false, error: 'Akses Ditolak: Akun petugas tidak terverifikasi.' }, 403);
        }
        actorIsAdmin = isSicekasAdminUser(actorUser);
        const reqU = username.trim().toLowerCase();
        if (!actorIsAdmin && reqU && reqU !== 'all' && reqU !== String(actorUser.username || '').trim().toLowerCase()) {
          return jsonResponse({ success: false, error: 'Akses Ditolak: Selain Admin tidak dapat mengakses preset petugas lain!' }, 403);
        }
      }

      try {
        await ensureCustomizerPresetsTable();
        let query = 'SELECT * FROM sppd_customizer_presets WHERE 1=1';
        const params = [];
        if (actorUser && !actorIsAdmin) {
          // Every account sees their own presets PLUS shared permanent preset(s) like "Tanggal Aja"
          query += " AND (LOWER(TRIM(username)) = LOWER(?) OR LOWER(TRIM(nama_preset)) = 'tanggal aja' OR LOWER(TRIM(username)) = 'all')";
          params.push(String(actorUser.username || '').trim());
        } else if (username.trim() && username.trim().toLowerCase() !== 'all') {
          query += " AND (LOWER(TRIM(username)) = LOWER(?) OR LOWER(TRIM(nama_preset)) = 'tanggal aja' OR LOWER(TRIM(username)) = 'all')";
          params.push(username.trim());
        }
        query += " ORDER BY CASE WHEN LOWER(TRIM(nama_preset)) = 'tanggal aja' THEN 0 ELSE 1 END, updated_at DESC, created_at DESC";
        const stmt = params.length > 0 ? db.prepare(query).bind(...params) : db.prepare(query);
        const { results } = await stmt.all();

        const safeParse = (v, fb) => {
          if (!v) return fb;
          if (typeof v !== 'string') return v;
          try { return JSON.parse(v); } catch (e) { return fb; }
        };
        const data = (results || []).map(r => {
          const isLocked = isLockedSharedCustomPresetName(r.nama_preset);
          return {
            id: r.id,
            username: r.username,
            nama_preset: r.nama_preset,
            is_locked: isLocked,
            is_shared: isLocked || String(r.username || '').trim().toLowerCase() === 'all',
            settings: safeParse(r.settings_json, {}),
            leaf_patches: safeParse(r.leaf_patches_json, []),
            created_at: r.created_at,
            updated_at: r.updated_at
          };
        });
        return jsonResponse({ success: true, total: data.length, data });
      } catch (err) {
        return jsonResponse({ success: false, error: err.message }, 500);
      }
    }

    if (pathname === '/api/sppd/customizer-presets/save' && method === 'POST') {
      const item = await request.json();
      const id = item.id || `cpreset-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
      try {
        await ensureCustomizerPresetsTable();
        const existing = await db.prepare('SELECT id, username, nama_preset FROM sppd_customizer_presets WHERE id = ?').bind(id).first();
        if ((existing && isLockedSharedCustomPresetName(existing.nama_preset)) || isLockedSharedCustomPresetName(item.nama_preset)) {
          return jsonResponse({
            success: false,
            error: 'Preset "Tanggal Aja" bersifat permanen untuk semua akun (hanya bisa di-Load, tidak bisa di-save ulang).'
          }, 403);
        }

        const targets = [{ username: item.username || '' }];
        if (existing) targets.push({ username: existing.username || '' });
        const authRes = await authorizeSppdActor(item.actor, targets);
        if (!authRes.allowed) {
          return jsonResponse({ success: false, error: authRes.error }, 403);
        }

        const ownerUser = (authRes.user && !authRes.isAdmin)
          ? authRes.user.username
          : (item.username || (authRes.user && authRes.user.username) || 'ozie');

        const settingsJson = typeof item.settings === 'string' ? item.settings : JSON.stringify(item.settings || {});
        const patchesJson = typeof item.leaf_patches === 'string' ? item.leaf_patches : JSON.stringify(item.leaf_patches || []);

        await db.prepare(`
          INSERT INTO sppd_customizer_presets (id, username, nama_preset, settings_json, leaf_patches_json, updated_at)
          VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          ON CONFLICT(id) DO UPDATE SET
            nama_preset = excluded.nama_preset,
            settings_json = excluded.settings_json,
            leaf_patches_json = excluded.leaf_patches_json,
            updated_at = CURRENT_TIMESTAMP
        `).bind(id, ownerUser, item.nama_preset || 'Preset Kustomisasi', settingsJson, patchesJson).run();

        return jsonResponse({
          success: true,
          id,
          item: {
            id,
            username: ownerUser,
            nama_preset: item.nama_preset || 'Preset Kustomisasi',
            is_locked: false,
            is_shared: false,
            settings: typeof item.settings === 'string' ? JSON.parse(item.settings) : (item.settings || {}),
            leaf_patches: typeof item.leaf_patches === 'string' ? JSON.parse(item.leaf_patches) : (item.leaf_patches || [])
          }
        });
      } catch (err) {
        return jsonResponse({ success: false, error: err.message }, 500);
      }
    }

    if (pathname === '/api/sppd/customizer-presets/delete' && (method === 'DELETE' || method === 'POST')) {
      const body = await request.json();
      const { id, actor } = body;
      if (!id) {
        return jsonResponse({ success: false, error: 'ID preset wajib disertakan!' }, 400);
      }
      try {
        await ensureCustomizerPresetsTable();
        const existing = await db.prepare('SELECT id, username, nama_preset FROM sppd_customizer_presets WHERE id = ?').bind(id).first();
        if (existing) {
          if (isLockedSharedCustomPresetName(existing.nama_preset)) {
            return jsonResponse({
              success: false,
              error: 'Preset "Tanggal Aja" bersifat permanen untuk semua akun dan tidak bisa dihapus.'
            }, 403);
          }
          const authRes = await authorizeSppdActor(actor, [{ username: existing.username || '' }]);
          if (!authRes.allowed) {
            return jsonResponse({ success: false, error: authRes.error }, 403);
          }
        }
        await db.prepare('DELETE FROM sppd_customizer_presets WHERE id = ?').bind(id).run();
        return jsonResponse({ success: true, id });
      } catch (err) {
        return jsonResponse({ success: false, error: err.message }, 500);
      }
    }

    // ------------------------------------------------------------------------
    // 7c. CLOUDFLARE R2 OBJECT STORAGE (FOTO KEGIATAN & MEDIA)
    // ------------------------------------------------------------------------
    if (pathname === '/api/foto/upload' && method === 'POST') {
      const bucket = env.BUCKET;
      if (!bucket) {
        return jsonResponse({
          success: false,
          error: 'Cloudflare R2 Bucket [BUCKET] belum terhubung di Settings > Bindings.'
        }, 503);
      }

      const contentType = request.headers.get('content-type') || '';
      let fileBuffer;
      let originalName = 'foto.jpg';
      let mimeType = 'image/jpeg';
      let uploadedBy = request.headers.get('x-user-name') || 'Petugas Puskesmas';

      if (contentType.includes('multipart/form-data')) {
        const formData = await request.formData();
        const file = formData.get('file') || formData.get('foto') || formData.get('image');
        if (!file) {
          return jsonResponse({ success: false, error: 'Tidak ada file yang diunggah!' }, 400);
        }
        originalName = file.name || 'foto.jpg';
        mimeType = file.type || 'image/jpeg';
        if (formData.get('uploaded_by')) {
          uploadedBy = formData.get('uploaded_by');
        }
        fileBuffer = await file.arrayBuffer();
      } else if (contentType.includes('application/json')) {
        const body = await request.json();
        const base64Data = body.data || body.base64 || body.image;
        if (!base64Data) {
          return jsonResponse({ success: false, error: 'Data gambar base64 wajib disertakan!' }, 400);
        }
        originalName = body.name || 'foto.jpg';
        if (body.uploaded_by) {
          uploadedBy = body.uploaded_by;
        }
        
        // Parse data URI if present (e.g. data:image/png;base64,xxxx)
        let pureBase64 = base64Data;
        if (base64Data.startsWith('data:')) {
          const parts = base64Data.split(',');
          const mimeMatch = parts[0].match(/:(.*?);/);
          if (mimeMatch) mimeType = mimeMatch[1];
          pureBase64 = parts[1];
        }
        
        const binaryStr = atob(pureBase64);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }
        fileBuffer = bytes.buffer;
      } else {
        // Raw binary upload
        mimeType = contentType;
        fileBuffer = await request.arrayBuffer();
      }

      const ext = originalName.split('.').pop() || 'jpg';
      const cleanExt = ext.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'jpg';
      const fileKey = `foto-${Date.now()}-${Math.random().toString(36).substr(2, 6)}.${cleanExt}`;
      const logId = `log-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
      const fileUrl = `/api/foto/${fileKey}`;

      // 1. Upload to R2 Bucket
      await bucket.put(fileKey, fileBuffer, {
        httpMetadata: {
          contentType: mimeType,
          cacheControl: 'public, max-age=31536000, immutable'
        },
        customMetadata: {
          originalName: encodeURIComponent(originalName),
          uploadedAt: new Date().toISOString(),
          uploadedBy: encodeURIComponent(uploadedBy)
        }
      });

      // 2. Automatically record entry in Cloudflare D1 (foto_upload_logs)
      try {
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS foto_upload_logs (
            id TEXT PRIMARY KEY,
            file_key TEXT NOT NULL,
            file_name TEXT NOT NULL,
            file_size INTEGER DEFAULT 0,
            mime_type TEXT DEFAULT 'image/jpeg',
            url TEXT NOT NULL,
            uploaded_by TEXT DEFAULT 'Petugas',
            uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
        `).run();

        await db.prepare(`
          INSERT INTO foto_upload_logs (id, file_key, file_name, file_size, mime_type, url, uploaded_by, uploaded_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        `).bind(logId, fileKey, originalName, fileBuffer.byteLength, mimeType, fileUrl, uploadedBy).run();
      } catch (logErr) {
        console.warn('Gagal mencatat foto_upload_logs di D1:', logErr);
      }

      return jsonResponse({
        success: true,
        message: 'Foto berhasil diunggah ke Cloudflare R2!',
        id: logId,
        key: fileKey,
        url: fileUrl,
        name: originalName,
        size: fileBuffer.byteLength,
        mime_type: mimeType,
        uploaded_by: uploadedBy,
        uploaded_at: new Date().toISOString()
      });
    }

    // Serve Image from R2 (Support nested folder paths)
    if (pathname.startsWith('/api/foto/') && method === 'GET' && pathname !== '/api/foto/logs') {
      const bucket = env.BUCKET;
      const rawKey = pathname.replace('/api/foto/', '').trim();
      let fileKey = rawKey;
      try {
        fileKey = decodeURIComponent(rawKey);
      } catch (e) {
        fileKey = rawKey;
      }

      if (!bucket) {
        return jsonResponse({ success: false, error: 'R2 Bucket tidak tersedia.' }, 503);
      }
      if (!fileKey) {
        return jsonResponse({ success: false, error: 'Key foto wajib disertakan.' }, 400);
      }

      const object = await bucket.get(fileKey);
      if (!object) {
        return new Response('Foto tidak ditemukan di Cloudflare R2', { status: 404 });
      }

      const headers = new Headers();
      object.writeHttpMetadata(headers);
      headers.set('Access-Control-Allow-Origin', '*');
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      headers.set('Content-Disposition', 'inline');

      const currentCt = headers.get('Content-Type');
      if (!currentCt || currentCt === 'application/octet-stream') {
        const ext = fileKey.split('.').pop()?.toLowerCase() || '';
        const mimeMap = {
          jpg: 'image/jpeg',
          jpeg: 'image/jpeg',
          png: 'image/png',
          webp: 'image/webp',
          gif: 'image/gif',
          svg: 'image/svg+xml',
          pdf: 'application/pdf'
        };
        headers.set('Content-Type', mimeMap[ext] || 'image/jpeg');
      }

      return new Response(object.body, { headers });
    }

    // 7d. FOTO UPLOAD LOGS & HISTORY (/api/foto/logs)
    if (pathname === '/api/foto/logs' && method === 'GET') {
      try {
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS foto_upload_logs (
            id TEXT PRIMARY KEY,
            file_key TEXT NOT NULL,
            file_name TEXT NOT NULL,
            file_size INTEGER DEFAULT 0,
            mime_type TEXT DEFAULT 'image/jpeg',
            url TEXT NOT NULL,
            uploaded_by TEXT DEFAULT 'Petugas',
            uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
        `).run();

        const { results } = await db.prepare('SELECT * FROM foto_upload_logs ORDER BY uploaded_at DESC LIMIT 100').all();
        return jsonResponse({ success: true, total: results.length, data: results || [] });
      } catch (err) {
        console.error('Error fetching foto_upload_logs:', err);
        return jsonResponse({ success: false, error: err.message, data: [] }, 500);
      }
    }

    // Delete Image from R2 & Remove from foto_upload_logs
    if ((pathname.startsWith('/api/foto/') && method === 'DELETE') || (pathname === '/api/foto/delete' && method === 'POST')) {
      const authUser = await getAuthenticatedUser();
      if (!authUser) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi login.' }, 401);
      }
      const bucket = env.BUCKET;
      let rawKey = pathname.startsWith('/api/foto/') ? pathname.replace('/api/foto/', '').trim() : '';
      let fileKey = decodeURIComponent(rawKey);

      if (method === 'POST') {
        const body = await request.json();
        fileKey = body.key || fileKey;
      }

      if (!bucket) {
        return jsonResponse({ success: false, error: 'R2 Bucket tidak tersedia.' }, 503);
      }
      if (!fileKey || hasTraversal(fileKey)) {
        return jsonResponse({ success: false, error: 'Key foto tidak valid.' }, 400);
      }

      await bucket.delete(fileKey);

      // Clean up log from D1
      try {
        await db.prepare('DELETE FROM foto_upload_logs WHERE file_key = ?').bind(fileKey).run();
      } catch (delErr) {
        console.warn('Gagal menghapus foto_upload_logs di D1:', delErr);
      }

      return jsonResponse({ success: true, message: `Foto [${fileKey}] berhasil dihapus dari Cloudflare R2.` });
    }

    // ------------------------------------------------------------------------
    // 7e. CLOUDFLARE R2 FILE MANAGER & BUCKET EXPLORER APIS (/api/r2/*)
    // ------------------------------------------------------------------------

    // 1. LIST FOLDERS & FILES IN CURRENT DIRECTORY (/api/r2/list)
    if (pathname === '/api/r2/list' && method === 'GET') {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isPrivilegedRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi Admin.' }, 403);
      }
      const bucket = env.BUCKET;
      if (!bucket) {
        return jsonResponse({ success: false, error: 'R2 Bucket [BUCKET] tidak ditemukan pada binding.' }, 503);
      }

      const prefix = url.searchParams.get('prefix') || '';
      if (hasTraversal(prefix)) {
        return jsonResponse({ success: false, error: 'Prefix folder tidak valid.' }, 400);
      }
      const delimiterParam = url.searchParams.get('delimiter');
      const delimiter = delimiterParam === 'none' ? undefined : (delimiterParam !== null ? delimiterParam : '/');
      const cursor = url.searchParams.get('cursor') || undefined;

      // Fetch from R2 bucket
      const listRes = await bucket.list({
        prefix,
        delimiter,
        cursor,
        limit: 500
      });

      // Prepare Folders list (combine delimitedPrefixes and explicit folder objects ending with '/')
      const folderSet = new Set(listRes.delimitedPrefixes || []);
      (listRes.objects || []).forEach(obj => {
        if (obj.key.endsWith('/') && obj.key !== prefix) {
          folderSet.add(obj.key);
        }
      });

      const folders = Array.from(folderSet).map(p => {
        const relativeName = p.slice(prefix.length).replace(/\/$/, '');
        return {
          prefix: p,
          name: relativeName,
          type: 'folder'
        };
      }).filter(f => f.name.length > 0);

      // Query D1 for metadata enrichment if table exists
      let d1LogsMap = new Map();
      try {
        const logs = await db.prepare('SELECT file_key, file_name, uploaded_by, uploaded_at FROM foto_upload_logs').all();
        if (logs && logs.results) {
          logs.results.forEach(l => d1LogsMap.set(l.file_key, l));
        }
      } catch (e) {}

      // Prepare Files list (exclude folder marker objects)
      const files = (listRes.objects || [])
        .filter(obj => !obj.key.endsWith('/') && obj.key !== prefix)
        .map(obj => {
          const d1Info = d1LogsMap.get(obj.key);
          const rawName = obj.key.slice(prefix.length);
          const originalName = obj.customMetadata?.originalName ? decodeURIComponent(obj.customMetadata.originalName) : (d1Info?.file_name || rawName);
          const uploadedBy = obj.customMetadata?.uploadedBy ? decodeURIComponent(obj.customMetadata.uploadedBy) : (d1Info?.uploaded_by || 'Petugas');
          const ext = rawName.split('.').pop()?.toLowerCase() || '';
          const isImage = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(ext);

          return {
            key: obj.key,
            name: originalName || rawName,
            rawName,
            size: obj.size,
            uploaded: obj.uploaded ? obj.uploaded.toISOString() : (d1Info?.uploaded_at || new Date().toISOString()),
            httpMetadata: obj.httpMetadata,
            customMetadata: obj.customMetadata,
            mimeType: obj.httpMetadata?.contentType || (isImage ? `image/${ext === 'jpg' ? 'jpeg' : ext}` : 'application/octet-stream'),
            isImage,
            url: `/api/foto/${encodeURIComponent(obj.key)}`,
            uploadedBy
          };
        });

      return jsonResponse({
        success: true,
        bucket: 'sicekas-storage',
        currentPrefix: prefix,
        folders,
        files,
        truncated: listRes.truncated,
        cursor: listRes.cursor,
        totalItems: folders.length + files.length
      });
    }

    // 2. CREATE FOLDER (/api/r2/create-folder)
    if (pathname === '/api/r2/create-folder' && method === 'POST') {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isPrivilegedRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi Admin.' }, 403);
      }
      const bucket = env.BUCKET;
      if (!bucket) {
        return jsonResponse({ success: false, error: 'R2 Bucket tidak tersedia.' }, 503);
      }

      const body = await request.json();
      const parentPrefix = body.parentPrefix || '';
      if (hasTraversal(parentPrefix)) {
        return jsonResponse({ success: false, error: 'Prefix folder tidak valid.' }, 400);
      }
      let folderName = (body.folderName || '').trim();

      // Clean folder name
      folderName = folderName.replace(/[\\:*?"<>|]/g, '').replace(/^\/+|\/+$/g, '');
      if (!folderName) {
        return jsonResponse({ success: false, error: 'Nama folder tidak valid.' }, 400);
      }

      const folderKey = `${parentPrefix}${folderName}/`;

      // Create zero-byte object marker
      await bucket.put(folderKey, new Uint8Array(0), {
        httpMetadata: { contentType: 'application/x-directory' },
        customMetadata: {
          isFolder: 'true',
          createdAt: new Date().toISOString()
        }
      });

      return jsonResponse({
        success: true,
        message: `Folder [${folderName}] berhasil dibuat di Cloudflare R2.`,
        key: folderKey,
        name: folderName
      });
    }

    // 3. UPLOAD FILE DIRECTLY TO TARGET FOLDER (/api/r2/upload)
    if (pathname === '/api/r2/upload' && method === 'POST') {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isPrivilegedRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi Admin.' }, 403);
      }
      const bucket = env.BUCKET;
      if (!bucket) {
        return jsonResponse({ success: false, error: 'R2 Bucket tidak tersedia.' }, 503);
      }

      const contentType = request.headers.get('content-type') || '';
      let fileBuffer;
      let originalName = 'file';
      let mimeType = 'application/octet-stream';
      let uploadedBy = 'Admin';
      let targetPrefix = '';

      if (contentType.includes('multipart/form-data')) {
        const formData = await request.formData();
        const file = formData.get('file');
        if (!file) {
          return jsonResponse({ success: false, error: 'File tidak ditemukan dalam form-data' }, 400);
        }
        originalName = file.name || 'file';
        mimeType = file.type || 'application/octet-stream';
        uploadedBy = formData.get('uploaded_by') || 'Admin';
        targetPrefix = formData.get('prefix') || '';
        fileBuffer = await file.arrayBuffer();
      } else if (contentType.includes('application/json')) {
        const body = await request.json();
        originalName = body.name || 'file';
        uploadedBy = body.uploaded_by || 'Admin';
        targetPrefix = body.prefix || '';
        
        let pureBase64 = body.base64 || '';
        if (pureBase64.includes(',')) {
          const parts = pureBase64.split(',');
          const match = parts[0].match(/:(.*?);/);
          if (match) mimeType = match[1];
          pureBase64 = parts[1];
        }
        
        const binaryStr = atob(pureBase64);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }
        fileBuffer = bytes.buffer;
      } else {
        fileBuffer = await request.arrayBuffer();
        originalName = url.searchParams.get('name') || 'file';
        targetPrefix = url.searchParams.get('prefix') || '';
      }

      // Format safe key inside target prefix
      const ext = originalName.split('.').pop() || 'bin';
      const cleanExt = ext.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'bin';
      const cleanBaseName = originalName.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
      const fileKey = `${targetPrefix}${cleanBaseName}-${Date.now().toString().slice(-6)}.${cleanExt}`;
      const logId = `r2-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
      const fileUrl = `/api/foto/${encodeURIComponent(fileKey)}`;

      await bucket.put(fileKey, fileBuffer, {
        httpMetadata: {
          contentType: mimeType,
          cacheControl: 'public, max-age=31536000, immutable'
        },
        customMetadata: {
          originalName: encodeURIComponent(originalName),
          uploadedAt: new Date().toISOString(),
          uploadedBy: encodeURIComponent(uploadedBy)
        }
      });

      // Insert into D1 log
      try {
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS foto_upload_logs (
            id TEXT PRIMARY KEY,
            file_key TEXT NOT NULL,
            file_name TEXT NOT NULL,
            file_size INTEGER DEFAULT 0,
            mime_type TEXT DEFAULT 'image/jpeg',
            url TEXT NOT NULL,
            uploaded_by TEXT DEFAULT 'Petugas',
            uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
        `).run();

        await db.prepare(`
          INSERT INTO foto_upload_logs (id, file_key, file_name, file_size, mime_type, url, uploaded_by, uploaded_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        `).bind(logId, fileKey, originalName, fileBuffer.byteLength, mimeType, fileUrl, uploadedBy).run();
      } catch (e) {}

      return jsonResponse({
        success: true,
        message: 'File berhasil diunggah ke R2!',
        key: fileKey,
        name: originalName,
        size: fileBuffer.byteLength,
        url: fileUrl
      });
    }

    // 4. MOVE / RENAME FILE (/api/r2/move)
    if (pathname === '/api/r2/move' && method === 'POST') {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isPrivilegedRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi Admin.' }, 403);
      }
      const bucket = env.BUCKET;
      if (!bucket) return jsonResponse({ success: false, error: 'R2 Bucket tidak tersedia.' }, 503);

      const body = await request.json();
      const sourceKey = body.sourceKey;
      let destinationKey = body.destinationKey;

      if (!sourceKey || !destinationKey || hasTraversal(sourceKey) || hasTraversal(destinationKey)) {
        return jsonResponse({ success: false, error: 'sourceKey dan destinationKey tidak valid.' }, 400);
      }

      if (sourceKey === destinationKey) {
        return jsonResponse({ success: true, message: 'Nama dan tujuan sama, tidak ada perubahan.' });
      }

      const srcObj = await bucket.get(sourceKey);
      if (!srcObj) {
        return jsonResponse({ success: false, error: `File sumber [${sourceKey}] tidak ditemukan di R2.` }, 404);
      }

      // Copy to new destination key
      await bucket.put(destinationKey, srcObj.body, {
        httpMetadata: srcObj.httpMetadata,
        customMetadata: srcObj.customMetadata
      });

      // Delete source
      await bucket.delete(sourceKey);

      // Update D1 log if exists
      try {
        const newUrl = `/api/foto/${encodeURIComponent(destinationKey)}`;
        const newName = destinationKey.split('/').pop();
        await db.prepare(`
          UPDATE foto_upload_logs 
          SET file_key = ?, url = ?, file_name = ? 
          WHERE file_key = ?
        `).bind(destinationKey, newUrl, newName, sourceKey).run();
      } catch (e) {}

      return jsonResponse({
        success: true,
        message: `Objek berhasil dipindahkan dari [${sourceKey}] ke [${destinationKey}].`,
        newKey: destinationKey,
        newUrl: `/api/foto/${encodeURIComponent(destinationKey)}`
      });
    }

    // 5. COPY / DUPLICATE FILE (/api/r2/copy)
    if (pathname === '/api/r2/copy' && method === 'POST') {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isPrivilegedRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi Admin.' }, 403);
      }
      const bucket = env.BUCKET;
      if (!bucket) return jsonResponse({ success: false, error: 'R2 Bucket tidak tersedia.' }, 503);

      const body = await request.json();
      const sourceKey = body.sourceKey;
      let destinationKey = body.destinationKey;

      if (!sourceKey || hasTraversal(sourceKey) || (destinationKey && hasTraversal(destinationKey))) return jsonResponse({ success: false, error: 'Key tidak valid.' }, 400);

      // If no destinationKey provided, make a duplicate name (e.g. name-copy.jpg)
      if (!destinationKey) {
        const parts = sourceKey.split('/');
        const fileName = parts.pop();
        const dir = parts.length > 0 ? `${parts.join('/')}/` : '';
        const extMatch = fileName.match(/(\.[^.]+)$/);
        const ext = extMatch ? extMatch[1] : '';
        const base = extMatch ? fileName.slice(0, -ext.length) : fileName;
        destinationKey = `${dir}${base}-copy-${Date.now().toString().slice(-4)}${ext}`;
      }

      const srcObj = await bucket.get(sourceKey);
      if (!srcObj) {
        return jsonResponse({ success: false, error: `File sumber [${sourceKey}] tidak ditemukan.` }, 404);
      }

      await bucket.put(destinationKey, srcObj.body, {
        httpMetadata: srcObj.httpMetadata,
        customMetadata: srcObj.customMetadata
      });

      // Insert into D1 log
      try {
        const logId = `r2copy-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
        const newUrl = `/api/foto/${encodeURIComponent(destinationKey)}`;
        const newName = destinationKey.split('/').pop();
        await db.prepare(`
          INSERT INTO foto_upload_logs (id, file_key, file_name, file_size, mime_type, url, uploaded_by, uploaded_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        `).bind(logId, destinationKey, newName, srcObj.size, srcObj.httpMetadata?.contentType || 'image/jpeg', newUrl, 'Admin (Copy)').run();
      } catch (e) {}

      return jsonResponse({
        success: true,
        message: `File berhasil disalin ke [${destinationKey}].`,
        newKey: destinationKey,
        newUrl: `/api/foto/${encodeURIComponent(destinationKey)}`
      });
    }

    // 6. RENAME FILE OR FOLDER (/api/r2/rename)
    if (pathname === '/api/r2/rename' && method === 'POST') {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isPrivilegedRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi Admin.' }, 403);
      }
      const bucket = env.BUCKET;
      if (!bucket) return jsonResponse({ success: false, error: 'R2 Bucket tidak tersedia.' }, 503);

      const body = await request.json();
      const oldKey = body.oldKey;
      let newName = (body.newName || '').trim();
      const isFolder = body.isFolder || oldKey.endsWith('/');

      if (!oldKey || !newName || hasTraversal(oldKey) || hasTraversal(newName)) {
        return jsonResponse({ success: false, error: 'oldKey dan newName tidak valid.' }, 400);
      }

      newName = newName.replace(/[\\:*?"<>|]/g, '').replace(/^\/+|\/+$/g, '');

      if (isFolder) {
        // Renaming a folder in R2 requires moving all objects with that prefix
        const folderPrefix = oldKey.endsWith('/') ? oldKey : `${oldKey}/`;
        const parts = folderPrefix.slice(0, -1).split('/');
        parts.pop();
        const parentPath = parts.length > 0 ? `${parts.join('/')}/` : '';
        const newPrefix = `${parentPath}${newName}/`;

        const listed = await bucket.list({ prefix: folderPrefix });
        for (const obj of (listed.objects || [])) {
          const suffix = obj.key.slice(folderPrefix.length);
          const targetKey = `${newPrefix}${suffix}`;
          const current = await bucket.get(obj.key);
          if (current) {
            await bucket.put(targetKey, current.body, {
              httpMetadata: current.httpMetadata,
              customMetadata: current.customMetadata
            });
            await bucket.delete(obj.key);
          }
        }

        // Update D1 database records for all files inside the renamed folder
        try {
          const { results } = await db.prepare('SELECT file_key FROM foto_upload_logs WHERE file_key LIKE ?').bind(`${folderPrefix}%`).all();
          if (results && results.length > 0) {
            for (const r of results) {
              const newKey = `${newPrefix}${r.file_key.slice(folderPrefix.length)}`;
              const newUrl = `/api/foto/${encodeURIComponent(newKey)}`;
              await db.prepare('UPDATE foto_upload_logs SET file_key = ?, url = ? WHERE file_key = ?')
                .bind(newKey, newUrl, r.file_key).run();
            }
          }
        } catch (e) {}

        return jsonResponse({
          success: true,
          message: `Folder berhasil diubah namanya menjadi [${newName}].`,
          newPrefix
        });
      } else {
        const parts = oldKey.split('/');
        parts.pop();
        const dir = parts.length > 0 ? `${parts.join('/')}/` : '';
        const destinationKey = `${dir}${newName}`;

        const srcObj = await bucket.get(oldKey);
        if (!srcObj) return jsonResponse({ success: false, error: 'File tidak ditemukan.' }, 404);

        await bucket.put(destinationKey, srcObj.body, {
          httpMetadata: srcObj.httpMetadata,
          customMetadata: srcObj.customMetadata
        });
        await bucket.delete(oldKey);

        try {
          const newUrl = `/api/foto/${encodeURIComponent(destinationKey)}`;
          await db.prepare('UPDATE foto_upload_logs SET file_key = ?, url = ?, file_name = ? WHERE file_key = ?')
            .bind(destinationKey, newUrl, newName, oldKey).run();
        } catch (e) {}

        return jsonResponse({
          success: true,
          message: `File berhasil diubah namanya menjadi [${newName}].`,
          newKey: destinationKey,
          newUrl: `/api/foto/${encodeURIComponent(destinationKey)}`
        });
      }
    }

    // 7. DELETE SINGLE OR BATCH / DELETE FOLDER RECURSIVELY (/api/r2/delete)
    if (pathname === '/api/r2/delete' && method === 'POST') {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isAdminOnlyRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi Admin.' }, 403);
      }
      const bucket = env.BUCKET;
      if (!bucket) return jsonResponse({ success: false, error: 'R2 Bucket tidak tersedia.' }, 503);

      const body = await request.json();
      const keys = Array.isArray(body.keys) ? body.keys : (body.key ? [body.key] : []);
      const isFolder = body.isFolder || false;

      if (keys.length === 0) {
        return jsonResponse({ success: false, error: 'Daftar key untuk dihapus kosong.' }, 400);
      }
      if (keys.some(hasTraversal)) {
        return jsonResponse({ success: false, error: 'Terdapat key yang tidak valid.' }, 400);
      }

      let deletedCount = 0;

      for (const k of keys) {
        if (isFolder || k.endsWith('/')) {
          const prefix = k.endsWith('/') ? k : `${k}/`;
          const listed = await bucket.list({ prefix });
          const allKeys = (listed.objects || []).map(o => o.key);
          if (allKeys.length > 0) {
            await bucket.delete(allKeys);
            deletedCount += allKeys.length;
          }
          await bucket.delete(prefix);
          deletedCount++;
        } else {
          await bucket.delete(k);
          deletedCount++;
        }

        // Clean up from D1
        try {
          await db.prepare('DELETE FROM foto_upload_logs WHERE file_key = ? OR file_key LIKE ?')
            .bind(k, `${k}%`).run();
        } catch (e) {}
      }

      return jsonResponse({
        success: true,
        message: `${deletedCount} item berhasil dihapus dari Cloudflare R2.`,
        deletedCount
      });
    }

    // 8. BIDIRECTIONAL SYNC R2 TO D1 DATABASE (/api/r2/sync-d1)
    if (pathname === '/api/r2/sync-d1' && method === 'POST') {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isPrivilegedRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi Admin.' }, 403);
      }
      const bucket = env.BUCKET;
      if (!bucket) return jsonResponse({ success: false, error: 'R2 Bucket tidak tersedia.' }, 503);

      try {
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS foto_upload_logs (
            id TEXT PRIMARY KEY,
            file_key TEXT NOT NULL,
            file_name TEXT NOT NULL,
            file_size INTEGER DEFAULT 0,
            mime_type TEXT DEFAULT 'image/jpeg',
            url TEXT NOT NULL,
            uploaded_by TEXT DEFAULT 'Petugas',
            uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
        `).run();

        // List all objects in bucket
        const listed = await bucket.list({ limit: 1000 });
        const objects = listed.objects || [];

        // Existing keys in D1
        const { results } = await db.prepare('SELECT file_key FROM foto_upload_logs').all();
        const existingKeys = new Set((results || []).map(r => r.file_key));

        let syncedCount = 0;
        for (const obj of objects) {
          if (obj.key.endsWith('/')) continue; // skip folder marker

          if (!existingKeys.has(obj.key)) {
            const fileName = obj.key.split('/').pop();
            const ext = fileName.split('.').pop()?.toLowerCase() || '';
            const isImg = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg'].includes(ext);
            const mimeType = obj.httpMetadata?.contentType || (isImg ? `image/${ext === 'jpg' ? 'jpeg' : ext}` : 'application/octet-stream');
            const fileUrl = `/api/foto/${encodeURIComponent(obj.key)}`;
            const uploadedAt = obj.uploaded ? obj.uploaded.toISOString() : new Date().toISOString();
            const logId = `sync-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;

            await db.prepare(`
              INSERT INTO foto_upload_logs (id, file_key, file_name, file_size, mime_type, url, uploaded_by, uploaded_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `).bind(logId, obj.key, fileName, obj.size, mimeType, fileUrl, 'Cloudflare R2 Direct Sync', uploadedAt).run();

            syncedCount++;
          }
        }

        return jsonResponse({
          success: true,
          message: `Sinkronisasi selesai! ${syncedCount} file baru dari Cloudflare R2 berhasil didaftarkan ke database D1.`,
          syncedCount,
          totalR2Objects: objects.length
        });
      } catch (syncErr) {
        return jsonResponse({ success: false, error: syncErr.message }, 500);
      }
    }

    // 9. R2 STORAGE STATS (/api/r2/stats)
    if (pathname === '/api/r2/stats' && method === 'GET') {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isPrivilegedRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi Admin.' }, 403);
      }
      const bucket = env.BUCKET;
      if (!bucket) return jsonResponse({ success: false, error: 'R2 Bucket tidak tersedia.' }, 503);

      const listed = await bucket.list({ limit: 1000 });
      const objects = listed.objects || [];
      const totalBytes = objects.reduce((acc, o) => acc + (o.size || 0), 0);
      const totalFiles = objects.filter(o => !o.key.endsWith('/')).length;
      const totalFolders = (listed.delimitedPrefixes || []).length;

      return jsonResponse({
        success: true,
        bucket_name: 'sicekas-storage',
        total_files: totalFiles,
        total_bytes: totalBytes,
        total_folders: totalFolders,
        formatted_size: totalBytes < 1024 * 1024 
          ? `${(totalBytes / 1024).toFixed(2)} KB` 
          : `${(totalBytes / (1024 * 1024)).toFixed(2)} MB`
      });
    }

    // ------------------------------------------------------------------------
    // 7d. PENGAJUAN CUTI PEGAWAI (/api/cuti, /api/cuti/save, /api/cuti/approve, /api/cuti/cancel, /api/cuti/adjust)
    // ------------------------------------------------------------------------
    const ensureCutiTables = async () => {
      await db.prepare(`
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
          approved_at TEXT,
          catatan_acc TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `).run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS cuti_penyesuaian (
          id TEXT PRIMARY KEY,
          tahun INTEGER NOT NULL,
          username TEXT NOT NULL,
          petugas_nip TEXT,
          petugas_nama TEXT,
          terpakai_awal INTEGER DEFAULT 0,
          carry_over_override INTEGER,
          catatan TEXT,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `).run();
    };

    const classifyCutiKepegawaian = (golongan, nip) => {
      const g = String(golongan || '').trim().toUpperCase();
      const n = String(nip || '').trim().toUpperCase();
      if (g.includes('BLUD') || g.includes('PPTK') || g.includes('HONOR') || g.includes('KONTRAK') || n.startsWith('BLUD') || n.startsWith('873.') || n.startsWith('NRP')) {
        return { isAsn: false, statusKepegawaian: 'Non-ASN (BLUD / PPTK PW)' };
      }
      if (/^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)$/.test(g) || g.includes('PPPK')) {
        return { isAsn: true, statusKepegawaian: 'ASN (PPPK)' };
      }
      if (/^(I|II|III|IV)\/[A-E]$/.test(g) || /^\d{8}\s*\d{6}/.test(n.replace(/^NIP\.?\s*/i, ''))) {
        return { isAsn: true, statusKepegawaian: 'ASN (PNS)' };
      }
      return { isAsn: false, statusKepegawaian: 'Non-ASN' };
    };

    const canUserApproveCuti = (dbUser) => {
      if (!dbUser) return false;
      const roleLower = String(dbUser.role || '').toLowerCase();
      const uname = String(dbUser.username || '').toLowerCase().trim();
      return roleLower.includes('super admin') || roleLower.includes('kepala puskesmas') || uname === 'ozie' || uname === 'rina';
    };

    const expandWorkingCutiDates = (startStr, endStr) => {
      if (!startStr) return [];
      const s = new Date(`${startStr}T00:00:00Z`);
      const e = new Date(`${(endStr || startStr)}T00:00:00Z`);
      if (isNaN(s.getTime()) || isNaN(e.getTime()) || e < s) return [];
      const dates = [];
      const cur = new Date(s.getTime());
      let guard = 0;
      while (cur <= e && guard < 90) {
        if (cur.getUTCDay() !== 0) { // Senin-Sabtu hari kerja Puskesmas (Minggu libur)
          dates.push(cur.toISOString().slice(0, 10));
        }
        cur.setUTCDate(cur.getUTCDate() + 1);
        guard++;
      }
      if (dates.length === 0 && startStr === endStr) {
        dates.push(startStr);
      }
      return dates;
    };

    const buildCutiDailySlots = (cutiRows, excludeId = '', targetJenis = 'Cuti Tahunan') => {
      const slotMap = {};
      (cutiRows || []).forEach((row) => {
        if (!row || (excludeId && row.id === excludeId)) return;
        if (row.jenis_cuti !== targetJenis) return;
        if (targetJenis === 'Cuti Tahunan') {
          if (row.status_acc !== 'Belum ACC Kepala Puskesmas' && row.status_acc !== 'Disetujui Kepala Puskesmas') return;
        } else {
          if (row.status_acc === 'Ditolak' || row.status_acc === 'Dibatalkan') return;
        }
        const dates = expandWorkingCutiDates(row.tanggal_mulai, row.tanggal_selesai);
        dates.forEach((d) => {
          if (!slotMap[d]) slotMap[d] = [];
          const already = slotMap[d].some(x => x.nama === row.petugas_nama && x.username === row.username);
          if (!already) {
            slotMap[d].push({
              id: row.id,
              username: row.username,
              nama: row.petugas_nama,
              jenis_cuti: row.jenis_cuti,
              status_acc: row.status_acc
            });
          }
        });
      });
      return slotMap;
    };

    const loadAllStaffListForCuti = async () => {
      const map = new Map();
      OFFICIAL_39_USERS.forEach((u) => {
        map.set(u[1].toLowerCase(), {
          no: u[0],
          username: u[1],
          nip: u[3],
          nipFull: u[4],
          nama: u[5],
          jabatan: u[6],
          golongan: u[7],
          role: u[8]
        });
      });
      try {
        const { results } = await db.prepare('SELECT id, username, nip, nip_full, nama, jabatan, golongan, role FROM users').all();
        (results || []).forEach((u) => {
          const key = String(u.username || '').trim().toLowerCase();
          if (!key) return;
          const prev = map.get(key) || {};
          map.set(key, {
            no: prev.no || u.id || 99,
            username: u.username,
            nip: u.nip || prev.nip || '-',
            nipFull: u.nip_full || prev.nipFull || '-',
            nama: u.nama || prev.nama || u.username,
            jabatan: u.jabatan || prev.jabatan || '-',
            golongan: u.golongan || prev.golongan || 'BLUD',
            role: u.role || prev.role || 'Petugas Puskesmas'
          });
        });
      } catch (e) {}
      return Array.from(map.values()).sort((a, b) => Number(a.no || 99) - Number(b.no || 99));
    };

    const computeCutiBalanceForStaff = (staff, year, cutiRows, adjRows) => {
      const targetYear = parseInt(year, 10) || new Date().getFullYear();
      const staffMatch = (row) => doesTargetMatchUser(staff, {
        username: row.username || '',
        nip: row.petugas_nip || row.nip || '',
        nama: row.petugas_nama || row.nama || ''
      });

      const { isAsn, statusKepegawaian } = classifyCutiKepegawaian(staff.golongan, staff.nip);

      const calcYearStats = (yr, depth = 0) => {
        const rowsInYr = (cutiRows || []).filter(r => Number(r.tahun) === yr && staffMatch(r));
        const adjInYr = (adjRows || []).find(a => Number(a.tahun) === yr && staffMatch(a)) || null;

        let carryOver = 0;
        if (adjInYr && adjInYr.carry_over_override !== null && adjInYr.carry_over_override !== undefined && adjInYr.carry_over_override !== '') {
          carryOver = Number(adjInYr.carry_over_override) || 0;
        } else if (isAsn && depth < 2) {
          const prevYr = yr - 1;
          const prevRows = (cutiRows || []).filter(r => Number(r.tahun) === prevYr && staffMatch(r));
          const prevAdj = (adjRows || []).find(a => Number(a.tahun) === prevYr && staffMatch(a)) || null;
          if (prevRows.length > 0 || prevAdj) {
            const prevStats = calcYearStats(prevYr, depth + 1);
            // Aturan Puskesmas: khusus ASN, jika sisa akhir tahun > 6 (7..12), tahun berikutnya nambah 6 jatah cuti; jika <= 6 tidak nambah
            if (prevStats.sisa_cuti > 6) {
              carryOver = 6;
            }
          }
        }
        if (!isAsn) {
          carryOver = 0; // Non-ASN (BLUD/PPTK PW) reset tiap ganti tahun
        }

        const baseQuota = 12;
        const totalQuota = baseQuota + carryOver;
        const terpakaiAwal = adjInYr ? (parseInt(adjInYr.terpakai_awal, 10) || 0) : 0;

        let approvedAnnual = 0;
        let pendingAnnual = 0;
        let sickDays = 0;
        rowsInYr.forEach((r) => {
          const days = parseInt(r.jumlah_hari, 10) || 0;
          if (r.jenis_cuti === 'Cuti Sakit') {
            if (r.status_acc !== 'Ditolak' && r.status_acc !== 'Dibatalkan') sickDays += days;
          } else {
            if (r.status_acc === 'Disetujui Kepala Puskesmas') approvedAnnual += days;
            else if (r.status_acc === 'Belum ACC Kepala Puskesmas') pendingAnnual += days;
          }
        });

        const totalUsed = approvedAnnual + pendingAnnual + terpakaiAwal;
        const sisaCuti = Math.max(0, totalQuota - totalUsed);

        return {
          tahun: yr,
          username: staff.username,
          nip: staff.nip,
          nama: staff.nama,
          jabatan: staff.jabatan,
          golongan: staff.golongan,
          is_asn: isAsn,
          status_kepegawaian: statusKepegawaian,
          jatah_dasar: baseQuota,
          tambahan_tahun_lalu: carryOver,
          total_jatah: totalQuota,
          terpakai_awal: terpakaiAwal,
          terpakai_disetujui: approvedAnnual,
          terpakai_pending: pendingAnnual,
          total_terpakai: totalUsed,
          sisa_cuti: sisaCuti,
          cuti_sakit_hari: sickDays,
          catatan_penyesuaian: adjInYr ? (adjInYr.catatan || '') : ''
        };
      };

      return calcYearStats(targetYear, 0);
    };

    if (pathname === '/api/cuti' && method === 'GET') {
      try {
        await ensureCutiTables();
        const tahun = parseInt(url.searchParams.get('tahun') || String(new Date().getFullYear()), 10);
        const queryActor = getActorFromQuery(url.searchParams);
        let actorUser = null;
        let isPrivileged = true;
        if (queryActor) {
          actorUser = await resolveSicekasActor(queryActor);
          if (!actorUser) {
            return jsonResponse({ success: false, error: 'Akses Ditolak: Akun petugas tidak terverifikasi.' }, 403);
          }
          isPrivileged = canUserApproveCuti(actorUser);
        }

        let allCuti = [];
        let allAdj = [];
        const staffList = await loadAllStaffListForCuti();
        let loadedFromSupabase = false;
        if (isSupabaseConfigured(env)) {
          try {
            const [sbCuti, sbAdj] = await Promise.all([
              supabaseRequest(env, 'pengajuan_cuti?select=*&order=created_at.desc'),
              supabaseRequest(env, 'cuti_penyesuaian?select=*')
            ]);
            allCuti = Array.isArray(sbCuti) ? sbCuti : [];
            allAdj = Array.isArray(sbAdj) ? sbAdj : [];
            loadedFromSupabase = true;
          } catch (sbErr) {}
        }
        if (!loadedFromSupabase && db) {
          const [cutiRes, adjRes] = await Promise.all([
            db.prepare('SELECT * FROM pengajuan_cuti ORDER BY created_at DESC').all(),
            db.prepare('SELECT * FROM cuti_penyesuaian').all()
          ]);
          allCuti = cutiRes.results || [];
          allAdj = adjRes.results || [];
        }
        const yearCuti = allCuti.filter(r => Number(r.tahun) === tahun);

        // Daily slot availability for Cuti Tahunan & non-sensitive Cuti Sakit presence is visible to all users
        const dailySlots = buildCutiDailySlots(yearCuti, '', 'Cuti Tahunan');
        const sickSlots = buildCutiDailySlots(yearCuti, '', 'Cuti Sakit');
        const balances = staffList.map(s => computeCutiBalanceForStaff(s, tahun, allCuti, allAdj));

        const visibleRequests = (actorUser && !isPrivileged)
          ? yearCuti.filter(r => doesTargetMatchUser(actorUser, { username: r.username, nip: r.petugas_nip, nama: r.petugas_nama }))
          : yearCuti;

        const visibleBalances = (actorUser && !isPrivileged)
          ? balances.filter(b => doesTargetMatchUser(actorUser, { username: b.username, nip: b.nip, nama: b.nama }))
          : balances;

        const pendingCount = yearCuti.filter(r => r.jenis_cuti === 'Cuti Tahunan' && r.status_acc === 'Belum ACC Kepala Puskesmas').length;

        return jsonResponse({
          success: true,
          tahun,
          can_approve: isPrivileged,
          pending_acc_count: pendingCount,
          requests: visibleRequests,
          balances: visibleBalances,
          daily_slots: dailySlots,
          sick_slots: sickSlots
        });
      } catch (err) {
        return jsonResponse({ success: false, error: err.message }, 500);
      }
    }

    if (pathname === '/api/cuti/save' && method === 'POST') {
      try {
        await ensureCutiTables();
        const item = await request.json();
        const actorUser = item.actor ? await resolveSicekasActor(item.actor) : null;
        if (item.actor && !actorUser) {
          return jsonResponse({ success: false, error: 'Akses Ditolak: Akun petugas tidak terverifikasi.' }, 403);
        }

        const isPrivileged = actorUser ? canUserApproveCuti(actorUser) : true;
        const staffList = await loadAllStaffListForCuti();
        let targetStaff = staffList.find(s =>
          (item.username && s.username.toLowerCase() === String(item.username).trim().toLowerCase()) ||
          (item.petugas_nama && s.nama.toLowerCase() === String(item.petugas_nama).trim().toLowerCase())
        );

        if (actorUser && !isPrivileged) {
          if (targetStaff && !doesTargetMatchUser(actorUser, { username: targetStaff.username, nip: targetStaff.nip, nama: targetStaff.nama })) {
            return jsonResponse({ success: false, error: 'Akses Ditolak: Anda hanya dapat mengajukan cuti atas nama akun Anda sendiri!' }, 403);
          }
          if (!targetStaff) {
            targetStaff = staffList.find(s => s.username.toLowerCase() === String(actorUser.username).toLowerCase()) || {
              username: actorUser.username,
              nip: actorUser.nip || '-',
              nama: actorUser.nama || actorUser.username,
              jabatan: '-',
              golongan: 'BLUD'
            };
          }
        }
        if (!targetStaff) {
          return jsonResponse({ success: false, error: 'Data pegawai pengaju cuti tidak ditemukan.' }, 400);
        }

        const jenisCuti = item.jenis_cuti === 'Cuti Sakit' ? 'Cuti Sakit' : 'Cuti Tahunan';
        const tglMulai = String(item.tanggal_mulai || '').trim();
        const tglSelesai = String(item.tanggal_selesai || tglMulai).trim();
        if (!tglMulai || !tglSelesai || tglSelesai < tglMulai) {
          return jsonResponse({ success: false, error: 'Rentang tanggal mulai dan tanggal selesai cuti tidak valid!' }, 400);
        }

        const workDates = expandWorkingCutiDates(tglMulai, tglSelesai);
        const jumlahHari = Math.max(1, parseInt(item.jumlah_hari, 10) || workDates.length || 1);
        const tahun = parseInt(tglMulai.slice(0, 4), 10) || new Date().getFullYear();

        const [cutiRes, adjRes] = await Promise.all([
          db.prepare('SELECT * FROM pengajuan_cuti').all(),
          db.prepare('SELECT * FROM cuti_penyesuaian').all()
        ]);
        const allCuti = cutiRes.results || [];
        const allAdj = adjRes.results || [];
        const id = item.id || `cuti-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;

        // Cegah pengajuan duplikat/beririsan untuk pegawai yang sama pada tanggal aktif
        const dup = allCuti.find(r => {
          if (!r || r.id === id) return false;
          if (r.status_acc === 'Ditolak' || r.status_acc === 'Dibatalkan') return false;
          const sameUser = String(r.username || '').toLowerCase() === String(targetStaff.username || '').toLowerCase()
            || (r.petugas_nama && targetStaff.nama && String(r.petugas_nama).toLowerCase() === String(targetStaff.nama).toLowerCase());
          if (!sameUser) return false;
          return !(String(r.tanggal_selesai || r.tanggal_mulai) < tglMulai || String(r.tanggal_mulai) > tglSelesai);
        });
        if (dup) {
          return jsonResponse({
            success: false,
            error: `Pengajuan duplikat: ${targetStaff.nama} sudah memiliki ${dup.jenis_cuti} pada ${dup.tanggal_mulai}${dup.tanggal_selesai && dup.tanggal_selesai !== dup.tanggal_mulai ? ` s/d ${dup.tanggal_selesai}` : ''} (${dup.status_acc}).`
          }, 409);
        }

        if (jenisCuti === 'Cuti Tahunan') {
          // 1. Validasi batas maksimal 2 pegawai per hari untuk Cuti Tahunan
          const slots = buildCutiDailySlots(allCuti.filter(r => Number(r.tahun) === tahun), id);
          for (const d of workDates) {
            const booked = slots[d] || [];
            const bookedOthers = booked.filter(b => b.username.toLowerCase() !== targetStaff.username.toLowerCase());
            if (bookedOthers.length >= 2) {
              const names = bookedOthers.map(b => b.nama).join(', ');
              return jsonResponse({
                success: false,
                error: `Kuota cuti tahunan pada tanggal ${d} sudah penuh (maksimal 2 pegawai per hari — sudah diajukan oleh: ${names}).`
              }, 400);
            }
          }

          // 2. Validasi sisa saldo cuti tahunan pegawai
          const otherRows = allCuti.filter(r => r.id !== id);
          const bal = computeCutiBalanceForStaff(targetStaff, tahun, otherRows, allAdj);
          if (jumlahHari > bal.sisa_cuti) {
            return jsonResponse({
              success: false,
              error: `Sisa jatah Cuti Tahunan ${targetStaff.nama} tahun ${tahun} tinggal ${bal.sisa_cuti} hari (tidak mencukupi untuk ${jumlahHari} hari).`
            }, 400);
          }
        }

        const { isAsn, statusKepegawaian } = classifyCutiKepegawaian(targetStaff.golongan, targetStaff.nip);
        // Cuti Tahunan wajib menunggu ACC Kepala Puskesmas; Cuti Sakit langsung tercatat dan tidak memotong kuota tahunan
        const statusAcc = jenisCuti === 'Cuti Tahunan' ? 'Belum ACC Kepala Puskesmas' : 'Tercatat (Cuti Sakit)';

        const cutiRecord = {
          id,
          username: targetStaff.username,
          petugas_nip: targetStaff.nip || '-',
          petugas_nama: targetStaff.nama,
          jabatan: targetStaff.jabatan || '-',
          golongan: targetStaff.golongan || 'BLUD',
          status_kepegawaian: statusKepegawaian,
          is_asn: isAsn ? 1 : 0,
          jenis_cuti: jenisCuti,
          tanggal_mulai: tglMulai,
          tanggal_selesai: tglSelesai,
          jumlah_hari: jumlahHari,
          tahun,
          alasan: String(item.alasan || '').trim(),
          alamat_selama_cuti: String(item.alamat_selama_cuti || '').trim(),
          no_hp: String(item.no_hp || '').trim(),
          lampiran_url: String(item.lampiran_url || '').trim(),
          status_acc: statusAcc,
          updated_at: new Date().toISOString()
        };

        if (isSupabaseConfigured(env)) {
          await supabaseRequest(env, 'pengajuan_cuti?on_conflict=id', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: cutiRecord
          }).catch(() => {});
        }

        let created = cutiRecord;
        if (db) {
          await db.prepare(`
            INSERT INTO pengajuan_cuti (
              id, username, petugas_nip, petugas_nama, jabatan, golongan, status_kepegawaian, is_asn,
              jenis_cuti, tanggal_mulai, tanggal_selesai, jumlah_hari, tahun, alasan, alamat_selama_cuti, no_hp, lampiran_url, status_acc, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          `).bind(
            cutiRecord.id,
            cutiRecord.username,
            cutiRecord.petugas_nip,
            cutiRecord.petugas_nama,
            cutiRecord.jabatan,
            cutiRecord.golongan,
            cutiRecord.status_kepegawaian,
            cutiRecord.is_asn,
            cutiRecord.jenis_cuti,
            cutiRecord.tanggal_mulai,
            cutiRecord.tanggal_selesai,
            cutiRecord.jumlah_hari,
            cutiRecord.tahun,
            cutiRecord.alasan,
            cutiRecord.alamat_selama_cuti,
            cutiRecord.no_hp,
            cutiRecord.lampiran_url,
            cutiRecord.status_acc
          ).run();

          created = (await db.prepare('SELECT * FROM pengajuan_cuti WHERE id = ?').bind(id).first()) || cutiRecord;
        }
        return jsonResponse({
          success: true,
          id,
          item: created,
          message: jenisCuti === 'Cuti Tahunan'
            ? 'Pengajuan Cuti Tahunan masuk ke daftar dengan status Belum ACC Kepala Puskesmas.'
            : 'Pengajuan Cuti Sakit tercatat tanpa mengurangi jatah Cuti Tahunan.'
        });
      } catch (err) {
        return jsonResponse({ success: false, error: err.message }, 500);
      }
    }

    if (pathname === '/api/cuti/approve' && method === 'POST') {
      try {
        await ensureCutiTables();
        const body = await request.json();
        const { id, action, catatan_acc, actor } = body;
        if (!id || !action) {
          return jsonResponse({ success: false, error: 'ID dan aksi persetujuan wajib diisi!' }, 400);
        }

        const sessionUser = await getAuthenticatedUser();
        const actorUser = sessionUser ? await resolveSicekasActor(sessionUser) : null;
        if (!actorUser || !canUserApproveCuti(actorUser)) {
          return jsonResponse({ success: false, error: 'Akses Ditolak: Hanya Kepala Puskesmas atau Admin yang berwenang melakukan ACC/Penolakan cuti!' }, 403);
        }

        const existing = await db.prepare('SELECT * FROM pengajuan_cuti WHERE id = ?').bind(id).first();
        if (!existing) {
          return jsonResponse({ success: false, error: 'Data pengajuan cuti tidak ditemukan.' }, 404);
        }

        const newStatus = action === 'approve' ? 'Disetujui Kepala Puskesmas' : 'Ditolak';
        const nowIso = new Date().toISOString();
        if (isSupabaseConfigured(env)) {
          await supabaseRequest(env, `pengajuan_cuti?id=eq.${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: {
              status_acc: newStatus,
              approved_by: actorUser.nama || actorUser.username,
              approved_at: nowIso,
              catatan_acc: String(catatan_acc || '').trim(),
              updated_at: nowIso
            }
          }).catch(() => {});
        }
        if (db) {
          await db.prepare(`
            UPDATE pengajuan_cuti
            SET status_acc = ?, approved_by = ?, approved_at = ?, catatan_acc = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `).bind(newStatus, actorUser.nama || actorUser.username, nowIso, String(catatan_acc || '').trim(), id).run();
        }

        return jsonResponse({
          success: true,
          id,
          status_acc: newStatus,
          approved_by: actorUser.nama || actorUser.username,
          approved_at: nowIso
        });
      } catch (err) {
        return jsonResponse({ success: false, error: err.message }, 500);
      }
    }

    if (pathname === '/api/cuti/cancel' && method === 'POST') {
      try {
        await ensureCutiTables();
        const body = await request.json();
        const { id, actor } = body;
        if (!id) return jsonResponse({ success: false, error: 'ID cuti wajib disertakan.' }, 400);

        const existing = await db.prepare('SELECT * FROM pengajuan_cuti WHERE id = ?').bind(id).first();
        if (!existing) return jsonResponse({ success: false, error: 'Pengajuan cuti tidak ditemukan.' }, 404);

        const sessionUser = await getAuthenticatedUser();
        const actorUser = sessionUser ? await resolveSicekasActor(sessionUser) : null;
        if (!actorUser) return jsonResponse({ success: false, error: 'Akses Ditolak: Akun tidak terverifikasi.' }, 403);

        const isPrivileged = canUserApproveCuti(actorUser);
        if (!isPrivileged) {
          if (!doesTargetMatchUser(actorUser, { username: existing.username, nip: existing.petugas_nip, nama: existing.petugas_nama })) {
            return jsonResponse({ success: false, error: 'Akses Ditolak: Tidak dapat membatalkan pengajuan cuti petugas lain!' }, 403);
          }
          if (existing.status_acc === 'Disetujui Kepala Puskesmas') {
            return jsonResponse({ success: false, error: 'Cuti yang sudah di-ACC Kepala Puskesmas hanya dapat dibatalkan oleh Admin/Kepala Puskesmas.' }, 403);
          }
        }

        if (isSupabaseConfigured(env)) {
          await supabaseRequest(env, `pengajuan_cuti?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
        }
        if (db) await db.prepare('DELETE FROM pengajuan_cuti WHERE id = ?').bind(id).run();
        return jsonResponse({ success: true, id, message: 'Pengajuan cuti berhasil dibatalkan/dihapus.' });
      } catch (err) {
        return jsonResponse({ success: false, error: err.message }, 500);
      }
    }

    if (pathname === '/api/cuti/adjust' && method === 'POST') {
      try {
        await ensureCutiTables();
        const body = await request.json();
        const sessionUser = await getAuthenticatedUser();
        const actorUser = sessionUser ? await resolveSicekasActor(sessionUser) : null;
        if (!actorUser || !canUserApproveCuti(actorUser)) {
          return jsonResponse({ success: false, error: 'Akses Ditolak: Hanya Admin / Kepala Puskesmas yang dapat mengatur saldo awal cuti.' }, 403);
        }

        const tahun = parseInt(body.tahun, 10) || new Date().getFullYear();
        const username = String(body.username || '').trim();
        if (!username) return jsonResponse({ success: false, error: 'Username pegawai wajib diisi.' }, 400);

        const id = `${tahun}-${username.toLowerCase()}`;
        const terpakaiAwal = Math.max(0, parseInt(body.terpakai_awal, 10) || 0);
        const carryOverride = (body.carry_over_override !== null && body.carry_over_override !== undefined && body.carry_over_override !== '')
          ? parseInt(body.carry_over_override, 10)
          : null;

        if (isSupabaseConfigured(env)) {
          await supabaseRequest(env, 'cuti_penyesuaian?on_conflict=id', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: {
              id,
              tahun,
              username,
              petugas_nip: body.petugas_nip || '',
              petugas_nama: body.petugas_nama || '',
              terpakai_awal: terpakaiAwal,
              carry_over_override: carryOverride,
              catatan: String(body.catatan || '').trim(),
              updated_at: new Date().toISOString()
            }
          }).catch(() => {});
        }
        if (db) {
          await db.prepare(`
            INSERT INTO cuti_penyesuaian (id, tahun, username, petugas_nip, petugas_nama, terpakai_awal, carry_over_override, catatan, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              terpakai_awal = excluded.terpakai_awal,
              carry_over_override = excluded.carry_over_override,
              catatan = excluded.catatan,
              updated_at = CURRENT_TIMESTAMP
          `).bind(id, tahun, username, body.petugas_nip || '', body.petugas_nama || '', terpakaiAwal, carryOverride, String(body.catatan || '').trim()).run();
        }

        return jsonResponse({ success: true, id });
      } catch (err) {
        return jsonResponse({ success: false, error: err.message }, 500);
      }
    }

    // ------------------------------------------------------------------------
    // 8. AUDIT LOGS (/api/audit-logs)
    // ------------------------------------------------------------------------
    if (pathname === '/api/audit-logs' && method === 'GET') {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isPrivilegedRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Diperlukan autentikasi Admin / Kepala Puskesmas.' }, 403);
      }
      if (isSupabaseConfigured(env)) {
        try {
          const rows = await supabaseRequest(env, 'audit_logs?select=*&order=timestamp.desc&limit=200');
          if (Array.isArray(rows)) {
            return jsonResponse({ success: true, total: rows.length, data: rows, db_engine: 'supabase' });
          }
        } catch (sbErr) {}
      }
      const { results } = await db.prepare('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 200').all();
      return jsonResponse({ success: true, total: results.length, data: results });
    }

    // ------------------------------------------------------------------------
    // 9. SUPER ADMIN SQL RUNNER CONSOLE (/api/sql)
    // ------------------------------------------------------------------------
    if (pathname === '/api/sql' && method === 'POST') {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isSuperAdminRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Hanya Super Admin yang diizinkan mengakses SQL console.' }, 403);
      }
      const body = await request.json();
      const { sql } = body;

      if (!sql) {
        return jsonResponse({ success: false, error: 'Query SQL wajib disertakan!' }, 400);
      }

      const isSelect = sql.trim().toLowerCase().startsWith('select');
      const stmt = db.prepare(sql);

      if (isSelect) {
        const { results } = await stmt.all();
        return jsonResponse({ success: true, type: 'SELECT', row_count: results.length, rows: results });
      } else {
        const info = await stmt.run();
        return jsonResponse({ success: true, type: 'MUTATE', info });
      }
    }

    // ------------------------------------------------------------------------
    // 9. DATABASE BACKUP EXPORT (/api/export-db)
    // ------------------------------------------------------------------------
    if (pathname === '/api/export-db' && method === 'GET') {
      const authUser = await getAuthenticatedUser();
      if (!authUser || !isSuperAdminRole(authUser)) {
        return jsonResponse({ success: false, error: 'Akses Ditolak: Hanya Super Admin yang diizinkan mengekspor database.' }, 403);
      }
      if (isSupabaseConfigured(env)) {
        try {
          const [users, jadwal, poa, tppol, sppd, cuti, templates] = await Promise.all([
            supabaseRequest(env, 'users?select=id,no_urut,username,nip,nip_full,nama,jabatan,golongan,role,avatar,is_active,created_at,updated_at'),
            supabaseRequest(env, 'jadwal_kegiatan?select=*'),
            supabaseRequest(env, 'poa_bulanan?select=*'),
            supabaseRequest(env, 'tppol_jaspel?select=*'),
            supabaseRequest(env, 'sppd_lpt?select=*'),
            supabaseRequest(env, 'pengajuan_cuti?select=*'),
            supabaseRequest(env, 'sppd_templates?select=*')
          ]);
          return jsonResponse({
            success: true,
            app: 'SICEKAS v3.0',
            database_engine: 'supabase',
            exported_at: new Date().toISOString(),
            tables: {
              users,
              jadwal_kegiatan: jadwal,
              poa_bulanan: poa,
              tppol_jaspel: tppol,
              sppd_lpt: sppd,
              pengajuan_cuti: cuti,
              sppd_templates: templates
            }
          });
        } catch (sbErr) {}
      }
      const [users, jadwal, poa, tppol, sppd] = await Promise.all([
        db.prepare('SELECT id, no_urut, username, nip, nip_full, nama, jabatan, golongan, role, avatar, is_active, created_at, updated_at FROM users').all(),
        db.prepare('SELECT * FROM jadwal_kegiatan').all(),
        db.prepare('SELECT * FROM poa_bulanan').all(),
        db.prepare('SELECT * FROM tppol_jaspel').all(),
        db.prepare('SELECT * FROM sppd_lpt').all()
      ]);

      return jsonResponse({
        success: true,
        app: 'SICEKAS v2.0',
        database_engine: 'Cloudflare D1',
        exported_at: new Date().toISOString(),
        tables: {
          users: users.results,
          jadwal_kegiatan: jadwal.results,
          poa_bulanan: poa.results,
          tppol_jaspel: tppol.results,
          sppd_lpt: sppd.results
        }
      });
    }



    // 404 Route Not Found
    return jsonResponse({ success: false, error: `Endpoint API tidak ditemukan: ${method} ${pathname}` }, 404);

  } catch (error) {
    return jsonResponse({
      success: false,
      error: error.message || 'Internal Server Error pada Cloudflare & D1 Database'
    }, 500);
  }
}

// 1. Support Cloudflare Pages Functions
export async function onRequest(context) {
  return handleApiRequest(context.request, context.env, context);
}

// 2. Support Cloudflare Workers (Format ES Module - Wajib untuk D1 Database Binding)
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // 1. API Routes Handler
    if (url.pathname.startsWith('/api')) {
      return handleApiRequest(request, env, ctx);
    }

    // 2. Static Assets Handler (Cloudflare Workers Static Assets)
    if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      let pathname = url.pathname;
      if (pathname === '/' || pathname === '' || pathname === '/login') {
        pathname = '/index.html';
      } else if (pathname === '/dashboard') {
        pathname = '/dashboard.html';
      }

      // Fetch the mapped static asset
      const assetUrl = new URL(pathname, url.origin);
      const assetRequest = new Request(assetUrl.toString(), request);
      const response = await env.ASSETS.fetch(assetRequest);

      if (response.status !== 404) {
        return response;
      }

      // Fallback to original request
      const origRes = await env.ASSETS.fetch(request);
      if (origRes.status !== 404) {
        return origRes;
      }

      // Default fallback for SPA
      return env.ASSETS.fetch(new Request(new URL('/index.html', url.origin), request));
    }

    return handleApiRequest(request, env, ctx);
  }
};
