# Hisab Kitab

A mobile-first, single-user business and household finance PWA. Built with React, Vite, Tailwind CSS, Firebase Authentication and Cloud Firestore. Netlify configuration is included. No paid APIs, Firebase Storage, Cloud Functions or separate backend are used.

## Local development

Use Node.js 24 and pnpm 11.

```sh
pnpm install
pnpm test
pnpm dev
```

The app displays a setup message until Firebase is configured. No sample financial records are seeded.

## Firebase Spark setup

1. Create a Firebase project on the Spark plan. Do not enable billing.
2. Enable Email/Password in Authentication. Create the single authorized user in the Firebase console. Copy its UID.
3. Create a Cloud Firestore database in production mode in an appropriate region. Register a web app to obtain the web configuration.
4. Copy `.env.example` to `.env.local`. Fill in the web configuration and `VITE_AUTHORIZED_UID`. Never put a password in an environment variable or commit `.env.local`.
5. Replace `REPLACE_WITH_AUTHORIZED_UID` in `firestore.rules` with that same UID. Publish the rules and indexes from the Firebase console or use the Firebase CLI with the correct project selected. Do not use test-mode rules. The checked-in rules deny access until the UID is replaced.
6. Start the app and sign in with the account created in step 2. There is no public sign-up screen.

The web configuration identifies the Firebase project and is included in the browser bundle. Authorization is enforced by Firebase Authentication and the UID check in Firestore rules. Never share a password, service account key or other private credential in the source repository.

## Netlify

Connect the repository to Netlify using its free plan. The included `netlify.toml` builds with `pnpm build` and publishes `dist`. Set the same `VITE_*` variables in the Netlify build environment and redeploy after changes. Use a free Netlify subdomain and add that domain to Firebase Authentication's authorized domains. No paid domain is required.

```sh
pnpm build
pnpm preview
```

The PWA includes a manifest, icons and a versioned service worker for the static app shell. Financial data is fetched from the server. Writes use online Firestore transactions and are only shown as saved after the commit completes. Offline financial writes are unavailable.

## Financial design

- All amounts are integer paise. Business dates are ISO date-only strings interpreted in Asia/Kolkata. Creation and update timestamps are stored separately.
- A sale or purchase contains its initial payment. Later receipts and vendor payments affect balances without creating another sale or purchase.
- Transactions are the source of truth. Account and contact balances are materialized in the same Firestore transaction as each record and audit entry. Normalized names are encoded as stable IDs within separate collections.
- Edits reverse the previous effects and apply the new effects atomically. Voiding preserves the record and writes an audit entry. Contact history is checked before a dated payment or edit, with version checks to detect concurrent changes. A payment cannot make a contact's dated pending amount negative.
- Transfers move money between accounts. Opening entries are excluded from income. Household spending is separate from business expenses. Cash flow is not accounting profit.
- Monthly reports use the actual transaction date. Pending balances and closing balances are calculated through the selected end date. Opening balance before the period excludes entries dated inside the period.
- Security rules restrict all collections to one UID and validate basic record fields. The authorized user is trusted to operate the client. Rules do not independently recompute the entire ledger.

## Data and backups

Settings provides CSV exports for transactions, contacts and expenses, plus a JSON backup containing all collections and audit logs. Reports can be exported from Reports. Store backups securely because they contain private financial data. Managed automatic backups are not configured. The JSON is a portable recovery record. There is no one-click restore; recovery requires reviewing and restoring records and their corresponding balances together.

The app reads collections in pages on sign-in or explicit refresh and updates the local view after confirmed writes. This keeps listeners to a minimum. Firestore free quotas still apply. For a large ledger, review read usage and consider a more selective reporting strategy before exceeding free limits.

## Verification

`pnpm test` runs independent financial calculation tests. `pnpm build` checks the production bundle. Before using real data, verify login persistence, UID-denied access, atomic writes, edits, voids, mobile layouts and network interruption against your configured Firebase project. These live checks require the project and authorized account.

## Main files

- `src/finance.js` — shared financial calculations and validation
- `src/store.js` — Firestore reads, atomic writes and audit history
- `src/forms.jsx`, `src/components.jsx` — reusable mobile forms and selectors
- `src/views.jsx` — dashboard, history, contacts, accounts and reports
- `firestore.rules` — single-UID access restrictions
- `test/finance.test.js` — calculation tests
