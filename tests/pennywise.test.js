/* PennyWise Automated Test Suite (zero dependencies — run with: node tests/pennywise.test.js) */
'use strict';

const fs = require('fs');
const vm = require('vm');
const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');

function createStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key: (i) => Array.from(map.keys())[i] || null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

const sandbox = {
  console,
  Math,
  Date,
  Intl,
  JSON,
  Object,
  Array,
  String,
  Number,
  Boolean,
  RegExp,
  Map,
  Set,
  Error,
  Promise,
  setTimeout,
  clearTimeout,
  navigator: { onLine: true, clipboard: null },
  crypto: {
    getRandomValues: (arr) => { for (let i = 0; i < arr.length; i++) arr[i] = (i * 19 + 7) % 256; return arr; },
  },
  localStorage: createStorage(),
  PW: {},
};
sandbox.window = sandbox;
sandbox.global = sandbox;

vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8'), sandbox, { filename: 'core.js' });
const C = sandbox.PW.core;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

// --- 1. Interest & Decimal Precision ---
test('Minor-unit arithmetic avoids floating-point drift', () => {
  assert.strictEqual(C.addMoney(0.1, 0.2), 0.3);
  assert.strictEqual(C.subMoney(100.1, 0.2), 99.9);
  assert.strictEqual(C.mulPercent(33333.33, 2), 666.67);
});

test('Reducing & flat simple interest calculate accurately', () => {
  const loan = { id: 'l1', friendName: 'A', principal: 10000, rate: 2, startDate: '2026-01-01', interestMode: 'reducing', schedule: 'monthly' };
  const pays = [{ id: 'p1', loanId: 'l1', type: 'principal', amount: 5000, date: '2026-01-15' }];
  const mr = C.computeLoanMetrics(loan, pays, '2026-03-02', 3);
  assert.strictEqual(mr.totalAccrued, 300);
  assert.strictEqual(mr.remainingPrincipal, 5000);
  assert.strictEqual(mr.monthlyInterest, 100);

  const mf = C.computeLoanMetrics({ ...loan, interestMode: 'flat' }, pays, '2026-03-02', 3);
  assert.strictEqual(mf.totalAccrued, 400);
  assert.strictEqual(mf.monthlyInterest, 200);
});

test('Daily pro-rata simple interest across leap year Feb 29', () => {
  const loan = { id: 'l2', friendName: 'B', principal: 30000, rate: 3, startDate: '2024-02-01', interestMode: 'daily', schedule: 'monthly' };
  const mFull = C.computeLoanMetrics(loan, [], '2024-03-01', 3);
  assert.ok(Math.abs(mFull.totalAccrued - 900) <= 0.3, `Expected ~900, got ${mFull.totalAccrued}`);
});

test('Compound interest & Fixed EMI work accurately', () => {
  const comp = { id: 'l3', friendName: 'C', principal: 10000, rate: 10, startDate: '2026-01-01', interestMode: 'compound', schedule: 'monthly' };
  assert.strictEqual(C.computeLoanMetrics(comp, [], '2026-03-02', 3).totalAccrued, 2100);

  const emi = C.calcMonthlyEMI(12000, 2, 12);
  const emiLoan = { id: 'l4', friendName: 'D', principal: 12000, rate: 2, startDate: '2026-01-01', interestMode: 'emi', tenureMonths: 12 };
  const me = C.computeLoanMetrics(emiLoan, [], '2026-02-02', 3);
  assert.strictEqual(me.emiAmount, emi);
  assert.strictEqual(me.accruedCycles[0].interest, 240);
});

// --- 2. Due Dates & Huge Advance Payment Regression (Task 1) ---
test('Task 1: ₹999,999 interest payment on ₹10k @ 2%/mo (3 mo old) is NEVER overdue', () => {
  const loan = { id: 'bug1', friendName: 'Test', principal: 10000, rate: 2, startDate: '2026-09-26', interestMode: 'reducing', schedule: 'monthly' };
  const pays = [{ id: 'p_big', loanId: 'bug1', type: 'interest', amount: 999999, date: '2026-12-26' }];
  const m = C.computeLoanMetrics(loan, pays, '2026-12-26', 3);
  assert.strictEqual(m.pendingInterest, 0);
  assert.strictEqual(m.advanceInterest, 999399);
  assert.strictEqual(m.status, 'on-track', `Expected on-track, got ${m.status} (${m.badgeText})`);
  assert.strictEqual(m.isSettled, false);
  assert.strictEqual(m.nextDueDate, null);
  assert.ok(/Prepaid/i.test(m.badgeText), `Expected Prepaid badge, got ${m.badgeText}`);
});

