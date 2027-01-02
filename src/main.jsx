import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { auth, configured, authorizedUid, persistenceReady } from './firebase.js';
import { loadData, voidRecord, backupData } from './store.js';
import { Brand, Icon } from './icons.jsx';
import { Modal, Empty } from './components.jsx';
import { TransactionForm, AccountForm } from './forms.jsx';
import { Dashboard, History, EntityView, Accounts, Reports, TransactionList, sortedRecords, ACTIONS } from './views.jsx';
import { todayISO, money, TYPES } from './finance.js';
import { InstallApp } from './install.jsx';
import './style.css';

const emptyData = () => Object.fromEntries(['transactions', 'accounts', 'parties', 'vendors', 'businessExpenseCategories', 'householdExpenseCategories'].map(k => [k, []]));
const nav = [['home', 'Home', 'home'], ['income', 'Income', 'income'], ['business', 'Business expenses', 'briefcase'],
  ['household', 'Household expenses', 'house'], ['receive', 'Money to Receive', 'receive'], ['pay', 'Money to Pay', 'pay'],
  ['vendors', 'Vendors', 'people'], ['transactions', 'Transactions', 'list'], ['parties', 'Parties', 'people'],
  ['reports', 'Reports', 'chart'], ['accounts', 'Bank and cash accounts', 'bank'],
  ['purchases', 'Purchases', 'purchase'], ['settings', 'Settings', 'grid']];
