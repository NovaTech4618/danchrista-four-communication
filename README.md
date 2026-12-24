# Amezing Limited

Amezing Limited is a private shop operations platform for phone sales, repairs, inventory, parts movements, engineer accounts, customer balances, supplier payables, daily cash control and reporting.

The public website introduces Amezing Limited and its customer services. The operational workspace is private: only the owner and invited staff can sign in, and each role is limited to its assigned permissions.

## Main capabilities

- **Daily shop control:** opening float, recorded income and expenses, cash and payment-method reconciliation, daily close and prior-day recovery.
- **Sales and receipts:** sales entry, invoices, receipts, returns and refunds.
- **Repairs and devices:** repair intake, device history, job status, parts, handover and customer records.
- **Inventory:** phone parts, accessories, purchases, suppliers, stock movements, opening stock and physical verification.
- **People and balances:** customer debtors, supplier creditors, engineer ledgers, payments and transaction histories.
- **Parts accountability:** parts issued to engineers, returns, outstanding items and dated movement records.
- **Operations support:** alerts, activity history, reports, WhatsApp workflows and a free database-grounded shop assistant.

## Technology

- Next.js App Router, React and TypeScript
- Tailwind CSS
- Supabase Auth and PostgreSQL
- Vercel deployment and Progressive Web App support

## Local development

Requirements: Node.js 20 or later and access to the configured Supabase project.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Fill in the required Supabase and any enabled WhatsApp environment variables in `.env.local`. Never commit real credentials or put server secrets in variables prefixed with `NEXT_PUBLIC_`.

## Quality checks

```bash
npm run lint
npm run typecheck
npm run build
```

## Free shop assistant

The Amezing shop assistant uses authenticated, company-scoped database records and deterministic local logic. It can prepare a daily briefing and answer supported operational questions without calling a paid AI API. It must not claim to perform actions or invent figures it cannot verify.

## Release and data safety

- Preview deployments and production deployments are separate.
- Database migrations must be reviewed and tested before being applied to production.
- Daily closing requires staff to verify actual cash and payment methods; an unfinished day must not be silently marked closed.
- Customer debts, supplier payables and engineer balances remain in their own ledgers and carry forward across business days.
- Never commit service-role keys, access tokens, customer data or signing credentials.

## Project status

The application is actively maintained. A successful build or preview is not, by itself, proof that all live shop workflows have passed end-to-end testing. Before a release, verify role permissions, mobile layouts, key transaction flows, daily opening/closing, backups and the production configuration.