test('Normal advance payment advances nextDueDate accurately in O(1)', () => {
  const loan = { id: 'adv1', friendName: 'Adv', principal: 10000, rate: 2, startDate: '2026-09-26', interestMode: 'reducing', schedule: 'monthly' };
  // Accrued: 3 months (₹600). Paying ₹1000 = ₹400 advance = 2 full future cycles prepaid (Jan 26 & Feb 26)
  const pays = [{ id: 'pa1', loanId: 'adv1', type: 'interest', amount: 1000, date: '2026-12-26' }];
  const m = C.computeLoanMetrics(loan, pays, '2026-12-26', 3);
  assert.strictEqual(m.pendingInterest, 0);
  assert.strictEqual(m.advanceInterest, 400);
  assert.strictEqual(m.status, 'on-track');
  assert.strictEqual(m.nextDueDate, '2027-03-26');
});

test('0% rate loan stays on-track with next scheduled date', () => {
  const loan = { id: 'z1', friendName: 'Zero', principal: 10000, rate: 0, startDate: '2026-09-26', interestMode: 'reducing', schedule: 'monthly' };
  const m = C.computeLoanMetrics(loan, [], '2026-12-26', 3);
  assert.strictEqual(m.pendingInterest, 0);
  assert.strictEqual(m.status, 'on-track');
  assert.strictEqual(m.nextDueDate, '2027-01-26');
});

// --- 3. Payments, Reversals, Duplicates & Overpayment Checks (Task 2) ---
test('Reversed payments stay in history but are excluded from totals', () => {
  const loan = { id: 'rev1', friendName: 'Rev', principal: 10000, rate: 2, startDate: '2026-01-01' };
  const pays = [
    { id: 'r1', loanId: 'rev1', type: 'interest', amount: 200, date: '2026-02-01', reversed: false },
    { id: 'r2', loanId: 'rev1', type: 'interest', amount: 200, date: '2026-02-02', reversed: true },
  ];
  const m = C.computeLoanMetrics(loan, pays, '2026-02-05', 3);
  assert.strictEqual(m.payments.length, 2);
  assert.strictEqual(m.totalInterestPaid, 200);
});

test('Duplicate payment detection ignores reversed entries and edited self', () => {
  const pays = [
    { id: 'd1', loanId: 'l1', type: 'interest', amount: 500, date: '2026-05-01', reversed: false },
    { id: 'd2', loanId: 'l1', type: 'interest', amount: 500, date: '2026-05-02', reversed: true },
  ];
  assert.strictEqual(C.findDuplicatePayments(pays, { loanId: 'l1', type: 'interest', amount: 500, date: '2026-05-01' }).length, 1);
  assert.strictEqual(C.findDuplicatePayments(pays, { loanId: 'l1', type: 'interest', amount: 500, date: '2026-05-01' }, 'd1').length, 0);
  assert.strictEqual(C.findDuplicatePayments(pays, { loanId: 'l1', type: 'interest', amount: 500, date: '2026-05-02' }).length, 0);
});

test('Task 2: checkOverpayment flags payments far above due amount', () => {
  const m = { pendingInterest: 200, monthlyInterest: 200, pendingPenalty: 50 };
  assert.strictEqual(C.checkOverpayment('interest', 200, m), null);
  assert.strictEqual(C.checkOverpayment('interest', 600, m), null);
  assert.strictEqual(C.checkOverpayment('interest', 601, m).kind, 'interest-high');
  assert.strictEqual(C.checkOverpayment('interest', 999999, m).kind, 'interest-high');
  assert.strictEqual(C.checkOverpayment('interest', 100, { pendingInterest: 0, monthlyInterest: 0 }).kind, 'interest-no-due');

  assert.strictEqual(C.checkOverpayment('penalty', 100, m), null);
  assert.strictEqual(C.checkOverpayment('penalty', 101, m).kind, 'penalty-high');
  assert.strictEqual(C.checkOverpayment('penalty', 50, { pendingPenalty: 0 }).kind, 'penalty-no-due');
});

