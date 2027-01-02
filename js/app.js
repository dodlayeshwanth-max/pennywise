/* PennyWise — Application Controller & Bootstrapper */
(function () {
  'use strict';

  const PW = (window.PW = window.PW || {});
  const C = PW.core;
  const CH = PW.charts;
  const SYNC = PW.sync;
  const EPS = C.EPS;

  // --- Navigation ---

  function navigateTo(view, opts) {
    if (!PW.state.VIEW_TITLES[view]) view = 'dashboard';
    PW.state.ui.activeView = view;
    if (opts && opts.loanFilter) PW.state.ui.loanFilter = opts.loanFilter;
    if (opts && opts.reportScope) {
      render();
      PW.ui.$('repScopeSelect').value = opts.reportScope;
      PW.views.renderStatement();
    } else {
      render();
    }
    if (location.hash !== `#${view}`) {
      history.replaceState(null, '', `#${view}`);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  // --- Main Render Orchestrator ---

  function render() {
    const todayISO = C.getTodayISO();
    const allMetrics = PW.state.getMetricsList();
    const stats = C.computePortfolioStats(allMetrics, PW.state.data.payments, todayISO, PW.state.ui.analyticsMonths);
    const dashStats = PW.state.ui.analyticsMonths === 6 ? stats : C.computePortfolioStats(allMetrics, PW.state.data.payments, todayISO, 6);
    const notifs = C.generateNotifications(allMetrics, PW.state.settings, todayISO, PW.state.data.reminders);
    const approvals = C.getPendingApprovals(allMetrics, PW.state.data.reminders, todayISO);
    const unreadNotifs = notifs.filter((n) => !n.read).length;

    // Theme toggle icons sync
    PW.state.applyTheme(PW.state.settings.theme);
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    if (PW.ui.$('themeIconMoon')) PW.ui.$('themeIconMoon').classList.toggle('hidden', isDark);
    if (PW.ui.$('themeIconSun')) PW.ui.$('themeIconSun').classList.toggle('hidden', !isDark);

    // Header & Nav state
    PW.ui.$('pageTitle').textContent = PW.state.VIEW_TITLES[PW.state.ui.activeView] || 'Dashboard';
    PW.ui.$('todayLabel').textContent = C.formatTodayWeekday();
    PW.ui.$('sideLoansBadge').textContent = stats.activeCount;
    const apBadge = PW.ui.$('sideApprovalsBadge');
    if (apBadge) {
      apBadge.textContent = approvals.length;
      apBadge.classList.toggle('hidden', approvals.length === 0);
    }
    PW.state.updateSyncPillUI();

    PW.ui.$('sideCollectionRate').textContent = `${Math.round(stats.interestCollectionRate)}%`;
    PW.ui.$('sideCollectionBar').style.width = `${stats.interestCollectionRate}%`;
    PW.ui.$('sideHealthSub').textContent =
      stats.activeCount === 0
        ? 'Local · Private · Offline-ready'
        : `${stats.overdueCount} overdue · ${stats.dueSoonCount} due soon`;

    // Lock buttons visibility
    const hasPin = PW.state.settings.security.pinEnabled;
    PW.ui.$('headerLockBtn').classList.toggle('hidden', !hasPin);
    PW.ui.$('sideLockBtn').classList.toggle('hidden', !hasPin);
    PW.ui.$('moreLockBtn').classList.toggle('hidden', !hasPin);

    // Notification badge
    const badge = PW.ui.$('notifBadge');
    badge.textContent = unreadNotifs > 9 ? '9+' : String(unreadNotifs);
    badge.classList.toggle('hidden', unreadNotifs === 0);

    // Active nav highlight
    document.querySelectorAll('[data-nav]').forEach((el) => {
      el.classList.toggle('active', el.dataset.nav === PW.state.ui.activeView);
    });
    const moreBtn = PW.ui.$('mobileMoreBtn');
    if (moreBtn) {
      moreBtn.classList.toggle('active', PW.state.ui.activeView === 'automations' || PW.state.ui.activeView === 'reports' || PW.state.ui.activeView === 'settings');
    }

    // View visibility
    Object.keys(PW.state.VIEW_TITLES).forEach((key) => {
      const panel = PW.ui.$(`view-${key}`);
      if (panel) panel.classList.toggle('hidden', key !== PW.state.ui.activeView);
    });

    // Subtle backup banner if > 30 days since last export and user has loans
    const lastBk = PW.state.settings.lastBackupAt ? PW.state.settings.lastBackupAt.slice(0, 10) : null;
    const daysSinceBk = lastBk ? C.diffDays(lastBk, todayISO) : 999;
    const showBkBanner = !PW.state.ui.backupBannerDismissed && PW.state.data.loans.length > 0 && daysSinceBk >= 30 && PW.state.ui.activeView === 'dashboard';
    PW.ui.$('backupBanner').classList.toggle('hidden', !showBkBanner);
    if (showBkBanner) {
      PW.ui.$('backupBannerText').textContent = lastBk
        ? `It's been ${daysSinceBk} days since your last backup.`
        : 'Protect your records — export a free JSON backup anytime.';
    }

    // Render active view
    if (PW.state.ui.activeView === 'dashboard') PW.views.renderDashboard(allMetrics, dashStats, approvals);
    else if (PW.state.ui.activeView === 'loans') PW.views.renderLoans(allMetrics);
    else if (PW.state.ui.activeView === 'history') PW.views.renderHistory();
    else if (PW.state.ui.activeView === 'automations') PW.views.renderAutomations(allMetrics, approvals);
    else if (PW.state.ui.activeView === 'analytics') PW.views.renderAnalytics(allMetrics, stats);
    else if (PW.state.ui.activeView === 'reports') PW.views.renderReports(allMetrics);
    else if (PW.state.ui.activeView === 'settings') PW.views.renderSettings();

    // Keep notification drawer synced if open
    if (!PW.ui.$('notifDrawer').classList.contains('hidden')) {
      PW.views.renderNotificationsDrawer(notifs);
    }

    // Optional browser notification (once per session when new overdue/due-soon exist)
    PW.views.maybeSendBrowserNotification(notifs);
  }

  // --- Event Wiring ---

  function bindEvents() {
    // Global click delegation
    document.addEventListener('click', (e) => {
      const closeBtn = e.target.closest('[data-close-modal]');
      if (closeBtn) {
        const el = PW.ui.$(closeBtn.dataset.closeModal);
        if (el) PW.ui.closeModal(el);
      }

      const navBtn = e.target.closest('[data-nav]');
      if (navBtn) {
        navigateTo(navBtn.dataset.nav);
        return;
      }

      const trig = e.target.closest('[data-trigger]');
      if (trig) {
        const t = trig.dataset.trigger;
        if (t === 'new-loan') PW.modals.openLoanModal(null);
        else if (t === 'load-sample') PW.exports.loadSampleData();
        else if (t === 'import-backup') PW.ui.$('importFileInput').click();
        return;
      }

      const act = e.target.closest('[data-action]');
      if (act) {
        const { action, id } = act.dataset;
        if (action === 'record') PW.modals.openPaymentModal(id, null);
        else if (action === 'edit-payment') {
          const p = PW.state.data.payments.find((x) => x.id === id);
          if (p) PW.modals.openPaymentModal(p.loanId, p);
        }
        else if (action === 'reverse-payment') PW.modals.reversePayment(id);
        else if (action === 'delete-payment') PW.modals.deletePayment(id);
        else if (action === 'details') PW.modals.openDetailsModal(id);
        else if (action === 'remind') PW.modals.openReminderModal(id);
        else if (action === 'receipt') PW.modals.openReceiptModal(id);
        return;
      }

      // Trash restore & permanent purge actions
      const rstLoan = e.target.closest('[data-trash-restore-loan]');
      if (rstLoan) {
        const tid = rstLoan.dataset.trashRestoreLoan;
        const item = PW.state.data.trash.loans.find((l) => l.id === tid);
        if (item) {
          const { deletedAt, deletedPayments, ...cleanLoan } = item;
          cleanLoan.version = (Number(cleanLoan.version) || 1) + 1;
          cleanLoan.updatedAt = new Date().toISOString();
          PW.state.data.loans.unshift(C.normalizeLoan(cleanLoan));
          (deletedPayments || []).forEach((dp) => {
            if (!PW.state.data.payments.some((x) => x.id === dp.id)) PW.state.data.payments.push(C.normalizePayment({ ...dp, updatedAt: new Date().toISOString() }));
          });
          PW.state.data.trash.loans = PW.state.data.trash.loans.filter((l) => l.id !== tid);
          PW.state.logAudit('loan_restored', 'loan', tid, `Restored loan for ${item.friendName} from Recycle Bin`);
          PW.state.persistData();
          PW.modals.renderTrashModal();
          render();
          PW.ui.showToast(`Restored ${item.friendName}'s loan!`, 'success');
        }
        return;
      }
      const prgLoan = e.target.closest('[data-trash-purge-loan]');
      if (prgLoan) {
        const tid = prgLoan.dataset.trashPurgeLoan;
        PW.ui.openConfirm({
          title: 'Permanently delete loan?',
          message: 'This cannot be undone. The loan will be permanently removed from the Recycle Bin.',
          label: 'Delete Forever',
          onConfirm: () => {
            PW.state.data.trash.loans = PW.state.data.trash.loans.filter((l) => l.id !== tid);
            PW.state.logAudit('loan_purged', 'loan', tid, 'Permanently deleted loan from Recycle Bin');
            PW.state.persistData();
            PW.modals.renderTrashModal();
            render();
            PW.ui.showToast('Loan permanently deleted.');
          },
        });
        return;
      }
      const rstPay = e.target.closest('[data-trash-restore-pay]');
      if (rstPay) {
        const tid = rstPay.dataset.trashRestorePay;
        const item = PW.state.data.trash.payments.find((p) => p.id === tid);
        if (item) {
          const { deletedAt, loanName, ...cleanPay } = item;
          cleanPay.version = (Number(cleanPay.version) || 1) + 1;
          cleanPay.updatedAt = new Date().toISOString();
          PW.state.data.payments.push(C.normalizePayment(cleanPay));
          PW.state.data.trash.payments = PW.state.data.trash.payments.filter((p) => p.id !== tid);
          PW.state.logAudit('payment_restored', 'payment', tid, `Restored ${C.formatINR(item.amount)} payment from Recycle Bin`);
          PW.state.persistData();
          PW.state.syncPortalSnapshotForLoan(cleanPay.loanId);
          PW.modals.renderTrashModal();
          render();
          PW.ui.showToast('Payment restored!', 'success');
        }
        return;
      }
      const prgPay = e.target.closest('[data-trash-purge-pay]');
      if (prgPay) {
        const tid = prgPay.dataset.trashPurgePay;
        PW.ui.openConfirm({
          title: 'Permanently delete payment?',
          message: 'This cannot be undone. The payment will be permanently removed from the Recycle Bin.',
          label: 'Delete Forever',
          onConfirm: () => {
            PW.state.data.trash.payments = PW.state.data.trash.payments.filter((p) => p.id !== tid);
            PW.state.logAudit('payment_purged', 'payment', tid, 'Permanently deleted payment from Recycle Bin');
            PW.state.persistData();
            PW.modals.renderTrashModal();
            render();
            PW.ui.showToast('Payment permanently deleted.');
          },
        });
        return;
      }

      // Borrower Portal link actions
      const pCopy = e.target.closest('[data-portal-copy]');
      if (pCopy) {
        C.copyText(pCopy.dataset.portalCopy).then((ok) => PW.ui.showToast(ok ? 'Portal link copied!' : 'Could not copy.', ok ? 'success' : 'error'));
        return;
      }
      const pRev = e.target.closest('[data-portal-revoke]');
      if (pRev && SYNC) {
        const linkId = pRev.dataset.portalRevoke;
        const loanId = pRev.dataset.portalLoan;
        PW.ui.openConfirm({
          title: 'Revoke borrower link?',
          message: 'Anyone using this link will immediately lose access to the statement.',
          label: 'Revoke Link',
          onConfirm: async () => {
            const res = await SYNC.revokePortalLink(linkId);
            if (res.ok) {
              PW.state.logAudit('portal_revoked', 'loan', loanId, 'Revoked Borrower Portal share link');
              PW.state.persistData();
              PW.modals.openPortalModal(loanId);
              PW.ui.showToast('Portal link revoked.', 'success');
            } else {
              PW.ui.showToast(`Could not revoke: ${res.error}`, 'error');
            }
          },
        });
        return;
      }

      const dismiss = e.target.closest('[data-dismiss-alert]');
      if (dismiss) {
        PW.state.settings.dismissedAlerts[dismiss.dataset.dismissAlert] = C.getTodayISO();
        PW.state.persistSettings();
        render();
        return;
      }

      const appSend = e.target.closest('[data-approve-send]');
      if (appSend) {
        PW.views.approveAndSendReminder(appSend.dataset.id, appSend.dataset.approveSend);
        return;
      }

      const appAct = e.target.closest('[data-approve-action]');
      if (appAct) {
        const { id } = appAct.dataset;
        const kind = appAct.dataset.approveAction;
        if (kind === 'snooze') {
          PW.views.recordReminderDecision(id, 'snoozed', 'whatsapp', { days: 1 });
          PW.ui.showToast('Reminder snoozed for 1 day.');
        } else {
          PW.views.recordReminderDecision(id, 'skipped', 'whatsapp');
          PW.ui.showToast('Reminder skipped for this cycle.');
        }
        render();
        return;
      }

      const chip = e.target.closest('[data-quick-amount]');
      if (chip) {
        PW.ui.$('paymentAmountInput').value = chip.dataset.quickAmount;
        PW.modals.updatePaymentEffect();
        return;
      }

      const pinKey = e.target.closest('[data-pin-key]');
      if (pinKey) {
        PW.modals.handlePinDigit(pinKey.dataset.pinKey);
        return;
      }

      if (e.target.classList.contains('modal-backdrop') || e.target.classList.contains('drawer-backdrop')) {
        PW.ui.closeModal(e.target);
      }
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if (PW.state.ui.isLocked) {
        if (/^\d$/.test(e.key)) PW.modals.handlePinDigit(e.key);
        else if (e.key === 'Backspace') PW.modals.handlePinDigit('back');
        return;
      }
      if (e.key === 'Escape') {
        const open = Array.from(document.querySelectorAll('.modal-backdrop:not(.hidden), .drawer-backdrop:not(.hidden)'));
        if (open.length) PW.ui.closeModal(open[open.length - 1]);
        return;
      }
      const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
      if (!inInput && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key.toLowerCase() === 'n') { e.preventDefault(); PW.modals.openLoanModal(null); }
        else if (e.key === '/' && PW.state.ui.activeView === 'loans') { e.preventDefault(); PW.ui.$('loanSearchInput').focus(); }
      }
    });

    // Auto-lock on visibility hide and inactivity timeout
    document.addEventListener('visibilitychange', () => {
      if (!PW.state.settings.security.pinEnabled || PW.state.settings.security.autoLockMinutes < 0) return;
      if (document.hidden) {
        PW.state.ui.hiddenAt = Date.now();
      } else if (PW.state.ui.hiddenAt) {
        const elapsedMin = (Date.now() - PW.state.ui.hiddenAt) / 60000;
        if (elapsedMin >= PW.state.settings.security.autoLockMinutes) PW.modals.showLockScreen();
        PW.state.ui.hiddenAt = null;
      }
    });
    ['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach((evtName) => {
      document.addEventListener(evtName, PW.modals.resetIdleLockTimer, { passive: true });
    });

    // Selective Automation toggle / field changes
    document.addEventListener('change', (e) => {
      const tgl = e.target.closest('[data-auto-toggle]');
      if (tgl) {
        const loan = PW.state.data.loans.find((l) => l.id === tgl.dataset.autoToggle);
        if (loan) {
          loan.autoRemind = { ...(loan.autoRemind || { channel: 'whatsapp', daysBefore: 3, repeatDays: 3 }), enabled: tgl.checked };
          loan.updatedAt = new Date().toISOString();
          PW.state.persistData();
          render();
          PW.ui.showToast(tgl.checked ? `Reminders enabled for ${loan.friendName} (asks permission first).` : `Reminders turned off for ${loan.friendName}.`);
        }
        return;
      }

      const fld = e.target.closest('[data-auto-field]');
      if (fld) {
        const loan = PW.state.data.loans.find((l) => l.id === fld.dataset.id);
        if (loan) {
          const key = fld.dataset.autoField;
          loan.autoRemind = { ...(loan.autoRemind || { enabled: true, channel: 'whatsapp', daysBefore: 3, repeatDays: 3 }) };
          if (key === 'channel') loan.autoRemind.channel = fld.value;
          else if (key === 'daysBefore') loan.autoRemind.daysBefore = Math.min(14, Math.max(0, Math.round(Number(fld.value) || 0)));
          else if (key === 'repeatDays') loan.autoRemind.repeatDays = Math.min(30, Math.max(1, Math.round(Number(fld.value) || 3)));
          loan.updatedAt = new Date().toISOString();
          PW.state.persistData();
          render();
        }
      }
    });

    PW.ui.$('autoSnoozeAllBtn').addEventListener('click', () => {
      const aps = C.getPendingApprovals(PW.state.getMetricsList(), PW.state.data.reminders, C.getTodayISO());
      aps.forEach((ap) => PW.views.recordReminderDecision(ap.loanId, 'snoozed', ap.channel, { days: 1 }));
      render();
      PW.ui.showToast(`Snoozed ${aps.length} reminder(s) for 1 day.`);
    });

    PW.ui.$('autoClearLogBtn').addEventListener('click', () => {
      PW.ui.openConfirm({
        title: 'Clear reminder log?',
        message: 'Remove all recorded sent, snoozed, and skipped reminder entries?',
        label: 'Clear Log',
        onConfirm: () => {
          const ids = (PW.state.data.reminders || []).map((r) => r.id);
          ids.forEach((id) => { if (SYNC) SYNC.markDirty({ type: 'reminder', id }); });
          PW.state.data.reminders = [];
          PW.state.persistData();
          render();
          PW.ui.showToast('Reminder log cleared.');
        },
      });
    });

    // Auto-remind toggle inside Add/Edit Loan modal
    PW.ui.$('autoRemindEnabledInput').addEventListener('change', (e) => {
      PW.ui.$('autoRemindOptionsRow').classList.toggle('hidden', !e.target.checked);
    });

    // Topbar Sync pill & Auth overlay
    PW.ui.$('syncStatusBtn').addEventListener('click', () => {
      if (SYNC && SYNC.getCurrentUser()) navigateTo('settings');
      else PW.modals.openAuthOverlay('signin');
    });
    PW.ui.$('openAuthModalBtn').addEventListener('click', () => PW.modals.openAuthOverlay('signin'));
    PW.ui.$('authTabSignIn').addEventListener('click', () => PW.modals.setAuthMode('signin'));
    PW.ui.$('authTabSignUp').addEventListener('click', () => PW.modals.setAuthMode('signup'));
    if (PW.ui.$('authGoogleBtn')) PW.ui.$('authGoogleBtn').addEventListener('click', PW.modals.handleGoogleSignIn);
    PW.ui.$('authForgotBtn').addEventListener('click', () => PW.modals.setAuthMode(PW.state.ui.authMode === 'forgot' ? 'signin' : 'forgot'));
    if (PW.ui.$('authResendBtn')) PW.ui.$('authResendBtn').addEventListener('click', PW.modals.handleResendConfirmation);
    if (PW.ui.$('authTogglePasswordBtn')) PW.ui.$('authTogglePasswordBtn').addEventListener('click', () => {
      const inp = PW.ui.$('authPasswordInput');
      const conf = PW.ui.$('authConfirmPasswordInput');
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      if (conf) conf.type = show ? 'text' : 'password';
      PW.ui.$('authTogglePasswordBtn').textContent = show ? 'Hide' : 'Show';
    });
    PW.ui.$('authLocalBtn').addEventListener('click', PW.modals.closeAuthOverlay);
    PW.ui.$('authForm').addEventListener('submit', PW.modals.handleAuthSubmit);

    // Settings Cloud Sync controls
    PW.ui.$('cloudSyncNowBtn').addEventListener('click', () => PW.state.runCloudSync(true));
    PW.ui.$('cloudSignOutBtn').addEventListener('click', async () => {
      const prevEmail = SYNC && SYNC.getCurrentUser() ? SYNC.getCurrentUser().email : '';
      if (PW.state.syncTimer) {
        clearTimeout(PW.state.syncTimer);
        PW.state.syncTimer = null;
      }
      if (SYNC) await SYNC.signOut();
      await PW.state.activateUserContext(null);
      PW.modals.openAuthOverlay('signin');
      PW.ui.showToast(prevEmail ? `Signed out of ${prevEmail}.` : 'Signed out safely.');
    });

    // Auto-sync when device reconnects to internet
    window.addEventListener('online', () => {
      if (SYNC && SYNC.getCurrentUser()) PW.state.runCloudSync(false);
    });

    // Topbar & Sidebar
    if (PW.ui.$('themeToggleBtn')) PW.ui.$('themeToggleBtn').addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
      PW.state.settings.theme = cur === 'dark' ? 'light' : 'dark';
      PW.state.applyTheme(PW.state.settings.theme);
      PW.state.persistSettings();
      render();
    });
    PW.ui.$('newLoanBtn').addEventListener('click', () => PW.modals.openLoanModal(null));
    PW.ui.$('notifBtn').addEventListener('click', () => { PW.views.renderNotificationsDrawer(); PW.ui.openModal(PW.ui.$('notifDrawer')); });
    PW.ui.$('markAllReadBtn').addEventListener('click', () => {
      const today = C.getTodayISO();
      C.generateNotifications(PW.state.getMetricsList(), PW.state.settings, today, PW.state.data.reminders).forEach((n) => { PW.state.settings.dismissedAlerts[n.key] = today; });
      PW.state.persistSettings();
      render();
    });
    PW.ui.$('mobileMoreBtn').addEventListener('click', () => PW.ui.openModal(PW.ui.$('moreSheet')));
    PW.ui.$('headerLockBtn').addEventListener('click', PW.modals.showLockScreen);
    PW.ui.$('sideLockBtn').addEventListener('click', PW.modals.showLockScreen);
    PW.ui.$('moreLockBtn').addEventListener('click', PW.modals.showLockScreen);
    PW.ui.$('lockNowBtn').addEventListener('click', PW.modals.showLockScreen);

    // Backup banner
    PW.ui.$('backupBannerExportBtn').addEventListener('click', PW.exports.exportJsonBackup);
    PW.ui.$('backupBannerCloseBtn').addEventListener('click', () => { PW.state.ui.backupBannerDismissed = true; PW.ui.$('backupBanner').classList.add('hidden'); });

    // Dashboard alert strip
    PW.ui.$('dashAlertBtn').addEventListener('click', () => navigateTo('loans', { loanFilter: PW.ui.$('dashAlertBtn').dataset.targetFilter || 'overdue' }));

    // Loans filters & controls
    document.querySelectorAll('[data-loan-filter]').forEach((btn) => {
      btn.addEventListener('click', () => { PW.state.ui.loanFilter = btn.dataset.loanFilter; PW.views.renderLoans(PW.state.getMetricsList()); });
    });
    PW.ui.$('loanSearchInput').addEventListener('input', (e) => { PW.state.ui.loanSearch = e.target.value; PW.views.renderLoans(PW.state.getMetricsList()); });
    PW.ui.$('loanCategoryFilter').addEventListener('change', (e) => { PW.state.ui.loanCategory = e.target.value; PW.views.renderLoans(PW.state.getMetricsList()); });
    PW.ui.$('loanSortSelect').addEventListener('change', (e) => { PW.state.ui.loanSort = e.target.value; PW.views.renderLoans(PW.state.getMetricsList()); });
    PW.ui.$('layoutCardsBtn').addEventListener('click', () => { PW.state.settings.loansLayout = 'cards'; PW.state.persistSettings(); PW.views.renderLoans(PW.state.getMetricsList()); });
    PW.ui.$('layoutTableBtn').addEventListener('click', () => { PW.state.settings.loansLayout = 'table'; PW.state.persistSettings(); PW.views.renderLoans(PW.state.getMetricsList()); });
    PW.ui.$('resetLoanFiltersBtn').addEventListener('click', () => {
      PW.state.ui.loanFilter = 'active'; PW.state.ui.loanCategory = 'all'; PW.state.ui.loanSearch = '';
      PW.ui.$('loanSearchInput').value = ''; PW.ui.$('loanCategoryFilter').value = 'all';
      PW.views.renderLoans(PW.state.getMetricsList());
    });

    // History filters & CSV
    document.querySelectorAll('[data-hist-type]').forEach((btn) => {
      btn.addEventListener('click', () => { PW.state.ui.histType = btn.dataset.histType; PW.views.renderHistory(); });
    });
    PW.ui.$('histSearchInput').addEventListener('input', (e) => { PW.state.ui.histSearch = e.target.value; PW.views.renderHistory(); });
    PW.ui.$('histFriendFilter').addEventListener('change', (e) => { PW.state.ui.histFriend = e.target.value; PW.views.renderHistory(); });
    PW.ui.$('histMethodFilter').addEventListener('change', (e) => { PW.state.ui.histMethod = e.target.value; PW.views.renderHistory(); });
    PW.ui.$('histRangeFilter').addEventListener('change', (e) => { PW.state.ui.histRange = e.target.value; PW.views.renderHistory(); });
    PW.ui.$('histExportCsvBtn').addEventListener('click', PW.exports.exportPaymentsCSV);

    // Analytics range
    document.querySelectorAll('[data-analytics-months]').forEach((btn) => {
      btn.addEventListener('click', () => { PW.state.ui.analyticsMonths = Number(btn.dataset.analyticsMonths); render(); });
    });

    // Reports & Statement
    PW.ui.$('repLoansCsvBtn').addEventListener('click', PW.exports.exportLoansCSV);
    PW.ui.$('repPaymentsCsvBtn').addEventListener('click', PW.exports.exportPaymentsCSV);
    PW.ui.$('repJsonBackupBtn').addEventListener('click', PW.exports.exportJsonBackup);
    PW.ui.$('repCopySummaryBtn').addEventListener('click', async () => {
      const stats = C.computePortfolioStats(PW.state.getMetricsList(), PW.state.data.payments, C.getTodayISO(), 6);
      const txt = [
        `${PW.state.settings.lenderName || 'PennyWise'} — Portfolio Summary (${C.formatDisplayDate(C.getTodayISO())})`,
        `Active Principal: ${C.formatINR(stats.activePrincipal)} (${stats.activeCount} active loans)`,
        `Pending Interest: ${C.formatINR(stats.totalPendingInterest)} (${stats.overdueCount} overdue, ${stats.dueSoonCount} due soon)`,
        `Monthly Yield: ${C.formatINR(stats.monthlyInterestYield)} (${stats.weightedRate}% avg/mo)`,
        `Total Interest Collected: ${C.formatINR(stats.totalInterestCollected)}`,
        `Principal Repaid: ${C.formatINR(stats.totalPrincipalRepaid)} / ${C.formatINR(stats.originalTotalLent)} (${Math.round(stats.principalRecoveryPct)}%)`,
      ].join('\n');
      const ok = await C.copyText(txt);
      PW.ui.showToast(ok ? 'Portfolio summary copied!' : 'Copy failed.', ok ? 'success' : 'error');
    });
    PW.ui.$('repPrintBtn').addEventListener('click', () => window.print());
    ['repScopeSelect', 'repPeriodSelect', 'repFromDate', 'repToDate'].forEach((id) => {
      PW.ui.$(id).addEventListener('change', PW.views.renderStatement);
    });

    // Forms: Loan & Payment
    ['principalInput', 'rateInput', 'startDateInput', 'interestModeInput', 'scheduleInput', 'currencyInput', 'tenureMonthsInput', 'penaltyTypeInput', 'penaltyValueInput', 'graceDaysInput'].forEach((id) => {
      const el = PW.ui.$(id);
      if (el) {
        el.addEventListener('input', PW.modals.updateLoanPreview);
        el.addEventListener('change', PW.modals.updateLoanPreview);
      }
    });
    PW.ui.$('loanForm').addEventListener('submit', PW.modals.handleLoanSubmit);

    PW.ui.$('payTypeInterest').addEventListener('click', () => PW.modals.setPaymentType('interest', null, !PW.ui.$('paymentEditIdInput').value));
    PW.ui.$('payTypePrincipal').addEventListener('click', () => PW.modals.setPaymentType('principal', null, !PW.ui.$('paymentEditIdInput').value));
    if (PW.ui.$('payTypePenalty')) PW.ui.$('payTypePenalty').addEventListener('click', () => PW.modals.setPaymentType('penalty', null, !PW.ui.$('paymentEditIdInput').value));
    PW.ui.$('paymentAmountInput').addEventListener('input', PW.modals.updatePaymentEffect);
    PW.ui.$('alsoSettleInterestCheck').addEventListener('change', PW.modals.updatePaymentEffect);
    if (PW.ui.$('paymentProofInput')) PW.ui.$('paymentProofInput').addEventListener('change', (e) => PW.modals.handlePaymentProofFile(e.target.files?.[0]));
    if (PW.ui.$('removePaymentProofBtn')) PW.ui.$('removePaymentProofBtn').addEventListener('click', () => {
      PW.modals.setPaymentProofPreview('');
      if (PW.ui.$('paymentProofInput')) PW.ui.$('paymentProofInput').value = '';
    });
    PW.ui.$('paymentForm').addEventListener('submit', PW.modals.handlePaymentSubmit);

    // Trash, Audit & Borrower Portal modal buttons
    if (PW.ui.$('histTrashBtn')) PW.ui.$('histTrashBtn').addEventListener('click', () => PW.modals.openTrashModal('payments'));
    if (PW.ui.$('setOpenTrashBtn')) PW.ui.$('setOpenTrashBtn').addEventListener('click', () => PW.modals.openTrashModal('loans'));
    if (PW.ui.$('trashTabLoans')) PW.ui.$('trashTabLoans').addEventListener('click', () => { PW.state.ui.trashTab = 'loans'; PW.modals.renderTrashModal(); });
    if (PW.ui.$('trashTabPayments')) PW.ui.$('trashTabPayments').addEventListener('click', () => { PW.state.ui.trashTab = 'payments'; PW.modals.renderTrashModal(); });
    if (PW.ui.$('emptyTrashBtn')) PW.ui.$('emptyTrashBtn').addEventListener('click', () => {
      PW.ui.openConfirm({
        title: 'Empty Recycle Bin?',
        message: 'Permanently delete all trashed loans and payments? This cannot be undone.',
        label: 'Empty Trash',
        onConfirm: () => {
          PW.state.data.trash = { loans: [], payments: [] };
          PW.state.logAudit('trash_emptied', 'system', '', 'Emptied Recycle Bin permanently');
          PW.state.persistData();
          PW.modals.renderTrashModal();
          render();
          PW.ui.showToast('Recycle Bin emptied.');
        },
      });
    });

    if (PW.ui.$('setOpenAuditBtn')) PW.ui.$('setOpenAuditBtn').addEventListener('click', PW.modals.openAuditModal);
    if (PW.ui.$('exportAuditCsvBtn')) PW.ui.$('exportAuditCsvBtn').addEventListener('click', () => {
      PW.state.ensureV5Containers();
      const csv = C.toCSV(['Timestamp', 'Action', 'Entity Type', 'Entity ID', 'Summary'], PW.state.data.auditLog.map((a) => [a.createdAt, a.action, a.entityType, a.entityId, a.summary]));
      C.downloadFile(csv, `pennywise-audit-${C.getTodayISO()}.csv`, 'text/csv;charset=utf-8');
      PW.ui.showToast('Audit log exported as CSV.', 'success');
    });

    if (PW.ui.$('detailsPortalBtn')) PW.ui.$('detailsPortalBtn').addEventListener('click', () => { if (PW.state.ui.detailsLoanId) PW.modals.openPortalModal(PW.state.ui.detailsLoanId); });
    if (PW.ui.$('generatePortalLinkBtn')) PW.ui.$('generatePortalLinkBtn').addEventListener('click', async () => {
      const loanId = PW.ui.$('portalLoanIdInput').value;
      const loan = PW.state.data.loans.find((l) => l.id === loanId);
      if (!loan || !SYNC) return;
      if (!SYNC.getCurrentUser()) { PW.ui.showToast('Sign in first to generate shareable portal links.', 'error'); return; }
      const days = Number(PW.ui.$('portalExpirySelect').value) || 0;
      const snapshot = PW.modals.buildBorrowerSnapshot(loan);
      const res = await SYNC.createPortalLink(loanId, days, snapshot);
      if (!res.ok) {
        PW.ui.showToast(`Could not create link: ${res.error}`, 'error');
        return;
      }
      const url = PW.modals.buildBorrowerPortalUrl(res.link.token);
      PW.ui.$('portalLinkOutput').value = url;
      PW.ui.$('portalGeneratedBox').classList.remove('hidden');
      const phone = C.normalizePhoneForLink(loan.phone);
      const msg = `Hi ${loan.friendName}, here is your read-only PennyWise loan statement:\n${url}`;
      PW.ui.$('sharePortalWaLink').href = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`;
      PW.state.logAudit('portal_created', 'loan', loanId, `Created read-only portal link for ${loan.friendName} (${days > 0 ? `${days}d` : 'no expiry'})`);
      PW.state.persistData();
      const listRes = await SYNC.listPortalLinks(loanId);
      if (listRes.ok) PW.modals.renderPortalLinksList(listRes.links, loan);
      PW.ui.showToast('Read-only Borrower Portal link created!', 'success');
    });
    if (PW.ui.$('copyPortalLinkBtn')) PW.ui.$('copyPortalLinkBtn').addEventListener('click', async () => {
      const ok = await C.copyText(PW.ui.$('portalLinkOutput').value);
      PW.ui.showToast(ok ? 'Link copied!' : 'Copy failed.', ok ? 'success' : 'error');
    });

    if (PW.ui.$('enablePushBtn')) PW.ui.$('enablePushBtn').addEventListener('click', async () => {
      const noteEl = PW.ui.$('pushStatusNote');
      if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        if (noteEl) noteEl.textContent = 'Web Push is not supported in this browser.';
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        if (noteEl) noteEl.textContent = 'Permission denied. Allow notifications in browser settings.';
        return;
      }
      PW.state.settings.browserNotifications = true;
      PW.state.persistSettings();
      const vapidKey = window.PW && window.PW.cloudConfig && window.PW.cloudConfig.vapidPublicKey;
      if (!vapidKey) {
        if (noteEl) noteEl.textContent = 'Browser alerts enabled! Add your VAPID public key (see supabase/DEPLOYMENT_V5.md) for closed-app background push.';
        PW.ui.showToast('Browser alerts enabled!', 'success');
        return;
      }
      try {
        const reg = await navigator.serviceWorker.ready;
        const pad = '='.repeat((4 - (vapidKey.length % 4)) % 4);
        const b64 = (vapidKey + pad).replace(/-/g, '+').replace(/_/g, '/');
        const raw = atob(b64);
        const keyBytes = Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes });
        if (SYNC && SYNC.getCurrentUser()) await SYNC.savePushSubscription(sub.toJSON());
        if (noteEl) noteEl.textContent = 'Closed-app PWA Push subscribed & active!';
        PW.ui.showToast('PWA Push notifications enabled!', 'success');
      } catch (err) {
        if (noteEl) noteEl.textContent = `Push setup error: ${err.message}`;
      }
    });

    // Details footer buttons
    PW.ui.$('detailsRecordBtn').addEventListener('click', () => { if (PW.state.ui.detailsLoanId) PW.modals.openPaymentModal(PW.state.ui.detailsLoanId, null); });
    PW.ui.$('detailsRemindBtn').addEventListener('click', () => { if (PW.state.ui.detailsLoanId) PW.modals.openReminderModal(PW.state.ui.detailsLoanId); });
    PW.ui.$('detailsEditBtn').addEventListener('click', () => {
      const l = PW.state.data.loans.find((x) => x.id === PW.state.ui.detailsLoanId);
      if (l) { PW.ui.closeModal(PW.ui.$('detailsModal')); PW.modals.openLoanModal(l); }
    });
    PW.ui.$('detailsDeleteBtn').addEventListener('click', () => { if (PW.state.ui.detailsLoanId) PW.modals.deleteLoan(PW.state.ui.detailsLoanId); });
    PW.ui.$('detailsStatementBtn').addEventListener('click', () => {
      const id = PW.state.ui.detailsLoanId;
      PW.ui.closeModal(PW.ui.$('detailsModal'));
      if (id) navigateTo('reports', { reportScope: id });
    });

    // Reminder Modal
    document.querySelectorAll('[data-rem-tone]').forEach((btn) => {
      btn.addEventListener('click', () => { PW.state.ui.reminderTone = btn.dataset.remTone; PW.modals.updateReminderMessage(); });
    });
    PW.ui.$('reminderMessageInput').addEventListener('input', PW.modals.syncReminderLinks);
    PW.ui.$('remCopyBtn').addEventListener('click', async () => {
      const ok = await C.copyText(PW.ui.$('reminderMessageInput').value);
      if (ok && PW.state.ui.reminderLoanId) PW.views.recordReminderDecision(PW.state.ui.reminderLoanId, 'sent', 'copy', { message: PW.ui.$('reminderMessageInput').value });
      PW.ui.showToast(ok ? 'Reminder copied!' : 'Copy failed.', ok ? 'success' : 'error');
    });
    ['remWhatsAppLink', 'remEmailLink', 'remSmsLink'].forEach((id) => {
      PW.ui.$(id).addEventListener('click', () => {
        if (!PW.state.ui.reminderLoanId) return;
        const ch = id === 'remEmailLink' ? 'email' : id === 'remSmsLink' ? 'sms' : 'whatsapp';
        PW.views.recordReminderDecision(PW.state.ui.reminderLoanId, 'sent', ch, { message: PW.ui.$('reminderMessageInput').value });
      });
    });

    // Settings
    PW.ui.$('settingsProfileForm').addEventListener('submit', (e) => {
      e.preventDefault();
      PW.state.settings.lenderName = PW.ui.$('setLenderName').value.trim();
      PW.state.settings.upiId = PW.ui.$('setUpiId').value.trim();
      PW.state.settings.reminderTone = PW.ui.$('setReminderTone').value;
      PW.state.persistSettings();
      PW.ui.showToast('Profile settings saved.', 'success');
    });

    PW.ui.$('settingsPrefsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      PW.state.settings.defaultRate = Math.min(100, Math.max(0.01, C.round2(Number(PW.ui.$('setDefaultRate').value) || 2)));
      PW.state.settings.dueSoonDays = Math.min(14, Math.max(1, Math.round(Number(PW.ui.$('setDueSoonDays').value) || 3)));
      PW.state.settings.defaultPaymentMethod = PW.ui.$('setDefaultMethod').value;
      PW.state.settings.compactNumbers = PW.ui.$('setCompactNumbers').checked;
      if (PW.ui.$('setDailyReminderTime')) PW.state.settings.dailyReminderTime = PW.ui.$('setDailyReminderTime').value || '09:00';

      const wantNotif = PW.ui.$('setBrowserNotifs').checked;
      if (wantNotif && 'Notification' in window) {
        if (Notification.permission === 'default') {
          const perm = await Notification.requestPermission();
          PW.state.settings.browserNotifications = perm === 'granted';
          if (perm !== 'granted') PW.ui.showToast('Browser notification permission was not granted.', 'error');
        } else {
          PW.state.settings.browserNotifications = Notification.permission === 'granted';
        }
      } else {
        PW.state.settings.browserNotifications = false;
      }

      PW.state.persistSettings();
      render();
      PW.ui.showToast('Preferences saved.', 'success');
    });

    PW.ui.$('setAutoLock').addEventListener('change', (e) => {
      PW.state.settings.security.autoLockMinutes = Number(e.target.value);
      PW.state.persistSettings();
      PW.modals.resetIdleLockTimer();
      PW.ui.showToast('Auto-lock timing updated.');
    });

    PW.ui.$('setupPinBtn').addEventListener('click', () => { PW.ui.$('pinSetupForm').reset(); PW.ui.$('pinSetupError').textContent = ''; PW.ui.$('pinSetupTitle').textContent = 'Enable App Lock PIN'; PW.ui.openModal(PW.ui.$('pinSetupModal')); });
    PW.ui.$('changePinBtn').addEventListener('click', () => { PW.ui.$('pinSetupForm').reset(); PW.ui.$('pinSetupError').textContent = ''; PW.ui.$('pinSetupTitle').textContent = 'Change App Lock PIN'; PW.ui.openModal(PW.ui.$('pinSetupModal')); });
    PW.ui.$('disablePinBtn').addEventListener('click', () => {
      PW.ui.openConfirm({
        title: 'Disable PIN Lock?',
        message: 'Anyone opening PennyWise in this browser will be able to view your ledger without a PIN.',
        label: 'Disable PIN',
        onConfirm: () => {
          PW.state.settings.security = { pinEnabled: false, pinSalt: '', pinHash: '', pinLength: 4, pinAlgo: 'pbkdf2-sha256-v1', pinIterations: 100000, failedAttempts: 0, lockoutUntil: 0, autoLockMinutes: 5 };
          PW.state.persistSettings();
          PW.modals.resetIdleLockTimer();
          render();
          PW.ui.showToast('PIN lock disabled.');
        },
      });
    });

    PW.ui.$('pinSetupForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pin = PW.ui.$('newPinInput').value.trim();
      const conf = PW.ui.$('confirmPinInput').value.trim();
      if (!/^\d{4}$|^\d{6}$/.test(pin)) {
        PW.ui.$('pinSetupError').textContent = 'PIN must be exactly 4 or 6 digits.';
        return;
      }
      if (pin !== conf) {
        PW.ui.$('pinSetupError').textContent = 'PINs do not match.';
        return;
      }
      let rec;
      try {
        rec = await C.createPinRecord(pin);
      } catch (err) {
        PW.ui.$('pinSetupError').textContent = err.message || 'Could not enable PIN lock in this browser.';
        return;
      }
      PW.state.settings.security.pinEnabled = true;
      PW.state.settings.security.pinSalt = rec.pinSalt;
      PW.state.settings.security.pinHash = rec.pinHash;
      PW.state.settings.security.pinLength = rec.pinLength;
      PW.state.settings.security.pinAlgo = rec.pinAlgo;
      PW.state.settings.security.pinIterations = rec.pinIterations;
      PW.state.settings.security.failedAttempts = 0;
      PW.state.settings.security.lockoutUntil = 0;
      PW.state.persistSettings();
      PW.modals.resetIdleLockTimer();
      PW.ui.closeModal(PW.ui.$('pinSetupModal'));
      render();
      PW.ui.showToast('PIN lock enabled!', 'success');
    });

    // Data & Backup actions
    PW.ui.$('setExportJsonBtn').addEventListener('click', PW.exports.exportJsonBackup);
    PW.ui.$('importFileInput').addEventListener('change', (e) => PW.exports.handleImportFile(e.target.files?.[0]));
    PW.ui.$('importMergeBtn').addEventListener('click', () => PW.exports.applyImport('merge'));
    PW.ui.$('importReplaceBtn').addEventListener('click', () => PW.exports.applyImport('replace'));
    PW.ui.$('undoImportBtn').addEventListener('click', () => {
      const snap = C.loadPreImportSnapshot();
      if (!snap) return;
      PW.ui.openConfirm({
        title: 'Undo last import?',
        message: `Restore the snapshot saved on ${C.formatDisplayDate(snap.savedAt.slice(0, 10))} (${snap.loans.length} loans, ${snap.payments.length} payments)?`,
        label: 'Restore Snapshot',
        onConfirm: () => {
          PW.state.ensureV5Containers();
          const prevAudit = PW.state.data.auditLog;
          PW.state.data = {
            loans: snap.loans,
            payments: snap.payments,
            reminders: snap.reminders || [],
            trash: snap.trash || { loans: [], payments: [] },
            auditLog: C.appendAudit(prevAudit, 'import_undone', 'system', '', `Restored pre-import snapshot (${snap.loans.length} loans, ${snap.payments.length} payments)`),
          };
          PW.state.persistData();
          C.clearPreImportSnapshot();
          render();
          PW.ui.showToast('Previous data restored.', 'success');
        },
      });
    });

    PW.ui.$('clearAllDataBtn').addEventListener('click', () => {
      PW.ui.openConfirm({
        title: 'Clear all data?',
        message: 'Permanently delete all loans and payment history from this browser? Consider exporting a JSON backup first.',
        label: 'Clear Everything',
        onConfirm: () => {
          const oldLoans = PW.state.data.loans.map((l) => l.id);
          const oldPays = PW.state.data.payments.map((p) => p.id);
          const oldRems = (PW.state.data.reminders || []).map((r) => r.id);
          oldLoans.forEach((id) => { if (SYNC) SYNC.markDirty({ type: 'loan', id }); });
          oldPays.forEach((id) => { if (SYNC) SYNC.markDirty({ type: 'payment', id }); });
          oldRems.forEach((id) => { if (SYNC) SYNC.markDirty({ type: 'reminder', id }); });
          PW.state.data = {
            loans: [],
            payments: [],
            reminders: [],
            trash: { loans: [], payments: [] },
            auditLog: C.appendAudit([], 'all_data_cleared', 'system', '', `Cleared all data (${oldLoans.length} loans, ${oldPays.length} payments)`),
          };
          PW.state.persistData();
          render();
          PW.ui.showToast('All data cleared.');
        },
      });
    });

    PW.ui.$('confirmActionBtn').addEventListener('click', () => {
      const cb = PW.state.ui.confirmCallback;
      PW.state.ui.confirmCallback = null;
      PW.ui.closeModal(PW.ui.$('confirmModal'));
      if (typeof cb === 'function') cb();
    });

    window.addEventListener('resize', () => {
      if (PW.state.ui.activeView === 'loans') PW.views.renderLoans(PW.state.getMetricsList());
    });
  }

  // --- Boot ---

  function boot() {
    // Start cleanly in guest/local namespace; never load another user's cached records
    C.setActiveUser(null);
    PW.state.data = C.loadData(null);
    PW.state.ensureV5Containers();
    PW.state.settings = C.loadSettings(null);
    PW.ui.populateStaticSelects();
    bindEvents();

    const hash = (location.hash || '').replace('#', '').toLowerCase();
    if (PW.state.VIEW_TITLES[hash]) PW.state.ui.activeView = hash;
    else PW.state.ui.activeView = 'dashboard';

    render();

    if (hash === 'new-loan') {
      PW.state.ui.activeView = 'loans';
      render();
      PW.modals.openLoanModal(null);
    }

    if (PW.state.settings.security.pinEnabled) {
      PW.modals.showLockScreen();
    }

    if (PW.state.data.loadError) {
      PW.ui.showToast('Warning: some saved data could not be parsed.', 'error');
    }

    // Initialize Supabase Auth & isolated per-user sync non-blockingly
    if (SYNC) {
      SYNC.setListeners({
        onAuthChange: (user, event) => {
          if (user) PW.modals.closeAuthOverlay();
          // Skip forced double-reset if activateUserContext already owns this user
          if (user && C.getActiveUserId() === user.id && event === 'SIGNED_IN') return;
          if (!user && C.getActiveUserId() === null && event === 'SIGNED_OUT') return;
          PW.state.activateUserContext(user, { force: event !== 'SIGNED_IN' && event !== 'SIGNED_OUT' });
        },
        onPasswordRecovery: () => {
          PW.modals.openAuthOverlay('recovery');
        },
        onSyncStatus: (st) => {
          PW.state.syncState = st;
          PW.state.updateSyncPillUI();
          if (PW.state.ui.activeView === 'settings') PW.views.renderSettings();
        },
        onRemoteData: (targetUserId) => {
          if (targetUserId && targetUserId !== C.getActiveUserId()) return;
          PW.state.runCloudSync(false);
        },
      });
      setTimeout(async () => {
        const res = await SYNC.initClient();
        if (res.ready && res.user) {
          await PW.state.activateUserContext(res.user);
        }
      }, 150);
    }
  }

  PW.app = Object.assign(PW.app || {}, {
    navigateTo,
    render,
    bindEvents,
    boot,
  });

  boot();
})();
