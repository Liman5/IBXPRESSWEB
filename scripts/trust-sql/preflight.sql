-- Lecture seule sur copie anonymisée du schéma 162. Aucun identifiant personnel.
begin read only;
select current_setting('server_version') as version, to_regclass('public.reconciliation_records') is not null as has_old_reconciliation,
 exists(select from pg_extension where extname='vector') as vector_installed,
 to_regprocedure('public.pay_chat_invoice_wallet(uuid,uuid,uuid,jsonb,numeric)') is not null as invoice_rpc,
 (select count(*) from public.admins where is_active and level='owner') as active_owners,
 (select count(*) from public.wallet_withdrawals where status in ('pending','processing')) as open_withdrawals,
 (select count(*) from public.ledger_entries e join public.wallet_accounts a on a.id=e.account_id where a.currency='XOF' and e.amount<>trunc(e.amount)) as xof_fractions,
 (select count(*) from (select t.id from public.ledger_transactions t left join public.ledger_entries e on t.id=e.transaction_id where t.status='posted' group by t.id having count(e.id)<2 or sum(case e.direction when 'credit' then e.amount else -e.amount end)<>0) t) as unbalanced,
 (select count(*) from public.orders where payment_status='cod_pending') as pending_cash,
 (select count(*) from public.delivery_disputes where status not in ('closed','rejected','resolved')) as open_cases;
rollback;