// --- 4. Loan Sanity Warnings (Task 4) ---
test('Task 4: checkLoanWarnings flags 0% rate and start dates > 30 days in future', () => {
  assert.strictEqual(C.checkLoanWarnings(2, '2026-12-26', '2026-12-26', 30).length, 0);
  assert.strictEqual(C.checkLoanWarnings(2, '2027-01-25', '2026-12-26', 30).length, 0); // exactly 30 days
  assert.strictEqual(C.checkLoanWarnings(0, '2026-12-26', '2026-12-26', 30).length, 1);
  assert.strictEqual(C.checkLoanWarnings(2, '2027-02-15', '2026-12-26', 30).length, 1);
  assert.strictEqual(C.checkLoanWarnings(0, '2027-02-15', '2026-12-26', 30).length, 2);
});

// --- 5. CSV Formula Injection Protection (Task 3) ---
test('Task 3: csvCell neutralises formula prefixes and preserves real numbers', () => {
  // Real finite numbers remain unprefixed numeric strings
  assert.strictEqual(C.csvCell(0), '0');
  assert.strictEqual(C.csvCell(-50), '-50');
  assert.strictEqual(C.csvCell(1234.56), '1234.56');

  // Formula-triggering text values are prefixed with '
  assert.strictEqual(C.csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.strictEqual(C.csvCell('+1+1'), "'+1+1");
  assert.strictEqual(C.csvCell('-1+1'), "'-1+1");
  assert.strictEqual(C.csvCell('@cmd'), "'@cmd");
  assert.strictEqual(C.csvCell('\tfoo'), "'\tfoo");
  assert.strictEqual(C.csvCell('\rbar'), "\"'\rbar\"");

  // Quotes and commas are still RFC-4180 escaped after prefixing
  assert.strictEqual(C.csvCell('=HYPERLINK("http://x","y")'), "\"'=HYPERLINK(\"\"http://x\"\",\"\"y\"\")\"");
  assert.strictEqual(C.csvCell('Rohan, Sharma'), '"Rohan, Sharma"');
  assert.strictEqual(C.csvCell('Normal text'), 'Normal text');
});

test('toCSV preserves BOM and applies csvCell to headers and rows', () => {
  const out = C.toCSV(['Name', 'Amount'], [['=BAD()', -250]]);
  assert.ok(out.startsWith('\uFEFF'));
  assert.ok(out.includes("'=BAD(),-250"));
});

// --- 6. PIN Security (Task 5) ---
test('Task 5: PIN lockout exponential backoff & timingSafeEqual', () => {
  assert.strictEqual(C.getPinLockoutMs(0), 0);
  assert.strictEqual(C.getPinLockoutMs(4), 0);
  assert.strictEqual(C.getPinLockoutMs(5), 30000);
  assert.strictEqual(C.getPinLockoutMs(6), 60000);
  assert.strictEqual(C.getPinLockoutMs(7), 120000);
  assert.strictEqual(C.getPinLockoutMs(20), 15 * 60 * 1000);

  assert.strictEqual(C.timingSafeEqual('abc123', 'abc123'), true);
  assert.strictEqual(C.timingSafeEqual('abc123', 'abc124'), false);
  assert.strictEqual(C.timingSafeEqual('abc', 'abcd'), false);

  const s1 = C.generateSalt();
  assert.strictEqual(s1.length, 32);
});

(async () => {
  // Legacy SHA-256 backwards compatibility check
  const salt = '0102030405060708090a0b0c0d0e0f10';
  const legacyHash = await C.hashPin('1234', salt);
  const legacySec = { pinEnabled: true, pinSalt: salt, pinHash: legacyHash, pinLength: 4, pinAlgo: 'sha256' };
  assert.strictEqual(await C.verifyPin('1234', legacySec), true);
  assert.strictEqual(await C.verifyPin('9999', legacySec), false);
  passed++;
  console.log('PASS: Task 5: Legacy salted SHA-256 PIN remains backwards-compatible');

  // normalizeSettings preserves new security defaults cleanly
  const norm = C.normalizeSettings({ security: { pinEnabled: true, pinSalt: salt, pinHash: legacyHash } });
  assert.strictEqual(norm.security.pinAlgo, 'sha256');
  assert.strictEqual(norm.security.failedAttempts, 0);
  assert.strictEqual(norm.security.lockoutUntil, 0);
  passed++;
  console.log('PASS: Task 5: normalizeSettings preserves legacy PIN and defaults lockout state');

  // --- 7. Auth & Login Helpers ---
  const syncSandbox = {
    console, Math, Date, JSON, Object, Array, String, Number, Boolean, RegExp, Map, Set, Error, Promise,
    setTimeout, clearTimeout,
    navigator: { onLine: true },
    location: { protocol: 'https:', origin: 'https://dodlayeshwanth-max.github.io', pathname: '/pennywise/' },
    localStorage: createStorage(),
    PW: { cloudConfig: { url: 'https://obiwbblxedkapmdkmfzy.supabase.co', anonKey: 'sb_publishable_test' } },
  };
  syncSandbox.window = syncSandbox;
  syncSandbox.global = syncSandbox;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/sync.js'), 'utf8'), syncSandbox, { filename: 'sync.js' });
  const SYNC = syncSandbox.PW.sync;

  assert.strictEqual(SYNC.normalizeEmail('  User@Example.COM '), 'user@example.com');
  assert.strictEqual(SYNC.getAuthRedirectUrl(), 'https://dodlayeshwanth-max.github.io/pennywise/');
  assert.ok(/confirm your email/i.test(SYNC.formatAuthError({ message: 'Email not confirmed' })));
  assert.ok(/Incorrect email or password/i.test(SYNC.formatAuthError({ message: 'Invalid login credentials' })));
  assert.ok(/Too many emails/i.test(SYNC.formatAuthError({ message: 'email rate limit exceeded' })));
  assert.ok(/already exists/i.test(SYNC.formatAuthError({ message: 'User already registered' })));
  assert.ok(/not enabled in Supabase/i.test(SYNC.formatAuthError({ message: 'Unsupported provider: provider is not enabled' })));
  assert.strictEqual(typeof SYNC.signInWithGoogle, 'function');
  assert.strictEqual(typeof SYNC.refreshPortalSnapshots, 'function');
  passed++;
  console.log('PASS: Auth helpers normalize email, build clean redirect URL, and map Supabase errors');

  // --- 8. v6 Features: UPI Link, Proof URL Sanitization, Theme Normalization ---
  const upi = C.buildUpiLink('yash@okaxis', 'PennyWise', 500, 'Loan interest');
  assert.ok(upi.startsWith('upi://pay?pa=yash%40okaxis'));
  assert.ok(upi.includes('am=500.00'));
  assert.strictEqual(C.buildUpiLink('not-a-upi', 'Test', 100, ''), '');

  assert.strictEqual(C.sanitizeProofUrl('javascript:alert(1)'), '');
  assert.strictEqual(C.sanitizeProofUrl('data:image/svg+xml;base64,PHN2Zz4='), '');
  assert.ok(C.sanitizeProofUrl('data:image/jpeg;base64,/9j/4AAQ') === 'data:image/jpeg;base64,/9j/4AAQ');
  assert.strictEqual(C.sanitizeProofUrl('https://example.com/receipt.jpg'), 'https://example.com/receipt.jpg');

  assert.strictEqual(C.normalizeSettings({ theme: 'dark' }).theme, 'dark');
  assert.strictEqual(C.normalizeSettings({ theme: 'invalid' }).theme, 'light');
  passed++;
  console.log('PASS: v6 UPI links, proof screenshot sanitization, and theme normalization');

  console.log(`\nALL ${passed} PENNYWISE TESTS PASSED!`);
})().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
