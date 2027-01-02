/* PennyWise — Modals, Auth Overlay & PIN Lock Screen */
(function () {
  'use strict';

  const PW = (window.PW = window.PW || {});
  const C = PW.core;
  const CH = PW.charts;
  const SYNC = PW.sync;
  const EPS = C.EPS;

  function syncLoanModeFields() {
    const mode = PW.ui.$('interestModeInput').value;
    const pType = PW.ui.$('penaltyTypeInput').value;
    if (PW.ui.$('tenureGroup')) PW.ui.$('tenureGroup').classList.toggle('hidden', mode !== 'emi');
    const showPen = pType !== 'none';
    if (PW.ui.$('penaltyValueGroup')) PW.ui.$('penaltyValueGroup').classList.toggle('hidden', !showPen);
    if (PW.ui.$('graceDaysGroup')) PW.ui.$('graceDaysGroup').classList.toggle('hidden', !showPen);
    if (PW.ui.$('penaltyValueLabel')) {
      PW.ui.$('penaltyValueLabel').textContent = pType === 'fixed_per_day' ? 'Amount per day overdue' : '% per month overdue';
    }
  }

  // Add / Edit Loan Modal
  function openLoanModal(editLoan) {
    PW.ui.clearErrors(['friendNameError', 'principalError', 'rateError', 'startDateError']);
    if (editLoan) {
      PW.ui.$('loanModalTitle').textContent = 'Edit Loan';
      PW.ui.$('loanSubmitBtn').textContent = 'Update Loan';
      PW.ui.$('loanIdInput').value = editLoan.id;
      PW.ui.$('friendNameInput').value = editLoan.friendName;
      PW.ui.$('friendPhoneInput').value = editLoan.phone || '';
      PW.ui.$('friendEmailInput').value = editLoan.email || '';
      PW.ui.$('principalInput').value = editLoan.principal;
      PW.ui.$('rateInput').value = editLoan.rate;
      PW.ui.$('startDateInput').value = editLoan.startDate;
      PW.ui.$('categoryInput').value = editLoan.category || 'Personal';
      PW.ui.$('interestModeInput').value = editLoan.interestMode || 'reducing';
      if (PW.ui.$('scheduleInput')) PW.ui.$('scheduleInput').value = editLoan.schedule || 'monthly';
      if (PW.ui.$('currencyInput')) PW.ui.$('currencyInput').value = editLoan.currency || 'INR';
      if (PW.ui.$('tenureMonthsInput')) PW.ui.$('tenureMonthsInput').value = String(editLoan.tenureMonths || 12);
      if (PW.ui.$('penaltyTypeInput')) PW.ui.$('penaltyTypeInput').value = editLoan.penaltyType || 'none';
      if (PW.ui.$('penaltyValueInput')) PW.ui.$('penaltyValueInput').value = editLoan.penaltyValue ? String(editLoan.penaltyValue) : '';
      if (PW.ui.$('graceDaysInput')) PW.ui.$('graceDaysInput').value = String(editLoan.graceDays || 0);
      PW.ui.$('loanNoteInput').value = editLoan.note || '';
      const ar = editLoan.autoRemind || { enabled: false, channel: 'whatsapp', daysBefore: 3 };
      PW.ui.$('autoRemindEnabledInput').checked = Boolean(ar.enabled);
      PW.ui.$('autoRemindChannelInput').value = ar.channel || 'whatsapp';
      PW.ui.$('autoRemindDaysInput').value = ar.daysBefore !== undefined ? ar.daysBefore : 3;
      PW.ui.$('autoRemindOptionsRow').classList.toggle('hidden', !ar.enabled);
    } else {
      PW.ui.$('loanModalTitle').textContent = 'Add New Loan';
      PW.ui.$('loanSubmitBtn').textContent = 'Save Loan';
      PW.ui.$('loanIdInput').value = '';
      PW.ui.$('loanForm').reset();
      PW.ui.$('startDateInput').value = C.getTodayISO();
      PW.ui.$('rateInput').value = String(PW.state.settings.defaultRate);
      PW.ui.$('categoryInput').value = 'Personal';
      PW.ui.$('interestModeInput').value = 'reducing';
      if (PW.ui.$('scheduleInput')) PW.ui.$('scheduleInput').value = 'monthly';
      if (PW.ui.$('currencyInput')) PW.ui.$('currencyInput').value = 'INR';
      if (PW.ui.$('tenureMonthsInput')) PW.ui.$('tenureMonthsInput').value = '12';
      if (PW.ui.$('penaltyTypeInput')) PW.ui.$('penaltyTypeInput').value = 'none';
      if (PW.ui.$('penaltyValueInput')) PW.ui.$('penaltyValueInput').value = '';
      if (PW.ui.$('graceDaysInput')) PW.ui.$('graceDaysInput').value = '0';
      PW.ui.$('autoRemindEnabledInput').checked = false;
      PW.ui.$('autoRemindChannelInput').value = 'whatsapp';
      PW.ui.$('autoRemindDaysInput').value = String(PW.state.settings.dueSoonDays);
      PW.ui.$('autoRemindOptionsRow').classList.add('hidden');
    }
    syncLoanModeFields();
    updateLoanPreview();
    PW.ui.openModal(PW.ui.$('loanModal'));
    setTimeout(() => PW.ui.$('friendNameInput').focus(), 60);
  }

  function updateLoanPreview() {
    syncLoanModeFields();
    const p = Number(PW.ui.$('principalInput').value) || 0;
    const r = Number(PW.ui.$('rateInput').value) || 0;
    const start = PW.ui.$('startDateInput').value;
    const mode = PW.ui.$('interestModeInput').value || 'reducing';
    const schedule = (PW.ui.$('scheduleInput') && PW.ui.$('scheduleInput').value) || 'monthly';
    const currency = (PW.ui.$('currencyInput') && PW.ui.$('currencyInput').value) || 'INR';
    const tenure = Math.max(1, Math.round(Number(PW.ui.$('tenureMonthsInput')?.value) || 12));
    if (p > 0 && r >= 0) {
      const perCycle = mode === 'emi' ? C.calcMonthlyEMI(p, r, tenure) : C.mulPercent(p, r);
      PW.ui.$('previewMonthlyInt').textContent = C.formatMoneyCurrency(perCycle, currency) + (mode === 'emi' ? ' EMI' : '');
      if (start && C.parseLocalDate(start)) {
        const previewLoan = { id: '__preview__', friendName: 'Preview', principal: p, rate: r, startDate: start, interestMode: mode, schedule, currency, tenureMonths: tenure, penaltyType: 'none', penaltyValue: 0, graceDays: 0 };
        const pm = C.computeLoanMetrics(previewLoan, [], C.getTodayISO(), PW.state.settings.dueSoonDays);
        PW.ui.$('previewFirstDue').textContent = C.formatDisplayDate(C.advanceScheduleDate(start, 1, mode === 'emi' ? 'monthly' : schedule));
        PW.ui.$('previewAccrued').textContent = C.formatMoneyCurrency(pm.totalAccrued, currency);
      } else {
        PW.ui.$('previewFirstDue').textContent = '—';
        PW.ui.$('previewAccrued').textContent = C.formatMoneyCurrency(0, currency);
      }
    } else {
      PW.ui.$('previewMonthlyInt').textContent = C.formatMoneyCurrency(0, currency);
      PW.ui.$('previewFirstDue').textContent = '—';
      PW.ui.$('previewAccrued').textContent = C.formatMoneyCurrency(0, currency);
    }
  }

  function handleLoanSubmit(e) {
    e.preventDefault();
    PW.ui.clearErrors(['friendNameError', 'principalError', 'rateError', 'startDateError']);

    const id = PW.ui.$('loanIdInput').value.trim();
    const friendName = PW.ui.$('friendNameInput').value.trim();
    const phone = PW.ui.$('friendPhoneInput').value.trim();
    const email = PW.ui.$('friendEmailInput').value.trim();
    const principal = C.round2(Number(PW.ui.$('principalInput').value));
    const rate = C.round2(Number(PW.ui.$('rateInput').value));
    const startDate = PW.ui.$('startDateInput').value;
    const category = PW.ui.$('categoryInput').value || 'Personal';
    const rawMode = PW.ui.$('interestModeInput').value;
    const interestMode = C.INTEREST_MODES.includes(rawMode) ? rawMode : 'reducing';
    const rawSched = PW.ui.$('scheduleInput') ? PW.ui.$('scheduleInput').value : 'monthly';
    const schedule = C.SCHEDULES.includes(rawSched) ? rawSched : 'monthly';
    const currency = (PW.ui.$('currencyInput') && C.CURRENCIES[PW.ui.$('currencyInput').value]) ? PW.ui.$('currencyInput').value : 'INR';
    const tenureMonths = Math.min(360, Math.max(1, Math.round(Number(PW.ui.$('tenureMonthsInput')?.value) || 12)));
    const rawPenType = PW.ui.$('penaltyTypeInput') ? PW.ui.$('penaltyTypeInput').value : 'none';
    const penaltyType = ['none', 'fixed_per_day', 'pct_per_month'].includes(rawPenType) ? rawPenType : 'none';
    const penaltyValue = penaltyType === 'none' ? 0 : Math.max(0, C.round2(Number(PW.ui.$('penaltyValueInput')?.value) || 0));
    const graceDays = penaltyType === 'none' ? 0 : Math.min(60, Math.max(0, Math.round(Number(PW.ui.$('graceDaysInput')?.value) || 0)));
    const note = PW.ui.$('loanNoteInput').value.trim();
    const autoRemind = {
      enabled: PW.ui.$('autoRemindEnabledInput').checked,
      channel: PW.ui.$('autoRemindChannelInput').value || 'whatsapp',
      daysBefore: Math.min(14, Math.max(0, Math.round(Number(PW.ui.$('autoRemindDaysInput').value) || 0))),
      repeatDays: 3,
    };

    let ok = true;
    if (!friendName) { PW.ui.$('friendNameError').textContent = "Please enter your friend's name."; PW.ui.$('friendNameInput').classList.add('invalid'); ok = false; }
    if (!Number.isFinite(principal) || principal <= 0) { PW.ui.$('principalError').textContent = 'Enter a valid principal above 0.'; PW.ui.$('principalInput').classList.add('invalid'); ok = false; }
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) { PW.ui.$('rateError').textContent = 'Rate must be between 0% and 100%.'; PW.ui.$('rateInput').classList.add('invalid'); ok = false; }
    if (!startDate || !C.parseLocalDate(startDate)) { PW.ui.$('startDateError').textContent = 'Choose a valid start date.'; PW.ui.$('startDateInput').classList.add('invalid'); ok = false; }
    if (!ok) return;

    const commitLoan = () => {
      const now = new Date().toISOString();
      if (id) {
        const idx = PW.state.data.loans.findIndex((l) => l.id === id);
        if (idx !== -1) {
          const prev = PW.state.data.loans[idx];
          const prevRepeat = (prev.autoRemind && prev.autoRemind.repeatDays) || 3;
          autoRemind.repeatDays = prevRepeat;
          const version = (Number(prev.version) || 1) + 1;
          PW.state.data.loans[idx] = { ...prev, friendName, phone, email, principal, rate, startDate, category, interestMode, schedule, currency, tenureMonths, penaltyType, penaltyValue, graceDays, note, autoRemind, version, updatedAt: now };
          PW.state.logAudit('loan_updated', 'loan', id, `Updated loan for ${friendName} (${PW.ui.modeLabel(interestMode)}, ${rate}%)`);
          PW.state.persistData();
          PW.state.syncPortalSnapshotForLoan(id);
          PW.ui.closeModal(PW.ui.$('loanModal'));
          PW.app.render();
          PW.ui.showToast(`Updated loan for ${friendName}.`, 'success');
        }
      } else {
        const newId = C.uid('loan');
        PW.state.data.loans.unshift({ id: newId, friendName, phone, email, principal, rate, startDate, category, interestMode, schedule, currency, tenureMonths, penaltyType, penaltyValue, graceDays, note, autoRemind, version: 1, createdAt: now, updatedAt: now });
        PW.state.logAudit('loan_created', 'loan', newId, `Created ${C.formatMoneyCurrency(principal, currency)} loan for ${friendName} (${PW.ui.modeLabel(interestMode)})`);
        PW.state.persistData();
        PW.ui.closeModal(PW.ui.$('loanModal'));
        PW.app.render();
        PW.ui.showToast(`Added ${C.formatMoneyCurrency(principal, currency)} loan for ${friendName}.`, 'success');
      }
    };

    // Confirm 0% interest rate or far-future start date (> 30 days ahead)
    const warnings = C.checkLoanWarnings(rate, startDate, C.getTodayISO(), 30);
    if (warnings.length > 0) {
      PW.ui.openConfirm({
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
    const loan = PW.state.data.loans.find((l) => l.id === loanId);
    if (!loan) return;

    // Exclude current payment when editing so remainingPrincipal & pendingInterest compute accurately
    const paymentsForCalc = editPayment ? PW.state.data.payments.filter((p) => p.id !== editPayment.id) : PW.state.data.payments;
    const m = C.computeLoanMetrics(loan, paymentsForCalc, C.getTodayISO(), PW.state.settings.dueSoonDays);

    PW.ui.clearErrors(['paymentAmountError', 'paymentDateError']);
    PW.ui.$('paymentLoanIdInput').value = loan.id;
    PW.ui.$('paymentEditIdInput').value = editPayment ? editPayment.id : '';
    PW.ui.$('paymentModalTitle').textContent = editPayment ? 'Edit Payment' : 'Record Payment';
    PW.ui.$('paymentModalSubtitle').textContent = `${loan.friendName} · ${loan.rate}%/mo`;
    PW.ui.$('snapPrincipal').textContent = PW.ui.fmtLoanMoney(m.remainingPrincipal, loan);
    PW.ui.$('snapMonthly').textContent = PW.ui.fmtLoanMoney(loan.interestMode === 'emi' ? m.emiAmount : m.monthlyInterest, loan);
    PW.ui.$('snapPending').textContent = PW.ui.fmtLoanMoney(m.pendingInterest, loan);
    PW.ui.$('snapPending').classList.toggle('text-danger', m.pendingInterest > EPS);
    if (PW.ui.$('snapPenalty')) {
      PW.ui.$('snapPenalty').textContent = PW.ui.fmtLoanMoney(m.pendingPenalty || 0, loan);
      PW.ui.$('snapPenalty').classList.toggle('text-danger', (m.pendingPenalty || 0) > EPS);
    }

    PW.ui.$('paymentDateInput').value = editPayment ? editPayment.date : C.getTodayISO();
    PW.ui.$('paymentMethodInput').value = editPayment ? editPayment.method || 'UPI' : PW.state.settings.defaultPaymentMethod;
    PW.ui.$('paymentRefInput').value = editPayment ? editPayment.refId || '' : '';
    PW.ui.$('paymentNoteInput').value = editPayment ? editPayment.note || '' : '';
    setPaymentProofPreview(editPayment ? (editPayment.proofUrl || '') : '');
    if (PW.ui.$('paymentProofInput')) PW.ui.$('paymentProofInput').value = '';
    PW.ui.$('alsoSettleInterestCheck').checked = false;
    PW.ui.$('payTypePrincipal').disabled = m.remainingPrincipal <= EPS;

    const initialType = editPayment ? editPayment.type : 'interest';
    setPaymentType(initialType, m, !editPayment);
    if (editPayment) PW.ui.$('paymentAmountInput').value = String(editPayment.amount);

    updatePaymentEffect();
    PW.ui.openModal(PW.ui.$('paymentModal'));
    setTimeout(() => PW.ui.$('paymentAmountInput').focus(), 60);
  }

  function setPaymentType(type, metricsOverride, prefill) {
    const loan = PW.state.data.loans.find((l) => l.id === PW.ui.$('paymentLoanIdInput').value);
    if (!loan) return;
    const editId = PW.ui.$('paymentEditIdInput').value;
    const calcPayments = editId ? PW.state.data.payments.filter((p) => p.id !== editId) : PW.state.data.payments;
    const m = metricsOverride || C.computeLoanMetrics(loan, calcPayments, C.getTodayISO(), PW.state.settings.dueSoonDays);

    if (type === 'principal' && m.remainingPrincipal <= EPS) type = 'interest';
    PW.state.ui.paymentType = type;

    PW.ui.$('payTypeInterest').classList.toggle('active', type === 'interest');
    PW.ui.$('payTypePrincipal').classList.toggle('active', type === 'principal');
    if (PW.ui.$('payTypePenalty')) PW.ui.$('payTypePenalty').classList.toggle('active', type === 'penalty');

    const chips = [];
    if (type === 'interest') {
      if (m.monthlyInterest > EPS) chips.push({ label: `1 Cycle (${PW.ui.fmtLoanMoney(m.monthlyInterest, loan)})`, value: m.monthlyInterest });
      if (m.pendingInterest > EPS && Math.abs(m.pendingInterest - m.monthlyInterest) > 0.01) {
        chips.push({ label: `All Pending (${PW.ui.fmtLoanMoney(m.pendingInterest, loan)})`, value: m.pendingInterest });
      }
      if (prefill) {
        const def = m.pendingInterest > EPS ? m.pendingInterest : m.monthlyInterest;
        PW.ui.$('paymentAmountInput').value = def > EPS ? String(C.round2(def)) : '';
      }
      PW.ui.$('paymentSubmitBtn').textContent = editId ? 'Update Payment' : 'Save Interest Payment';
    } else if (type === 'penalty') {
      if (m.pendingPenalty > EPS) chips.push({ label: `Pending Penalty (${PW.ui.fmtLoanMoney(m.pendingPenalty, loan)})`, value: m.pendingPenalty });
      if (prefill) PW.ui.$('paymentAmountInput').value = m.pendingPenalty > EPS ? String(C.round2(m.pendingPenalty)) : '';
      PW.ui.$('paymentSubmitBtn').textContent = editId ? 'Update Payment' : 'Save Penalty Payment';
    } else {
      const rem = m.remainingPrincipal;
      if (rem >= 100) {
        chips.push({ label: `25% (${PW.ui.fmtLoanMoney(C.round2(rem * 0.25), loan)})`, value: C.round2(rem * 0.25) });
        chips.push({ label: `50% (${PW.ui.fmtLoanMoney(C.round2(rem * 0.5), loan)})`, value: C.round2(rem * 0.5) });
      }
      chips.push({ label: `Full Principal (${PW.ui.fmtLoanMoney(rem, loan)})`, value: rem });
      if (m.payoffAmount > rem + EPS) {
        chips.push({ label: `Early Payoff (${PW.ui.fmtLoanMoney(m.payoffAmount, loan)})`, value: rem });
      }
      if (prefill) PW.ui.$('paymentAmountInput').value = '';
      PW.ui.$('paymentSubmitBtn').textContent = editId ? 'Update Payment' : 'Save Principal Repayment';
    }

    PW.ui.$('quickAmountsRow').innerHTML = chips
      .map((c) => `<button type="button" class="quick-chip" data-quick-amount="${c.value}">${C.escapeHtml(c.label)}</button>`)
      .join('');

    updatePaymentEffect();
  }

  function updatePaymentEffect() {
    const loan = PW.state.data.loans.find((l) => l.id === PW.ui.$('paymentLoanIdInput').value);
    if (!loan) return;
    const editId = PW.ui.$('paymentEditIdInput').value;
    const calcPayments = editId ? PW.state.data.payments.filter((p) => p.id !== editId) : PW.state.data.payments;
    const m = C.computeLoanMetrics(loan, calcPayments, C.getTodayISO(), PW.state.settings.dueSoonDays);
    const amount = C.round2(Number(PW.ui.$('paymentAmountInput').value) || 0);

    if (PW.state.ui.paymentType === 'principal') {
      const isFull = !editId && amount > 0 && Math.abs(amount - m.remainingPrincipal) <= EPS;
      if (isFull && m.pendingInterest > EPS) {
        PW.ui.$('settleInterestOption').classList.remove('hidden');
        PW.ui.$('alsoSettleInterestText').textContent = `Also settle pending interest (${C.formatINR(m.pendingInterest)}) and close this loan`;
      } else {
        PW.ui.$('settleInterestOption').classList.add('hidden');
        PW.ui.$('alsoSettleInterestCheck').checked = false;
      }

      if (amount <= 0) {
        PW.ui.$('paymentEffectText').textContent = `Remaining principal is ${C.formatINR(m.remainingPrincipal)}. Enter a partial or full amount.`;
      } else if (amount > m.remainingPrincipal + EPS) {
        PW.ui.$('paymentEffectText').textContent = `Amount exceeds remaining principal of ${C.formatINR(m.remainingPrincipal)}.`;
      } else {
        const nextP = C.round2(Math.max(0, m.remainingPrincipal - amount));
        const nextInt = loan.interestMode === 'flat' ? (nextP > EPS ? m.originalMonthlyInterest : 0) : C.round2(nextP * (loan.rate / 100));
        PW.ui.$('paymentEffectText').textContent =
          nextP <= EPS
            ? m.pendingInterest > EPS && !PW.ui.$('alsoSettleInterestCheck').checked
              ? `Principal cleared! ${C.formatINR(m.pendingInterest)} interest will remain pending.`
              : 'This loan will be marked as Settled with ₹0 balance.'
            : `New balance: ${C.formatINR(nextP)} · Next monthly interest: ${C.formatINR(nextInt)}/mo.`;
      }
    } else if (PW.state.ui.paymentType === 'penalty') {
      PW.ui.$('settleInterestOption').classList.add('hidden');
      PW.ui.$('alsoSettleInterestCheck').checked = false;
      PW.ui.$('paymentEffectText').textContent = amount <= 0
        ? (m.pendingPenalty > EPS ? `${PW.ui.fmtLoanMoney(m.pendingPenalty, loan)} late penalty currently pending.` : 'Record a manual late penalty payment.')
        : `Records ${PW.ui.fmtLoanMoney(amount, loan)} penalty payment (tracked separately from interest & principal).`;
    } else {
      PW.ui.$('settleInterestOption').classList.add('hidden');
      PW.ui.$('alsoSettleInterestCheck').checked = false;
      if (amount <= 0) {
        PW.ui.$('paymentEffectText').textContent = m.pendingInterest > EPS ? `${C.formatINR(m.pendingInterest)} interest currently pending.` : 'Counts as advance interest toward upcoming cycles.';
      } else if (m.pendingInterest > EPS) {
        const diff = C.round2(m.pendingInterest - amount);
        PW.ui.$('paymentEffectText').textContent =
          diff > EPS
            ? `Pending interest drops to ${C.formatINR(diff)}.`
            : Math.abs(diff) <= EPS
              ? 'Pending interest cleared! Next due date advances.'
              : `Pending interest cleared + ${C.formatINR(Math.abs(diff))} advance credit.`;
      } else {
        PW.ui.$('paymentEffectText').textContent = `Advance interest credit: ${C.formatINR(amount)}.`;
      }
    }
  }

  function handlePaymentSubmit(e) {
    e.preventDefault();
    PW.ui.clearErrors(['paymentAmountError', 'paymentDateError']);

    const loanId = PW.ui.$('paymentLoanIdInput').value;
    const editId = PW.ui.$('paymentEditIdInput').value;
    const loan = PW.state.data.loans.find((l) => l.id === loanId);
    if (!loan) return;

    const calcPayments = editId ? PW.state.data.payments.filter((p) => p.id !== editId) : PW.state.data.payments;
    const m = C.computeLoanMetrics(loan, calcPayments, C.getTodayISO(), PW.state.settings.dueSoonDays);

    const amount = C.round2(Number(PW.ui.$('paymentAmountInput').value));
    const date = PW.ui.$('paymentDateInput').value;
    const method = PW.ui.$('paymentMethodInput').value || 'UPI';
    const refId = PW.ui.$('paymentRefInput').value.trim();
    const note = PW.ui.$('paymentNoteInput').value.trim();

    let ok = true;
    if (!Number.isFinite(amount) || amount <= 0) { PW.ui.$('paymentAmountError').textContent = 'Enter a valid amount above ₹0.'; PW.ui.$('paymentAmountInput').classList.add('invalid'); ok = false; }
    else if (PW.state.ui.paymentType === 'principal' && amount > m.remainingPrincipal + EPS) {
      PW.ui.$('paymentAmountError').textContent = `Cannot exceed remaining principal (${C.formatINR(m.remainingPrincipal)}).`;
      PW.ui.$('paymentAmountInput').classList.add('invalid');
      ok = false;
    }
    if (!date || !C.parseLocalDate(date)) { PW.ui.$('paymentDateError').textContent = 'Select a valid payment date.'; PW.ui.$('paymentDateInput').classList.add('invalid'); ok = false; }
    if (!ok) return;

    const finalAmount = PW.state.ui.paymentType === 'principal' && Math.abs(amount - m.remainingPrincipal) <= EPS ? m.remainingPrincipal : amount;

    const commitPayment = () => {
      const now = new Date().toISOString();
      if (editId) {
        const idx = PW.state.data.payments.findIndex((p) => p.id === editId);
        if (idx !== -1) {
          const prev = PW.state.data.payments[idx];
          const version = (Number(prev.version) || 1) + 1;
          PW.state.data.payments[idx] = { ...prev, type: PW.state.ui.paymentType, amount: finalAmount, date, method, refId, note, proofUrl: getPaymentProofUrl(), version, updatedAt: now };
          PW.state.logAudit('payment_updated', 'payment', editId, `Edited ${PW.state.ui.paymentType} payment for ${loan.friendName}: ${PW.ui.fmtLoanMoney(prev.amount, loan)} → ${PW.ui.fmtLoanMoney(finalAmount, loan)}`, { before: { type: prev.type, amount: prev.amount, date: prev.date }, after: { type: PW.state.ui.paymentType, amount: finalAmount, date } });
          PW.state.persistData();
          PW.state.syncPortalSnapshotForLoan(loanId);
          PW.ui.closeModal(PW.ui.$('paymentModal'));
          PW.app.render();
          if (PW.state.ui.detailsLoanId === loanId && !PW.ui.$('detailsModal').classList.contains('hidden')) renderDetailsModal(loanId);
          PW.ui.showToast('Payment updated & logged in audit trail.', 'success');
        }
        return;
      }

      const newPayId = C.uid('pay');
      PW.state.data.payments.push({ id: newPayId, loanId, type: PW.state.ui.paymentType, amount: finalAmount, date, method, refId, note, proofUrl: getPaymentProofUrl(), reversed: false, version: 1, createdAt: now, updatedAt: now });
      PW.state.logAudit('payment_recorded', 'payment', newPayId, `Recorded ${PW.ui.fmtLoanMoney(finalAmount, loan)} ${PW.state.ui.paymentType} payment for ${loan.friendName}`);

      const settleInt = PW.state.ui.paymentType === 'principal' && PW.ui.$('alsoSettleInterestCheck').checked && m.pendingInterest > EPS;
      if (settleInt) {
        const intId = C.uid('pay');
        PW.state.data.payments.push({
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
        PW.state.logAudit('payment_recorded', 'payment', intId, `Settled final interest ${PW.ui.fmtLoanMoney(m.pendingInterest, loan)} for ${loan.friendName}`);
      }

      PW.state.persistData();
      PW.state.syncPortalSnapshotForLoan(loanId);
      PW.ui.closeModal(PW.ui.$('paymentModal'));
      PW.app.render();
      if (PW.state.ui.detailsLoanId === loanId && !PW.ui.$('detailsModal').classList.contains('hidden')) renderDetailsModal(loanId);
      PW.ui.showToast(settleInt ? `Settled ${loan.friendName}'s loan completely!` : `Recorded ${PW.ui.fmtLoanMoney(finalAmount, loan)} ${PW.state.ui.paymentType} payment.`, 'success');
    };

    // Chain duplicate-payment and overpayment confirmation checks cleanly
    const dupes = C.findDuplicatePayments(PW.state.data.payments, { loanId, type: PW.state.ui.paymentType, amount: finalAmount, date }, editId || null);
    const overpay = C.checkOverpayment(PW.state.ui.paymentType, finalAmount, m);

    const runDuplicateOrCommit = () => {
      if (dupes.length > 0) {
        PW.ui.openConfirm({
          title: 'Possible duplicate payment',
          message: `A ${PW.state.ui.paymentType} payment of ${PW.ui.fmtLoanMoney(finalAmount, loan)} on ${C.formatDisplayDate(date)} already exists for ${loan.friendName}. Save anyway?`,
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
        msg = `No interest is currently due for ${loan.friendName}. Record ${PW.ui.fmtLoanMoney(finalAmount, loan)} as advance interest anyway?`;
      } else if (overpay.kind === 'interest-high') {
        msg = `${PW.ui.fmtLoanMoney(finalAmount, loan)} is ${overpay.ratio}× the current due/periodic interest (${PW.ui.fmtLoanMoney(overpay.expected, loan)}) for ${loan.friendName}. Record this large overpayment anyway?`;
      } else if (overpay.kind === 'penalty-no-due') {
        msg = `No late penalty is currently pending for ${loan.friendName}. Record ${PW.ui.fmtLoanMoney(finalAmount, loan)} penalty payment anyway?`;
      } else {
        msg = `${PW.ui.fmtLoanMoney(finalAmount, loan)} is ${overpay.ratio}× the pending penalty (${PW.ui.fmtLoanMoney(overpay.expected, loan)}) for ${loan.friendName}. Record anyway?`;
      }
      PW.ui.openConfirm({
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
    PW.state.ui.detailsLoanId = loanId;
    renderDetailsModal(loanId);
    PW.ui.openModal(PW.ui.$('detailsModal'));
  }

  function renderDetailsModal(loanId) {
    const loan = PW.state.data.loans.find((l) => l.id === loanId);
    if (!loan) return;
    const m = C.computeLoanMetrics(loan, PW.state.data.payments, C.getTodayISO(), PW.state.settings.dueSoonDays);
    const pal = C.getAvatarPalette(loan.friendName);

    PW.ui.$('detailsAvatar').textContent = C.getInitials(loan.friendName);
    PW.ui.$('detailsAvatar').style.background = pal.bg;
    PW.ui.$('detailsAvatar').style.color = pal.fg;
    PW.ui.$('detailsModalTitle').textContent = loan.friendName;
    PW.ui.$('detailsMeta').textContent = `${loan.category || 'Personal'} · Started ${C.formatDisplayDate(loan.startDate)} · ${loan.rate}%/mo (${PW.ui.modeLabel(loan.interestMode)}, ${loan.schedule || 'monthly'})${loan.phone ? ` · ${loan.phone}` : ''}`;

    PW.ui.$('detailsRecordBtn').classList.toggle('hidden', m.isSettled);
    PW.ui.$('detailsRemindBtn').classList.toggle('hidden', m.isSettled);

    const elapsedHtml = m.accruedCycles.slice(-5).reverse().map((c) => {
      const cls = c.paid ? 'cycle-paid' : c.partial ? 'cycle-partial' : 'cycle-unpaid';
      const label = c.paid ? 'Paid' : c.partial ? `Partial (${PW.ui.fmtLoanMoney(c.balance, loan)} left)` : 'Unpaid';
      return `<div class="cycle-row"><span>Cycle ${c.cycle} · ${C.formatDisplayDate(c.dueDate)}</span><span class="tabular"><strong>${PW.ui.fmtLoanMoney(c.interest, loan)}</strong> <span class="cycle-tag ${cls}">${label}</span></span></div>`;
    }).join('');

    const upcomingHtml = m.upcomingCycles.map((c) => `
      <div class="cycle-row"><span>Cycle ${c.cycle} · ${C.formatDisplayDate(c.dueDate)}</span><span class="tabular"><strong>${PW.ui.fmtLoanMoney(c.interest, loan)}</strong> <span class="cycle-tag ${c.prepaid ? 'cycle-paid' : 'cycle-upcoming'}">${c.prepaid ? 'Prepaid' : 'Upcoming'}</span></span></div>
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
                  <span class="ml-amount tabular ${isInt && !p.reversed ? 'text-emerald' : ''}">${PW.ui.fmtLoanMoney(p.amount, loan)}</span>
                  <div class="ml-actions">
                    <button type="button" class="icon-action" data-action="receipt" data-id="${C.escapeHtml(p.id)}" aria-label="Receipt">${PW.ui.ICON.receipt}</button>
                    ${!p.reversed ? `<button type="button" class="icon-action" data-action="edit-payment" data-id="${C.escapeHtml(p.id)}" aria-label="Edit">${PW.ui.ICON.edit}</button>` : ''}
                    ${!p.reversed ? `<button type="button" class="icon-action" data-action="reverse-payment" data-id="${C.escapeHtml(p.id)}" title="Reverse payment" aria-label="Reverse">${PW.ui.ICON.reverse}</button>` : ''}
                    <button type="button" class="icon-action danger" data-action="delete-payment" data-id="${C.escapeHtml(p.id)}" aria-label="Delete">${PW.ui.ICON.trash}</button>
                  </div>
                </div>
              </div>
            `;
          }).join('');

    PW.ui.$('detailsBody').innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <span class="status-badge ${m.badgeClass}">${C.escapeHtml(m.badgeText)}</span>
        <span class="text-muted" style="font-size:0.82rem;">${m.isSettled ? 'Loan fully settled' : (!m.nextDueDate ? C.escapeHtml(m.badgeText) : `Next due: <strong>${C.formatDisplayDate(m.nextDueDate)}</strong>`)}</span>
      </div>
      <div class="details-grid">
        <div class="detail-tile"><span>Remaining Principal</span><strong class="tabular">${PW.ui.fmtLoanMoney(m.remainingPrincipal, loan)}</strong></div>
        <div class="detail-tile"><span>${loan.interestMode === 'emi' ? 'Monthly EMI' : 'Period Interest'}</span><strong class="tabular">${PW.ui.fmtLoanMoney(loan.interestMode === 'emi' ? m.emiAmount : m.monthlyInterest, loan)}</strong></div>
        <div class="detail-tile"><span>Pending Interest</span><strong class="tabular ${m.pendingInterest > EPS ? 'text-danger' : ''}">${PW.ui.fmtLoanMoney(m.pendingInterest, loan)}</strong></div>
        <div class="detail-tile"><span>Early Closure Payoff</span><strong class="tabular text-emerald">${PW.ui.fmtLoanMoney(m.payoffAmount, loan)}</strong></div>
      </div>
      ${m.pendingPenalty > EPS ? `<div class="details-note-box" style="border-color:var(--warning-border);background:var(--warning-bg);color:var(--warning);"><strong>Late Penalty Pending:</strong> ${PW.ui.fmtLoanMoney(m.pendingPenalty, loan)} (${loan.graceDays || 0}d grace)</div>` : ''}
      ${loan.note ? `<div class="details-note-box"><strong>Note:</strong> ${C.escapeHtml(loan.note)}</div>` : ''}
      ${elapsedHtml || upcomingHtml ? `<div><div class="details-section-title">Interest Cycle Schedule</div>${elapsedHtml}${upcomingHtml}</div>` : ''}
      <div><div class="details-section-title">Payment History (${paymentsSorted.length})</div><div class="details-history-list">${histHtml}</div></div>
    `;
  }

  // Reminder Composer Modal
  function openReminderModal(loanId) {
    const loan = PW.state.data.loans.find((l) => l.id === loanId);
    if (!loan) return;
    PW.state.ui.reminderLoanId = loanId;
    PW.state.ui.reminderTone = PW.state.settings.reminderTone || 'friendly';
    PW.ui.$('reminderTitle').textContent = `Remind ${loan.friendName}`;
    PW.ui.$('reminderSubtitle').textContent = loan.phone ? `Phone: ${loan.phone}` : 'Add a phone number in Edit Loan for direct WhatsApp/SMS';
    updateReminderMessage();
    PW.ui.openModal(PW.ui.$('reminderModal'));
  }

  function updateReminderMessage() {
    const loan = PW.state.data.loans.find((l) => l.id === PW.state.ui.reminderLoanId);
    if (!loan) return;
    const m = C.computeLoanMetrics(loan, PW.state.data.payments, C.getTodayISO(), PW.state.settings.dueSoonDays);
    document.querySelectorAll('[data-rem-tone]').forEach((b) => b.classList.toggle('active', b.dataset.remTone === PW.state.ui.reminderTone));

    const msg = C.buildReminderMessage(m, PW.state.settings, PW.state.ui.reminderTone);
    PW.ui.$('reminderMessageInput').value = msg;
    syncReminderLinks();

    const hint = !PW.state.settings.upiId
      ? 'Tip: Add your UPI ID in Settings → Profile to auto-include it in every reminder.'
      : '';
    PW.ui.$('reminderPhoneHint').textContent = hint;
  }

  function syncReminderLinks() {
    const loan = PW.state.data.loans.find((l) => l.id === PW.state.ui.reminderLoanId);
    const rawMsg = PW.ui.$('reminderMessageInput').value;
    const msg = encodeURIComponent(rawMsg);
    const normPhone = loan ? C.normalizePhoneForLink(loan.phone) : '';
    const m = loan ? C.computeLoanMetrics(loan, PW.state.data.payments, C.getTodayISO(), PW.state.settings.dueSoonDays) : null;
    PW.ui.$('remWhatsAppLink').href = normPhone ? `https://wa.me/${normPhone}?text=${msg}` : `https://wa.me/?text=${msg}`;
    PW.ui.$('remSmsLink').href = normPhone ? `sms:${normPhone}?body=${msg}` : `sms:?body=${msg}`;
    PW.ui.$('remEmailLink').href = C.buildEmailLink(loan ? loan.email : '', m ? C.buildReminderEmailSubject(m) : 'Payment Reminder', rawMsg);
    const upiBtn = PW.ui.$('remUpiLink');
    if (upiBtn) {
      const dueAmt = m ? (m.pendingInterest > EPS ? C.addMoney(m.pendingInterest, m.pendingPenalty || 0) : m.monthlyInterest) : 0;
      const upiUrl = C.buildUpiLink(PW.state.settings.upiId, PW.state.settings.lenderName || 'PennyWise', dueAmt, loan ? `Payment - ${loan.friendName}` : 'Loan payment');
      if (upiUrl) {
        upiBtn.href = upiUrl;
        upiBtn.classList.remove('hidden');
      } else {
        upiBtn.classList.add('hidden');
      }
    }
  }

  let currentProofUrl = '';

  function getPaymentProofUrl() {
    return C.sanitizeProofUrl(currentProofUrl);
  }

  function setPaymentProofPreview(url) {
    currentProofUrl = C.sanitizeProofUrl(url);
    const wrap = PW.ui.$('paymentProofPreviewWrap');
    const img = PW.ui.$('paymentProofPreviewImg');
    const hint = PW.ui.$('paymentProofHint');
    const remBtn = PW.ui.$('removePaymentProofBtn');
    if (currentProofUrl) {
      if (img) img.src = currentProofUrl;
      if (wrap) wrap.classList.remove('hidden');
      if (remBtn) remBtn.classList.remove('hidden');
      if (hint) hint.textContent = 'Screenshot attached (saved with payment)';
    } else {
      if (img) img.removeAttribute('src');
      if (wrap) wrap.classList.add('hidden');
      if (remBtn) remBtn.classList.add('hidden');
      if (hint) hint.textContent = 'No screenshot attached (auto-compressed)';
    }
  }

  async function handlePaymentProofFile(file) {
    if (!file) return;
    const hint = PW.ui.$('paymentProofHint');
    if (hint) hint.textContent = 'Compressing screenshot…';
    try {
      const compressed = await C.compressImageDataUrl(file, 900, 0.72);
      setPaymentProofPreview(compressed);
      PW.ui.showToast('Screenshot attached!', 'success');
    } catch (err) {
      setPaymentProofPreview('');
      PW.ui.showToast(err.message || 'Could not attach image.', 'error');
    }
  }

  // Receipt Modal
  function openReceiptModal(paymentId) {
    const payment = PW.state.data.payments.find((p) => p.id === paymentId);
    if (!payment) return;
    const loan = PW.state.data.loans.find((l) => l.id === payment.loanId);
    if (!loan) return;
    const m = C.computeLoanMetrics(loan, PW.state.data.payments, C.getTodayISO(), PW.state.settings.dueSoonDays);
    const text = C.buildReceiptText(payment, m, PW.state.settings);

    PW.ui.$('receiptBody').innerHTML = `
      <div class="receipt-card">
        <div class="receipt-head">
          <div class="text-muted" style="font-size:0.72rem;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;">${C.escapeHtml(PW.state.settings.lenderName || 'PennyWise Ledger')}</div>
          <div class="receipt-amount tabular">${PW.ui.fmtLoanMoney(payment.amount, loan)}</div>
          <div style="font-size:0.8rem;color:var(--text-secondary);">${payment.type === 'principal' ? 'Principal Repayment' : payment.type === 'penalty' ? 'Late Penalty Payment' : 'Interest Payment'}${payment.reversed ? ' · REVERSED' : ''} · ${C.formatDisplayDate(payment.date)}</div>
        </div>
        <div class="receipt-row"><span>Received From</span><strong>${C.escapeHtml(loan.friendName)}</strong></div>
        <div class="receipt-row"><span>Method</span><strong>${C.escapeHtml(payment.method || 'UPI')}</strong></div>
        ${payment.refId ? `<div class="receipt-row"><span>Reference / UTR</span><strong class="tabular">${C.escapeHtml(payment.refId)}</strong></div>` : ''}
        ${payment.note ? `<div class="receipt-row"><span>Note</span><strong>${C.escapeHtml(payment.note)}</strong></div>` : ''}
        <div class="receipt-row"><span>Remaining Principal</span><strong class="tabular">${C.formatINR(m.remainingPrincipal)}</strong></div>
        <div class="receipt-row"><span>Pending Interest</span><strong class="tabular">${C.formatINR(m.pendingInterest)}</strong></div>
        <div class="receipt-row"><span>Receipt ID</span><strong class="tabular" style="font-size:0.74rem;">${C.escapeHtml(payment.id)}</strong></div>
        ${C.sanitizeProofUrl(payment.proofUrl) ? `<div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--border-strong);"><div class="text-muted" style="font-size:0.72rem;font-weight:700;margin-bottom:6px;">ATTACHED PROOF</div><img src="${C.escapeHtml(C.sanitizeProofUrl(payment.proofUrl))}" class="proof-preview-img" alt="Payment proof screenshot" /></div>` : ''}
      </div>
    `;

    PW.ui.$('receiptCopyBtn').onclick = async () => {
      const ok = await C.copyText(text);
      PW.ui.showToast(ok ? 'Receipt copied to clipboard.' : 'Could not copy receipt.', ok ? 'success' : 'error');
    };
    const phone = C.normalizePhoneForLink(loan.phone);
    PW.ui.$('receiptShareBtn').href = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;

    PW.ui.openModal(PW.ui.$('receiptModal'));
  }

  function reversePayment(paymentId) {
    const p = PW.state.data.payments.find((x) => x.id === paymentId);
    if (!p || p.reversed) return;
    const loan = PW.state.data.loans.find((l) => l.id === p.loanId);
    const name = loan ? loan.friendName : 'this loan';
    PW.ui.openConfirm({
      title: 'Reverse payment?',
      message: `Mark ${PW.ui.fmtLoanMoney(p.amount, loan)} (${p.type}) for ${name} as Reversed? It stays visible for audit history and is excluded from all totals & balances.`,
      label: 'Reverse Payment',
      onConfirm: () => {
        const idx = PW.state.data.payments.findIndex((x) => x.id === paymentId);
        if (idx === -1) return;
        const now = new Date().toISOString();
        const prev = PW.state.data.payments[idx];
        PW.state.data.payments[idx] = { ...prev, reversed: true, reversedAt: now, reversalReason: 'Reversed by lender', version: (Number(prev.version) || 1) + 1, updatedAt: now };
        PW.state.logAudit('payment_reversed', 'payment', paymentId, `Reversed ${PW.ui.fmtLoanMoney(prev.amount, loan)} ${prev.type} payment for ${name}`);
        PW.state.persistData();
        PW.state.syncPortalSnapshotForLoan(prev.loanId);
        PW.app.render();
        if (PW.state.ui.detailsLoanId && !PW.ui.$('detailsModal').classList.contains('hidden')) renderDetailsModal(PW.state.ui.detailsLoanId);
        PW.ui.showToast('Payment reversed & balances recalculated.', 'success');
      },
    });
  }

  function deletePayment(paymentId) {
    const p = PW.state.data.payments.find((x) => x.id === paymentId);
    if (!p) return;
    const loan = PW.state.data.loans.find((l) => l.id === p.loanId);
    const name = loan?.friendName || 'this loan';
    PW.ui.openConfirm({
      title: 'Move payment to Recycle Bin?',
      message: `Move ${PW.ui.fmtLoanMoney(p.amount, loan)} (${p.type}) for ${name} on ${C.formatDisplayDate(p.date)} to the Recycle Bin? You can restore it anytime.`,
      label: 'Move to Trash',
      onConfirm: () => {
        PW.state.ensureV5Containers();
        PW.state.data.trash.payments.unshift({ ...p, deletedAt: new Date().toISOString(), loanName: name });
        PW.state.data.payments = PW.state.data.payments.filter((x) => x.id !== paymentId);
        PW.state.logAudit('payment_trashed', 'payment', paymentId, `Moved ${PW.ui.fmtLoanMoney(p.amount, loan)} ${p.type} payment (${name}) to Recycle Bin`);
        PW.state.persistData({ type: 'payment', id: paymentId });
        PW.state.syncPortalSnapshotForLoan(p.loanId);
        PW.app.render();
        if (PW.state.ui.detailsLoanId && !PW.ui.$('detailsModal').classList.contains('hidden')) renderDetailsModal(PW.state.ui.detailsLoanId);
        PW.ui.showToast('Payment moved to Recycle Bin.');
      },
    });
  }

  function deleteLoan(loanId) {
    const loan = PW.state.data.loans.find((l) => l.id === loanId);
    if (!loan) return;
    const linkedPayments = PW.state.data.payments.filter((p) => p.loanId === loanId);
    const count = linkedPayments.length;
    PW.ui.openConfirm({
      title: `Move ${loan.friendName}'s loan to Recycle Bin?`,
      message: count > 0 ? `Moves the loan and its ${count} payment records to the Recycle Bin so you can restore them if needed.` : `Moves ${loan.friendName}'s loan to the Recycle Bin.`,
      label: 'Move to Trash',
      onConfirm: () => {
        PW.state.ensureV5Containers();
        const removedPayIds = linkedPayments.map((p) => p.id);
        PW.state.data.trash.loans.unshift({ ...loan, deletedAt: new Date().toISOString(), deletedPayments: linkedPayments });
        PW.state.data.loans = PW.state.data.loans.filter((l) => l.id !== loanId);
        PW.state.data.payments = PW.state.data.payments.filter((p) => p.loanId !== loanId);
        PW.state.data.reminders = (PW.state.data.reminders || []).filter((r) => r.loanId !== loanId);
        PW.state.logAudit('loan_trashed', 'loan', loanId, `Moved ${loan.friendName}'s loan (${count} payments) to Recycle Bin`);
        removedPayIds.forEach((pid) => { if (SYNC) SYNC.markDirty({ type: 'payment', id: pid }, C.getActiveUserId()); });
        PW.state.persistData({ type: 'loan', id: loanId });
        PW.ui.closeModal(PW.ui.$('detailsModal'));
        PW.app.render();
        PW.ui.showToast(`Moved ${loan.friendName}'s loan to Recycle Bin.`);
      },
    });
  }

  // --- Trash / Recycle Bin Modal ---
  function openTrashModal(tab) {
    if (tab) PW.state.ui.trashTab = tab;
    renderTrashModal();
    PW.ui.openModal(PW.ui.$('trashModal'));
  }

  function renderTrashModal() {
    PW.state.ensureV5Containers();
    PW.ui.$('trashLoansCount').textContent = PW.state.data.trash.loans.length;
    PW.ui.$('trashPaymentsCount').textContent = PW.state.data.trash.payments.length;
    PW.ui.$('trashTabLoans').classList.toggle('active', PW.state.ui.trashTab === 'loans');
    PW.ui.$('trashTabPayments').classList.toggle('active', PW.state.ui.trashTab === 'payments');
    PW.ui.$('emptyTrashBtn').classList.toggle('hidden', PW.state.getTrashTotalCount() === 0);

    const body = PW.ui.$('trashListBody');
    if (PW.state.ui.trashTab === 'loans') {
      if (PW.state.data.trash.loans.length === 0) {
        body.innerHTML = '<div class="feed-empty">No deleted loans in the Recycle Bin.</div>';
        return;
      }
      body.innerHTML = PW.state.data.trash.loans.map((l) => `
        <div class="v5-item-card">
          <div class="v5-item-meta">
            <strong>${C.escapeHtml(l.friendName)} · ${PW.ui.fmtLoanMoney(l.principal, l)}</strong>
            <span>Deleted ${l.deletedAt ? C.formatDisplayDate(l.deletedAt.slice(0, 10)) : 'recently'} · ${(l.deletedPayments || []).length} payment(s)</span>
          </div>
          <div class="v5-item-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-trash-restore-loan="${C.escapeHtml(l.id)}">Restore</button>
            <button type="button" class="btn btn-ghost btn-sm text-danger" data-trash-purge-loan="${C.escapeHtml(l.id)}">Delete Forever</button>
          </div>
        </div>
      `).join('');
    } else {
      if (PW.state.data.trash.payments.length === 0) {
        body.innerHTML = '<div class="feed-empty">No deleted payments in the Recycle Bin.</div>';
        return;
      }
      body.innerHTML = PW.state.data.trash.payments.map((p) => `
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
    PW.state.ensureV5Containers();
    const list = PW.state.data.auditLog;
    PW.ui.$('auditListBody').innerHTML = list.length === 0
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
    PW.ui.openModal(PW.ui.$('auditModal'));
  }

  // --- Borrower Portal Link Manager ---
  function buildBorrowerPortalUrl(token) {
    const base = location.href.split('#')[0].split('?')[0].replace(/index\.html$/i, '');
    const prefix = base.endsWith('/') ? base : `${base}/`;
    return `${prefix}borrower.html?token=${encodeURIComponent(token)}`;
  }

  function buildBorrowerSnapshot(loan) {
    const m = C.computeLoanMetrics(loan, PW.state.data.payments, C.getTodayISO(), PW.state.settings.dueSoonDays);
    return {
      lenderName: PW.state.settings.lenderName || 'PennyWise Ledger',
      upiId: PW.state.settings.upiId || '',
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
    const loan = PW.state.data.loans.find((l) => l.id === loanId);
    if (!loan) return;
    PW.ui.$('portalLoanIdInput').value = loanId;
    PW.ui.$('portalTitle').textContent = `Borrower Portal — ${loan.friendName}`;
    PW.ui.$('portalGeneratedBox').classList.add('hidden');
    PW.ui.$('portalLinksList').innerHTML = '<div class="feed-empty">Loading links…</div>';
    PW.ui.openModal(PW.ui.$('portalModal'));

    if (!SYNC || !SYNC.getCurrentUser()) {
      PW.ui.$('portalLinksList').innerHTML = '<div class="feed-empty">Sign in with your email in Settings to generate live read-only Borrower Portal links.</div>';
      return;
    }
    const res = await SYNC.listPortalLinks(loanId);
    if (!res.ok) {
      PW.ui.$('portalLinksList').innerHTML = `<div class="feed-empty">Portal table not enabled yet. Run <code>supabase/migrations/v5_upgrade.sql</code> once in Supabase SQL Editor. (${C.escapeHtml(res.error || '')})</div>`;
      return;
    }
    renderPortalLinksList(res.links, loan);
  }

  function renderPortalLinksList(links, loan) {
    if (!links || links.length === 0) {
      PW.ui.$('portalLinksList').innerHTML = '<div class="feed-empty">No portal links created for this borrower yet.</div>';
      return;
    }
    PW.ui.$('portalLinksList').innerHTML = links.map((lnk) => {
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

  // --- Auth Overlay (Email Login / Sign Up / Reset) ---

  function openAuthOverlay(mode = 'signin') {
    setAuthMode(mode);
    PW.ui.$('authOverlay').classList.remove('hidden');
    const focusEl = mode === 'recovery' ? PW.ui.$('authPasswordInput') : PW.ui.$('authEmailInput');
    if (focusEl) setTimeout(() => focusEl.focus(), 50);
  }

  function closeAuthOverlay() {
    PW.ui.$('authOverlay').classList.add('hidden');
    if (PW.ui.$('authPasswordInput')) {
      PW.ui.$('authPasswordInput').value = '';
      PW.ui.$('authPasswordInput').type = 'password';
    }
    if (PW.ui.$('authConfirmPasswordInput')) {
      PW.ui.$('authConfirmPasswordInput').value = '';
      PW.ui.$('authConfirmPasswordInput').type = 'password';
    }
    if (PW.ui.$('authTogglePasswordBtn')) PW.ui.$('authTogglePasswordBtn').textContent = 'Show';
    if (PW.ui.$('authResendBtn')) PW.ui.$('authResendBtn').classList.add('hidden');
  }

  function setAuthMode(mode) {
    PW.state.ui.authMode = mode;
    PW.ui.$('authError').textContent = '';
    PW.ui.$('authSuccess').classList.add('hidden');
    if (PW.ui.$('authResendBtn')) PW.ui.$('authResendBtn').classList.add('hidden');

    const isRecovery = mode === 'recovery';
    const isForgot = mode === 'forgot';
    const isSignUp = mode === 'signup';

    PW.ui.$('authTabSignIn').classList.toggle('active', mode === 'signin');
    PW.ui.$('authTabSignUp').classList.toggle('active', isSignUp);
    if (PW.ui.$('authTabsRow')) PW.ui.$('authTabsRow').classList.toggle('hidden', isRecovery);
    if (PW.ui.$('authGoogleBtn')) PW.ui.$('authGoogleBtn').classList.toggle('hidden', isRecovery);
    const divider = document.querySelector('.auth-divider');
    if (divider) divider.classList.toggle('hidden', isRecovery);
    if (PW.ui.$('authEmailGroup')) PW.ui.$('authEmailGroup').classList.toggle('hidden', isRecovery);
    PW.ui.$('authEmailInput').required = !isRecovery;

    PW.ui.$('authPasswordGroup').classList.toggle('hidden', isForgot);
    PW.ui.$('authPasswordInput').required = !isForgot;
    PW.ui.$('authPasswordInput').autocomplete = (isSignUp || isRecovery) ? 'new-password' : 'current-password';
    if (PW.ui.$('authPasswordLabel')) PW.ui.$('authPasswordLabel').textContent = isRecovery ? 'New Password' : 'Password';

    if (PW.ui.$('authConfirmPasswordGroup')) PW.ui.$('authConfirmPasswordGroup').classList.toggle('hidden', !isRecovery);
    if (PW.ui.$('authConfirmPasswordInput')) PW.ui.$('authConfirmPasswordInput').required = isRecovery;

    PW.ui.$('authTitle').textContent = isRecovery
      ? 'Set New Password'
      : isSignUp
        ? 'Create Your Account'
        : isForgot
          ? 'Reset Password'
          : 'PennyWise Cloud';
    PW.ui.$('authSubtitle').textContent = isRecovery
      ? 'Choose a new password (min. 6 characters) for your account'
      : isForgot
        ? 'Enter your email and we’ll send a secure password reset link'
        : 'Sign in with your email to sync phone & laptop in real time';
    PW.ui.$('authSubmitBtn').textContent = isRecovery
      ? 'Update Password'
      : isSignUp
        ? 'Create Account'
        : isForgot
          ? 'Send Reset Email'
          : 'Sign In';
    PW.ui.$('authForgotBtn').textContent = isForgot ? 'Back to Sign In' : 'Forgot password?';
    PW.ui.$('authForgotBtn').classList.toggle('hidden', isRecovery);
  }

  async function handleGoogleSignIn() {
    PW.ui.$('authError').textContent = '';
    PW.ui.$('authSuccess').classList.add('hidden');
    if (PW.ui.$('authResendBtn')) PW.ui.$('authResendBtn').classList.add('hidden');
    if (!SYNC || !SYNC.isConfigured()) {
      PW.ui.$('authError').textContent = 'Cloud authentication is currently unavailable. Please try again later.';
      return;
    }
    const btn = PW.ui.$('authGoogleBtn');
    if (btn) btn.disabled = true;
    try {
      const { error } = await SYNC.signInWithGoogle();
      if (error) throw error;
      // On success Supabase redirects the browser to Google's account picker
    } catch (err) {
      PW.ui.$('authError').textContent = SYNC.formatAuthError ? SYNC.formatAuthError(err) : (err.message || 'Google Sign-In failed.');
      if (btn) btn.disabled = false;
    }
  }

  async function handleResendConfirmation() {
    const email = PW.ui.$('authEmailInput').value.trim().toLowerCase();
    PW.ui.$('authError').textContent = '';
    PW.ui.$('authSuccess').classList.add('hidden');
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      PW.ui.$('authError').textContent = 'Enter your valid email address first.';
      return;
    }
    const btn = PW.ui.$('authResendBtn');
    if (btn) btn.disabled = true;
    try {
      const { error } = await SYNC.resendConfirmationEmail(email);
      if (error) throw error;
      PW.ui.$('authSuccess').textContent = `Confirmation email re-sent to ${email}. Check your inbox and spam folder.`;
      PW.ui.$('authSuccess').classList.remove('hidden');
      if (btn) btn.classList.add('hidden');
    } catch (err) {
      PW.ui.$('authError').textContent = SYNC.formatAuthError ? SYNC.formatAuthError(err) : (err.message || 'Could not resend email.');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    const mode = PW.state.ui.authMode;
    const email = PW.ui.$('authEmailInput').value.trim().toLowerCase();
    const password = PW.ui.$('authPasswordInput').value;
    const confirmPassword = PW.ui.$('authConfirmPasswordInput') ? PW.ui.$('authConfirmPasswordInput').value : '';
    PW.ui.$('authError').textContent = '';
    PW.ui.$('authSuccess').classList.add('hidden');
    if (PW.ui.$('authResendBtn')) PW.ui.$('authResendBtn').classList.add('hidden');

    if (mode !== 'recovery') {
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        PW.ui.$('authError').textContent = 'Please enter a valid email address.';
        return;
      }
    }
    if (mode !== 'forgot' && password.length < 6) {
      PW.ui.$('authError').textContent = 'Password must be at least 6 characters.';
      return;
    }
    if (mode === 'recovery' && password !== confirmPassword) {
      PW.ui.$('authError').textContent = 'Passwords do not match.';
      return;
    }
    if (!SYNC || !SYNC.isConfigured()) {
      PW.ui.$('authError').textContent = 'Cloud authentication is currently unavailable. Please try again later.';
      return;
    }

    PW.ui.$('authSubmitBtn').disabled = true;
    try {
      if (mode === 'recovery') {
        const { error } = await SYNC.updatePassword(password);
        if (error) throw error;
        closeAuthOverlay();
        PW.ui.showToast('Password updated successfully!', 'success');
        if (SYNC.getCurrentUser()) {
          await PW.state.activateUserContext(SYNC.getCurrentUser(), { showFeedback: true });
        }
      } else if (mode === 'forgot') {
        const { error } = await SYNC.sendPasswordReset(email);
        if (error) throw error;
        PW.ui.$('authSuccess').textContent = `Password reset link sent to ${email}! Check your inbox and spam folder.`;
        PW.ui.$('authSuccess').classList.remove('hidden');
      } else if (mode === 'signup') {
        const { data: res, error } = await SYNC.signUp(email, password);
        if (error) throw error;
        // Supabase returns empty identities when email is already registered & confirmation is ON
        if (res && res.user && Array.isArray(res.user.identities) && res.user.identities.length === 0) {
          PW.ui.$('authError').textContent = 'An account with this email already exists. Switch to "Sign In" or tap "Forgot password?".';
          return;
        }
        if (res && res.session && res.user) {
          closeAuthOverlay();
          // activateUserContext is idempotent against onAuthStateChange SIGNED_IN
          await PW.state.activateUserContext(res.user, { showFeedback: true });
          PW.ui.showToast('Account created & isolated workspace ready!', 'success');
        } else {
          PW.ui.$('authSuccess').textContent = `Account created! Check ${email} (and spam) for the confirmation link, then Sign In.`;
          PW.ui.$('authSuccess').classList.remove('hidden');
          if (PW.ui.$('authResendBtn')) PW.ui.$('authResendBtn').classList.remove('hidden');
          setAuthMode('signin');
          PW.ui.$('authSuccess').textContent = `Account created! Check ${email} (and spam) for the confirmation link, then Sign In.`;
          PW.ui.$('authSuccess').classList.remove('hidden');
          if (PW.ui.$('authResendBtn')) PW.ui.$('authResendBtn').classList.remove('hidden');
        }
      } else {
        const { data: res, error } = await SYNC.signIn(email, password);
        if (error) throw error;
        closeAuthOverlay();
        await PW.state.activateUserContext(res.user, { showFeedback: true });
        PW.ui.showToast(`Signed in as ${res.user.email}.`, 'success');
      }
    } catch (err) {
      const msg = SYNC.formatAuthError ? SYNC.formatAuthError(err) : (err.message || 'Authentication failed.');
      PW.ui.$('authError').textContent = msg;
      if (/confirm your email/i.test(msg) && PW.ui.$('authResendBtn')) {
        PW.ui.$('authResendBtn').classList.remove('hidden');
      }
    } finally {
      PW.ui.$('authSubmitBtn').disabled = false;
    }
  }

  // --- PIN Lock Screen ---

  function resetIdleLockTimer() {
    if (PW.state.idleLockTimer) {
      clearTimeout(PW.state.idleLockTimer);
      PW.state.idleLockTimer = null;
    }
    if (!PW.state.settings.security.pinEnabled || PW.state.ui.isLocked || PW.state.settings.security.autoLockMinutes <= 0) return;
    PW.state.idleLockTimer = setTimeout(() => {
      if (PW.state.settings.security.pinEnabled && !PW.state.ui.isLocked) showLockScreen();
    }, PW.state.settings.security.autoLockMinutes * 60000);
  }

  function showLockScreen() {
    if (!PW.state.settings.security.pinEnabled) return;
    if (PW.state.idleLockTimer) {
      clearTimeout(PW.state.idleLockTimer);
      PW.state.idleLockTimer = null;
    }
    PW.state.ui.isLocked = true;
    PW.state.ui.pinBuffer = '';
    const remMs = (Number(PW.state.settings.security.lockoutUntil) || 0) - Date.now();
    PW.ui.$('lockError').textContent = remMs > 0 ? `Too many attempts. Try again in ${Math.ceil(remMs / 1000)}s.` : '';
    renderPinDots();
    PW.ui.$('lockOverlay').classList.remove('hidden');
  }

  function hideLockScreen() {
    PW.state.ui.isLocked = false;
    PW.state.ui.pinBuffer = '';
    PW.ui.$('lockOverlay').classList.add('hidden');
    resetIdleLockTimer();
  }

  function renderPinDots() {
    const len = PW.state.settings.security.pinLength || 4;
    PW.ui.$('pinDots').innerHTML = Array.from({ length: len })
      .map((_, i) => `<span class="pin-dot ${i < PW.state.ui.pinBuffer.length ? 'filled' : ''}"></span>`)
      .join('');
  }

  async function handlePinDigit(key) {
    const len = PW.state.settings.security.pinLength || 4;
    const remMs = (Number(PW.state.settings.security.lockoutUntil) || 0) - Date.now();
    if (remMs > 0) {
      PW.ui.$('lockError').textContent = `Locked for ${Math.ceil(remMs / 1000)}s after repeated failed attempts.`;
      return;
    }

    PW.ui.$('lockError').textContent = '';
    if (key === 'clear') { PW.state.ui.pinBuffer = ''; renderPinDots(); return; }
    if (key === 'back') { PW.state.ui.pinBuffer = PW.state.ui.pinBuffer.slice(0, -1); renderPinDots(); return; }
    if (PW.state.ui.pinBuffer.length >= len) return;

    PW.state.ui.pinBuffer += key;
    renderPinDots();

    if (PW.state.ui.pinBuffer.length === len) {
      const entered = PW.state.ui.pinBuffer;
      const ok = await C.verifyPin(entered, PW.state.settings.security);
      if (ok) {
        let changed = false;
        if ((PW.state.settings.security.failedAttempts || 0) > 0 || (PW.state.settings.security.lockoutUntil || 0) > 0) {
          PW.state.settings.security.failedAttempts = 0;
          PW.state.settings.security.lockoutUntil = 0;
          changed = true;
        }
        // Transparently upgrade legacy single-round SHA-256 PINs to PBKDF2 when available
        if (PW.state.settings.security.pinAlgo !== 'pbkdf2-sha256-v1') {
          try {
            const upgraded = await C.createPinRecord(entered);
            if (upgraded && upgraded.pinAlgo === 'pbkdf2-sha256-v1') {
              Object.assign(PW.state.settings.security, upgraded);
              changed = true;
            }
          } catch {
            // keep existing valid PIN hash if upgrade fails
          }
        }
        if (changed) PW.state.persistSettings();
        hideLockScreen();
      } else {
        const nextFails = (Number(PW.state.settings.security.failedAttempts) || 0) + 1;
        PW.state.settings.security.failedAttempts = nextFails;
        const lockMs = C.getPinLockoutMs(nextFails);
        if (lockMs > 0) {
          PW.state.settings.security.lockoutUntil = Date.now() + lockMs;
          PW.ui.$('lockError').textContent = `Too many attempts. Locked for ${Math.ceil(lockMs / 1000)}s.`;
        } else {
          const left = 5 - nextFails;
          PW.ui.$('lockError').textContent = `Incorrect PIN. ${left} attempt${left === 1 ? '' : 's'} left before cooldown.`;
        }
        PW.state.persistSettings();
        const dots = PW.ui.$('pinDots');
        dots.classList.remove('shake');
        void dots.offsetWidth;
        dots.classList.add('shake');
        PW.state.ui.pinBuffer = '';
        setTimeout(renderPinDots, 180);
      }
    }
  }

  PW.modals = Object.assign(PW.modals || {}, {
    syncLoanModeFields,
    openLoanModal,
    updateLoanPreview,
    handleLoanSubmit,
    openPaymentModal,
    setPaymentType,
    updatePaymentEffect,
    handlePaymentSubmit,
    openDetailsModal,
    renderDetailsModal,
    openReminderModal,
    updateReminderMessage,
    syncReminderLinks,
    openReceiptModal,
    setPaymentProofPreview,
    handlePaymentProofFile,
    reversePayment,
    deletePayment,
    deleteLoan,
    openTrashModal,
    renderTrashModal,
    openAuditModal,
    buildBorrowerPortalUrl,
    buildBorrowerSnapshot,
    openPortalModal,
    renderPortalLinksList,
    openAuthOverlay,
    closeAuthOverlay,
    setAuthMode,
    handleGoogleSignIn,
    handleResendConfirmation,
    handleAuthSubmit,
    resetIdleLockTimer,
    showLockScreen,
    hideLockScreen,
    renderPinDots,
    handlePinDigit,
  });
})();
