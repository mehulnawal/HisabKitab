import React, { useCallback, useRef, useState } from 'react';
import { Modal, DateField, Selector } from './components.jsx';
import { TYPES, todayISO, toPaise, money, normalizeName, nameKey, businessDetails } from './finance.js';
import { saveRecord, createAccount, newId } from './store.js';
import { Icon } from './icons.jsx';

const groupFor = {
  sale: 'parties', receipt: 'parties', purchase: 'vendors', vendorPayment: 'vendors',
  businessExpense: 'businessExpenseCategories', householdExpense: 'householdExpenseCategories',
};
const entityLabel = {
  sale: 'Party', receipt: 'Party', purchase: 'Vendor', vendorPayment: 'Vendor',
  businessExpense: 'Business category', householdExpense: 'Household category',
};
const amountText = n => n == null ? '' : (n / 100).toFixed(2).replace(/\.00$/, '');
export function TransactionForm({ type: initialType, record, preset, data, onClose, onSaved, onVoid }) {
  const [incomeType, setIncomeType] = useState(initialType);
  const businessMode = ['businessExpense', 'purchase'].includes(initialType);
  const details = record && businessMode ? businessDetails(record, data.businessExpenseCategories, data.vendors) : null;
  const [category, setCategory] = useState(() => ({ name: details?.category || 'Purchases' }));
  const [item, setItem] = useState(() => details?.item ? { name: details.item } : null);
  const type = businessMode ? (normalizeName(category?.name || '') === 'purchases' ? 'purchase' : 'businessExpense') : incomeType;
  const group = groupFor[type];
  const [date, setDate] = useState(record?.date || todayISO());
  const [amount, setAmount] = useState(amountText(record?.amount ?? (preset?.pending || null)));
  const [paidType, setPaidType] = useState(record && ['sale', 'purchase'].includes(record.type) && record.paid < record.amount ? 'Credit' : 'Fully Paid');
  const [paid, setPaid] = useState(amountText(record?.paid || 0));
  const [entity, setEntity] = useState(() => businessMode ? (data.vendors.find(v => v.id === (initialType === 'purchase' ? record?.entityId : record?.vendorId || details?.vendorId)) || null) : preset || (record?.entityId && initialType !== 'businessExpense'
    ? data[initialType === 'purchase' ? 'vendors' : groupFor[initialType]]?.find(e => e.id === record.entityId) : null));
  const [account, setAccount] = useState(() => data.accounts.find(a => a.id === record?.accountId) || null);
  const [target, setTarget] = useState(() => data.accounts.find(a => a.id === record?.toAccountId) || null);
  const [notes, setNotes] = useState(record?.notes || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const id = useRef(record?.id || newId());
  const close = useCallback(() => { if (!busy) onClose(); }, [busy, onClose]);
  const isSalePurchase = ['sale', 'purchase'].includes(type);
  const needsAccount = !isSalePurchase || paidType === 'Fully Paid' || (Number(paid) > 0);
  const canAdd = ['sale', 'purchase', 'businessExpense', 'householdExpense'].includes(type);
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setError('');
    try {
      const value = toPaise(amount);
      const initialPaid = isSalePurchase ? (paidType === 'Fully Paid' ? value : toPaise(paid || '0')) : 0;
      const input = { type, date, amount: value, notes: notes.trim().slice(0, 1000), paid: initialPaid };
      if (['receipt', 'vendorPayment'].includes(type) && (preset?.referenceId || record?.referenceId))
        input.referenceId = preset?.referenceId || record.referenceId;
      const selectedEntity = businessMode && type === 'businessExpense' ? category : entity;
      if (businessMode && !category) throw new Error('Select a business category.');
      if (businessMode) {
        input.businessCategoryName = category.name;
        if (type === 'purchase' && !item?.name) throw new Error('Select or add a purchase item.');
        if (type === 'purchase') input.itemName = item.name;
        if (type === 'businessExpense' && entity) input.vendorName = entity.name;
      }
      if (group && selectedEntity) {
        if (selectedEntity.id) input.entityId = selectedEntity.id;
        if (canAdd) input.entityName = selectedEntity.name;
      }
      if (needsAccount && account) input.accountId = account.id;
      if (type === 'transfer' && target) input.toAccountId = target.id;
      setBusy(true);
      const result = await saveRecord(input, { id: id.current, expectedRevision: record?.revision });
      onSaved(result);
    } catch (err) { setError(err.message || 'Could not save. Please try again.'); }
    finally { setBusy(false); }
  }
  return <Modal title={record ? 'Edit transaction' : ({ sale: 'Add income', householdIncome: 'Add income', purchase: 'Add purchase', receipt: 'Receive payment',
    vendorPayment: 'Pay vendor', businessExpense: 'Add business expense', householdExpense: 'Add household expense',
    transfer: 'Transfer money', opening: 'Opening balance' }[type]) || TYPES[type]} onClose={close}>
    <form className="modal-body form-stack" onSubmit={submit}>
      {!record && ['sale', 'householdIncome'].includes(initialType) && <div className="field"><span>Income type</span>
        <div className="segmented">{[['sale', 'Business income'], ['householdIncome', 'Household income']].map(([id, label]) =>
          <button type="button" key={id} className={type === id ? 'active' : ''} onClick={() => { setIncomeType(id); setError(''); }}>{label}</button>)}</div></div>}
      <div className="field-pair">
        <DateField value={date} onChange={setDate} />
        <label className="field"><span>Amount (₹)</span><input inputMode="decimal" type="text" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00" required /></label>
      </div>
      {businessMode && <Selector label="Business category" value={category} onChange={c => {
        setCategory(c);
      }} allowNew
        options={[{ id: nameKey('Purchases'), name: 'Purchases' },
          ...[...new Set(data.transactions.filter(r => r.type === 'businessExpense' && r.businessCategoryName && normalizeName(r.businessCategoryName) !== 'purchases')
            .map(r => r.businessCategoryName))].map(name => ({ id: nameKey(name), name }))]} />}
      {businessMode && type === 'purchase' && <Selector label="Purchase item" value={item} onChange={setItem} allowNew
        options={[...new Set([...data.businessExpenseCategories.map(c => c.name), ...data.transactions.map(r => r.itemName)]
          .filter(n => n && normalizeName(n) !== 'purchases' && !data.vendors.some(v => normalizeName(v.name) === normalizeName(n)) && !data.transactions.some(r => r.businessCategoryName &&
            normalizeName(r.businessCategoryName) !== 'purchases' && normalizeName(r.businessCategoryName) === normalizeName(n))))].map(name => ({ id: nameKey(name), name }))} />}
      {businessMode && type === 'businessExpense' && <><Selector label="Vendor (optional)" options={data.vendors} value={entity} onChange={setEntity} allowNew />
        {entity && <button type="button" className="text-link" onClick={() => setEntity(null)}>Clear vendor</button>}</>}
      {preset?.referenceId && <div className="setup-notice"><div><strong>{preset.name}</strong><p>Linked transaction · {preset.referenceDate} · Pending {money(preset.pending)}</p></div></div>}
      {record?.referenceId && <p className="muted">This payment is linked to its original transaction.</p>}
      {group && !(businessMode && type === 'businessExpense') && !preset?.referenceId && !record?.referenceId && <Selector label={entityLabel[type]} options={(data[group] || []).filter(e =>
        !['receipt', 'vendorPayment'].includes(type) || e.pending > 0 || e.id === record?.entityId)}
        value={entity} onChange={setEntity} allowNew={canAdd} />}
      {isSalePurchase && <><div className="field"><span>Payment type</span><div className="segmented">
        {['Fully Paid', 'Credit'].map(t => <button type="button" key={t} className={paidType === t ? 'active' : ''} onClick={() => setPaidType(t)}>{t}</button>)}
      </div></div>
      {paidType === 'Credit' && <label className="field"><span>{type === 'sale' ? 'Amount received' : 'Amount paid'} (₹, optional)</span>
        <input inputMode="decimal" value={paid} onChange={e => setPaid(e.target.value)} placeholder="0.00" />
        <small>Pending amount {money(Math.max(0, (Number(amount) || 0) * 100 - (Number(paid) || 0) * 100))}</small></label>}</>}
      {needsAccount && <Selector label={type === 'transfer' ? 'From account' : 'Cash or bank'}
        options={data.accounts.filter(a => ['Cash', 'Bank'].includes(a.type) || a.id === account?.id)} value={account} onChange={setAccount} />}
      {needsAccount && !data.accounts.length && <p className="muted">Add Cash or Bank with an opening balance in Settings first.</p>}
      {type === 'transfer' && <Selector label="To account" options={data.accounts} value={target} onChange={setTarget} />}
      <label className="field"><span>Notes (optional)</span><textarea value={notes} maxLength={1000} onChange={e => setNotes(e.target.value)} placeholder="Add a note" rows={2} /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary full" disabled={busy}>{busy ? 'Saving…' : record ? 'Save changes' : 'Save transaction'}</button>
      {record && <button type="button" className="danger-outline" disabled={busy} onClick={() => onVoid(record)}>Void transaction</button>}
    </form>
  </Modal>;
}

