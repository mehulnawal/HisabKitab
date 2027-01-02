import {
  collection, doc, getDocsFromServer, query, orderBy, limit, startAfter,
  runTransaction, serverTimestamp, getDocFromServer, where,
} from 'firebase/firestore';
import { db, authorizedUid } from './firebase.js';
import { cleanName, normalizeName, nameKey, validateRecord, effectDifference, effects, outstandingByEntity } from './finance.js';

const groups = ['transactions', 'accounts', 'parties', 'vendors', 'businessExpenseCategories', 'householdExpenseCategories'];
const ref = (group, id) => doc(db, 'users', authorizedUid, group, id);
const col = group => collection(db, 'users', authorizedUid, group);
const uuid = () => {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
};
const nameId = nameKey;
export async function loadData() {
  const entries = await Promise.all(groups.map(async group => {
    const rows = [];
    let last;
    do {
      const constraints = [orderBy('__name__'), limit(300)];
      if (last) constraints.push(startAfter(last));
      const page = await getDocsFromServer(query(col(group), ...constraints));
      rows.push(...page.docs.map(d => ({ ...d.data(), id: d.id })));
      last = page.docs.length === 300 ? page.docs.at(-1) : null;
    } while (last);
    return [group, rows];
  }));
  return Object.fromEntries(entries);
}
function requireOnline() {
  if (!navigator.onLine) throw new Error('Connect to the internet before saving financial changes.');
}
export function newId() { return uuid(); }

// All balance changes, the record and its audit entry commit together.
export async function saveRecord(input, { id, expectedRevision } = {}) {
  requireOnline();
  const recordId = id || uuid();
  const r = { ...input };
  if (r.vendorName) {
    r.vendorName = cleanName(r.vendorName);
    if (!r.vendorName || r.vendorName.length > 100) throw new Error('Enter a valid vendor name.');
    r.vendorId = nameId(r.vendorName);
  }
  if (['receipt', 'vendorPayment'].includes(r.type) && expectedRevision == null && !r.referenceId) {
    throw new Error('Open the customer or vendor and select the specific entry to record a payment.');
  }
  const entityGroup = { sale: 'parties', receipt: 'parties', purchase: 'vendors', vendorPayment: 'vendors',
    businessExpense: 'businessExpenseCategories', householdExpense: 'householdExpenseCategories' }[r.type];
  if (r.entityName && entityGroup) {
    const name = cleanName(r.entityName);
    if (!name || name.length > 100) throw new Error('Enter a name of up to 100 characters.');
    r.entityId = await nameId(name);
    r.entityName = name;
  }
  validateRecord(r);
  return commitRecord(recordId, r, expectedRevision, entityGroup);
}
export async function voidRecord(record) {
  requireOnline();
  return commitRecord(record.id, { ...record, voided: true }, record.revision);
}
async function commitRecord(id, input, expectedRevision, entityGroup) {
  const auditId = uuid();
  // Check dated balances before the atomic commit. Entity versions detect changes
  // made while the history was being read.
  const priorSnap = expectedRevision != null ? await getDocFromServer(ref('transactions', id)) : null;
  const prior = priorSnap?.exists() ? { ...priorSnap.data(), id } : null;
  const checks = new Map();
  const groupOf = r => ['sale', 'receipt'].includes(r?.type) ? 'parties'
    : ['purchase', 'vendorPayment'].includes(r?.type) ? 'vendors' : null;
  if (expectedRevision != null || ['receipt', 'vendorPayment'].includes(input.type)) {
    for (const item of [prior, input]) {
      const group = groupOf(item);
      if (!group || !item.entityId) continue;
      const key = group + '/' + item.entityId;
      if (checks.has(key)) continue;
      const entity = await getDocFromServer(ref(group, item.entityId));
      const history = await getDocsFromServer(query(col('transactions'), where('entityId', '==', item.entityId)));
      const rows = history.docs.map(d => ({ ...d.data(), id: d.id }))
        .filter(r => groupOf(r) === group && r.id !== id && !r.voided);
      if (!input.voided && groupOf(input) === group && input.entityId === item.entityId)
        rows.push({ ...input, id, createdAt: prior?.createdAt || new Date().toISOString() });
      outstandingByEntity(rows, group === 'parties' ? 'party' : 'vendor', '9999-12-31', true);
      const daily = new Map();
      for (const row of rows) {
        const amount = effects(row)[group][item.entityId]?.pending || 0;
        daily.set(row.date, (daily.get(row.date) || 0) + amount);
      }
      let pending = 0;
      for (const [, amount] of [...daily].sort(([a], [b]) => a.localeCompare(b))) {
        pending += amount;
        if (pending < 0) throw new Error('This change would make the pending amount negative on a transaction date.');
      }
      checks.set(key, { version: entity.exists() ? entity.data().version || 0 : null,
        lastDate: [...daily.keys()].sort().at(-1) || '' });
    }
  }
  return runTransaction(db, async tx => {
    const recordRef = ref('transactions', id);
    const snapshot = await tx.get(recordRef);
    const before = snapshot.exists() ? { ...snapshot.data(), id } : null;
    if (before && expectedRevision == null) return { record: before, changes: {} };
    if (expectedRevision != null && (!before || before.revision !== expectedRevision))
      throw new Error('This record changed elsewhere. Refresh and try again.');
    if (before?.voided) throw new Error('A voided record cannot be changed.');
    const now = new Date().toISOString();
    const after = { ...input, id, revision: (before?.revision || 0) + 1, voided: Boolean(input.voided),
      createdAt: before?.createdAt || now, updatedAt: now };
    delete after.entityName;
    delete after.vendorName;
    const diff = effectDifference(before, after);
    const requests = [];
    for (const group of ['accounts', 'parties', 'vendors']) {
      for (const [key, delta] of Object.entries(diff[group])) requests.push({ group, key, delta });
    }
    if (entityGroup && input.entityName && !requests.some(q => q.group === entityGroup && q.key === input.entityId))
      requests.push({ group: entityGroup, key: input.entityId, delta: null });
    if (input.vendorId && input.vendorName && !requests.some(q => q.group === 'vendors' && q.key === input.vendorId))
      requests.push({ group: 'vendors', key: input.vendorId, delta: null });
    const reads = await Promise.all(requests.map(q => tx.get(ref(q.group, q.key))));
    const changes = {};
    requests.forEach(({ group, key, delta }, i) => {
      const snap = reads[i];
      if (!snap.exists() && group === 'accounts') throw new Error('Account no longer exists.');
      if (!snap.exists() && !(group === entityGroup && input.entityName) && !(group === 'vendors' && key === input.vendorId && input.vendorName))
        throw new Error('Select an existing party or vendor.');
      const old = snap.exists() ? snap.data() : {
        name: group === 'vendors' && key === input.vendorId ? input.vendorName : input.entityName,
        normalizedName: normalizeName(group === 'vendors' && key === input.vendorId ? input.vendorName : input.entityName),
        ...(group === 'parties' ? { sales: 0, payments: 0, pending: 0 } : {}),
        ...(group === 'vendors' ? { purchases: 0, payments: 0, pending: 0 } : {}),
      };
      const check = checks.get(group + '/' + key);
      if (check && (snap.exists() ? old.version || 0 : null) !== check.version)
        throw new Error('This balance changed elsewhere. Refresh and try again.');
      const next = { ...old, id: key };
      if (group === 'accounts') next.balance = (old.balance || 0) + delta;
      else if (delta) {
        for (const [field, value] of Object.entries(delta)) next[field] = (old[field] || 0) + value;
        if (next.pending < 0 || next.sales < 0 || next.purchases < 0 || next.payments < 0)
          throw new Error('This change would exceed the pending amount or reverse an already paid balance.');
      }
      if (group !== 'accounts' && group !== 'parties' && group !== 'vendors' && !snap.exists())
        next.name = cleanName(input.entityName);
      if (['parties', 'vendors'].includes(group)) {
        next.version = (old.version || 0) + 1;
        next.lastDate = check ? check.lastDate : [old.lastDate || '', after.date].sort().at(-1);
      }
      tx.set(ref(group, key), next);
      (changes[group] ||= []).push(next);
    });
    tx.set(recordRef, after);
    tx.set(ref('auditLogs', auditId), { transactionId: id, action: after.voided ? 'void' : before ? 'edit' : 'create',
      before, after, timestamp: serverTimestamp() });
    return { record: after, changes };
  });
}

