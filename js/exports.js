/* PennyWise — CSV Exports, JSON Backup/Import & Sample Data */
(function () {
  'use strict';

  const PW = (window.PW = window.PW || {});
  const C = PW.core;
  const CH = PW.charts;
  const SYNC = PW.sync;
  const EPS = C.EPS;

  // --- Exports & Backups ---

  function exportLoansCSV() {
    const allMetrics = PW.state.getMetricsList();
    const headers = ['Friend Name', 'Phone', 'Category', 'Currency', 'Schedule', 'Start Date', 'Original Principal', 'Remaining Principal', 'Rate (%/mo)', 'Method', 'Period Interest', 'Accrued Interest', 'Interest Paid', 'Pending Interest', 'Pending Penalty', 'Early Payoff', 'Status', 'Next Due Date', 'Note'];
    const rows = allMetrics.map((m) => [
      m.loan.friendName, m.loan.phone || '', m.loan.category || 'Personal', m.loan.currency || 'INR', m.loan.schedule || 'monthly', m.loan.startDate,
      m.originalPrincipal, m.remainingPrincipal, m.loan.rate, m.loan.interestMode,
      m.loan.interestMode === 'emi' ? m.emiAmount : m.monthlyInterest, m.totalAccrued, m.totalInterestPaid, m.pendingInterest,
      m.pendingPenalty || 0, m.payoffAmount, m.badgeText, m.isSettled ? '' : m.nextDueDate || '', m.loan.note || '',
    ]);
    C.downloadFile(C.toCSV(headers, rows), `pennywise-loans-${C.getTodayISO()}.csv`, 'text/csv;charset=utf-8');
    PW.ui.showToast('Loans ledger exported as CSV.', 'success');
  }

  function exportPaymentsCSV() {
    const loanMap = new Map(PW.state.data.loans.map((l) => [l.id, l]));
    const headers = ['Date', 'Friend Name', 'Type', 'Amount', 'Currency', 'Reversed', 'Method', 'Reference ID', 'Note', 'Entry ID'];
    const rows = PW.state.data.payments
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((p) => {
        const l = loanMap.get(p.loanId);
        return [p.date, l?.friendName || 'Deleted loan', p.type, p.amount, l?.currency || 'INR', p.reversed ? 'Yes' : 'No', p.method || 'UPI', p.refId || '', p.note || '', p.id];
      });
    C.downloadFile(C.toCSV(headers, rows), `pennywise-payments-${C.getTodayISO()}.csv`, 'text/csv;charset=utf-8');
    PW.ui.showToast('Payment history exported as CSV.', 'success');
  }

  function exportJsonBackup() {
    PW.state.ensureV5Containers();
    const payload = {
      app: 'PennyWise',
      schemaVersion: 5,
      exportedAt: new Date().toISOString(),
      loans: PW.state.data.loans,
      payments: PW.state.data.payments,
      reminders: PW.state.data.reminders || [],
      trash: PW.state.data.trash,
      auditLog: PW.state.data.auditLog,
      settings: { ...settings, security: { pinEnabled: false, pinSalt: '', pinHash: '', pinLength: 4, autoLockMinutes: 5 } }, // never export PIN hash
    };
    C.downloadFile(JSON.stringify(payload, null, 2), `pennywise-backup-${C.getTodayISO()}.json`, 'application/json');
    PW.state.settings.lastBackupAt = new Date().toISOString();
    PW.state.logAudit('backup_exported', 'system', '', `Exported JSON backup (${PW.state.data.loans.length} loans, ${PW.state.data.payments.length} payments)`);
    PW.state.persistData();
    PW.state.persistSettings();
    PW.app.render();
    PW.ui.showToast('Complete JSON backup downloaded.', 'success');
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
        PW.state.ui.pendingImport = { loans: validLoans, payments: validPayments, reminders: validReminders, trash: validTrash, auditLog: validAudit, settings: parsed.settings || null };

        PW.ui.$('importSummaryText').textContent = `Backup contains ${validLoans.length} valid loan(s) and ${validPayments.length} payment record(s). Merge (duplicate-proof) or replace everything?`;
        PW.ui.openModal(PW.ui.$('importModal'));
      } catch {
        PW.ui.showToast('Invalid JSON backup file.', 'error');
      } finally {
        PW.ui.$('importFileInput').value = '';
      }
    };
    reader.readAsText(file);
  }

  function applyImport(mode) {
    if (!PW.state.ui.pendingImport) return;
    C.savePreImportSnapshot(PW.state.data, PW.state.settings);

    if (mode === 'replace') {
      PW.state.data = {
        loans: PW.state.ui.pendingImport.loans,
        payments: PW.state.ui.pendingImport.payments,
        reminders: PW.state.ui.pendingImport.reminders || [],
        trash: PW.state.ui.pendingImport.trash || { loans: [], payments: [] },
        auditLog: PW.state.ui.pendingImport.auditLog || [],
      };
      if (PW.state.ui.pendingImport.settings) {
        const keepSec = PW.state.settings.security;
        PW.state.settings = C.normalizeSettings(PW.state.ui.pendingImport.settings);
        PW.state.settings.security = keepSec;
        PW.state.persistSettings();
      }
    } else {
      PW.state.ensureV5Containers();
      const existingLoanIds = new Set(PW.state.data.loans.map((l) => l.id));
      const existingPayIds = new Set(PW.state.data.payments.map((p) => p.id));
      const existingRemIds = new Set((PW.state.data.reminders || []).map((r) => r.id));
      PW.state.ui.pendingImport.loans.forEach((l) => { if (!existingLoanIds.has(l.id)) PW.state.data.loans.push(l); });
      PW.state.ui.pendingImport.payments.forEach((p) => { if (!existingPayIds.has(p.id)) PW.state.data.payments.push(p); });
      (PW.state.ui.pendingImport.reminders || []).forEach((r) => { if (!existingRemIds.has(r.id)) PW.state.data.reminders.push(r); });
    }

    PW.state.logAudit('backup_imported', 'system', '', `Imported backup (${mode}) — ${PW.state.data.loans.length} loans, ${PW.state.data.payments.length} payments`);
    PW.state.ui.pendingImport = null;
    PW.state.persistData();
    PW.ui.closeModal(PW.ui.$('importModal'));
    PW.app.render();
    PW.ui.showToast(`Backup ${mode === 'replace' ? 'restored' : 'merged'} successfully!`, 'success');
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

    PW.state.data.loans.unshift(l1, l2, l3, l4);
    PW.state.data.payments.push(
      { id: C.uid('pay'), loanId: l1.id, type: 'interest', amount: 1000, date: C.addMonthsAnchored(s1, 1), method: 'UPI', refId: 'UPI442190', note: 'Month 1 interest', createdAt: now, updatedAt: now },
      { id: C.uid('pay'), loanId: l3.id, type: 'interest', amount: 1600, date: C.addMonthsAnchored(s3, 1), method: 'Bank Transfer', refId: 'IMPS77812', note: 'Month 1 interest', createdAt: now, updatedAt: now },
      { id: C.uid('pay'), loanId: l3.id, type: 'principal', amount: 30000, date: C.addDaysISO(C.addMonthsAnchored(s3, 1), 3), method: 'Bank Transfer', refId: 'IMPS88914', note: 'Partial repayment', createdAt: now, updatedAt: now },
      { id: C.uid('pay'), loanId: l4.id, type: 'interest', amount: 300, date: C.addMonthsAnchored(s4, 1), method: 'UPI', refId: '', note: '', createdAt: now, updatedAt: now },
      { id: C.uid('pay'), loanId: l4.id, type: 'interest', amount: 300, date: C.addMonthsAnchored(s4, 2), method: 'UPI', refId: '', note: '', createdAt: now, updatedAt: now },
      { id: C.uid('pay'), loanId: l4.id, type: 'interest', amount: 300, date: today, method: 'Cash', refId: '', note: 'Final month interest', createdAt: now, updatedAt: now },
      { id: C.uid('pay'), loanId: l4.id, type: 'principal', amount: 15000, date: today, method: 'UPI', refId: 'UPI998211', note: 'Full settlement', createdAt: now, updatedAt: now }
    );
    PW.state.persistData();
    PW.app.render();
    PW.ui.showToast('Loaded 4 sample loans to preview all features.', 'success');
  }

  PW.exports = Object.assign(PW.exports || {}, {
    exportLoansCSV,
    exportPaymentsCSV,
    exportJsonBackup,
    handleImportFile,
    applyImport,
    loadSampleData,
  });
})();
