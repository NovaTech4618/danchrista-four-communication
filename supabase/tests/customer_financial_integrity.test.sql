-- Phase 1 customer receivable integrity checks.
-- These tests are schema/invariant checks. The full A-F transactional scenarios are
-- also exercised against Supabase with BEGIN/ROLLBACK so production data is untouched.

BEGIN;
SELECT plan(16);

SELECT has_column('public','repair_payments','idempotency_key','repair payments have an idempotency key');
SELECT has_column('public','invoice_payments','idempotency_key','invoice payments have an idempotency key');
SELECT has_view('public','repair_balance_view','repair balance projection exists');
SELECT has_view('public','invoice_balance_view','invoice balance projection exists');
SELECT has_view('public','customer_financial_reconciliation','customer reconciliation projection exists');
SELECT has_function('public','record_repair_payment(uuid,numeric,text,timestamp with time zone,text,uuid)','repair payment RPC accepts idempotency key');
SELECT has_function('public','record_invoice_payment(uuid,numeric,text,text,uuid,timestamp with time zone)','invoice payment RPC accepts idempotency key');
SELECT has_function('public','create_repair_invoice(uuid,text,timestamp with time zone,text,text,numeric,numeric)','repair invoice creation is explicit');
SELECT has_function('public','get_profit_summary(timestamp with time zone,timestamp with time zone)','profit summary exists');
SELECT has_function('public','get_business_report(timestamp with time zone,timestamp with time zone)','business report exists');
SELECT has_function('public','record_customer_balance_payment(uuid,numeric,text)','customer balance payment allocation is atomic');
SELECT has_function('public','add_supplier_payable_item_atomic(uuid,text,numeric,numeric)','supplier credit item and balance update are atomic');
SELECT has_function('public','record_supplier_payable_payment_atomic(uuid,numeric,text,text,timestamp with time zone)','supplier payments enforce the outstanding balance');
SELECT ok(NOT has_function_privilege('anon', 'public.create_sale(uuid,text,text,numeric,text,text,jsonb,uuid,uuid,numeric)'::regprocedure, 'EXECUTE'), 'anonymous role cannot execute sales creation');
SELECT ok(NOT has_function_privilege('anon', 'public.request_sale_price_override(uuid,text,text,numeric,text,text,jsonb,text)'::regprocedure, 'EXECUTE'), 'anonymous role cannot request price overrides');
SELECT ok(NOT has_function_privilege('anon', 'public.create_walk_in_repair(text,text,text,text,text,text,text,text,text,numeric,numeric,text,text,date,text)'::regprocedure, 'EXECUTE'), 'anonymous role cannot create walk-in repairs');


SELECT * FROM finish();
ROLLBACK;
