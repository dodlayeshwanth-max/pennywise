/* PennyWise v3 — Supabase Email Auth & Real-Time Cross-Device Sync Engine */
(function (global) {
  'use strict';

  const CLOUD_CONFIG_KEY = 'pennywise_cloud_config_v1';
  const PENDING_QUEUE_KEY = 'pennywise_sync_queue_v1';
  const LAST_SYNC_KEY = 'pennywise_last_sync_v1';

  let client = null;
  let currentUser = null;
  let realtimeChannel = null;
  let syncInFlight = false;
  let listeners = {
    onAuthChange: () => {},
    onSyncStatus: () => {},
    onRemoteData: () => {},
  };

  function getConfig() {
    const fileCfg = (global.PW && global.PW.cloudConfig) || {};
    let stored = {};
    try {
      const raw = global.localStorage.getItem(CLOUD_CONFIG_KEY);
      if (raw) stored = JSON.parse(raw) || {};
    } catch {
      stored = {};
    }
    return {
      url: String(stored.url || fileCfg.url || '').trim().replace(/\/+$/, ''),
      anonKey: String(stored.anonKey || fileCfg.anonKey || '').trim(),
    };
  }

  function saveConfig(url, anonKey) {
    const cleanUrl = String(url || '').trim().replace(/\/+$/, '');
    const cleanKey = String(anonKey || '').trim();
    try {
      if (!cleanUrl && !cleanKey) {
        global.localStorage.removeItem(CLOUD_CONFIG_KEY);
      } else {
        global.localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify({ url: cleanUrl, anonKey: cleanKey }));
      }
    } catch {
      // ignore
    }
    teardown();
    return initClient();
  }

  function isConfigured() {
    const cfg = getConfig();
    return Boolean(cfg.url && cfg.anonKey && /^https?:\/\//i.test(cfg.url));
  }

  function isLibraryLoaded() {
    return Boolean(global.supabase && typeof global.supabase.createClient === 'function');
  }

  function getLastSyncAt() {
    try {
      return global.localStorage.getItem(LAST_SYNC_KEY) || null;
    } catch {
      return null;
    }
  }

  function setLastSyncAt(iso) {
    try {
      if (iso) global.localStorage.setItem(LAST_SYNC_KEY, iso);
    } catch {
      // ignore
    }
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
    try {
      global.localStorage.setItem(PENDING_QUEUE_KEY, JSON.stringify(q));
    } catch {
      // ignore
    }
  }

  function markDirty(deleteInfo) {
    const q = loadQueue();
    q.dirty = true;
    if (deleteInfo && deleteInfo.type === 'loan' && deleteInfo.id) {
      if (!q.deletedLoans.includes(deleteInfo.id)) q.deletedLoans.push(deleteInfo.id);
    }
    if (deleteInfo && deleteInfo.type === 'payment' && deleteInfo.id) {
      if (!q.deletedPayments.includes(deleteInfo.id)) q.deletedPayments.push(deleteInfo.id);
    }
    if (deleteInfo && deleteInfo.type === 'reminder' && deleteInfo.id) {
      if (!q.deletedReminders.includes(deleteInfo.id)) q.deletedReminders.push(deleteInfo.id);
    }
    saveQueue(q);
  }

  function emitStatus(status, message) {
    listeners.onSyncStatus({ status, message: message || '', lastSyncAt: getLastSyncAt(), user: currentUser });
  }

  function teardown() {
    if (realtimeChannel && client) {
      try { client.removeChannel(realtimeChannel); } catch { /* ignore */ }
    }
    realtimeChannel = null;
    client = null;
    currentUser = null;
  }

  function setListeners(cbs) {
    listeners = { ...listeners, ...(cbs || {}) };
  }

  async function initClient() {
    if (!isConfigured()) {
      emitStatus('unconfigured', 'Local mode');
      return { ready: false, reason: 'unconfigured' };
    }
    if (!isLibraryLoaded()) {
      emitStatus('offline', navigator.onLine ? 'Cloud library unavailable' : 'Offline');
      return { ready: false, reason: 'library' };
    }
    if (client) return { ready: true, user: currentUser };

    const cfg = getConfig();
    try {
      client = global.supabase.createClient(cfg.url, cfg.anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      });

      const { data: sessionData } = await client.auth.getSession();
      currentUser = sessionData && sessionData.session ? sessionData.session.user : null;

      client.auth.onAuthStateChange((_event, session) => {
        const nextUser = session ? session.user : null;
        const changed = (currentUser && currentUser.id) !== (nextUser && nextUser.id);
        currentUser = nextUser;
        if (currentUser) {
          subscribeRealtime();
          if (changed) listeners.onAuthChange(currentUser);
          emitStatus(navigator.onLine ? 'synced' : 'offline', currentUser.email);
        } else {
          if (realtimeChannel && client) {
            try { client.removeChannel(realtimeChannel); } catch { /* ignore */ }
            realtimeChannel = null;
          }
          if (changed) listeners.onAuthChange(null);
          emitStatus('signed-out', 'Sign in to sync');
        }
      });

      if (currentUser) {
        subscribeRealtime();
        emitStatus(navigator.onLine ? 'synced' : 'offline', currentUser.email);
      } else {
        emitStatus('signed-out', 'Sign in to sync');
      }

      return { ready: true, user: currentUser };
    } catch (err) {
      console.error('PennyWise sync init error:', err);
      client = null;
      emitStatus('error', err.message || 'Connection error');
      return { ready: false, reason: 'error', error: err.message };
    }
  }

  function subscribeRealtime() {
    if (!client || !currentUser || realtimeChannel) return;
    let debounceTimer = null;
    const schedulePull = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (typeof listeners.onRemoteData === 'function') listeners.onRemoteData();
      }, 450);
    };

    try {
      realtimeChannel = client
        .channel(`pw-sync-${currentUser.id}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'pw_loans', filter: `user_id=eq.${currentUser.id}` }, schedulePull)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'pw_payments', filter: `user_id=eq.${currentUser.id}` }, schedulePull)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'pw_reminders', filter: `user_id=eq.${currentUser.id}` }, schedulePull)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'pw_settings', filter: `user_id=eq.${currentUser.id}` }, schedulePull)
        .subscribe();
    } catch (err) {
      console.warn('Realtime subscription warning:', err);
    }
  }

  // --- Auth Actions ---

  async function signUp(email, password) {
    const res = await initClient();
    if (!res.ready) return { error: { message: 'Configure your Supabase URL and Anon Key in Settings first.' } };
    return client.auth.signUp({
      email: String(email || '').trim(),
      password: String(password || ''),
    });
  }

  async function signIn(email, password) {
    const res = await initClient();
    if (!res.ready) return { error: { message: 'Configure your Supabase URL and Anon Key in Settings first.' } };
    return client.auth.signInWithPassword({
      email: String(email || '').trim(),
      password: String(password || ''),
    });
  }

  async function sendPasswordReset(email) {
    const res = await initClient();
    if (!res.ready) return { error: { message: 'Configure your Supabase URL and Anon Key in Settings first.' } };
    return client.auth.resetPasswordForEmail(String(email || '').trim(), {
      redirectTo: global.location.href.split('#')[0],
    });
  }

  async function signOut() {
    if (!client) return { error: null };
    const result = await client.auth.signOut();
    currentUser = null;
    if (realtimeChannel) {
      try { client.removeChannel(realtimeChannel); } catch { /* ignore */ }
      realtimeChannel = null;
    }
    emitStatus('signed-out', 'Signed out');
    return result;
  }

  // --- Sync Merge & Push/Pull ---

  function mergeRecordsById(localArr, remoteRows, deletedIds) {
    const deletedSet = new Set(deletedIds || []);
    const merged = new Map();

    // Seed with remote non-deleted records (keep newest updated_at)
    const remoteDeleted = new Set();
    (remoteRows || []).forEach((row) => {
      if (row.deleted) {
        remoteDeleted.add(row.id);
        return;
      }
      if (row.data && row.id) {
        merged.set(row.id, { ...row.data, id: row.id, updatedAt: row.updated_at || row.data.updatedAt });
      }
    });

    // Apply local records if newer or absent remotely (and not deleted locally/remotely)
    (localArr || []).forEach((item) => {
      if (!item || !item.id || deletedSet.has(item.id) || remoteDeleted.has(item.id)) return;
      const existing = merged.get(item.id);
      if (!existing) {
        merged.set(item.id, item);
      } else {
        const localTime = Date.parse(item.updatedAt || item.createdAt || 0) || 0;
        const remoteTime = Date.parse(existing.updatedAt || existing.createdAt || 0) || 0;
        if (localTime > remoteTime) {
          merged.set(item.id, item);
        }
      }
    });

    return Array.from(merged.values());
  }

  function sanitizeSettingsForCloud(settings) {
    if (!settings || typeof settings !== 'object') return {};
    const copy = { ...settings };
    // Never store device PIN hash/salt in cloud
    delete copy.security;
    return copy;
  }

  async function syncAll(localData, localSettings) {
    if (!client || !currentUser) return { ok: false, reason: 'not-signed-in' };
    if (!navigator.onLine) {
      emitStatus('offline', 'Saved locally (offline)');
      return { ok: false, reason: 'offline' };
    }
    if (syncInFlight) return { ok: false, reason: 'busy' };

    syncInFlight = true;
    emitStatus('syncing', 'Syncing…');

    try {
      const userId = currentUser.id;
      const q = loadQueue();

      // 1. Replay tombstones (soft deletes) queued locally
      const nowIso = new Date().toISOString();
      if (q.deletedLoans.length > 0) {
        await client.from('pw_loans').upsert(
          q.deletedLoans.map((id) => ({ id, user_id: userId, data: {}, updated_at: nowIso, deleted: true })),
          { onConflict: 'user_id,id' }
        );
      }
      if (q.deletedPayments.length > 0) {
        await client.from('pw_payments').upsert(
          q.deletedPayments.map((id) => ({ id, user_id: userId, loan_id: '', data: {}, updated_at: nowIso, deleted: true })),
          { onConflict: 'user_id,id' }
        );
      }
      if (q.deletedReminders.length > 0) {
        await client.from('pw_reminders').upsert(
          q.deletedReminders.map((id) => ({ id, user_id: userId, loan_id: '', data: {}, updated_at: nowIso, deleted: true })),
          { onConflict: 'user_id,id' }
        );
      }

      // 2. Pull remote snapshots
      const [loansRes, paymentsRes, remindersRes, settingsRes] = await Promise.all([
        client.from('pw_loans').select('id,data,updated_at,deleted').eq('user_id', userId),
        client.from('pw_payments').select('id,loan_id,data,updated_at,deleted').eq('user_id', userId),
        client.from('pw_reminders').select('id,loan_id,data,updated_at,deleted').eq('user_id', userId),
        client.from('pw_settings').select('data,updated_at').eq('user_id', userId).maybeSingle(),
      ]);

      if (loansRes.error) throw loansRes.error;
      if (paymentsRes.error) throw paymentsRes.error;
      if (remindersRes.error) throw remindersRes.error;
      if (settingsRes.error) throw settingsRes.error;

      // 3. Merge local + remote (last-write-wins by updatedAt)
      const mergedLoans = mergeRecordsById(localData.loans, loansRes.data, q.deletedLoans);
      const mergedPayments = mergeRecordsById(localData.payments, paymentsRes.data, q.deletedPayments);
      const mergedReminders = mergeRecordsById(localData.reminders, remindersRes.data, q.deletedReminders);

      // Merge settings (keep device security PIN strictly local!)
      let mergedSettings = { ...localSettings };
      if (settingsRes.data && settingsRes.data.data && !q.dirty) {
        mergedSettings = { ...localSettings, ...settingsRes.data.data, security: localSettings.security };
      }

      // 4. Upsert merged records back to Supabase (only when local has additions/dirty state)
      const pushOps = [];
      if (mergedLoans.length > 0 && (q.dirty || (loansRes.data || []).length === 0)) {
        pushOps.push(
          client.from('pw_loans').upsert(
            mergedLoans.map((l) => ({
              id: l.id,
              user_id: userId,
              data: l,
              updated_at: l.updatedAt || nowIso,
              deleted: false,
            })),
            { onConflict: 'user_id,id' }
          )
        );
      }
      if (mergedPayments.length > 0 && (q.dirty || (paymentsRes.data || []).length === 0)) {
        pushOps.push(
          client.from('pw_payments').upsert(
            mergedPayments.map((p) => ({
              id: p.id,
              user_id: userId,
              loan_id: p.loanId,
              data: p,
              updated_at: p.updatedAt || nowIso,
              deleted: false,
            })),
            { onConflict: 'user_id,id' }
          )
        );
      }
      if (mergedReminders.length > 0 && (q.dirty || (remindersRes.data || []).length === 0)) {
        pushOps.push(
          client.from('pw_reminders').upsert(
            mergedReminders.map((r) => ({
              id: r.id,
              user_id: userId,
              loan_id: r.loanId,
              data: r,
              updated_at: r.updatedAt || nowIso,
              deleted: false,
            })),
            { onConflict: 'user_id,id' }
          )
        );
      }
      if (q.dirty || !settingsRes.data) {
        pushOps.push(
          client.from('pw_settings').upsert(
            { user_id: userId, data: sanitizeSettingsForCloud(mergedSettings), updated_at: nowIso },
            { onConflict: 'user_id' }
          )
        );
      }

      if (pushOps.length > 0) {
        const results = await Promise.all(pushOps);
        const failed = results.find((r) => r && r.error);
        if (failed) throw failed.error;
      }

      // Clear pending queue & update sync timestamp
      saveQueue({ dirty: false, deletedLoans: [], deletedPayments: [], deletedReminders: [] });
      setLastSyncAt(nowIso);
      emitStatus('synced', `Synced · ${currentUser.email}`);

      return {
        ok: true,
        data: { loans: mergedLoans, payments: mergedPayments, reminders: mergedReminders },
        settings: mergedSettings,
        lastSyncAt: nowIso,
      };
    } catch (err) {
      console.error('PennyWise sync error:', err);
      emitStatus('error', err.message || 'Sync failed');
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
    isLibraryLoaded,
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
