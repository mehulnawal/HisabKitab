import test from 'node:test';
import assert from 'node:assert/strict';
import { toPaise, money, normalizeName, nameKey, validateRecord, effects, effectDifference, summarize, periodBounds, displayDate, pendingCreditByParty, outstandingByEntity, cashMovement, businessDetails } from '../src/finance.js';

const row = (type, amount, extra = {}) => ({ type, amount, date: '2026-01-15', ...extra });
const sale = (amount, paid, extra = {}) => row('sale', amount, { paid, entityId: 'p', accountId: 'cash', ...extra });
const purchase = (amount, paid, extra = {}) => row('purchase', amount, { paid, entityId: 'v', accountId: 'cash', ...extra });
const balance = records => records.reduce((n, r) => n + (effects(r).accounts.cash || 0), 0);

test('money is stored in integer paise and names are normalized', () => {
  assert.equal(toPaise('123.45'), 12345);
  assert.equal(toPaise('0.1'), 10);
  for (const s of ['-1', '1.001', 'abc', '', '1e3']) assert.throws(() => toPaise(s));
  assert.equal(normalizeName('  ACME   Shop '), 'acme shop');
  assert.equal(nameKey('  ACME   Shop '), nameKey('acme shop'));
  assert.notEqual(nameKey('ACME Shop'), nameKey('ACME/Shop'));
  assert.match(money(123456), /1,234.56/);
});
test('fully paid, unpaid and partially paid sales', () => {
  const rows = [sale(100000, 100000), sale(100000, 0), sale(100000, 40000)];
  rows.forEach(validateRecord);
  assert.deepEqual(effects(rows[2]).parties.p, { sales: 100000, payments: 40000, pending: 60000 });
  const s = summarize(rows);
  assert.equal(s.sales, 300000); assert.equal(s.received, 140000); assert.equal(s.receivable, 160000);
  assert.equal(balance(rows), 140000);
});
test('partial and full receipts reduce pending without adding sales', () => {
  const rows = [sale(100000, 40000), row('receipt', 20000, { entityId: 'p', accountId: 'cash' }),
    row('receipt', 40000, { entityId: 'p', accountId: 'cash' })];
  const s = summarize(rows);
  assert.equal(s.sales, 100000); assert.equal(s.received, 100000); assert.equal(s.receivable, 0);
});
test('paid, credit and initially paid purchases plus vendor payments', () => {
  const rows = [purchase(100000, 100000), purchase(100000, 0), purchase(100000, 40000),
    row('vendorPayment', 20000, { entityId: 'v', accountId: 'cash' }),
    row('vendorPayment', 140000, { entityId: 'v', accountId: 'cash' })];
  rows.slice(0, 3).forEach(validateRecord);
  const s = summarize(rows);
  assert.equal(s.purchases, 300000); assert.equal(s.paidVendors, 300000);
  assert.equal(s.payable, 0); assert.equal(s.businessExpenses, 0); assert.equal(balance(rows), -300000);
  assert.equal(s.businessResult, -300000);
});
test('expenses, opening and transfers stay separate from sales and purchases', () => {
  const rows = [row('opening', 100000, { accountId: 'cash' }),
    row('businessExpense', 10000, { accountId: 'cash', entityId: 'b', businessCategoryName: 'Rent' }),
    row('householdExpense', 5000, { accountId: 'cash', entityId: 'h' }),
    row('transfer', 20000, { accountId: 'cash', toAccountId: 'bank' })];
  rows.forEach(validateRecord);
  const s = summarize(rows);
  assert.equal(s.sales, 0); assert.equal(s.purchases, 0);
  assert.equal(s.businessFlow, -10000); assert.equal(s.overallFlow, -15000);
  assert.equal(s.closing, 85000); assert.equal(balance(rows), 65000);
  assert.deepEqual(effects(rows[3]).accounts, { cash: -20000, bank: 20000 });
});
test('editing and voiding reverse every financial effect', () => {
  const old = sale(100000, 40000);
  const next = sale(120000, 50000, { entityId: 'q', accountId: 'bank' });
  const diff = effectDifference(old, next);
  assert.equal(diff.accounts.cash, -40000); assert.equal(diff.accounts.bank, 50000);
  assert.deepEqual(diff.parties.p, { sales: -100000, payments: -40000, pending: -60000 });
  assert.deepEqual(diff.parties.q, { sales: 120000, payments: 50000, pending: 70000 });
  assert.equal(effectDifference(old, { ...old, voided: true }).accounts.cash, -40000);
  assert.equal(summarize([{ ...old, voided: true }]).sales, 0);
});
test('backdated entries and month-end carry-forward use actual dates', () => {
  const rows = [sale(100000, 40000, { date: '2025-12-31' }),
    row('receipt', 20000, { entityId: 'p', accountId: 'cash', date: '2026-01-01' }),
    row('householdExpense', 5000, { entityId: 'h', accountId: 'cash', date: '2026-01-31' })];
  const s = summarize(rows, '2026-01-01', '2026-01-31');
  assert.equal(s.sales, 0); assert.equal(s.received, 20000); assert.equal(s.receivable, 40000);
  assert.equal(s.opening, 40000); assert.equal(s.closing, 55000);
  assert.deepEqual(periodBounds('month', '2024-02-01'), ['2024-02-01', '2024-02-29']);
  assert.deepEqual(periodBounds('year', '2026-12-31'), ['2026-01-01', '2026-12-31']);
  assert.equal(displayDate('2026-01-31'), '31/01/2026');
});
test('invalid and excessive payments and transfers are rejected', () => {
  assert.throws(() => validateRecord(sale(100, 101)));
  assert.throws(() => validateRecord(sale(100, -1)));
  assert.throws(() => validateRecord(sale(100, 100, { accountId: '' })));
  assert.throws(() => validateRecord(row('transfer', 100, { accountId: 'a', toAccountId: 'a' })));
  assert.throws(() => validateRecord(row('receipt', 0, { accountId: 'a', entityId: 'p' })));
  assert.throws(() => validateRecord(sale(100, 0, { date: '2026-02-31' })));
});
test('pending credit overview applies receipts to oldest sales first', () => {
  const rows = [
    sale(10000, 0, { id: 'a', date: '2026-01-01' }),
    sale(20000, 5000, { id: 'b', date: '2026-02-01' }),
    row('receipt', 12000, { entityId: 'p', date: '2026-02-02' }),
    sale(50000, 0, { id: 'future', entityId: 'q', date: '2026-03-01' }),
  ];
  assert.deepEqual(pendingCreditByParty(rows, '2026-02-28'), [
    { id: 'p', pending: 13000, credits: [{ id: 'b', date: '2026-02-01', original: 15000, pending: 13000 }] },
  ]);
});
test('household income increases cash without increasing business sales', () => {
  const income = row('householdIncome', 25000, { accountId: 'cash' });
  validateRecord(income);
  const s = summarize([income]);
  assert.equal(s.sales, 0);
  assert.equal(s.householdIncome, 25000);
  assert.equal(s.overallFlow, 25000);
  assert.equal(effects(income).accounts.cash, 25000);
});
test('linked receipts and vendor payments settle only the selected transaction', () => {
  const sales = [
    sale(10000, 0, { id: 's1', date: '2026-01-01' }),
    sale(20000, 0, { id: 's2', date: '2026-01-02' }),
    row('receipt', 5000, { id: 'r1', entityId: 'p', referenceId: 's2', accountId: 'cash', date: '2026-01-03' }),
  ];
  const credit = outstandingByEntity(sales, 'party', '2026-01-31', true)[0];
  assert.deepEqual(credit.credits.map(c => [c.id, c.pending]), [['s1', 10000], ['s2', 15000]]);
  assert.throws(() => outstandingByEntity([...sales, row('receipt', 16000, {
    entityId: 'p', referenceId: 's2', date: '2026-01-04',
  })], 'party', '2026-01-31', true));
  const buys = [purchase(10000, 0, { id: 'v1' }), row('vendorPayment', 4000, {
    entityId: 'v', referenceId: 'v1', accountId: 'cash', date: '2026-01-16',
  })];
  assert.equal(outstandingByEntity(buys, 'vendor', '2026-01-31', true)[0].pending, 6000);
  assert.equal(cashMovement(sales[2]), 5000);
  assert.equal(cashMovement(sales[0]), 0);
});

test('legacy business entries default to purchases without changing cash movement', () => {
  const old = row('businessExpense', 12000, { entityId: 'atta', accountId: 'cash' });
  assert.deepEqual(businessDetails(old, [{ id: 'atta', name: 'Atta' }]), { category: 'Purchases', item: 'Atta', vendorId: undefined });
  assert.equal(businessDetails(old, [{ id: 'atta', name: 'Trader' }], [{ id: 'v', name: 'Trader' }]).vendorId, 'v');
  const totals = summarize([old]);
  assert.equal(totals.purchases, 12000);
  assert.equal(totals.businessExpenses, 0);
  assert.equal(totals.overallFlow, -12000);
  assert.equal(cashMovement(old), -12000);
});
