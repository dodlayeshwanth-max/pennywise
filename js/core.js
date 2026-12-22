/* PennyWise v2 — Core Financial Engine, Persistence, Validation & Security */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'pennywise_loan_tracker_v1';
  const SETTINGS_KEY = 'pennywise_settings_v1';
  const SNAPSHOT_KEY = 'pennywise_pre_import_backup_v1';
  const GUEST_DATA_KEY = 'pennywise_guest_data_v1';
  const GUEST_SETTINGS_KEY = 'pennywise_guest_settings_v1';
  const GUEST_SNAPSHOT_KEY = 'pennywise_guest_snapshot_v1';
  const LEGACY_OWNER_KEY = 'pennywise_legacy_owner_v1';
  const EPS = 0.005;

  // Currently active authenticated user ID (null = guest/local mode)
  let activeUserId = null;

  function setActiveUser(userId) {
    activeUserId = userId ? String(userId).trim() : null;
  }

  function getActiveUserId() {
    return activeUserId;
  }

  function getScopedKeys(userIdOverride) {
    const uid = userIdOverride !== undefined ? (userIdOverride ? String(userIdOverride).trim() : null) : activeUserId;
    if (uid) {
      return {
        data: `pennywise_u_${uid}_data`,
        settings: `pennywise_u_${uid}_settings`,
        snapshot: `pennywise_u_${uid}_snapshot`,
      };
    }
    return {
      data: GUEST_DATA_KEY,
      settings: GUEST_SETTINGS_KEY,
      snapshot: GUEST_SNAPSHOT_KEY,
    };
  }

  /**
   * Migrates pre-isolation unscoped legacy data ONCE into the first authenticated
   * account that owns it, then removes the unscoped legacy keys so no subsequent
   * account (or signed-out guest view) can ever see them.
   */
  function migrateLegacyDataToUser(userId) {
    if (!userId) return false;
    try {
      const targetKeys = getScopedKeys(userId);
      const alreadyHasScoped = global.localStorage.getItem(targetKeys.data) !== null;
      const legacyRaw = global.localStorage.getItem(STORAGE_KEY);
      const legacySettingsRaw = global.localStorage.getItem(SETTINGS_KEY);
      const legacyOwner = global.localStorage.getItem(LEGACY_OWNER_KEY);

      if (!legacyRaw && !legacySettingsRaw) return false;

      // Only the very first user (or previously recorded owner) may claim legacy data
      if (legacyOwner && legacyOwner !== userId) {
        return false;
      }

      if (!alreadyHasScoped && legacyRaw) {
        global.localStorage.setItem(targetKeys.data, legacyRaw);
      }
      if (global.localStorage.getItem(targetKeys.settings) === null && legacySettingsRaw) {
        global.localStorage.setItem(targetKeys.settings, legacySettingsRaw);
      }

      global.localStorage.setItem(LEGACY_OWNER_KEY, userId);
      // Clear unscoped global keys so signing out or switching to Account B never exposes Account A's data
      global.localStorage.removeItem(STORAGE_KEY);
      global.localStorage.removeItem(SETTINGS_KEY);
      global.localStorage.removeItem(SNAPSHOT_KEY);
      return true;
    } catch (err) {
      console.error('PennyWise: legacy migration error:', err);
      return false;
    }
  }

  function hasLegacyUnclaimedData() {
    try {
      return (
        global.localStorage.getItem(STORAGE_KEY) !== null &&
        !global.localStorage.getItem(LEGACY_OWNER_KEY)
      );
    } catch {
      return false;
    }
  }

  const CATEGORIES = ['Personal', 'Business', 'Emergency', 'Family', 'Travel', 'Education', 'Other'];
  const PAYMENT_METHODS = ['UPI', 'Cash', 'Bank Transfer', 'Cheque', 'Other'];

  const DEFAULT_SETTINGS = {
    lenderName: '',
    upiId: '',
    defaultRate: 2,
    dueSoonDays: 3,
    defaultPaymentMethod: 'UPI',
    compactNumbers: false,
    reminderTone: 'friendly', // 'friendly' | 'polite' | 'formal'
    browserNotifications: false,
    loansLayout: 'cards', // 'cards' | 'table'
    requireApproval: true,
    lastBackupAt: null,
    dismissedAlerts: {}, // { [alertKey]: 'YYYY-MM-DD' }
    security: {
      pinEnabled: false,
      pinSalt: '',
      pinHash: '',
      pinLength: 4,
      autoLockMinutes: 5, // 0 = immediate on hide, -1 = never
    },
  };

  const AVATAR_PALETTES = [
    { bg: '#e6f4ee', fg: '#0f6b4d' },
    { bg: '#eff4ff', fg: '#1d4ed8' },
    { bg: '#fef3c7', fg: '#b45309' },
    { bg: '#f3e8ff', fg: '#7e22ce' },
    { bg: '#ffe4e6', fg: '#be123c' },
    { bg: '#e0f2fe', fg: '#0369a1' },
    { bg: '#f1f5f9', fg: '#334155' },
  ];

  const CATEGORY_COLORS = {
    Personal: '#0f6b4d',
    Business: '#2563eb',
    Emergency: '#dc2626',
    Family: '#7c3aed',
    Travel: '#0891b2',
    Education: '#d97706',
    Other: '#64748b',
  };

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

  const dayMonthFmt = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
  });

  const monthYearFmt = new Intl.DateTimeFormat('en-IN', {
    month: 'short',
    year: '2-digit',
  });

  const weekdayDateFmt = new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  // --- Numeric & Formatting Helpers ---

  function round2(val) {
    return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
  }

  function formatINR(amount, opts) {
    const num = round2(Number(amount) || 0);
    if (opts && opts.compact) {
      return formatINRCompact(num);
    }
    const abs = Math.abs(num);
    if (Math.abs(abs - Math.round(abs)) < 0.005) {
      return inrWhole.format(Math.round(num));
    }
    return inrDecimal.format(num);
  }

  function formatINRCompact(amount) {
    const num = round2(Number(amount) || 0);
    const sign = num < 0 ? '-' : '';
    const abs = Math.abs(num);
    const trim = (str) => str.replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1');
    if (abs >= 1e7) return `${sign}₹${trim((abs / 1e7).toFixed(abs >= 1e8 ? 1 : 2))}Cr`;
    if (abs >= 1e5) return `${sign}₹${trim((abs / 1e5).toFixed(abs >= 1e6 ? 1 : 2))}L`;
    if (abs >= 1e3) return `${sign}₹${trim((abs / 1e3).toFixed(abs >= 1e4 ? 1 : 1))}K`;
    return formatINR(num);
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
    const rand =
      global.crypto && typeof global.crypto.getRandomValues === 'function'
        ? Array.from(global.crypto.getRandomValues(new Uint8Array(4)))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('')
        : Math.random().toString(36).slice(2, 10);
    return `${prefix}_${Date.now().toString(36)}_${rand}`;
  }

  // --- Date Helpers (timezone-safe local YYYY-MM-DD) ---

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
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoStr.trim());
    if (!match) return null;
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    return dt;
  }

  function formatDisplayDate(isoStr) {
    const d = parseLocalDate(isoStr);
    return d ? shortDateFmt.format(d) : '—';
  }

  function formatShortDate(isoStr) {
    const d = parseLocalDate(isoStr);
    return d ? dayMonthFmt.format(d) : '—';
  }

  function formatMonthLabel(ymStr) {
    const parts = String(ymStr).split('-').map(Number);
    if (parts.length !== 2 || parts.some(Number.isNaN)) return ymStr;
    return monthYearFmt.format(new Date(parts[0], parts[1] - 1, 1));
  }

  function formatTodayWeekday() {
    return weekdayDateFmt.format(new Date());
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

  function getMonthKey(isoStr) {
    return typeof isoStr === 'string' && isoStr.length >= 7 ? isoStr.slice(0, 7) : '';
  }

  function getRecentMonthKeys(count, endISO) {
    const base = parseLocalDate(endISO || getTodayISO()) || new Date();
    const keys = [];
    for (let i = count - 1; i >= 0; i--) {
      const dt = new Date(base.getFullYear(), base.getMonth() - i, 1);
      keys.push(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`);
    }
    return keys;
  }

  function pluralDays(n) {
    const abs = Math.abs(n);
    return `${abs} ${abs === 1 ? 'day' : 'days'}`;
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

  function normalizePhoneForLink(phone) {
    const digits = String(phone || '').replace(/[^\d+]/g, '');
    if (!digits) return '';
    if (digits.startsWith('+')) return digits.replace(/[^\d]/g, '');
    if (digits.length === 10) return `91${digits}`; // Default India country code
    return digits;
  }

  // --- Data Normalization & Migration (100% v1 Backwards-Compatible) ---

  function normalizeLoan(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const friendName = String(raw.friendName || '').trim().slice(0, 80);
    const principal = round2(Number(raw.principal));
    const rate = round2(Number(raw.rate));
    const startDate = String(raw.startDate || '').trim();
    if (!friendName || !Number.isFinite(principal) || principal <= 0 || !Number.isFinite(rate) || rate < 0 || !parseLocalDate(startDate)) {
      return null;
    }
    const category = CATEGORIES.includes(raw.category) ? raw.category : 'Personal';
    const interestMode = raw.interestMode === 'flat' ? 'flat' : 'reducing';
    const arSrc = raw.autoRemind && typeof raw.autoRemind === 'object' ? raw.autoRemind : {};
    const channel = ['whatsapp', 'email', 'both'].includes(arSrc.channel) ? arSrc.channel : 'whatsapp';
    return {
      id: String(raw.id || uid('loan')),
      friendName,
      phone: String(raw.phone || '').trim().slice(0, 24),
      email: String(raw.email || '').trim().slice(0, 120),
      principal,
      rate,
      startDate,
      interestMode,
      category,
      note: String(raw.note || '').trim().slice(0, 200),
      autoRemind: {
        enabled: Boolean(arSrc.enabled),
        daysBefore: Math.min(14, Math.max(0, Math.round(arSrc.daysBefore !== undefined ? Number(arSrc.daysBefore) : 3))),
        channel,
        repeatDays: Math.min(30, Math.max(1, Math.round(arSrc.repeatDays !== undefined ? Number(arSrc.repeatDays) : 3))),
      },
      createdAt: raw.createdAt || new Date().toISOString(),
      updatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString(),
    };
  }

  function normalizeReminder(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const loanId = String(raw.loanId || '').trim();
    const action = ['sent', 'skipped', 'snoozed'].includes(raw.action) ? raw.action : 'sent';
    const channel = ['whatsapp', 'email', 'sms', 'copy'].includes(raw.channel) ? raw.channel : 'whatsapp';
    if (!loanId) return null;
    return {
      id: String(raw.id || uid('rem')),
      loanId,
      dueDate: String(raw.dueDate || ''),
      action,
      channel,
      amount: round2(Number(raw.amount) || 0),
      snoozeUntil: raw.snoozeUntil || null,
      message: String(raw.message || '').slice(0, 800),
      createdAt: raw.createdAt || new Date().toISOString(),
      updatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString(),
    };
  }

  function normalizePayment(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const loanId = String(raw.loanId || '').trim();
    const type = raw.type === 'principal' ? 'principal' : raw.type === 'interest' ? 'interest' : '';
    const amount = round2(Number(raw.amount));
    const date = String(raw.date || '').trim();
    if (!loanId || !type || !Number.isFinite(amount) || amount <= 0 || !parseLocalDate(date)) {
      return null;
    }
    const method = PAYMENT_METHODS.includes(raw.method) ? raw.method : 'UPI';
    return {
      id: String(raw.id || uid('pay')),
      loanId,
      type,
      amount,
      date,
      method,
      refId: String(raw.refId || '').trim().slice(0, 60),
      note: String(raw.note || '').trim().slice(0, 200),
      createdAt: raw.createdAt || new Date().toISOString(),
      updatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString(),
    };
  }

  function normalizeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const secSrc = src.security && typeof src.security === 'object' ? src.security : {};
    const dueSoon = Math.min(14, Math.max(1, Math.round(Number(src.dueSoonDays) || DEFAULT_SETTINGS.dueSoonDays)));
    const defaultRate = Math.min(100, Math.max(0.01, round2(Number(src.defaultRate) || DEFAULT_SETTINGS.defaultRate)));
    return {
      lenderName: String(src.lenderName || '').trim().slice(0, 60),
      upiId: String(src.upiId || '').trim().slice(0, 80),
      defaultRate,
      dueSoonDays: dueSoon,
      defaultPaymentMethod: PAYMENT_METHODS.includes(src.defaultPaymentMethod) ? src.defaultPaymentMethod : 'UPI',
      compactNumbers: Boolean(src.compactNumbers),
      reminderTone: ['friendly', 'polite', 'formal'].includes(src.reminderTone) ? src.reminderTone : 'friendly',
      browserNotifications: Boolean(src.browserNotifications),
      loansLayout: src.loansLayout === 'table' ? 'table' : 'cards',
      lastBackupAt: src.lastBackupAt || null,
      dismissedAlerts: src.dismissedAlerts && typeof src.dismissedAlerts === 'object' ? { ...src.dismissedAlerts } : {},
      security: {
        pinEnabled: Boolean(secSrc.pinEnabled && secSrc.pinHash && secSrc.pinSalt),
        pinSalt: String(secSrc.pinSalt || ''),
        pinHash: String(secSrc.pinHash || ''),
        pinLength: secSrc.pinLength === 6 ? 6 : 4,
        autoLockMinutes: Number.isFinite(Number(secSrc.autoLockMinutes)) ? Number(secSrc.autoLockMinutes) : 5,
      },
    };
  }

  function loadData(userIdOverride) {
    try {
      const keys = getScopedKeys(userIdOverride);
      const raw = global.localStorage.getItem(keys.data);
      if (!raw) return { loans: [], payments: [], reminders: [] };
      const parsed = JSON.parse(raw);
      const loans = Array.isArray(parsed && parsed.loans) ? parsed.loans.map(normalizeLoan).filter(Boolean) : [];
      const payments = Array.isArray(parsed && parsed.payments) ? parsed.payments.map(normalizePayment).filter(Boolean) : [];
      const reminders = Array.isArray(parsed && parsed.reminders) ? parsed.reminders.map(normalizeReminder).filter(Boolean) : [];
      return { loans, payments, reminders };
    } catch (err) {
      console.error('PennyWise: failed to load data:', err);
      return { loans: [], payments: [], reminders: [], loadError: err.message };
    }
  }

  function saveData(data, userIdOverride) {
    try {
      const uid = userIdOverride !== undefined ? (userIdOverride ? String(userIdOverride).trim() : null) : activeUserId;
      const keys = getScopedKeys(uid);
      const payload = {
        schemaVersion: 4,
        ownerId: uid || 'guest',
        updatedAt: new Date().toISOString(),
        loans: data.loans || [],
        payments: data.payments || [],
        reminders: data.reminders || [],
      };
      global.localStorage.setItem(keys.data, JSON.stringify(payload));
      return true;
    } catch (err) {
      console.error('PennyWise: failed to save data:', err);
      return false;
    }
  }

  function loadSettings(userIdOverride) {
    try {
      const keys = getScopedKeys(userIdOverride);
      const raw = global.localStorage.getItem(keys.settings);
      if (!raw) return normalizeSettings(null);
      return normalizeSettings(JSON.parse(raw));
    } catch (err) {
      console.error('PennyWise: failed to load settings:', err);
      return normalizeSettings(null);
    }
  }

  function saveSettings(settings, userIdOverride) {
    try {
      const keys = getScopedKeys(userIdOverride);
      global.localStorage.setItem(keys.settings, JSON.stringify(settings));
      return true;
    } catch (err) {
      console.error('PennyWise: failed to save settings:', err);
      return false;
    }
  }

  function savePreImportSnapshot(data, settings, userIdOverride) {
    try {
      const keys = getScopedKeys(userIdOverride);
      global.localStorage.setItem(
        keys.snapshot,
        JSON.stringify({
          savedAt: new Date().toISOString(),
          loans: data.loans || [],
          payments: data.payments || [],
          reminders: data.reminders || [],
          settings,
        })
      );
      return true;
    } catch {
      return false;
    }
  }

  function loadPreImportSnapshot(userIdOverride) {
    try {
      const keys = getScopedKeys(userIdOverride);
      const raw = global.localStorage.getItem(keys.snapshot);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.loans) || !Array.isArray(parsed.payments)) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function clearPreImportSnapshot(userIdOverride) {
    try {
      const keys = getScopedKeys(userIdOverride);
      global.localStorage.removeItem(keys.snapshot);
    } catch {
      // ignore
    }
  }

  function getStorageStats() {
    let bytes = 0;
    try {
      for (let i = 0; i < global.localStorage.length; i++) {
        const key = global.localStorage.key(i);
        if (key && key.startsWith('pennywise_')) {
          const val = global.localStorage.getItem(key) || '';
          bytes += (key.length + val.length) * 2;
        }
      }
    } catch {
      bytes = 0;
    }
    const quotaApprox = 5 * 1024 * 1024; // ~5MB typical localStorage limit
    return {
      bytes,
      kb: round2(bytes / 1024),
      pct: Math.min(100, round2((bytes / quotaApprox) * 100)),
    };
  }

  // --- Core Financial Math Engine ---

  function computeLoanMetrics(loan, allPayments, todayISO, dueSoonDays) {
    const today = todayISO || getTodayISO();
    const threshold = Number.isFinite(Number(dueSoonDays)) ? Number(dueSoonDays) : 3;

    const loanPayments = allPayments
      .filter((p) => p.loanId === loan.id)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || '').localeCompare(b.createdAt || ''));

    const principalPayments = loanPayments.filter((p) => p.type === 'principal');
    const interestPayments = loanPayments.filter((p) => p.type === 'interest');

    const originalPrincipal = round2(Number(loan.principal) || 0);
    const rate = Number(loan.rate) || 0;
    const isFlat = loan.interestMode === 'flat';

    const totalPrincipalRepaid = round2(
      principalPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    );
    const remainingPrincipal = round2(Math.max(0, originalPrincipal - totalPrincipalRepaid));
    const totalInterestPaid = round2(
      interestPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    );

    const interestBasePrincipal = isFlat ? (remainingPrincipal > EPS ? originalPrincipal : 0) : remainingPrincipal;
    const monthlyInterest = round2(interestBasePrincipal * (rate / 100));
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
      if (dueDate > today) break;

      const remAtStart = principalAt(periodStart);
      if (remAtStart <= EPS) {
        k++;
        continue;
      }

      const cycleBase = isFlat ? originalPrincipal : remAtStart;
      const cycleInterest = round2(cycleBase * (rate / 100));
      cumAccrued = round2(cumAccrued + cycleInterest);

      accruedCycles.push({
        cycle: k,
        periodStart,
        dueDate,
        principal: cycleBase,
        interest: cycleInterest,
        cumulative: cumAccrued,
        covered: Math.max(0, Math.min(cycleInterest, round2(totalInterestPaid - (cumAccrued - cycleInterest)))),
      });

      k++;
    }

    // Annotate exact payment status per elapsed cycle
    accruedCycles.forEach((c) => {
      c.paid = c.cumulative <= totalInterestPaid + EPS;
      c.partial = !c.paid && c.covered > EPS;
      c.balance = round2(Math.max(0, c.interest - c.covered));
    });

    const totalAccrued = round2(cumAccrued);
    const pendingInterest = round2(Math.max(0, totalAccrued - totalInterestPaid));
    const advanceInterest = round2(Math.max(0, totalInterestPaid - totalAccrued));
    const repaidPct =
      originalPrincipal > 0 ? Math.min(100, round2((totalPrincipalRepaid / originalPrincipal) * 100)) : 0;

    let nextDueDate = null;
    let daysUntilDue = null;
    let status = 'on-track'; // 'overdue' | 'due-soon' | 'interest-only' | 'on-track' | 'settled'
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
      daysUntilDue = diffDays(today, nextDueDate);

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
        if (dueDate > today) {
          const cycleInterest = round2(interestBasePrincipal * (rate / 100));
          futureCum = round2(futureCum + cycleInterest);
          if (futureCum > totalInterestPaid + EPS || cycleInterest <= EPS) {
            foundDue = dueDate;
            break;
          }
        }
        fk++;
      }

      nextDueDate = foundDue || addMonthsAnchored(loan.startDate, 1);
      daysUntilDue = diffDays(today, nextDueDate);

      if (daysUntilDue < 0) {
        status = 'overdue';
        badgeText = `Overdue · ${Math.abs(daysUntilDue)}d`;
        badgeClass = 'badge-overdue';
      } else if (daysUntilDue === 0) {
        status = 'due-soon';
        badgeText = 'Due today';
        badgeClass = 'badge-due-soon';
      } else if (daysUntilDue <= threshold) {
        status = 'due-soon';
        badgeText = `Due in ${daysUntilDue}d`;
        badgeClass = 'badge-due-soon';
      } else {
        status = 'on-track';
        badgeText = `In ${daysUntilDue}d`;
        badgeClass = 'badge-on-track';
      }
    }

    // Build next 3 projected upcoming cycles for schedule display
    const upcomingCycles = [];
    if (remainingPrincipal > EPS && monthlyInterest > EPS) {
      let fk = 1;
      let futureCum = totalAccrued;
      while (fk <= MAX_CYCLES && upcomingCycles.length < 3) {
        const dueDate = addMonthsAnchored(loan.startDate, fk);
        if (dueDate > today) {
          futureCum = round2(futureCum + monthlyInterest);
          const prepaid = futureCum <= totalInterestPaid + EPS;
          upcomingCycles.push({
            cycle: fk,
            dueDate,
            interest: monthlyInterest,
            prepaid,
          });
        }
        fk++;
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
      upcomingCycles,
      unpaidCycleCount,
      nextDueDate,
      daysUntilDue,
      status,
      badgeText,
      badgeClass,
      isSettled: status === 'settled',
      isUrgent: status === 'overdue' || status === 'due-soon' || status === 'interest-only',
      totalRecovered: round2(totalPrincipalRepaid + totalInterestPaid),
      lastPaymentDate: loanPayments.length ? loanPayments[loanPayments.length - 1].date : null,
      collectionRate: totalAccrued > EPS ? Math.min(100, round2((Math.min(totalInterestPaid, totalAccrued) / totalAccrued) * 100)) : 100,
    };
  }

  function computePortfolioStats(allMetrics, allPayments, todayISO, monthCount) {
    const today = todayISO || getTodayISO();
    const active = allMetrics.filter((m) => !m.isSettled);
    const overdue = active.filter((m) => m.status === 'overdue');
    const dueSoon = active.filter((m) => m.status === 'due-soon');
    const onTrack = active.filter((m) => m.status === 'on-track');
    const interestOnly = active.filter((m) => m.status === 'interest-only');
    const settled = allMetrics.filter((m) => m.isSettled);

    const activePrincipal = round2(active.reduce((s, m) => s + m.remainingPrincipal, 0));
    const originalTotalLent = round2(allMetrics.reduce((s, m) => s + m.originalPrincipal, 0));
    const totalPrincipalRepaid = round2(allMetrics.reduce((s, m) => s + m.totalPrincipalRepaid, 0));
    const totalPendingInterest = round2(allMetrics.reduce((s, m) => s + m.pendingInterest, 0));
    const totalInterestCollected = round2(
      allPayments.filter((p) => p.type === 'interest').reduce((s, p) => s + p.amount, 0)
    );
    const totalAccruedAll = round2(allMetrics.reduce((s, m) => s + m.totalAccrued, 0));
    const monthlyInterestYield = round2(active.reduce((s, m) => s + m.monthlyInterest, 0));

    const weightedRate =
      activePrincipal > EPS
        ? round2(active.reduce((s, m) => s + m.remainingPrincipal * m.loan.rate, 0) / activePrincipal)
        : 0;
    const avgLoanSize = allMetrics.length > 0 ? round2(originalTotalLent / allMetrics.length) : 0;
    const principalRecoveryPct =
      originalTotalLent > EPS ? Math.min(100, round2((totalPrincipalRepaid / originalTotalLent) * 100)) : 0;
    const interestCollectionRate =
      totalAccruedAll > EPS ? Math.min(100, round2((Math.min(totalInterestCollected, totalAccruedAll) / totalAccruedAll) * 100)) : 100;
    const annualizedYield = round2(monthlyInterestYield * 12);

    const largestExposure = active.reduce((best, m) => (!best || m.remainingPrincipal > best.remainingPrincipal ? m : best), null);

    // Monthly series (Interest Collected, Principal Repaid, Interest Accrued)
    const keys = getRecentMonthKeys(monthCount || 6, today);
    const monthlyMap = new Map(
      keys.map((k) => [k, { key: k, label: formatMonthLabel(k), interest: 0, principal: 0, expected: 0 }])
    );

    allPayments.forEach((p) => {
      const mk = getMonthKey(p.date);
      const bucket = monthlyMap.get(mk);
      if (!bucket) return;
      if (p.type === 'interest') bucket.interest = round2(bucket.interest + p.amount);
      else bucket.principal = round2(bucket.principal + p.amount);
    });

    allMetrics.forEach((m) => {
      m.accruedCycles.forEach((c) => {
        const mk = getMonthKey(c.dueDate);
        const bucket = monthlyMap.get(mk);
        if (bucket) bucket.expected = round2(bucket.expected + c.interest);
      });
    });

    const monthlySeries = Array.from(monthlyMap.values());

    // Category breakdown (active remaining principal)
    const categoryMap = new Map();
    active.forEach((m) => {
      const cat = m.loan.category || 'Personal';
      categoryMap.set(cat, round2((categoryMap.get(cat) || 0) + m.remainingPrincipal));
    });
    const categoryBreakdown = Array.from(categoryMap.entries())
      .map(([name, value]) => ({ name, value, color: CATEGORY_COLORS[name] || '#64748b' }))
      .sort((a, b) => b.value - a.value);

    // Current month collections
    const currentMonthKey = getMonthKey(today);
    const thisMonthInterest = round2(
      allPayments
        .filter((p) => p.type === 'interest' && getMonthKey(p.date) === currentMonthKey)
        .reduce((s, p) => s + p.amount, 0)
    );
    const thisMonthPrincipal = round2(
      allPayments
        .filter((p) => p.type === 'principal' && getMonthKey(p.date) === currentMonthKey)
        .reduce((s, p) => s + p.amount, 0)
    );

    return {
      activeCount: active.length,
      overdueCount: overdue.length,
      dueSoonCount: dueSoon.length,
      onTrackCount: onTrack.length,
      interestOnlyCount: interestOnly.length,
      settledCount: settled.length,
      activePrincipal,
      originalTotalLent,
      totalPrincipalRepaid,
      totalPendingInterest,
      totalInterestCollected,
      totalAccruedAll,
      monthlyInterestYield,
      annualizedYield,
      weightedRate,
      avgLoanSize,
      principalRecoveryPct,
      interestCollectionRate,
      largestExposure,
      monthlySeries,
      categoryBreakdown,
      thisMonthInterest,
      thisMonthPrincipal,
    };
  }

  // --- Selective Permission-Based Reminder Approvals ---

  /**
   * Computes which opted-in loans currently need YOUR permission to send a reminder.
   * Never sends anything automatically — always waits for explicit user approval.
   */
  function getPendingApprovals(allMetrics, reminders, todayISO) {
    const today = todayISO || getTodayISO();
    const list = [];
    const logs = Array.isArray(reminders) ? reminders : [];

    allMetrics.forEach((m) => {
      if (m.isSettled) return;
      const ar = m.loan.autoRemind;
      if (!ar || !ar.enabled) return;
      if (m.daysUntilDue === null) return;

      const isDueWindow = m.daysUntilDue <= ar.daysBefore;
      if (!isDueWindow) return;

      const loanLogs = logs
        .filter((r) => r.loanId === m.loan.id && r.dueDate === m.nextDueDate)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

      const latest = loanLogs[0] || null;
      if (latest) {
        if (latest.action === 'skipped') return;
        if (latest.action === 'snoozed' && latest.snoozeUntil && latest.snoozeUntil > today) return;
        if (latest.action === 'sent') {
          const sentDate = (latest.createdAt || '').slice(0, 10);
          const daysSince = sentDate ? diffDays(sentDate, today) : 0;
          // For upcoming reminders, don't re-ask before the due date; for overdue, respect repeatDays
          if (m.daysUntilDue > 0 || daysSince < (ar.repeatDays || 3)) return;
        }
      }

      const amountDue = m.pendingInterest > EPS ? m.pendingInterest : m.monthlyInterest;
      const reason = m.daysUntilDue < 0 ? 'overdue' : m.daysUntilDue === 0 ? 'due-today' : 'upcoming';

      list.push({
        loanId: m.loan.id,
        metrics: m,
        channel: ar.channel || 'whatsapp',
        dueDate: m.nextDueDate,
        daysUntilDue: m.daysUntilDue,
        amountDue,
        reason,
        hasPhone: Boolean(m.loan.phone),
        hasEmail: Boolean(m.loan.email),
        lastSentAt: loanLogs.find((r) => r.action === 'sent')?.createdAt || null,
        sortOrder: reason === 'overdue' ? 0 : reason === 'due-today' ? 1 : 2,
      });
    });

    return list.sort((a, b) => a.sortOrder - b.sortOrder || a.daysUntilDue - b.daysUntilDue);
  }

  function buildReminderEmailSubject(metrics) {
    const dueDateStr = metrics.nextDueDate ? formatDisplayDate(metrics.nextDueDate) : 'upcoming';
    return metrics.status === 'overdue'
      ? `Reminder: Pending monthly interest (${formatINR(metrics.pendingInterest)})`
      : `Friendly reminder: Monthly interest due ${dueDateStr}`;
  }

  function buildEmailLink(email, subject, body) {
    const to = encodeURIComponent(String(email || '').trim());
    return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  // --- Notifications Generator ---

  function generateNotifications(allMetrics, settings, todayISO, reminders) {
    const today = todayISO || getTodayISO();
    const dismissed = (settings && settings.dismissedAlerts) || {};
    const items = [];

    // Surface selective approval requests FIRST so the user can approve/skip in 1 tap
    const approvals = getPendingApprovals(allMetrics, reminders, today);
    approvals.forEach((ap) => {
      const m = ap.metrics;
      const key = `approval:${m.loan.id}:${ap.dueDate}:${today}`;
      const chLabel = ap.channel === 'both' ? 'WhatsApp / Email' : ap.channel === 'email' ? 'Email' : 'WhatsApp';
      items.push({
        key,
        loanId: m.loan.id,
        severity: ap.reason === 'overdue' ? 'danger' : 'warning',
        isApproval: true,
        approval: ap,
        title: `Permission needed: Remind ${m.loan.friendName}?`,
        body: `${formatINR(ap.amountDue)} (${ap.reason === 'overdue' ? `${pluralDays(ap.daysUntilDue)} overdue` : ap.reason === 'due-today' ? 'due today' : `due in ${pluralDays(ap.daysUntilDue)}`}) · Ready for ${chLabel}`,
        date: ap.dueDate,
        read: dismissed[key] === today,
        sortOrder: -1,
      });
    });

    allMetrics.forEach((m) => {
      if (m.isSettled) return;
      if (m.status === 'overdue') {
        const key = `overdue:${m.loan.id}:${m.nextDueDate}`;
        items.push({
          key,
          loanId: m.loan.id,
          severity: 'danger',
          title: `${m.loan.friendName} is overdue by ${pluralDays(m.daysUntilDue)}`,
          body: `Pending interest: ${formatINR(m.pendingInterest)} (due ${formatDisplayDate(m.nextDueDate)}).`,
          date: m.nextDueDate,
          read: dismissed[key] === today,
          sortOrder: 0,
        });
      } else if (m.status === 'due-soon') {
        const key = `duesoon:${m.loan.id}:${m.nextDueDate}`;
        const dueLabel = m.daysUntilDue === 0 ? 'Due today' : `Due in ${pluralDays(m.daysUntilDue)}`;
        items.push({
          key,
          loanId: m.loan.id,
          severity: 'warning',
          title: `${m.loan.friendName} — ${dueLabel}`,
          body: `${formatINR(m.pendingInterest > EPS ? m.pendingInterest : m.monthlyInterest)} expected on ${formatDisplayDate(m.nextDueDate)}.`,
          date: m.nextDueDate,
          read: dismissed[key] === today,
          sortOrder: 1,
        });
      } else if (m.status === 'interest-only') {
        const key = `intonly:${m.loan.id}:${m.pendingInterest}`;
        items.push({
          key,
          loanId: m.loan.id,
          severity: 'warning',
          title: `${m.loan.friendName} — interest pending`,
          body: `Principal is cleared, ${formatINR(m.pendingInterest)} interest remains to close this loan.`,
          date: m.nextDueDate,
          read: dismissed[key] === today,
          sortOrder: 2,
        });
      }
    });

    // Gentle backup reminder if user has data and hasn't backed up in 30 days
    if (allMetrics.length > 0) {
      const last = settings && settings.lastBackupAt ? settings.lastBackupAt.slice(0, 10) : null;
      const daysSince = last ? diffDays(last, today) : 999;
      if (daysSince >= 30) {
        const key = `backup:${today.slice(0, 7)}`;
        items.push({
          key,
          loanId: null,
          severity: 'info',
          title: last ? `Backup reminder (${daysSince}d since last)` : 'Save a JSON backup of your ledger',
          body: 'Export a copy from Settings → Data & Backup to keep your records safe across devices.',
          date: today,
          read: dismissed[key] === today,
          sortOrder: 3,
        });
      }
    }

    return items.sort((a, b) => a.sortOrder - b.sortOrder || String(a.date).localeCompare(String(b.date)));
  }

  // --- Reminder Message & Receipt Builders ---

  function buildReminderMessage(metrics, settings, toneOverride) {
    const tone = toneOverride || (settings && settings.reminderTone) || 'friendly';
    const name = metrics.loan.friendName;
    const lender = settings && settings.lenderName ? `– ${settings.lenderName}` : '';
    const upi = settings && settings.upiId ? `\nUPI ID: ${settings.upiId}` : '';

    const amountDue = metrics.pendingInterest > EPS ? metrics.pendingInterest : metrics.monthlyInterest;
    const dueDateStr = metrics.nextDueDate ? formatDisplayDate(metrics.nextDueDate) : 'soon';

    if (metrics.status === 'overdue') {
      if (tone === 'formal') {
        return `Dear ${name},\n\nThis is a reminder that your monthly interest payment of ${formatINR(amountDue)} on the remaining principal of ${formatINR(metrics.remainingPrincipal)} was due on ${dueDateStr} (${pluralDays(metrics.daysUntilDue)} overdue). Kindly arrange payment at your earliest convenience.${upi}\n\nThank you ${lender}`.trim();
      }
      if (tone === 'polite') {
        return `Hi ${name}, hope you're doing well! Just a gentle reminder regarding the pending interest of ${formatINR(amountDue)} (due ${dueDateStr}, ${pluralDays(metrics.daysUntilDue)} overdue) for your ${formatINR(metrics.remainingPrincipal)} balance. Please let me know when you can send it across.${upi}\n\nThanks ${lender}`.trim();
      }
      return `Hey ${name}! Quick reminder — the monthly interest of ${formatINR(amountDue)} (due ${dueDateStr}) is overdue by ${pluralDays(metrics.daysUntilDue)}. Principal balance is ${formatINR(metrics.remainingPrincipal)}. Please ping me once you transfer it!${upi}\n\nThanks ${lender}`.trim();
    }

    if (tone === 'formal') {
      return `Dear ${name},\n\nThis is a courtesy reminder that your upcoming monthly interest payment of ${formatINR(amountDue)} is due on ${dueDateStr}. Remaining principal: ${formatINR(metrics.remainingPrincipal)}.${upi}\n\nBest regards ${lender}`.trim();
    }
    if (tone === 'polite') {
      return `Hi ${name}, hope all is good! Just letting you know the monthly interest of ${formatINR(amountDue)} is coming up on ${dueDateStr} (balance: ${formatINR(metrics.remainingPrincipal)}).${upi}\n\nThank you ${lender}`.trim();
    }
    return `Hey ${name}! Friendly heads-up that the monthly interest of ${formatINR(amountDue)} is due on ${dueDateStr} (balance: ${formatINR(metrics.remainingPrincipal)}).${upi}\n\nThanks ${lender}`.trim();
  }

  function buildReceiptText(payment, metrics, settings) {
    const lender = settings && settings.lenderName ? settings.lenderName : 'PennyWise Ledger';
    const lines = [
      `PAYMENT RECEIPT — ${lender.toUpperCase()}`,
      `--------------------------------`,
      `Receipt ID: ${payment.id}`,
      `Date: ${formatDisplayDate(payment.date)}`,
      `Received From: ${metrics.loan.friendName}`,
      `Payment Type: ${payment.type === 'principal' ? 'Principal Repayment' : 'Interest Payment'}`,
      `Amount Paid: ${formatINR(payment.amount)}`,
      `Method: ${payment.method || 'UPI'}`,
    ];
    if (payment.refId) lines.push(`Reference: ${payment.refId}`);
    if (payment.note) lines.push(`Note: ${payment.note}`);
    lines.push(`--------------------------------`);
    lines.push(`Remaining Principal: ${formatINR(metrics.remainingPrincipal)}`);
    lines.push(`Pending Interest: ${formatINR(metrics.pendingInterest)}`);
    lines.push(`Status: ${metrics.isSettled ? 'Settled' : metrics.badgeText}`);
    return lines.join('\n');
  }

  // --- CSV & File Helpers ---

  function csvCell(val) {
    const str = String(val ?? '');
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function toCSV(headers, rows) {
    const lines = [headers.map(csvCell).join(',')];
    rows.forEach((row) => lines.push(row.map(csvCell).join(',')));
    return `\uFEFF${lines.join('\r\n')}`;
  }

  function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // fallback below
      }
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }

  // --- Salted SHA-256 PIN Security (works on HTTPS, localhost, AND file://) ---

  function generateSalt() {
    if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      global.crypto.getRandomValues(bytes);
      return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
  }

  // Pure JS SHA-256 fallback so PIN hashing works even on file:// where crypto.subtle is unavailable
  function sha256Fallback(ascii) {
    function rightRotate(value, amount) {
      return (value >>> amount) | (value << (32 - amount));
    }
    const maxWord = Math.pow(2, 32);
    let result = '';
    const words = [];
    const asciiBitLength = ascii.length * 8;
    const hash = [];
    const k = [];
    let primeCounter = 0;
    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += '\x80';
    while ((ascii.length % 64) - 56) ascii += '\x00';
    for (let i = 0; i < ascii.length; i++) {
      const j = ascii.charCodeAt(i);
      words[i >> 2] |= j << (((3 - i) % 4) * 8);
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;
    for (let j = 0; j < words.length; ) {
      const w = words.slice(j, (j += 16));
      const oldHash = hash.slice(0);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15];
        const w2 = w[i - 2];
        const a = hash[0];
        const e = hash[4];
        const temp1 =
          hash[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & hash[5]) ^ (~e & hash[6])) +
          k[i] +
          (w[i] =
            i < 16
              ? w[i]
              : (w[i - 16] +
                  (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                  w[i - 7] +
                  (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
                0);
        const temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash.unshift((temp1 + temp2) | 0);
        hash[4] = (hash[4] + temp1) | 0;
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? 0 : '') + b.toString(16);
      }
    }
    return result;
  }

  async function hashPin(pin, salt) {
    const input = `pw_v2:${salt}:${String(pin)}`;
    if (global.crypto && global.crypto.subtle && typeof global.TextEncoder === 'function') {
      try {
        const enc = new TextEncoder().encode(input);
        const buf = await global.crypto.subtle.digest('SHA-256', enc);
        return Array.from(new Uint8Array(buf))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
      } catch {
        // fallback below
      }
    }
    return sha256Fallback(input);
  }

  async function verifyPin(pin, security) {
    if (!security || !security.pinEnabled || !security.pinHash || !security.pinSalt) return true;
    const computed = await hashPin(pin, security.pinSalt);
    return computed === security.pinHash;
  }

  global.PW = global.PW || {};
  global.PW.core = {
    STORAGE_KEY,
    SETTINGS_KEY,
    SNAPSHOT_KEY,
    GUEST_DATA_KEY,
    GUEST_SETTINGS_KEY,
    GUEST_SNAPSHOT_KEY,
    LEGACY_OWNER_KEY,
    EPS,
    setActiveUser,
    getActiveUserId,
    getScopedKeys,
    migrateLegacyDataToUser,
    hasLegacyUnclaimedData,
    CATEGORIES,
    PAYMENT_METHODS,
    DEFAULT_SETTINGS,
    CATEGORY_COLORS,
    round2,
    formatINR,
    formatINRCompact,
    escapeHtml,
    uid,
    getTodayISO,
    formatDateISO,
    parseLocalDate,
    formatDisplayDate,
    formatShortDate,
    formatMonthLabel,
    formatTodayWeekday,
    diffDays,
    addDaysISO,
    daysInMonth,
    addMonthsAnchored,
    getMonthKey,
    getRecentMonthKeys,
    pluralDays,
    getInitials,
    getAvatarPalette,
    normalizePhoneForLink,
    normalizeLoan,
    normalizePayment,
    normalizeReminder,
    normalizeSettings,
    loadData,
    saveData,
    loadSettings,
    saveSettings,
    savePreImportSnapshot,
    loadPreImportSnapshot,
    clearPreImportSnapshot,
    getStorageStats,
    computeLoanMetrics,
    computePortfolioStats,
    getPendingApprovals,
    buildReminderEmailSubject,
    buildEmailLink,
    generateNotifications,
    buildReminderMessage,
    buildReceiptText,
    toCSV,
    downloadFile,
    copyText,
    generateSalt,
    hashPin,
    verifyPin,
  };
})(window);
