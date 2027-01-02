export const TYPES = {
  sale: 'Sale',
  householdIncome: 'Household income',
  purchase: 'Purchase',
  receipt: 'Payment received',
  vendorPayment: 'Vendor payment',
  businessExpense: 'Business expense',
  householdExpense: 'Household expense',
  transfer: 'Account transfer',
  opening: 'Opening balance',
};

export function today() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date()).reduce((a, p) => ({ ...a, [p.type]: p.value }), {});
}
export function todayISO() {
  const { year, month, day } = today();
  return `${year}-${month}-${day}`;
}
export function displayDate(date) {
  return date ? date.split('-').reverse().join('/') : '—';
}
export function toPaise(value) {
  const s = String(value ?? '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error('Enter a valid amount with up to two decimal places.');
  const [whole, fraction = ''] = s.split('.');
  const n = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(n) || n > 100000000000) throw new Error('Amount is too large.');
  return n;
}
export function money(paise = 0) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: paise % 100 ? 2 : 0 }).format(paise / 100);
}
export const normalizeName = s => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-IN');
export const cleanName = s => s.trim().replace(/\s+/g, ' ');
// Older business expenses stored the item in the category field.
export function businessDetails(record, categories = [], vendors = []) {
  const oldName = categories.find(c => c.id === record.entityId)?.name || '';
  const vendor = vendors.find(v => normalizeName(v.name) === normalizeName(oldName));
  if (record.type === 'purchase') return { category: 'Purchases', item: record.itemName || '' };
  if (record.type !== 'businessExpense') return { category: '', item: '' };
  return record.businessCategoryName
    ? { category: record.businessCategoryName, item: record.itemName || '' }
    : { category: 'Purchases', item: record.itemName || (vendor ? '' : oldName), vendorId: vendor?.id };
}
export const isBusinessPurchase = r => r.type === 'purchase' || (r.type === 'businessExpense' && !r.businessCategoryName);
// URL-safe IDs also work on a phone visiting a local HTTP development server.
export function nameKey(name) {
  const bytes = new TextEncoder().encode(normalizeName(name));
  return 'n_' + btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function validateRecord(r) {
  if (!TYPES[r.type]) throw new Error('Choose a transaction type.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || !Number.isFinite(Date.parse(r.date)) ||
      new Date(r.date).toISOString().slice(0, 10) !== r.date) throw new Error('Choose a valid date.');
  if (!Number.isSafeInteger(r.amount) || r.amount <= 0 || r.amount > 100000000000) throw new Error('Amount must be greater than zero.');
  if (['sale', 'purchase'].includes(r.type)) {
    if (!r.entityId) throw new Error('Select a party or vendor.');
    if (!Number.isSafeInteger(r.paid) || r.paid < 0 || r.paid > r.amount) throw new Error('Payment cannot exceed the total amount.');
    if (r.paid && !r.accountId) throw new Error('Select a payment account.');
  } else if (r.type === 'transfer') {
    if (!r.accountId || !r.toAccountId || r.accountId === r.toAccountId) throw new Error('Choose two different accounts.');
  } else if (!r.accountId) throw new Error('Select an account.');
  if (['receipt', 'vendorPayment', 'businessExpense', 'householdExpense'].includes(r.type) && !r.entityId)
    throw new Error('Select a party, vendor or category.');
  if (r.referenceId && !['receipt', 'vendorPayment'].includes(r.type)) throw new Error('Invalid payment reference.');
}

// Signed effects on materialized balances. Voided records have no effect.
export function effects(r) {
  const result = { accounts: {}, parties: {}, vendors: {} };
  if (!r || r.voided) return result;
  const account = (id, n) => { if (id && n) result.accounts[id] = (result.accounts[id] || 0) + n; };
  const entity = (group, id, totals) => { if (id) result[group][id] = totals; };
  const { type, amount, paid = 0, entityId, accountId, toAccountId } = r;
  if (type === 'sale') {
    account(accountId, paid);
    entity('parties', entityId, { sales: amount, payments: paid, pending: amount - paid });
  } else if (type === 'purchase') {
    account(accountId, -paid);
    entity('vendors', entityId, { purchases: amount, payments: paid, pending: amount - paid });
  } else if (type === 'receipt') {
    account(accountId, amount);
    entity('parties', entityId, { sales: 0, payments: amount, pending: -amount });
  } else if (type === 'vendorPayment') {
    account(accountId, -amount);
    entity('vendors', entityId, { purchases: 0, payments: amount, pending: -amount });
  } else if (type === 'transfer') {
    account(accountId, -amount); account(toAccountId, amount);
  } else if (type === 'opening' || type === 'householdIncome') account(accountId, amount);
  else if (['businessExpense', 'householdExpense'].includes(type)) account(accountId, -amount);
  return result;
}

export function effectDifference(before, after) {
  const a = effects(before), b = effects(after), out = { accounts: {}, parties: {}, vendors: {} };
  for (const group of Object.keys(out)) {
    for (const id of new Set([...Object.keys(a[group]), ...Object.keys(b[group])])) {
      if (group === 'accounts') out[group][id] = (b[group][id] || 0) - (a[group][id] || 0);
      else {
        const old = a[group][id] || {}, next = b[group][id] || {};
        out[group][id] = Object.fromEntries([...new Set([...Object.keys(old), ...Object.keys(next)])]
          .map(k => [k, (next[k] || 0) - (old[k] || 0)]));
      }
    }
  }
  return out;
}

export function summarize(records, start = '', end = '9999-12-31') {
  const s = { sales: 0, creditSales: 0, received: 0, purchases: 0, paidVendors: 0,
    businessExpenses: 0, householdExpenses: 0, householdIncome: 0, receivable: 0, payable: 0,
    opening: 0, closing: 0, businessFlow: 0, overallFlow: 0, businessResult: 0 };
  for (const r of records) {
    if (r.voided || r.date > end) continue;
    const e = effects(r);
    const cash = Object.values(e.accounts).reduce((a, b) => a + b, 0);
    s.closing += cash;
    for (const v of Object.values(e.parties)) s.receivable += v.pending;
    for (const v of Object.values(e.vendors)) s.payable += v.pending;
    if (r.date < start) { s.opening += cash; continue; }
    if (r.type === 'sale') { s.sales += r.amount; s.received += r.paid; if (r.paid < r.amount) s.creditSales += r.amount; }
    if (r.type === 'receipt') s.received += r.amount;
    if (r.type === 'purchase') { s.purchases += r.amount; s.paidVendors += r.paid; }
    if (r.type === 'vendorPayment') s.paidVendors += r.amount;
    if (r.type === 'businessExpense' && isBusinessPurchase(r)) { s.purchases += r.amount; s.paidVendors += r.amount; }
    else if (r.type === 'businessExpense') s.businessExpenses += r.amount;
    if (r.type === 'householdExpense') s.householdExpenses += r.amount;
    if (r.type === 'householdIncome') s.householdIncome += r.amount;
  }
  s.businessFlow = s.received - s.paidVendors - s.businessExpenses;
  s.overallFlow = s.businessFlow + s.householdIncome - s.householdExpenses;
  s.businessResult = s.sales - s.purchases - s.businessExpenses;
  return s;
}

export function periodBounds(mode, anchor = todayISO()) {
  const [y, m] = anchor.split('-').map(Number);
  if (mode === 'day') return [anchor, anchor];
  if (mode === 'year') return [`${y}-01-01`, `${y}-12-31`];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [`${y}-${String(m).padStart(2, '0')}-01`, `${y}-${String(m).padStart(2, '0')}-${last}`];
}

// Older payments without a reference are allocated oldest first. New payments
// can explicitly target a particular sale or purchase.
export function outstandingByEntity(records, kind = 'party', asOf = todayISO(), strict = false) {
  const saleType = kind === 'party' ? 'sale' : 'purchase';
  const paymentType = kind === 'party' ? 'receipt' : 'vendorPayment';
  const parties = new Map();
  const rows = records.filter(r => !r.voided && r.date <= asOf && [saleType, paymentType].includes(r.type))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.type === b.type ? (a.createdAt || '').localeCompare(b.createdAt || '') : a.type === saleType ? -1 : 1));
  for (const r of rows) {
    if (!parties.has(r.entityId)) parties.set(r.entityId, []);
    const credits = parties.get(r.entityId);
    if (r.type === saleType && r.amount > r.paid)
      credits.push({ id: r.id, date: r.date, original: r.amount - r.paid, pending: r.amount - r.paid });
    if (r.type === paymentType) {
      let remaining = r.amount;
      const targets = r.referenceId ? credits.filter(c => c.id === r.referenceId) : credits;
      for (const credit of targets) {
        const applied = Math.min(remaining, credit.pending);
        credit.pending -= applied; remaining -= applied;
        if (!remaining) break;
      }
      if (strict && remaining > 0) throw new Error('Payment exceeds the pending amount of its linked transaction, or the transaction was changed.');
    }
  }
  return [...parties].map(([id, credits]) => {
    const open = credits.filter(c => c.pending > 0);
    return { id, credits: open, pending: open.reduce((n, c) => n + c.pending, 0) };
  }).filter(p => p.pending > 0).sort((a, b) => b.pending - a.pending);
}
export function pendingCreditByParty(records, asOf = todayISO()) {
  return outstandingByEntity(records, 'party', asOf);
}

export function cashMovement(record) {
  if (!record || record.voided || record.type === 'opening' || record.type === 'transfer') return 0;
  return Object.values(effects(record).accounts).reduce((a, b) => a + b, 0);
}
