(function (global) {
  'use strict';

  const LH = (global.LH = global.LH || {});
  const TABLE_NAME = 'life_helper_state';

  let meta = null;
  let status = {
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    mode: 'local_only', // local_only | auth_required | syncing | synced | offline_pending | error
    hasPendingChanges: false,
    lastSyncedAt: null,
    email: null,
    errorMessage: ''
  };
  let inFlight = false;
  let rerunQueued = false;
  let pushTimer = null;
  const listeners = [];

  function isConfigured(cfg) {
    const c = cfg || (meta && meta.config) || {};
    return Boolean(LH.logic.sanitizeSupabaseUrl(c.supabaseUrl) && String(c.supabaseAnonKey || '').trim());
  }

  function computeMode(m, online) {
    if (!isConfigured(m.config)) return 'local_only';
    if (!m.session) return 'auth_required';
    if (!online) return m.hasPendingChanges ? 'offline_pending' : 'synced';
    return m.hasPendingChanges ? 'offline_pending' : 'synced';
  }

  function emit(overrideMode, errorMessage) {
    const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
    status = {
      isOnline: online,
      mode: overrideMode || computeMode(meta, online),
      hasPendingChanges: Boolean(meta.hasPendingChanges),
      lastSyncedAt: meta.lastSyncedAt || null,
      email: (meta.session && meta.session.email) || null,
      errorMessage: errorMessage || ''
    };
    listeners.forEach(function (fn) {
      try { fn(status); } catch (e) {}
    });
  }

  function buildHeaders(config, token) {
    const h = {
      apikey: String(config.supabaseAnonKey || '').trim(),
      'Content-Type': 'application/json'
    };
    if (token) h.Authorization = 'Bearer ' + token;
    return h;
  }

  function parseAuthSession(json, fallbackEmail) {
    if (!json || !json.access_token || !json.refresh_token || !json.user || !json.user.id) {
      throw new Error((json && (json.error_description || json.msg || json.message)) || '登录失败');
    }
    const nowSec = Math.floor(Date.now() / 1000);
    return {
      accessToken: json.access_token,
      refreshToken: json.refresh_token,
      expiresAt: typeof json.expires_at === 'number' ? json.expires_at : nowSec + (json.expires_in || 3600),
      userId: json.user.id,
      email: json.user.email || fallbackEmail
    };
  }

  async function refreshSessionIfNeeded(config, session) {
    const nowSec = Math.floor(Date.now() / 1000);
    if (session.expiresAt - nowSec > 60) return session;
    const base = LH.logic.sanitizeSupabaseUrl(config.supabaseUrl);
    const res = await fetch(base + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: buildHeaders(config),
      body: JSON.stringify({ refresh_token: session.refreshToken })
    });
    const json = await res.json();
    if (!res.ok) throw new Error((json && (json.error_description || json.msg)) || '登录已过期，请重新登录');
    return parseAuthSession(json, session.email);
  }

  async function pullRemote(config, session) {
    const base = LH.logic.sanitizeSupabaseUrl(config.supabaseUrl);
    const url =
      base +
      '/rest/v1/' +
      TABLE_NAME +
      '?user_id=eq.' +
      encodeURIComponent(session.userId) +
      '&select=user_id,payload,updated_at';
    const res = await fetch(url, {
      method: 'GET',
      headers: buildHeaders(config, session.accessToken)
    });
    if (!res.ok) throw new Error('拉取云端数据失败 (' + res.status + ')');
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0 || !rows[0].payload) return null;
    return LH.storage.normalizeData(rows[0].payload);
  }

  async function pushRemote(config, session, data) {
    const base = LH.logic.sanitizeSupabaseUrl(config.supabaseUrl);
    const url = base + '/rest/v1/' + TABLE_NAME + '?on_conflict=user_id';
    const headers = Object.assign({}, buildHeaders(config, session.accessToken), {
      Prefer: 'resolution=merge-duplicates'
    });
    const res = await fetch(url, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({
        user_id: session.userId,
        payload: data,
        updated_at: data.updatedAt || new Date().toISOString()
      })
    });
    if (!res.ok) throw new Error('上传云端数据失败 (' + res.status + ')');
  }

  async function syncNow(getLocalData, applyMergedData) {
    if (!meta) meta = LH.storage.loadSyncMeta();
    if (!isConfigured(meta.config) || !meta.session) {
      emit();
      return;
    }
    if (!navigator.onLine) {
      emit();
      return;
    }
    if (inFlight) {
      rerunQueued = true;
      return;
    }

    inFlight = true;
    emit('syncing');

    try {
      const validSession = await refreshSessionIfNeeded(meta.config, meta.session);
      const localData = getLocalData();
      const remoteData = await pullRemote(meta.config, validSession);

      let finalData = localData;
      let shouldPush = meta.hasPendingChanges || remoteData === null;

      if (remoteData) {
        finalData = LH.logic.mergeAppData(localData, remoteData);
        if (finalData.updatedAt !== remoteData.updatedAt) {
          shouldPush = true;
        }
      }

      if (shouldPush) {
        await pushRemote(meta.config, validSession, finalData);
      }

      applyMergedData(finalData);
      meta = {
        config: meta.config,
        session: validSession,
        hasPendingChanges: false,
        lastSyncedAt: new Date().toISOString()
      };
      LH.storage.saveSyncMeta(meta);
      emit('synced');
    } catch (err) {
      emit('error', (err && err.message) || '同步失败');
    } finally {
      inFlight = false;
      if (rerunQueued) {
        rerunQueued = false;
        syncNow(getLocalData, applyMergedData);
      }
    }
  }

  LH.sync = {
    init: function (getLocalData, applyMergedData) {
      meta = LH.storage.loadSyncMeta();
      emit();

      global.addEventListener('online', function () {
        emit();
        if (isConfigured(meta.config) && meta.session) {
          syncNow(getLocalData, applyMergedData);
        }
      });

      global.addEventListener('offline', function () {
        emit();
      });

      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible' && navigator.onLine && isConfigured(meta.config) && meta.session) {
          syncNow(getLocalData, applyMergedData);
        }
      });

      if (navigator.onLine && isConfigured(meta.config) && meta.session) {
        syncNow(getLocalData, applyMergedData);
      }
    },
    getMeta: function () {
      if (!meta) meta = LH.storage.loadSyncMeta();
      return meta;
    },
    getStatus: function () {
      return status;
    },
    onStatusChange: function (fn) {
      listeners.push(fn);
      fn(status);
    },
    saveConfig: function (config) {
      if (!meta) meta = LH.storage.loadSyncMeta();
      meta = Object.assign({}, meta, {
        config: {
          supabaseUrl: LH.logic.sanitizeSupabaseUrl(config.supabaseUrl),
          supabaseAnonKey: String(config.supabaseAnonKey || '').trim()
        }
      });
      LH.storage.saveSyncMeta(meta);
      emit();
    },
    signIn: async function (email, password, getLocalData, applyMergedData) {
      if (!meta) meta = LH.storage.loadSyncMeta();
      const base = LH.logic.sanitizeSupabaseUrl(meta.config.supabaseUrl);
      const key = String(meta.config.supabaseAnonKey || '').trim();
      if (!base || !key) throw new Error('请先填写并保存 Supabase URL 和 Key');

      const res = await fetch(base + '/auth/v1/token?grant_type=password', {
        method: 'POST',
        headers: buildHeaders(meta.config),
        body: JSON.stringify({ email: String(email || '').trim(), password: password })
      });
      const json = await res.json();
      if (!res.ok) throw new Error((json && (json.error_description || json.msg || json.message)) || '登录失败');
      const session = parseAuthSession(json, String(email || '').trim());

      meta = Object.assign({}, meta, { session: session });
      LH.storage.saveSyncMeta(meta);
      emit();
      await syncNow(getLocalData, applyMergedData);
    },
    signOut: function () {
      if (!meta) meta = LH.storage.loadSyncMeta();
      meta = Object.assign({}, meta, { session: null, hasPendingChanges: false });
      LH.storage.saveSyncMeta(meta);
      emit();
    },
    markLocalChange: function (getLocalData, applyMergedData) {
      if (!meta) meta = LH.storage.loadSyncMeta();
      if (!isConfigured(meta.config) || !meta.session) return;
      meta = Object.assign({}, meta, { hasPendingChanges: true });
      LH.storage.saveSyncMeta(meta);
      emit();

      if (navigator.onLine) {
        if (pushTimer) clearTimeout(pushTimer);
        pushTimer = setTimeout(function () {
          syncNow(getLocalData, applyMergedData);
        }, 1200);
      }
    },
    callEdgeFunction: async function (functionName, payload) {
      if (!meta) meta = LH.storage.loadSyncMeta();
      if (!isConfigured(meta.config) || !meta.session) {
        throw new Error('请先点右上角登录你的云端账号，再操作智能开关');
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        throw new Error('当前处于离线状态，联网后才能控制 Wi-Fi 开关');
      }

      const validSession = await refreshSessionIfNeeded(meta.config, meta.session);
      if (validSession !== meta.session) {
        meta = Object.assign({}, meta, { session: validSession });
        LH.storage.saveSyncMeta(meta);
        emit();
      }

      const base = LH.logic.sanitizeSupabaseUrl(meta.config.supabaseUrl);
      const fnName = String(functionName || 'tuya-switch').trim() || 'tuya-switch';
      const url = base + '/functions/v1/' + encodeURIComponent(fnName);

      const res = await fetch(url, {
        method: 'POST',
        headers: buildHeaders(meta.config, validSession.accessToken),
        body: JSON.stringify(payload || {})
      });

      const text = await res.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch (e) {
        json = null;
      }

      if (!res.ok || (json && json.ok === false)) {
        throw new Error((json && (json.error || json.message || json.msg)) || ('云端函数调用失败 (' + res.status + ')'));
      }
      return json || { ok: true };
    },
    syncNow: syncNow
  };
})(window);
