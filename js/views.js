/* PennyWise — View Renderers & Notifications */
(function () {
  'use strict';

  const PW = (window.PW = window.PW || {});
  const C = PW.core;
  const CH = PW.charts;
  const SYNC = PW.sync;
  const EPS = C.EPS;

  // --- VIEW 1: DASHBOARD ---

  function renderDashboard(allMetrics, stats, approvals) {
    PW.ui.$('kpiActivePrincipal').textContent = PW.ui.fmtMoney(stats.activePrincipal, true);
    PW.ui.$('kpiActivePrincipalMeta').textContent =
      stats.activeCount === 0
        ? stats.settledCount > 0 ? `All ${stats.settledCount} loans settled` : 'No active loans yet'
        : `${stats.activeCount} active · ${PW.ui.fmtMoney(stats.totalPrincipalRepaid, true)} repaid`;

    PW.ui.$('kpiPendingInterest').textContent = PW.ui.fmtMoney(stats.totalPendingInterest, true);
    const pendingCard = PW.ui.$('kpiPendingCard');
    pendingCard.classList.remove('has-overdue', 'has-pending');
    if (stats.overdueCount > 0) {
      pendingCard.classList.add('has-overdue');
      PW.ui.$('kpiPendingInterestMeta').textContent = `${stats.overdueCount} overdue ${stats.overdueCount === 1 ? 'loan' : 'loans'}`;
    } else if (stats.totalPendingInterest > EPS) {
      pendingCard.classList.add('has-pending');
      PW.ui.$('kpiPendingInterestMeta').textContent = 'Awaiting collection';
    } else if (stats.dueSoonCount > 0) {
      PW.ui.$('kpiPendingInterestMeta').textContent = `${stats.dueSoonCount} due within ${PW.state.settings.dueSoonDays}d`;
    } else {
      PW.ui.$('kpiPendingInterestMeta').textContent = 'All caught up';
    }

    PW.ui.$('kpiMonthlyYield').textContent = PW.ui.fmtMoney(stats.monthlyInterestYield, true);
    PW.ui.$('kpiMonthlyYieldMeta').textContent = `${stats.weightedRate}% weighted avg / mo`;

    PW.ui.$('kpiInterestCollected').textContent = PW.ui.fmtMoney(stats.totalInterestCollected, true);
    PW.ui.$('kpiInterestCollectedMeta').textContent = `This month: ${PW.ui.fmtMoney(stats.thisMonthInterest, true)}`;

    const strip = PW.ui.$('dashAlertStrip');
    if (stats.overdueCount > 0 || stats.dueSoonCount > 0) {
      strip.classList.remove('hidden');
      strip.classList.toggle('is-overdue', stats.overdueCount > 0);
      const parts = [];
      if (stats.overdueCount > 0) parts.push(`${stats.overdueCount} overdue`);
      if (stats.dueSoonCount > 0) parts.push(`${stats.dueSoonCount} due within ${PW.state.settings.dueSoonDays} days`);
      PW.ui.$('dashAlertText').textContent = parts.join(' · ');
      PW.ui.$('dashAlertBtn').dataset.targetFilter = stats.overdueCount > 0 ? 'overdue' : 'due-soon';
    } else {
      strip.classList.add('hidden');
    }

    const apBanner = PW.ui.$('dashApprovalBanner');
    if (apBanner) {
      const count = (approvals || []).length;
      apBanner.classList.toggle('hidden', count === 0);
      if (count > 0) {
        PW.ui.$('dashApprovalText').textContent = `${count} selective reminder${count === 1 ? '' : 's'} waiting for your permission before sending`;
      }
    }

    if (allMetrics.length === 0) {
      PW.ui.$('dashEmptyState').classList.remove('hidden');
      PW.ui.$('dashMainGrid').classList.add('hidden');
      return;
    }

    PW.ui.$('dashEmptyState').classList.add('hidden');
    PW.ui.$('dashMainGrid').classList.remove('hidden');

    CH.renderBarChart(
      PW.ui.$('dashBarChart'),
      stats.monthlySeries,
      [
        { key: 'expected', label: 'Expected', color: '#cbd5cd' },
        { key: 'interest', label: 'Collected', color: '#0f6b4d' },
      ],
      'Interest accrual and collections will appear here once cycles complete.'
    );

    PW.ui.$('dashHealthPanel').innerHTML = `
      <div class="health-stat">
        <span>Overdue Loans</span>
        <strong class="tabular ${stats.overdueCount > 0 ? 'text-danger' : ''}">${stats.overdueCount}</strong>
      </div>
      <div class="health-stat">
        <span>Due Soon (≤${PW.state.settings.dueSoonDays}d)</span>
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
          <span>Principal Recovery (${PW.ui.fmtMoney(stats.totalPrincipalRepaid, true)} of ${PW.ui.fmtMoney(stats.originalTotalLent, true)})</span>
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

    PW.ui.$('dashActionQueue').innerHTML =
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
                    <button type="button" class="icon-action" data-action="remind" data-id="${C.escapeHtml(m.loan.id)}" title="Send reminder" aria-label="Send reminder">${PW.ui.ICON.bell}</button>
                    <button type="button" class="btn btn-primary btn-sm" data-action="record" data-id="${C.escapeHtml(m.loan.id)}">Pay</button>
                  </div>
                </div>
              `;
            })
            .join('');

    // Recent Activity: latest 5 payments
    const loanMap = new Map(PW.state.data.loans.map((l) => [l.id, l]));
    const recent = PW.state.data.payments
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''))
      .slice(0, 5);

    PW.ui.$('dashRecentActivity').innerHTML =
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
                    <span class="feed-amount tabular ${isInt && !p.reversed ? 'text-emerald' : ''}">${PW.ui.fmtLoanMoney(p.amount, loan)}</span>
                    <button type="button" class="icon-action" data-action="receipt" data-id="${C.escapeHtml(p.id)}" title="View receipt" aria-label="View receipt">${PW.ui.ICON.receipt}</button>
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

    PW.ui.$('pillCountActive').textContent = active.length;
    PW.ui.$('pillCountOverdue').textContent = overdue.length;
    PW.ui.$('pillCountDueSoon').textContent = dueSoon.length;
    PW.ui.$('pillCountSettled').textContent = settled.length;
    PW.ui.$('pillCountAll').textContent = allMetrics.length;

    document.querySelectorAll('[data-loan-filter]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.loanFilter === PW.state.ui.loanFilter);
    });

    const isTable = PW.state.settings.loansLayout === 'table';
    PW.ui.$('layoutCardsBtn').classList.toggle('active', !isTable);
    PW.ui.$('layoutTableBtn').classList.toggle('active', isTable);

    if (allMetrics.length === 0) {
      PW.ui.$('loansToolbar').classList.add('hidden');
      PW.ui.$('loansGrid').classList.add('hidden');
      PW.ui.$('loansTableWrap').classList.add('hidden');
      PW.ui.$('loansEmptyAll').classList.remove('hidden');
      PW.ui.$('loansEmptyFiltered').classList.add('hidden');
      return;
    }

    PW.ui.$('loansToolbar').classList.remove('hidden');
    PW.ui.$('loansEmptyAll').classList.add('hidden');

    let list = allMetrics;
    if (PW.state.ui.loanFilter === 'active') list = active;
    else if (PW.state.ui.loanFilter === 'overdue') list = overdue;
    else if (PW.state.ui.loanFilter === 'due-soon') list = dueSoon;
    else if (PW.state.ui.loanFilter === 'settled') list = settled;

    if (PW.state.ui.loanCategory !== 'all') {
      list = list.filter((m) => m.loan.category === PW.state.ui.loanCategory);
    }

    const q = PW.state.ui.loanSearch.trim().toLowerCase();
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
      switch (PW.state.ui.loanSort) {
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
      PW.ui.$('loansGrid').classList.add('hidden');
      PW.ui.$('loansTableWrap').classList.add('hidden');
      PW.ui.$('loansEmptyFiltered').classList.remove('hidden');
      PW.ui.$('loansEmptyFilteredText').textContent = q
        ? `No loans match "${PW.state.ui.loanSearch.trim()}".`
        : 'No loans found for the selected filter.';
      return;
    }

    PW.ui.$('loansEmptyFiltered').classList.add('hidden');

    if (isTable && window.innerWidth >= 720) {
      PW.ui.$('loansGrid').classList.add('hidden');
      PW.ui.$('loansTableWrap').classList.remove('hidden');
      PW.ui.$('loansTableBody').innerHTML = list.map(renderLoanRowHTML).join('');
    } else {
      PW.ui.$('loansTableWrap').classList.add('hidden');
      PW.ui.$('loansGrid').classList.remove('hidden');
      PW.ui.$('loansGrid').innerHTML = list.map(renderLoanCardHTML).join('');
    }
  }

  function renderLoanCardHTML(m) {
    const { loan } = m;
    const pal = C.getAvatarPalette(loan.friendName);
    const pendingCls = m.pendingInterest > EPS ? (m.status === 'overdue' ? 'text-danger' : 'text-warning') : '';

    let dueLine = '';
    if (m.isSettled) {
      dueLine = `<div class="due-row"><div class="due-date-info">${PW.ui.ICON.check}<span>Fully settled · <strong>${C.formatINR(m.totalInterestPaid)}</strong> earned</span></div></div>`;
    } else if (m.status === 'overdue') {
      dueLine = `<div class="due-row"><div class="due-date-info">${PW.ui.ICON.cal}<span><strong>${C.pluralDays(m.daysUntilDue)} overdue</strong> (${C.formatDisplayDate(m.nextDueDate)})</span></div>${m.unpaidCycleCount > 1 ? `<span class="due-note">${m.unpaidCycleCount} mo</span>` : ''}</div>`;
    } else if (!m.nextDueDate) {
      dueLine = `<div class="due-row"><div class="due-date-info">${PW.ui.ICON.check}<span>${C.escapeHtml(m.badgeText)}</span></div>${m.advanceInterest > EPS ? `<span class="due-note text-emerald">+${C.formatINR(m.advanceInterest)} adv</span>` : ''}</div>`;
    } else {
      dueLine = `<div class="due-row"><div class="due-date-info">${PW.ui.ICON.cal}<span>${m.daysUntilDue === 0 ? 'Due today' : 'Next due'}: <strong>${C.formatDisplayDate(m.nextDueDate)}</strong></span></div>${m.advanceInterest > EPS ? `<span class="due-note text-emerald">+${C.formatINR(m.advanceInterest)} adv</span>` : ''}</div>`;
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
                ${loan.interestMode && loan.interestMode !== 'reducing' ? `<span class="tag-pill tag-mode">${PW.ui.modeLabel(loan.interestMode)}</span>` : ''}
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
            <span class="metric-value tabular">${PW.ui.fmtLoanMoney(m.isSettled ? m.originalPrincipal : m.remainingPrincipal, loan)}</span>
            ${m.totalPrincipalRepaid > EPS && !m.isSettled ? `<span class="metric-sub tabular">of ${PW.ui.fmtLoanMoney(m.originalPrincipal, loan)}</span>` : `<span class="metric-sub">${C.formatShortDate(loan.startDate)}</span>`}
          </div>
          <div class="metric">
            <span class="metric-label">${loan.interestMode === 'emi' ? 'Monthly EMI' : 'Period Int.'}</span>
            <span class="metric-value tabular">${PW.ui.fmtLoanMoney(loan.interestMode === 'emi' ? m.emiAmount : (m.isSettled ? m.originalMonthlyInterest : m.monthlyInterest), loan)}</span>
            <span class="metric-sub">${C.escapeHtml(loan.schedule || 'monthly')}</span>
          </div>
          <div class="metric">
            <span class="metric-label">${m.pendingPenalty > EPS ? 'Pending (+Pen)' : 'Pending'}</span>
            <span class="metric-value tabular ${pendingCls}">${PW.ui.fmtLoanMoney(C.addMoney(m.pendingInterest, m.pendingPenalty || 0), loan)}</span>
            <span class="metric-sub tabular">${PW.ui.fmtLoanMoney(m.totalInterestPaid, loan)} paid</span>
          </div>
        </div>

        ${dueLine}
        ${progress}

        <div class="loan-card-actions">
          ${
            m.isSettled
              ? `<button type="button" class="btn btn-secondary btn-sm btn-record" data-action="details" data-id="${C.escapeHtml(loan.id)}">View Summary &amp; History</button>`
              : `<button type="button" class="btn btn-primary btn-sm btn-record" data-action="record" data-id="${C.escapeHtml(loan.id)}">${PW.ui.ICON.pay} Record Payment</button>
                 <button type="button" class="btn btn-secondary btn-icon btn-sm" data-action="remind" data-id="${C.escapeHtml(loan.id)}" title="Send reminder" aria-label="Send reminder">${PW.ui.ICON.bell}</button>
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
            ${!m.isSettled ? `<button type="button" class="icon-action" data-action="record" data-id="${C.escapeHtml(loan.id)}" title="Record payment" aria-label="Record payment">${PW.ui.ICON.pay}</button>` : ''}
            ${!m.isSettled ? `<button type="button" class="icon-action" data-action="remind" data-id="${C.escapeHtml(loan.id)}" title="Remind" aria-label="Remind">${PW.ui.ICON.bell}</button>` : ''}
            <button type="button" class="icon-action" data-action="details" data-id="${C.escapeHtml(loan.id)}" title="Details" aria-label="Details">${PW.ui.ICON.eye}</button>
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
    const prevFriend = PW.state.ui.histFriend;
    PW.ui.$('histFriendFilter').innerHTML =
      '<option value="all">All friends</option>' +
      PW.state.data.loans
        .slice()
        .sort((a, b) => a.friendName.localeCompare(b.friendName))
        .map((l) => `<option value="${C.escapeHtml(l.id)}" ${l.id === prevFriend ? 'selected' : ''}>${C.escapeHtml(l.friendName)}</option>`)
        .join('');

    if (prevFriend !== 'all' && !PW.state.data.loans.some((l) => l.id === prevFriend)) PW.state.ui.histFriend = 'all';

    document.querySelectorAll('[data-hist-type]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.histType === PW.state.ui.histType);
    });

    const loanMap = new Map(PW.state.data.loans.map((l) => [l.id, l]));
    let list = filterPaymentsByRange(PW.state.data.payments, PW.state.ui.histRange);
    if (PW.state.ui.histType !== 'all') list = list.filter((p) => p.type === PW.state.ui.histType);
    if (PW.state.ui.histFriend !== 'all') list = list.filter((p) => p.loanId === PW.state.ui.histFriend);
    if (PW.state.ui.histMethod !== 'all') list = list.filter((p) => (p.method || 'UPI') === PW.state.ui.histMethod);
    const q = PW.state.ui.histSearch.trim().toLowerCase();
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

    PW.ui.$('histInterestSum').textContent = PW.ui.fmtMoney(C.addMoney(intSum, penSum), true);
    PW.ui.$('histPrincipalSum').textContent = PW.ui.fmtMoney(priSum, true);
    PW.ui.$('histTotalSum').textContent = PW.ui.fmtMoney(C.addMoney(C.addMoney(intSum, penSum), priSum), true);
    PW.ui.$('histCountSum').textContent = list.length;
    if (PW.ui.$('histTrashCount')) PW.ui.$('histTrashCount').textContent = PW.state.getTrashTotalCount();

    if (list.length === 0) {
      PW.ui.$('histTablePanel').classList.add('hidden');
      PW.ui.$('histEmptyState').classList.remove('hidden');
      return;
    }

    PW.ui.$('histTablePanel').classList.remove('hidden');
    PW.ui.$('histEmptyState').classList.add('hidden');

    PW.ui.$('histTableBody').innerHTML = list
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
            <td class="text-muted">${C.escapeHtml(refNote)}${p.proofUrl ? '<span class="proof-badge">Proof</span>' : ''}</td>
            <td class="text-right tabular ${isInt && !p.reversed ? 'text-emerald' : ''}"><strong>${PW.ui.fmtLoanMoney(p.amount, loan)}</strong></td>
            <td class="text-right">
              <div class="row-actions">
                <button type="button" class="icon-action" data-action="receipt" data-id="${C.escapeHtml(p.id)}" title="Receipt" aria-label="View receipt">${PW.ui.ICON.receipt}</button>
                ${!p.reversed ? `<button type="button" class="icon-action" data-action="edit-payment" data-id="${C.escapeHtml(p.id)}" title="Edit payment" aria-label="Edit payment">${PW.ui.ICON.edit}</button>` : ''}
                ${!p.reversed ? `<button type="button" class="icon-action" data-action="reverse-payment" data-id="${C.escapeHtml(p.id)}" title="Reverse payment" aria-label="Reverse payment">${PW.ui.ICON.reverse}</button>` : ''}
                <button type="button" class="icon-action danger" data-action="delete-payment" data-id="${C.escapeHtml(p.id)}" title="Move to trash" aria-label="Move to trash">${PW.ui.ICON.trash}</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    PW.ui.$('histMobileList').innerHTML = list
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
                <span class="type-pill ${pillCls}">${pillLbl}</span>${p.proofUrl ? '<span class="proof-badge">Proof</span>' : ''}
              </div>
              <div class="ml-sub">${C.formatDisplayDate(p.date)} · ${C.escapeHtml(p.method || 'UPI')}${p.note ? ` · ${C.escapeHtml(p.note)}` : ''}</div>
            </div>
            <div class="ml-right">
              <span class="ml-amount tabular ${isInt && !p.reversed ? 'text-emerald' : ''}">${PW.ui.fmtLoanMoney(p.amount, loan)}</span>
              <div class="ml-actions">
                <button type="button" class="icon-action" data-action="receipt" data-id="${C.escapeHtml(p.id)}" aria-label="Receipt">${PW.ui.ICON.receipt}</button>
                ${!p.reversed ? `<button type="button" class="icon-action" data-action="edit-payment" data-id="${C.escapeHtml(p.id)}" aria-label="Edit">${PW.ui.ICON.edit}</button>` : ''}
                ${!p.reversed ? `<button type="button" class="icon-action" data-action="reverse-payment" data-id="${C.escapeHtml(p.id)}" aria-label="Reverse">${PW.ui.ICON.reverse}</button>` : ''}
                <button type="button" class="icon-action danger" data-action="delete-payment" data-id="${C.escapeHtml(p.id)}" aria-label="Delete">${PW.ui.ICON.trash}</button>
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

    PW.ui.$('autoOptedCount').textContent = optedIn.length;
    PW.ui.$('autoPendingCount').textContent = approvals.length;
    PW.ui.$('autoSnoozeAllBtn').classList.toggle('hidden', approvals.length < 2);

    // 1. Pending Approval Queue
    if (approvals.length === 0) {
      PW.ui.$('autoApprovalsList').innerHTML = `<div class="feed-empty">${
        optedIn.length === 0
          ? 'Turn on reminders below for the specific friends you want PennyWise to track.'
          : 'All clear — no selected friends need a reminder right now.'
      }</div>`;
    } else {
      PW.ui.$('autoApprovalsList').innerHTML = approvals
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
      PW.ui.$('autoFriendsList').innerHTML = '<div class="feed-empty">Add an active loan to enable selective reminders.</div>';
    } else {
      PW.ui.$('autoFriendsList').innerHTML = active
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
    const logs = (PW.state.data.reminders || []).slice().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 25);
    PW.ui.$('autoClearLogBtn').classList.toggle('hidden', logs.length === 0);
    const loanMap = new Map(PW.state.data.loans.map((l) => [l.id, l]));
    PW.ui.$('autoLogList').innerHTML =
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
    const loan = PW.state.data.loans.find((l) => l.id === loanId);
    if (!loan) return null;
    const m = C.computeLoanMetrics(loan, PW.state.data.payments, C.getTodayISO(), PW.state.settings.dueSoonDays);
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
    PW.state.data.reminders = PW.state.data.reminders || [];
    PW.state.data.reminders.unshift(entry);
    PW.state.persistData();
    return { entry, metrics: m, loan };
  }

  function approveAndSendReminder(loanId, channel) {
    const loan = PW.state.data.loans.find((l) => l.id === loanId);
    if (!loan) return;
    const m = C.computeLoanMetrics(loan, PW.state.data.payments, C.getTodayISO(), PW.state.settings.dueSoonDays);
    const msg = C.buildReminderMessage(m, PW.state.settings, PW.state.settings.reminderTone);

    recordReminderDecision(loanId, 'sent', channel, { message: msg });

    if (channel === 'email') {
      const subj = C.buildReminderEmailSubject(m);
      const url = C.buildEmailLink(loan.email, subj, msg);
      window.location.href = url;
      PW.ui.showToast(`Opened Email draft for ${loan.friendName}.`, 'success');
    } else {
      const phone = C.normalizePhoneForLink(loan.phone);
      const url = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`;
      window.open(url, '_blank', 'noopener,noreferrer');
      PW.ui.showToast(`Approved & opened WhatsApp for ${loan.friendName}.`, 'success');
    }
    PW.app.render();
  }

  // --- VIEW 4: ANALYTICS ---

  function renderAnalytics(allMetrics, stats) {
    document.querySelectorAll('[data-analytics-months]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.analyticsMonths) === PW.state.ui.analyticsMonths);
    });

    PW.ui.$('anWeightedRate').textContent = `${stats.weightedRate}%`;
    PW.ui.$('anAnnualYield').textContent = PW.ui.fmtMoney(stats.annualizedYield, true);
    PW.ui.$('anCollectionRate').textContent = `${Math.round(stats.interestCollectionRate)}%`;
    PW.ui.$('anCollectionMeta').textContent = `${PW.ui.fmtMoney(stats.totalInterestCollected, true)} collected total`;
    PW.ui.$('anRecoveryRate').textContent = `${Math.round(stats.principalRecoveryPct)}%`;
    PW.ui.$('anRecoveryMeta').textContent = `${PW.ui.fmtMoney(stats.totalPrincipalRepaid, true)} of ${PW.ui.fmtMoney(stats.originalTotalLent, true)}`;

    CH.renderBarChart(
      PW.ui.$('anInterestChart'),
      stats.monthlySeries,
      [
        { key: 'expected', label: 'Expected Accrual', color: '#cbd5cd' },
        { key: 'interest', label: 'Interest Collected', color: '#0f6b4d' },
      ],
      'No interest cycles recorded in this period yet.'
    );

    CH.renderBarChart(
      PW.ui.$('anCashflowChart'),
      stats.monthlySeries,
      [
        { key: 'interest', label: 'Interest', color: '#0f6b4d' },
        { key: 'principal', label: 'Principal Repaid', color: '#2563eb' },
      ],
      'Record repayments to visualize monthly cash flow.'
    );

    CH.renderDonutChart(
      PW.ui.$('anStatusDonut'),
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
      PW.ui.$('anSplitDonut'),
      [
        { label: 'Interest Earned', value: stats.totalInterestCollected, color: '#0f6b4d' },
        { label: 'Principal Repaid', value: stats.totalPrincipalRepaid, color: '#2563eb' },
      ],
      'Total Received',
      PW.ui.fmtMoney(totalRec, true),
      'Record payments to view collections split.'
    );

    CH.renderHorizontalBars(
      PW.ui.$('anCategoryBars'),
      stats.categoryBreakdown.map((c) => ({ label: c.name, value: c.value, color: c.color })),
      'No active principal allocated yet.'
    );

    PW.ui.$('anBenchmarks').innerHTML = `
      <div class="bench-list">
        <div class="bench-row"><span>Average Loan Size</span><strong class="tabular">${C.formatINR(stats.avgLoanSize)}</strong></div>
        <div class="bench-row"><span>Largest Active Exposure</span><strong class="tabular">${stats.largestExposure ? `${C.escapeHtml(stats.largestExposure.loan.friendName)} (${C.formatINR(stats.largestExposure.remainingPrincipal)})` : '—'}</strong></div>
        <div class="bench-row"><span>Total Ever Lent</span><strong class="tabular">${C.formatINR(stats.originalTotalLent)}</strong></div>
        <div class="bench-row"><span>Total Pending Interest</span><strong class="tabular ${stats.totalPendingInterest > EPS ? 'text-danger' : ''}">${C.formatINR(stats.totalPendingInterest)}</strong></div>
        ${stats.totalPendingPenalties > EPS || stats.totalPenaltyCollected > EPS ? `<div class="bench-row"><span>Penalties (Collected / Pending)</span><strong class="tabular">${C.formatINR(stats.totalPenaltyCollected)} / ${C.formatINR(stats.totalPendingPenalties)}</strong></div>` : ''}
        <div class="bench-row"><span>Active Payment Entries</span><strong class="tabular">${PW.state.data.payments.filter((p) => !p.reversed).length}</strong></div>
      </div>
    `;

    // Yearly Income & Recovery Summary
    const ySeries = Array.isArray(stats.yearlySeries) ? stats.yearlySeries : [];
    const yChartEl = PW.ui.$('anYearlyChart');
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
    const yBodyEl = PW.ui.$('anYearlyBody');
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
    PW.ui.$('anBorrowersBody').innerHTML =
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
    const scopeEl = PW.ui.$('repScopeSelect');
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
    const allMetrics = PW.state.getMetricsList();
    const scope = PW.ui.$('repScopeSelect').value || 'all';
    const period = PW.ui.$('repPeriodSelect').value || 'all';
    PW.ui.$('repCustomDatesRow').classList.toggle('hidden', period !== 'custom');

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
      from = PW.ui.$('repFromDate').value;
      to = PW.ui.$('repToDate').value;
      periodLabel = `${from ? C.formatDisplayDate(from) : 'Start'} – ${to ? C.formatDisplayDate(to) : 'Today'}`;
    }

    const inRange = (p) => (!from || p.date >= from) && (!to || p.date <= to);
    const lender = PW.state.settings.lenderName || 'PennyWise Ledger';
    const upiLine = PW.state.settings.upiId ? `UPI: ${C.escapeHtml(PW.state.settings.upiId)}` : '';

    if (scope === 'all') {
      const stats = C.computePortfolioStats(allMetrics, PW.state.data.payments, today, 6);
      const payments = PW.state.data.payments.filter((p) => !p.reversed && inRange(p)).sort((a, b) => b.date.localeCompare(a.date));
      const loanMap = new Map(PW.state.data.loans.map((l) => [l.id, l]));

      PW.ui.$('statementPreview').innerHTML = `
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
      PW.ui.$('statementPreview').innerHTML = `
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

    const cloudBadge = PW.ui.$('cloudStatusBadge');
    PW.ui.$('cloudSignedInBox').classList.toggle('hidden', !user);
    PW.ui.$('cloudSignedOutBox').classList.toggle('hidden', Boolean(user));

    if (user) {
      cloudBadge.textContent = PW.state.syncState.status === 'syncing' ? 'Syncing…' : PW.state.syncState.status === 'error' ? 'Error' : 'Synced';
      cloudBadge.className = `status-badge ${PW.state.syncState.status === 'error' ? 'badge-overdue' : 'badge-on-track'}`;
      PW.ui.$('cloudUserEmail').textContent = user.email;
      const last = SYNC.getLastSyncAt(user.id);
      PW.ui.$('cloudLastSyncText').textContent = last ? `Last synced: ${new Date(last).toLocaleString('en-IN')}` : 'Ready to sync';
    } else if (SYNC && SYNC.isConfigured()) {
      cloudBadge.textContent = 'Signed out';
      cloudBadge.className = 'status-badge badge-due-soon';
      PW.ui.$('cloudOutHeading').textContent = 'Sign in with your email to sync';
      PW.ui.$('cloudOutSub').textContent = 'Every account has its own completely isolated data synced securely across devices.';
    } else {
      cloudBadge.textContent = 'Local only';
      cloudBadge.className = 'status-badge badge-settled';
      PW.ui.$('cloudOutHeading').textContent = 'Cloud sync unavailable';
      PW.ui.$('cloudOutSub').textContent = 'Working privately in local mode until online.';
    }

    PW.ui.$('setLenderName').value = PW.state.settings.lenderName;
    PW.ui.$('setUpiId').value = PW.state.settings.upiId;
    PW.ui.$('setReminderTone').value = PW.state.settings.reminderTone;
    PW.ui.$('setDefaultRate').value = PW.state.settings.defaultRate;
    PW.ui.$('setDueSoonDays').value = PW.state.settings.dueSoonDays;
    PW.ui.$('setDefaultMethod').value = PW.state.settings.defaultPaymentMethod;
    PW.ui.$('setCompactNumbers').checked = PW.state.settings.compactNumbers;
    PW.ui.$('setBrowserNotifs').checked = PW.state.settings.browserNotifications;
    if (PW.ui.$('setDailyReminderTime')) PW.ui.$('setDailyReminderTime').value = PW.state.settings.dailyReminderTime || '09:00';
    if (PW.ui.$('setTrashCount')) PW.ui.$('setTrashCount').textContent = String(PW.state.getTrashTotalCount());
    PW.ui.$('setAutoLock').value = String(PW.state.settings.security.autoLockMinutes);

    const statusEl = PW.ui.$('browserNotifStatus');
    if (!('Notification' in window)) {
      statusEl.textContent = 'Not supported in this browser';
    } else if (Notification.permission === 'denied') {
      statusEl.textContent = 'Blocked in browser settings — allow notifications to enable';
    } else if (Notification.permission === 'granted' && PW.state.settings.browserNotifications) {
      statusEl.textContent = 'Enabled — alerts when overdue or due soon loans exist';
    } else {
      statusEl.textContent = 'Optional OS alert when loans are overdue or due soon';
    }

    const pinOn = PW.state.settings.security.pinEnabled;
    const pinBadge = PW.ui.$('pinStatusBadge');
    pinBadge.textContent = pinOn ? 'Enabled' : 'Off';
    pinBadge.className = `status-badge ${pinOn ? 'badge-on-track' : 'badge-settled'}`;
    PW.ui.$('setupPinBtn').classList.toggle('hidden', pinOn);
    PW.ui.$('changePinBtn').classList.toggle('hidden', !pinOn);
    PW.ui.$('disablePinBtn').classList.toggle('hidden', !pinOn);
    PW.ui.$('lockNowBtn').classList.toggle('hidden', !pinOn);

    const st = C.getStorageStats();
    PW.ui.$('storageUsageText').textContent = `${st.kb} KB / ~5 MB (${st.pct}%)`;
    PW.ui.$('storageUsageBar').style.width = `${Math.max(1, st.pct)}%`;

    PW.ui.$('lastBackupLabel').textContent = PW.state.settings.lastBackupAt
      ? `Last backup: ${C.formatDisplayDate(PW.state.settings.lastBackupAt.slice(0, 10))}`
      : 'No backup exported yet';

    const snap = C.loadPreImportSnapshot();
    PW.ui.$('undoImportBtn').classList.toggle('hidden', !snap);
  }

  // --- Notifications Drawer ---

  function renderNotificationsDrawer(notifsOverride) {
    const notifs = notifsOverride || C.generateNotifications(PW.state.getMetricsList(), PW.state.settings, C.getTodayISO(), PW.state.data.reminders);
    const unread = notifs.filter((n) => !n.read).length;
    PW.ui.$('notifSub').textContent = unread > 0 ? `${unread} unread alert${unread === 1 ? '' : 's'}` : 'All caught up';

    PW.ui.$('notifList').innerHTML =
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

    const expBtn = PW.ui.$('notifExportBtn');
    if (expBtn) expBtn.addEventListener('click', PW.exports.exportJsonBackup);
  }

  function maybeSendBrowserNotification(notifs) {
    if (!PW.state.settings.browserNotifications || !('Notification' in window) || Notification.permission !== 'granted') return;
    const urgent = notifs.filter((n) => (n.severity === 'danger' || n.severity === 'warning') && !n.read);
    if (urgent.length === 0) return;
    const sessionKey = `${C.getTodayISO()}:${urgent.length}`;
    if (PW.state.ui.browserNotifSentKey === sessionKey) return;
    PW.state.ui.browserNotifSentKey = sessionKey;
    try {
      new Notification('PennyWise Loan Alert', {
        body: urgent.length === 1 ? urgent[0].title : `${urgent.length} loans need your attention (overdue or due soon).`,
        icon: 'icon-192.png',
      });
    } catch {
      // ignore OS notification error
    }
  }

  PW.views = Object.assign(PW.views || {}, {
    renderDashboard,
    renderLoans,
    renderLoanCardHTML,
    renderLoanRowHTML,
    filterPaymentsByRange,
    renderHistory,
    renderAutomations,
    recordReminderDecision,
    approveAndSendReminder,
    renderAnalytics,
    renderReports,
    renderStatement,
    renderSettings,
    renderNotificationsDrawer,
    maybeSendBrowserNotification,
  });
})();
