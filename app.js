(() => {
  'use strict';

  const STORAGE_KEY = 'pennywise_loan_tracker_v1';
  const DUE_SOON_DAYS = 3;
  const EPS = 0.005;

  const AVATAR_PALETTES = [
    { bg: '#e6f4ee', fg: '#0f6b4d' },
    { bg: '#eff4ff', fg: '#1d4ed8' },
    { bg: '#fef3c7', fg: '#b45309' },
    { bg: '#fae8ff', fg: '#86198f' },
    { bg: '#ffe4e6', fg: '#be123c' },
    { bg: '#e0f2fe', fg: '#0369a1' },
    { bg: '#f1f5f9', fg: '#334155' },
  ];

  const inrWhole = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  });

  const inrDecimal = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const shortDateFmt = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const weekdayDateFmt = new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  let state = { loans: [], payments: [] };

  let ui = {
    activeView: 'loans',
    loanFilter: 'active',
    searchQuery: '',
    sortBy: 'urgency',
    historyTypeFilter: 'all',
    historyFriendFilter: 'all',
    paymentType: 'interest',
    detailsLoanId: null,
    confirmCallback: null,
  };

  const $ = (id) => document.getElementById(id);

  const els = {
    todayLabel: $('todayLabel'),
    dataMenuBtn: $('dataMenuBtn'),
    newLoanBtn: $('newLoanBtn'),
    footerBackupBtn: $('footerBackupBtn'),

    totalPrincipalValue: $('totalPrincipalValue'),
    totalPrincipalMeta: $('totalPrincipalMeta'),
    pendingInterestCard: $('pendingInterestCard'),
    totalPendingValue: $('totalPendingValue'),
    totalPendingMeta: $('totalPendingMeta'),
    monthlyInterestValue: $('monthlyInterestValue'),
    monthlyInterestMeta: $('monthlyInterestMeta'),
    collectedInterestValue: $('collectedInterestValue'),
    collectedInterestMeta: $('collectedInterestMeta'),

    alertStrip: $('alertStrip'),
    alertStripText: $('alertStripText'),
    alertStripBtn: $('alertStripBtn'),

    tabLoans: $('tabLoans'),
    tabHistory: $('tabHistory'),
    tabLoansCount: $('tabLoansCount'),
    tabHistoryCount: $('tabHistoryCount'),
    loansView: $('loansView'),
    historyView: $('historyView'),

    loansToolbar: $('loansToolbar'),
    countActive: $('countActive'),
    countOverdue: $('countOverdue'),
    countDueSoon: $('countDueSoon'),
    countSettled: $('countSettled'),
    loanSearchInput: $('loanSearchInput'),
    loanSortSelect: $('loanSortSelect'),

    loansGrid: $('loansGrid'),
    emptyStateAll: $('emptyStateAll'),
    emptyStateFiltered: $('emptyStateFiltered'),
    emptyFilteredText: $('emptyFilteredText'),
    emptyAddBtn: $('emptyAddBtn'),
    emptySampleBtn: $('emptySampleBtn'),
    resetFiltersBtn: $('resetFiltersBtn'),

    historyInterestTotal: $('historyInterestTotal'),
    historyPrincipalTotal: $('historyPrincipalTotal'),
    historyCountTotal: $('historyCountTotal'),
    historyFriendFilter: $('historyFriendFilter'),
    historyListWrap: $('historyListWrap'),
    historyTableBody: $('historyTableBody'),
    historyMobileList: $('historyMobileList'),
    historyEmptyState: $('historyEmptyState'),

    loanModal: $('loanModal'),
    loanModalTitle: $('loanModalTitle'),
    loanForm: $('loanForm'),
    loanIdInput: $('loanIdInput'),
    friendNameInput: $('friendNameInput'),
    principalInput: $('principalInput'),
    rateInput: $('rateInput'),
    startDateInput: $('startDateInput'),
    loanNoteInput: $('loanNoteInput'),
    friendNameError: $('friendNameError'),
    principalError: $('principalError'),
    rateError: $('rateError'),
    startDateError: $('startDateError'),
    previewMonthlyInt: $('previewMonthlyInt'),
    previewFirstDue: $('previewFirstDue'),
    previewAccrued: $('previewAccrued'),
    loanSubmitBtn: $('loanSubmitBtn'),

    paymentModal: $('paymentModal'),
    paymentModalTitle: $('paymentModalTitle'),
    paymentModalSubtitle: $('paymentModalSubtitle'),
    paymentForm: $('paymentForm'),
    paymentLoanIdInput: $('paymentLoanIdInput'),
    snapPrincipal: $('snapPrincipal'),
    snapMonthly: $('snapMonthly'),
    snapPending: $('snapPending'),
    payTypeInterest: $('payTypeInterest'),
    payTypePrincipal: $('payTypePrincipal'),
    quickAmountsRow: $('quickAmountsRow'),
    paymentAmountInput: $('paymentAmountInput'),
    paymentDateInput: $('paymentDateInput'),
    paymentNoteInput: $('paymentNoteInput'),
    paymentAmountError: $('paymentAmountError'),
    paymentDateError: $('paymentDateError'),
    settleInterestOption: $('settleInterestOption'),
    alsoSettleInterestCheck: $('alsoSettleInterestCheck'),
    alsoSettleInterestText: $('alsoSettleInterestText'),
    paymentEffectText: $('paymentEffectText'),
    paymentSubmitBtn: $('paymentSubmitBtn'),

    detailsModal: $('detailsModal'),
    detailsAvatar: $('detailsAvatar'),
    detailsModalTitle: $('detailsModalTitle'),
    detailsMeta: $('detailsMeta'),
    detailsBody: $('detailsBody'),
    detailsDeleteBtn: $('detailsDeleteBtn'),
    detailsEditBtn: $('detailsEditBtn'),
    detailsRecordBtn: $('detailsRecordBtn'),

    dataModal: $('dataModal'),
    exportDataBtn: $('exportDataBtn'),
    importFileInput: $('importFileInput'),
    loadSampleBtn: $('loadSampleBtn'),
    clearAllDataBtn: $('clearAllDataBtn'),

    confirmModal: $('confirmModal'),
    confirmTitle: $('confirmTitle'),
    confirmMessage: $('confirmMessage'),
    confirmActionBtn: $('confirmActionBtn'),

    toastContainer: $('toastContainer'),
  };

  function round2(val) {
    return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
  }

  function formatINR(amount) {
    const num = round2(Number(amount) || 0);
    const abs = Math.abs(num);
    if (Math.abs(abs - Math.round(abs)) < 0.005) {
      return inrWhole.format(Math.round(num));
    }
    return inrDecimal.format(num);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function uid(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function getTodayISO() {
    return formatDateISO(new Date());
  }

  function formatDateISO(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function parseLocalDate(isoStr) {
    if (!isoStr || typeof isoStr !== 'string') return null;
    const parts = isoStr.split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function formatDisplayDate(isoStr) {
    const d = parseLocalDate(isoStr);
    if (!d) return '—';
    return shortDateFmt.format(d);
  }

  function diffDays(fromISO, toISO) {
    const a = parseLocalDate(fromISO);
    const b = parseLocalDate(toISO);
    if (!a || !b) return 0;
    const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((utcB - utcA) / 86400000);
  }

  function addDaysISO(isoStr, days) {
    const d = parseLocalDate(isoStr);
    if (!d) return getTodayISO();
    d.setDate(d.getDate() + days);
    return formatDateISO(d);
  }

  function daysInMonth(year, monthIndex) {
    return new Date(year, monthIndex + 1, 0).getDate();
  }

  function addMonthsAnchored(startISO, monthsToAdd) {
    const parts = startISO.split('-').map(Number);
    const startYear = parts[0];
    const startMonth = parts[1] - 1;
    const anchorDay = parts[2];

    const totalMonths = startMonth + monthsToAdd;
    const targetYear = startYear + Math.floor(totalMonths / 12);
    const targetMonth = ((totalMonths % 12) + 12) % 12;
    const maxDay = daysInMonth(targetYear, targetMonth);
    const day = Math.min(anchorDay, maxDay);

    return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  function getInitials(name) {
    const words = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return '?';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[words.length - 1][0]).toUpperCase();
  }

  function getAvatarPalette(name) {
    let hash = 0;
    const str = String(name || '');
    for (let i = 0; i < str.length; i++) {
      hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    }
    return AVATAR_PALETTES[hash % AVATAR_PALETTES.length];
  }

  function pluralDays(n) {
    const abs = Math.abs(n);
    return `${abs} ${abs === 1 ? 'day' : 'days'}`;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        state = { loans: [], payments: [] };
        return;
      }
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.loans) && Array.isArray(parsed.payments)) {
        state = { loans: parsed.loans, payments: parsed.payments };
      } else {
        state = { loans: [], payments: [] };
      }
    } catch (err) {
      console.error('Failed to read localStorage:', err);
      state = { loans: [], payments: [] };
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.error('Failed to save localStorage:', err);
      showToast('Could not save data (storage may be full).', 'error');
    }
  }

  function computeLoanMetrics(loan, todayISO = getTodayISO()) {
    const loanPayments = state.payments
      .filter((p) => p.loanId === loan.id)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || '').localeCompare(b.createdAt || ''));

    const principalPayments = loanPayments.filter((p) => p.type === 'principal');
    const interestPayments = loanPayments.filter((p) => p.type === 'interest');

    const originalPrincipal = round2(Number(loan.principal) || 0);
    const rate = Number(loan.rate) || 0;

    const totalPrincipalRepaid = round2(
      principalPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    );
    const remainingPrincipal = round2(Math.max(0, originalPrincipal - totalPrincipalRepaid));
    const totalInterestPaid = round2(
      interestPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    );

    const monthlyInterest = round2(remainingPrincipal * (rate / 100));
    const originalMonthlyInterest = round2(originalPrincipal * (rate / 100));

    function principalAt(dateISO) {
      const repaidByThen = principalPayments
        .filter((p) => p.date <= dateISO)
        .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
      return round2(Math.max(0, originalPrincipal - repaidByThen));
    }

    const accruedCycles = [];
    let cumAccrued = 0;
    let k = 1;
    const MAX_CYCLES = 1200;

    while (k <= MAX_CYCLES) {
      const periodStart = addMonthsAnchored(loan.startDate, k - 1);
      const dueDate = addMonthsAnchored(loan.startDate, k);
      if (dueDate > todayISO) break;

      const cyclePrincipal = principalAt(periodStart);
      if (cyclePrincipal <= EPS) {
        k++;
        continue;
      }

      const cycleInterest = round2(cyclePrincipal * (rate / 100));
      cumAccrued = round2(cumAccrued + cycleInterest);

      accruedCycles.push({
        cycle: k,
        periodStart,
        dueDate,
        principal: cyclePrincipal,
        interest: cycleInterest,
        cumulative: cumAccrued,
      });

      k++;
    }

    const totalAccrued = round2(cumAccrued);
    const pendingInterest = round2(Math.max(0, totalAccrued - totalInterestPaid));
    const advanceInterest = round2(Math.max(0, totalInterestPaid - totalAccrued));
    const repaidPct =
      originalPrincipal > 0
        ? Math.min(100, round2((totalPrincipalRepaid / originalPrincipal) * 100))
        : 0;

    let nextDueDate = null;
    let upcomingCycleDate = null;
    let daysUntilDue = null;
    let status = 'on-track';
    let badgeText = 'On track';
    let badgeClass = 'badge-on-track';
    let unpaidCycleCount = 0;

    if (remainingPrincipal <= EPS && pendingInterest <= EPS) {
      status = 'settled';
      badgeText = 'Settled';
      badgeClass = 'badge-settled';
    } else if (pendingInterest > EPS) {
      const unpaidCycles = accruedCycles.filter((c) => c.cumulative > totalInterestPaid + EPS);
      unpaidCycleCount = unpaidCycles.length;
      const earliestUnpaid = unpaidCycles[0] || accruedCycles[accruedCycles.length - 1];

      nextDueDate = earliestUnpaid ? earliestUnpaid.dueDate : addMonthsAnchored(loan.startDate, 1);
      daysUntilDue = diffDays(todayISO, nextDueDate);

      if (remainingPrincipal > EPS) {
        let fk = 1;
        while (fk <= MAX_CYCLES) {
          const cand = addMonthsAnchored(loan.startDate, fk);
          if (cand > todayISO) {
            upcomingCycleDate = cand;
            break;
          }
          fk++;
        }
      }

      if (daysUntilDue < 0) {
        status = 'overdue';
        badgeText = `Overdue · ${Math.abs(daysUntilDue)}d`;
        badgeClass = 'badge-overdue';
      } else if (daysUntilDue === 0) {
        status = 'due-soon';
        badgeText = 'Due today';
        badgeClass = 'badge-due-soon';
      } else {
        status = remainingPrincipal <= EPS ? 'interest-only' : 'due-soon';
        badgeText = `Due in ${daysUntilDue}d`;
        badgeClass = 'badge-due-soon';
      }
    } else {
      let futureCum = totalAccrued;
      let fk = 1;
      let foundDue = null;

      while (fk <= MAX_CYCLES) {
        const dueDate = addMonthsAnchored(loan.startDate, fk);
        if (dueDate > todayISO) {
          const cyclePrincipal = remainingPrincipal;
          const cycleInterest = round2(cyclePrincipal * (rate / 100));
          futureCum = round2(futureCum + cycleInterest);
          if (futureCum > totalInterestPaid + EPS) {
            foundDue = dueDate;
            break;
          }
        }
        fk++;
      }

      nextDueDate = foundDue || addMonthsAnchored(loan.startDate, 1);
      daysUntilDue = diffDays(todayISO, nextDueDate);

      if (daysUntilDue < 0) {
        status = 'overdue';
        badgeText = `Overdue · ${Math.abs(daysUntilDue)}d`;
        badgeClass = 'badge-overdue';
      } else if (daysUntilDue === 0) {
        status = 'due-soon';
        badgeText = 'Due today';
        badgeClass = 'badge-due-soon';
      } else if (daysUntilDue <= DUE_SOON_DAYS) {
        status = 'due-soon';
        badgeText = `Due in ${daysUntilDue}d`;
        badgeClass = 'badge-due-soon';
      } else {
        status = 'on-track';
        badgeText = `In ${daysUntilDue}d`;
        badgeClass = 'badge-on-track';
      }
    }

    return {
      loan,
      payments: loanPayments,
      originalPrincipal,
      totalPrincipalRepaid,
      remainingPrincipal,
      monthlyInterest,
      originalMonthlyInterest,
      totalInterestPaid,
      totalAccrued,
      pendingInterest,
      advanceInterest,
      repaidPct,
      accruedCycles,
      unpaidCycleCount,
      nextDueDate,
      upcomingCycleDate,
      daysUntilDue,
      status,
      badgeText,
      badgeClass,
      isSettled: status === 'settled',
      isUrgent: status === 'overdue' || status === 'due-soon' || status === 'interest-only',
    };
  }

  function getAllMetrics() {
    const todayISO = getTodayISO();
    return state.loans.map((loan) => computeLoanMetrics(loan, todayISO));
  }

  function render() {
    els.todayLabel.textContent = weekdayDateFmt.format(new Date());
    const allMetrics = getAllMetrics();
    renderDashboardSummary(allMetrics);
    renderViewTabs(allMetrics);
    renderLoansSection(allMetrics);
    renderHistorySection();
  }

  function renderDashboardSummary(allMetrics) {
    const active = allMetrics.filter((m) => !m.isSettled);
    const overdue = active.filter((m) => m.status === 'overdue');
    const dueSoon = active.filter((m) => m.status === 'due-soon');

    const totalRemainingPrincipal = round2(active.reduce((sum, m) => sum + m.remainingPrincipal, 0));
    const totalOriginalActive = round2(active.reduce((sum, m) => sum + m.originalPrincipal, 0));
    const totalPendingInterest = round2(allMetrics.reduce((sum, m) => sum + m.pendingInterest, 0));
    const monthlyInterestTotal = round2(active.reduce((sum, m) => sum + m.monthlyInterest, 0));
    const collectedInterestTotal = round2(
      state.payments.filter((p) => p.type === 'interest').reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    );

    els.totalPrincipalValue.textContent = formatINR(totalRemainingPrincipal);
    if (active.length === 0) {
      const settledCount = allMetrics.length - active.length;
      els.totalPrincipalMeta.textContent =
        settledCount > 0 ? `All ${settledCount} ${settledCount === 1 ? 'loan' : 'loans'} settled` : 'No active loans yet';
    } else if (totalOriginalActive > totalRemainingPrincipal + EPS) {
      els.totalPrincipalMeta.textContent = `${active.length} active · ${formatINR(totalOriginalActive - totalRemainingPrincipal)} repaid`;
    } else {
      els.totalPrincipalMeta.textContent = `${active.length} active ${active.length === 1 ? 'friend' : 'friends'}`;
    }

    els.totalPendingValue.textContent = formatINR(totalPendingInterest);
    els.pendingInterestCard.classList.remove('has-overdue', 'has-pending');

    if (overdue.length > 0) {
      els.pendingInterestCard.classList.add('has-overdue');
      els.totalPendingMeta.textContent = `${overdue.length} overdue ${overdue.length === 1 ? 'loan' : 'loans'}`;
    } else if (totalPendingInterest > EPS) {
      els.pendingInterestCard.classList.add('has-pending');
      els.totalPendingMeta.textContent = 'Pending collection';
    } else if (dueSoon.length > 0) {
      els.totalPendingMeta.textContent = `${dueSoon.length} due within ${DUE_SOON_DAYS} days`;
    } else {
      els.totalPendingMeta.textContent = 'All caught up';
    }

    els.monthlyInterestValue.textContent = formatINR(monthlyInterestTotal);
    els.monthlyInterestMeta.textContent = active.length > 0 ? 'Expected every month' : 'Active monthly yield';

    els.collectedInterestValue.textContent = formatINR(collectedInterestTotal);
    const intPaymentsCount = state.payments.filter((p) => p.type === 'interest').length;
    els.collectedInterestMeta.textContent =
      intPaymentsCount > 0 ? `Across ${intPaymentsCount} ${intPaymentsCount === 1 ? 'payment' : 'payments'}` : 'All-time earnings';

    if (overdue.length > 0 || dueSoon.length > 0) {
      els.alertStrip.classList.remove('hidden');
      els.alertStrip.classList.toggle('is-overdue', overdue.length > 0);
      const parts = [];
      if (overdue.length > 0) parts.push(`${overdue.length} overdue`);
      if (dueSoon.length > 0) parts.push(`${dueSoon.length} due within ${DUE_SOON_DAYS} days`);
      els.alertStripText.textContent = `${parts.join(' · ')} — tap to review`;
      els.alertStripBtn.dataset.targetFilter = overdue.length > 0 ? 'overdue' : 'due-soon';
    } else {
      els.alertStrip.classList.add('hidden');
    }
  }

  function renderViewTabs(allMetrics) {
    const activeCount = allMetrics.filter((m) => !m.isSettled).length;
    els.tabLoansCount.textContent = activeCount;
    els.tabHistoryCount.textContent = state.payments.length;

    const isLoans = ui.activeView === 'loans';
    els.tabLoans.classList.toggle('active', isLoans);
    els.tabLoans.setAttribute('aria-selected', String(isLoans));
    els.tabHistory.classList.toggle('active', !isLoans);
    els.tabHistory.setAttribute('aria-selected', String(!isLoans));

    els.loansView.classList.toggle('hidden', !isLoans);
    els.historyView.classList.toggle('hidden', isLoans);
  }

  function renderLoansSection(allMetrics) {
    const active = allMetrics.filter((m) => !m.isSettled);
    const overdue = active.filter((m) => m.status === 'overdue');
    const dueSoon = active.filter((m) => m.status === 'due-soon');
    const settled = allMetrics.filter((m) => m.isSettled);

    els.countActive.textContent = active.length;
    els.countOverdue.textContent = overdue.length;
    els.countDueSoon.textContent = dueSoon.length;
    els.countSettled.textContent = settled.length;

    document.querySelectorAll('[data-filter]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.filter === ui.loanFilter);
    });

    if (allMetrics.length === 0) {
      els.loansToolbar.classList.add('hidden');
      els.loansGrid.innerHTML = '';
      els.emptyStateAll.classList.remove('hidden');
      els.emptyStateFiltered.classList.add('hidden');
      return;
    }

    els.loansToolbar.classList.remove('hidden');
    els.emptyStateAll.classList.add('hidden');

    let list = allMetrics;
    if (ui.loanFilter === 'active') list = active;
    else if (ui.loanFilter === 'overdue') list = overdue;
    else if (ui.loanFilter === 'due-soon') list = dueSoon;
    else if (ui.loanFilter === 'settled') list = settled;

    const q = ui.searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (m) =>
          m.loan.friendName.toLowerCase().includes(q) ||
          (m.loan.note && m.loan.note.toLowerCase().includes(q))
      );
    }

    list = [...list].sort((a, b) => {
      switch (ui.sortBy) {
        case 'pending':
          return b.pendingInterest - a.pendingInterest || b.remainingPrincipal - a.remainingPrincipal;
        case 'principal':
          return b.remainingPrincipal - a.remainingPrincipal;
        case 'name':
          return a.loan.friendName.localeCompare(b.loan.friendName);
        case 'urgency':
        default: {
          const rank = (m) => {
            if (m.status === 'overdue') return 0;
            if (m.status === 'interest-only') return 1;
            if (m.status === 'due-soon') return 2;
            if (m.status === 'on-track') return 3;
            return 4;
          };
          const ra = rank(a);
          const rb = rank(b);
          if (ra !== rb) return ra - rb;
          if (a.daysUntilDue !== null && b.daysUntilDue !== null) {
            return a.daysUntilDue - b.daysUntilDue;
          }
          return a.loan.friendName.localeCompare(b.loan.friendName);
        }
      }
    });

    if (list.length === 0) {
      els.loansGrid.innerHTML = '';
      els.emptyStateFiltered.classList.remove('hidden');
      els.emptyFilteredText.textContent = q
        ? `No loans match "${ui.searchQuery.trim()}".`
        : ui.loanFilter === 'overdue'
          ? 'Great news — no overdue loans right now.'
          : ui.loanFilter === 'due-soon'
            ? `No monthly due dates coming up within ${DUE_SOON_DAYS} days.`
            : ui.loanFilter === 'settled'
              ? 'No settled loans yet.'
              : 'No active loans remaining.';
      return;
    }

    els.emptyStateFiltered.classList.add('hidden');
    els.loansGrid.innerHTML = list.map(renderLoanCardHTML).join('');
  }

  function renderLoanCardHTML(m) {
    const { loan } = m;
    const palette = getAvatarPalette(loan.friendName);
    const initials = getInitials(loan.friendName);

    let dueLineHtml = '';
    if (m.isSettled) {
      dueLineHtml = `
        <div class="due-row">
          <div class="due-date-info">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>
            <span>Fully repaid · <strong>${formatINR(m.totalInterestPaid)}</strong> interest earned</span>
          </div>
        </div>
      `;
    } else if (m.status === 'overdue') {
      const cycleNote =
        m.unpaidCycleCount > 1 ? `${m.unpaidCycleCount} months unpaid` : `Due ${formatDisplayDate(m.nextDueDate)}`;
      dueLineHtml = `
        <div class="due-row">
          <div class="due-date-info">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
            <span><strong>${escapeHtml(pluralDays(m.daysUntilDue))} overdue</strong> (${formatDisplayDate(m.nextDueDate)})</span>
          </div>
          <span class="due-note">${escapeHtml(cycleNote)}</span>
        </div>
      `;
    } else {
      const dateStr = formatDisplayDate(m.nextDueDate);
      const label = m.daysUntilDue === 0 ? 'Due today' : 'Next due';
      dueLineHtml = `
        <div class="due-row">
          <div class="due-date-info">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
            <span>${label}: <strong>${dateStr}</strong></span>
          </div>
          ${m.advanceInterest > EPS ? `<span class="due-note text-emerald">+${formatINR(m.advanceInterest)} adv</span>` : ''}
        </div>
      `;
    }

    const progressHtml =
      m.totalPrincipalRepaid > EPS && !m.isSettled
        ? `
        <div class="progress-wrap">
          <div class="progress-label-row">
            <span>Principal repaid</span>
            <span class="tabular">${formatINR(m.totalPrincipalRepaid)} of ${formatINR(m.originalPrincipal)} (${Math.round(m.repaidPct)}%)</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width: ${m.repaidPct}%"></div>
          </div>
        </div>
      `
        : '';

    const noteHtml = loan.note
      ? `<div class="loan-note-line" title="${escapeHtml(loan.note)}">
           <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>
           <span>${escapeHtml(loan.note)}</span>
         </div>`
      : '';

    const pendingClass =
      m.pendingInterest > EPS ? (m.status === 'overdue' ? 'text-danger' : 'text-warning') : '';

    return `
      <article class="loan-card status-${m.status}" data-loan-id="${escapeHtml(loan.id)}">
        <div class="loan-card-header">
          <div class="friend-info">
            <div class="avatar" style="background:${palette.bg};color:${palette.fg}">${escapeHtml(initials)}</div>
            <div class="friend-meta">
              <h3 class="friend-name">${escapeHtml(loan.friendName)}</h3>
              <p class="friend-sub">
                <span>From ${formatDisplayDate(loan.startDate)}</span>
                <span class="rate-tag tabular">${loan.rate}%/mo</span>
              </p>
            </div>
          </div>
          <span class="status-badge ${m.badgeClass}">
            ${m.status === 'overdue' || m.status === 'due-soon' ? '<span class="badge-dot" aria-hidden="true"></span>' : ''}
            ${escapeHtml(m.badgeText)}
          </span>
        </div>

        <div class="loan-metrics">
          <div class="metric">
            <span class="metric-label">${m.isSettled ? 'Original' : 'Principal'}</span>
            <span class="metric-value tabular">${formatINR(m.isSettled ? m.originalPrincipal : m.remainingPrincipal)}</span>
            ${m.totalPrincipalRepaid > EPS && !m.isSettled ? `<span class="metric-sub tabular">of ${formatINR(m.originalPrincipal)}</span>` : ''}
          </div>
          <div class="metric">
            <span class="metric-label">Monthly Int.</span>
            <span class="metric-value tabular">${formatINR(m.isSettled ? m.originalMonthlyInterest : m.monthlyInterest)}</span>
            <span class="metric-sub">per month</span>
          </div>
          <div class="metric">
            <span class="metric-label">Pending</span>
            <span class="metric-value tabular ${pendingClass}">${formatINR(m.pendingInterest)}</span>
            <span class="metric-sub tabular">${formatINR(m.totalInterestPaid)} paid</span>
          </div>
        </div>

        ${dueLineHtml}
        ${progressHtml}
        ${noteHtml}

        <div class="loan-card-actions">
          ${
            m.isSettled
              ? `<button type="button" class="btn btn-secondary btn-sm btn-record" data-action="details" data-id="${escapeHtml(loan.id)}">View Summary &amp; History</button>`
              : `<button type="button" class="btn btn-primary btn-sm btn-record" data-action="record" data-id="${escapeHtml(loan.id)}">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="1" x2="12" y2="23"></line><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path></svg>
                  Record Payment
                </button>
                <button type="button" class="btn btn-secondary btn-sm" data-action="details" data-id="${escapeHtml(loan.id)}">Details</button>`
          }
        </div>
      </article>
    `;
  }

  function renderHistorySection() {
    const currentFriend = ui.historyFriendFilter;
    const friendOptions = [
      '<option value="all">All friends</option>',
      ...state.loans
        .slice()
        .sort((a, b) => a.friendName.localeCompare(b.friendName))
        .map(
          (l) =>
            `<option value="${escapeHtml(l.id)}" ${l.id === currentFriend ? 'selected' : ''}>${escapeHtml(l.friendName)}</option>`
        ),
    ];
    els.historyFriendFilter.innerHTML = friendOptions.join('');

    if (currentFriend !== 'all' && !state.loans.some((l) => l.id === currentFriend)) {
      ui.historyFriendFilter = 'all';
    }

    document.querySelectorAll('[data-history-filter]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.historyFilter === ui.historyTypeFilter);
    });

    const loanMap = new Map(state.loans.map((l) => [l.id, l]));

    const filtered = state.payments
      .filter((p) => {
        if (ui.historyTypeFilter !== 'all' && p.type !== ui.historyTypeFilter) return false;
        if (ui.historyFriendFilter !== 'all' && p.loanId !== ui.historyFriendFilter) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));

    const interestSum = filtered
      .filter((p) => p.type === 'interest')
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const principalSum = filtered
      .filter((p) => p.type === 'principal')
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

    els.historyInterestTotal.textContent = formatINR(interestSum);
    els.historyPrincipalTotal.textContent = formatINR(principalSum);
    els.historyCountTotal.textContent = filtered.length;

    if (filtered.length === 0) {
      els.historyListWrap.classList.add('hidden');
      els.historyEmptyState.classList.remove('hidden');
      return;
    }

    els.historyListWrap.classList.remove('hidden');
    els.historyEmptyState.classList.add('hidden');

    const trashIcon = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6M14 11v6"></path></svg>`;

    els.historyTableBody.innerHTML = filtered
      .map((p) => {
        const loan = loanMap.get(p.loanId);
        const name = loan ? loan.friendName : 'Deleted loan';
        const isInterest = p.type === 'interest';
        return `
          <tr>
            <td class="tabular">${formatDisplayDate(p.date)}</td>
            <td><strong>${escapeHtml(name)}</strong></td>
            <td><span class="type-pill ${isInterest ? 'type-interest' : 'type-principal'}">${isInterest ? 'Interest' : 'Principal'}</span></td>
            <td class="text-muted">${p.note ? escapeHtml(p.note) : '—'}</td>
            <td class="text-right tabular ${isInterest ? 'text-emerald' : ''}"><strong>${formatINR(p.amount)}</strong></td>
            <td class="text-right">
              <button type="button" class="icon-delete-btn" data-action="delete-payment" data-id="${escapeHtml(p.id)}" aria-label="Delete payment">${trashIcon}</button>
            </td>
          </tr>
        `;
      })
      .join('');

    els.historyMobileList.innerHTML = filtered
      .map((p) => {
        const loan = loanMap.get(p.loanId);
        const name = loan ? loan.friendName : 'Deleted loan';
        const isInterest = p.type === 'interest';
        return `
          <div class="history-mobile-item">
            <div class="hm-left">
              <div class="hm-title">
                <span>${escapeHtml(name)}</span>
                <span class="type-pill ${isInterest ? 'type-interest' : 'type-principal'}">${isInterest ? 'Interest' : 'Principal'}</span>
              </div>
              <div class="hm-sub">${formatDisplayDate(p.date)}${p.note ? ` · ${escapeHtml(p.note)}` : ''}</div>
            </div>
            <div class="hm-right">
              <span class="hm-amount tabular ${isInterest ? 'text-emerald' : ''}">${formatINR(p.amount)}</span>
              <button type="button" class="icon-delete-btn" data-action="delete-payment" data-id="${escapeHtml(p.id)}" aria-label="Delete payment">${trashIcon}</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function openModal(modalEl) {
    modalEl.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(modalEl) {
    modalEl.classList.add('hidden');
    if (document.querySelectorAll('.modal-backdrop:not(.hidden)').length === 0) {
      document.body.style.overflow = '';
    }
  }

  function clearFormErrors(ids) {
    ids.forEach((id) => {
      const el = $(id);
      if (el) el.textContent = '';
    });
    document.querySelectorAll('.invalid').forEach((el) => el.classList.remove('invalid'));
  }

  function openLoanModal(editLoan = null) {
    clearFormErrors(['friendNameError', 'principalError', 'rateError', 'startDateError']);

    if (editLoan) {
      els.loanModalTitle.textContent = 'Edit Loan';
      els.loanSubmitBtn.textContent = 'Update Loan';
      els.loanIdInput.value = editLoan.id;
      els.friendNameInput.value = editLoan.friendName;
      els.principalInput.value = editLoan.principal;
      els.rateInput.value = editLoan.rate;
      els.startDateInput.value = editLoan.startDate;
      els.loanNoteInput.value = editLoan.note || '';
    } else {
      els.loanModalTitle.textContent = 'Add New Loan';
      els.loanSubmitBtn.textContent = 'Save Loan';
      els.loanIdInput.value = '';
      els.loanForm.reset();
      els.startDateInput.value = getTodayISO();
      els.rateInput.value = '2';
    }

    updateLoanFormPreview();
    openModal(els.loanModal);
    setTimeout(() => els.friendNameInput.focus(), 60);
  }

  function updateLoanFormPreview() {
    const principal = Number(els.principalInput.value) || 0;
    const rate = Number(els.rateInput.value) || 0;
    const startDate = els.startDateInput.value;

    if (principal > 0 && rate > 0) {
      const monthly = round2(principal * (rate / 100));
      els.previewMonthlyInt.textContent = formatINR(monthly);

      if (startDate && parseLocalDate(startDate)) {
        const firstDue = addMonthsAnchored(startDate, 1);
        els.previewFirstDue.textContent = formatDisplayDate(firstDue);

        const today = getTodayISO();
        let cycles = 0;
        while (cycles < 1200) {
          const d = addMonthsAnchored(startDate, cycles + 1);
          if (d > today) break;
          cycles++;
        }
        els.previewAccrued.textContent = formatINR(round2(cycles * monthly));
      } else {
        els.previewFirstDue.textContent = '—';
        els.previewAccrued.textContent = '₹0';
      }
    } else {
      els.previewMonthlyInt.textContent = '₹0';
      els.previewFirstDue.textContent = '—';
      els.previewAccrued.textContent = '₹0';
    }
  }

  function handleLoanSubmit(e) {
    e.preventDefault();
    clearFormErrors(['friendNameError', 'principalError', 'rateError', 'startDateError']);

    const id = els.loanIdInput.value.trim();
    const friendName = els.friendNameInput.value.trim();
    const principal = round2(Number(els.principalInput.value));
    const rate = round2(Number(els.rateInput.value));
    const startDate = els.startDateInput.value;
    const note = els.loanNoteInput.value.trim();

    let valid = true;
    if (!friendName) {
      els.friendNameError.textContent = "Please enter your friend's name.";
      els.friendNameInput.classList.add('invalid');
      valid = false;
    }
    if (!Number.isFinite(principal) || principal <= 0) {
      els.principalError.textContent = 'Enter a valid principal amount greater than ₹0.';
      els.principalInput.classList.add('invalid');
      valid = false;
    }
    if (!Number.isFinite(rate) || rate <= 0 || rate > 100) {
      els.rateError.textContent = 'Enter a monthly rate between 0.01% and 100%.';
      els.rateInput.classList.add('invalid');
      valid = false;
    }
    if (!startDate || !parseLocalDate(startDate)) {
      els.startDateError.textContent = 'Please select a valid start date.';
      els.startDateInput.classList.add('invalid');
      valid = false;
    }
    if (!valid) return;

    if (id) {
      const idx = state.loans.findIndex((l) => l.id === id);
      if (idx !== -1) {
        state.loans[idx] = {
          ...state.loans[idx],
          friendName,
          principal,
          rate,
          startDate,
          note,
          updatedAt: new Date().toISOString(),
        };
        saveState();
        closeModal(els.loanModal);
        render();
        showToast(`Updated loan for ${friendName}.`, 'success');
      }
    } else {
      state.loans.unshift({
        id: uid('loan'),
        friendName,
        principal,
        rate,
        startDate,
        note,
        createdAt: new Date().toISOString(),
      });
      saveState();
      closeModal(els.loanModal);
      ui.activeView = 'loans';
      ui.loanFilter = 'active';
      render();
      showToast(`Added ${formatINR(principal)} loan for ${friendName}.`, 'success');
    }
  }

  function openPaymentModal(loanId, defaultType = null) {
    const loan = state.loans.find((l) => l.id === loanId);
    if (!loan) return;

    const m = computeLoanMetrics(loan);
    clearFormErrors(['paymentAmountError', 'paymentDateError']);

    els.paymentLoanIdInput.value = loan.id;
    els.paymentModalSubtitle.textContent = `${loan.friendName} · ${loan.rate}% per month`;
    els.snapPrincipal.textContent = formatINR(m.remainingPrincipal);
    els.snapMonthly.textContent = formatINR(m.monthlyInterest);
    els.snapPending.textContent = formatINR(m.pendingInterest);
    els.snapPending.classList.toggle('text-danger', m.pendingInterest > EPS);

    els.paymentDateInput.value = getTodayISO();
    els.paymentNoteInput.value = '';
    els.alsoSettleInterestCheck.checked = false;

    const chosenType = defaultType || 'interest';
    els.payTypePrincipal.disabled = m.remainingPrincipal <= EPS;
    setPaymentType(chosenType, m, true);
    openModal(els.paymentModal);
    setTimeout(() => els.paymentAmountInput.focus(), 60);
  }

  function setPaymentType(type, metricsOverride = null, prefillAmount = true) {
    const loan = state.loans.find((l) => l.id === els.paymentLoanIdInput.value);
    if (!loan) return;
    const m = metricsOverride || computeLoanMetrics(loan);

    if (type === 'principal' && m.remainingPrincipal <= EPS) type = 'interest';
    ui.paymentType = type;

    els.payTypeInterest.classList.toggle('active', type === 'interest');
    els.payTypePrincipal.classList.toggle('active', type === 'principal');

    const chips = [];
    if (type === 'interest') {
      if (m.monthlyInterest > EPS) {
        chips.push({ label: `1 Month (${formatINR(m.monthlyInterest)})`, value: m.monthlyInterest });
      }
      if (m.pendingInterest > EPS && Math.abs(m.pendingInterest - m.monthlyInterest) > 0.01) {
        chips.push({ label: `All Pending (${formatINR(m.pendingInterest)})`, value: m.pendingInterest });
      }
      if (prefillAmount) {
        const defaultAmt = m.pendingInterest > EPS ? m.pendingInterest : m.monthlyInterest;
        els.paymentAmountInput.value = defaultAmt > EPS ? String(round2(defaultAmt)) : '';
      }
      els.paymentSubmitBtn.textContent = 'Save Interest Payment';
    } else {
      const rem = m.remainingPrincipal;
      if (rem >= 100) {
        const quarter = round2(rem * 0.25);
        const half = round2(rem * 0.5);
        chips.push({ label: `25% (${formatINR(quarter)})`, value: quarter });
        chips.push({ label: `50% (${formatINR(half)})`, value: half });
      }
      chips.push({ label: `Full Principal (${formatINR(rem)})`, value: rem });
      if (prefillAmount) els.paymentAmountInput.value = '';
      els.paymentSubmitBtn.textContent = 'Save Principal Repayment';
    }

    els.quickAmountsRow.innerHTML = chips
      .map((c) => `<button type="button" class="quick-chip" data-quick-amount="${c.value}">${escapeHtml(c.label)}</button>`)
      .join('');

    updatePaymentEffect();
  }

  function updatePaymentEffect() {
    const loan = state.loans.find((l) => l.id === els.paymentLoanIdInput.value);
    if (!loan) return;
    const m = computeLoanMetrics(loan);
    const amount = round2(Number(els.paymentAmountInput.value) || 0);

    if (ui.paymentType === 'principal') {
      const isFull = amount > 0 && amount >= m.remainingPrincipal - EPS && amount <= m.remainingPrincipal + EPS;
      if (isFull && m.pendingInterest > EPS) {
        els.settleInterestOption.classList.remove('hidden');
        els.alsoSettleInterestText.textContent = `Also settle pending interest (${formatINR(m.pendingInterest)}) and close this loan`;
      } else {
        els.settleInterestOption.classList.add('hidden');
        els.alsoSettleInterestCheck.checked = false;
      }

      if (amount <= 0) {
        els.paymentEffectText.textContent = `Remaining principal is ${formatINR(m.remainingPrincipal)}. Enter a partial or full repayment.`;
      } else if (amount > m.remainingPrincipal + EPS) {
        els.paymentEffectText.textContent = `Amount exceeds remaining principal of ${formatINR(m.remainingPrincipal)}.`;
      } else {
        const nextPrincipal = round2(Math.max(0, m.remainingPrincipal - amount));
        const nextMonthly = round2(nextPrincipal * (loan.rate / 100));
        if (nextPrincipal <= EPS) {
          if (m.pendingInterest > EPS && !els.alsoSettleInterestCheck.checked) {
            els.paymentEffectText.textContent = `Principal cleared! ${formatINR(m.pendingInterest)} interest will still remain pending.`;
          } else {
            els.paymentEffectText.textContent = `This loan will be marked as Settled with ₹0 remaining.`;
          }
        } else {
          els.paymentEffectText.textContent = `New principal: ${formatINR(nextPrincipal)} · New monthly interest: ${formatINR(nextMonthly)}/mo.`;
        }
      }
    } else {
      els.settleInterestOption.classList.add('hidden');
      els.alsoSettleInterestCheck.checked = false;

      if (amount <= 0) {
        els.paymentEffectText.textContent =
          m.pendingInterest > EPS
            ? `Currently ${formatINR(m.pendingInterest)} interest is pending.`
            : `No overdue interest. Any payment recorded counts toward the next monthly cycle.`;
      } else if (m.pendingInterest > EPS) {
        const remPending = round2(m.pendingInterest - amount);
        if (remPending > EPS) {
          els.paymentEffectText.textContent = `Pending interest drops to ${formatINR(remPending)}.`;
        } else if (Math.abs(remPending) <= EPS) {
          els.paymentEffectText.textContent = `Pending interest cleared! Next due date will advance.`;
        } else {
          els.paymentEffectText.textContent = `Pending interest cleared + ${formatINR(Math.abs(remPending))} advance credit.`;
        }
      } else {
        els.paymentEffectText.textContent = `Recorded as advance interest (${formatINR(amount)}) toward upcoming cycles.`;
      }
    }
  }

  function handlePaymentSubmit(e) {
    e.preventDefault();
    clearFormErrors(['paymentAmountError', 'paymentDateError']);

    const loanId = els.paymentLoanIdInput.value;
    const loan = state.loans.find((l) => l.id === loanId);
    if (!loan) return;

    const m = computeLoanMetrics(loan);
    const amount = round2(Number(els.paymentAmountInput.value));
    const date = els.paymentDateInput.value;
    const note = els.paymentNoteInput.value.trim();

    let valid = true;
    if (!Number.isFinite(amount) || amount <= 0) {
      els.paymentAmountError.textContent = 'Enter a valid amount greater than ₹0.';
      els.paymentAmountInput.classList.add('invalid');
      valid = false;
    } else if (ui.paymentType === 'principal' && amount > m.remainingPrincipal + EPS) {
      els.paymentAmountError.textContent = `Cannot exceed remaining principal (${formatINR(m.remainingPrincipal)}).`;
      els.paymentAmountInput.classList.add('invalid');
      valid = false;
    }

    if (!date || !parseLocalDate(date)) {
      els.paymentDateError.textContent = 'Please select a valid payment date.';
      els.paymentDateInput.classList.add('invalid');
      valid = false;
    }

    if (!valid) return;

    const finalAmount =
      ui.paymentType === 'principal' && Math.abs(amount - m.remainingPrincipal) <= EPS
        ? m.remainingPrincipal
        : amount;

    state.payments.push({
      id: uid('pay'),
      loanId,
      type: ui.paymentType,
      amount: finalAmount,
      date,
      note,
      createdAt: new Date().toISOString(),
    });

    const alsoSettle =
      ui.paymentType === 'principal' &&
      els.alsoSettleInterestCheck.checked &&
      m.pendingInterest > EPS;

    if (alsoSettle) {
      state.payments.push({
        id: uid('pay'),
        loanId,
        type: 'interest',
        amount: m.pendingInterest,
        date,
        note: note ? `${note} (final interest)` : 'Final pending interest',
        createdAt: new Date(Date.now() + 1).toISOString(),
      });
    }

    saveState();
    closeModal(els.paymentModal);
    render();

    if (ui.detailsLoanId === loanId && !els.detailsModal.classList.contains('hidden')) {
      renderDetailsModal(loanId);
    }

    if (alsoSettle) {
      showToast(`Settled ${loan.friendName}'s loan completely!`, 'success');
    } else if (ui.paymentType === 'principal') {
      showToast(`Recorded ${formatINR(finalAmount)} principal repayment from ${loan.friendName}.`, 'success');
    } else {
      showToast(`Recorded ${formatINR(finalAmount)} interest from ${loan.friendName}.`, 'success');
    }
  }

  function openDetailsModal(loanId) {
    ui.detailsLoanId = loanId;
    renderDetailsModal(loanId);
    openModal(els.detailsModal);
  }

  function renderDetailsModal(loanId) {
    const loan = state.loans.find((l) => l.id === loanId);
    if (!loan) return;

    const m = computeLoanMetrics(loan);
    const palette = getAvatarPalette(loan.friendName);
    els.detailsAvatar.textContent = getInitials(loan.friendName);
    els.detailsAvatar.style.background = palette.bg;
    els.detailsAvatar.style.color = palette.fg;

    els.detailsModalTitle.textContent = loan.friendName;
    els.detailsMeta.textContent = `Started ${formatDisplayDate(loan.startDate)} · ${loan.rate}% per month simple interest`;
    els.detailsRecordBtn.classList.toggle('hidden', m.isSettled);

    const paymentsSorted = m.payments
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));

    const trashIcon = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6M14 11v6"></path></svg>`;

    const historyHtml =
      paymentsSorted.length === 0
        ? `<div class="details-history-empty">No payments recorded for ${escapeHtml(loan.friendName)} yet.</div>`
        : paymentsSorted
            .map((p) => {
              const isInt = p.type === 'interest';
              return `
                <div class="history-mobile-item">
                  <div class="hm-left">
                    <div class="hm-title">
                      <span class="type-pill ${isInt ? 'type-interest' : 'type-principal'}">${isInt ? 'Interest' : 'Principal'}</span>
                      <span class="text-muted" style="font-size:0.8rem;font-weight:500;">${formatDisplayDate(p.date)}</span>
                    </div>
                    ${p.note ? `<div class="hm-sub">${escapeHtml(p.note)}</div>` : ''}
                  </div>
                  <div class="hm-right">
                    <span class="hm-amount tabular ${isInt ? 'text-emerald' : ''}">${formatINR(p.amount)}</span>
                    <button type="button" class="icon-delete-btn" data-action="delete-payment" data-id="${escapeHtml(p.id)}" aria-label="Delete payment">${trashIcon}</button>
                  </div>
                </div>
              `;
            })
            .join('');

    const recentCycles = m.accruedCycles.slice(-4).reverse();
    const cyclesHtml =
      recentCycles.length > 0
        ? `
          <div>
            <div class="details-section-title">Recent Monthly Interest Cycles (${m.accruedCycles.length} elapsed)</div>
            ${recentCycles
              .map(
                (c) => `
                <div class="cycle-summary-row">
                  <span>Month ${c.cycle} · Due ${formatDisplayDate(c.dueDate)}</span>
                  <span class="tabular"><strong>${formatINR(c.interest)}</strong> <span class="text-muted">(on ${formatINR(c.principal)})</span></span>
                </div>
              `
              )
              .join('')}
          </div>
        `
        : '';

    els.detailsBody.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <span class="status-badge ${m.badgeClass}">
          ${m.status === 'overdue' || m.status === 'due-soon' ? '<span class="badge-dot" aria-hidden="true"></span>' : ''}
          ${escapeHtml(m.badgeText)}
        </span>
        <span class="text-muted" style="font-size:0.83rem;">
          ${m.isSettled ? 'Loan fully settled' : `Next due: <strong>${formatDisplayDate(m.nextDueDate)}</strong>`}
        </span>
      </div>

      <div class="details-grid">
        <div class="detail-tile">
          <span>Remaining Principal</span>
          <strong class="tabular">${formatINR(m.remainingPrincipal)}</strong>
        </div>
        <div class="detail-tile">
          <span>Monthly Interest</span>
          <strong class="tabular">${formatINR(m.monthlyInterest)}</strong>
        </div>
        <div class="detail-tile">
          <span>Pending Interest</span>
          <strong class="tabular ${m.pendingInterest > EPS ? 'text-danger' : ''}">${formatINR(m.pendingInterest)}</strong>
        </div>
        <div class="detail-tile">
          <span>Interest Collected</span>
          <strong class="tabular text-emerald">${formatINR(m.totalInterestPaid)}</strong>
        </div>
      </div>

      ${loan.note ? `<div class="details-note-box"><strong>Note:</strong> ${escapeHtml(loan.note)}</div>` : ''}
      ${cyclesHtml}
      <div>
        <div class="details-section-title">Payment History (${paymentsSorted.length})</div>
        <div class="details-history-list">${historyHtml}</div>
      </div>
    `;
  }

  function openConfirm({ title, message, actionLabel = 'Delete', onConfirm }) {
    els.confirmTitle.textContent = title;
    els.confirmMessage.textContent = message;
    els.confirmActionBtn.textContent = actionLabel;
    ui.confirmCallback = onConfirm;
    openModal(els.confirmModal);
  }

  function deletePayment(paymentId) {
    const payment = state.payments.find((p) => p.id === paymentId);
    if (!payment) return;
    const loan = state.loans.find((l) => l.id === payment.loanId);
    const friendName = loan ? loan.friendName : 'this loan';

    openConfirm({
      title: 'Delete payment entry?',
      message: `Remove the ${formatINR(payment.amount)} ${payment.type} payment for ${friendName} on ${formatDisplayDate(payment.date)}? Balances and due dates will recalculate automatically.`,
      actionLabel: 'Delete Payment',
      onConfirm: () => {
        state.payments = state.payments.filter((p) => p.id !== paymentId);
        saveState();
        render();
        if (ui.detailsLoanId && !els.detailsModal.classList.contains('hidden')) {
          renderDetailsModal(ui.detailsLoanId);
        }
        showToast('Payment entry deleted.');
      },
    });
  }

  function deleteLoan(loanId) {
    const loan = state.loans.find((l) => l.id === loanId);
    if (!loan) return;
    const count = state.payments.filter((p) => p.loanId === loanId).length;

    openConfirm({
      title: `Delete ${loan.friendName}'s loan?`,
      message:
        count > 0
          ? `This will permanently remove the loan and its ${count} payment history ${count === 1 ? 'entry' : 'entries'}.`
          : `This will permanently remove ${loan.friendName}'s loan from your tracker.`,
      actionLabel: 'Delete Loan',
      onConfirm: () => {
        state.loans = state.loans.filter((l) => l.id !== loanId);
        state.payments = state.payments.filter((p) => p.loanId !== loanId);
        saveState();
        closeModal(els.detailsModal);
        render();
        showToast(`Deleted loan for ${loan.friendName}.`);
      },
    });
  }

  function loadSampleData() {
    const today = getTodayISO();
    const s1 = addDaysISO(addMonthsAnchored(today, -2), -10);
    const l1 = {
      id: uid('loan'),
      friendName: 'Rohan Sharma',
      principal: 50000,
      rate: 2,
      startDate: s1,
      note: 'UPI transfer · medical expense',
      createdAt: new Date().toISOString(),
    };
    const s2 = addDaysISO(addMonthsAnchored(today, -1), 2);
    const l2 = {
      id: uid('loan'),
      friendName: 'Priya Nair',
      principal: 25000,
      rate: 1.5,
      startDate: s2,
      note: 'PhonePe · bike down payment',
      createdAt: new Date().toISOString(),
    };
    const s3 = addDaysISO(addMonthsAnchored(today, -2), 14);
    const l3 = {
      id: uid('loan'),
      friendName: 'Karthik Reddy',
      principal: 80000,
      rate: 2,
      startDate: s3,
      note: 'Bank transfer · business stock',
      createdAt: new Date().toISOString(),
    };
    const s4 = addMonthsAnchored(today, -3);
    const l4 = {
      id: uid('loan'),
      friendName: 'Ananya Verma',
      principal: 15000,
      rate: 2,
      startDate: s4,
      note: 'Cash · travel deposit',
      createdAt: new Date().toISOString(),
    };

    state.loans.unshift(l1, l2, l3, l4);
    state.payments.push(
      { id: uid('pay'), loanId: l1.id, type: 'interest', amount: 1000, date: addMonthsAnchored(s1, 1), note: 'GPay · Month 1 interest', createdAt: new Date().toISOString() },
      { id: uid('pay'), loanId: l3.id, type: 'interest', amount: 1600, date: addMonthsAnchored(s3, 1), note: 'UPI · Month 1 interest', createdAt: new Date().toISOString() },
      { id: uid('pay'), loanId: l3.id, type: 'principal', amount: 30000, date: addDaysISO(addMonthsAnchored(s3, 1), 3), note: 'IMPS partial repayment', createdAt: new Date().toISOString() },
      { id: uid('pay'), loanId: l4.id, type: 'interest', amount: 300, date: addMonthsAnchored(s4, 1), note: 'UPI', createdAt: new Date().toISOString() },
      { id: uid('pay'), loanId: l4.id, type: 'interest', amount: 300, date: addMonthsAnchored(s4, 2), note: 'UPI', createdAt: new Date().toISOString() },
      { id: uid('pay'), loanId: l4.id, type: 'interest', amount: 300, date: today, note: 'Final month interest', createdAt: new Date().toISOString() },
      { id: uid('pay'), loanId: l4.id, type: 'principal', amount: 15000, date: today, note: 'Full settlement via UPI', createdAt: new Date().toISOString() }
    );
    saveState();
    ui.activeView = 'loans';
    ui.loanFilter = 'active';
    render();
    showToast('Loaded 4 sample loans to preview the dashboard.', 'success');
  }

  function exportBackup() {
    const payload = {
      app: 'Pennywise',
      version: 1,
      exportedAt: new Date().toISOString(),
      loans: state.loans,
      payments: state.payments,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pennywise-backup-${getTodayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Backup downloaded as JSON.', 'success');
  }

  function importBackup(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || !Array.isArray(parsed.loans) || !Array.isArray(parsed.payments)) {
          throw new Error('Invalid backup format');
        }
        openConfirm({
          title: 'Replace current data?',
          message: `This backup contains ${parsed.loans.length} loans and ${parsed.payments.length} payment entries. Importing will replace your current browser data.`,
          actionLabel: 'Import Backup',
          onConfirm: () => {
            state = { loans: parsed.loans, payments: parsed.payments };
            saveState();
            closeModal(els.dataModal);
            render();
            showToast(`Imported ${state.loans.length} loans successfully.`, 'success');
          },
        });
      } catch (err) {
        showToast('Invalid JSON backup file.', 'error');
      } finally {
        els.importFileInput.value = '';
      }
    };
    reader.readAsText(file);
  }

  function showToast(message, type = 'default') {
    const toast = document.createElement('div');
    toast.className = `toast ${type !== 'default' ? `toast-${type}` : ''}`;
    toast.textContent = message;
    els.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      toast.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
      setTimeout(() => toast.remove(), 220);
    }, 3000);
  }

  function bindEvents() {
    els.newLoanBtn.addEventListener('click', () => openLoanModal(null));
    els.emptyAddBtn.addEventListener('click', () => openLoanModal(null));
    els.emptySampleBtn.addEventListener('click', loadSampleData);

    els.dataMenuBtn.addEventListener('click', () => openModal(els.dataModal));
    els.footerBackupBtn.addEventListener('click', () => openModal(els.dataModal));

    els.exportDataBtn.addEventListener('click', exportBackup);
    els.importFileInput.addEventListener('change', (e) => importBackup(e.target.files?.[0]));
    els.loadSampleBtn.addEventListener('click', () => {
      closeModal(els.dataModal);
      loadSampleData();
    });
    els.clearAllDataBtn.addEventListener('click', () => {
      closeModal(els.dataModal);
      openConfirm({
        title: 'Clear all data?',
        message: 'This will permanently erase every loan and payment record saved in this browser.',
        actionLabel: 'Clear Everything',
        onConfirm: () => {
          state = { loans: [], payments: [] };
          saveState();
          render();
          showToast('All data cleared.');
        },
      });
    });

    els.alertStripBtn.addEventListener('click', () => {
      ui.activeView = 'loans';
      ui.loanFilter = els.alertStripBtn.dataset.targetFilter || 'overdue';
      render();
    });

    document.querySelectorAll('.view-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        ui.activeView = tab.dataset.view;
        render();
      });
    });

    document.querySelectorAll('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.loanFilter = btn.dataset.filter;
        render();
      });
    });

    els.resetFiltersBtn.addEventListener('click', () => {
      ui.loanFilter = 'active';
      ui.searchQuery = '';
      els.loanSearchInput.value = '';
      render();
    });

    els.loanSearchInput.addEventListener('input', (e) => {
      ui.searchQuery = e.target.value;
      render();
    });

    els.loanSortSelect.addEventListener('change', (e) => {
      ui.sortBy = e.target.value;
      render();
    });

    document.querySelectorAll('[data-history-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.historyTypeFilter = btn.dataset.historyFilter;
        renderHistorySection();
      });
    });

    els.historyFriendFilter.addEventListener('change', (e) => {
      ui.historyFriendFilter = e.target.value;
      renderHistorySection();
    });

    document.addEventListener('click', (e) => {
      const actionBtn = e.target.closest('[data-action]');
      if (actionBtn) {
        const { action, id } = actionBtn.dataset;
        if (action === 'record') openPaymentModal(id);
        else if (action === 'details') openDetailsModal(id);
        else if (action === 'delete-payment') deletePayment(id);
        return;
      }

      const closeBtn = e.target.closest('[data-close-modal]');
      if (closeBtn) {
        const target = $(closeBtn.dataset.closeModal);
        if (target) closeModal(target);
        return;
      }

      const quickChip = e.target.closest('[data-quick-amount]');
      if (quickChip) {
        els.paymentAmountInput.value = quickChip.dataset.quickAmount;
        updatePaymentEffect();
        return;
      }

      if (e.target.classList.contains('modal-backdrop')) {
        closeModal(e.target);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const openModals = Array.from(document.querySelectorAll('.modal-backdrop:not(.hidden)'));
        if (openModals.length > 0) closeModal(openModals[openModals.length - 1]);
      }
    });

    [els.principalInput, els.rateInput, els.startDateInput].forEach((input) => {
      input.addEventListener('input', updateLoanFormPreview);
    });
    els.loanForm.addEventListener('submit', handleLoanSubmit);

    els.payTypeInterest.addEventListener('click', () => setPaymentType('interest'));
    els.payTypePrincipal.addEventListener('click', () => setPaymentType('principal'));
    els.paymentAmountInput.addEventListener('input', updatePaymentEffect);
    els.alsoSettleInterestCheck.addEventListener('change', updatePaymentEffect);
    els.paymentForm.addEventListener('submit', handlePaymentSubmit);

    els.detailsRecordBtn.addEventListener('click', () => {
      if (ui.detailsLoanId) openPaymentModal(ui.detailsLoanId);
    });
    els.detailsEditBtn.addEventListener('click', () => {
      const loan = state.loans.find((l) => l.id === ui.detailsLoanId);
      if (loan) {
        closeModal(els.detailsModal);
        openLoanModal(loan);
      }
    });
    els.detailsDeleteBtn.addEventListener('click', () => {
      if (ui.detailsLoanId) deleteLoan(ui.detailsLoanId);
    });

    els.confirmActionBtn.addEventListener('click', () => {
      const cb = ui.confirmCallback;
      ui.confirmCallback = null;
      closeModal(els.confirmModal);
      if (typeof cb === 'function') cb();
    });
  }

  loadState();
  bindEvents();
  render();
})();
