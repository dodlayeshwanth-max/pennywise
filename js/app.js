/* PennyWise v2 — Application Controller */
(function () {
  'use strict';

  const C = window.PW.core;
  const CH = window.PW.charts;
  const SYNC = window.PW.sync;
  const EPS = C.EPS;

  const VIEW_TITLES = {
    dashboard: 'Dashboard',
    loans: 'Loans',
    history: 'Payments',
    automations: 'Automations',
    analytics: 'Analytics',
    reports: 'Reports',
    settings: 'Settings',
  };

  let data = { loans: [], payments: [], reminders: [], trash: { loans: [], payments: [] }, auditLog: [] };
  let settings = C.normalizeSettings(null);
  let syncState = { status: 'unconfigured', message: 'Local', lastSyncAt: null, user: null };
  let syncTimer = null;
  let idleLockTimer = null;

  let ui = {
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
  };

  function ensureV5Containers() {
    if (!Array.isArray(data.reminders)) data.reminders = [];
    if (!data.trash || typeof data.trash !== 'object') data.trash = { loans: [], payments: [] };
    if (!Array.isArray(data.trash.loans)) data.trash.loans = [];
    if (!Array.isArray(data.trash.payments)) data.trash.payments = [];
    if (!Array.isArray(data.auditLog)) data.auditLog = [];
  }

  function logAudit(action, entityType, entityId, summary, details) {
    ensureV5Containers();
    data.auditLog = C.appendAudit(data.auditLog, action, entityType, entityId, summary, details);
  }

  function getTrashTotalCount() {
    ensureV5Containers();
    return data.trash.loans.length + data.trash.payments.length;
  }

  function modeLabel(mode) {
    switch (mode) {
      case 'flat': return 'Flat';
      case 'daily': return 'Daily';
      case 'compound': return 'Compound';
      case 'emi': return 'EMI';
      default: return 'Simple';
    }
  }

  function fmtLoanMoney(amount, loan, allowCompact) {
    const code = (loan && loan.currency) || 'INR';
    return C.formatMoneyCurrency(amount, code, allowCompact && settings.compactNumbers ? { compact: true } : null);
  }

  const $ = (id) => document.getElementById(id);

  // Reusable crisp icons
  const ICON = {
    pay: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="1" x2="12" y2="23"></line><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path></svg>`,
    bell: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>`,
    edit: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>`,
    trash: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6M14 11v6"></path></svg>`,
    receipt: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"></path><path d="M8 7h8M8 11h8M8 15h5"></path></svg>`,
    cal: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>`,
    check: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`,
    eye: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`,
    reverse: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path></svg>`,
  };

  function fmtMoney(amount, allowCompact) {
    return C.formatINR(amount, allowCompact && settings.compactNumbers ? { compact: true } : null);
  }

  function clearTransientUI() {
    ui.loanFilter = 'active';
    ui.loanCategory = 'all';
    ui.loanSearch = '';
    ui.histType = 'all';
    ui.histFriend = 'all';
    ui.histMethod = 'all';
    ui.histRange = 'all';
    ui.histSearch = '';
    ui.detailsLoanId = null;
    ui.reminderLoanId = null;
    ui.pendingImport = null;
    ui.confirmCallback = null;
    ui.backupBannerDismissed = false;
    ui.browserNotifSentKey = '';
    ui.pinBuffer = '';
    ui.hiddenAt = null;

    if ($('loanSearchInput')) $('loanSearchInput').value = '';
    if ($('loanCategoryFilter')) $('loanCategoryFilter').value = 'all';
    if ($('histSearchInput')) $('histSearchInput').value = '';
    if ($('histMethodFilter')) $('histMethodFilter').value = 'all';
    if ($('histRangeFilter')) $('histRangeFilter').value = 'all';
    if ($('repScopeSelect')) $('repScopeSelect').value = 'all';

    // Close any open modals or drawers from the previous account
    document.querySelectorAll('.modal-backdrop, .drawer-backdrop').forEach((el) => el.classList.add('hidden'));
    document.body.style.overflow = '';
  }

  function resetInMemoryState() {
    if (syncTimer) {
      clearTimeout(syncTimer);
      syncTimer = null;
    }
    data = { loans: [], payments: [], reminders: [], trash: { loans: [], payments: [] }, auditLog: [] };
    settings = C.normalizeSettings(null);
    clearTransientUI();
    hideLockScreen();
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
      data = C.loadData(nextUid);
      ensureV5Containers();
      settings = C.loadSettings(nextUid);
      render();
      if (settings.security.pinEnabled) {
        showLockScreen();
      }
      await runCloudSync(Boolean(opts && opts.showFeedback));
    } else {
      C.setActiveUser(null);
      data = C.loadData(null);
      ensureV5Containers();
      settings = C.loadSettings(null);
      render();
      if (settings.security.pinEnabled) {
        showLockScreen();
      }
    }
  }

  function persistData(deleteInfo) {
    const uid = C.getActiveUserId();
    if (!C.saveData(data, uid)) {
      showToast('Could not save data (browser storage may be full).', 'error');
      return;
    }
    if (SYNC && uid) {
      SYNC.markDirty(deleteInfo, uid);
      scheduleCloudSync();
    }
  }

  function persistSettings() {
    const uid = C.getActiveUserId();
    C.saveSettings(settings, uid);
    if (SYNC && uid) {
      SYNC.markDirty(null, uid);
      scheduleCloudSync();
    }
  }

  function scheduleCloudSync() {
    const uid = C.getActiveUserId();
    if (!SYNC || !SYNC.getCurrentUser() || !uid) return;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => runCloudSync(false), 650);
  }

  async function runCloudSync(showFeedback) {
    const currentCloudUser = SYNC ? SYNC.getCurrentUser() : null;
    const requestUid = C.getActiveUserId();
    if (!SYNC || !currentCloudUser || !requestUid || currentCloudUser.id !== requestUid) return;

    const res = await SYNC.syncAll(data, settings, requestUid);

    // Discard stale responses if user logged out or switched accounts mid-sync
    if (C.getActiveUserId() !== requestUid) return;

    if (res.ok && res.data) {
      ensureV5Containers();
      const prevTrash = data.trash;
      let nextAudit = data.auditLog;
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
      data = {
        loans: res.data.loans.map(C.normalizeLoan).filter(Boolean),
        payments: res.data.payments.map(C.normalizePayment).filter(Boolean),
        reminders: res.data.reminders.map(C.normalizeReminder).filter(Boolean),
        trash: prevTrash,
        auditLog: nextAudit,
      };
      C.saveData(data, requestUid);
      if (res.settings) {
        settings = C.normalizeSettings(res.settings);
        C.saveSettings(settings, requestUid);
      }
      render();
      if (Array.isArray(res.conflicts) && res.conflicts.length > 0) {
        showToast(`Resolved ${res.conflicts.length} concurrent edit(s) using field-level merge.`, 'success');
      } else if (showFeedback) {
        showToast('All devices synced!', 'success');
      }
    } else if (showFeedback && res.error) {
      showToast(`Sync failed: ${res.error}`, 'error');
    }
  }

  function updateSyncPillUI() {
    const pill = $('syncStatusBtn');
    const txt = $('syncStatusText');
    if (!pill || !txt) return;
    pill.classList.remove('is-synced', 'is-syncing', 'is-error', 'is-signed-out');
    switch (syncState.status) {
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
    return data.loans.map((loan) => C.computeLoanMetrics(loan, data.payments, today, settings.dueSoonDays));
  }

  function populateStaticSelects() {
    const catOpts = C.CATEGORIES.map((c) => `<option value="${C.escapeHtml(c)}">${C.escapeHtml(c)}</option>`).join('');
    $('categoryInput').innerHTML = catOpts;
    $('loanCategoryFilter').innerHTML = `<option value="all">All categories</option>${catOpts}`;

    const methodOpts = C.PAYMENT_METHODS.map((m) => `<option value="${C.escapeHtml(m)}">${C.escapeHtml(m)}</option>`).join('');
    $('paymentMethodInput').innerHTML = methodOpts;
    $('setDefaultMethod').innerHTML = methodOpts;
    $('histMethodFilter').innerHTML = `<option value="all">All methods</option>${methodOpts}`;
  }

  // --- Navigation ---

  function navigateTo(view, opts) {
    if (!VIEW_TITLES[view]) view = 'dashboard';
    ui.activeView = view;
    if (opts && opts.loanFilter) ui.loanFilter = opts.loanFilter;
    if (opts && opts.reportScope) {
      render();
      $('repScopeSelect').value = opts.reportScope;
      renderStatement();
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
    const allMetrics = getMetricsList();
    const stats = C.computePortfolioStats(allMetrics, data.payments, todayISO, ui.analyticsMonths);
    const dashStats = ui.analyticsMonths === 6 ? stats : C.computePortfolioStats(allMetrics, data.payments, todayISO, 6);
    const notifs = C.generateNotifications(allMetrics, settings, todayISO, data.reminders);
    const approvals = C.getPendingApprovals(allMetrics, data.reminders, todayISO);
    const unreadNotifs = notifs.filter((n) => !n.read).length;

    // Header & Nav state
    $('pageTitle').textContent = VIEW_TITLES[ui.activeView] || 'Dashboard';
    $('todayLabel').textContent = C.formatTodayWeekday();
    $('sideLoansBadge').textContent = stats.activeCount;
    const apBadge = $('sideApprovalsBadge');
    if (apBadge) {
      apBadge.textContent = approvals.length;
      apBadge.classList.toggle('hidden', approvals.length === 0);
    }
    updateSyncPillUI();

    $('sideCollectionRate').textContent = `${Math.round(stats.interestCollectionRate)}%`;
    $('sideCollectionBar').style.width = `${stats.interestCollectionRate}%`;
    $('sideHealthSub').textContent =
      stats.activeCount === 0
        ? 'Local · Private · Offline-ready'
        : `${stats.overdueCount} overdue · ${stats.dueSoonCount} due soon`;

    // Lock buttons visibility
    const hasPin = settings.security.pinEnabled;
    $('headerLockBtn').classList.toggle('hidden', !hasPin);
    $('sideLockBtn').classList.toggle('hidden', !hasPin);
    $('moreLockBtn').classList.toggle('hidden', !hasPin);

    // Notification badge
    const badge = $('notifBadge');
    badge.textContent = unreadNotifs > 9 ? '9+' : String(unreadNotifs);
    badge.classList.toggle('hidden', unreadNotifs === 0);

    // Active nav highlight
    document.querySelectorAll('[data-nav]').forEach((el) => {
      el.classList.toggle('active', el.dataset.nav === ui.activeView);
    });
    const moreBtn = $('mobileMoreBtn');
    if (moreBtn) {
      moreBtn.classList.toggle('active', ui.activeView === 'automations' || ui.activeView === 'reports' || ui.activeView === 'settings');
    }

    // View visibility
    Object.keys(VIEW_TITLES).forEach((key) => {
      const panel = $(`view-${key}`);
      if (panel) panel.classList.toggle('hidden', key !== ui.activeView);
    });

    // Subtle backup banner if > 30 days since last export and user has loans
    const lastBk = settings.lastBackupAt ? settings.lastBackupAt.slice(0, 10) : null;
    const daysSinceBk = lastBk ? C.diffDays(lastBk, todayISO) : 999;
    const showBkBanner = !ui.backupBannerDismissed && data.loans.length > 0 && daysSinceBk >= 30 && ui.activeView === 'dashboard';
    $('backupBanner').classList.toggle('hidden', !showBkBanner);
    if (showBkBanner) {
      $('backupBannerText').textContent = lastBk
        ? `It's been ${daysSinceBk} days since your last backup.`
        : 'Protect your records — export a free JSON backup anytime.';
    }

    // Render active view
    if (ui.activeView === 'dashboard') renderDashboard(allMetrics, dashStats, approvals);
    else if (ui.activeView === 'loans') renderLoans(allMetrics);
    else if (ui.activeView === 'history') renderHistory();
    else if (ui.activeView === 'automations') renderAutomations(allMetrics, approvals);
    else if (ui.activeView === 'analytics') renderAnalytics(allMetrics, stats);
    else if (ui.activeView === 'reports') renderReports(allMetrics);
    else if (ui.activeView === 'settings') renderSettings();

    // Keep notification drawer synced if open
    if (!$('notifDrawer').classList.contains('hidden')) {
      renderNotificationsDrawer(notifs);
    }

    // Optional browser notification (once per session when new overdue/due-soon exist)
    maybeSendBrowserNotification(notifs);
  }

  // --- VIEW 1: DASHBOARD ---

  function renderDashboard(allMetrics, stats, approvals) {
    $('kpiActivePrincipal').textContent = fmtMoney(stats.activePrincipal, true);
    $('kpiActivePrincipalMeta').textContent =
      stats.activeCount === 0
        ? stats.settledCount > 0 ? `All ${stats.settledCount} loans settled` : 'No active loans yet'
        : `${stats.activeCount} active · ${fmtMoney(stats.totalPrincipalRepaid, true)} repaid`;

    $('kpiPendingInterest').textContent = fmtMoney(stats.totalPendingInterest, true);
    const pendingCard = $('kpiPendingCard');
    pendingCard.classList.remove('has-overdue', 'has-pending');
    if (stats.overdueCount > 0) {
      pendingCard.classList.add('has-overdue');
      $('kpiPendingInterestMeta').textContent = `${stats.overdueCount} overdue ${stats.overdueCount === 1 ? 'loan' : 'loans'}`;
    } else if (stats.totalPendingInterest > EPS) {
      pendingCard.classList.add('has-pending');
      $('kpiPendingInterestMeta').textContent = 'Awaiting collection';
    } else if (stats.dueSoonCount > 0) {
      $('kpiPendingInterestMeta').textContent = `${stats.dueSoonCount} due within ${settings.dueSoonDays}d`;
    } else {
      $('kpiPendingInterestMeta').textContent = 'All caught up';
    }

    $('kpiMonthlyYield').textContent = fmtMoney(stats.monthlyInterestYield, true);
    $('kpiMonthlyYieldMeta').textContent = `${stats.weightedRate}% weighted avg / mo`;

    $('kpiInterestCollected').textContent = fmtMoney(stats.totalInterestCollected, true);
    $('kpiInterestCollectedMeta').textContent = `This month: ${fmtMoney(stats.thisMonthInterest, true)}`;

    const strip = $('dashAlertStrip');
    if (stats.overdueCount > 0 || stats.dueSoonCount > 0) {
      strip.classList.remove('hidden');
      strip.classList.toggle('is-overdue', stats.overdueCount > 0);
      const parts = [];
      if (stats.overdueCount > 0) parts.push(`${stats.overdueCount} overdue`);
      if (stats.dueSoonCount > 0) parts.push(`${stats.dueSoonCount} due within ${settings.dueSoonDays} days`);
      $('dashAlertText').textContent = parts.join(' · ');
      $('dashAlertBtn').dataset.targetFilter = stats.overdueCount > 0 ? 'overdue' : 'due-soon';
    } else {
      strip.classList.add('hidden');
    }

    const apBanner = $('dashApprovalBanner');
    if (apBanner) {
      const count = (approvals || []).length;
      apBanner.classList.toggle('hidden', count === 0);
      if (count > 0) {
        $('dashApprovalText').textContent = `${count} selective reminder${count === 1 ? '' : 's'} waiting for your permission before sending`;
      }
    }

    if (allMetrics.length === 0) {
      $('dashEmptyState').classList.remove('hidden');
      $('dashMainGrid').classList.add('hidden');
      return;
    }

    $('dashEmptyState').classList.add('hidden');
    $('dashMainGrid').classList.remove('hidden');

    CH.renderBarChart(
      $('dashBarChart'),
      stats.monthlySeries,
      [
        { key: 'expected', label: 'Expected', color: '#cbd5cd' },
        { key: 'interest', label: 'Collected', color: '#0f6b4d' },
      ],
      'Interest accrual and collections will appear here once cycles complete.'
    );

    $('dashHealthPanel').innerHTML = `
      <div class="health-stat">
        <span>Overdue Loans</span>
        <strong class="tabular ${stats.overdueCount > 0 ? 'text-danger' : ''}">${stats.overdueCount}</strong>
      </div>
      <div class="health-stat">
        <span>Due Soon (≤${settings.dueSoonDays}d)</span>
        <strong class="tabular ${stats.dueSoonCount > 0 ? 'text-warning' : ''}">${stats.dueSoonCount}</strong>
      </div>
      <div class="health-stat">
        <span>On Track</span>
        <strong class="tabular text-emerald">${stats.onTrackCount}</strong>
      </div>
      <div class="health-stat">
        <span>Settled Loans</span>
        <strong class="tabular">${stats.settledCount}</strong>
      </div>
      <div class="health-stat health-full">
        <div class="progress-label-row" style="margin-bottom:6px;">
          <span>Principal Recovery (${fmtMoney(stats.totalPrincipalRepaid, true)} of ${fmtMoney(stats.originalTotalLent, true)})</span>
          <strong class="tabular">${Math.round(stats.principalRecoveryPct)}%</strong>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${stats.principalRecoveryPct}%"></div></div>
      </div>
    `;

    // Action Queue: top 5 active loans sorted by urgency
    const queue = allMetrics
      .filter((m) => !m.isSettled)
      .sort((a, b) => {
        const r = (m) => (m.status === 'overdue' ? 0 : m.status === 'interest-only' ? 1 : m.status === 'due-soon' ? 2 : 3);
        return r(a) - r(b) || (a.daysUntilDue ?? 999) - (b.daysUntilDue ?? 999);
      })
      .slice(0, 5);

    $('dashActionQueue').innerHTML =
      queue.length === 0
        ? '<div class="feed-empty">Every loan is fully settled!</div>'
        : queue
            .map((m) => {
              const pal = C.getAvatarPalette(m.loan.friendName);
              const amt = m.pendingInterest > EPS ? m.pendingInterest : m.monthlyInterest;
              return `
                <div class="feed-row">
                  <div class="feed-left">
                    <div class="avatar avatar-sm" style="background:${pal.bg};color:${pal.fg}">${C.escapeHtml(C.getInitials(m.loan.friendName))}</div>
                    <div class="feed-meta">
                      <div class="feed-title">${C.escapeHtml(m.loan.friendName)}</div>
                      <div class="feed-sub">
                        <span class="status-badge ${m.badgeClass}" style="padding:1px 6px;font-size:0.65rem;">${C.escapeHtml(m.badgeText)}</span>
                        · ${C.formatINR(amt)}
                      </div>
                    </div>
                  </div>
                  <div class="feed-right">
                    <button type="button" class="icon-action" data-action="remind" data-id="${C.escapeHtml(m.loan.id)}" title="Send reminder" aria-label="Send reminder">${ICON.bell}</button>
                    <button type="button" class="btn btn-primary btn-sm" data-action="record" data-id="${C.escapeHtml(m.loan.id)}">Pay</button>
                  </div>
                </div>
              `;
            })
            .join('');

    // Recent Activity: latest 5 payments
    const loanMap = new Map(data.loans.map((l) => [l.id, l]));
    const recent = data.payments
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''))
      .slice(0, 5);

    $('dashRecentActivity').innerHTML =
      recent.length === 0
        ? '<div class="feed-empty">No payments recorded yet.</div>'
        : recent
            .map((p) => {
              const loan = loanMap.get(p.loanId);
              const name = loan ? loan.friendName : 'Deleted loan';
              const isInt = p.type === 'interest';
              const isPen = p.type === 'penalty';
              const pillCls = p.reversed ? 'type-reversed' : isPen ? 'type-penalty' : isInt ? 'type-interest' : 'type-principal';
              const pillLbl = p.reversed ? 'Rev' : isPen ? 'Pen' : isInt ? 'Int' : 'Prin';
              return `
                <div class="feed-row ${p.reversed ? 'row-reversed' : ''}">
                  <div class="feed-left">
                    <span class="type-pill ${pillCls}">${pillLbl}</span>
                    <div class="feed-meta">
                      <div class="feed-title">${C.escapeHtml(name)}</div>
                      <div class="feed-sub">${C.formatDisplayDate(p.date)} · ${C.escapeHtml(p.method || 'UPI')}</div>
                    </div>
                  </div>
                  <div class="feed-right">
                    <span class="feed-amount tabular ${isInt && !p.reversed ? 'text-emerald' : ''}">${fmtLoanMoney(p.amount, loan)}</span>
                    <button type="button" class="icon-action" data-action="receipt" data-id="${C.escapeHtml(p.id)}" title="View receipt" aria-label="View receipt">${ICON.receipt}</button>
                  </div>
                </div>
              `;
            })
            .join('');
  }

  // --- VIEW 2: LOANS ---

  function renderLoans(allMetrics) {
    const active = allMetrics.filter((m) => !m.isSettled);
    const overdue = active.filter((m) => m.status === 'overdue');
    const dueSoon = active.filter((m) => m.status === 'due-soon');
    const settled = allMetrics.filter((m) => m.isSettled);

    $('pillCountActive').textContent = active.length;
    $('pillCountOverdue').textContent = overdue.length;
    $('pillCountDueSoon').textContent = dueSoon.length;
    $('pillCountSettled').textContent = settled.length;
    $('pillCountAll').textContent = allMetrics.length;

    document.querySelectorAll('[data-loan-filter]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.loanFilter === ui.loanFilter);
    });

    const isTable = settings.loansLayout === 'table';
    $('layoutCardsBtn').classList.toggle('active', !isTable);
    $('layoutTableBtn').classList.toggle('active', isTable);

    if (allMetrics.length === 0) {
      $('loansToolbar').classList.add('hidden');
      $('loansGrid').classList.add('hidden');
      $('loansTableWrap').classList.add('hidden');
      $('loansEmptyAll').classList.remove('hidden');
      $('loansEmptyFiltered').classList.add('hidden');
      return;
    }

    $('loansToolbar').classList.remove('hidden');
    $('loansEmptyAll').classList.add('hidden');

    let list = allMetrics;
    if (ui.loanFilter === 'active') list = active;
    else if (ui.loanFilter === 'overdue') list = overdue;
    else if (ui.loanFilter === 'due-soon') list = dueSoon;
    else if (ui.loanFilter === 'settled') list = settled;

    if (ui.loanCategory !== 'all') {
      list = list.filter((m) => m.loan.category === ui.loanCategory);
    }

    const q = ui.loanSearch.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (m) =>
          m.loan.friendName.toLowerCase().includes(q) ||
          (m.loan.phone && m.loan.phone.toLowerCase().includes(q)) ||
          (m.loan.category && m.loan.category.toLowerCase().includes(q)) ||
          (m.loan.note && m.loan.note.toLowerCase().includes(q))
      );
    }

    list = list.slice().sort((a, b) => {
      switch (ui.loanSort) {
        case 'pending': return b.pendingInterest - a.pendingInterest || b.remainingPrincipal - a.remainingPrincipal;
        case 'principal': return b.remainingPrincipal - a.remainingPrincipal;
        case 'yield': return b.monthlyInterest - a.monthlyInterest;
        case 'start': return b.loan.startDate.localeCompare(a.loan.startDate);
        case 'name': return a.loan.friendName.localeCompare(b.loan.friendName);
        case 'urgency':
        default: {
          const r = (m) => (m.status === 'overdue' ? 0 : m.status === 'interest-only' ? 1 : m.status === 'due-soon' ? 2 : m.status === 'on-track' ? 3 : 4);
          return r(a) - r(b) || (a.daysUntilDue ?? 999) - (b.daysUntilDue ?? 999) || a.loan.friendName.localeCompare(b.loan.friendName);
        }
      }
    });

    if (list.length === 0) {
      $('loansGrid').classList.add('hidden');
      $('loansTableWrap').classList.add('hidden');
      $('loansEmptyFiltered').classList.remove('hidden');
      $('loansEmptyFilteredText').textContent = q
        ? `No loans match "${ui.loanSearch.trim()}".`
        : 'No loans found for the selected filter.';
      return;
    }

    $('loansEmptyFiltered').classList.add('hidden');

    if (isTable && window.innerWidth >= 720) {
      $('loansGrid').classList.add('hidden');
      $('loansTableWrap').classList.remove('hidden');
      $('loansTableBody').innerHTML = list.map(renderLoanRowHTML).join('');
    } else {
      $('loansTableWrap').classList.add('hidden');
      $('loansGrid').classList.remove('hidden');
      $('loansGrid').innerHTML = list.map(renderLoanCardHTML).join('');
    }
  }

  function renderLoanCardHTML(m) {
    const { loan } = m;
    const pal = C.getAvatarPalette(loan.friendName);
    const pendingCls = m.pendingInterest > EPS ? (m.status === 'overdue' ? 'text-danger' : 'text-warning') : '';

    let dueLine = '';
    if (m.isSettled) {
      dueLine = `<div class="due-row"><div class="due-date-info">${ICON.check}<span>Fully settled · <strong>${C.formatINR(m.totalInterestPaid)}</strong> earned</span></div></div>`;
    } else if (m.status === 'overdue') {
      dueLine = `<div class="due-row"><div class="due-date-info">${ICON.cal}<span><strong>${C.pluralDays(m.daysUntilDue)} overdue</strong> (${C.formatDisplayDate(m.nextDueDate)})</span></div>${m.unpaidCycleCount > 1 ? `<span class="due-note">${m.unpaidCycleCount} mo</span>` : ''}</div>`;
    } else if (!m.nextDueDate) {
      dueLine = `<div class="due-row"><div class="due-date-info">${ICON.check}<span>${C.escapeHtml(m.badgeText)}</span></div>${m.advanceInterest > EPS ? `<span class="due-note text-emerald">+${C.formatINR(m.advanceInterest)} adv</span>` : ''}</div>`;
    } else {
      dueLine = `<div class="due-row"><div class="due-date-info">${ICON.cal}<span>${m.daysUntilDue === 0 ? 'Due today' : 'Next due'}: <strong>${C.formatDisplayDate(m.nextDueDate)}</strong></span></div>${m.advanceInterest > EPS ? `<span class="due-note text-emerald">+${C.formatINR(m.advanceInterest)} adv</span>` : ''}</div>`;
    }

    const progress =
      m.totalPrincipalRepaid > EPS && !m.isSettled
        ? `<div class="progress-wrap"><div class="progress-label-row"><span>Principal repaid</span><span class="tabular">${Math.round(m.repaidPct)}% (${C.formatINR(m.totalPrincipalRepaid)})</span></div><div class="progress-track"><div class="progress-fill" style="width:${m.repaidPct}%"></div></div></div>`
        : '';

    return `
      <article class="loan-card status-${m.status}">
        <div class="loan-card-header">
          <div class="friend-info">
            <div class="avatar" style="background:${pal.bg};color:${pal.fg}">${C.escapeHtml(C.getInitials(loan.friendName))}</div>
            <div class="friend-meta">
              <h3 class="friend-name">${C.escapeHtml(loan.friendName)}</h3>
              <p class="friend-sub">
                <span class="tag-pill tabular">${loan.rate}%/mo</span>
                <span class="tag-pill">${C.escapeHtml(loan.category || 'Personal')}</span>
                ${loan.interestMode && loan.interestMode !== 'reducing' ? `<span class="tag-pill tag-mode">${modeLabel(loan.interestMode)}</span>` : ''}
                ${loan.schedule && loan.schedule !== 'monthly' ? `<span class="tag-pill">${C.escapeHtml(loan.schedule)}</span>` : ''}
              </p>
            </div>
          </div>
          <span class="status-badge ${m.badgeClass}">
            ${m.status === 'overdue' || m.status === 'due-soon' ? '<span class="badge-dot"></span>' : ''}
            ${C.escapeHtml(m.badgeText)}
          </span>
        </div>

        <div class="loan-metrics">
          <div class="metric">
            <span class="metric-label">${m.isSettled ? 'Original' : 'Principal'}</span>
            <span class="metric-value tabular">${fmtLoanMoney(m.isSettled ? m.originalPrincipal : m.remainingPrincipal, loan)}</span>
            ${m.totalPrincipalRepaid > EPS && !m.isSettled ? `<span class="metric-sub tabular">of ${fmtLoanMoney(m.originalPrincipal, loan)}</span>` : `<span class="metric-sub">${C.formatShortDate(loan.startDate)}</span>`}
          </div>
          <div class="metric">
            <span class="metric-label">${loan.interestMode === 'emi' ? 'Monthly EMI' : 'Period Int.'}</span>
            <span class="metric-value tabular">${fmtLoanMoney(loan.interestMode === 'emi' ? m.emiAmount : (m.isSettled ? m.originalMonthlyInterest : m.monthlyInterest), loan)}</span>
            <span class="metric-sub">${C.escapeHtml(loan.schedule || 'monthly')}</span>
          </div>
          <div class="metric">
            <span class="metric-label">${m.pendingPenalty > EPS ? 'Pending (+Pen)' : 'Pending'}</span>
            <span class="metric-value tabular ${pendingCls}">${fmtLoanMoney(C.addMoney(m.pendingInterest, m.pendingPenalty || 0), loan)}</span>
            <span class="metric-sub tabular">${fmtLoanMoney(m.totalInterestPaid, loan)} paid</span>
          </div>
        </div>

        ${dueLine}
        ${progress}

        <div class="loan-card-actions">
          ${
            m.isSettled
              ? `<button type="button" class="btn btn-secondary btn-sm btn-record" data-action="details" data-id="${C.escapeHtml(loan.id)}">View Summary &amp; History</button>`
              : `<button type="button" class="btn btn-primary btn-sm btn-record" data-action="record" data-id="${C.escapeHtml(loan.id)}">${ICON.pay} Record Payment</button>
                 <button type="button" class="btn btn-secondary btn-icon btn-sm" data-action="remind" data-id="${C.escapeHtml(loan.id)}" title="Send reminder" aria-label="Send reminder">${ICON.bell}</button>
                 <button type="button" class="btn btn-secondary btn-sm" data-action="details" data-id="${C.escapeHtml(loan.id)}">Details</button>`
          }
        </div>
      </article>
    `;
  }

  function renderLoanRowHTML(m) {
    const { loan } = m;
    const pendingCls = m.pendingInterest > EPS ? (m.status === 'overdue' ? 'text-danger' : 'text-warning') : '';
    return `
      <tr>
        <td><strong>${C.escapeHtml(loan.friendName)}</strong><br><span class="text-muted" style="font-size:0.73rem;">From ${C.formatDisplayDate(loan.startDate)}</span></td>
        <td><span class="status-badge ${m.badgeClass}">${C.escapeHtml(m.badgeText)}</span></td>
        <td><span class="tag-pill">${C.escapeHtml(loan.category || 'Personal')}</span></td>
        <td class="text-right tabular">${C.formatINR(m.remainingPrincipal)}</td>
        <td class="text-right tabular">${loan.rate}%${loan.interestMode === 'flat' ? ' (F)' : ''}</td>
        <td class="text-right tabular">${C.formatINR(m.monthlyInterest)}</td>
        <td class="text-right tabular ${pendingCls}"><strong>${C.formatINR(m.pendingInterest)}</strong></td>
        <td class="tabular">${m.isSettled || !m.nextDueDate ? '—' : C.formatDisplayDate(m.nextDueDate)}</td>
        <td class="text-right">
          <div class="row-actions">
            ${!m.isSettled ? `<button type="button" class="icon-action" data-action="record" data-id="${C.escapeHtml(loan.id)}" title="Record payment" aria-label="Record payment">${ICON.pay}</button>` : ''}
            ${!m.isSettled ? `<button type="button" class="icon-action" data-action="remind" data-id="${C.escapeHtml(loan.id)}" title="Remind" aria-label="Remind">${ICON.bell}</button>` : ''}
            <button type="button" class="icon-action" data-action="details" data-id="${C.escapeHtml(loan.id)}" title="Details" aria-label="Details">${ICON.eye}</button>
          </div>
        </td>
      </tr>
    `;
  }

  // --- VIEW 3: PAYMENT HISTORY ---

  function filterPaymentsByRange(payments, range) {
    if (range === 'all') return payments;
    const today = C.getTodayISO();
    if (range === 'this-month') {
      const mk = C.getMonthKey(today);
      return payments.filter((p) => C.getMonthKey(p.date) === mk);
    }
    if (range === '90d') {
      const cut = C.addDaysISO(today, -90);
      return payments.filter((p) => p.date >= cut);
    }
    if (range === 'this-year') {
      const yr = today.slice(0, 4);
      return payments.filter((p) => p.date.slice(0, 4) === yr);
    }
    return payments;
  }

  function renderHistory() {
    const prevFriend = ui.histFriend;
    $('histFriendFilter').innerHTML =
      '<option value="all">All friends</option>' +
      data.loans
        .slice()
        .sort((a, b) => a.friendName.localeCompare(b.friendName))
        .map((l) => `<option value="${C.escapeHtml(l.id)}" ${l.id === prevFriend ? 'selected' : ''}>${C.escapeHtml(l.friendName)}</option>`)
        .join('');

    if (prevFriend !== 'all' && !data.loans.some((l) => l.id === prevFriend)) ui.histFriend = 'all';

    document.querySelectorAll('[data-hist-type]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.histType === ui.histType);
    });

    const loanMap = new Map(data.loans.map((l) => [l.id, l]));
    let list = filterPaymentsByRange(data.payments, ui.histRange);
    if (ui.histType !== 'all') list = list.filter((p) => p.type === ui.histType);
    if (ui.histFriend !== 'all') list = list.filter((p) => p.loanId === ui.histFriend);
    if (ui.histMethod !== 'all') list = list.filter((p) => (p.method || 'UPI') === ui.histMethod);
    const q = ui.histSearch.trim().toLowerCase();
    if (q) {
      list = list.filter((p) => {
        const name = (loanMap.get(p.loanId)?.friendName || '').toLowerCase();
        return (
          name.includes(q) ||
          (p.note && p.note.toLowerCase().includes(q)) ||
          (p.refId && p.refId.toLowerCase().includes(q)) ||
          (p.method && p.method.toLowerCase().includes(q))
        );
      });
    }

    list = list.slice().sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));

    const activeRows = list.filter((p) => !p.reversed);
    const intSum = activeRows.filter((p) => p.type === 'interest').reduce((s, p) => C.addMoney(s, p.amount), 0);
    const penSum = activeRows.filter((p) => p.type === 'penalty').reduce((s, p) => C.addMoney(s, p.amount), 0);
    const priSum = activeRows.filter((p) => p.type === 'principal').reduce((s, p) => C.addMoney(s, p.amount), 0);

    $('histInterestSum').textContent = fmtMoney(C.addMoney(intSum, penSum), true);
    $('histPrincipalSum').textContent = fmtMoney(priSum, true);
    $('histTotalSum').textContent = fmtMoney(C.addMoney(C.addMoney(intSum, penSum), priSum), true);
    $('histCountSum').textContent = list.length;
    if ($('histTrashCount')) $('histTrashCount').textContent = getTrashTotalCount();

    if (list.length === 0) {
      $('histTablePanel').classList.add('hidden');
      $('histEmptyState').classList.remove('hidden');
      return;
    }

    $('histTablePanel').classList.remove('hidden');
    $('histEmptyState').classList.add('hidden');

    $('histTableBody').innerHTML = list
      .map((p) => {
        const loan = loanMap.get(p.loanId);
        const name = loan?.friendName || 'Deleted loan';
        const isInt = p.type === 'interest';
        const isPen = p.type === 'penalty';
        const pillCls = p.reversed ? 'type-reversed' : isPen ? 'type-penalty' : isInt ? 'type-interest' : 'type-principal';
        const pillLbl = p.reversed ? 'Reversed' : isPen ? 'Penalty' : isInt ? 'Interest' : 'Principal';
        const refNote = [p.reversed && p.reversalReason ? `Reversed: ${p.reversalReason}` : '', p.refId ? `Ref: ${p.refId}` : '', p.note || ''].filter(Boolean).join(' · ') || '—';
        return `
          <tr class="${p.reversed ? 'row-reversed' : ''}">
            <td class="tabular">${C.formatDisplayDate(p.date)}</td>
            <td><strong>${C.escapeHtml(name)}</strong></td>
            <td><span class="type-pill ${pillCls}">${pillLbl}</span></td>
            <td><span class="tag-pill">${C.escapeHtml(p.method || 'UPI')}</span></td>
            <td class="text-muted">${C.escapeHtml(refNote)}</td>
            <td class="text-right tabular ${isInt && !p.reversed ? 'text-emerald' : ''}"><strong>${fmtLoanMoney(p.amount, loan)}</strong></td>
            <td class="text-right">
              <div class="row-actions">
                <button type="button" class="icon-action" data-action="receipt" data-id="${C.escapeHtml(p.id)}" title="Receipt" aria-label="View receipt">${ICON.receipt}</button>
                ${!p.reversed ? `<button type="button" class="icon-action" data-action="edit-payment" data-id="${C.escapeHtml(p.id)}" title="Edit payment" aria-label="Edit payment">${ICON.edit}</button>` : ''}
                ${!p.reversed ? `<button type="button" class="icon-action" data-action="reverse-payment" data-id="${C.escapeHtml(p.id)}" title="Reverse payment" aria-label="Reverse payment">${ICON.reverse}</button>` : ''}
                <button type="button" class="icon-action danger" data-action="delete-payment" data-id="${C.escapeHtml(p.id)}" title="Move to trash" aria-label="Move to trash">${ICON.trash}</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    $('histMobileList').innerHTML = list
      .map((p) => {
        const loan = loanMap.get(p.loanId);
        const name = loan?.friendName || 'Deleted loan';
        const isInt = p.type === 'interest';
        const isPen = p.type === 'penalty';
        const pillCls = p.reversed ? 'type-reversed' : isPen ? 'type-penalty' : isInt ? 'type-interest' : 'type-principal';
        const pillLbl = p.reversed ? 'Reversed' : isPen ? 'Penalty' : isInt ? 'Interest' : 'Principal';
        return `
          <div class="ml-item ${p.reversed ? 'row-reversed' : ''}">
            <div class="ml-left">
              <div class="ml-title">
                <span>${C.escapeHtml(name)}</span>
                <span class="type-pill ${pillCls}">${pillLbl}</span>
              </div>
              <div class="ml-sub">${C.formatDisplayDate(p.date)} · ${C.escapeHtml(p.method || 'UPI')}${p.note ? ` · ${C.escapeHtml(p.note)}` : ''}</div>
            </div>
            <div class="ml-right">
              <span class="ml-amount tabular ${isInt && !p.reversed ? 'text-emerald' : ''}">${fmtLoanMoney(p.amount, loan)}</span>
              <div class="ml-actions">
                <button type="button" class="icon-action" data-action="receipt" data-id="${C.escapeHtml(p.id)}" aria-label="Receipt">${ICON.receipt}</button>
                ${!p.reversed ? `<button type="button" class="icon-action" data-action="edit-payment" data-id="${C.escapeHtml(p.id)}" aria-label="Edit">${ICON.edit}</button>` : ''}
                ${!p.reversed ? `<button type="button" class="icon-action" data-action="reverse-payment" data-id="${C.escapeHtml(p.id)}" aria-label="Reverse">${ICON.reverse}</button>` : ''}
                <button type="button" class="icon-action danger" data-action="delete-payment" data-id="${C.escapeHtml(p.id)}" aria-label="Delete">${ICON.trash}</button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // --- VIEW 3B: AUTOMATIONS (Selective Permission-Based Reminders) ---

  function renderAutomations(allMetrics, approvals) {
    const active = allMetrics.filter((m) => !m.isSettled);
    const optedIn = active.filter((m) => m.loan.autoRemind && m.loan.autoRemind.enabled);

    $('autoOptedCount').textContent = optedIn.length;
    $('autoPendingCount').textContent = approvals.length;
    $('autoSnoozeAllBtn').classList.toggle('hidden', approvals.length < 2);

    // 1. Pending Approval Queue
    if (approvals.length === 0) {
      $('autoApprovalsList').innerHTML = `<div class="feed-empty">${
        optedIn.length === 0
          ? 'Turn on reminders below for the specific friends you want PennyWise to track.'
          : 'All clear — no selected friends need a reminder right now.'
      }</div>`;
    } else {
      $('autoApprovalsList').innerHTML = approvals
        .map((ap) => {
          const m = ap.metrics;
          const loan = m.loan;
          const dueLabel =
            ap.reason === 'overdue'
              ? `${C.pluralDays(ap.daysUntilDue)} overdue`
              : ap.reason === 'due-today'
                ? 'Due today'
                : `Due in ${C.pluralDays(ap.daysUntilDue)}`;
          const showWa = ap.channel === 'whatsapp' || ap.channel === 'both';
          const showEmail = ap.channel === 'email' || ap.channel === 'both';
          return `
            <div class="approval-card ${ap.reason === 'overdue' ? 'is-overdue' : 'is-upcoming'}">
              <div class="approval-top">
                <div>
                  <strong>${C.escapeHtml(loan.friendName)} · ${C.formatINR(ap.amountDue)}</strong>
                  <div class="text-muted" style="font-size:0.78rem;">
                    ${C.escapeHtml(dueLabel)} (${C.formatDisplayDate(ap.dueDate)}) · Preferred: ${C.escapeHtml(ap.channel === 'both' ? 'WhatsApp & Email' : ap.channel)}
                    ${loan.phone ? ` · ${C.escapeHtml(loan.phone)}` : ''}${loan.email ? ` · ${C.escapeHtml(loan.email)}` : ''}
                  </div>
                </div>
                <span class="status-badge ${ap.reason === 'overdue' ? 'badge-overdue' : 'badge-due-soon'}">${C.escapeHtml(dueLabel)}</span>
              </div>
              <div class="approval-actions">
                ${showWa ? `<button type="button" class="btn btn-primary btn-sm" data-approve-send="whatsapp" data-id="${C.escapeHtml(loan.id)}">Approve &amp; Send WhatsApp</button>` : ''}
                ${showEmail ? `<button type="button" class="btn ${showWa ? 'btn-secondary' : 'btn-primary'} btn-sm" data-approve-send="email" data-id="${C.escapeHtml(loan.id)}">Approve &amp; Send Email</button>` : ''}
                <button type="button" class="btn btn-secondary btn-sm" data-approve-action="snooze" data-id="${C.escapeHtml(loan.id)}">Snooze 1d</button>
                <button type="button" class="btn btn-ghost btn-sm" data-approve-action="skip" data-id="${C.escapeHtml(loan.id)}">Skip</button>
              </div>
            </div>
          `;
        })
        .join('');
    }

    // 2. Selective Friends Manager
    if (active.length === 0) {
      $('autoFriendsList').innerHTML = '<div class="feed-empty">Add an active loan to enable selective reminders.</div>';
    } else {
      $('autoFriendsList').innerHTML = active
        .map((m) => {
          const l = m.loan;
          const ar = l.autoRemind || { enabled: false, channel: 'whatsapp', daysBefore: 3, repeatDays: 3 };
          const pal = C.getAvatarPalette(l.friendName);
          return `
            <div class="auto-friend-row">
              <div class="auto-friend-main">
                <div class="friend-info">
                  <div class="avatar avatar-sm" style="background:${pal.bg};color:${pal.fg}">${C.escapeHtml(C.getInitials(l.friendName))}</div>
                  <div class="friend-meta">
                    <div class="feed-title">${C.escapeHtml(l.friendName)}</div>
                    <div class="feed-sub">${C.formatINR(m.monthlyInterest)}/mo · ${l.phone || l.email ? C.escapeHtml([l.phone, l.email].filter(Boolean).join(' · ')) : 'No phone/email saved'}</div>
                  </div>
                </div>
                <label class="toggle-switch" title="Ask me before reminding ${C.escapeHtml(l.friendName)}">
                  <input type="checkbox" data-auto-toggle="${C.escapeHtml(l.id)}" ${ar.enabled ? 'checked' : ''} />
                  <span class="toggle-slider"></span>
                </label>
              </div>
              ${
                ar.enabled
                  ? `<div class="auto-friend-controls">
                      <select data-auto-field="channel" data-id="${C.escapeHtml(l.id)}" aria-label="Channel">
                        <option value="whatsapp" ${ar.channel === 'whatsapp' ? 'selected' : ''}>WhatsApp</option>
                        <option value="email" ${ar.channel === 'email' ? 'selected' : ''}>Email</option>
                        <option value="both" ${ar.channel === 'both' ? 'selected' : ''}>WhatsApp &amp; Email</option>
                      </select>
                      <span class="auto-days-wrap">Notify <input type="number" min="0" max="14" value="${ar.daysBefore}" data-auto-field="daysBefore" data-id="${C.escapeHtml(l.id)}" />d before</span>
                      <span class="auto-days-wrap">Repeat <input type="number" min="1" max="30" value="${ar.repeatDays}" data-auto-field="repeatDays" data-id="${C.escapeHtml(l.id)}" />d if overdue</span>
                    </div>`
                  : ''
              }
            </div>
          `;
        })
        .join('');
    }

    // 3. Reminder Approval Log
    const logs = (data.reminders || []).slice().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 25);
    $('autoClearLogBtn').classList.toggle('hidden', logs.length === 0);
    const loanMap = new Map(data.loans.map((l) => [l.id, l]));
    $('autoLogList').innerHTML =
      logs.length === 0
        ? '<div class="feed-empty">No reminders approved, snoozed, or skipped yet.</div>'
        : logs
            .map((r) => {
              const name = loanMap.get(r.loanId)?.friendName || 'Deleted loan';
              const badgeCls = r.action === 'sent' ? 'badge-on-track' : r.action === 'snoozed' ? 'badge-due-soon' : 'badge-settled';
              const label = r.action === 'sent' ? `Sent · ${r.channel}` : r.action === 'snoozed' ? `Snoozed until ${C.formatShortDate(r.snoozeUntil)}` : 'Skipped';
              return `
                <div class="feed-row">
                  <div class="feed-meta">
                    <div class="feed-title">${C.escapeHtml(name)} ${r.amount ? `· ${C.formatINR(r.amount)}` : ''}</div>
                    <div class="feed-sub">${C.formatDisplayDate((r.createdAt || '').slice(0, 10))} · Cycle due ${C.formatDisplayDate(r.dueDate)}</div>
                  </div>
                  <span class="status-badge ${badgeCls}">${C.escapeHtml(label)}</span>
                </div>
              `;
            })
            .join('');
  }

  function recordReminderDecision(loanId, action, channel, extra) {
    const loan = data.loans.find((l) => l.id === loanId);
    if (!loan) return null;
    const m = C.computeLoanMetrics(loan, data.payments, C.getTodayISO(), settings.dueSoonDays);
    const now = new Date().toISOString();
    const entry = {
      id: C.uid('rem'),
      loanId,
      dueDate: m.nextDueDate || C.getTodayISO(),
      action,
      channel: channel || 'whatsapp',
      amount: m.pendingInterest > EPS ? m.pendingInterest : m.monthlyInterest,
      snoozeUntil: action === 'snoozed' ? C.addDaysISO(C.getTodayISO(), (extra && extra.days) || 1) : null,
      message: (extra && extra.message) || '',
      createdAt: now,
      updatedAt: now,
    };
    data.reminders = data.reminders || [];
    data.reminders.unshift(entry);
    persistData();
    return { entry, metrics: m, loan };
  }

  function approveAndSendReminder(loanId, channel) {
    const loan = data.loans.find((l) => l.id === loanId);
    if (!loan) return;
    const m = C.computeLoanMetrics(loan, data.payments, C.getTodayISO(), settings.dueSoonDays);
    const msg = C.buildReminderMessage(m, settings, settings.reminderTone);

    recordReminderDecision(loanId, 'sent', channel, { message: msg });

    if (channel === 'email') {
      const subj = C.buildReminderEmailSubject(m);
      const url = C.buildEmailLink(loan.email, subj, msg);
      window.location.href = url;
      showToast(`Opened Email draft for ${loan.friendName}.`, 'success');
    } else {
      const phone = C.normalizePhoneForLink(loan.phone);
      const url = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`;
      window.open(url, '_blank', 'noopener,noreferrer');
      showToast(`Approved & opened WhatsApp for ${loan.friendName}.`, 'success');
    }
    render();
  }

  // --- VIEW 4: ANALYTICS ---

  function renderAnalytics(allMetrics, stats) {
    document.querySelectorAll('[data-analytics-months]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.analyticsMonths) === ui.analyticsMonths);
    });

    $('anWeightedRate').textContent = `${stats.weightedRate}%`;
    $('anAnnualYield').textContent = fmtMoney(stats.annualizedYield, true);
    $('anCollectionRate').textContent = `${Math.round(stats.interestCollectionRate)}%`;
    $('anCollectionMeta').textContent = `${fmtMoney(stats.totalInterestCollected, true)} collected total`;
    $('anRecoveryRate').textContent = `${Math.round(stats.principalRecoveryPct)}%`;
    $('anRecoveryMeta').textContent = `${fmtMoney(stats.totalPrincipalRepaid, true)} of ${fmtMoney(stats.originalTotalLent, true)}`;

    CH.renderBarChart(
      $('anInterestChart'),
      stats.monthlySeries,
      [
        { key: 'expected', label: 'Expected Accrual', color: '#cbd5cd' },
        { key: 'interest', label: 'Interest Collected', color: '#0f6b4d' },
      ],
      'No interest cycles recorded in this period yet.'
    );

    CH.renderBarChart(
      $('anCashflowChart'),
      stats.monthlySeries,
      [
        { key: 'interest', label: 'Interest', color: '#0f6b4d' },
        { key: 'principal', label: 'Principal Repaid', color: '#2563eb' },
      ],
      'Record repayments to visualize monthly cash flow.'
    );

    CH.renderDonutChart(
      $('anStatusDonut'),
      [
        { label: 'Overdue', value: stats.overdueCount, color: '#dc2626' },
        { label: 'Due Soon', value: stats.dueSoonCount + stats.interestOnlyCount, color: '#d97706' },
        { label: 'On Track', value: stats.onTrackCount, color: '#0f6b4d' },
        { label: 'Settled', value: stats.settledCount, color: '#94a3b8' },
      ],
      'Total Loans',
      String(allMetrics.length),
      'Add loans to see status distribution.'
    );

    const totalRec = stats.totalInterestCollected + stats.totalPrincipalRepaid;
    CH.renderDonutChart(
      $('anSplitDonut'),
      [
        { label: 'Interest Earned', value: stats.totalInterestCollected, color: '#0f6b4d' },
        { label: 'Principal Repaid', value: stats.totalPrincipalRepaid, color: '#2563eb' },
      ],
      'Total Received',
      fmtMoney(totalRec, true),
      'Record payments to view collections split.'
    );

    CH.renderHorizontalBars(
      $('anCategoryBars'),
      stats.categoryBreakdown.map((c) => ({ label: c.name, value: c.value, color: c.color })),
      'No active principal allocated yet.'
    );

    $('anBenchmarks').innerHTML = `
      <div class="bench-list">
        <div class="bench-row"><span>Average Loan Size</span><strong class="tabular">${C.formatINR(stats.avgLoanSize)}</strong></div>
        <div class="bench-row"><span>Largest Active Exposure</span><strong class="tabular">${stats.largestExposure ? `${C.escapeHtml(stats.largestExposure.loan.friendName)} (${C.formatINR(stats.largestExposure.remainingPrincipal)})` : '—'}</strong></div>
        <div class="bench-row"><span>Total Ever Lent</span><strong class="tabular">${C.formatINR(stats.originalTotalLent)}</strong></div>
        <div class="bench-row"><span>Total Pending Interest</span><strong class="tabular ${stats.totalPendingInterest > EPS ? 'text-danger' : ''}">${C.formatINR(stats.totalPendingInterest)}</strong></div>
        ${stats.totalPendingPenalties > EPS || stats.totalPenaltyCollected > EPS ? `<div class="bench-row"><span>Penalties (Collected / Pending)</span><strong class="tabular">${C.formatINR(stats.totalPenaltyCollected)} / ${C.formatINR(stats.totalPendingPenalties)}</strong></div>` : ''}
        <div class="bench-row"><span>Active Payment Entries</span><strong class="tabular">${data.payments.filter((p) => !p.reversed).length}</strong></div>
      </div>
    `;

    // Yearly Income & Recovery Summary
    const ySeries = Array.isArray(stats.yearlySeries) ? stats.yearlySeries : [];
    const yChartEl = $('anYearlyChart');
    if (yChartEl) {
      CH.renderBarChart(
        yChartEl,
        ySeries.map((y) => ({ label: y.year, interest: C.addMoney(y.interest, y.penalty || 0), principal: y.principal })),
        [
          { key: 'interest', label: 'Interest & Penalties', color: '#0f6b4d' },
          { key: 'principal', label: 'Principal Repaid', color: '#2563eb' },
        ],
        'Yearly income and recovery will appear once payments are recorded.'
      );
    }
    const yBodyEl = $('anYearlyBody');
    if (yBodyEl) {
      yBodyEl.innerHTML = ySeries.length === 0
        ? '<tr><td colspan="5" class="feed-empty">No yearly data yet.</td></tr>'
        : ySeries.slice().reverse().map((y) => `
            <tr>
              <td><strong>${C.escapeHtml(y.year)}</strong></td>
              <td class="text-right tabular text-emerald">${C.formatINR(y.interest)}</td>
              <td class="text-right tabular">${C.formatINR(y.penalty || 0)}</td>
              <td class="text-right tabular">${C.formatINR(y.principal)}</td>
              <td class="text-right tabular"><strong>${C.formatINR(y.total)}</strong></td>
            </tr>
          `).join('');
    }

    const ranked = allMetrics.slice().sort((a, b) => b.remainingPrincipal - a.remainingPrincipal || b.totalInterestPaid - a.totalInterestPaid);
    $('anBorrowersBody').innerHTML =
      ranked.length === 0
        ? `<tr><td colspan="7" class="feed-empty">No borrowers yet.</td></tr>`
        : ranked
            .map(
              (m) => `
              <tr>
                <td><strong>${C.escapeHtml(m.loan.friendName)}</strong></td>
                <td><span class="status-badge ${m.badgeClass}">${C.escapeHtml(m.badgeText)}</span></td>
                <td class="text-right tabular">${C.formatINR(m.originalPrincipal)}</td>
                <td class="text-right tabular">${C.formatINR(m.remainingPrincipal)}</td>
                <td class="text-right tabular text-emerald">${C.formatINR(m.totalInterestPaid)}</td>
                <td class="text-right tabular ${m.pendingInterest > EPS ? 'text-danger' : ''}">${C.formatINR(m.pendingInterest)}</td>
                <td class="text-right tabular">${Math.round(m.collectionRate)}%</td>
              </tr>
            `
            )
            .join('');
  }

  // --- VIEW 5: REPORTS & STATEMENTS ---

  function renderReports(allMetrics) {
    const scopeEl = $('repScopeSelect');
    const prev = scopeEl.value || 'all';
    scopeEl.innerHTML =
      '<option value="all">Full Portfolio Summary</option>' +
      allMetrics
        .slice()
        .sort((a, b) => a.loan.friendName.localeCompare(b.loan.friendName))
        .map((m) => `<option value="${C.escapeHtml(m.loan.id)}" ${m.loan.id === prev ? 'selected' : ''}>${C.escapeHtml(m.loan.friendName)}</option>`)
        .join('');
    renderStatement();
  }

  function renderStatement() {
    const allMetrics = getMetricsList();
    const scope = $('repScopeSelect').value || 'all';
    const period = $('repPeriodSelect').value || 'all';
    $('repCustomDatesRow').classList.toggle('hidden', period !== 'custom');

    const today = C.getTodayISO();
    let from = '';
    let to = '';
    let periodLabel = 'All Time';
    if (period === 'this-month') {
      from = `${today.slice(0, 7)}-01`;
      to = today;
      periodLabel = `Month of ${C.formatMonthLabel(today.slice(0, 7))}`;
    } else if (period === 'last-3m') {
      from = C.addDaysISO(today, -90);
      to = today;
      periodLabel = `Last 90 days (${C.formatDisplayDate(from)} – ${C.formatDisplayDate(to)})`;
    } else if (period === 'this-year') {
      from = `${today.slice(0, 4)}-01-01`;
      to = today;
      periodLabel = `Year ${today.slice(0, 4)}`;
    } else if (period === 'custom') {
      from = $('repFromDate').value;
      to = $('repToDate').value;
      periodLabel = `${from ? C.formatDisplayDate(from) : 'Start'} – ${to ? C.formatDisplayDate(to) : 'Today'}`;
    }

    const inRange = (p) => (!from || p.date >= from) && (!to || p.date <= to);
    const lender = settings.lenderName || 'PennyWise Ledger';
    const upiLine = settings.upiId ? `UPI: ${C.escapeHtml(settings.upiId)}` : '';

    if (scope === 'all') {
      const stats = C.computePortfolioStats(allMetrics, data.payments, today, 6);
      const payments = data.payments.filter((p) => !p.reversed && inRange(p)).sort((a, b) => b.date.localeCompare(a.date));
      const loanMap = new Map(data.loans.map((l) => [l.id, l]));

      $('statementPreview').innerHTML = `
        <div class="stmt-head">
          <div class="stmt-brand">
            <div class="brand-mark brand-mark-sm">₹</div>
            <div><h3>${C.escapeHtml(lender)}</h3><p>Portfolio Statement · ${C.escapeHtml(periodLabel)}</p></div>
          </div>
          <div class="stmt-meta"><div>Generated ${C.formatDisplayDate(today)}</div>${upiLine ? `<div>${upiLine}</div>` : ''}</div>
        </div>
        <div class="stmt-kpis">
          <div class="stmt-kpi"><span>Active Principal</span><strong class="tabular">${C.formatINR(stats.activePrincipal)}</strong></div>
          <div class="stmt-kpi"><span>Pending Interest</span><strong class="tabular ${stats.totalPendingInterest > EPS ? 'text-danger' : ''}">${C.formatINR(stats.totalPendingInterest)}</strong></div>
          <div class="stmt-kpi"><span>Monthly Yield</span><strong class="tabular">${C.formatINR(stats.monthlyInterestYield)}</strong></div>
          <div class="stmt-kpi"><span>Interest Collected</span><strong class="tabular text-emerald">${C.formatINR(stats.totalInterestCollected)}</strong></div>
        </div>
        <div class="stmt-table-title">Loans Summary (${allMetrics.length})</div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Friend</th><th>Start</th><th>Status</th><th class="text-right">Remaining</th><th class="text-right">Rate</th><th class="text-right">Pending Int.</th><th>Next Due</th></tr></thead>
            <tbody>
              ${allMetrics.length === 0 ? `<tr><td colspan="7" class="feed-empty">No loans to include.</td></tr>` : allMetrics.map((m) => `
                <tr>
                  <td><strong>${C.escapeHtml(m.loan.friendName)}</strong></td>
                  <td class="tabular">${C.formatDisplayDate(m.loan.startDate)}</td>
                  <td>${C.escapeHtml(m.badgeText)}</td>
                  <td class="text-right tabular">${C.formatINR(m.remainingPrincipal)}</td>
                  <td class="text-right tabular">${m.loan.rate}%</td>
                  <td class="text-right tabular">${C.formatINR(m.pendingInterest)}</td>
                  <td class="tabular">${m.isSettled || !m.nextDueDate ? '—' : C.formatDisplayDate(m.nextDueDate)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        <div class="stmt-table-title">Payments in Period (${payments.length})</div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Date</th><th>Friend</th><th>Type</th><th>Method</th><th>Note</th><th class="text-right">Amount</th></tr></thead>
            <tbody>
              ${payments.length === 0 ? `<tr><td colspan="6" class="feed-empty">No payments recorded in this period.</td></tr>` : payments.map((p) => `
                <tr>
                  <td class="tabular">${C.formatDisplayDate(p.date)}</td>
                  <td>${C.escapeHtml(loanMap.get(p.loanId)?.friendName || 'Deleted')}</td>
                  <td>${p.reversed ? 'Reversed' : p.type === 'penalty' ? 'Penalty' : p.type === 'interest' ? 'Interest' : 'Principal'}</td>
                  <td>${C.escapeHtml(p.method || 'UPI')}</td>
                  <td class="text-muted">${C.escapeHtml(p.note || '—')}</td>
                  <td class="text-right tabular">${C.formatINR(p.amount)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    } else {
      const m = allMetrics.find((x) => x.loan.id === scope);
      if (!m) return;
      const payments = m.activePayments.filter(inRange).sort((a, b) => b.date.localeCompare(a.date));
      $('statementPreview').innerHTML = `
        <div class="stmt-head">
          <div class="stmt-brand">
            <div class="brand-mark brand-mark-sm">₹</div>
            <div><h3>${C.escapeHtml(m.loan.friendName)} — Account Statement</h3><p>${C.escapeHtml(lender)} · ${C.escapeHtml(periodLabel)}</p></div>
          </div>
          <div class="stmt-meta"><div>Generated ${C.formatDisplayDate(today)}</div><div>Started ${C.formatDisplayDate(m.loan.startDate)} · ${m.loan.rate}%/mo</div>${upiLine ? `<div>${upiLine}</div>` : ''}</div>
        </div>
        <div class="stmt-kpis">
          <div class="stmt-kpi"><span>Original Principal</span><strong class="tabular">${C.formatINR(m.originalPrincipal)}</strong></div>
          <div class="stmt-kpi"><span>Remaining Principal</span><strong class="tabular">${C.formatINR(m.remainingPrincipal)}</strong></div>
          <div class="stmt-kpi"><span>Interest Paid</span><strong class="tabular text-emerald">${C.formatINR(m.totalInterestPaid)}</strong></div>
          <div class="stmt-kpi"><span>Pending Interest</span><strong class="tabular ${m.pendingInterest > EPS ? 'text-danger' : ''}">${C.formatINR(m.pendingInterest)}</strong></div>
        </div>
        <div class="stmt-table-title">Payment Transactions (${payments.length})</div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Date</th><th>Type</th><th>Method</th><th>Ref / Note</th><th class="text-right">Amount</th></tr></thead>
            <tbody>
              ${payments.length === 0 ? `<tr><td colspan="5" class="feed-empty">No payments recorded in this period.</td></tr>` : payments.map((p) => `
                <tr>
                  <td class="tabular">${C.formatDisplayDate(p.date)}</td>
                  <td>${p.reversed ? 'Reversed' : p.type === 'penalty' ? 'Penalty' : p.type === 'interest' ? 'Interest' : 'Principal'}</td>
                  <td>${C.escapeHtml(p.method || 'UPI')}</td>
                  <td class="text-muted">${C.escapeHtml([p.refId, p.note].filter(Boolean).join(' · ') || '—')}</td>
                  <td class="text-right tabular">${C.formatINR(p.amount)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    }
  }

  // --- VIEW 6: SETTINGS ---

  function renderSettings() {
    // Cloud Sync & Account card (no Project URL or API Key exposed in UI)
    const user = SYNC ? SYNC.getCurrentUser() : null;

    const cloudBadge = $('cloudStatusBadge');
    $('cloudSignedInBox').classList.toggle('hidden', !user);
    $('cloudSignedOutBox').classList.toggle('hidden', Boolean(user));

    if (user) {
      cloudBadge.textContent = syncState.status === 'syncing' ? 'Syncing…' : syncState.status === 'error' ? 'Error' : 'Synced';
      cloudBadge.className = `status-badge ${syncState.status === 'error' ? 'badge-overdue' : 'badge-on-track'}`;
      $('cloudUserEmail').textContent = user.email;
      const last = SYNC.getLastSyncAt(user.id);
      $('cloudLastSyncText').textContent = last ? `Last synced: ${new Date(last).toLocaleString('en-IN')}` : 'Ready to sync';
    } else if (SYNC && SYNC.isConfigured()) {
      cloudBadge.textContent = 'Signed out';
      cloudBadge.className = 'status-badge badge-due-soon';
      $('cloudOutHeading').textContent = 'Sign in with your email to sync';
      $('cloudOutSub').textContent = 'Every account has its own completely isolated data synced securely across devices.';
    } else {
      cloudBadge.textContent = 'Local only';
      cloudBadge.className = 'status-badge badge-settled';
      $('cloudOutHeading').textContent = 'Cloud sync unavailable';
      $('cloudOutSub').textContent = 'Working privately in local mode until online.';
    }

    $('setLenderName').value = settings.lenderName;
    $('setUpiId').value = settings.upiId;
    $('setReminderTone').value = settings.reminderTone;
    $('setDefaultRate').value = settings.defaultRate;
    $('setDueSoonDays').value = settings.dueSoonDays;
    $('setDefaultMethod').value = settings.defaultPaymentMethod;
    $('setCompactNumbers').checked = settings.compactNumbers;
    $('setBrowserNotifs').checked = settings.browserNotifications;
    if ($('setDailyReminderTime')) $('setDailyReminderTime').value = settings.dailyReminderTime || '09:00';
    if ($('setTrashCount')) $('setTrashCount').textContent = String(getTrashTotalCount());
    $('setAutoLock').value = String(settings.security.autoLockMinutes);

    const statusEl = $('browserNotifStatus');
    if (!('Notification' in window)) {
      statusEl.textContent = 'Not supported in this browser';
    } else if (Notification.permission === 'denied') {
      statusEl.textContent = 'Blocked in browser settings — allow notifications to enable';
    } else if (Notification.permission === 'granted' && settings.browserNotifications) {
      statusEl.textContent = 'Enabled — alerts when overdue or due soon loans exist';
    } else {
      statusEl.textContent = 'Optional OS alert when loans are overdue or due soon';
    }

    const pinOn = settings.security.pinEnabled;
    const pinBadge = $('pinStatusBadge');
    pinBadge.textContent = pinOn ? 'Enabled' : 'Off';
    pinBadge.className = `status-badge ${pinOn ? 'badge-on-track' : 'badge-settled'}`;
    $('setupPinBtn').classList.toggle('hidden', pinOn);
    $('changePinBtn').classList.toggle('hidden', !pinOn);
    $('disablePinBtn').classList.toggle('hidden', !pinOn);
    $('lockNowBtn').classList.toggle('hidden', !pinOn);

    const st = C.getStorageStats();
    $('storageUsageText').textContent = `${st.kb} KB / ~5 MB (${st.pct}%)`;
    $('storageUsageBar').style.width = `${Math.max(1, st.pct)}%`;

    $('lastBackupLabel').textContent = settings.lastBackupAt
      ? `Last backup: ${C.formatDisplayDate(settings.lastBackupAt.slice(0, 10))}`
      : 'No backup exported yet';

    const snap = C.loadPreImportSnapshot();
    $('undoImportBtn').classList.toggle('hidden', !snap);
  }

  // --- Notifications Drawer ---

  function renderNotificationsDrawer(notifsOverride) {
    const notifs = notifsOverride || C.generateNotifications(getMetricsList(), settings, C.getTodayISO(), data.reminders);
    const unread = notifs.filter((n) => !n.read).length;
    $('notifSub').textContent = unread > 0 ? `${unread} unread alert${unread === 1 ? '' : 's'}` : 'All caught up';

    $('notifList').innerHTML =
      notifs.length === 0
        ? '<div class="empty-state empty-state-compact"><h3>All clear</h3><p>No overdue loans, upcoming dues, or reminders right now.</p></div>'
        : notifs
            .map((n) => {
              if (n.isApproval && n.approval) {
                const ap = n.approval;
                const ch = ap.channel === 'email' ? 'email' : 'whatsapp';
                return `
                  <div class="notif-item sev-${n.severity} ${n.read ? 'is-read' : ''}">
                    <strong>${C.escapeHtml(n.title)}</strong>
                    <p>${C.escapeHtml(n.body)}</p>
                    <div class="notif-actions">
                      <button type="button" class="btn btn-primary btn-sm" data-approve-send="${ch}" data-id="${C.escapeHtml(n.loanId)}" data-close-modal="notifDrawer">Approve &amp; Send</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-approve-action="snooze" data-id="${C.escapeHtml(n.loanId)}">Snooze</button>
                      <button type="button" class="btn btn-ghost btn-sm" data-approve-action="skip" data-id="${C.escapeHtml(n.loanId)}">Skip</button>
                    </div>
                  </div>
                `;
              }
              return `
                <div class="notif-item sev-${n.severity} ${n.read ? 'is-read' : ''}">
                  <strong>${C.escapeHtml(n.title)}</strong>
                  <p>${C.escapeHtml(n.body)}</p>
                  <div class="notif-actions">
                    ${n.loanId ? `<button type="button" class="btn btn-primary btn-sm" data-action="record" data-id="${C.escapeHtml(n.loanId)}" data-close-modal="notifDrawer">Record Pay</button>` : ''}
                    ${n.loanId ? `<button type="button" class="btn btn-secondary btn-sm" data-action="remind" data-id="${C.escapeHtml(n.loanId)}" data-close-modal="notifDrawer">Remind</button>` : ''}
                    ${!n.loanId ? `<button type="button" class="btn btn-primary btn-sm" id="notifExportBtn">Export Backup</button>` : ''}
                    ${!n.read ? `<button type="button" class="btn btn-ghost btn-sm" data-dismiss-alert="${C.escapeHtml(n.key)}">Dismiss</button>` : ''}
                  </div>
                </div>
              `;
            })
            .join('');

    const expBtn = $('notifExportBtn');
    if (expBtn) expBtn.addEventListener('click', exportJsonBackup);
  }

  function maybeSendBrowserNotification(notifs) {
    if (!settings.browserNotifications || !('Notification' in window) || Notification.permission !== 'granted') return;
    const urgent = notifs.filter((n) => (n.severity === 'danger' || n.severity === 'warning') && !n.read);
    if (urgent.length === 0) return;
    const sessionKey = `${C.getTodayISO()}:${urgent.length}`;
    if (ui.browserNotifSentKey === sessionKey) return;
    ui.browserNotifSentKey = sessionKey;
    try {
      new Notification('PennyWise Loan Alert', {
        body: urgent.length === 1 ? urgent[0].title : `${urgent.length} loans need your attention (overdue or due soon).`,
        icon: 'icon-192.png',
      });
    } catch {
      // ignore OS notification error
    }
  }

  // --- Modals ---

  function openModal(el) {
    el.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(el) {
    el.classList.add('hidden');
    const anyOpen = document.querySelectorAll('.modal-backdrop:not(.hidden), .drawer-backdrop:not(.hidden)').length > 0;
    if (!anyOpen) document.body.style.overflow = '';
  }

  function clearErrors(ids) {
    ids.forEach((id) => {
      const el = $(id);
      if (el) el.textContent = '';
    });
    document.querySelectorAll('.invalid').forEach((el) => el.classList.remove('invalid'));
  }

  function syncLoanModeFields() {
    const mode = $('interestModeInput').value;
    const pType = $('penaltyTypeInput').value;
    if ($('tenureGroup')) $('tenureGroup').classList.toggle('hidden', mode !== 'emi');
    const showPen = pType !== 'none';
    if ($('penaltyValueGroup')) $('penaltyValueGroup').classList.toggle('hidden', !showPen);
    if ($('graceDaysGroup')) $('graceDaysGroup').classList.toggle('hidden', !showPen);
    if ($('penaltyValueLabel')) {
      $('penaltyValueLabel').textContent = pType === 'fixed_per_day' ? 'Amount per day overdue' : '% per month overdue';
    }
  }

  // Add / Edit Loan Modal
  function openLoanModal(editLoan) {
    clearErrors(['friendNameError', 'principalError', 'rateError', 'startDateError']);
    if (editLoan) {
      $('loanModalTitle').textContent = 'Edit Loan';
      $('loanSubmitBtn').textContent = 'Update Loan';
      $('loanIdInput').value = editLoan.id;
      $('friendNameInput').value = editLoan.friendName;
      $('friendPhoneInput').value = editLoan.phone || '';
      $('friendEmailInput').value = editLoan.email || '';
      $('principalInput').value = editLoan.principal;
      $('rateInput').value = editLoan.rate;
      $('startDateInput').value = editLoan.startDate;
      $('categoryInput').value = editLoan.category || 'Personal';
      $('interestModeInput').value = editLoan.interestMode || 'reducing';
      if ($('scheduleInput')) $('scheduleInput').value = editLoan.schedule || 'monthly';
      if ($('currencyInput')) $('currencyInput').value = editLoan.currency || 'INR';
      if ($('tenureMonthsInput')) $('tenureMonthsInput').value = String(editLoan.tenureMonths || 12);
      if ($('penaltyTypeInput')) $('penaltyTypeInput').value = editLoan.penaltyType || 'none';
      if ($('penaltyValueInput')) $('penaltyValueInput').value = editLoan.penaltyValue ? String(editLoan.penaltyValue) : '';
      if ($('graceDaysInput')) $('graceDaysInput').value = String(editLoan.graceDays || 0);
      $('loanNoteInput').value = editLoan.note || '';
      const ar = editLoan.autoRemind || { enabled: false, channel: 'whatsapp', daysBefore: 3 };
      $('autoRemindEnabledInput').checked = Boolean(ar.enabled);
      $('autoRemindChannelInput').value = ar.channel || 'whatsapp';
      $('autoRemindDaysInput').value = ar.daysBefore !== undefined ? ar.daysBefore : 3;
      $('autoRemindOptionsRow').classList.toggle('hidden', !ar.enabled);
    } else {
      $('loanModalTitle').textContent = 'Add New Loan';
      $('loanSubmitBtn').textContent = 'Save Loan';
      $('loanIdInput').value = '';
      $('loanForm').reset();
      $('startDateInput').value = C.getTodayISO();
      $('rateInput').value = String(settings.defaultRate);
      $('categoryInput').value = 'Personal';
      $('interestModeInput').value = 'reducing';
      if ($('scheduleInput')) $('scheduleInput').value = 'monthly';
      if ($('currencyInput')) $('currencyInput').value = 'INR';
      if ($('tenureMonthsInput')) $('tenureMonthsInput').value = '12';
      if ($('penaltyTypeInput')) $('penaltyTypeInput').value = 'none';
      if ($('penaltyValueInput')) $('penaltyValueInput').value = '';
      if ($('graceDaysInput')) $('graceDaysInput').value = '0';
      $('autoRemindEnabledInput').checked = false;
      $('autoRemindChannelInput').value = 'whatsapp';
      $('autoRemindDaysInput').value = String(settings.dueSoonDays);
      $('autoRemindOptionsRow').classList.add('hidden');
    }
    syncLoanModeFields();
    updateLoanPreview();
    openModal($('loanModal'));
    setTimeout(() => $('friendNameInput').focus(), 60);
  }

  function updateLoanPreview() {
    syncLoanModeFields();
    const p = Number($('principalInput').value) || 0;
    const r = Number($('rateInput').value) || 0;
    const start = $('startDateInput').value;
    const mode = $('interestModeInput').value || 'reducing';
    const schedule = ($('scheduleInput') && $('scheduleInput').value) || 'monthly';
    const currency = ($('currencyInput') && $('currencyInput').value) || 'INR';
    const tenure = Math.max(1, Math.round(Number($('tenureMonthsInput')?.value) || 12));
    if (p > 0 && r >= 0) {
      const perCycle = mode === 'emi' ? C.calcMonthlyEMI(p, r, tenure) : C.mulPercent(p, r);
      $('previewMonthlyInt').textContent = C.formatMoneyCurrency(perCycle, currency) + (mode === 'emi' ? ' EMI' : '');
      if (start && C.parseLocalDate(start)) {
        const previewLoan = { id: '__preview__', friendName: 'Preview', principal: p, rate: r, startDate: start, interestMode: mode, schedule, currency, tenureMonths: tenure, penaltyType: 'none', penaltyValue: 0, graceDays: 0 };
        const pm = C.computeLoanMetrics(previewLoan, [], C.getTodayISO(), settings.dueSoonDays);
        $('previewFirstDue').textContent = C.formatDisplayDate(C.advanceScheduleDate(start, 1, mode === 'emi' ? 'monthly' : schedule));
        $('previewAccrued').textContent = C.formatMoneyCurrency(pm.totalAccrued, currency);
      } else {
        $('previewFirstDue').textContent = '—';
        $('previewAccrued').textContent = C.formatMoneyCurrency(0, currency);
      }
    } else {
      $('previewMonthlyInt').textContent = C.formatMoneyCurrency(0, currency);
      $('previewFirstDue').textContent = '—';
      $('previewAccrued').textContent = C.formatMoneyCurrency(0, currency);
    }
  }

  function handleLoanSubmit(e) {
    e.preventDefault();
    clearErrors(['friendNameError', 'principalError', 'rateError', 'startDateError']);

    const id = $('loanIdInput').value.trim();
    const friendName = $('friendNameInput').value.trim();
    const phone = $('friendPhoneInput').value.trim();
    const email = $('friendEmailInput').value.trim();
    const principal = C.round2(Number($('principalInput').value));
    const rate = C.round2(Number($('rateInput').value));
    const startDate = $('startDateInput').value;
    const category = $('categoryInput').value || 'Personal';
    const rawMode = $('interestModeInput').value;
    const interestMode = C.INTEREST_MODES.includes(rawMode) ? rawMode : 'reducing';
    const rawSched = $('scheduleInput') ? $('scheduleInput').value : 'monthly';
    const schedule = C.SCHEDULES.includes(rawSched) ? rawSched : 'monthly';
    const currency = ($('currencyInput') && C.CURRENCIES[$('currencyInput').value]) ? $('currencyInput').value : 'INR';
    const tenureMonths = Math.min(360, Math.max(1, Math.round(Number($('tenureMonthsInput')?.value) || 12)));
    const rawPenType = $('penaltyTypeInput') ? $('penaltyTypeInput').value : 'none';
    const penaltyType = ['none', 'fixed_per_day', 'pct_per_month'].includes(rawPenType) ? rawPenType : 'none';
    const penaltyValue = penaltyType === 'none' ? 0 : Math.max(0, C.round2(Number($('penaltyValueInput')?.value) || 0));
    const graceDays = penaltyType === 'none' ? 0 : Math.min(60, Math.max(0, Math.round(Number($('graceDaysInput')?.value) || 0)));
    const note = $('loanNoteInput').value.trim();
    const autoRemind = {
      enabled: $('autoRemindEnabledInput').checked,
      channel: $('autoRemindChannelInput').value || 'whatsapp',
      daysBefore: Math.min(14, Math.max(0, Math.round(Number($('autoRemindDaysInput').value) || 0))),
      repeatDays: 3,
    };

    let ok = true;
    if (!friendName) { $('friendNameError').textContent = "Please enter your friend's name."; $('friendNameInput').classList.add('invalid'); ok = false; }
    if (!Number.isFinite(principal) || principal <= 0) { $('principalError').textContent = 'Enter a valid principal above 0.'; $('principalInput').classList.add('invalid'); ok = false; }
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) { $('rateError').textContent = 'Rate must be between 0% and 100%.'; $('rateInput').classList.add('invalid'); ok = false; }
    if (!startDate || !C.parseLocalDate(startDate)) { $('startDateError').textContent = 'Choose a valid start date.'; $('startDateInput').classList.add('invalid'); ok = false; }
    if (!ok) return;

    const commitLoan = () => {
      const now = new Date().toISOString();
      if (id) {
        const idx = data.loans.findIndex((l) => l.id === id);
        if (idx !== -1) {
          const prev = data.loans[idx];
          const prevRepeat = (prev.autoRemind && prev.autoRemind.repeatDays) || 3;
          autoRemind.repeatDays = prevRepeat;
          const version = (Number(prev.version) || 1) + 1;
          data.loans[idx] = { ...prev, friendName, phone, email, principal, rate, startDate, category, interestMode, schedule, currency, tenureMonths, penaltyType, penaltyValue, graceDays, note, autoRemind, version, updatedAt: now };
          logAudit('loan_updated', 'loan', id, `Updated loan for ${friendName} (${modeLabel(interestMode)}, ${rate}%)`);
          persistData();
          closeModal($('loanModal'));
          render();
          showToast(`Updated loan for ${friendName}.`, 'success');
        }
      } else {
        const newId = C.uid('loan');
        data.loans.unshift({ id: newId, friendName, phone, email, principal, rate, startDate, category, interestMode, schedule, currency, tenureMonths, penaltyType, penaltyValue, graceDays, note, autoRemind, version: 1, createdAt: now, updatedAt: now });
        logAudit('loan_created', 'loan', newId, `Created ${C.formatMoneyCurrency(principal, currency)} loan for ${friendName} (${modeLabel(interestMode)})`);
        persistData();
        closeModal($('loanModal'));
        render();
        showToast(`Added ${C.formatMoneyCurrency(principal, currency)} loan for ${friendName}.`, 'success');
      }
    };

    // Confirm 0% interest rate or far-future start date (> 30 days ahead)
    const warnings = C.checkLoanWarnings(rate, startDate, C.getTodayISO(), 30);
    if (warnings.length > 0) {
      openConfirm({
        title: 'Confirm unusual loan details',
        message: `${warnings.join(' ')} Do you want to save this loan anyway?`,
        label: 'Save Loan',
        onConfirm: commitLoan,
      });
      return;
    }

    commitLoan();
  }

  // Record / Edit Payment Modal
  function openPaymentModal(loanId, editPayment) {
    const loan = data.loans.find((l) => l.id === loanId);
    if (!loan) return;

    // Exclude current payment when editing so remainingPrincipal & pendingInterest compute accurately
    const paymentsForCalc = editPayment ? data.payments.filter((p) => p.id !== editPayment.id) : data.payments;
    const m = C.computeLoanMetrics(loan, paymentsForCalc, C.getTodayISO(), settings.dueSoonDays);

    clearErrors(['paymentAmountError', 'paymentDateError']);
    $('paymentLoanIdInput').value = loan.id;
    $('paymentEditIdInput').value = editPayment ? editPayment.id : '';
    $('paymentModalTitle').textContent = editPayment ? 'Edit Payment' : 'Record Payment';
    $('paymentModalSubtitle').textContent = `${loan.friendName} · ${loan.rate}%/mo`;
    $('snapPrincipal').textContent = fmtLoanMoney(m.remainingPrincipal, loan);
    $('snapMonthly').textContent = fmtLoanMoney(loan.interestMode === 'emi' ? m.emiAmount : m.monthlyInterest, loan);
    $('snapPending').textContent = fmtLoanMoney(m.pendingInterest, loan);
    $('snapPending').classList.toggle('text-danger', m.pendingInterest > EPS);
    if ($('snapPenalty')) {
      $('snapPenalty').textContent = fmtLoanMoney(m.pendingPenalty || 0, loan);
      $('snapPenalty').classList.toggle('text-danger', (m.pendingPenalty || 0) > EPS);
    }

    $('paymentDateInput').value = editPayment ? editPayment.date : C.getTodayISO();
    $('paymentMethodInput').value = editPayment ? editPayment.method || 'UPI' : settings.defaultPaymentMethod;
    $('paymentRefInput').value = editPayment ? editPayment.refId || '' : '';
    $('paymentNoteInput').value = editPayment ? editPayment.note || '' : '';
    $('alsoSettleInterestCheck').checked = false;
    $('payTypePrincipal').disabled = m.remainingPrincipal <= EPS;

    const initialType = editPayment ? editPayment.type : 'interest';
    setPaymentType(initialType, m, !editPayment);
    if (editPayment) $('paymentAmountInput').value = String(editPayment.amount);

    updatePaymentEffect();
    openModal($('paymentModal'));
    setTimeout(() => $('paymentAmountInput').focus(), 60);
  }

  function setPaymentType(type, metricsOverride, prefill) {
    const loan = data.loans.find((l) => l.id === $('paymentLoanIdInput').value);
    if (!loan) return;
    const editId = $('paymentEditIdInput').value;
    const calcPayments = editId ? data.payments.filter((p) => p.id !== editId) : data.payments;
    const m = metricsOverride || C.computeLoanMetrics(loan, calcPayments, C.getTodayISO(), settings.dueSoonDays);

    if (type === 'principal' && m.remainingPrincipal <= EPS) type = 'interest';
    ui.paymentType = type;

    $('payTypeInterest').classList.toggle('active', type === 'interest');
    $('payTypePrincipal').classList.toggle('active', type === 'principal');
    if ($('payTypePenalty')) $('payTypePenalty').classList.toggle('active', type === 'penalty');

    const chips = [];
    if (type === 'interest') {
      if (m.monthlyInterest > EPS) chips.push({ label: `1 Cycle (${fmtLoanMoney(m.monthlyInterest, loan)})`, value: m.monthlyInterest });
      if (m.pendingInterest > EPS && Math.abs(m.pendingInterest - m.monthlyInterest) > 0.01) {
        chips.push({ label: `All Pending (${fmtLoanMoney(m.pendingInterest, loan)})`, value: m.pendingInterest });
      }
      if (prefill) {
        const def = m.pendingInterest > EPS ? m.pendingInterest : m.monthlyInterest;
        $('paymentAmountInput').value = def > EPS ? String(C.round2(def)) : '';
      }
      $('paymentSubmitBtn').textContent = editId ? 'Update Payment' : 'Save Interest Payment';
    } else if (type === 'penalty') {
      if (m.pendingPenalty > EPS) chips.push({ label: `Pending Penalty (${fmtLoanMoney(m.pendingPenalty, loan)})`, value: m.pendingPenalty });
      if (prefill) $('paymentAmountInput').value = m.pendingPenalty > EPS ? String(C.round2(m.pendingPenalty)) : '';
      $('paymentSubmitBtn').textContent = editId ? 'Update Payment' : 'Save Penalty Payment';
    } else {
      const rem = m.remainingPrincipal;
      if (rem >= 100) {
        chips.push({ label: `25% (${fmtLoanMoney(C.round2(rem * 0.25), loan)})`, value: C.round2(rem * 0.25) });
        chips.push({ label: `50% (${fmtLoanMoney(C.round2(rem * 0.5), loan)})`, value: C.round2(rem * 0.5) });
      }
      chips.push({ label: `Full Principal (${fmtLoanMoney(rem, loan)})`, value: rem });
      if (m.payoffAmount > rem + EPS) {
        chips.push({ label: `Early Payoff (${fmtLoanMoney(m.payoffAmount, loan)})`, value: rem });
      }
      if (prefill) $('paymentAmountInput').value = '';
      $('paymentSubmitBtn').textContent = editId ? 'Update Payment' : 'Save Principal Repayment';
    }

    $('quickAmountsRow').innerHTML = chips
      .map((c) => `<button type="button" class="quick-chip" data-quick-amount="${c.value}">${C.escapeHtml(c.label)}</button>`)
      .join('');

    updatePaymentEffect();
  }

  function updatePaymentEffect() {
    const loan = data.loans.find((l) => l.id === $('paymentLoanIdInput').value);
    if (!loan) return;
    const editId = $('paymentEditIdInput').value;
    const calcPayments = editId ? data.payments.filter((p) => p.id !== editId) : data.payments;
    const m = C.computeLoanMetrics(loan, calcPayments, C.getTodayISO(), settings.dueSoonDays);
    const amount = C.round2(Number($('paymentAmountInput').value) || 0);

    if (ui.paymentType === 'principal') {
      const isFull = !editId && amount > 0 && Math.abs(amount - m.remainingPrincipal) <= EPS;
      if (isFull && m.pendingInterest > EPS) {
        $('settleInterestOption').classList.remove('hidden');
        $('alsoSettleInterestText').textContent = `Also settle pending interest (${C.formatINR(m.pendingInterest)}) and close this loan`;
      } else {
        $('settleInterestOption').classList.add('hidden');
        $('alsoSettleInterestCheck').checked = false;
      }

      if (amount <= 0) {
        $('paymentEffectText').textContent = `Remaining principal is ${C.formatINR(m.remainingPrincipal)}. Enter a partial or full amount.`;
      } else if (amount > m.remainingPrincipal + EPS) {
        $('paymentEffectText').textContent = `Amount exceeds remaining principal of ${C.formatINR(m.remainingPrincipal)}.`;
      } else {
        const nextP = C.round2(Math.max(0, m.remainingPrincipal - amount));
        const nextInt = loan.interestMode === 'flat' ? (nextP > EPS ? m.originalMonthlyInterest : 0) : C.round2(nextP * (loan.rate / 100));
        $('paymentEffectText').textContent =
          nextP <= EPS
            ? m.pendingInterest > EPS && !$('alsoSettleInterestCheck').checked
              ? `Principal cleared! ${C.formatINR(m.pendingInterest)} interest will remain pending.`
              : 'This loan will be marked as Settled with ₹0 balance.'
            : `New balance: ${C.formatINR(nextP)} · Next monthly interest: ${C.formatINR(nextInt)}/mo.`;
      }
    } else if (ui.paymentType === 'penalty') {
      $('settleInterestOption').classList.add('hidden');
      $('alsoSettleInterestCheck').checked = false;
      $('paymentEffectText').textContent = amount <= 0
        ? (m.pendingPenalty > EPS ? `${fmtLoanMoney(m.pendingPenalty, loan)} late penalty currently pending.` : 'Record a manual late penalty payment.')
        : `Records ${fmtLoanMoney(amount, loan)} penalty payment (tracked separately from interest & principal).`;
    } else {
      $('settleInterestOption').classList.add('hidden');
      $('alsoSettleInterestCheck').checked = false;
      if (amount <= 0) {
        $('paymentEffectText').textContent = m.pendingInterest > EPS ? `${C.formatINR(m.pendingInterest)} interest currently pending.` : 'Counts as advance interest toward upcoming cycles.';
      } else if (m.pendingInterest > EPS) {
        const diff = C.round2(m.pendingInterest - amount);
        $('paymentEffectText').textContent =
          diff > EPS
            ? `Pending interest drops to ${C.formatINR(diff)}.`
            : Math.abs(diff) <= EPS
              ? 'Pending interest cleared! Next due date advances.'
              : `Pending interest cleared + ${C.formatINR(Math.abs(diff))} advance credit.`;
      } else {
        $('paymentEffectText').textContent = `Advance interest credit: ${C.formatINR(amount)}.`;
      }
    }
  }

  function handlePaymentSubmit(e) {
    e.preventDefault();
    clearErrors(['paymentAmountError', 'paymentDateError']);

    const loanId = $('paymentLoanIdInput').value;
    const editId = $('paymentEditIdInput').value;
    const loan = data.loans.find((l) => l.id === loanId);
    if (!loan) return;

    const calcPayments = editId ? data.payments.filter((p) => p.id !== editId) : data.payments;
    const m = C.computeLoanMetrics(loan, calcPayments, C.getTodayISO(), settings.dueSoonDays);

    const amount = C.round2(Number($('paymentAmountInput').value));
    const date = $('paymentDateInput').value;
    const method = $('paymentMethodInput').value || 'UPI';
    const refId = $('paymentRefInput').value.trim();
    const note = $('paymentNoteInput').value.trim();

    let ok = true;
    if (!Number.isFinite(amount) || amount <= 0) { $('paymentAmountError').textContent = 'Enter a valid amount above ₹0.'; $('paymentAmountInput').classList.add('invalid'); ok = false; }
    else if (ui.paymentType === 'principal' && amount > m.remainingPrincipal + EPS) {
      $('paymentAmountError').textContent = `Cannot exceed remaining principal (${C.formatINR(m.remainingPrincipal)}).`;
      $('paymentAmountInput').classList.add('invalid');
      ok = false;
    }
    if (!date || !C.parseLocalDate(date)) { $('paymentDateError').textContent = 'Select a valid payment date.'; $('paymentDateInput').classList.add('invalid'); ok = false; }
    if (!ok) return;

    const finalAmount = ui.paymentType === 'principal' && Math.abs(amount - m.remainingPrincipal) <= EPS ? m.remainingPrincipal : amount;

    const commitPayment = () => {
      const now = new Date().toISOString();
      if (editId) {
        const idx = data.payments.findIndex((p) => p.id === editId);
        if (idx !== -1) {
          const prev = data.payments[idx];
          const version = (Number(prev.version) || 1) + 1;
          data.payments[idx] = { ...prev, type: ui.paymentType, amount: finalAmount, date, method, refId, note, version, updatedAt: now };
          logAudit('payment_updated', 'payment', editId, `Edited ${ui.paymentType} payment for ${loan.friendName}: ${fmtLoanMoney(prev.amount, loan)} → ${fmtLoanMoney(finalAmount, loan)}`, { before: { type: prev.type, amount: prev.amount, date: prev.date }, after: { type: ui.paymentType, amount: finalAmount, date } });
          persistData();
          closeModal($('paymentModal'));
          render();
          if (ui.detailsLoanId === loanId && !$('detailsModal').classList.contains('hidden')) renderDetailsModal(loanId);
          showToast('Payment updated & logged in audit trail.', 'success');
        }
        return;
      }

      const newPayId = C.uid('pay');
      data.payments.push({ id: newPayId, loanId, type: ui.paymentType, amount: finalAmount, date, method, refId, note, reversed: false, version: 1, createdAt: now, updatedAt: now });
      logAudit('payment_recorded', 'payment', newPayId, `Recorded ${fmtLoanMoney(finalAmount, loan)} ${ui.paymentType} payment for ${loan.friendName}`);

      const settleInt = ui.paymentType === 'principal' && $('alsoSettleInterestCheck').checked && m.pendingInterest > EPS;
      if (settleInt) {
        const intId = C.uid('pay');
        data.payments.push({
          id: intId,
          loanId,
          type: 'interest',
          amount: m.pendingInterest,
          date,
          method,
          refId,
          note: note ? `${note} (final interest)` : 'Final pending interest',
          reversed: false,
          version: 1,
          createdAt: new Date(Date.now() + 1).toISOString(),
          updatedAt: now,
        });
        logAudit('payment_recorded', 'payment', intId, `Settled final interest ${fmtLoanMoney(m.pendingInterest, loan)} for ${loan.friendName}`);
      }

      persistData();
      closeModal($('paymentModal'));
      render();
      if (ui.detailsLoanId === loanId && !$('detailsModal').classList.contains('hidden')) renderDetailsModal(loanId);
      showToast(settleInt ? `Settled ${loan.friendName}'s loan completely!` : `Recorded ${fmtLoanMoney(finalAmount, loan)} ${ui.paymentType} payment.`, 'success');
    };

    // Chain duplicate-payment and overpayment confirmation checks cleanly
    const dupes = C.findDuplicatePayments(data.payments, { loanId, type: ui.paymentType, amount: finalAmount, date }, editId || null);
    const overpay = C.checkOverpayment(ui.paymentType, finalAmount, m);

    const runDuplicateOrCommit = () => {
      if (dupes.length > 0) {
        openConfirm({
          title: 'Possible duplicate payment',
          message: `A ${ui.paymentType} payment of ${fmtLoanMoney(finalAmount, loan)} on ${C.formatDisplayDate(date)} already exists for ${loan.friendName}. Save anyway?`,
          label: 'Save Anyway',
          onConfirm: commitPayment,
        });
        return;
      }
      commitPayment();
    };

    if (overpay) {
      let msg = '';
      if (overpay.kind === 'interest-no-due') {
        msg = `No interest is currently due for ${loan.friendName}. Record ${fmtLoanMoney(finalAmount, loan)} as advance interest anyway?`;
      } else if (overpay.kind === 'interest-high') {
        msg = `${fmtLoanMoney(finalAmount, loan)} is ${overpay.ratio}× the current due/periodic interest (${fmtLoanMoney(overpay.expected, loan)}) for ${loan.friendName}. Record this large overpayment anyway?`;
      } else if (overpay.kind === 'penalty-no-due') {
        msg = `No late penalty is currently pending for ${loan.friendName}. Record ${fmtLoanMoney(finalAmount, loan)} penalty payment anyway?`;
      } else {
        msg = `${fmtLoanMoney(finalAmount, loan)} is ${overpay.ratio}× the pending penalty (${fmtLoanMoney(overpay.expected, loan)}) for ${loan.friendName}. Record anyway?`;
      }
      openConfirm({
        title: 'Payment far above amount due',
        message: msg,
        label: 'Save Anyway',
        onConfirm: runDuplicateOrCommit,
      });
      return;
    }

    runDuplicateOrCommit();
  }

  // Details Modal
  function openDetailsModal(loanId) {
    ui.detailsLoanId = loanId;
    renderDetailsModal(loanId);
    openModal($('detailsModal'));
  }

  function renderDetailsModal(loanId) {
    const loan = data.loans.find((l) => l.id === loanId);
    if (!loan) return;
    const m = C.computeLoanMetrics(loan, data.payments, C.getTodayISO(), settings.dueSoonDays);
    const pal = C.getAvatarPalette(loan.friendName);

    $('detailsAvatar').textContent = C.getInitials(loan.friendName);
    $('detailsAvatar').style.background = pal.bg;
    $('detailsAvatar').style.color = pal.fg;
    $('detailsModalTitle').textContent = loan.friendName;
    $('detailsMeta').textContent = `${loan.category || 'Personal'} · Started ${C.formatDisplayDate(loan.startDate)} · ${loan.rate}%/mo (${modeLabel(loan.interestMode)}, ${loan.schedule || 'monthly'})${loan.phone ? ` · ${loan.phone}` : ''}`;

    $('detailsRecordBtn').classList.toggle('hidden', m.isSettled);
    $('detailsRemindBtn').classList.toggle('hidden', m.isSettled);

    const elapsedHtml = m.accruedCycles.slice(-5).reverse().map((c) => {
      const cls = c.paid ? 'cycle-paid' : c.partial ? 'cycle-partial' : 'cycle-unpaid';
      const label = c.paid ? 'Paid' : c.partial ? `Partial (${fmtLoanMoney(c.balance, loan)} left)` : 'Unpaid';
      return `<div class="cycle-row"><span>Cycle ${c.cycle} · ${C.formatDisplayDate(c.dueDate)}</span><span class="tabular"><strong>${fmtLoanMoney(c.interest, loan)}</strong> <span class="cycle-tag ${cls}">${label}</span></span></div>`;
    }).join('');

    const upcomingHtml = m.upcomingCycles.map((c) => `
      <div class="cycle-row"><span>Cycle ${c.cycle} · ${C.formatDisplayDate(c.dueDate)}</span><span class="tabular"><strong>${fmtLoanMoney(c.interest, loan)}</strong> <span class="cycle-tag ${c.prepaid ? 'cycle-paid' : 'cycle-upcoming'}">${c.prepaid ? 'Prepaid' : 'Upcoming'}</span></span></div>
    `).join('');

    const paymentsSorted = m.payments.slice().sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));
    const histHtml =
      paymentsSorted.length === 0
        ? `<div class="details-history-empty">No payments logged yet.</div>`
        : paymentsSorted.map((p) => {
            const isInt = p.type === 'interest';
            const isPen = p.type === 'penalty';
            const pillCls = p.reversed ? 'type-reversed' : isPen ? 'type-penalty' : isInt ? 'type-interest' : 'type-principal';
            const pillLbl = p.reversed ? 'Reversed' : isPen ? 'Penalty' : isInt ? 'Interest' : 'Principal';
            return `
              <div class="ml-item ${p.reversed ? 'row-reversed' : ''}">
                <div class="ml-left">
                  <div class="ml-title">
                    <span class="type-pill ${pillCls}">${pillLbl}</span>
                    <span class="text-muted" style="font-size:0.78rem;">${C.formatDisplayDate(p.date)} · ${C.escapeHtml(p.method || 'UPI')}</span>
                  </div>
                  ${p.reversed && p.reversalReason ? `<div class="ml-sub">Reversed: ${C.escapeHtml(p.reversalReason)}</div>` : (p.note || p.refId ? `<div class="ml-sub">${C.escapeHtml([p.refId, p.note].filter(Boolean).join(' · '))}</div>` : '')}
                </div>
                <div class="ml-right">
                  <span class="ml-amount tabular ${isInt && !p.reversed ? 'text-emerald' : ''}">${fmtLoanMoney(p.amount, loan)}</span>
                  <div class="ml-actions">
                    <button type="button" class="icon-action" data-action="receipt" data-id="${C.escapeHtml(p.id)}" aria-label="Receipt">${ICON.receipt}</button>
                    ${!p.reversed ? `<button type="button" class="icon-action" data-action="edit-payment" data-id="${C.escapeHtml(p.id)}" aria-label="Edit">${ICON.edit}</button>` : ''}
                    ${!p.reversed ? `<button type="button" class="icon-action" data-action="reverse-payment" data-id="${C.escapeHtml(p.id)}" title="Reverse payment" aria-label="Reverse">${ICON.reverse}</button>` : ''}
                    <button type="button" class="icon-action danger" data-action="delete-payment" data-id="${C.escapeHtml(p.id)}" aria-label="Delete">${ICON.trash}</button>
                  </div>
                </div>
              </div>
            `;
          }).join('');

    $('detailsBody').innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <span class="status-badge ${m.badgeClass}">${C.escapeHtml(m.badgeText)}</span>
        <span class="text-muted" style="font-size:0.82rem;">${m.isSettled ? 'Loan fully settled' : (!m.nextDueDate ? C.escapeHtml(m.badgeText) : `Next due: <strong>${C.formatDisplayDate(m.nextDueDate)}</strong>`)}</span>
      </div>
      <div class="details-grid">
        <div class="detail-tile"><span>Remaining Principal</span><strong class="tabular">${fmtLoanMoney(m.remainingPrincipal, loan)}</strong></div>
        <div class="detail-tile"><span>${loan.interestMode === 'emi' ? 'Monthly EMI' : 'Period Interest'}</span><strong class="tabular">${fmtLoanMoney(loan.interestMode === 'emi' ? m.emiAmount : m.monthlyInterest, loan)}</strong></div>
        <div class="detail-tile"><span>Pending Interest</span><strong class="tabular ${m.pendingInterest > EPS ? 'text-danger' : ''}">${fmtLoanMoney(m.pendingInterest, loan)}</strong></div>
        <div class="detail-tile"><span>Early Closure Payoff</span><strong class="tabular text-emerald">${fmtLoanMoney(m.payoffAmount, loan)}</strong></div>
      </div>
      ${m.pendingPenalty > EPS ? `<div class="details-note-box" style="border-color:var(--warning-border);background:var(--warning-bg);color:var(--warning);"><strong>Late Penalty Pending:</strong> ${fmtLoanMoney(m.pendingPenalty, loan)} (${loan.graceDays || 0}d grace)</div>` : ''}
      ${loan.note ? `<div class="details-note-box"><strong>Note:</strong> ${C.escapeHtml(loan.note)}</div>` : ''}
      ${elapsedHtml || upcomingHtml ? `<div><div class="details-section-title">Interest Cycle Schedule</div>${elapsedHtml}${upcomingHtml}</div>` : ''}
      <div><div class="details-section-title">Payment History (${paymentsSorted.length})</div><div class="details-history-list">${histHtml}</div></div>
    `;
  }

  // Reminder Composer Modal
  function openReminderModal(loanId) {
    const loan = data.loans.find((l) => l.id === loanId);
    if (!loan) return;
    ui.reminderLoanId = loanId;
    ui.reminderTone = settings.reminderTone || 'friendly';
    $('reminderTitle').textContent = `Remind ${loan.friendName}`;
    $('reminderSubtitle').textContent = loan.phone ? `Phone: ${loan.phone}` : 'Add a phone number in Edit Loan for direct WhatsApp/SMS';
    updateReminderMessage();
    openModal($('reminderModal'));
  }

  function updateReminderMessage() {
    const loan = data.loans.find((l) => l.id === ui.reminderLoanId);
    if (!loan) return;
    const m = C.computeLoanMetrics(loan, data.payments, C.getTodayISO(), settings.dueSoonDays);
    document.querySelectorAll('[data-rem-tone]').forEach((b) => b.classList.toggle('active', b.dataset.remTone === ui.reminderTone));

    const msg = C.buildReminderMessage(m, settings, ui.reminderTone);
    $('reminderMessageInput').value = msg;
    syncReminderLinks();

    const hint = !settings.upiId
      ? 'Tip: Add your UPI ID in Settings → Profile to auto-include it in every reminder.'
      : '';
    $('reminderPhoneHint').textContent = hint;
  }

  function syncReminderLinks() {
    const loan = data.loans.find((l) => l.id === ui.reminderLoanId);
    const rawMsg = $('reminderMessageInput').value;
    const msg = encodeURIComponent(rawMsg);
    const normPhone = loan ? C.normalizePhoneForLink(loan.phone) : '';
    const m = loan ? C.computeLoanMetrics(loan, data.payments, C.getTodayISO(), settings.dueSoonDays) : null;
    $('remWhatsAppLink').href = normPhone ? `https://wa.me/${normPhone}?text=${msg}` : `https://wa.me/?text=${msg}`;
    $('remSmsLink').href = normPhone ? `sms:${normPhone}?body=${msg}` : `sms:?body=${msg}`;
    $('remEmailLink').href = C.buildEmailLink(loan ? loan.email : '', m ? C.buildReminderEmailSubject(m) : 'Payment Reminder', rawMsg);
  }

  // Receipt Modal
  function openReceiptModal(paymentId) {
    const payment = data.payments.find((p) => p.id === paymentId);
    if (!payment) return;
    const loan = data.loans.find((l) => l.id === payment.loanId);
    if (!loan) return;
    const m = C.computeLoanMetrics(loan, data.payments, C.getTodayISO(), settings.dueSoonDays);
    const text = C.buildReceiptText(payment, m, settings);

    $('receiptBody').innerHTML = `
      <div class="receipt-card">
        <div class="receipt-head">
          <div class="text-muted" style="font-size:0.72rem;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;">${C.escapeHtml(settings.lenderName || 'PennyWise Ledger')}</div>
          <div class="receipt-amount tabular">${fmtLoanMoney(payment.amount, loan)}</div>
          <div style="font-size:0.8rem;color:var(--text-secondary);">${payment.type === 'principal' ? 'Principal Repayment' : payment.type === 'penalty' ? 'Late Penalty Payment' : 'Interest Payment'}${payment.reversed ? ' · REVERSED' : ''} · ${C.formatDisplayDate(payment.date)}</div>
        </div>
        <div class="receipt-row"><span>Received From</span><strong>${C.escapeHtml(loan.friendName)}</strong></div>
        <div class="receipt-row"><span>Method</span><strong>${C.escapeHtml(payment.method || 'UPI')}</strong></div>
        ${payment.refId ? `<div class="receipt-row"><span>Reference / UTR</span><strong class="tabular">${C.escapeHtml(payment.refId)}</strong></div>` : ''}
        ${payment.note ? `<div class="receipt-row"><span>Note</span><strong>${C.escapeHtml(payment.note)}</strong></div>` : ''}
        <div class="receipt-row"><span>Remaining Principal</span><strong class="tabular">${C.formatINR(m.remainingPrincipal)}</strong></div>
        <div class="receipt-row"><span>Pending Interest</span><strong class="tabular">${C.formatINR(m.pendingInterest)}</strong></div>
        <div class="receipt-row"><span>Receipt ID</span><strong class="tabular" style="font-size:0.74rem;">${C.escapeHtml(payment.id)}</strong></div>
      </div>
    `;

    $('receiptCopyBtn').onclick = async () => {
      const ok = await C.copyText(text);
      showToast(ok ? 'Receipt copied to clipboard.' : 'Could not copy receipt.', ok ? 'success' : 'error');
    };
    const phone = C.normalizePhoneForLink(loan.phone);
    $('receiptShareBtn').href = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;

    openModal($('receiptModal'));
  }

  // Confirm Dialog & Deletes
  function openConfirm({ title, message, label = 'Confirm', onConfirm }) {
    $('confirmTitle').textContent = title;
    $('confirmMessage').textContent = message;
    $('confirmActionBtn').textContent = label;
    ui.confirmCallback = onConfirm;
    openModal($('confirmModal'));
  }

  function reversePayment(paymentId) {
    const p = data.payments.find((x) => x.id === paymentId);
    if (!p || p.reversed) return;
    const loan = data.loans.find((l) => l.id === p.loanId);
    const name = loan ? loan.friendName : 'this loan';
    openConfirm({
      title: 'Reverse payment?',
      message: `Mark ${fmtLoanMoney(p.amount, loan)} (${p.type}) for ${name} as Reversed? It stays visible for audit history and is excluded from all totals & balances.`,
      label: 'Reverse Payment',
      onConfirm: () => {
        const idx = data.payments.findIndex((x) => x.id === paymentId);
        if (idx === -1) return;
        const now = new Date().toISOString();
        const prev = data.payments[idx];
        data.payments[idx] = { ...prev, reversed: true, reversedAt: now, reversalReason: 'Reversed by lender', version: (Number(prev.version) || 1) + 1, updatedAt: now };
        logAudit('payment_reversed', 'payment', paymentId, `Reversed ${fmtLoanMoney(prev.amount, loan)} ${prev.type} payment for ${name}`);
        persistData();
        render();
        if (ui.detailsLoanId && !$('detailsModal').classList.contains('hidden')) renderDetailsModal(ui.detailsLoanId);
        showToast('Payment reversed & balances recalculated.', 'success');
      },
    });
  }

  function deletePayment(paymentId) {
    const p = data.payments.find((x) => x.id === paymentId);
    if (!p) return;
    const loan = data.loans.find((l) => l.id === p.loanId);
    const name = loan?.friendName || 'this loan';
    openConfirm({
      title: 'Move payment to Recycle Bin?',
      message: `Move ${fmtLoanMoney(p.amount, loan)} (${p.type}) for ${name} on ${C.formatDisplayDate(p.date)} to the Recycle Bin? You can restore it anytime.`,
      label: 'Move to Trash',
      onConfirm: () => {
        ensureV5Containers();
        data.trash.payments.unshift({ ...p, deletedAt: new Date().toISOString(), loanName: name });
        data.payments = data.payments.filter((x) => x.id !== paymentId);
        logAudit('payment_trashed', 'payment', paymentId, `Moved ${fmtLoanMoney(p.amount, loan)} ${p.type} payment (${name}) to Recycle Bin`);
        persistData({ type: 'payment', id: paymentId });
        render();
        if (ui.detailsLoanId && !$('detailsModal').classList.contains('hidden')) renderDetailsModal(ui.detailsLoanId);
        showToast('Payment moved to Recycle Bin.');
      },
    });
  }

  function deleteLoan(loanId) {
    const loan = data.loans.find((l) => l.id === loanId);
    if (!loan) return;
    const linkedPayments = data.payments.filter((p) => p.loanId === loanId);
    const count = linkedPayments.length;
    openConfirm({
      title: `Move ${loan.friendName}'s loan to Recycle Bin?`,
      message: count > 0 ? `Moves the loan and its ${count} payment records to the Recycle Bin so you can restore them if needed.` : `Moves ${loan.friendName}'s loan to the Recycle Bin.`,
      label: 'Move to Trash',
      onConfirm: () => {
        ensureV5Containers();
        const removedPayIds = linkedPayments.map((p) => p.id);
        data.trash.loans.unshift({ ...loan, deletedAt: new Date().toISOString(), deletedPayments: linkedPayments });
        data.loans = data.loans.filter((l) => l.id !== loanId);
        data.payments = data.payments.filter((p) => p.loanId !== loanId);
        data.reminders = (data.reminders || []).filter((r) => r.loanId !== loanId);
        logAudit('loan_trashed', 'loan', loanId, `Moved ${loan.friendName}'s loan (${count} payments) to Recycle Bin`);
        removedPayIds.forEach((pid) => { if (SYNC) SYNC.markDirty({ type: 'payment', id: pid }, C.getActiveUserId()); });
        persistData({ type: 'loan', id: loanId });
        closeModal($('detailsModal'));
        render();
        showToast(`Moved ${loan.friendName}'s loan to Recycle Bin.`);
      },
    });
  }

  // --- Trash / Recycle Bin Modal ---
  function openTrashModal(tab) {
    if (tab) ui.trashTab = tab;
    renderTrashModal();
    openModal($('trashModal'));
  }

  function renderTrashModal() {
    ensureV5Containers();
    $('trashLoansCount').textContent = data.trash.loans.length;
    $('trashPaymentsCount').textContent = data.trash.payments.length;
    $('trashTabLoans').classList.toggle('active', ui.trashTab === 'loans');
    $('trashTabPayments').classList.toggle('active', ui.trashTab === 'payments');
    $('emptyTrashBtn').classList.toggle('hidden', getTrashTotalCount() === 0);

    const body = $('trashListBody');
    if (ui.trashTab === 'loans') {
      if (data.trash.loans.length === 0) {
        body.innerHTML = '<div class="feed-empty">No deleted loans in the Recycle Bin.</div>';
        return;
      }
      body.innerHTML = data.trash.loans.map((l) => `
        <div class="v5-item-card">
          <div class="v5-item-meta">
            <strong>${C.escapeHtml(l.friendName)} · ${fmtLoanMoney(l.principal, l)}</strong>
            <span>Deleted ${l.deletedAt ? C.formatDisplayDate(l.deletedAt.slice(0, 10)) : 'recently'} · ${(l.deletedPayments || []).length} payment(s)</span>
          </div>
          <div class="v5-item-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-trash-restore-loan="${C.escapeHtml(l.id)}">Restore</button>
            <button type="button" class="btn btn-ghost btn-sm text-danger" data-trash-purge-loan="${C.escapeHtml(l.id)}">Delete Forever</button>
          </div>
        </div>
      `).join('');
    } else {
      if (data.trash.payments.length === 0) {
        body.innerHTML = '<div class="feed-empty">No deleted payments in the Recycle Bin.</div>';
        return;
      }
      body.innerHTML = data.trash.payments.map((p) => `
        <div class="v5-item-card">
          <div class="v5-item-meta">
            <strong>${C.escapeHtml(p.loanName || 'Loan')} · ${C.formatINR(p.amount)} (${C.escapeHtml(p.type)})</strong>
            <span>Paid ${C.formatDisplayDate(p.date)} · Deleted ${p.deletedAt ? C.formatDisplayDate(p.deletedAt.slice(0, 10)) : 'recently'}</span>
          </div>
          <div class="v5-item-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-trash-restore-pay="${C.escapeHtml(p.id)}">Restore</button>
            <button type="button" class="btn btn-ghost btn-sm text-danger" data-trash-purge-pay="${C.escapeHtml(p.id)}">Delete Forever</button>
          </div>
        </div>
      `).join('');
    }
  }

  // --- Audit Log Modal ---
  function openAuditModal() {
    ensureV5Containers();
    const list = data.auditLog;
    $('auditListBody').innerHTML = list.length === 0
      ? '<div class="feed-empty">No audit events recorded yet.</div>'
      : list.map((a) => {
          const cls = a.action.includes('create') || a.action.includes('record') ? 'is-create'
            : a.action.includes('restore') ? 'is-restore'
            : a.action.includes('reverse') ? 'is-reverse'
            : a.action.includes('trash') || a.action.includes('purge') || a.action.includes('delete') ? 'is-delete'
            : a.action.includes('conflict') ? 'is-conflict' : '';
          return `
            <div class="v5-item-card">
              <div class="v5-item-meta">
                <strong><span class="audit-badge ${cls}">${C.escapeHtml(a.action.replace(/_/g, ' '))}</span> ${C.escapeHtml(a.summary)}</strong>
                <span>${new Date(a.createdAt).toLocaleString('en-IN')} · ${C.escapeHtml(a.entityType)}</span>
              </div>
            </div>
          `;
        }).join('');
    openModal($('auditModal'));
  }

  // --- Borrower Portal Link Manager ---
  function buildBorrowerPortalUrl(token) {
    const base = location.href.split('#')[0].split('?')[0].replace(/index\.html$/i, '');
    const prefix = base.endsWith('/') ? base : `${base}/`;
    return `${prefix}borrower.html?token=${encodeURIComponent(token)}`;
  }

  function buildBorrowerSnapshot(loan) {
    const m = C.computeLoanMetrics(loan, data.payments, C.getTodayISO(), settings.dueSoonDays);
    return {
      lenderName: settings.lenderName || 'PennyWise Ledger',
      upiId: settings.upiId || '',
      friendName: loan.friendName,
      currency: loan.currency || 'INR',
      startDate: loan.startDate,
      rate: loan.rate,
      interestMode: loan.interestMode || 'reducing',
      schedule: loan.schedule || 'monthly',
      originalPrincipal: m.originalPrincipal,
      remainingPrincipal: m.remainingPrincipal,
      periodInterest: loan.interestMode === 'emi' ? m.emiAmount : m.monthlyInterest,
      pendingInterest: m.pendingInterest,
      pendingPenalty: m.pendingPenalty || 0,
      payoffAmount: m.payoffAmount,
      statusText: m.badgeText,
      isSettled: m.isSettled,
      nextDueDate: m.isSettled ? null : m.nextDueDate,
      updatedAt: new Date().toISOString(),
      payments: m.activePayments.slice().sort((a, b) => b.date.localeCompare(a.date)).map((p) => ({
        date: p.date,
        type: p.type,
        amount: p.amount,
        method: p.method || 'UPI',
        refId: p.refId || '',
      })),
    };
  }

  async function openPortalModal(loanId) {
    const loan = data.loans.find((l) => l.id === loanId);
    if (!loan) return;
    $('portalLoanIdInput').value = loanId;
    $('portalTitle').textContent = `Borrower Portal — ${loan.friendName}`;
    $('portalGeneratedBox').classList.add('hidden');
    $('portalLinksList').innerHTML = '<div class="feed-empty">Loading links…</div>';
    openModal($('portalModal'));

    if (!SYNC || !SYNC.getCurrentUser()) {
      $('portalLinksList').innerHTML = '<div class="feed-empty">Sign in with your email in Settings to generate live read-only Borrower Portal links.</div>';
      return;
    }
    const res = await SYNC.listPortalLinks(loanId);
    if (!res.ok) {
      $('portalLinksList').innerHTML = `<div class="feed-empty">Portal table not enabled yet. Run <code>supabase/migrations/v5_upgrade.sql</code> once in Supabase SQL Editor. (${C.escapeHtml(res.error || '')})</div>`;
      return;
    }
    renderPortalLinksList(res.links, loan);
  }

  function renderPortalLinksList(links, loan) {
    if (!links || links.length === 0) {
      $('portalLinksList').innerHTML = '<div class="feed-empty">No portal links created for this borrower yet.</div>';
      return;
    }
    $('portalLinksList').innerHTML = links.map((lnk) => {
      const expired = lnk.expires_at && Date.parse(lnk.expires_at) < Date.now();
      const status = lnk.revoked ? 'Revoked' : expired ? 'Expired' : (lnk.expires_at ? `Active · exp ${C.formatShortDate(lnk.expires_at.slice(0, 10))}` : 'Active · No expiry');
      const url = buildBorrowerPortalUrl(lnk.token);
      return `
        <div class="v5-item-card">
          <div class="v5-item-meta">
            <strong>${C.escapeHtml(status)}</strong>
            <span>Created ${C.formatDisplayDate(lnk.created_at.slice(0, 10))} · Token …${C.escapeHtml(lnk.token.slice(-6))}</span>
          </div>
          <div class="v5-item-actions">
            ${!lnk.revoked && !expired ? `<button type="button" class="btn btn-secondary btn-sm" data-portal-copy="${C.escapeHtml(url)}">Copy</button>` : ''}
            ${!lnk.revoked ? `<button type="button" class="btn btn-ghost btn-sm text-danger" data-portal-revoke="${C.escapeHtml(lnk.id)}" data-portal-loan="${C.escapeHtml(loan.id)}">Revoke</button>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  // --- Exports & Backups ---

  function exportLoansCSV() {
    const allMetrics = getMetricsList();
    const headers = ['Friend Name', 'Phone', 'Category', 'Currency', 'Schedule', 'Start Date', 'Original Principal', 'Remaining Principal', 'Rate (%/mo)', 'Method', 'Period Interest', 'Accrued Interest', 'Interest Paid', 'Pending Interest', 'Pending Penalty', 'Early Payoff', 'Status', 'Next Due Date', 'Note'];
    const rows = allMetrics.map((m) => [
      m.loan.friendName, m.loan.phone || '', m.loan.category || 'Personal', m.loan.currency || 'INR', m.loan.schedule || 'monthly', m.loan.startDate,
      m.originalPrincipal, m.remainingPrincipal, m.loan.rate, m.loan.interestMode,
      m.loan.interestMode === 'emi' ? m.emiAmount : m.monthlyInterest, m.totalAccrued, m.totalInterestPaid, m.pendingInterest,
      m.pendingPenalty || 0, m.payoffAmount, m.badgeText, m.isSettled ? '' : m.nextDueDate || '', m.loan.note || '',
    ]);
    C.downloadFile(C.toCSV(headers, rows), `pennywise-loans-${C.getTodayISO()}.csv`, 'text/csv;charset=utf-8');
    showToast('Loans ledger exported as CSV.', 'success');
  }

  function exportPaymentsCSV() {
    const loanMap = new Map(data.loans.map((l) => [l.id, l]));
    const headers = ['Date', 'Friend Name', 'Type', 'Amount', 'Currency', 'Reversed', 'Method', 'Reference ID', 'Note', 'Entry ID'];
    const rows = data.payments
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((p) => {
        const l = loanMap.get(p.loanId);
        return [p.date, l?.friendName || 'Deleted loan', p.type, p.amount, l?.currency || 'INR', p.reversed ? 'Yes' : 'No', p.method || 'UPI', p.refId || '', p.note || '', p.id];
      });
    C.downloadFile(C.toCSV(headers, rows), `pennywise-payments-${C.getTodayISO()}.csv`, 'text/csv;charset=utf-8');
    showToast('Payment history exported as CSV.', 'success');
  }

  function exportJsonBackup() {
    ensureV5Containers();
    const payload = {
      app: 'PennyWise',
      schemaVersion: 5,
      exportedAt: new Date().toISOString(),
      loans: data.loans,
      payments: data.payments,
      reminders: data.reminders || [],
      trash: data.trash,
      auditLog: data.auditLog,
      settings: { ...settings, security: { pinEnabled: false, pinSalt: '', pinHash: '', pinLength: 4, autoLockMinutes: 5 } }, // never export PIN hash
    };
    C.downloadFile(JSON.stringify(payload, null, 2), `pennywise-backup-${C.getTodayISO()}.json`, 'application/json');
    settings.lastBackupAt = new Date().toISOString();
    logAudit('backup_exported', 'system', '', `Exported JSON backup (${data.loans.length} loans, ${data.payments.length} payments)`);
    persistData();
    persistSettings();
    render();
    showToast('Complete JSON backup downloaded.', 'success');
  }

  function handleImportFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || !Array.isArray(parsed.loans) || !Array.isArray(parsed.payments)) {
          throw new Error('Invalid backup structure');
        }
        const validLoans = parsed.loans.map(C.normalizeLoan).filter(Boolean);
        const validPayments = parsed.payments.map(C.normalizePayment).filter(Boolean);
        const validReminders = Array.isArray(parsed.reminders) ? parsed.reminders.map(C.normalizeReminder).filter(Boolean) : [];
        const validTrash = parsed.trash && typeof parsed.trash === 'object'
          ? { loans: Array.isArray(parsed.trash.loans) ? parsed.trash.loans : [], payments: Array.isArray(parsed.trash.payments) ? parsed.trash.payments : [] }
          : { loans: [], payments: [] };
        const validAudit = Array.isArray(parsed.auditLog) ? parsed.auditLog.map(C.normalizeAuditEntry).filter(Boolean) : [];
        ui.pendingImport = { loans: validLoans, payments: validPayments, reminders: validReminders, trash: validTrash, auditLog: validAudit, settings: parsed.settings || null };

        $('importSummaryText').textContent = `Backup contains ${validLoans.length} valid loan(s) and ${validPayments.length} payment record(s). Merge (duplicate-proof) or replace everything?`;
        openModal($('importModal'));
      } catch {
        showToast('Invalid JSON backup file.', 'error');
      } finally {
        $('importFileInput').value = '';
      }
    };
    reader.readAsText(file);
  }

  function applyImport(mode) {
    if (!ui.pendingImport) return;
    C.savePreImportSnapshot(data, settings);

    if (mode === 'replace') {
      data = {
        loans: ui.pendingImport.loans,
        payments: ui.pendingImport.payments,
        reminders: ui.pendingImport.reminders || [],
        trash: ui.pendingImport.trash || { loans: [], payments: [] },
        auditLog: ui.pendingImport.auditLog || [],
      };
      if (ui.pendingImport.settings) {
        const keepSec = settings.security;
        settings = C.normalizeSettings(ui.pendingImport.settings);
        settings.security = keepSec;
        persistSettings();
      }
    } else {
      ensureV5Containers();
      const existingLoanIds = new Set(data.loans.map((l) => l.id));
      const existingPayIds = new Set(data.payments.map((p) => p.id));
      const existingRemIds = new Set((data.reminders || []).map((r) => r.id));
      ui.pendingImport.loans.forEach((l) => { if (!existingLoanIds.has(l.id)) data.loans.push(l); });
      ui.pendingImport.payments.forEach((p) => { if (!existingPayIds.has(p.id)) data.payments.push(p); });
      (ui.pendingImport.reminders || []).forEach((r) => { if (!existingRemIds.has(r.id)) data.reminders.push(r); });
    }

    logAudit('backup_imported', 'system', '', `Imported backup (${mode}) — ${data.loans.length} loans, ${data.payments.length} payments`);
    ui.pendingImport = null;
    persistData();
    closeModal($('importModal'));
    render();
    showToast(`Backup ${mode === 'replace' ? 'restored' : 'merged'} successfully!`, 'success');
  }

  function loadSampleData() {
    const today = C.getTodayISO();
    const s1 = C.addDaysISO(C.addMonthsAnchored(today, -2), -10);
    const s2 = C.addDaysISO(C.addMonthsAnchored(today, -1), 2);
    const s3 = C.addDaysISO(C.addMonthsAnchored(today, -2), 14);
    const s4 = C.addMonthsAnchored(today, -3);
    const now = new Date().toISOString();

    const l1 = { id: C.uid('loan'), friendName: 'Rohan Sharma', phone: '9876543210', email: 'rohan@example.com', principal: 50000, rate: 2, startDate: s1, category: 'Emergency', interestMode: 'reducing', note: 'UPI · hospital bill', autoRemind: { enabled: true, channel: 'whatsapp', daysBefore: 3, repeatDays: 3 }, createdAt: now, updatedAt: now };
    const l2 = { id: C.uid('loan'), friendName: 'Priya Nair', phone: '9812345678', email: 'priya@example.com', principal: 25000, rate: 1.5, startDate: s2, category: 'Personal', interestMode: 'reducing', note: 'Bike down payment', autoRemind: { enabled: true, channel: 'both', daysBefore: 3, repeatDays: 3 }, createdAt: now, updatedAt: now };
    const l3 = { id: C.uid('loan'), friendName: 'Karthik Reddy', phone: '9700112233', email: '', principal: 80000, rate: 2, startDate: s3, category: 'Business', interestMode: 'reducing', note: 'Shop inventory', autoRemind: { enabled: false, channel: 'whatsapp', daysBefore: 3, repeatDays: 3 }, createdAt: now, updatedAt: now };
    const l4 = { id: C.uid('loan'), friendName: 'Ananya Verma', phone: '9988776655', email: '', principal: 15000, rate: 2, startDate: s4, category: 'Travel', interestMode: 'reducing', note: 'Goa trip deposit', autoRemind: { enabled: false, channel: 'whatsapp', daysBefore: 3, repeatDays: 3 }, createdAt: now, updatedAt: now };

    data.loans.unshift(l1, l2, l3, l4);
    data.payments.push(
      { id: C.uid('pay'), loanId: l1.id, type: 'interest', amount: 1000, date: C.addMonthsAnchored(s1, 1), method: 'UPI', refId: 'UPI442190', note: 'Month 1 interest', createdAt: now, updatedAt: now },
      { id: C.uid('pay'), loanId: l3.id, type: 'interest', amount: 1600, date: C.addMonthsAnchored(s3, 1), method: 'Bank Transfer', refId: 'IMPS77812', note: 'Month 1 interest', createdAt: now, updatedAt: now },
      { id: C.uid('pay'), loanId: l3.id, type: 'principal', amount: 30000, date: C.addDaysISO(C.addMonthsAnchored(s3, 1), 3), method: 'Bank Transfer', refId: 'IMPS88914', note: 'Partial repayment', createdAt: now, updatedAt: now },
      { id: C.uid('pay'), loanId: l4.id, type: 'interest', amount: 300, date: C.addMonthsAnchored(s4, 1), method: 'UPI', refId: '', note: '', createdAt: now, updatedAt: now },
      { id: C.uid('pay'), loanId: l4.id, type: 'interest', amount: 300, date: C.addMonthsAnchored(s4, 2), method: 'UPI', refId: '', note: '', createdAt: now, updatedAt: now },
      { id: C.uid('pay'), loanId: l4.id, type: 'interest', amount: 300, date: today, method: 'Cash', refId: '', note: 'Final month interest', createdAt: now, updatedAt: now },
      { id: C.uid('pay'), loanId: l4.id, type: 'principal', amount: 15000, date: today, method: 'UPI', refId: 'UPI998211', note: 'Full settlement', createdAt: now, updatedAt: now }
    );
    persistData();
    render();
    showToast('Loaded 4 sample loans to preview all features.', 'success');
  }

  // --- Auth Overlay (Email Login / Sign Up / Reset) ---

  function openAuthOverlay(mode = 'signin') {
    setAuthMode(mode);
    $('authOverlay').classList.remove('hidden');
  }

  function closeAuthOverlay() {
    $('authOverlay').classList.add('hidden');
  }

  function setAuthMode(mode) {
    ui.authMode = mode;
    $('authError').textContent = '';
    $('authSuccess').classList.add('hidden');
    $('authTabSignIn').classList.toggle('active', mode === 'signin');
    $('authTabSignUp').classList.toggle('active', mode === 'signup');
    $('authPasswordGroup').classList.toggle('hidden', mode === 'forgot');
    $('authPasswordInput').required = mode !== 'forgot';
    $('authTitle').textContent = mode === 'signup' ? 'Create Your Account' : mode === 'forgot' ? 'Reset Password' : 'PennyWise Cloud';
    $('authSubmitBtn').textContent = mode === 'signup' ? 'Create Account' : mode === 'forgot' ? 'Send Reset Email' : 'Sign In';
    $('authForgotBtn').textContent = mode === 'forgot' ? 'Back to Sign In' : 'Forgot password?';
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    const email = $('authEmailInput').value.trim();
    const password = $('authPasswordInput').value;
    $('authError').textContent = '';
    $('authSuccess').classList.add('hidden');

    if (!email) { $('authError').textContent = 'Please enter your email address.'; return; }
    if (ui.authMode !== 'forgot' && password.length < 6) { $('authError').textContent = 'Password must be at least 6 characters.'; return; }
    if (!SYNC || !SYNC.isConfigured()) {
      $('authError').textContent = 'Cloud authentication is currently unavailable. Please try again later.';
      return;
    }

    $('authSubmitBtn').disabled = true;
    try {
      if (ui.authMode === 'forgot') {
        const { error } = await SYNC.sendPasswordReset(email);
        if (error) throw error;
        $('authSuccess').textContent = 'Password reset link sent! Check your email inbox.';
        $('authSuccess').classList.remove('hidden');
      } else if (ui.authMode === 'signup') {
        const { data: res, error } = await SYNC.signUp(email, password);
        if (error) throw error;
        if (res && res.session && res.user) {
          closeAuthOverlay();
          await activateUserContext(res.user, { showFeedback: true });
          showToast('Account created & isolated workspace ready!', 'success');
        } else {
          $('authSuccess').textContent = 'Account created! Check your email to confirm, then Sign In.';
          $('authSuccess').classList.remove('hidden');
          setAuthMode('signin');
        }
      } else {
        const { data: res, error } = await SYNC.signIn(email, password);
        if (error) throw error;
        closeAuthOverlay();
        await activateUserContext(res.user, { showFeedback: true });
        showToast(`Signed in as ${res.user.email}.`, 'success');
      }
    } catch (err) {
      $('authError').textContent = err.message || 'Authentication failed.';
    } finally {
      $('authSubmitBtn').disabled = false;
    }
  }

  // --- PIN Lock Screen ---

  function resetIdleLockTimer() {
    if (idleLockTimer) {
      clearTimeout(idleLockTimer);
      idleLockTimer = null;
    }
    if (!settings.security.pinEnabled || ui.isLocked || settings.security.autoLockMinutes <= 0) return;
    idleLockTimer = setTimeout(() => {
      if (settings.security.pinEnabled && !ui.isLocked) showLockScreen();
    }, settings.security.autoLockMinutes * 60000);
  }

  function showLockScreen() {
    if (!settings.security.pinEnabled) return;
    if (idleLockTimer) {
      clearTimeout(idleLockTimer);
      idleLockTimer = null;
    }
    ui.isLocked = true;
    ui.pinBuffer = '';
    const remMs = (Number(settings.security.lockoutUntil) || 0) - Date.now();
    $('lockError').textContent = remMs > 0 ? `Too many attempts. Try again in ${Math.ceil(remMs / 1000)}s.` : '';
    renderPinDots();
    $('lockOverlay').classList.remove('hidden');
  }

  function hideLockScreen() {
    ui.isLocked = false;
    ui.pinBuffer = '';
    $('lockOverlay').classList.add('hidden');
    resetIdleLockTimer();
  }

  function renderPinDots() {
    const len = settings.security.pinLength || 4;
    $('pinDots').innerHTML = Array.from({ length: len })
      .map((_, i) => `<span class="pin-dot ${i < ui.pinBuffer.length ? 'filled' : ''}"></span>`)
      .join('');
  }

  async function handlePinDigit(key) {
    const len = settings.security.pinLength || 4;
    const remMs = (Number(settings.security.lockoutUntil) || 0) - Date.now();
    if (remMs > 0) {
      $('lockError').textContent = `Locked for ${Math.ceil(remMs / 1000)}s after repeated failed attempts.`;
      return;
    }

    $('lockError').textContent = '';
    if (key === 'clear') { ui.pinBuffer = ''; renderPinDots(); return; }
    if (key === 'back') { ui.pinBuffer = ui.pinBuffer.slice(0, -1); renderPinDots(); return; }
    if (ui.pinBuffer.length >= len) return;

    ui.pinBuffer += key;
    renderPinDots();

    if (ui.pinBuffer.length === len) {
      const entered = ui.pinBuffer;
      const ok = await C.verifyPin(entered, settings.security);
      if (ok) {
        let changed = false;
        if ((settings.security.failedAttempts || 0) > 0 || (settings.security.lockoutUntil || 0) > 0) {
          settings.security.failedAttempts = 0;
          settings.security.lockoutUntil = 0;
          changed = true;
        }
        // Transparently upgrade legacy single-round SHA-256 PINs to PBKDF2 when available
        if (settings.security.pinAlgo !== 'pbkdf2-sha256-v1') {
          try {
            const upgraded = await C.createPinRecord(entered);
            if (upgraded && upgraded.pinAlgo === 'pbkdf2-sha256-v1') {
              Object.assign(settings.security, upgraded);
              changed = true;
            }
          } catch {
            // keep existing valid PIN hash if upgrade fails
          }
        }
        if (changed) persistSettings();
        hideLockScreen();
      } else {
        const nextFails = (Number(settings.security.failedAttempts) || 0) + 1;
        settings.security.failedAttempts = nextFails;
        const lockMs = C.getPinLockoutMs(nextFails);
        if (lockMs > 0) {
          settings.security.lockoutUntil = Date.now() + lockMs;
          $('lockError').textContent = `Too many attempts. Locked for ${Math.ceil(lockMs / 1000)}s.`;
        } else {
          const left = 5 - nextFails;
          $('lockError').textContent = `Incorrect PIN. ${left} attempt${left === 1 ? '' : 's'} left before cooldown.`;
        }
        persistSettings();
        const dots = $('pinDots');
        dots.classList.remove('shake');
        void dots.offsetWidth;
        dots.classList.add('shake');
        ui.pinBuffer = '';
        setTimeout(renderPinDots, 180);
      }
    }
  }

  // --- Toasts ---

  function showToast(msg, type = 'default') {
    const t = document.createElement('div');
    t.className = `toast ${type !== 'default' ? `toast-${type}` : ''}`;
    t.textContent = msg;
    $('toastContainer').appendChild(t);
    setTimeout(() => {
      t.style.opacity = '0';
      t.style.transform = 'translateY(8px)';
      t.style.transition = 'all 0.2s ease';
      setTimeout(() => t.remove(), 220);
    }, 3000);
  }

  // --- Event Wiring ---

  function bindEvents() {
    // Global click delegation
    document.addEventListener('click', (e) => {
      const closeBtn = e.target.closest('[data-close-modal]');
      if (closeBtn) {
        const el = $(closeBtn.dataset.closeModal);
        if (el) closeModal(el);
      }

      const navBtn = e.target.closest('[data-nav]');
      if (navBtn) {
        navigateTo(navBtn.dataset.nav);
        return;
      }

      const trig = e.target.closest('[data-trigger]');
      if (trig) {
        const t = trig.dataset.trigger;
        if (t === 'new-loan') openLoanModal(null);
        else if (t === 'load-sample') loadSampleData();
        else if (t === 'import-backup') $('importFileInput').click();
        return;
      }

      const act = e.target.closest('[data-action]');
      if (act) {
        const { action, id } = act.dataset;
        if (action === 'record') openPaymentModal(id, null);
        else if (action === 'edit-payment') {
          const p = data.payments.find((x) => x.id === id);
          if (p) openPaymentModal(p.loanId, p);
        }
        else if (action === 'reverse-payment') reversePayment(id);
        else if (action === 'delete-payment') deletePayment(id);
        else if (action === 'details') openDetailsModal(id);
        else if (action === 'remind') openReminderModal(id);
        else if (action === 'receipt') openReceiptModal(id);
        return;
      }

      // Trash restore & permanent purge actions
      const rstLoan = e.target.closest('[data-trash-restore-loan]');
      if (rstLoan) {
        const tid = rstLoan.dataset.trashRestoreLoan;
        const item = data.trash.loans.find((l) => l.id === tid);
        if (item) {
          const { deletedAt, deletedPayments, ...cleanLoan } = item;
          cleanLoan.version = (Number(cleanLoan.version) || 1) + 1;
          cleanLoan.updatedAt = new Date().toISOString();
          data.loans.unshift(C.normalizeLoan(cleanLoan));
          (deletedPayments || []).forEach((dp) => {
            if (!data.payments.some((x) => x.id === dp.id)) data.payments.push(C.normalizePayment({ ...dp, updatedAt: new Date().toISOString() }));
          });
          data.trash.loans = data.trash.loans.filter((l) => l.id !== tid);
          logAudit('loan_restored', 'loan', tid, `Restored loan for ${item.friendName} from Recycle Bin`);
          persistData();
          renderTrashModal();
          render();
          showToast(`Restored ${item.friendName}'s loan!`, 'success');
        }
        return;
      }
      const prgLoan = e.target.closest('[data-trash-purge-loan]');
      if (prgLoan) {
        const tid = prgLoan.dataset.trashPurgeLoan;
        openConfirm({
          title: 'Permanently delete loan?',
          message: 'This cannot be undone. The loan will be permanently removed from the Recycle Bin.',
          label: 'Delete Forever',
          onConfirm: () => {
            data.trash.loans = data.trash.loans.filter((l) => l.id !== tid);
            logAudit('loan_purged', 'loan', tid, 'Permanently deleted loan from Recycle Bin');
            persistData();
            renderTrashModal();
            render();
            showToast('Loan permanently deleted.');
          },
        });
        return;
      }
      const rstPay = e.target.closest('[data-trash-restore-pay]');
      if (rstPay) {
        const tid = rstPay.dataset.trashRestorePay;
        const item = data.trash.payments.find((p) => p.id === tid);
        if (item) {
          const { deletedAt, loanName, ...cleanPay } = item;
          cleanPay.version = (Number(cleanPay.version) || 1) + 1;
          cleanPay.updatedAt = new Date().toISOString();
          data.payments.push(C.normalizePayment(cleanPay));
          data.trash.payments = data.trash.payments.filter((p) => p.id !== tid);
          logAudit('payment_restored', 'payment', tid, `Restored ${C.formatINR(item.amount)} payment from Recycle Bin`);
          persistData();
          renderTrashModal();
          render();
          showToast('Payment restored!', 'success');
        }
        return;
      }
      const prgPay = e.target.closest('[data-trash-purge-pay]');
      if (prgPay) {
        const tid = prgPay.dataset.trashPurgePay;
        openConfirm({
          title: 'Permanently delete payment?',
          message: 'This cannot be undone. The payment will be permanently removed from the Recycle Bin.',
          label: 'Delete Forever',
          onConfirm: () => {
            data.trash.payments = data.trash.payments.filter((p) => p.id !== tid);
            logAudit('payment_purged', 'payment', tid, 'Permanently deleted payment from Recycle Bin');
            persistData();
            renderTrashModal();
            render();
            showToast('Payment permanently deleted.');
          },
        });
        return;
      }

      // Borrower Portal link actions
      const pCopy = e.target.closest('[data-portal-copy]');
      if (pCopy) {
        C.copyText(pCopy.dataset.portalCopy).then((ok) => showToast(ok ? 'Portal link copied!' : 'Could not copy.', ok ? 'success' : 'error'));
        return;
      }
      const pRev = e.target.closest('[data-portal-revoke]');
      if (pRev && SYNC) {
        const linkId = pRev.dataset.portalRevoke;
        const loanId = pRev.dataset.portalLoan;
        openConfirm({
          title: 'Revoke borrower link?',
          message: 'Anyone using this link will immediately lose access to the statement.',
          label: 'Revoke Link',
          onConfirm: async () => {
            const res = await SYNC.revokePortalLink(linkId);
            if (res.ok) {
              logAudit('portal_revoked', 'loan', loanId, 'Revoked Borrower Portal share link');
              persistData();
              openPortalModal(loanId);
              showToast('Portal link revoked.', 'success');
            } else {
              showToast(`Could not revoke: ${res.error}`, 'error');
            }
          },
        });
        return;
      }

      const dismiss = e.target.closest('[data-dismiss-alert]');
      if (dismiss) {
        settings.dismissedAlerts[dismiss.dataset.dismissAlert] = C.getTodayISO();
        persistSettings();
        render();
        return;
      }

      const appSend = e.target.closest('[data-approve-send]');
      if (appSend) {
        approveAndSendReminder(appSend.dataset.id, appSend.dataset.approveSend);
        return;
      }

      const appAct = e.target.closest('[data-approve-action]');
      if (appAct) {
        const { id } = appAct.dataset;
        const kind = appAct.dataset.approveAction;
        if (kind === 'snooze') {
          recordReminderDecision(id, 'snoozed', 'whatsapp', { days: 1 });
          showToast('Reminder snoozed for 1 day.');
        } else {
          recordReminderDecision(id, 'skipped', 'whatsapp');
          showToast('Reminder skipped for this cycle.');
        }
        render();
        return;
      }

      const chip = e.target.closest('[data-quick-amount]');
      if (chip) {
        $('paymentAmountInput').value = chip.dataset.quickAmount;
        updatePaymentEffect();
        return;
      }

      const pinKey = e.target.closest('[data-pin-key]');
      if (pinKey) {
        handlePinDigit(pinKey.dataset.pinKey);
        return;
      }

      if (e.target.classList.contains('modal-backdrop') || e.target.classList.contains('drawer-backdrop')) {
        closeModal(e.target);
      }
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if (ui.isLocked) {
        if (/^\d$/.test(e.key)) handlePinDigit(e.key);
        else if (e.key === 'Backspace') handlePinDigit('back');
        return;
      }
      if (e.key === 'Escape') {
        const open = Array.from(document.querySelectorAll('.modal-backdrop:not(.hidden), .drawer-backdrop:not(.hidden)'));
        if (open.length) closeModal(open[open.length - 1]);
        return;
      }
      const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
      if (!inInput && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key.toLowerCase() === 'n') { e.preventDefault(); openLoanModal(null); }
        else if (e.key === '/' && ui.activeView === 'loans') { e.preventDefault(); $('loanSearchInput').focus(); }
      }
    });

    // Auto-lock on visibility hide and inactivity timeout
    document.addEventListener('visibilitychange', () => {
      if (!settings.security.pinEnabled || settings.security.autoLockMinutes < 0) return;
      if (document.hidden) {
        ui.hiddenAt = Date.now();
      } else if (ui.hiddenAt) {
        const elapsedMin = (Date.now() - ui.hiddenAt) / 60000;
        if (elapsedMin >= settings.security.autoLockMinutes) showLockScreen();
        ui.hiddenAt = null;
      }
    });
    ['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach((evtName) => {
      document.addEventListener(evtName, resetIdleLockTimer, { passive: true });
    });

    // Selective Automation toggle / field changes
    document.addEventListener('change', (e) => {
      const tgl = e.target.closest('[data-auto-toggle]');
      if (tgl) {
        const loan = data.loans.find((l) => l.id === tgl.dataset.autoToggle);
        if (loan) {
          loan.autoRemind = { ...(loan.autoRemind || { channel: 'whatsapp', daysBefore: 3, repeatDays: 3 }), enabled: tgl.checked };
          loan.updatedAt = new Date().toISOString();
          persistData();
          render();
          showToast(tgl.checked ? `Reminders enabled for ${loan.friendName} (asks permission first).` : `Reminders turned off for ${loan.friendName}.`);
        }
        return;
      }

      const fld = e.target.closest('[data-auto-field]');
      if (fld) {
        const loan = data.loans.find((l) => l.id === fld.dataset.id);
        if (loan) {
          const key = fld.dataset.autoField;
          loan.autoRemind = { ...(loan.autoRemind || { enabled: true, channel: 'whatsapp', daysBefore: 3, repeatDays: 3 }) };
          if (key === 'channel') loan.autoRemind.channel = fld.value;
          else if (key === 'daysBefore') loan.autoRemind.daysBefore = Math.min(14, Math.max(0, Math.round(Number(fld.value) || 0)));
          else if (key === 'repeatDays') loan.autoRemind.repeatDays = Math.min(30, Math.max(1, Math.round(Number(fld.value) || 3)));
          loan.updatedAt = new Date().toISOString();
          persistData();
          render();
        }
      }
    });

    $('autoSnoozeAllBtn').addEventListener('click', () => {
      const aps = C.getPendingApprovals(getMetricsList(), data.reminders, C.getTodayISO());
      aps.forEach((ap) => recordReminderDecision(ap.loanId, 'snoozed', ap.channel, { days: 1 }));
      render();
      showToast(`Snoozed ${aps.length} reminder(s) for 1 day.`);
    });

    $('autoClearLogBtn').addEventListener('click', () => {
      openConfirm({
        title: 'Clear reminder log?',
        message: 'Remove all recorded sent, snoozed, and skipped reminder entries?',
        label: 'Clear Log',
        onConfirm: () => {
          const ids = (data.reminders || []).map((r) => r.id);
          ids.forEach((id) => { if (SYNC) SYNC.markDirty({ type: 'reminder', id }); });
          data.reminders = [];
          persistData();
          render();
          showToast('Reminder log cleared.');
        },
      });
    });

    // Auto-remind toggle inside Add/Edit Loan modal
    $('autoRemindEnabledInput').addEventListener('change', (e) => {
      $('autoRemindOptionsRow').classList.toggle('hidden', !e.target.checked);
    });

    // Topbar Sync pill & Auth overlay
    $('syncStatusBtn').addEventListener('click', () => {
      if (SYNC && SYNC.getCurrentUser()) navigateTo('settings');
      else openAuthOverlay('signin');
    });
    $('openAuthModalBtn').addEventListener('click', () => openAuthOverlay('signin'));
    $('authTabSignIn').addEventListener('click', () => setAuthMode('signin'));
    $('authTabSignUp').addEventListener('click', () => setAuthMode('signup'));
    $('authForgotBtn').addEventListener('click', () => setAuthMode(ui.authMode === 'forgot' ? 'signin' : 'forgot'));
    $('authLocalBtn').addEventListener('click', closeAuthOverlay);
    $('authForm').addEventListener('submit', handleAuthSubmit);

    // Settings Cloud Sync controls
    $('cloudSyncNowBtn').addEventListener('click', () => runCloudSync(true));
    $('cloudSignOutBtn').addEventListener('click', async () => {
      const prevEmail = SYNC && SYNC.getCurrentUser() ? SYNC.getCurrentUser().email : '';
      if (syncTimer) {
        clearTimeout(syncTimer);
        syncTimer = null;
      }
      if (SYNC) await SYNC.signOut();
      await activateUserContext(null);
      openAuthOverlay('signin');
      showToast(prevEmail ? `Signed out of ${prevEmail}.` : 'Signed out safely.');
    });

    // Auto-sync when device reconnects to internet
    window.addEventListener('online', () => {
      if (SYNC && SYNC.getCurrentUser()) runCloudSync(false);
    });

    // Topbar & Sidebar
    $('newLoanBtn').addEventListener('click', () => openLoanModal(null));
    $('notifBtn').addEventListener('click', () => { renderNotificationsDrawer(); openModal($('notifDrawer')); });
    $('markAllReadBtn').addEventListener('click', () => {
      const today = C.getTodayISO();
      C.generateNotifications(getMetricsList(), settings, today, data.reminders).forEach((n) => { settings.dismissedAlerts[n.key] = today; });
      persistSettings();
      render();
    });
    $('mobileMoreBtn').addEventListener('click', () => openModal($('moreSheet')));
    $('headerLockBtn').addEventListener('click', showLockScreen);
    $('sideLockBtn').addEventListener('click', showLockScreen);
    $('moreLockBtn').addEventListener('click', showLockScreen);
    $('lockNowBtn').addEventListener('click', showLockScreen);

    // Backup banner
    $('backupBannerExportBtn').addEventListener('click', exportJsonBackup);
    $('backupBannerCloseBtn').addEventListener('click', () => { ui.backupBannerDismissed = true; $('backupBanner').classList.add('hidden'); });

    // Dashboard alert strip
    $('dashAlertBtn').addEventListener('click', () => navigateTo('loans', { loanFilter: $('dashAlertBtn').dataset.targetFilter || 'overdue' }));

    // Loans filters & controls
    document.querySelectorAll('[data-loan-filter]').forEach((btn) => {
      btn.addEventListener('click', () => { ui.loanFilter = btn.dataset.loanFilter; renderLoans(getMetricsList()); });
    });
    $('loanSearchInput').addEventListener('input', (e) => { ui.loanSearch = e.target.value; renderLoans(getMetricsList()); });
    $('loanCategoryFilter').addEventListener('change', (e) => { ui.loanCategory = e.target.value; renderLoans(getMetricsList()); });
    $('loanSortSelect').addEventListener('change', (e) => { ui.loanSort = e.target.value; renderLoans(getMetricsList()); });
    $('layoutCardsBtn').addEventListener('click', () => { settings.loansLayout = 'cards'; persistSettings(); renderLoans(getMetricsList()); });
    $('layoutTableBtn').addEventListener('click', () => { settings.loansLayout = 'table'; persistSettings(); renderLoans(getMetricsList()); });
    $('resetLoanFiltersBtn').addEventListener('click', () => {
      ui.loanFilter = 'active'; ui.loanCategory = 'all'; ui.loanSearch = '';
      $('loanSearchInput').value = ''; $('loanCategoryFilter').value = 'all';
      renderLoans(getMetricsList());
    });

    // History filters & CSV
    document.querySelectorAll('[data-hist-type]').forEach((btn) => {
      btn.addEventListener('click', () => { ui.histType = btn.dataset.histType; renderHistory(); });
    });
    $('histSearchInput').addEventListener('input', (e) => { ui.histSearch = e.target.value; renderHistory(); });
    $('histFriendFilter').addEventListener('change', (e) => { ui.histFriend = e.target.value; renderHistory(); });
    $('histMethodFilter').addEventListener('change', (e) => { ui.histMethod = e.target.value; renderHistory(); });
    $('histRangeFilter').addEventListener('change', (e) => { ui.histRange = e.target.value; renderHistory(); });
    $('histExportCsvBtn').addEventListener('click', exportPaymentsCSV);

    // Analytics range
    document.querySelectorAll('[data-analytics-months]').forEach((btn) => {
      btn.addEventListener('click', () => { ui.analyticsMonths = Number(btn.dataset.analyticsMonths); render(); });
    });

    // Reports & Statement
    $('repLoansCsvBtn').addEventListener('click', exportLoansCSV);
    $('repPaymentsCsvBtn').addEventListener('click', exportPaymentsCSV);
    $('repJsonBackupBtn').addEventListener('click', exportJsonBackup);
    $('repCopySummaryBtn').addEventListener('click', async () => {
      const stats = C.computePortfolioStats(getMetricsList(), data.payments, C.getTodayISO(), 6);
      const txt = [
        `${settings.lenderName || 'PennyWise'} — Portfolio Summary (${C.formatDisplayDate(C.getTodayISO())})`,
        `Active Principal: ${C.formatINR(stats.activePrincipal)} (${stats.activeCount} active loans)`,
        `Pending Interest: ${C.formatINR(stats.totalPendingInterest)} (${stats.overdueCount} overdue, ${stats.dueSoonCount} due soon)`,
        `Monthly Yield: ${C.formatINR(stats.monthlyInterestYield)} (${stats.weightedRate}% avg/mo)`,
        `Total Interest Collected: ${C.formatINR(stats.totalInterestCollected)}`,
        `Principal Repaid: ${C.formatINR(stats.totalPrincipalRepaid)} / ${C.formatINR(stats.originalTotalLent)} (${Math.round(stats.principalRecoveryPct)}%)`,
      ].join('\n');
      const ok = await C.copyText(txt);
      showToast(ok ? 'Portfolio summary copied!' : 'Copy failed.', ok ? 'success' : 'error');
    });
    $('repPrintBtn').addEventListener('click', () => window.print());
    ['repScopeSelect', 'repPeriodSelect', 'repFromDate', 'repToDate'].forEach((id) => {
      $(id).addEventListener('change', renderStatement);
    });

    // Forms: Loan & Payment
    ['principalInput', 'rateInput', 'startDateInput', 'interestModeInput', 'scheduleInput', 'currencyInput', 'tenureMonthsInput', 'penaltyTypeInput', 'penaltyValueInput', 'graceDaysInput'].forEach((id) => {
      const el = $(id);
      if (el) {
        el.addEventListener('input', updateLoanPreview);
        el.addEventListener('change', updateLoanPreview);
      }
    });
    $('loanForm').addEventListener('submit', handleLoanSubmit);

    $('payTypeInterest').addEventListener('click', () => setPaymentType('interest', null, !$('paymentEditIdInput').value));
    $('payTypePrincipal').addEventListener('click', () => setPaymentType('principal', null, !$('paymentEditIdInput').value));
    if ($('payTypePenalty')) $('payTypePenalty').addEventListener('click', () => setPaymentType('penalty', null, !$('paymentEditIdInput').value));
    $('paymentAmountInput').addEventListener('input', updatePaymentEffect);
    $('alsoSettleInterestCheck').addEventListener('change', updatePaymentEffect);
    $('paymentForm').addEventListener('submit', handlePaymentSubmit);

    // Trash, Audit & Borrower Portal modal buttons
    if ($('histTrashBtn')) $('histTrashBtn').addEventListener('click', () => openTrashModal('payments'));
    if ($('setOpenTrashBtn')) $('setOpenTrashBtn').addEventListener('click', () => openTrashModal('loans'));
    if ($('trashTabLoans')) $('trashTabLoans').addEventListener('click', () => { ui.trashTab = 'loans'; renderTrashModal(); });
    if ($('trashTabPayments')) $('trashTabPayments').addEventListener('click', () => { ui.trashTab = 'payments'; renderTrashModal(); });
    if ($('emptyTrashBtn')) $('emptyTrashBtn').addEventListener('click', () => {
      openConfirm({
        title: 'Empty Recycle Bin?',
        message: 'Permanently delete all trashed loans and payments? This cannot be undone.',
        label: 'Empty Trash',
        onConfirm: () => {
          data.trash = { loans: [], payments: [] };
          logAudit('trash_emptied', 'system', '', 'Emptied Recycle Bin permanently');
          persistData();
          renderTrashModal();
          render();
          showToast('Recycle Bin emptied.');
        },
      });
    });

    if ($('setOpenAuditBtn')) $('setOpenAuditBtn').addEventListener('click', openAuditModal);
    if ($('exportAuditCsvBtn')) $('exportAuditCsvBtn').addEventListener('click', () => {
      ensureV5Containers();
      const csv = C.toCSV(['Timestamp', 'Action', 'Entity Type', 'Entity ID', 'Summary'], data.auditLog.map((a) => [a.createdAt, a.action, a.entityType, a.entityId, a.summary]));
      C.downloadFile(csv, `pennywise-audit-${C.getTodayISO()}.csv`, 'text/csv;charset=utf-8');
      showToast('Audit log exported as CSV.', 'success');
    });

    if ($('detailsPortalBtn')) $('detailsPortalBtn').addEventListener('click', () => { if (ui.detailsLoanId) openPortalModal(ui.detailsLoanId); });
    if ($('generatePortalLinkBtn')) $('generatePortalLinkBtn').addEventListener('click', async () => {
      const loanId = $('portalLoanIdInput').value;
      const loan = data.loans.find((l) => l.id === loanId);
      if (!loan || !SYNC) return;
      if (!SYNC.getCurrentUser()) { showToast('Sign in first to generate shareable portal links.', 'error'); return; }
      const days = Number($('portalExpirySelect').value) || 0;
      const snapshot = buildBorrowerSnapshot(loan);
      const res = await SYNC.createPortalLink(loanId, days, snapshot);
      if (!res.ok) {
        showToast(`Could not create link: ${res.error}`, 'error');
        return;
      }
      const url = buildBorrowerPortalUrl(res.link.token);
      $('portalLinkOutput').value = url;
      $('portalGeneratedBox').classList.remove('hidden');
      const phone = C.normalizePhoneForLink(loan.phone);
      const msg = `Hi ${loan.friendName}, here is your read-only PennyWise loan statement:\n${url}`;
      $('sharePortalWaLink').href = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`;
      logAudit('portal_created', 'loan', loanId, `Created read-only portal link for ${loan.friendName} (${days > 0 ? `${days}d` : 'no expiry'})`);
      persistData();
      const listRes = await SYNC.listPortalLinks(loanId);
      if (listRes.ok) renderPortalLinksList(listRes.links, loan);
      showToast('Read-only Borrower Portal link created!', 'success');
    });
    if ($('copyPortalLinkBtn')) $('copyPortalLinkBtn').addEventListener('click', async () => {
      const ok = await C.copyText($('portalLinkOutput').value);
      showToast(ok ? 'Link copied!' : 'Copy failed.', ok ? 'success' : 'error');
    });

    if ($('enablePushBtn')) $('enablePushBtn').addEventListener('click', async () => {
      const noteEl = $('pushStatusNote');
      if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        if (noteEl) noteEl.textContent = 'Web Push is not supported in this browser.';
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        if (noteEl) noteEl.textContent = 'Permission denied. Allow notifications in browser settings.';
        return;
      }
      settings.browserNotifications = true;
      persistSettings();
      const vapidKey = window.PW && window.PW.cloudConfig && window.PW.cloudConfig.vapidPublicKey;
      if (!vapidKey) {
        if (noteEl) noteEl.textContent = 'Browser alerts enabled! Add your VAPID public key (see supabase/DEPLOYMENT_V5.md) for closed-app background push.';
        showToast('Browser alerts enabled!', 'success');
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
        showToast('PWA Push notifications enabled!', 'success');
      } catch (err) {
        if (noteEl) noteEl.textContent = `Push setup error: ${err.message}`;
      }
    });

    // Details footer buttons
    $('detailsRecordBtn').addEventListener('click', () => { if (ui.detailsLoanId) openPaymentModal(ui.detailsLoanId, null); });
    $('detailsRemindBtn').addEventListener('click', () => { if (ui.detailsLoanId) openReminderModal(ui.detailsLoanId); });
    $('detailsEditBtn').addEventListener('click', () => {
      const l = data.loans.find((x) => x.id === ui.detailsLoanId);
      if (l) { closeModal($('detailsModal')); openLoanModal(l); }
    });
    $('detailsDeleteBtn').addEventListener('click', () => { if (ui.detailsLoanId) deleteLoan(ui.detailsLoanId); });
    $('detailsStatementBtn').addEventListener('click', () => {
      const id = ui.detailsLoanId;
      closeModal($('detailsModal'));
      if (id) navigateTo('reports', { reportScope: id });
    });

    // Reminder Modal
    document.querySelectorAll('[data-rem-tone]').forEach((btn) => {
      btn.addEventListener('click', () => { ui.reminderTone = btn.dataset.remTone; updateReminderMessage(); });
    });
    $('reminderMessageInput').addEventListener('input', syncReminderLinks);
    $('remCopyBtn').addEventListener('click', async () => {
      const ok = await C.copyText($('reminderMessageInput').value);
      if (ok && ui.reminderLoanId) recordReminderDecision(ui.reminderLoanId, 'sent', 'copy', { message: $('reminderMessageInput').value });
      showToast(ok ? 'Reminder copied!' : 'Copy failed.', ok ? 'success' : 'error');
    });
    ['remWhatsAppLink', 'remEmailLink', 'remSmsLink'].forEach((id) => {
      $(id).addEventListener('click', () => {
        if (!ui.reminderLoanId) return;
        const ch = id === 'remEmailLink' ? 'email' : id === 'remSmsLink' ? 'sms' : 'whatsapp';
        recordReminderDecision(ui.reminderLoanId, 'sent', ch, { message: $('reminderMessageInput').value });
      });
    });

    // Settings
    $('settingsProfileForm').addEventListener('submit', (e) => {
      e.preventDefault();
      settings.lenderName = $('setLenderName').value.trim();
      settings.upiId = $('setUpiId').value.trim();
      settings.reminderTone = $('setReminderTone').value;
      persistSettings();
      showToast('Profile settings saved.', 'success');
    });

    $('settingsPrefsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      settings.defaultRate = Math.min(100, Math.max(0.01, C.round2(Number($('setDefaultRate').value) || 2)));
      settings.dueSoonDays = Math.min(14, Math.max(1, Math.round(Number($('setDueSoonDays').value) || 3)));
      settings.defaultPaymentMethod = $('setDefaultMethod').value;
      settings.compactNumbers = $('setCompactNumbers').checked;
      if ($('setDailyReminderTime')) settings.dailyReminderTime = $('setDailyReminderTime').value || '09:00';

      const wantNotif = $('setBrowserNotifs').checked;
      if (wantNotif && 'Notification' in window) {
        if (Notification.permission === 'default') {
          const perm = await Notification.requestPermission();
          settings.browserNotifications = perm === 'granted';
          if (perm !== 'granted') showToast('Browser notification permission was not granted.', 'error');
        } else {
          settings.browserNotifications = Notification.permission === 'granted';
        }
      } else {
        settings.browserNotifications = false;
      }

      persistSettings();
      render();
      showToast('Preferences saved.', 'success');
    });

    $('setAutoLock').addEventListener('change', (e) => {
      settings.security.autoLockMinutes = Number(e.target.value);
      persistSettings();
      resetIdleLockTimer();
      showToast('Auto-lock timing updated.');
    });

    $('setupPinBtn').addEventListener('click', () => { $('pinSetupForm').reset(); $('pinSetupError').textContent = ''; $('pinSetupTitle').textContent = 'Enable App Lock PIN'; openModal($('pinSetupModal')); });
    $('changePinBtn').addEventListener('click', () => { $('pinSetupForm').reset(); $('pinSetupError').textContent = ''; $('pinSetupTitle').textContent = 'Change App Lock PIN'; openModal($('pinSetupModal')); });
    $('disablePinBtn').addEventListener('click', () => {
      openConfirm({
        title: 'Disable PIN Lock?',
        message: 'Anyone opening PennyWise in this browser will be able to view your ledger without a PIN.',
        label: 'Disable PIN',
        onConfirm: () => {
          settings.security = { pinEnabled: false, pinSalt: '', pinHash: '', pinLength: 4, pinAlgo: 'pbkdf2-sha256-v1', pinIterations: 100000, failedAttempts: 0, lockoutUntil: 0, autoLockMinutes: 5 };
          persistSettings();
          resetIdleLockTimer();
          render();
          showToast('PIN lock disabled.');
        },
      });
    });

    $('pinSetupForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pin = $('newPinInput').value.trim();
      const conf = $('confirmPinInput').value.trim();
      if (!/^\d{4}$|^\d{6}$/.test(pin)) {
        $('pinSetupError').textContent = 'PIN must be exactly 4 or 6 digits.';
        return;
      }
      if (pin !== conf) {
        $('pinSetupError').textContent = 'PINs do not match.';
        return;
      }
      let rec;
      try {
        rec = await C.createPinRecord(pin);
      } catch (err) {
        $('pinSetupError').textContent = err.message || 'Could not enable PIN lock in this browser.';
        return;
      }
      settings.security.pinEnabled = true;
      settings.security.pinSalt = rec.pinSalt;
      settings.security.pinHash = rec.pinHash;
      settings.security.pinLength = rec.pinLength;
      settings.security.pinAlgo = rec.pinAlgo;
      settings.security.pinIterations = rec.pinIterations;
      settings.security.failedAttempts = 0;
      settings.security.lockoutUntil = 0;
      persistSettings();
      resetIdleLockTimer();
      closeModal($('pinSetupModal'));
      render();
      showToast('PIN lock enabled!', 'success');
    });

    // Data & Backup actions
    $('setExportJsonBtn').addEventListener('click', exportJsonBackup);
    $('importFileInput').addEventListener('change', (e) => handleImportFile(e.target.files?.[0]));
    $('importMergeBtn').addEventListener('click', () => applyImport('merge'));
    $('importReplaceBtn').addEventListener('click', () => applyImport('replace'));
    $('undoImportBtn').addEventListener('click', () => {
      const snap = C.loadPreImportSnapshot();
      if (!snap) return;
      openConfirm({
        title: 'Undo last import?',
        message: `Restore the snapshot saved on ${C.formatDisplayDate(snap.savedAt.slice(0, 10))} (${snap.loans.length} loans, ${snap.payments.length} payments)?`,
        label: 'Restore Snapshot',
        onConfirm: () => {
          data = { loans: snap.loans, payments: snap.payments, reminders: snap.reminders || [] };
          persistData();
          C.clearPreImportSnapshot();
          render();
          showToast('Previous data restored.', 'success');
        },
      });
    });

    $('clearAllDataBtn').addEventListener('click', () => {
      openConfirm({
        title: 'Clear all data?',
        message: 'Permanently delete all loans and payment history from this browser? Consider exporting a JSON backup first.',
        label: 'Clear Everything',
        onConfirm: () => {
          const oldLoans = data.loans.map((l) => l.id);
          const oldPays = data.payments.map((p) => p.id);
          const oldRems = (data.reminders || []).map((r) => r.id);
          oldLoans.forEach((id) => { if (SYNC) SYNC.markDirty({ type: 'loan', id }); });
          oldPays.forEach((id) => { if (SYNC) SYNC.markDirty({ type: 'payment', id }); });
          oldRems.forEach((id) => { if (SYNC) SYNC.markDirty({ type: 'reminder', id }); });
          data = { loans: [], payments: [], reminders: [] };
          persistData();
          render();
          showToast('All data cleared.');
        },
      });
    });

    $('confirmActionBtn').addEventListener('click', () => {
      const cb = ui.confirmCallback;
      ui.confirmCallback = null;
      closeModal($('confirmModal'));
      if (typeof cb === 'function') cb();
    });

    window.addEventListener('resize', () => {
      if (ui.activeView === 'loans') renderLoans(getMetricsList());
    });
  }

  // --- Boot ---

  function boot() {
    // Start cleanly in guest/local namespace; never load another user's cached records
    C.setActiveUser(null);
    data = C.loadData(null);
    ensureV5Containers();
    settings = C.loadSettings(null);
    populateStaticSelects();
    bindEvents();

    const hash = (location.hash || '').replace('#', '').toLowerCase();
    if (VIEW_TITLES[hash]) ui.activeView = hash;
    else ui.activeView = 'dashboard';

    render();

    if (hash === 'new-loan') {
      ui.activeView = 'loans';
      render();
      openLoanModal(null);
    }

    if (settings.security.pinEnabled) {
      showLockScreen();
    }

    if (data.loadError) {
      showToast('Warning: some saved data could not be parsed.', 'error');
    }

    // Initialize Supabase Auth & isolated per-user sync non-blockingly
    if (SYNC) {
      SYNC.setListeners({
        onAuthChange: (user) => {
          activateUserContext(user, { force: true });
        },
        onSyncStatus: (st) => {
          syncState = st;
          updateSyncPillUI();
          if (ui.activeView === 'settings') renderSettings();
        },
        onRemoteData: (targetUserId) => {
          if (targetUserId && targetUserId !== C.getActiveUserId()) return;
          runCloudSync(false);
        },
      });
      setTimeout(async () => {
        const res = await SYNC.initClient();
        if (res.ready && res.user) {
          await activateUserContext(res.user);
        }
      }, 150);
    }
  }

  boot();
})();