const bottomNav = nav.filter(([id]) => ['home', 'income', 'business', 'household'].includes(id));
const entryTypes = { income: 'sale', business: 'businessExpense', household: 'householdExpense' };
const navGroups = [
  ['activity', 'Transactions', 'list', ['transactions', 'income', 'business', 'household']],
  ['customers', 'Customers', 'people', ['parties', 'receive']],
  ['vendors', 'Vendors', 'purchase', ['vendors', 'pay']],
];
function GroupedNavigation({ active, navigate, items }) {
  const [expanded, setExpanded] = useState(() => new Set(['customers', 'vendors',
    ...navGroups.filter(([, , , pages]) => pages.includes(active)).map(([id]) => id)]));
  useEffect(() => {
    const group = navGroups.find(([, , , pages]) => pages.includes(active));
    if (group) setExpanded(prev => new Set([...prev, group[0]]));
  }, [active]);
  const item = id => {
    const [, originalLabel, icon] = items.find(n => n[0] === id) || [];
    const label = ({ transactions: 'All transactions', parties: 'Customer list', vendors: 'Vendor list' })[id] || originalLabel;
    return <button key={id} className={active === id ? 'active' : ''} onClick={() => navigate(id)} aria-current={active === id ? 'page' : undefined}>
      <Icon name={icon} /><span>{label}</span></button>;
  };
  return <>{item('home')}{navGroups.map(([id, label, icon, pages]) => <div className="nav-group" key={id}>
    <button className="nav-group-toggle" aria-expanded={expanded.has(id)} onClick={() => setExpanded(prev => {
      const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next;
    })}><Icon name={icon} /><span>{label}</span><Icon className={expanded.has(id) ? 'rotated' : ''} name="down" size={16} /></button>
    {expanded.has(id) && <div className="nav-group-items">{pages.map(item)}</div>}
  </div>)}{item('reports')}{item('settings')}</>;
}
const moreLinks = [
  ['receive', 'Money to Receive', 'receive'], ['pay', 'Money to Pay', 'pay'], ['vendors', 'Vendors', 'people'],
  ['accounts', 'Bank and cash accounts', 'bank'], ['business', 'Business expenses', 'briefcase'],
  ['household', 'Household expenses', 'house'], ['purchases', 'Purchases', 'purchase'], ['settings', 'Settings', 'grid'],
];
function Login() {
  const [email, setEmail] = useState(import.meta.env.VITE_LOGIN_EMAIL || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      await persistenceReady;
      const result = await signInWithEmailAndPassword(auth, email.trim(), password);
      if (result.user.uid !== authorizedUid) {
        await signOut(auth);
        setError('This account is not the authorized account. Check the Firebase UID in the app configuration.');
        return;
      }
    } catch (err) {
      const messages = {
        'auth/invalid-credential': 'Email or password is incorrect. Check your Firebase Authentication account.',
        'auth/user-not-found': 'This email was not found in Firebase Authentication.',
        'auth/wrong-password': 'The password is incorrect.',
        'auth/operation-not-allowed': 'Enable Email/Password in Firebase Authentication.',
        'auth/user-disabled': 'This Firebase account is disabled.',
        'auth/network-request-failed': 'Could not reach Firebase. Check your internet connection.',
        'auth/too-many-requests': 'Too many attempts. Try again later.',
        'auth/unauthorized-domain': 'Add this domain to Firebase Authentication authorized domains.',
      };
      setError(messages[err.code] || 'Could not sign in. Check Firebase Authentication settings and try again.');
    }
    finally { setBusy(false); }
  }
  return <div className="auth-page"><div className="auth-card card"><Brand />
    <div className="auth-intro"><div className="eyebrow">SECURE ACCESS</div><h1>Welcome back</h1><p>Sign in to manage your finances.</p></div>
    {configured ? <form className="form-stack" onSubmit={submit}>
      <label className="field"><span>Email address</span><input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required /></label>
      <div className="field"><label htmlFor="login-password">Password</label>
        <div className="password-field">
          <input id="login-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required />
          <button type="button" onClick={() => setShowPassword(v => !v)} aria-pressed={showPassword}
            aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? 'Hide' : 'Show'}</button>
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}<button className="primary full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form> : <div className="setup-notice"><Icon name="shield" /><div><strong>Firebase setup required</strong><p>Add your Firebase configuration and authorized user UID to the environment file to enable sign-in. See README for setup.</p></div></div>}
  </div></div>;
}
function downloadFile(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function csvCell(value) {
  let s = String(value ?? '');
  if (/^[=+@\-\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
function App() {
  const [user, setUser] = useState(undefined);
  const [data, setData] = useState(emptyData);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [page, setPage] = useState(() => window.history.state?.hisabPage || 'home');
  const [menuOpen, setMenuOpen] = useState(false);
  const [selected, setSelected] = useState(() => window.history.state?.hisabSelected || null);
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [dialog, setDialog] = useState(null);
  const [toast, setToast] = useState('');
  const [online, setOnline] = useState(navigator.onLine);
  const [voidBusy, setVoidBusy] = useState(false);
  const [voidError, setVoidError] = useState('');
  useEffect(() => {
    if (!auth) { setUser(null); return; }
    return onAuthStateChanged(auth, u => { if (u && u.uid !== authorizedUid) { signOut(auth); setUser(null); } else setUser(u); });
  }, []);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update); window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  useEffect(() => {
    if (!window.history.state?.hisabPage) window.history.replaceState({ hisabPage: 'home', hisabSelected: null }, '');
    const restore = () => {
      setPage(window.history.state?.hisabPage || 'home');
      setSelected(window.history.state?.hisabSelected || null);
      setMenuOpen(false);
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 3500); return () => clearTimeout(timer); }, [toast]);
  const refresh = useCallback(async () => {
    setLoading(true); setLoadError('');
    try { setData(await loadData()); }
    catch (err) {
      const message = err.code === 'permission-denied'
        ? 'Firestore denied access. Publish the project’s UID-restricted Firestore rules, then retry.'
        : err.code === 'unavailable'
          ? 'Firestore is unavailable. Check your internet connection, then retry.'
          : `Could not load your data. Check Firebase setup and retry.${err.code ? ' (' + err.code + ')' : ''}`;
      setLoadError(message);
    }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    if (user) refresh();
    else if (user === null) { setData(emptyData()); setPage('home'); setSelected(null); setDialog(null); }
  }, [user, refresh]);
  const navigate = (p, item = null) => {
    if (page !== p || selected !== item) window.history.pushState({ hisabPage: p, hisabSelected: item }, '');
    setPage(p); setSelected(item); setMenuOpen(false); window.scrollTo({ top: 0 });
  };
  const selectItem = item => {
    if (!item && selected) { window.history.back(); return; }
    window.history.pushState({ hisabPage: page, hisabSelected: item }, '');
    setSelected(item); window.scrollTo({ top: 0 });
  };
  const goBack = () => {
    if (window.history.state?.hisabPage && (page !== 'home' || selected)) window.history.back();
    else navigate('home');
  };
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const close = useCallback(() => setDialog(null), []);
  const openAction = (type, preset) => setDialog({ kind: 'form', type, preset });
  function saved(result) {
    setData(prev => {
      const next = { ...prev };
      const merge = (group, items) => {
        const map = new Map(prev[group].map(x => [x.id, x]));
        for (const item of items.filter(Boolean)) map.set(item.id, item);
        next[group] = [...map.values()];
      };
      if (result.record) merge('transactions', [result.record]);
      if (result.account) merge('accounts', [result.account]);
      for (const [group, items] of Object.entries(result.changes || {})) merge(group, items);
      return next;
    });
    setDialog(null); setToast('Changes saved successfully.');
  }
  async function confirmVoid() {
    if (voidBusy) return;
    setVoidBusy(true); setVoidError('');
    try { saved(await voidRecord(dialog.record)); }
    catch (err) { setVoidError(err.message); }
    finally { setVoidBusy(false); }
  }
  async function exportBackup() {
    try {
      const backup = await backupData();
      downloadFile(`hisab-backup-${todayISO()}.json`, JSON.stringify(backup, null, 2), 'application/json');
      setToast('Backup downloaded.');
    } catch { setToast('Backup failed. Check your connection and try again.'); }
  }
  function exportCSV(kind, rows) {
    downloadFile(`hisab-${kind}-${todayISO()}.csv`, rows.map(r => r.map(csvCell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
    setToast('CSV downloaded.');
  }
  function exportTransactions() {
    exportCSV('transactions', [['Date', 'Type', 'Amount INR', 'Initial payment INR', 'Party/vendor/category', 'Account', 'Notes'],
      ...sortedRecords(data.transactions).map(r => {
        const group = { sale: 'parties', receipt: 'parties', purchase: 'vendors', vendorPayment: 'vendors',
          businessExpense: 'businessExpenseCategories', householdExpense: 'householdExpenseCategories' }[r.type];
        return [r.date, TYPES[r.type], r.amount / 100, r.paid / 100 || 0, group ? data[group].find(x => x.id === r.entityId)?.name : '',
          data.accounts.find(a => a.id === r.accountId)?.name, r.notes];
      })]);
  }
  function exportGroup(group) {
    if (group === 'parties' || group === 'vendors') {
      const isParty = group === 'parties';
      exportCSV(group, [['Name', isParty ? 'Sales INR' : 'Purchases INR', 'Payments INR', 'Pending INR', 'Last activity'],
        ...data[group].map(e => [e.name, (isParty ? e.sales : e.purchases) / 100, e.payments / 100, e.pending / 100, e.lastDate])]);
    } else {
      const categories = group === 'businessExpense' ? 'businessExpenseCategories' : 'householdExpenseCategories';
      exportCSV(group, [['Date', 'Category', 'Amount INR', 'Account', 'Notes'],
        ...sortedRecords(data.transactions).filter(r => r.type === group).map(r => [r.date,
          data[categories].find(c => c.id === r.entityId)?.name, r.amount / 100,
          data.accounts.find(a => a.id === r.accountId)?.name, r.notes])]);
    }
  }
  if (user === undefined) return <div className="auth-page"><Brand /><p>Loading…</p></div>;
  if (!user) return <Login />;
  const active = page;
  const navButtons = items => items.map(([id, label, icon]) => <button key={id} className={active === id ? 'active' : ''} onClick={() => navigate(id)} aria-current={active === id ? 'page' : undefined}>
    <Icon name={icon} /><span>{label}</span></button>);
  const quickButtons = bottomNav.map(([id, label, icon]) => <button key={id} className={active === id ? 'active' : ''}
    aria-current={active === id ? 'page' : undefined} onClick={() => navigate(id)}>
    <Icon name={icon} /><span>{id === 'business' ? 'Business expense' : id === 'household' ? 'Household expense' : label}</span></button>);
  const entityPage = ['parties', 'vendors', 'receive', 'pay'].includes(page);
  const typePage = { ...entryTypes, purchases: 'purchase' }[page];
  return <div className="app-shell">
    <aside className="sidebar"><Brand /><div className="side-label">WORKSPACE</div><nav className="side-nav" aria-label="Workspace"><GroupedNavigation active={active} navigate={navigate} items={nav} /></nav>
      <div className="side-bottom"><span className="avatar">{user.email?.[0]?.toUpperCase() || 'H'}</span><div><strong>My workspace</strong><small>{user.email}</small></div></div></aside>
    <div className="workspace"><header className="topbar"><div className="mobile-brand"><button className="icon-button menu-trigger" onClick={() => setMenuOpen(true)} aria-label="Open navigation menu" aria-expanded={menuOpen}><Icon name="menu" /></button><Brand /></div><div className="top-crumb"><Icon name="grid" size={18} /> Workspace <Icon name="chevron" size={15} /> <strong>{nav.find(n => n[0] === active)?.[1]}</strong></div>
      <button className="profile-button" onClick={() => navigate('settings')} aria-label="Open settings"><span className="avatar">{user.email?.[0]?.toUpperCase() || 'H'}</span><span>My workspace</span><Icon name="down" size={16} /></button></header>
      {!online && <div className="offline" role="status">You are offline. Connect to the internet to save changes.</div>}
      <main className="main-content">
        {(page !== 'home' || selected) && <button className="back-button" onClick={goBack}><Icon name="pay" size={19} /> Back</button>}
        {loading ? <div className="card panel">Loading your finances…</div> : loadError ? <div className="card panel"><p className="error">{loadError}</p><button className="secondary" onClick={refresh}>Retry</button></div> : <>
          {page === 'home' && <><div className="install-row"><InstallApp /></div><Dashboard data={data} month={month} setMonth={setMonth} openAction={openAction} navigate={navigate} /></>}
          {page === 'transactions' && <History data={data} onEdit={record => setDialog({ kind: 'edit', record })} />}
          {entityPage && <EntityView group={['parties', 'receive'].includes(page) ? 'parties' : 'vendors'} data={data} selected={selected} setSelected={selectItem} pendingOnly={['receive', 'pay'].includes(page)} openAction={openAction} />}
          {page === 'accounts' && <Accounts data={data} selected={selected} setSelected={selectItem} openAccount={() => setDialog({ kind: 'account' })} openAction={openAction} />}
          {page === 'reports' && <Reports data={data} month={month} setMonth={setMonth} onExport={(lines, bounds) => exportCSV('report', [['Period', ...bounds], ['Metric', 'Amount INR'], ...lines.map(([l, n]) => [l, n / 100])])} />}
          {page === 'more' && <><div className="page-heading"><div><div className="eyebrow">WORKSPACE</div><h1>More</h1><p>Access accounts, payments and settings.</p></div></div>
            <div className="more-grid">{moreLinks.map(([id, label, icon]) => <button className="more-link card" key={id} onClick={() => navigate(id)}><span className="row-icon blue"><Icon name={icon} /></span><strong>{label}</strong><Icon name="chevron" size={18} /></button>)}</div></>}
          {typePage && <><div className="page-heading"><div><div className="eyebrow">RECORDS</div><h1>{{ income: 'Income', purchases: 'Purchases', business: 'Business expenses', household: 'Household expenses' }[page]}</h1></div>
            <button className="primary" onClick={() => openAction(typePage)}><Icon name="plus" /> Add {page === 'purchases' ? 'purchase' : page === 'income' ? 'income' : 'expense'}</button></div>
            <div className="card panel"><TransactionList records={sortedRecords(data.transactions).filter(r => r.type === typePage || (page === 'income' && r.type === 'householdIncome') || (page === 'business' && r.type === 'purchase'))} data={data} onEdit={record => setDialog({ kind: 'edit', record })} /></div></>}
          {page === 'settings' && <><div className="page-heading"><div><div className="eyebrow">WORKSPACE</div><h1>Settings</h1><p>Account and data tools.</p></div><InstallApp /></div>
            <section className="card panel section"><Accounts data={data} selected={null} setSelected={id => navigate('accounts', id)}
              openAccount={() => setDialog({ kind: 'account' })} openAction={openAction} embedded /></section>
            <div className="card panel form-stack"><h2>Signed in account</h2><p>{user.email}</p><h2>Export and backup</h2><p className="muted">Download a CSV of transactions or a structured backup including audit history.</p>
              <button className="secondary" onClick={exportTransactions}><Icon name="download" /> Export transactions CSV</button>
              {[['parties', 'Parties'], ['vendors', 'Vendors'], ['businessExpense', 'Business expenses'], ['householdExpense', 'Household expenses']].map(([group, label]) =>
                <button className="secondary" key={group} onClick={() => exportGroup(group)}><Icon name="download" /> Export {label} CSV</button>)}
              <button className="secondary" onClick={exportBackup}><Icon name="download" /> Download full JSON backup</button>
              <button className="secondary" onClick={refresh}>Refresh data</button>
              <button className="danger-outline" onClick={() => signOut(auth)}><Icon name="logout" /> Sign out</button></div></>}
        </>}
      </main>
    </div>
    <nav className="bottom-nav" aria-label="Main navigation">{quickButtons}</nav>
    {menuOpen && <Modal title="Navigation" variant="drawer" onClose={closeMenu}>
      <nav className="drawer-nav" aria-label="All pages"><GroupedNavigation active={active} navigate={navigate} items={nav} /></nav>
    </Modal>}
    {(dialog?.kind === 'form' || dialog?.kind === 'edit') && <TransactionForm key={dialog.record?.id || dialog.type} type={dialog.record?.type || dialog.type} record={dialog.record} preset={dialog.preset} data={data} onClose={close} onSaved={saved} onVoid={record => { setVoidError(''); setDialog({ kind: 'confirmVoid', record }); }} />}
    {dialog?.kind === 'account' && <AccountForm onClose={close} onSaved={saved} accounts={data.accounts} />}
    {dialog?.kind === 'edit' && <></>}
    {dialog?.kind === 'confirmVoid' && <Modal title="Void transaction?" onClose={close}><div className="modal-body form-stack">
      <p>This removes the transaction’s financial effects. Its history will be retained.</p>{voidError && <p className="error">{voidError}</p>}
      <button className="danger" disabled={voidBusy} onClick={confirmVoid}>{voidBusy ? 'Voiding…' : 'Confirm void'}</button><button className="secondary" onClick={close}>Cancel</button>
    </div></Modal>}
    {toast && <div className="toast" role="status">{toast}</div>}
  </div>;
}
createRoot(document.getElementById('root')).render(<App />);
if (import.meta.env.PROD && 'serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
