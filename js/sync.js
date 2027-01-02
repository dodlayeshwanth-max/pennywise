/* PennyWise v4 — Supabase Email Auth & User-Isolated Real-Time Sync Engine */
(function (global) {
  'use strict';

  const LEGACY_PENDING_QUEUE_KEY = 'pennywise_sync_queue_v1';
  const LEGACY_LAST_SYNC_KEY = 'pennywise_last_sync_v1';
  const LEGACY_CLOUD_CONFIG_KEY = 'pennywise_cloud_config_v1';

  let client = null;
  let currentUser = null;
  let realtimeChannel = null;
  let syncInFlight = false;
  let lastPushAt = 0;
  let initPromise = null;
  let authListeners = {
    onAuthChange: () => {},
    onPasswordRecovery: () => {},
    onSyncStatus: () => {},
    onRemoteData: () => {},
  };

  function getAuthRedirectUrl() {
    if (!global.location || !global.location.origin) return undefined;
    // Never redirect to file:// or blob: URLs; use clean origin + pathname
    if (!/^https?:$/i.test(global.location.protocol)) return undefined;
    return `${global.location.origin}${global.location.pathname}`;
  }

  function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
  }

  function waitForSupabaseLibrary(timeoutMs) {
    if (isLibraryLoaded()) return Promise.resolve(true);
    const limit = Number.isFinite(timeoutMs) ? timeoutMs : 3000;
    const start = Date.now();
    return new Promise((resolve) => {
      const tick = () => {
        if (isLibraryLoaded()) { resolve(true); return; }
        if (Date.now() - start >= limit) { resolve(false); return; }
        setTimeout(tick, 80);
      };
      tick();
    });
  }

  function formatAuthError(err) {
    const raw = (err && err.message) ? String(err.message) : String(err || '');
    const lower = raw.toLowerCase();
    if (/unsupported provider|provider is not enabled/i.test(lower)) {
      return 'Google Sign-In is not enabled in Supabase yet. Enable it in Supabase Dashboard → Authentication → Providers → Google, or use Email / Local Mode for now.';
    }
    if (/invalid login credentials/i.test(raw)) {
      return 'Incorrect email or password. If you just created your account, confirm your email first — or tap "Forgot password?" to reset.';
    }
    if (/email not confirmed/i.test(raw)) {
      return 'Please confirm your email address before signing in. Check your inbox/spam or tap "Resend confirmation email" below.';
    }
    if (/rate limit/i.test(lower) || /over_email_send_rate_limit/i.test(lower)) {
      return 'Too many emails sent recently (free tier limit ~2–4/hour). Wait a bit, or disable "Confirm email" / connect Resend SMTP in Supabase Auth settings.';
    }
    if (/only request this after\s+(\d+)\s+second/i.test(raw)) {
      return raw;
    }
    if (/user already registered|already exists/i.test(raw)) {
      return 'An account with this email already exists. Switch to "Sign In" or tap "Forgot password?".';
    }
    if (/failed to fetch|networkerror/i.test(lower)) {
      return 'Network error — check your internet connection and try again.';
    }
    if (/password should be at least/i.test(raw)) {
      return 'Password must be at least 6 characters long.';
    }
    return raw || 'Authentication failed. Please try again.';
  }

  function getConfig() {
    const fileCfg = (global.PW && global.PW.cloudConfig) || {};
    return {
      url: String(fileCfg.url || '').trim().replace(/\/+$/, ''),
      anonKey: String(fileCfg.anonKey || '').trim(),
    };
  }

  function isConfigured() {
    const cfg = getConfig();
    return Boolean(cfg.url && cfg.anonKey && /^https?:\/\//i.test(cfg.url));
  }

  function isLibraryLoaded() {
    return Boolean(global.supabase && typeof global.supabase.createClient === 'function');
  }

  function queueKeyFor(userId) {
    return userId ? `pennywise_u_${userId}_sync_queue` : 'pennywise_guest_sync_queue';
  }

  function lastSyncKeyFor(userId) {
    return userId ? `pennywise_u_${userId}_last_sync` : 'pennywise_guest_last_sync';
  }

  function cleanupLegacySharedKeys() {
    try {
      global.localStorage.removeItem(LEGACY_PENDING_QUEUE_KEY);
      global.localStorage.removeItem(LEGACY_LAST_SYNC_KEY);
      global.localStorage.removeItem(LEGACY_CLOUD_CONFIG_KEY);
    } catch {
      // ignore
    }
  }

  function getLastSyncAt(userIdOverride) {
    const uid = userIdOverride !== undefined ? userIdOverride : (currentUser ? currentUser.id : null);
    if (!uid) return null;
    try {
      return global.localStorage.getItem(lastSyncKeyFor(uid)) || null;
    } catch {
      return null;
    }
  }

  function setLastSyncAt(iso, userId) {
    if (!userId) return;
    try {
      if (iso) global.localStorage.setItem(lastSyncKeyFor(userId), iso);
    } catch {
      // ignore
    }
  }

  function loadQueue(userIdOverride) {
    const uid = userIdOverride !== undefined ? userIdOverride : (currentUser ? currentUser.id : null);
    if (!uid) {
      return { dirty: false, deletedLoans: [], deletedPayments: [], deletedReminders: [] };
    }
    try {
      const raw = global.localStorage.getItem(queueKeyFor(uid));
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

  function saveQueue(q, userIdOverride) {
    const uid = userIdOverride !== undefined ? userIdOverride : (currentUser ? currentUser.id : null);
    if (!uid) return;
    try {
      global.localStorage.setItem(queueKeyFor(uid), JSON.stringify(q));
    } catch {
      // ignore
    }
  }

  function markDirty(deleteInfo, userIdOverride) {
    const uid = userIdOverride !== undefined ? userIdOverride : (currentUser ? currentUser.id : null);
    if (!uid) return;
    const q = loadQueue(uid);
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
    saveQueue(q, uid);
  }

  function emitStatus(status, message) {
    authListeners.onSyncStatus({ status, message: message || '', lastSyncAt: getLastSyncAt(), user: currentUser });
  }

  function removeRealtimeChannel() {
    if (realtimeChannel && client) {
      try { client.removeChannel(realtimeChannel); } catch { /* ignore */ }
    }
    realtimeChannel = null;
  }

  function setListeners(cbs) {
    authListeners = { ...authListeners, ...(cbs || {}) };
  }

  async function initClient() {
    cleanupLegacySharedKeys();
    if (!isConfigured()) {
      emitStatus('unconfigured', 'Local mode');
      return { ready: false, reason: 'unconfigured' };
    }
    if (client) return { ready: true, user: currentUser };
    if (initPromise) return initPromise;

    initPromise = (async () => {
      const loaded = await waitForSupabaseLibrary(3000);
      if (!loaded) {
        emitStatus('offline', navigator.onLine ? 'Cloud library unavailable' : 'Offline');
        initPromise = null;
        return { ready: false, reason: 'library' };
      }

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

        client.auth.onAuthStateChange((event, session) => {
          const nextUser = session ? session.user : null;
          const prevId = currentUser ? currentUser.id : null;
          const nextId = nextUser ? nextUser.id : null;
          const changed = prevId !== nextId;

          if (event === 'PASSWORD_RECOVERY' && nextUser) {
            currentUser = nextUser;
            subscribeRealtime(currentUser.id);
            authListeners.onPasswordRecovery(currentUser);
            return;
          }

          if (changed) {
            removeRealtimeChannel();
          }
          currentUser = nextUser;

          if (event === 'INITIAL_SESSION') {
            if (currentUser) {
              subscribeRealtime(currentUser.id);
              emitStatus(navigator.onLine ? 'synced' : 'offline', currentUser.email);
            } else {
              emitStatus('signed-out', 'Sign in to sync');
            }
            return;
          }

          if (currentUser) {
            subscribeRealtime(currentUser.id);
            if (changed || event === 'SIGNED_IN') authListeners.onAuthChange(currentUser, event);
            emitStatus(navigator.onLine ? 'synced' : 'offline', currentUser.email);
          } else {
            if (changed || event === 'SIGNED_OUT') authListeners.onAuthChange(null, event);
            emitStatus('signed-out', 'Sign in to sync');
          }
        });

        if (currentUser) {
          subscribeRealtime(currentUser.id);
          emitStatus(navigator.onLine ? 'synced' : 'offline', currentUser.email);
        } else {
          emitStatus('signed-out', 'Sign in to sync');
        }

        return { ready: true, user: currentUser };
      } catch (err) {
        console.error('PennyWise sync init error:', err);
        client = null;
        initPromise = null;
        emitStatus('error', err.message || 'Connection error');
        return { ready: false, reason: 'error', error: err.message };
      }
    })();

    return initPromise;
  }

  function subscribeRealtime(expectedUserId) {
    if (!client || !currentUser || currentUser.id !== expectedUserId || realtimeChannel) return;
    let debounceTimer = null;
    const schedulePull = () => {
      // Ignore our own recent write echoes so tabs don't bounce pulls in a loop
      if (Date.now() - lastPushAt < 2500) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        // Guard against stale callbacks after logout / account switch
        if (!currentUser || currentUser.id !== expectedUserId) return;
        if (Date.now() - lastPushAt < 2500) return;
        if (typeof authListeners.onRemoteData === 'function') authListeners.onRemoteData(expectedUserId);
      }, 450);
    };

    try {
      realtimeChannel = client
        .channel(`pw-sync-${expectedUserId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'pw_loans', filter: `user_id=eq.${expectedUserId}` }, schedulePull)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'pw_payments', filter: `user_id=eq.${expectedUserId}` }, schedulePull)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'pw_reminders', filter: `user_id=eq.${expectedUserId}` }, schedulePull)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'pw_settings', filter: `user_id=eq.${expectedUserId}` }, schedulePull)
        .subscribe();
    } catch (err) {
      console.warn('Realtime subscription warning:', err);
    }
  }

  // --- Auth Actions ---

  async function signUp(email, password) {
    const res = await initClient();
    if (!res.ready) return { error: { message: 'Cloud service is currently unavailable. Check your internet connection and try again.' } };
    const redirect = getAuthRedirectUrl();
    const opts = redirect ? { options: { emailRedirectTo: redirect } } : {};
    return client.auth.signUp({
      email: normalizeEmail(email),
      password: String(password || ''),
      ...opts,
    });
  }

  async function signInWithGoogle() {
    const res = await initClient();
    if (!res.ready) return { error: { message: 'Cloud service is currently unavailable. Check your internet connection and try again.' } };
    const redirect = getAuthRedirectUrl();
    return client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        ...(redirect ? { redirectTo: redirect } : {}),
        queryParams: { prompt: 'select_account' },
      },
    });
  }

  async function signIn(email, password) {
    const res = await initClient();
    if (!res.ready) return { error: { message: 'Cloud service is currently unavailable. Check your internet connection and try again.' } };
    return client.auth.signInWithPassword({
      email: normalizeEmail(email),
      password: String(password || ''),
    });
  }

  async function resendConfirmationEmail(email) {
    const res = await initClient();
    if (!res.ready) return { error: { message: 'Cloud service is currently unavailable. Check your internet connection and try again.' } };
    const redirect = getAuthRedirectUrl();
    return client.auth.resend({
      type: 'signup',
      email: normalizeEmail(email),
      ...(redirect ? { options: { emailRedirectTo: redirect } } : {}),
    });
  }

  async function sendPasswordReset(email) {
    const res = await initClient();
    if (!res.ready) return { error: { message: 'Cloud service is currently unavailable. Check your internet connection and try again.' } };
    const redirect = getAuthRedirectUrl();
    return client.auth.resetPasswordForEmail(
      normalizeEmail(email),
      redirect ? { redirectTo: redirect } : undefined
    );
  }

  async function updatePassword(newPassword) {
    const res = await initClient();
    if (!res.ready) return { error: { message: 'Cloud service is currently unavailable. Check your internet connection and try again.' } };
    return client.auth.updateUser({ password: String(newPassword || '') });
  }

  async function signOut() {
    removeRealtimeChannel();
    if (!client) {
      currentUser = null;
      emitStatus('signed-out', 'Signed out');
      return { error: null };
    }
    const result = await client.auth.signOut();
    currentUser = null;
    emitStatus('signed-out', 'Signed out');
    return result;
  }

  // --- Strict Per-User Sync Merge & Push/Pull ---

  function mergeRecordsById(localArr, remoteRows, deletedIds) {
    const deletedSet = new Set(deletedIds || []);
    const merged = new Map();
    const conflicts = [];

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

    (localArr || []).forEach((item) => {
      if (!item || !item.id || deletedSet.has(item.id) || remoteDeleted.has(item.id)) return;
      const existing = merged.get(item.id);
      if (!existing) {
        merged.set(item.id, item);
      } else {
        const localTime = Date.parse(item.updatedAt || item.createdAt || 0) || 0;
        const remoteTime = Date.parse(existing.updatedAt || existing.createdAt || 0) || 0;
        const localVer = Number(item.version) || 1;
        const remoteVer = Number(existing.version) || 1;

        if (localTime === remoteTime && localVer === remoteVer) {
          return;
        }

        // Intelligent field-level merge: preserve non-conflicting changes from both devices
        const winner = localTime > remoteTime ? item : localTime < remoteTime ? existing : (localVer >= remoteVer ? item : existing);
        const loser = winner === item ? existing : item;
        const combined = { ...loser, ...winner };
        const changedFields = [];

        Object.keys(loser).forEach((k) => {
          if (['id', 'updatedAt', 'createdAt', 'version'].includes(k)) return;
          if (JSON.stringify(loser[k]) !== JSON.stringify(winner[k])) {
            changedFields.push(k);
          }
        });

        combined.version = Math.max(localVer, remoteVer) + (changedFields.length > 0 && localTime !== remoteTime ? 1 : 0);
        if (changedFields.length > 0 && localVer === remoteVer && localTime !== remoteTime) {
          conflicts.push({ id: item.id, fields: changedFields, resolvedAt: new Date().toISOString() });
        }
        merged.set(item.id, combined);
      }
    });

    const arr = Array.from(merged.values());
    arr._conflicts = conflicts;
    return arr;
  }

  // --- Optional Borrower Portal Link API (requires supabase/migrations/v5_upgrade.sql) ---

  async function createPortalLink(loanId, expiresDays, loanSnapshot) {
    if (!client || !currentUser) return { ok: false, error: 'Sign in first to create shareable Borrower Portal links.' };
    const tokenBytes = new Uint8Array(24);
    global.crypto.getRandomValues(tokenBytes);
    const token = Array.from(tokenBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
    const expiresAt = expiresDays > 0 ? new Date(Date.now() + expiresDays * 86400000).toISOString() : null;
    const { data, error } = await client
      .from('pw_portal_links')
      .insert({
        user_id: currentUser.id,
        loan_id: loanId,
        token,
        snapshot: loanSnapshot || {},
        expires_at: expiresAt,
        revoked: false,
      })
      .select('id,loan_id,token,expires_at,revoked,created_at')
      .single();
    if (error) return { ok: false, error: error.message };
    return { ok: true, link: data };
  }

  async function listPortalLinks(loanId) {
    if (!client || !currentUser) return { ok: false, links: [] };
    let query = client.from('pw_portal_links').select('id,loan_id,token,expires_at,revoked,created_at').eq('user_id', currentUser.id);
    if (loanId) query = query.eq('loan_id', loanId);
    const { data, error } = await query.order('created_at', { ascending: false });
    if (error) return { ok: false, error: error.message, links: [] };
    return { ok: true, links: data || [] };
  }

  async function revokePortalLink(linkId) {
    if (!client || !currentUser) return { ok: false, error: 'Not signed in.' };
    const { error } = await client
      .from('pw_portal_links')
      .update({ revoked: true })
      .eq('id', linkId)
      .eq('user_id', currentUser.id);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  }

  async function savePushSubscription(subJson) {
    if (!client || !currentUser || !subJson) return { ok: false };
    const { error } = await client
      .from('pw_push_subscriptions')
      .upsert(
        { user_id: currentUser.id, endpoint: subJson.endpoint, subscription: subJson, updated_at: new Date().toISOString() },
        { onConflict: 'user_id,endpoint' }
      );
    return { ok: !error, error: error ? error.message : null };
  }

  async function refreshPortalSnapshots(loanId, snapshot) {
    if (!client || !currentUser || !loanId || !snapshot) return { ok: false };
    try {
      const { error } = await client
        .from('pw_portal_links')
        .update({ snapshot })
        .eq('user_id', currentUser.id)
        .eq('loan_id', loanId)
        .eq('revoked', false);
      return { ok: !error, error: error ? error.message : null };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  function compactTrashForCloud(trash) {
    const src = trash && typeof trash === 'object' ? trash : {};
    const loans = (Array.isArray(src.loans) ? src.loans : []).slice(0, 40).map((l) => ({
      ...l,
      deletedPayments: (Array.isArray(l.deletedPayments) ? l.deletedPayments : []).slice(0, 40).map((p) => ({ ...p, proofUrl: '' })),
    }));
    const payments = (Array.isArray(src.payments) ? src.payments : []).slice(0, 50).map((p) => ({ ...p, proofUrl: '' }));
    return { loans, payments };
  }

  function mergeTrashById(localTrash, remoteTrash) {
    const lt = localTrash && typeof localTrash === 'object' ? localTrash : { loans: [], payments: [] };
    const rt = remoteTrash && typeof remoteTrash === 'object' ? remoteTrash : { loans: [], payments: [] };
    const mergeArr = (a, b) => {
      const map = new Map();
      (Array.isArray(b) ? b : []).forEach((x) => { if (x && x.id) map.set(x.id, x); });
      (Array.isArray(a) ? a : []).forEach((x) => { if (x && x.id) map.set(x.id, x); });
      return Array.from(map.values()).slice(0, 50);
    };
    return { loans: mergeArr(lt.loans, rt.loans), payments: mergeArr(lt.payments, rt.payments) };
  }

  function sanitizeSettingsForCloud(settings, trash) {
    if (!settings || typeof settings !== 'object') return {};
    const copy = { ...settings };
    delete copy.security; // Never store device PIN hash/salt in cloud
    if (trash) copy._trash = compactTrashForCloud(trash);
    return copy;
  }

  async function syncAll(localData, localSettings, expectedUserId) {
    if (!client || !currentUser) return { ok: false, reason: 'not-signed-in' };
    const userId = currentUser.id;
    // Hard isolation guard: never sync if caller's loaded data belongs to a different account
    if (expectedUserId && expectedUserId !== userId) {
      return { ok: false, reason: 'user-mismatch' };
    }
    if (!navigator.onLine) {
      emitStatus('offline', 'Saved locally (offline)');
      return { ok: false, reason: 'offline' };
    }
    if (syncInFlight) return { ok: false, reason: 'busy' };

    syncInFlight = true;
    emitStatus('syncing', 'Syncing…');

    try {
      const q = loadQueue(userId);
      const nowIso = new Date().toISOString();

      // 1. Replay tombstones strictly for this userId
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

      // 2. Pull remote snapshots strictly owned by userId (double-enforced by Postgres RLS)
      const [loansRes, paymentsRes, remindersRes, settingsRes, auditRes] = await Promise.all([
        client.from('pw_loans').select('id,data,updated_at,deleted').eq('user_id', userId),
        client.from('pw_payments').select('id,loan_id,data,updated_at,deleted').eq('user_id', userId),
        client.from('pw_reminders').select('id,loan_id,data,updated_at,deleted').eq('user_id', userId),
        client.from('pw_settings').select('data,updated_at').eq('user_id', userId).maybeSingle(),
        client.from('pw_audit_logs').select('id,action,entity_type,entity_id,summary,details,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(200),
      ]);

      if (loansRes.error) throw loansRes.error;
      if (paymentsRes.error) throw paymentsRes.error;
      if (remindersRes.error) throw remindersRes.error;
      if (settingsRes.error) throw settingsRes.error;
      // auditRes may fail gracefully if v5_upgrade.sql wasn't run on an older project

      // Abort applying if the signed-in user changed while requests were in flight
      if (!currentUser || currentUser.id !== userId) {
        return { ok: false, reason: 'user-changed' };
      }

      // 3. Merge ONLY this user's local records with this user's remote rows
      const safeLocalLoans = Array.isArray(localData && localData.loans) ? localData.loans : [];
      const safeLocalPayments = Array.isArray(localData && localData.payments) ? localData.payments : [];
      const safeLocalReminders = Array.isArray(localData && localData.reminders) ? localData.reminders : [];
      const safeLocalAudit = Array.isArray(localData && localData.auditLog) ? localData.auditLog : [];
      const safeLocalTrash = localData && localData.trash ? localData.trash : { loans: [], payments: [] };

      const mergedLoans = mergeRecordsById(safeLocalLoans, loansRes.data, q.deletedLoans);
      const mergedPayments = mergeRecordsById(safeLocalPayments, paymentsRes.data, q.deletedPayments);
      const mergedReminders = mergeRecordsById(safeLocalReminders, remindersRes.data, q.deletedReminders);

      const remoteAudit = (!auditRes.error && Array.isArray(auditRes.data))
        ? auditRes.data.map((r) => ({ id: r.id, action: r.action, entityType: r.entity_type, entityId: r.entity_id, summary: r.summary, details: r.details, createdAt: r.created_at }))
        : [];
      const auditMap = new Map();
      remoteAudit.forEach((a) => { if (a && a.id) auditMap.set(a.id, a); });
      safeLocalAudit.forEach((a) => { if (a && a.id) auditMap.set(a.id, a); });
      const mergedAudit = Array.from(auditMap.values())
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, 250);

      let mergedSettings = { ...localSettings };
      let remoteTrash = null;
      if (settingsRes.data && settingsRes.data.data) {
        const remoteCfg = { ...settingsRes.data.data };
        if (remoteCfg._trash) {
          remoteTrash = remoteCfg._trash;
          delete remoteCfg._trash;
        }
        if (!q.dirty) {
          mergedSettings = { ...localSettings, ...remoteCfg, security: localSettings.security };
        }
      }
      const mergedTrash = mergeTrashById(safeLocalTrash, remoteTrash);

      // 4. Push back to Supabase ONLY when this user has dirty changes or initial data to upload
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
            { user_id: userId, data: sanitizeSettingsForCloud(mergedSettings, mergedTrash), updated_at: nowIso },
            { onConflict: 'user_id' }
          )
        );
      }
      if (pushOps.length > 0) {
        const results = await Promise.all(pushOps);
        const failed = results.find((r) => r && r.error);
        if (failed) throw failed.error;
        lastPushAt = Date.now();
      }

      // Append-only audit log sync (ignoreDuplicates matches RLS without UPDATE policy; non-blocking)
      if (!auditRes.error && mergedAudit.length > 0 && (q.dirty || remoteAudit.length === 0)) {
        const auditPush = mergedAudit.slice(0, 100).map((a) => ({
          id: a.id,
          user_id: userId,
          action: a.action,
          entity_type: a.entityType || 'system',
          entity_id: a.entityId || '',
          summary: a.summary || '',
          details: a.details || null,
          created_at: a.createdAt || nowIso,
        }));
        try {
          const auditUpsert = await client
            .from('pw_audit_logs')
            .upsert(auditPush, { onConflict: 'user_id,id', ignoreDuplicates: true });
          if (auditUpsert && auditUpsert.error) {
            console.warn('PennyWise audit sync warning:', auditUpsert.error.message || auditUpsert.error);
          }
        } catch (auditErr) {
          console.warn('PennyWise audit sync warning:', auditErr && auditErr.message ? auditErr.message : auditErr);
        }
      }

      saveQueue({ dirty: false, deletedLoans: [], deletedPayments: [], deletedReminders: [] }, userId);
      setLastSyncAt(nowIso, userId);
      emitStatus('synced', `Synced · ${currentUser.email}`);

      return {
        ok: true,
        userId,
        data: { loans: mergedLoans, payments: mergedPayments, reminders: mergedReminders, trash: mergedTrash, auditLog: mergedAudit },
        conflicts: [
          ...(mergedLoans._conflicts || []).map((c) => ({ ...c, entityType: 'loan' })),
          ...(mergedPayments._conflicts || []).map((c) => ({ ...c, entityType: 'payment' })),
        ],
        settings: mergedSettings,
        lastSyncAt: nowIso,
      };
    } catch (err) {
      const msg = err && err.message ? String(err.message) : String(err || 'Sync failed');
      const isAuthErr =
        (err && (err.code === '42501' || err.status === 401)) ||
        /jwt expired|invalid.*refresh.*token|permission denied/i.test(msg);

      if (isAuthErr && client) {
        try {
          const { data: refData, error: refErr } = await client.auth.refreshSession();
          if (!refErr && refData && refData.session && refData.session.user) {
            currentUser = refData.session.user;
            emitStatus('offline', 'Session refreshed — retrying sync');
            return { ok: false, reason: 'auth-refreshed', error: 'Session refreshed. Please tap Sync Now once more.' };
          }
        } catch {
          // fall through to clean local sign-out
        }
        removeRealtimeChannel();
        try { await client.auth.signOut({ scope: 'local' }); } catch { /* ignore */ }
        currentUser = null;
        emitStatus('signed-out', 'Session expired — sign in again');
        if (typeof authListeners.onAuthChange === 'function') authListeners.onAuthChange(null, 'SIGNED_OUT');
        return { ok: false, reason: 'session-expired', error: 'Your sign-in session expired. Please sign in again to resume syncing.' };
      }

      console.error('PennyWise sync error:', err);
      emitStatus('error', msg);
      return { ok: false, reason: 'error', error: msg };
    } finally {
      syncInFlight = false;
    }
  }

  global.PW = global.PW || {};
  global.PW.sync = {
    getConfig,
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
    signInWithGoogle,
    resendConfirmationEmail,
    sendPasswordReset,
    updatePassword,
    signOut,
    formatAuthError,
    normalizeEmail,
    getAuthRedirectUrl,
    syncAll,
    mergeRecordsById,
    createPortalLink,
    listPortalLinks,
    revokePortalLink,
    refreshPortalSnapshots,
    savePushSubscription,
  };
})(window);