export function AccountForm({ onClose, onSaved, accounts = [] }) {
  const [name, setName] = useState('');
  const [type, setType] = useState(accounts.some(a => a.type === 'Cash') ? 'Bank' : 'Cash');
  const [opening, setOpening] = useState('');
  const [date, setDate] = useState(todayISO());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const id = useRef(newId());
  const close = useCallback(() => { if (!busy) onClose(); }, [busy, onClose]);
  async function submit(e) {
    e.preventDefault();
    try {
      setError(''); setBusy(true);
      const result = await createAccount({ name, type, opening: toPaise(opening || '0'), date, id: id.current });
      onSaved(result);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <Modal title="Add account" onClose={close}><form className="modal-body form-stack" onSubmit={submit}>
    <label className="field"><span>Account name</span><input value={name} onChange={e => setName(e.target.value)} maxLength={100} placeholder="e.g. Cash box" required /></label>
    <div className="field"><span>Account type</span><div className="segmented">{['Cash', 'Bank'].filter(t => !accounts.some(a => a.type === t)).map(t =>
      <button type="button" key={t} className={type === t ? 'active' : ''} onClick={() => setType(t)}>{t}</button>)}</div></div>
    <div className="field-pair"><label className="field"><span>Opening balance (₹)</span><input inputMode="decimal" value={opening} onChange={e => setOpening(e.target.value)} placeholder="0.00" /></label>
    <DateField value={date} onChange={setDate} /></div>
    {error && <p className="error" role="alert">{error}</p>}
    <button className="primary full" disabled={busy}>{busy ? 'Saving…' : 'Save account'}</button>
  </form></Modal>;
}