export async function createAccount({ name, type, opening, date, id = uuid() }) {
  requireOnline();
  name = cleanName(name);
  if (!name || name.length > 100 || !['Cash', 'Bank', 'Other'].includes(type)) throw new Error('Enter a valid account name and type.');
  if (!Number.isSafeInteger(opening) || opening < 0) throw new Error('Opening balance cannot be negative.');
  const key = await nameId(name);
  const transactionId = `opening_${id}`;
  return runTransaction(db, async tx => {
    const accountRef = ref('accounts', key);
    const snap = await tx.get(accountRef);
    if (snap.exists()) {
      if (snap.data().creationId === id) return { account: { ...snap.data(), id: key }, record: null };
      throw new Error('An account with this name already exists.');
    }
    const now = new Date().toISOString();
    const account = { id: key, name, normalizedName: normalizeName(name), type, balance: opening, creationId: id };
    const record = opening ? { id: transactionId, type: 'opening', amount: opening, accountId: key, date,
      revision: 1, voided: false, createdAt: now, updatedAt: now, notes: '' } : null;
    tx.set(accountRef, account);
    if (record) {
      tx.set(ref('transactions', transactionId), record);
      tx.set(ref('auditLogs', uuid()), { transactionId, action: 'create', before: null, after: record, timestamp: serverTimestamp() });
    }
    return { account, record };
  });
}
export async function backupData() {
  const data = await loadData();
  const auditLogs = [];
  let last;
  do {
    const constraints = [orderBy('__name__'), limit(300)];
    if (last) constraints.push(startAfter(last));
    const page = await getDocsFromServer(query(col('auditLogs'), ...constraints));
    auditLogs.push(...page.docs.map(d => ({ ...d.data(), id: d.id, timestamp: d.data().timestamp?.toDate?.().toISOString() || null })));
    last = page.docs.length === 300 ? page.docs.at(-1) : null;
  } while (last);
  return { version: 1, exportedAt: new Date().toISOString(), ...data, auditLogs };
}
