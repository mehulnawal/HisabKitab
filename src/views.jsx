import React, { useMemo, useState } from 'react';
import { Icon } from './icons.jsx';
import { Empty, DateField, Selector } from './components.jsx';
import { TYPES, money, displayDate, summarize, periodBounds, todayISO, effects, pendingCreditByParty, outstandingByEntity, cashMovement, businessDetails, isBusinessPurchase } from './finance.js';

export const ACTIONS = [
  ['sale', 'Add income', 'income', 'green'], ['purchase', 'Add purchase', 'purchase', 'blue'],
  ['receipt', 'Receive payment', 'receive', 'teal'], ['vendorPayment', 'Pay vendor', 'pay', 'orange'],
  ['businessExpense', 'Add business expense', 'briefcase', 'purple'], ['householdExpense', 'Add household expense', 'house', 'rose'],
];
export function sortedRecords(records) {
  return [...records].filter(r => !r.voided).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}
function entityFor(r, data) {
  const group = { sale: 'parties', receipt: 'parties', purchase: 'vendors', vendorPayment: 'vendors',
    businessExpense: 'businessExpenseCategories', householdExpense: 'householdExpenseCategories' }[r.type];
  return group ? data[group]?.find(e => e.id === r.entityId)?.name || '' : '';
}
export function TransactionList({ records, data, onEdit, compact = false }) {
  if (!records.length) return <Empty title="No transactions yet">Your recorded transactions will appear here.</Empty>;
  return <div className="transaction-list">{records.map(r => {
    const incoming = r.type === 'receipt' || (r.type === 'sale' && r.paid > 0) || r.type === 'opening' || r.type === 'householdIncome';
    const icon = ({ sale: 'income', householdIncome: 'house', purchase: 'purchase', receipt: 'receive', vendorPayment: 'pay', businessExpense: 'briefcase',
      householdExpense: 'house', transfer: 'swap', opening: 'wallet' })[r.type];
    const account = data.accounts.find(a => a.id === r.accountId)?.name;
    const business = isBusinessPurchase(r) ? businessDetails(r, data.businessExpenseCategories, data.vendors) : null;
    const title = business?.item || entityFor(r, data) || TYPES[r.type];
    const vendor = r.type === 'purchase' ? data.vendors.find(v => v.id === r.entityId)?.name : (r.vendorId || business?.vendorId) ? data.vendors.find(v => v.id === (r.vendorId || business?.vendorId))?.name : '';
    return <div className="transaction-row" key={r.id}>
      <span className={`row-icon ${incoming ? 'green' : r.type === 'transfer' ? 'blue' : 'purple'}`}><Icon name={icon} /></span>
      <div className="row-main">{onEdit && !r.voided ? <button className="row-title-button" onClick={() => onEdit(r)}>{title}</button> : <strong>{title}</strong>}<small>{business ? 'Business expense · Purchases' : TYPES[r.type]} · {displayDate(r.date)}{!compact && account ? ` · ${account}` : ''}</small>
        {!compact && vendor && <small>Vendor · {vendor}</small>}
        {!compact && r.referenceId && <small>Linked to {displayDate(data.transactions.find(t => t.id === r.referenceId)?.date)}</small>}
        {!compact && r.notes && <small>{r.notes}</small>}</div>
      <div className="row-amount">{r.type === 'transfer' ? <strong>{money(r.amount)}</strong> :
        <strong className={cashMovement(r) > 0 ? 'cash-in' : cashMovement(r) < 0 ? 'cash-out' : ''}>
          {cashMovement(r) > 0 ? '+' : cashMovement(r) < 0 ? '−' : ''}{money(Math.abs(cashMovement(r)))}</strong>}
        {r.voided ? <small className="pending-tag">Voided</small> : ['sale', 'purchase'].includes(r.type) && r.paid < r.amount
          ? <small className="pending-tag">Total {money(r.amount)} · Credit</small> : r.type === 'transfer' ? <small>Transfer</small> : null}</div>
      {!compact && onEdit && !r.voided && <button className="icon-button" aria-label="Edit or void transaction" onClick={() => onEdit(r)}><Icon name="edit" size={19} /></button>}
    </div>;
  })}</div>;
}
export function MonthPicker({ value, onChange }) {
  return <label className="month-picker"><Icon name="calendar" size={19} /><span>{new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}-01T00:00:00Z`))}</span>
    <Icon name="down" size={16} /><input aria-label="Select month" type="month" value={value} onChange={e => { if (e.target.value) onChange(e.target.value); }} /></label>;
}
function Metric({ label, value, icon, tone, note }) {
  return <div className="metric card"><span className={`row-icon ${tone}`}><Icon name={icon} /></span>
    <div><span className="metric-label">{label}</span><strong>{money(value)}</strong>{note && <small>{note}</small>}</div></div>;
}
export function Trend({ records, month, household = false, yearly = false, cashFlow = false }) {
  const [year, m] = month.split('-').map(Number);
  const months = Array.from({ length: yearly ? 12 : 6 }, (_, i) => {
    const date = new Date(Date.UTC(year, yearly ? i : m - 6 + i, 1));
    const key = date.toISOString().slice(0, 7);
    const [start, end] = periodBounds('month', key + '-01');
    const s = summarize(records, start, end);
    return { key, label: new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' }).format(date),
      sales: household ? s.householdExpenses : cashFlow ? s.received : s.sales,
      paid: household ? 0 : cashFlow ? s.paidVendors + s.businessExpenses : s.purchases + s.businessExpenses };
  });
  const max = Math.max(1, ...months.flatMap(x => [x.sales, x.paid]));
  return <div className="trend"><div className="chart-grid"><span></span><span></span><span></span></div>
    <div className="bars">{months.map(x => <div className="bar-column" key={x.key}>
      <div className="bar-pair" title={`${x.label}: sales ${money(x.sales)}, purchases and business expenses ${money(x.paid)}`}>
        <span className="bar sales-bar" style={{ height: `${x.sales / max * 100}%` }} />
        <span className="bar expense-bar" style={{ height: `${x.paid / max * 100}%` }} />
      </div><small>{x.label}</small></div>)}</div>
  </div>;
}
export function Dashboard({ data, month, setMonth, openAction, navigate }) {
  const [start, end] = periodBounds('month', month + '-01');
  const s = summarize(data.transactions, start, end);
  const balance = data.accounts.reduce((sum, a) => sum + a.balance, 0);
  const recent = sortedRecords(data.transactions).slice(0, 5);
  const topCredit = pendingCreditByParty(data.transactions)[0];
  const creditParty = topCredit && data.parties.find(p => p.id === topCredit.id);
  return <>
    <div className="page-heading"><div><div className="eyebrow">YOUR OVERVIEW</div><h1>Home</h1><p>Your business and household finances at a glance.</p></div><MonthPicker value={month} onChange={setMonth} /></div>
    <section className="balance-hero">
      <div className="hero-art" aria-hidden="true"><span></span><span></span><span></span></div>
      <div className="hero-content"><div className="hero-label"><Icon name="wallet" size={21} /> Available money</div>
        <div className="hero-amount">{money(balance)}</div><p>Across all cash and bank accounts</p></div>
      <button className="hero-link" onClick={() => navigate('settings')}>Cash and bank settings <Icon name="chevron" size={18} /></button>
    </section>
    <section className="section card panel credit-highlight">
      <div className="section-heading"><div><h2>Top customer to receive from</h2><p>As of {displayDate(todayISO())}</p></div>
        <button className="text-link" onClick={() => navigate('receive')}>Money to Receive</button></div>
      {creditParty ? <>
        <div className="credit-title"><strong>{creditParty.name}</strong><strong>{money(topCredit.pending)}</strong></div>
        <p className="muted">Pending since {displayDate(topCredit.credits[0].date)} · Still open today</p>
        <div className="credit-lines">{topCredit.credits.map(c => <div key={c.id}><span>{displayDate(c.date)}</span><strong>{money(c.pending)}</strong></div>)}</div>
        <p className="muted">Older unlinked receipts are applied to the oldest credit first.</p>
        <button className="secondary section" onClick={() => navigate('parties', creditParty.id)}>View party history <Icon name="chevron" size={18} /></button>
      </> : <p className="muted">No pending credit as of today.</p>}
    </section>
    <section className="section"><div className="section-heading"><div><h2>Quick actions</h2><p>Record a transaction</p></div></div>
      <div className="action-grid">{ACTIONS.filter(([type]) => ['sale', 'businessExpense', 'householdExpense'].includes(type)).map(([type, label, icon, tone]) => <button className="action card" key={type} onClick={() => openAction(type)}>
        <span className={`row-icon ${tone}`}><Icon name={icon} size={23} /></span><strong>{label}</strong><Icon className="action-chevron" name="chevron" size={17} /></button>)}</div>
    </section>
    <section className="section"><div className="section-heading"><div><h2>Pending payments</h2></div></div>
      <div className="payment-links">
        <button className="action card" onClick={() => navigate('receive')}><span className="row-icon teal"><Icon name="receive" /></span>
          <span className="row-main"><strong>Money to Receive</strong><small>{money(s.receivable)} at month end</small></span><Icon name="chevron" size={18} /></button>
        <button className="action card" onClick={() => navigate('pay')}><span className="row-icon orange"><Icon name="pay" /></span>
          <span className="row-main"><strong>Money to Pay</strong><small>{money(s.payable)} at month end</small></span><Icon name="chevron" size={18} /></button>
      </div>
    </section>
    <section className="section"><div className="section-heading"><div><h2>Monthly summary</h2><p>For the selected month, with pending balances to month end</p></div></div>
      <div className="metrics-grid">
        <Metric label="Business sales" value={s.sales} icon="income" tone="green" note={`Received ${money(s.received)}`} />
        <Metric label="Business expenses" value={s.businessExpenses + s.purchases} icon="briefcase" tone="purple" note={`Purchases ${money(s.purchases)}`} />
        <Metric label="Household expenses" value={s.householdExpenses} icon="house" tone="rose" />
        <Metric label="Household income" value={s.householdIncome} icon="income" tone="green" />
        <Metric label="Money to receive" value={s.receivable} icon="receive" tone="teal" />
        <Metric label="Money to pay" value={s.payable} icon="pay" tone="orange" />
        <Metric label="Money received" value={s.received} icon="receive" tone="green" />
        <Metric label="Vendor payments" value={s.paidVendors} icon="pay" tone="orange" />
        <Metric label="Overall net cash flow" value={s.overallFlow} icon="swap" tone="blue" />
      </div>
    </section>
    <div className="dashboard-lower"><section className="section card panel"><div className="section-heading"><div><h2>Business trends</h2><p>Last six months</p></div></div>
      <Trend records={data.transactions} month={month} /><div className="legend"><span><i className="sales-dot" /> Sales</span><span><i className="expense-dot" /> Purchases + expenses</span></div></section>
      <section className="section card panel"><div className="section-heading"><div><h2>Recent transactions</h2><p>Latest activity</p></div><button className="text-link" onClick={() => navigate('transactions')}>View all</button></div>
        <TransactionList records={recent} data={data} compact /></section></div>
  </>;
}

export function History({ data, onEdit }) {
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [account, setAccount] = useState('');
  const [entity, setEntity] = useState('');
  const [includeVoided, setIncludeVoided] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [limit, setLimit] = useState(30);
  const [direction, setDirection] = useState('all');
  const rows = [...data.transactions].filter(r => includeVoided || !r.voided).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .filter(r => (direction === 'all' || (direction === 'received' ? cashMovement(r) > 0 : cashMovement(r) < 0))
    && (!type || r.type === type) && (!account || r.accountId === account || r.toAccountId === account)
    && (!entity || (r.entityId === entity.split('/')[1] && ({ sale: 'parties', receipt: 'parties', purchase: 'vendors', vendorPayment: 'vendors',
      businessExpense: 'businessExpenseCategories', householdExpense: 'householdExpenseCategories' })[r.type] === entity.split('/')[0]))
    && (!from || r.date >= from) && (!to || r.date <= to)
    && [TYPES[r.type], entityFor(r, data), r.notes].join(' ').toLowerCase().includes(search.toLowerCase()));
  return <><div className="page-heading"><div><div className="eyebrow">ACTIVITY</div><h1>Transactions</h1><p>Search and review your recorded activity.</p></div></div>
    <div className="card panel"><div className="search-box"><Icon name="search" /><input placeholder="Search transactions" value={search} onChange={e => setSearch(e.target.value)} /></div>
      <div className="segmented">{[['all', 'All'], ['received', 'Received'], ['paid', 'Paid']].map(([id, label]) =>
        <button key={id} className={direction === id ? 'active' : ''} onClick={() => { setDirection(id); setLimit(30); }}>{label}</button>)}</div>
      <div className="filter-grid"><Selector label="Type" value={{ name: TYPES[type] || 'All types', id: type }}
        options={[{ id: '', name: 'All types' }, ...Object.entries(TYPES).map(([id, name]) => ({ id, name }))]} onChange={o => setType(o.id)} />
        <Selector label="Account" value={{ name: data.accounts.find(a => a.id === account)?.name || 'All accounts', id: account }}
          options={[{ id: '', name: 'All accounts' }, ...data.accounts]} onChange={o => setAccount(o.id)} />
        <div className="field-wide"><Selector label="Party, vendor or category" value={{ id: entity, name: entity ? data[entity.split('/')[0]]?.find(e => e.id === entity.split('/')[1])?.name || 'Selected' : 'All contacts and categories' }}
          options={[{ id: '', name: 'All contacts and categories' }, ...['parties', 'vendors', 'businessExpenseCategories', 'householdExpenseCategories'].flatMap(g =>
            data[g].map(e => ({ id: g + '/' + e.id, name: e.name + ' · ' + ({ parties: 'Customer', vendors: 'Vendor', businessExpenseCategories: 'Business', householdExpenseCategories: 'Household' })[g] })))]}
          onChange={o => setEntity(o.id)} /></div>
        <DateField label="From" value={from} onChange={setFrom} /><DateField label="To" value={to} onChange={setTo} /></div>
      {(from || to || type || account || search || entity || direction !== 'all') && <button className="text-link" onClick={() => { setFrom(''); setTo(''); setType(''); setAccount(''); setSearch(''); setEntity(''); setDirection('all'); }}>Clear filters</button>}
      <label className="check-label"><input type="checkbox" checked={includeVoided} onChange={e => setIncludeVoided(e.target.checked)} /> Show voided transactions</label>
      <TransactionList records={rows.slice(0, limit)} data={data} onEdit={onEdit} />
      {rows.length > limit && <button className="secondary full" onClick={() => setLimit(n => n + 30)}>Load more</button>}
    </div></>;
}
export function EntityView({ group, data, selected, setSelected, pendingOnly = false, openAction }) {
  const [search, setSearch] = useState('');
  const isParty = group === 'parties';
  const label = isParty ? 'Party' : 'Vendor';
  const all = data[group].filter(e => !pendingOnly || e.pending > 0).filter(e => e.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const current = data[group].find(e => e.id === selected);
  if (current) {
    const rows = sortedRecords(data.transactions).filter(r => r.entityId === current.id && (isParty ? ['sale', 'receipt'] : ['purchase', 'vendorPayment']).includes(r.type));
    const outstanding = outstandingByEntity(rows, isParty ? 'party' : 'vendor', '9999-12-31').find(p => p.id === current.id);
    const credits = new Map((outstanding?.credits || []).map(c => [c.id, c]));
    return <><div className="page-heading"><div><div className="eyebrow">{label.toUpperCase()} HISTORY</div><h1>{current.name}</h1></div></div>
      <div className="metrics-grid"><Metric label={isParty ? 'Total sales' : 'Total purchases'} value={isParty ? current.sales : current.purchases} icon="chart" tone="blue" />
        <Metric label={isParty ? 'Total received' : 'Total paid'} value={current.payments} icon="wallet" tone="green" />
        <Metric label="Pending amount" value={current.pending} icon="calendar" tone="orange" /></div>
      <section className="card panel section"><h2>{label} history</h2>
        {!rows.length && <Empty title="No transactions yet" />}
        {rows.map(r => {
          const credit = credits.get(r.id);
          return <div className="contact-history-row" key={r.id}>
            <TransactionList records={[r]} data={data} />
            {credit && <div className="credit-row-actions"><span>Pending <strong>{money(credit.pending)}</strong>
              <small className="muted"> · {Math.max(0, Math.floor((Date.parse(todayISO()) - Date.parse(credit.date)) / 86400000))} days</small></span>
              <button className="primary small" onClick={() => openAction(isParty ? 'receipt' : 'vendorPayment',
                { ...current, pending: credit.pending, referenceId: r.id, referenceDate: displayDate(r.date) })}>
                {isParty ? 'Receive payment' : 'Pay vendor'}</button></div>}
          </div>;
        })}
      </section></>;
  }
  const title = pendingOnly ? (isParty ? 'Money to Receive' : 'Money to Pay') : (isParty ? 'Parties' : 'Vendors');
  return <><div className="page-heading"><div><div className="eyebrow">{pendingOnly ? 'PENDING PAYMENTS' : 'CONTACTS'}</div><h1>{title}</h1><p>{pendingOnly ? 'Only contacts with a pending amount are shown.' : `All ${group} created through transactions.`}</p></div>
    </div>
    {pendingOnly && <div className="metrics-grid"><Metric label="Total pending" value={data[group].reduce((s, e) => s + e.pending, 0)} icon="wallet" tone="orange" />
      <div className="metric card"><span className="row-icon blue"><Icon name="people" /></span><div><span className="metric-label">{label}s with pending payments</span><strong>{data[group].filter(e => e.pending > 0).length}</strong></div></div></div>}
    <div className="card panel section"><div className="search-box"><Icon name="search" /><input placeholder={`Search ${group}`} value={search} onChange={e => setSearch(e.target.value)} /></div>
      {!all.length && <Empty title={`No ${group} to show`}>New contacts are added when you record a transaction.</Empty>}
      {all.map(e => <div className="transaction-row" key={e.id}><button className="entity-row" onClick={() => setSelected(e.id)}>
        <span className="row-icon blue"><Icon name="people" /></span><span className="row-main"><strong>{e.name}</strong><small>{pendingOnly ? `Last activity ${displayDate(e.lastDate)}` : `${isParty ? 'Sales' : 'Purchases'} ${money(isParty ? e.sales : e.purchases)} · Paid ${money(e.payments)}`}</small></span>
        <span className="row-amount"><strong>{money(e.pending)}</strong><small>Pending</small></span><Icon name="chevron" size={18} /></button>
        {pendingOnly && <button className="secondary small" onClick={() => setSelected(e.id)}>View</button>}</div>)}
    </div></>;
}
export function Accounts({ data, openAccount, openAction, selected, setSelected, embedded = false }) {
  const [localSelected, setLocalSelected] = useState(null);
  const select = embedded ? setLocalSelected : setSelected;
  const current = data.accounts.find(a => a.id === (embedded ? localSelected : selected));
  if (current) {
    const rows = sortedRecords(data.transactions).filter(r => r.accountId === current.id || r.toAccountId === current.id);
    const totals = rows.reduce((a, r) => {
      const n = effects(r).accounts[current.id] || 0;
      if (r.type === 'opening') a.opening += n;
      else if (n > 0) a.incoming += n;
      else a.outgoing -= n;
      return a;
    }, { opening: 0, incoming: 0, outgoing: 0 });
    return <>{embedded && <button className="text-link" onClick={() => select(null)}>Back to cash and bank</button>}<div className="page-heading"><div><div className="eyebrow">ACCOUNT HISTORY</div><h1>{current.name}</h1><p>Current balance {money(current.balance)}</p></div></div>
      <div className="metrics-grid"><Metric label="Opening balance" value={totals.opening} icon="wallet" tone="blue" />
        <Metric label="Incoming money" value={totals.incoming} icon="income" tone="green" /><Metric label="Outgoing money" value={totals.outgoing} icon="pay" tone="orange" /></div>
      <section className="card panel section"><h2>Account activity</h2><TransactionList records={rows} data={data} /></section></>;
  }
  return <><div className="page-heading"><div><div className="eyebrow">YOUR MONEY</div><h2>{embedded ? 'Cash and bank' : 'Bank and cash accounts'}</h2><p>Opening balances and payment methods.</p></div>
    {['Cash', 'Bank'].some(type => !data.accounts.some(a => a.type === type)) && <button className="primary" onClick={openAccount}><Icon name="plus" /> Add cash or bank</button>}</div>
    <div className="metrics-grid">{data.accounts.map(a => <button className="metric card account-card" key={a.id} onClick={() => select(a.id)}><span className="row-icon blue"><Icon name={a.type === 'Bank' ? 'bank' : 'wallet'} /></span>
      <div><span className="metric-label">{a.name} · {a.type}</span><strong>{money(a.balance)}</strong></div></button>)}</div>
    {!data.accounts.length && <div className="card"><Empty title="No accounts yet">Add a cash or bank account before recording payments.</Empty></div>}
    {data.accounts.length > 1 && <button className="secondary section" onClick={() => openAction('transfer')}><Icon name="swap" /> Transfer money</button>}
    {!embedded && <section className="card panel section"><h2>Account activity</h2><TransactionList records={sortedRecords(data.transactions).filter(r => r.accountId || r.toAccountId)} data={data} /></section>}</>;
}
export function Reports({ data, month, setMonth, onExport }) {
  const [mode, setMode] = useState('month');
  const [anchor, setAnchor] = useState(todayISO());
  const [from, setFrom] = useState(month + '-01');
  const [to, setTo] = useState(periodBounds('month', month + '-01')[1]);
  const bounds = mode === 'custom' ? [from, to] : periodBounds(mode, mode === 'month' ? month + '-01' : anchor);
  const s = summarize(data.transactions, ...bounds);
  const [year, m] = month.split('-').map(Number);
  const previousMonth = new Date(Date.UTC(year, m - 2, 1)).toISOString().slice(0, 10);
  const previous = summarize(data.transactions, ...periodBounds('month', previousMonth));
  const breakdown = type => {
    const map = {};
    for (const r of data.transactions) if (!r.voided && r.date >= bounds[0] && r.date <= bounds[1]) {
      if (type === 'businessExpense' && isBusinessPurchase(r)) map.__purchases = (map.__purchases || 0) + r.amount;
      else if (type === 'purchase' && isBusinessPurchase(r)) {
        const key = r.type === 'purchase' ? r.entityId : '__legacy';
        map[key] = (map[key] || 0) + r.amount;
      }
      else if (r.type === type) map[r.entityId] = (map[r.entityId] || 0) + r.amount;
    }
    const group = { sale: 'parties', purchase: 'vendors', businessExpense: 'businessExpenseCategories', householdExpense: 'householdExpenseCategories' }[type];
    return Object.entries(map).map(([id, amount]) => ({ name: id === '__purchases' ? 'Purchases' : id === '__legacy' ? 'Legacy purchases · vendor unassigned' : data[group].find(x => x.id === id)?.name || 'Unknown', amount })).sort((a, b) => b.amount - a.amount);
  };
  const lines = [['Sales', s.sales], ['Credit sales', s.creditSales], ['Money received', s.received], ['Household income', s.householdIncome], ['Purchases', s.purchases],
    ['Vendor payments', s.paidVendors], ['Business expenses including purchases', s.businessExpenses + s.purchases], ['Other business expenses', s.businessExpenses], ['Household expenses', s.householdExpenses],
    ['Simplified sales less purchases and business expenses', s.businessResult],
    ['Business cash flow', s.businessFlow], ['Overall cash flow', s.overallFlow], ['Opening balance before period', s.opening],
    ['Closing balance', s.closing], ['Money to receive at period end', s.receivable], ['Money to pay at period end', s.payable]];
  return <><div className="page-heading"><div><div className="eyebrow">INSIGHTS</div><h1>Reports</h1><p>Review your financial position by period.</p></div>
    <button className="secondary" onClick={() => onExport(lines, bounds)}><Icon name="download" /> Export report</button></div>
    <div className="card panel"><div className="segmented period-options">{['day', 'month', 'year', 'custom'].map(m => <button key={m} className={m === mode ? 'active' : ''} onClick={() => setMode(m)}>{m[0].toUpperCase() + m.slice(1)}</button>)}</div>
      <div className="section">{mode === 'month' ? <MonthPicker value={month} onChange={setMonth} /> : mode === 'custom' ?
        <div className="filter-grid"><DateField label="From" value={from} onChange={setFrom} /><DateField label="To" value={to} onChange={setTo} /></div> :
        <DateField label={mode === 'year' ? 'Choose a date in the year' : 'Date'} value={anchor} onChange={setAnchor} />}</div>
      {bounds[0] > bounds[1] ? <p className="error">The end date must follow the start date.</p> : <div className="report-lines">
        {lines.map(([label, value]) => <div key={label}><span>{label}</span><strong>{money(value)}</strong></div>)}</div>}
      <p className="muted">The simplified result excludes stock adjustments and other accounting information. Cash flow uses actual payments. Opening entries during the period are included in the closing balance.</p>
    </div>
    {['sale', 'purchase', 'businessExpense', 'householdExpense'].map((type, i) => {
      const rows = breakdown(type), max = Math.max(1, ...rows.map(r => r.amount));
      return <section className="card panel section" key={type}><h2>{['Party-wise sales', 'Vendor-wise purchases', 'Business expense categories', 'Household expense categories'][i]}</h2>
        {!rows.length && <Empty title="No activity in this period" />}
        {rows.map(r => <div className="breakdown" key={r.name}><div><span>{r.name}</span><strong>{money(r.amount)}</strong></div><span className="progress"><i style={{ width: `${r.amount / max * 100}%` }} /></span></div>)}</section>;
    })}
    {mode === 'month' && <section className="card panel section"><h2>Compared with previous month</h2>
      <div className="report-lines">{[['Sales', s.sales, previous.sales], ['Money received', s.received, previous.received],
        ['Business expenses', s.businessExpenses, previous.businessExpenses], ['Household expenses', s.householdExpenses, previous.householdExpenses]]
        .map(([label, current, prior]) => <div key={label}><span>{label}</span><strong>{current >= prior ? '+' : '−'}{money(Math.abs(current - prior))}</strong></div>)}</div>
      <h2>Household spending trend</h2><Trend records={data.transactions} month={month} household /></section>}
    {mode === 'month' && <section className="card panel section"><h2>Business payment trends</h2>
      <Trend records={data.transactions} month={month} cashFlow />
      <div className="legend"><span><i className="sales-dot" /> Money received</span><span><i className="expense-dot" /> Vendor payments + business expenses</span></div></section>}
    {mode === 'year' && <section className="card panel section"><h2>Monthly business trends</h2>
      <Trend records={data.transactions} month={anchor.slice(0, 7)} yearly />
      <div className="legend"><span><i className="sales-dot" /> Sales</span><span><i className="expense-dot" /> Purchases + expenses</span></div>
      <h2 className="section">Monthly household spending</h2><Trend records={data.transactions} month={anchor.slice(0, 7)} yearly household /></section>}
  </>;
}
