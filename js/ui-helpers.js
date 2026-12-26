/* PennyWise — DOM Helpers, Formatters, Modals & Toasts */
(function () {
  'use strict';

  const PW = (window.PW = window.PW || {});
  const C = PW.core;
  const CH = PW.charts;
  const SYNC = PW.sync;
  const EPS = C.EPS;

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
    return C.formatMoneyCurrency(amount, code, allowCompact && PW.state.settings.compactNumbers ? { compact: true } : null);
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
    return C.formatINR(amount, allowCompact && PW.state.settings.compactNumbers ? { compact: true } : null);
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

  // Confirm Dialog & Deletes
  function openConfirm({ title, message, label = 'Confirm', onConfirm }) {
    $('confirmTitle').textContent = title;
    $('confirmMessage').textContent = message;
    $('confirmActionBtn').textContent = label;
    PW.state.ui.confirmCallback = onConfirm;
    openModal($('confirmModal'));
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

  PW.ui = Object.assign(PW.ui || {}, {
    $,
    ICON,
    modeLabel,
    fmtLoanMoney,
    fmtMoney,
    populateStaticSelects,
    openModal,
    closeModal,
    clearErrors,
    openConfirm,
    showToast,
  });
})();
