/* Capa de compatibilidad: reemplaza window.claude.use('db'|'user'|'assets'|'downloads'|'desktop')
   por Supabase (Postgres + Auth + Storage + Realtime), sin cambiar el código del CRM. */
(function () {
  'use strict';
  const cfg = window.CRM_CONFIG || {};
  if (!window.supabase || !cfg.url || !cfg.anonKey) {
    window.claude = { use: async () => null };
    return;
  }
  const sb = window.supabase.createClient(cfg.url, cfg.anonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  const BUCKET = 'fotos';
  let session = null, perfil = null;

  /* ---------- utilidades ---------- */
  const splitPath = p => { const a = String(p).split('/').filter(Boolean); const id = a.pop(); return { col: a.join('/'), id }; };
  const rid = (n, alpha) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return [...b].map(x => alpha[x % alpha.length]).join(''); };
  const newDocId = () => rid(20, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789');
  const hex32 = () => rid(32, '0123456789abcdef');
  const mapErr = e => {
    const msg = (e && e.message) || '';
    if (e && (e.code === '42501' || /row-level security|permission/i.test(msg))) return Object.assign(new Error(msg), { code: 'invalid_argument' });
    if (/quota|exceeded|too large/i.test(msg)) return Object.assign(new Error(msg), { code: 'quota_exceeded' });
    return Object.assign(new Error(msg || 'error'), { code: (e && e.code) || 'unknown' });
  };

  /* ---------- pantalla de acceso ---------- */
  const css = `
  #dl-auth{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:#0c0b11;color:#f2eef8;font:14px Inter,system-ui,sans-serif;padding:16px}
  #dl-auth .box{width:100%;max-width:380px;background:#15131c;border:1px solid #2d2939;border-radius:14px;padding:22px;display:flex;flex-direction:column;gap:12px}
  #dl-auth h2{margin:0;font:600 1.2rem "Chakra Petch",system-ui,sans-serif}
  #dl-auth label{display:flex;flex-direction:column;gap:4px;font-size:.78rem;color:#a39db2}
  #dl-auth input{background:#0c0b11;border:1px solid #2d2939;border-radius:7px;padding:9px 10px;color:#f2eef8;font:inherit}
  #dl-auth button{border:0;border-radius:8px;padding:10px 12px;background:#ff38ad;color:#1a0010;font-weight:600;cursor:pointer}
  #dl-auth button.l{background:none;color:#a39db2;font-weight:500;padding:4px;text-decoration:underline}
  #dl-auth .e{color:#ff6170;min-height:1.1em;font-size:.82rem} #dl-auth .o{color:#3fd99a;font-size:.82rem}
  #dl-salir{position:fixed;left:10px;bottom:10px;z-index:60;background:none;border:0;color:#a39db2;font-size:.72rem;cursor:pointer;text-decoration:underline}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  function pantalla(modo, aviso) {
    return new Promise(resolve => {
      let el = document.getElementById('dl-auth'); if (el) el.remove();
      el = document.createElement('div'); el.id = 'dl-auth';
      const reg = modo === 'registro', rec = modo === 'recuperar', nueva = modo === 'nueva';
      el.innerHTML = `<form class="box">${(typeof LOGO_APP!=='undefined')?`<img src="${LOGO_APP}" alt="The Detailing Lab" style="max-width:220px;width:70%;display:block;margin:0 auto 6px">`:''}<h2 style="text-align:center">The Detailing Lab · CRM</h2>
        <div class="o">${aviso || ''}</div>
        ${reg ? '<label>Nombre completo<input name="nombre" autocomplete="name" required></label>' : ''}
        ${nueva ? '' : '<label>Correo<input name="correo" type="email" autocomplete="email" required></label>'}
        ${rec ? '' : `<label>${nueva ? 'Nueva contraseña' : 'Contraseña'}<input name="clave" type="password" autocomplete="${reg || nueva ? 'new-password' : 'current-password'}" minlength="8" required></label>`}
        <div class="e"></div>
        <button>${reg ? 'Crear cuenta' : rec ? 'Enviar enlace' : nueva ? 'Guardar contraseña' : 'Entrar'}</button>
        ${nueva ? '' : `<button type="button" class="l" data-m="${reg ? 'entrar' : 'registro'}">${reg ? 'Ya tengo cuenta' : 'Crear cuenta nueva'}</button>
        ${reg ? '' : `<button type="button" class="l" data-m="${rec ? 'entrar' : 'recuperar'}">${rec ? 'Volver' : 'Olvidé mi contraseña'}</button>`}`}</form>`;
      document.body.appendChild(el);
      el.querySelectorAll('button.l').forEach(b => b.onclick = () => resolve(pantalla(b.dataset.m)));
      const f = el.querySelector('form'), er = el.querySelector('.e');
      f.onsubmit = async ev => {
        ev.preventDefault(); er.textContent = ''; const b = f.querySelector('button'); b.disabled = true;
        const v = Object.fromEntries(new FormData(f));
        try {
          if (nueva) { const { error } = await sb.auth.updateUser({ password: v.clave }); if (error) throw error; el.remove(); return resolve(true); }
          if (rec) { const { error } = await sb.auth.resetPasswordForEmail(v.correo, { redirectTo: location.origin + '/' }); if (error) throw error; return resolve(pantalla('entrar', 'Si el correo existe, recibirá un enlace para crear una nueva contraseña.')); }
          if (reg) {
            const { data, error } = await sb.auth.signUp({ email: v.correo, password: v.clave, options: { data: { nombre: v.nombre } } });
            if (error) throw error;
            if (!data.session) return resolve(pantalla('entrar', 'Cuenta creada. Revise su correo para confirmarla y luego inicie sesión.'));
          } else {
            const { error } = await sb.auth.signInWithPassword({ email: v.correo, password: v.clave });
            if (error) throw error;
          }
          el.remove(); resolve(true);
        } catch (e) {
          b.disabled = false;
          const m = e.message || '';
          er.textContent = /Invalid login/i.test(m) ? 'Correo o contraseña incorrectos.' : /already registered/i.test(m) ? 'Ese correo ya tiene una cuenta.' : /Email not confirmed/i.test(m) ? 'Confirme su correo antes de entrar.' : /Password should/i.test(m) ? 'La contraseña debe tener al menos 8 caracteres.' : 'No se pudo completar. Intente de nuevo.';
        }
      };
    });
  }

  async function asegurarSesion() {
    const hash = location.hash || '';
    const { data } = await sb.auth.getSession();
    if (/type=recovery/.test(hash)) { await new Promise(r => setTimeout(r, 400)); await pantalla('nueva'); history.replaceState(null, '', location.pathname); }
    else if (!data.session) await pantalla('entrar');
    const r = await sb.auth.getSession(); session = r.data.session;
    const { data: p } = await sb.from('perfiles').select('*').eq('user_id', session.user.id).maybeSingle();
    perfil = p || { nombre: session.user.email, is_owner: false };
    const b = document.createElement('button'); b.id = 'dl-salir'; b.textContent = 'Cerrar sesión';
    b.onclick = async () => { await sb.auth.signOut(); location.reload(); }; document.body.appendChild(b);
  }

  /* ---------- base de datos (API tipo Firestore) ---------- */
  const cache = {}, loading = {}, subs = {};
  function emit(col) { (subs[col] || new Set()).forEach(fn => { try { fn(); } catch (e) { console.error(e); } }); }
  async function cargar(col) {
    if (loading[col]) return loading[col];
    loading[col] = (async () => {
      const m = new Map(); let from = 0;
      for (;;) {
        const { data, error } = await sb.from('docs').select('id,data').eq('col', col).order('id').range(from, from + 999);
        if (error) throw error;
        data.forEach(r => m.set(r.id, r.data));
        if (data.length < 1000) break; from += 1000;
      }
      cache[col] = m; return m;
    })();
    return loading[col];
  }
  function aplicar(col, id, body) { const m = cache[col]; if (!m) return; if (body === null) m.delete(id); else m.set(id, body); emit(col); }

  function canal() {
    sb.channel('docs-all').on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, p => {
      if (p.eventType === 'DELETE') { const { col, id } = splitPath(p.old.path); aplicar(col, id, null); }
      else aplicar(p.new.col, p.new.id, p.new.data);
    }).subscribe();
  }

  const snapDoc = (id, data) => ({ id, exists: data != null, data: () => data });
  function docRef(path) {
    const { col, id } = splitPath(path);
    return {
      id, path,
      async get() { const m = await cargar(col); return snapDoc(id, m.get(id)); },
      async set(body) {
        const { error } = await sb.from('docs').upsert({ path, col, id, data: body, updated_at: new Date().toISOString() });
        if (error) throw mapErr(error); aplicar(col, id, body);
      },
      async update(part) { const m = await cargar(col); return this.set(Object.assign({}, m.get(id) || {}, part)); },
      async delete() { const { error } = await sb.from('docs').delete().eq('path', path); if (error) throw mapErr(error); aplicar(col, id, null); },
      onSnapshot(cb, errcb) {
        const fn = () => cb(snapDoc(id, (cache[col] || new Map()).get(id)));
        (subs[col] = subs[col] || new Set()).add(fn);
        cargar(col).then(fn, e => errcb && errcb(mapErr(e)));
        return () => subs[col].delete(fn);
      }
    };
  }
  function colRef(col) {
    return {
      doc(id) { return docRef(col + '/' + (id || newDocId())); },
      async add(body) { const id = newDocId(); await docRef(col + '/' + id).set(body); return { id }; },
      onSnapshot(cb, errcb) {
        const fn = () => cb({ docs: [...(cache[col] || new Map()).entries()].map(([id, d]) => ({ id, data: () => d })), metadata: { fromCache: false } });
        (subs[col] = subs[col] || new Set()).add(fn);
        cargar(col).then(fn, e => errcb && errcb(mapErr(e)));
        return () => subs[col].delete(fn);
      }
    };
  }
  const DB = { collection: colRef, doc: docRef };

  /* ---------- usuario ---------- */
  const USER = {
    async me() {
      const { data: r } = await sb.from('docs').select('data').eq('path', 'roles/' + session.user.id).maybeSingle();
      const admin = !!(r && r.data && r.data.rol === 'admin' && r.data.estado !== 'inactivo');
      return { id: session.user.id, isOwner: !!perfil.is_owner, canEdit: admin, name: perfil.nombre || session.user.email };
    },
    async profiles(ids) {
      const { data } = await sb.from('perfiles').select('user_id,nombre,correo').in('user_id', ids);
      const o = {}; (data || []).forEach(p => o[p.user_id] = { name: p.nombre, email: p.correo }); return o;
    },
    async search(q) {
      if (!q) return [];
      const t = q.replace(/[%,()]/g, ' ');
      const { data } = await sb.from('perfiles').select('user_id,nombre,correo').or(`nombre.ilike.%${t}%,correo.ilike.%${t}%`).limit(8);
      return (data || []).map(p => ({ id: p.user_id, name: p.nombre, email: p.correo, isMe: p.user_id === session.user.id }));
    }
  };

  /* ---------- fotos ---------- */
  const ASSETS = {
    async upload(blob, opts) {
      const id = hex32();
      const { error } = await sb.storage.from(BUCKET).upload(id, blob, { contentType: (opts && opts.type) || blob.type || 'image/jpeg', upsert: false });
      if (error) throw Object.assign(new Error(error.message), { code: 'quota_or_state' });
      return { id };
    },
    async delete(id) { await sb.storage.from(BUCKET).remove([id]); }
  };

  /* ---------- descargas ---------- */
  const DL = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data]);
      const url = URL.createObjectURL(blob); const a = document.createElement('a');
      a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000); return true;
    }
  };

  const ready = (async () => { await asegurarSesion(); canal(); })();
  window.claude = {
    use: async name => { await ready; return ({ db: DB, user: USER, assets: ASSETS, downloads: DL, desktop: null })[name] || null; }
  };
})();
