/* PennyWise — Shared Application State & Cloud Sync */
(function () {
  'use strict';

  const PW = (window.PW = window.PW || {});
  const C = PW.core;
  const CH = PW.charts;
  const SYNC = PW.sync;
  const EPS = C.EPS;

  const S = (PW.state = PW.state || {
    VIEW_TITLES: {
      dashboard: 'Dashboard',
      loans: 'Loans',
      history: 'Payments',
      automations: 'Automations',
      analytics: 'Analytics',
      reports: 'Reports',
      settings: 'Settings',
    },
    data: { loans: [], payments: [], reminders: [], trash: { loans: [], payments: [] }, auditLog: [] },
    settings: C.normalizeSettings(null),
    syncState: { status: 'unconfigured', message: 'Local', lastSyncAt: null, user: null },
    syncTimer: null,
    idleLockTimer: null,
    ui: {
      activeView: 'dashboard',
      loanFilter: 'active',
      loanCategory: 'all',
      loanSearch: '',
      loanSort: 'urgency',
      histType: 'all',
      histFriend: 'all',
      histMethod: 'all',
      histRange: 'all',
      histSearch: '',
      analyticsMonths: 6,
      paymentType: 'interest',
      trashTab: 'loans',
      detailsLoanId: null,
      reminderLoanId: null,
      reminderTone: 'friendly',
      authMode: 'signin', // 'signin' | 'signup' | 'forgot'
      pendingImport: null,
      confirmCallback: null,
      backupBannerDismissed: false,
      isLocked: false,
      pinBuffer: '',
      hiddenAt: null,
      browserNotifSentKey: '',
    },
  });

  function ensureV5Containers() {
    if (!Array.isArray(PW.state.data.reminders)) PW.state.data.reminders = [];
    if (!PW.state.data.trash || typeof PW.state.data.trash !== 'object') PW.state.data.trash = { loans: [], payments: [] };
    if (!Array.isArray(PW.state.data.trash.loans)) PW.state.data.trash.loans = [];
    if (!Array.isArray(PW.state.data.trash.payments)) PW.state.data.trash.payments = [];
    if (!Array.isArray(PW.state.data.auditLog)) PW.state.data.auditLog = [];
  }

  function logAudit(action, entityType, entityId, summary, details) {
    ensureV5Containers();
    PW.state.data.auditLog = C.appendAudit(PW.state.data.auditLog, action, entityType, entityId, summary, details);
  }

  function getTrashTotalCount() {
    ensureV5Containers();
    return PW.state.data.trash.loans.length + PW.state.data.trash.payments.length;
  }

  function clearTransientUI() {
    PW.state.ui.loanFilter = 'active';
    PW.state.ui.loanCategory = 'all';
    PW.state.ui.loanSearch = '';
    PW.state.ui.histType = 'all';
    PW.state.ui.histFriend = 'all';
    PW.state.ui.histMethod = 'all';
    PW.state.ui.histRange = 'all';
    PW.state.ui.histSearch = '';
    PW.state.ui.detailsLoanId = null;
    PW.state.ui.reminderLoanId = null;
    PW.state.ui.pendingImport = null;
    PW.state.ui.confirmCallback = null;
    PW.state.ui.backupBannerDismissed = false;
    PW.state.ui.browserNotifSentKey = '';
    PW.state.ui.pinBuffer = '';
    PW.state.ui.hiddenAt = null;

    if (PW.ui.$('loanSearchInput')) PW.ui.$('loanSearchInput').value = '';
    if (PW.ui.$('loanCategoryFilter')) PW.ui.$('loanCategoryFilter').value = 'all';
    if (PW.ui.$('histSearchInput')) PW.ui.$('histSearchInput').value = '';
    if (PW.ui.$('histMethodFilter')) PW.ui.$('histMethodFilter').value = 'all';
    if (PW.ui.$('histRangeFilter')) PW.ui.$('histRangeFilter').value = 'all';
    if (PW.ui.$('repScopeSelect')) PW.ui.$('repScopeSelect').value = 'all';

    // Close any open modals or drawers from the previous account
    document.querySelectorAll('.modal-backdrop, .drawer-backdrop').forEach((el) => el.classList.add('hidden'));
    document.body.style.overflow = '';
  }

  function resetInMemoryState() {
    if (PW.state.syncTimer) {
      clearTimeout(PW.state.syncTimer);
      PW.state.syncTimer = null;
    }
    PW.state.data = { loans: [], payments: [], reminders: [], trash: { loans: [], payments: [] }, auditLog: [] };
    PW.state.settings = C.normalizeSettings(null);
    clearTransientUI();
    PW.modals.hideLockScreen();
  }

  async function activateUserContext(user, opts) {
    const nextUid = user && user.id ? user.id : null;
    const prevUid = C.getActiveUserId();
    const force = Boolean(opts && opts.force);

    if (!force && nextUid === prevUid && (!opts || !opts.alwaysSync)) return;

    resetInMemoryState();

    if (nextUid) {
      // One-time safe migration of pre-isolation legacy data into the first owning account only
      C.migrateLegacyDataToUser(nextUid);
      C.setActiveUser(nextUid);
      PW.state.data = C.loadData(nextUid);
      ensureV5Containers();
      PW.state.settings = C.loadSettings(nextUid);
      PW.app.render();
      if (PW.state.settings.security.pinEnabled) {
        PW.modals.showLockScreen();
      }
      await runCloudSync(Boolean(opts && opts.showFeedback));
    } else {
      C.setActiveUser(null);
      PW.state.data = C.loadData(null);
      ensureV5Containers();
      PW.state.settings = C.loadSettings(null);
      PW.app.render();
      if (PW.state.settings.security.pinEnabled) {
        PW.modals.showLockScreen();
      }
    }
  }

  function persistData(deleteInfo) {
    const uid = C.getActiveUserId();
    if (!C.saveData(PW.state.data, uid)) {
      PW.ui.showToast('Could not save data (browser storage may be full).', 'error');
      return;
    }
    if (SYNC && uid) {
      SYNC.markDirty(deleteInfo, uid);
      scheduleCloudSync();
    }
  }

  function persistSettings() {
    const uid = C.getActiveUserId();
    C.saveSettings(PW.state.settings, uid);
    if (SYNC && uid) {
      SYNC.markDirty(null, uid);
      scheduleCloudSync();
    }
  }

  function scheduleCloudSync() {
    const uid = C.getActiveUserId();
    if (!SYNC || !SYNC.getCurrentUser() || !uid) return;
    if (PW.state.syncTimer) clearTimeout(PW.state.syncTimer);
    PW.state.syncTimer = setTimeout(() => runCloudSync(false), 650);
  }

  async function runCloudSync(showFeedback) {
    const currentCloudUser = SYNC ? SYNC.getCurrentUser() : null;
    const requestUid = C.getActiveUserId();
    if (!SYNC || !currentCloudUser || !requestUid || currentCloudUser.id !== requestUid) return;

    const res = await SYNC.syncAll(PW.state.data, PW.state.settings, requestUid);

    // Discard stale responses if user logged out or switched accounts mid-sync
    if (C.getActiveUserId() !== requestUid) return;

    if (res.ok && res.data) {
      ensureV5Containers();
      const prevTrash = res.data.trash || PW.state.data.trash;
      let nextAudit = Array.isArray(res.data.auditLog) ? res.data.auditLog : PW.state.data.auditLog;
      if (Array.isArray(res.conflicts) && res.conflicts.length > 0) {
        res.conflicts.forEach((cf) => {
          nextAudit = C.appendAudit(
            nextAudit,
            'conflict_resolved',
            cf.entityType || 'sync',
            cf.id || '',
            `Merged concurrent edits on ${cf.entityType || 'record'} (${(cf.fields || []).join(', ')})`,
            cf
          );
        });
      }
      PW.state.data = {
        loans: res.data.loans.map(C.normalizeLoan).filter(Boolean),
        payments: res.data.payments.map(C.normalizePayment).filter(Boolean),
        reminders: res.data.reminders.map(C.normalizeReminder).filter(Boolean),
        trash: prevTrash,
        auditLog: nextAudit,
      };
      C.saveData(PW.state.data, requestUid);
      if (res.settings) {
        PW.state.settings = C.normalizeSettings(res.settings);
        C.saveSettings(PW.state.settings, requestUid);
      }
      PW.app.render();
      if (Array.isArray(res.conflicts) && res.conflicts.length > 0) {
        PW.ui.showToast(`Resolved ${res.conflicts.length} concurrent edit(s) using field-level merge.`, 'success');
      } else if (showFeedback) {
        PW.ui.showToast('All devices synced!', 'success');
      }
    } else if (showFeedback && res.error) {
      PW.ui.showToast(`Sync failed: ${res.error}`, 'error');
    }
  }

  function updateSyncPillUI() {
    const pill = PW.ui.$('syncStatusBtn');
    const txt = PW.ui.$('syncStatusText');
    if (!pill || !txt) return;
    pill.classList.remove('is-synced', 'is-syncing', 'is-error', 'is-signed-out');
    switch (PW.state.syncState.status) {
      case 'synced':
        pill.classList.add('is-synced');
        txt.textContent = 'Synced';
        break;
      case 'syncing':
        pill.classList.add('is-syncing');
        txt.textContent = 'Syncing…';
        break;
      case 'error':
        pill.classList.add('is-error');
        txt.textContent = 'Sync err';
        break;
      case 'offline':
        txt.textContent = 'Offline';
        break;
      case 'signed-out':
        pill.classList.add('is-signed-out');
        txt.textContent = 'Sign in';
        break;
      default:
        txt.textContent = 'Local';
        break;
    }
  }

  function getMetricsList() {
    const today = C.getTodayISO();
    return PW.state.data.loans.map((loan) => C.computeLoanMetrics(loan, PW.state.data.payments, today, PW.state.settings.dueSoonDays));
  }

  function applyTheme(theme) {
    const mode = ['light', 'dark', 'system'].includes(theme) ? theme : 'light';
    const resolved = mode === 'system'
      ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : mode;
    document.documentElement.setAttribute('data-theme', resolved);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', resolved === 'dark' ? '#0e1512' : '#0f6b4d');
  }

  function syncPortalSnapshotForLoan(loanId) {
    if (!loanId || !SYNC || !SYNC.getCurrentUser() || !PW.modals || !PW.modals.buildBorrowerSnapshot) return;
    const loan = PW.state.data.loans.find((l) => l.id === loanId);
    if (!loan) return;
    try {
      const snap = PW.modals.buildBorrowerSnapshot(loan);
      SYNC.refreshPortalSnapshots(loanId, snap).catch(() => {});
    } catch {
      // non-blocking best-effort refresh
    }
  }

  PW.state = Object.assign(PW.state || {}, {
    ensureV5Containers,
    logAudit,
    getTrashTotalCount,
    clearTransientUI,
    resetInMemoryState,
    activateUserContext,
    persistData,
    persistSettings,
    scheduleCloudSync,
    runCloudSync,
    updateSyncPillUI,
    getMetricsList,
    applyTheme,
    syncPortalSnapshotForLoan,
  });
})();
