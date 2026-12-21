/* PennyWise v4 — MySQL REST API Email Auth & Cross-Device Sync Client */
(function (global) {
  'use strict';

  const API_CONFIG_KEY = 'pennywise_mysql_api_config_v1';
  const SESSION_KEY = 'pennywise_mysql_session_v1';
  const PENDING_QUEUE_KEY = 'pennywise_sync_queue_v1';
  const LAST_SYNC_KEY = 'pennywise_last_sync_v1';
  const POLL_INTERVAL_MS = 30000;

  let currentUser = null;
  let authToken = '';
  let syncInFlight = false;
  let pollTimer = null;

  let listeners = {
    onAuthChange: () => {},
    onSyncStatus: () => {},
    onRemoteData: () => {},
  };

  function getConfig() {
    const fileCfg = (global.PW && global.PW.cloudConfig) || {};
    let stored = {};
    try {
      const raw = global.localStorage.getItem(API_CONFIG_KEY);
      if (raw) stored = JSON.parse(raw) || {};
    } catch {
      stored = {};
    }
    return {
      apiUrl: String(stored.apiUrl || fileCfg.apiUrl || '').trim().replace(/\/+$/, ''),
    };
  }

  function saveConfig(apiUrl) {
    const cleanUrl = String(apiUrl || '').trim().replace(/\/+$/, '');
    try {
      if (!cleanUrl) global.localStorage.removeItem(API_CONFIG_KEY);
      else global.localStorage.setItem(API_CONFIG_KEY, JSON.stringify({ apiUrl: cleanUrl }));
    } catch {
      // ignore
    }
    return initClient();
  }

  function isConfigured() {
    const cfg = getConfig();
    return Boolean(cfg.apiUrl && /^https?:\/\//i.test(cfg.apiUrl));
  }

  function loadSession() {
    try {
      const raw = global.localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.token && parsed.user && parsed.user.email) return parsed;
      return null;
    } catch {
      return null;
    }
  }

  function saveSession(token, user) {
    authToken = token || '';
    currentUser = user || null;
    try {
      if (authToken && currentUser) {
        global.localStorage.setItem(SESSION_KEY, JSON.stringify({ token: authToken, user: currentUser }));
      } else {
        global.localStorage.removeItem(SESSION_KEY);
      }
    } catch {
      // ignore
    }
  }

  function getLastSyncAt() {
    try { return global.localStorage.getItem(LAST_SYNC_KEY) || null; } catch { return null; }
  }

  function setLastSyncAt(iso) {
    try { if (iso) global.localStorage.setItem(LAST_SYNC_KEY, iso); } catch { /* ignore */ }
  }

  function loadQueue() {
    try {
      const raw = global.localStorage.getItem(PENDING_QUEUE_KEY);
      const q = raw ? JSON.parse(raw) : {};
      return {
        dirty: Boolean(q.dirty),
        deletedLoans: Array.isArray(q.deletedLoans) ? q.deletedLoans : [],
        deletedPayments: Array.isArray(q.deletedPayments) ? q.deletedPayments : [],
        deletedReminders: Array.isArray(q.deletedReminders) ? q.deletedReminders : [],
      };
    } catch {
      return { dirty: false, deletedLoans: [], deletedPayments: [], deletedReminders: [] };
    }
  }

  function saveQueue(q) {
    try { global.localStorage.setItem(PENDING_QUEUE_KEY, JSON.stringify(q)); } catch { /* ignore */ }
  }

  function markDirty(deleteInfo) {
    const q = loadQueue();
    q.dirty = true;
    if (deleteInfo && deleteInfo.type === 'loan' && deleteInfo.id && !q.deletedLoans.includes(deleteInfo.id)) {
      q.deletedLoans.push(deleteInfo.id);
    }
    if (deleteInfo && deleteInfo.type === 'payment' && deleteInfo.id && !q.deletedPayments.includes(deleteInfo.id)) {
      q.deletedPayments.push(deleteInfo.id);
    }
    if (deleteInfo && deleteInfo.type === 'reminder' && deleteInfo.id && !q.deletedReminders.includes(deleteInfo.id)) {
      q.deletedReminders.push(deleteInfo.id);
    }
    saveQueue(q);
  }

  function emitStatus(status, message) {
    listeners.onSyncStatus({ status, message: message || '', lastSyncAt: getLastSyncAt(), user: currentUser });
  }

  function setListeners(cbs) {
    listeners = { ...listeners, ...(cbs || {}) };
  }

  function startPolling() {
    stopPolling();
    pollTimer = global.setInterval(() => {
      if (currentUser && authToken && navigator.onLine && !document.hidden) {
        listeners.onRemoteData();
      }
    }, POLL_INTERVAL_MS);
  }

  function stopPolling() {
    if (pollTimer) {
      global.clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  async function apiFetch(endpoint, options) {
    const cfg = getConfig();
    if (!cfg.apiUrl) throw new Error('MySQL API Server URL is not configured.');
    const headers = { 'Content-Type': 'application/json', ...((options && options.headers) || {}) };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    const res = await fetch(`${cfg.apiUrl}${endpoint}`, {
      ...options,
      headers,
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(payload.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return payload;
  }

  async function testConnection() {
    if (!isConfigured()) return { ok: false, error: 'Enter a valid server URL first.' };
    try {
      const res = await apiFetch('/api/health', { method: 'GET' });
      return { ok: Boolean(res.ok), database: res.database || 'mysql' };
    } catch (err) {
      return { ok: false, error: err.message || 'Server unreachable' };
    }
  }

  async function initClient() {
    if (!isConfigured()) {
      stopPolling();
      emitStatus('unconfigured', 'Local mode');
      return { ready: false, reason: 'unconfigured' };
    }

    const session = loadSession();
    if (session) {
      authToken = session.token;
      currentUser = session.user;
      startPolling();
      emitStatus(navigator.onLine ? 'synced' : 'offline', currentUser.email);
      // Verify session quietly in background if online
      if (navigator.onLine) {
        apiFetch('/api/auth/me', { method: 'GET' })
          .then((res) => {
            if (res && res.user) {
              saveSession(authToken, res.user);
              emitStatus('synced', res.user.email);
            }
          })
          .catch((err) => {
            if (err && err.status === 401) {
              saveSession('', null);
              stopPolling();
              listeners.onAuthChange(null);
              emitStatus('signed-out', 'Session expired');
            }
          });
      }
      return { ready: true, user: currentUser };
    }

    stopPolling();
    emitStatus('signed-out', 'Sign in to sync');
    return { ready: true, user: null };
  }

  async function signUp(email, password, name) {
    if (!isConfigured()) return { error: { message: 'Set your MySQL API Server URL in Settings → Account & MySQL Sync first.' } };
    try {
      const res = await apiFetch('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify({ email, password, name: name || '' }),
      });
      saveSession(res.token, res.user);
      startPolling();
      listeners.onAuthChange(res.user);
      emitStatus('synced', res.user.email);
      return { data: { session: true, user: res.user }, error: null };
    } catch (err) {
      return { data: null, error: { message: err.message } };
    }
  }

  async function signIn(email, password) {
    if (!isConfigured()) return { error: { message: 'Set your MySQL API Server URL in Settings → Account & MySQL Sync first.' } };
    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      saveSession(res.token, res.user);
      startPolling();
      listeners.onAuthChange(res.user);
      emitStatus('synced', res.user.email);
      return { data: { session: true, user: res.user }, error: null };
    } catch (err) {
      return { data: null, error: { message: err.message } };
    }
  }

  async function sendPasswordReset() {
    return {
      error: {
        message: 'Self-hosted MySQL password reset emails require SMTP setup on your server. Change your password while signed in, or update it in MySQL.',
      },
    };
  }

  async function signOut() {
    stopPolling();
    saveSession('', null);
    listeners.onAuthChange(null);
    emitStatus('signed-out', 'Signed out');
    return { error: null };
  }

  function mergeRecordsById(localArr, remoteRows, deletedIds) {
    const deletedSet = new Set(deletedIds || []);
    const remoteDeleted = new Set();
    const merged = new Map();

    (remoteRows || []).forEach((row) => {
      if (row.deleted) {
        remoteDeleted.add(row.id);
        return;
      }
      if (row.data && row.id) {
        merged.set(row.id, { ...row.data, id: row.id, updatedAt: row.updated_at || row.data.updatedAt });
      }
    });

    (localArr || []).forEach((item) => {
      if (!item || !item.id || deletedSet.has(item.id) || remoteDeleted.has(item.id)) return;
      const existing = merged.get(item.id);
      if (!existing) merged.set(item.id, item);
      else {
        const localTime = Date.parse(item.updatedAt || item.createdAt || 0) || 0;
        const remoteTime = Date.parse(existing.updatedAt || existing.createdAt || 0) || 0;
        if (localTime > remoteTime) merged.set(item.id, item);
      }
    });

    return Array.from(merged.values());
  }

  function sanitizeSettingsForCloud(settings) {
    if (!settings || typeof settings !== 'object') return {};
    const copy = { ...settings };
    delete copy.security; // Never send local device PIN hash to server
    return copy;
  }

  async function syncAll(localData, localSettings) {
    if (!isConfigured() || !authToken || !currentUser) return { ok: false, reason: 'not-signed-in' };
    if (!navigator.onLine) {
      emitStatus('offline', 'Saved locally (offline)');
      return { ok: false, reason: 'offline' };
    }
    if (syncInFlight) return { ok: false, reason: 'busy' };

    syncInFlight = true;
    emitStatus('syncing', 'Syncing…');

    try {
      const q = loadQueue();
      const res = await apiFetch('/api/sync', {
        method: 'POST',
        body: JSON.stringify({
          dirty: q.dirty,
          deletedLoans: q.deletedLoans,
          deletedPayments: q.deletedPayments,
          deletedReminders: q.deletedReminders,
          loans: localData.loans || [],
          payments: localData.payments || [],
          reminders: localData.reminders || [],
          settings: sanitizeSettingsForCloud(localSettings),
        }),
      });

      saveQueue({ dirty: false, deletedLoans: [], deletedPayments: [], deletedReminders: [] });
      const syncedAt = res.syncedAt || new Date().toISOString();
      setLastSyncAt(syncedAt);
      emitStatus('synced', `Synced · ${currentUser.email}`);

      return {
        ok: true,
        data: {
          loans: Array.isArray(res.loans) ? res.loans : localData.loans,
          payments: Array.isArray(res.payments) ? res.payments : localData.payments,
          reminders: Array.isArray(res.reminders) ? res.reminders : localData.reminders,
        },
        settings: res.settings ? { ...localSettings, ...res.settings, security: localSettings.security } : localSettings,
        lastSyncAt: syncedAt,
      };
    } catch (err) {
      if (err && err.status === 401) {
        saveSession('', null);
        stopPolling();
        emitStatus('signed-out', 'Session expired');
      } else {
        emitStatus('error', err.message || 'Sync failed');
      }
      return { ok: false, reason: 'error', error: err.message };
    } finally {
      syncInFlight = false;
    }
  }

  global.PW = global.PW || {};
  global.PW.sync = {
    getConfig,
    saveConfig,
    isConfigured,
    testConnection,
    getCurrentUser: () => currentUser,
    getLastSyncAt,
    markDirty,
    loadQueue,
    setListeners,
    initClient,
    signUp,
    signIn,
    sendPasswordReset,
    signOut,
    syncAll,
    mergeRecordsById,
  };
})(window);
