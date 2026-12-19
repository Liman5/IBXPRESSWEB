# Objets SQL actifs dès migration

Résultat du différentiel du catalogue public sur le laboratoire sans la suppression optionnelle 73. Pour chaque objet, la dernière migration qui a changé sa définition. Les actions conditionnelles restent soumises aux prédicats des fonctions. Les options du serveur ne désinstallent aucun de ces objets. Les contraintes et index de l’historique inchangés sont exclus. Les colonnes NOT NULL du catalogue PostgreSQL 19 peuvent apparaître comme contraintes.

|Migration|Type|Relation|Nom|Définition effective|
|---|---|---|---|---|
|163_trust_legal.sql|Contrainte|trust_acceptances|trust_acceptances_accepted_at_not_null|NOT NULL accepted_at|
|163_trust_legal.sql|Contrainte|trust_acceptances|trust_acceptances_context_not_null|NOT NULL context|
|163_trust_legal.sql|Contrainte|trust_acceptances|trust_acceptances_fingerprint_not_null|NOT NULL fingerprint|
|163_trust_legal.sql|Contrainte|trust_acceptances|trust_acceptances_pkey|PRIMARY KEY (user_id, version_id)|
|163_trust_legal.sql|Contrainte|trust_acceptances|trust_acceptances_user_id_not_null|NOT NULL user_id|
|163_trust_legal.sql|Contrainte|trust_acceptances|trust_acceptances_version_id_fingerprint_fkey|FOREIGN KEY (version_id, fingerprint) REFERENCES trust_versions(id, fingerprint)|
|163_trust_legal.sql|Contrainte|trust_acceptances|trust_acceptances_version_id_not_null|NOT NULL version_id|
|163_trust_legal.sql|Contrainte|trust_audit|trust_audit_action_not_null|NOT NULL action|
|163_trust_legal.sql|Contrainte|trust_audit|trust_audit_actor_not_null|NOT NULL actor|
|163_trust_legal.sql|Contrainte|trust_audit|trust_audit_after_state_not_null|NOT NULL after_state|
|163_trust_legal.sql|Contrainte|trust_audit|trust_audit_id_not_null|NOT NULL id|
|163_trust_legal.sql|Contrainte|trust_audit|trust_audit_pkey|PRIMARY KEY (id)|
|163_trust_legal.sql|Contrainte|trust_audit|trust_audit_recorded_at_not_null|NOT NULL recorded_at|
|163_trust_legal.sql|Contrainte|trust_audit|trust_audit_version_id_fkey|FOREIGN KEY (version_id) REFERENCES trust_versions(id)|
|163_trust_legal.sql|Contrainte|trust_bindings|trust_bindings_bound_at_not_null|NOT NULL bound_at|
|163_trust_legal.sql|Contrainte|trust_bindings|trust_bindings_object_id_not_null|NOT NULL object_id|
|163_trust_legal.sql|Contrainte|trust_bindings|trust_bindings_object_type_not_null|NOT NULL object_type|
|163_trust_legal.sql|Contrainte|trust_bindings|trust_bindings_pkey|PRIMARY KEY (object_type, object_id, version_id)|
|163_trust_legal.sql|Contrainte|trust_bindings|trust_bindings_version_id_fkey|FOREIGN KEY (version_id) REFERENCES trust_versions(id)|
|163_trust_legal.sql|Contrainte|trust_bindings|trust_bindings_version_id_not_null|NOT NULL version_id|
|163_trust_legal.sql|Contrainte|trust_operator|trust_operator_details_not_null|NOT NULL details|
|163_trust_legal.sql|Contrainte|trust_operator|trust_operator_pkey|PRIMARY KEY (singleton)|
|163_trust_legal.sql|Contrainte|trust_operator|trust_operator_revision_not_null|NOT NULL revision|
|163_trust_legal.sql|Contrainte|trust_operator|trust_operator_singleton_check|CHECK (singleton)|
|163_trust_legal.sql|Contrainte|trust_operator|trust_operator_singleton_not_null|NOT NULL singleton|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_acceptance_not_null|NOT NULL acceptance|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_audience_not_null|NOT NULL audience|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_body_not_null|NOT NULL body|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_category_not_null|NOT NULL category|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_editor_not_null|NOT NULL editor|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_features_not_null|NOT NULL features|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_fingerprint_not_null|NOT NULL fingerprint|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_id_fingerprint_key|UNIQUE (id, fingerprint)|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_id_not_null|NOT NULL id|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_operator_not_null|NOT NULL operator|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_pkey|PRIMARY KEY (id)|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_revision_not_null|NOT NULL revision|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_slug_check|CHECK (slug ~ '^[a-z][a-z0-9-]{1,63}$'::text)|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_slug_not_null|NOT NULL slug|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_slug_version_key|UNIQUE (slug, version)|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_status_check|CHECK (status = ANY (ARRAY['draft'::text, 'review'::text, 'approved'::text, 'published'::text, 'archived'::text]))|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_status_not_null|NOT NULL status|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_summary_not_null|NOT NULL summary|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_title_not_null|NOT NULL title|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_version_check|CHECK (version > 0)|
|163_trust_legal.sql|Contrainte|trust_versions|trust_versions_version_not_null|NOT NULL version|
|163_trust_legal.sql|Déclencheur|delivery_disputes|trust_dispute|CREATE TRIGGER trust_dispute AFTER INSERT ON delivery_disputes FOR EACH ROW EXECUTE FUNCTION trust_bind('dispute')|
|163_trust_legal.sql|Déclencheur|delivery_orders|trust_delivery|CREATE TRIGGER trust_delivery AFTER INSERT ON delivery_orders FOR EACH ROW EXECUTE FUNCTION trust_bind('delivery')|
|163_trust_legal.sql|Déclencheur|orders|trust_order|CREATE TRIGGER trust_order AFTER INSERT ON orders FOR EACH ROW EXECUTE FUNCTION trust_bind('order')|
|163_trust_legal.sql|Déclencheur|trust_acceptances|protect_acceptance|CREATE TRIGGER protect_acceptance BEFORE DELETE OR UPDATE ON trust_acceptances FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|163_trust_legal.sql|Déclencheur|trust_audit|protect_audit|CREATE TRIGGER protect_audit BEFORE DELETE OR UPDATE ON trust_audit FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|163_trust_legal.sql|Déclencheur|trust_bindings|protect_binding|CREATE TRIGGER protect_binding BEFORE DELETE OR UPDATE ON trust_bindings FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|163_trust_legal.sql|Déclencheur|trust_versions|protect_version|CREATE TRIGGER protect_version BEFORE DELETE OR UPDATE ON trust_versions FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|163_trust_legal.sql|Index unique|trust_acceptances|trust_acceptances_pkey|CREATE UNIQUE INDEX trust_acceptances_pkey ON public.trust_acceptances USING btree (user_id, version_id)|
|163_trust_legal.sql|Index unique|trust_audit|trust_audit_pkey|CREATE UNIQUE INDEX trust_audit_pkey ON public.trust_audit USING btree (id)|
|163_trust_legal.sql|Index unique|trust_bindings|trust_bindings_pkey|CREATE UNIQUE INDEX trust_bindings_pkey ON public.trust_bindings USING btree (object_type, object_id, version_id)|
|163_trust_legal.sql|Index unique|trust_operator|trust_operator_pkey|CREATE UNIQUE INDEX trust_operator_pkey ON public.trust_operator USING btree (singleton)|
|163_trust_legal.sql|Index unique|trust_versions|trust_versions_id_fingerprint_key|CREATE UNIQUE INDEX trust_versions_id_fingerprint_key ON public.trust_versions USING btree (id, fingerprint)|
|163_trust_legal.sql|Index unique|trust_versions|trust_versions_pkey|CREATE UNIQUE INDEX trust_versions_pkey ON public.trust_versions USING btree (id)|
|163_trust_legal.sql|Index unique|trust_versions|trust_versions_slug_version_key|CREATE UNIQUE INDEX trust_versions_slug_version_key ON public.trust_versions USING btree (slug, version)|
|164_trust_ledger.sql|Déclencheur|ledger_entries|trust_ledger_guard|CREATE TRIGGER trust_ledger_guard BEFORE INSERT ON ledger_entries FOR EACH ROW EXECUTE FUNCTION trust_check_entry()|
|165_trust_cash.sql|Contrainte|trust_cash_limits|trust_cash_limits_ceiling_check|CHECK (ceiling > 0)|
|165_trust_cash.sql|Contrainte|trust_cash_limits|trust_cash_limits_ceiling_not_null|NOT NULL ceiling|
|165_trust_cash.sql|Contrainte|trust_cash_limits|trust_cash_limits_level_check|CHECK (level >= 1 AND level <= 5)|
|165_trust_cash.sql|Contrainte|trust_cash_limits|trust_cash_limits_level_not_null|NOT NULL level|
|165_trust_cash.sql|Contrainte|trust_cash_limits|trust_cash_limits_pkey|PRIMARY KEY (level)|
|165_trust_cash.sql|Contrainte|trust_cash_receipts|trust_cash_receipts_check|CHECK (gross = (net + commission))|
|165_trust_cash.sql|Contrainte|trust_cash_receipts|trust_cash_receipts_collected_at_not_null|NOT NULL collected_at|
|165_trust_cash.sql|Contrainte|trust_cash_receipts|trust_cash_receipts_commission_check|CHECK (commission >= 0)|
|165_trust_cash.sql|Contrainte|trust_cash_receipts|trust_cash_receipts_commission_not_null|NOT NULL commission|
|165_trust_cash.sql|Contrainte|trust_cash_receipts|trust_cash_receipts_delivery_id_fkey|FOREIGN KEY (delivery_id) REFERENCES delivery_orders(id)|
|165_trust_cash.sql|Contrainte|trust_cash_receipts|trust_cash_receipts_delivery_id_not_null|NOT NULL delivery_id|
|165_trust_cash.sql|Contrainte|trust_cash_receipts|trust_cash_receipts_driver_id_fkey|FOREIGN KEY (driver_id) REFERENCES delivery_drivers(id)|
|165_trust_cash.sql|Contrainte|trust_cash_receipts|trust_cash_receipts_driver_id_not_null|NOT NULL driver_id|
|165_trust_cash.sql|Contrainte|trust_cash_receipts|trust_cash_receipts_gross_check|CHECK (gross > 0)|
|165_trust_cash.sql|Contrainte|trust_cash_receipts|trust_cash_receipts_gross_not_null|NOT NULL gross|
|165_trust_cash.sql|Contrainte|trust_cash_receipts|trust_cash_receipts_net_check|CHECK (net >= 0)|
|165_trust_cash.sql|Contrainte|trust_cash_receipts|trust_cash_receipts_net_not_null|NOT NULL net|
|165_trust_cash.sql|Contrainte|trust_cash_receipts|trust_cash_receipts_order_id_fkey|FOREIGN KEY (order_id) REFERENCES orders(id)|
|165_trust_cash.sql|Contrainte|trust_cash_receipts|trust_cash_receipts_order_id_not_null|NOT NULL order_id|
|165_trust_cash.sql|Contrainte|trust_cash_receipts|trust_cash_receipts_pkey|PRIMARY KEY (delivery_id)|
|165_trust_cash.sql|Contrainte|trust_cash_receipts|trust_cash_receipts_receipt_key|UNIQUE (receipt)|
|165_trust_cash.sql|Contrainte|trust_cash_receipts|trust_cash_receipts_receipt_not_null|NOT NULL receipt|
|165_trust_cash.sql|Contrainte|trust_cash_settlements|trust_cash_settlements_amount_check|CHECK (amount > 0)|
|165_trust_cash.sql|Contrainte|trust_cash_settlements|trust_cash_settlements_amount_not_null|NOT NULL amount|
|165_trust_cash.sql|Contrainte|trust_cash_settlements|trust_cash_settlements_confirmed_at_not_null|NOT NULL confirmed_at|
|165_trust_cash.sql|Contrainte|trust_cash_settlements|trust_cash_settlements_driver_id_fkey|FOREIGN KEY (driver_id) REFERENCES delivery_drivers(id)|
|165_trust_cash.sql|Contrainte|trust_cash_settlements|trust_cash_settlements_driver_id_not_null|NOT NULL driver_id|
|165_trust_cash.sql|Contrainte|trust_cash_settlements|trust_cash_settlements_pkey|PRIMARY KEY (transaction_id)|
|165_trust_cash.sql|Contrainte|trust_cash_settlements|trust_cash_settlements_transaction_id_fkey|FOREIGN KEY (transaction_id) REFERENCES payment_transactions(id)|
|165_trust_cash.sql|Contrainte|trust_cash_settlements|trust_cash_settlements_transaction_id_not_null|NOT NULL transaction_id|
|165_trust_cash.sql|Déclencheur|delivery_direct|trust_direct_limit|CREATE TRIGGER trust_direct_limit BEFORE INSERT OR UPDATE ON delivery_direct FOR EACH ROW EXECUTE FUNCTION trust_guard_mission()|
|165_trust_cash.sql|Déclencheur|delivery_orders|trust_assign_limit|CREATE TRIGGER trust_assign_limit BEFORE INSERT OR UPDATE OF driver_id ON delivery_orders FOR EACH ROW EXECUTE FUNCTION trust_guard_mission()|
|165_trust_cash.sql|Déclencheur|delivery_payouts|trust_payout_source|CREATE TRIGGER trust_payout_source BEFORE INSERT OR UPDATE OF status ON delivery_payouts FOR EACH ROW WHEN (new.status = ANY (ARRAY['pending'::text, 'available'::text])) EXECUTE FUNCTION trust_no_cash_credit()|
|165_trust_cash.sql|Déclencheur|orders|trust_capture_cash|CREATE TRIGGER trust_capture_cash AFTER UPDATE OF payment_status ON orders FOR EACH ROW EXECUTE FUNCTION trust_cash_collect()|
|165_trust_cash.sql|Déclencheur|trust_cash_receipts|trust_receipt_history|CREATE TRIGGER trust_receipt_history BEFORE DELETE OR UPDATE ON trust_cash_receipts FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|165_trust_cash.sql|Déclencheur|trust_cash_settlements|trust_settlement_history|CREATE TRIGGER trust_settlement_history BEFORE DELETE OR UPDATE ON trust_cash_settlements FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|165_trust_cash.sql|Index unique|trust_cash_limits|trust_cash_limits_pkey|CREATE UNIQUE INDEX trust_cash_limits_pkey ON public.trust_cash_limits USING btree (level)|
|165_trust_cash.sql|Index unique|trust_cash_receipts|trust_cash_receipts_pkey|CREATE UNIQUE INDEX trust_cash_receipts_pkey ON public.trust_cash_receipts USING btree (delivery_id)|
|165_trust_cash.sql|Index unique|trust_cash_receipts|trust_cash_receipts_receipt_key|CREATE UNIQUE INDEX trust_cash_receipts_receipt_key ON public.trust_cash_receipts USING btree (receipt)|
|165_trust_cash.sql|Index unique|trust_cash_settlements|trust_cash_settlements_pkey|CREATE UNIQUE INDEX trust_cash_settlements_pkey ON public.trust_cash_settlements USING btree (transaction_id)|
|166_trust_mediation.sql|Contrainte|conversations|conversations_buyer_id_not_null|SUPPRIMÉ|
|166_trust_mediation.sql|Contrainte|conversations|conversations_dispute_id_fkey|FOREIGN KEY (dispute_id) REFERENCES delivery_disputes(id)|
|166_trust_mediation.sql|Contrainte|conversations|conversations_dispute_id_key|UNIQUE (dispute_id)|
|166_trust_mediation.sql|Contrainte|conversations|conversations_seller_id_not_null|SUPPRIMÉ|
|166_trust_mediation.sql|Contrainte|conversations|trust_thread_scope|CHECK (dispute_id IS NULL AND buyer_id IS NOT NULL AND seller_id IS NOT NULL OR dispute_id IS NOT NULL AND buyer_id IS NULL AND seller_id IS NULL AND channel = 'internal'::text)|
|166_trust_mediation.sql|Contrainte|trust_evidence|trust_evidence_author_not_null|NOT NULL author|
|166_trust_mediation.sql|Contrainte|trust_evidence|trust_evidence_bytes_check|CHECK (bytes >= 1 AND bytes <= 4194304)|
|166_trust_mediation.sql|Contrainte|trust_evidence|trust_evidence_bytes_not_null|NOT NULL bytes|
|166_trust_mediation.sql|Contrainte|trust_evidence|trust_evidence_created_at_not_null|NOT NULL created_at|
|166_trust_mediation.sql|Contrainte|trust_evidence|trust_evidence_id_not_null|NOT NULL id|
|166_trust_mediation.sql|Contrainte|trust_evidence|trust_evidence_legal_hold_not_null|NOT NULL legal_hold|
|166_trust_mediation.sql|Contrainte|trust_evidence|trust_evidence_mime_check|CHECK (mime = ANY (ARRAY['image/png'::text, 'image/jpeg'::text, 'image/webp'::text, 'application/pdf'::text, 'video/mp4'::text]))|
|166_trust_mediation.sql|Contrainte|trust_evidence|trust_evidence_mime_not_null|NOT NULL mime|
|166_trust_mediation.sql|Contrainte|trust_evidence|trust_evidence_object_key_key|UNIQUE (object_key)|
|166_trust_mediation.sql|Contrainte|trust_evidence|trust_evidence_object_key_not_null|NOT NULL object_key|
|166_trust_mediation.sql|Contrainte|trust_evidence|trust_evidence_pkey|PRIMARY KEY (id)|
|166_trust_mediation.sql|Contrainte|trust_evidence|trust_evidence_sha256_check|CHECK (sha256 ~ '^[0-9a-f]{64}$'::text)|
|166_trust_mediation.sql|Contrainte|trust_evidence|trust_evidence_sha256_not_null|NOT NULL sha256|
|166_trust_mediation.sql|Contrainte|trust_evidence|trust_evidence_thread_fkey|FOREIGN KEY (thread) REFERENCES conversations(id)|
|166_trust_mediation.sql|Contrainte|trust_evidence|trust_evidence_thread_not_null|NOT NULL thread|
|166_trust_mediation.sql|Contrainte|trust_internal_notes|trust_internal_notes_author_not_null|NOT NULL author|
|166_trust_mediation.sql|Contrainte|trust_internal_notes|trust_internal_notes_body_check|CHECK (length(TRIM(BOTH FROM body)) >= 1 AND length(TRIM(BOTH FROM body)) <= 4000)|
|166_trust_mediation.sql|Contrainte|trust_internal_notes|trust_internal_notes_body_not_null|NOT NULL body|
|166_trust_mediation.sql|Contrainte|trust_internal_notes|trust_internal_notes_created_at_not_null|NOT NULL created_at|
|166_trust_mediation.sql|Contrainte|trust_internal_notes|trust_internal_notes_id_not_null|NOT NULL id|
|166_trust_mediation.sql|Contrainte|trust_internal_notes|trust_internal_notes_pkey|PRIMARY KEY (id)|
|166_trust_mediation.sql|Contrainte|trust_internal_notes|trust_internal_notes_reason_check|CHECK (length(TRIM(BOTH FROM reason)) >= 3 AND length(TRIM(BOTH FROM reason)) <= 200)|
|166_trust_mediation.sql|Contrainte|trust_internal_notes|trust_internal_notes_reason_not_null|NOT NULL reason|
|166_trust_mediation.sql|Contrainte|trust_internal_notes|trust_internal_notes_thread_fkey|FOREIGN KEY (thread) REFERENCES conversations(id)|
|166_trust_mediation.sql|Contrainte|trust_internal_notes|trust_internal_notes_thread_not_null|NOT NULL thread|
|166_trust_mediation.sql|Contrainte|trust_members|trust_members_added_by_not_null|NOT NULL added_by|
|166_trust_mediation.sql|Contrainte|trust_members|trust_members_joined_at_not_null|NOT NULL joined_at|
|166_trust_mediation.sql|Contrainte|trust_members|trust_members_pkey|PRIMARY KEY (thread, user_id)|
|166_trust_mediation.sql|Contrainte|trust_members|trust_members_role_check|CHECK (role = ANY (ARRAY['buyer'::text, 'seller'::text, 'driver'::text, 'mediator'::text]))|
|166_trust_mediation.sql|Contrainte|trust_members|trust_members_role_not_null|NOT NULL role|
|166_trust_mediation.sql|Contrainte|trust_members|trust_members_thread_fkey|FOREIGN KEY (thread) REFERENCES conversations(id)|
|166_trust_mediation.sql|Contrainte|trust_members|trust_members_thread_not_null|NOT NULL thread|
|166_trust_mediation.sql|Contrainte|trust_members|trust_members_user_id_fkey|FOREIGN KEY (user_id) REFERENCES profiles(id)|
|166_trust_mediation.sql|Contrainte|trust_members|trust_members_user_id_not_null|NOT NULL user_id|
|166_trust_mediation.sql|Déclencheur|messages|protect_trust_messages|CREATE TRIGGER protect_trust_messages BEFORE DELETE OR UPDATE ON messages FOR EACH ROW EXECUTE FUNCTION trust_message_guard()|
|166_trust_mediation.sql|Déclencheur|trust_internal_notes|trust_private_notes|CREATE TRIGGER trust_private_notes BEFORE DELETE OR UPDATE ON trust_internal_notes FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|166_trust_mediation.sql|Index unique|conversations|conversations_dispute_id_key|CREATE UNIQUE INDEX conversations_dispute_id_key ON public.conversations USING btree (dispute_id)|
|166_trust_mediation.sql|Index unique|trust_evidence|trust_evidence_object_key_key|CREATE UNIQUE INDEX trust_evidence_object_key_key ON public.trust_evidence USING btree (object_key)|
|166_trust_mediation.sql|Index unique|trust_evidence|trust_evidence_pkey|CREATE UNIQUE INDEX trust_evidence_pkey ON public.trust_evidence USING btree (id)|
|166_trust_mediation.sql|Index unique|trust_internal_notes|trust_internal_notes_pkey|CREATE UNIQUE INDEX trust_internal_notes_pkey ON public.trust_internal_notes USING btree (id)|
|166_trust_mediation.sql|Index unique|trust_members|trust_members_pkey|CREATE UNIQUE INDEX trust_members_pkey ON public.trust_members USING btree (thread, user_id)|
|167_trust_protection.sql|Contrainte|ledger_entries|trust_reserve_min|TRIGGER DEFERRABLE INITIALLY DEFERRED|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_allocated_not_null|NOT NULL allocated|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_check|CHECK (net >= 1 AND net <= gross)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_check1|CHECK (hold_tx IS NULL OR release_tx IS NULL)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_discount_check|CHECK (discount >= 0)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_discount_not_null|NOT NULL discount|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_dispute_fkey|FOREIGN KEY (dispute) REFERENCES delivery_disputes(id)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_gross_check|CHECK (gross > 0)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_gross_not_null|NOT NULL gross|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_hold_tx_fkey|FOREIGN KEY (hold_tx) REFERENCES ledger_transactions(id)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_hold_tx_key|UNIQUE (hold_tx)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_item_id_not_null|NOT NULL item_id|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_mission_fkey|FOREIGN KEY (mission) REFERENCES delivery_orders(id)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_net_not_null|NOT NULL net|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_order_id_fkey|FOREIGN KEY (order_id) REFERENCES trust_order_terms(order_id)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_order_id_not_null|NOT NULL order_id|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_original_item_fkey|FOREIGN KEY (original_item) REFERENCES order_items(id)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_original_item_not_null|NOT NULL original_item|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_pending_fkey|FOREIGN KEY (pending) REFERENCES wallet_accounts(id)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_pending_not_null|NOT NULL pending|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_pkey|PRIMARY KEY (item_id)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_quantity_check|CHECK (quantity > 0)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_quantity_not_null|NOT NULL quantity|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_release_tx_fkey|FOREIGN KEY (release_tx) REFERENCES ledger_transactions(id)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_release_tx_key|UNIQUE (release_tx)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_resolution_tx_fkey|FOREIGN KEY (resolution_tx) REFERENCES ledger_transactions(id)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_resolution_tx_key|UNIQUE (resolution_tx)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_seller_id_fkey|FOREIGN KEY (seller_id) REFERENCES seller_profiles(id)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_seller_id_not_null|NOT NULL seller_id|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_source_fkey|FOREIGN KEY (source) REFERENCES ledger_entries(id)|
|167_trust_protection.sql|Contrainte|trust_lines|trust_lines_source_not_null|NOT NULL source|
|167_trust_protection.sql|Contrainte|trust_order_terms|trust_order_terms_driver_min_not_null|NOT NULL driver_min|
|167_trust_protection.sql|Contrainte|trust_order_terms|trust_order_terms_order_id_fkey|FOREIGN KEY (order_id) REFERENCES orders(id)|
|167_trust_protection.sql|Contrainte|trust_order_terms|trust_order_terms_order_id_not_null|NOT NULL order_id|
|167_trust_protection.sql|Contrainte|trust_order_terms|trust_order_terms_pkey|PRIMARY KEY (order_id)|
|167_trust_protection.sql|Contrainte|trust_order_terms|trust_order_terms_protection_min_not_null|NOT NULL protection_min|
|167_trust_protection.sql|Contrainte|trust_order_terms|trust_order_terms_rule_id_fkey|FOREIGN KEY (rule_id) REFERENCES trust_release_rules(id)|
|167_trust_protection.sql|Contrainte|trust_order_terms|trust_order_terms_rule_id_not_null|NOT NULL rule_id|
|167_trust_protection.sql|Contrainte|trust_order_terms|trust_order_terms_seller_min_not_null|NOT NULL seller_min|
|167_trust_protection.sql|Contrainte|trust_release_rules|trust_release_rules_approved_by_not_null|NOT NULL approved_by|
|167_trust_protection.sql|Contrainte|trust_release_rules|trust_release_rules_check|CHECK (seller_min >= protection_min AND seller_min <= 1440)|
|167_trust_protection.sql|Contrainte|trust_release_rules|trust_release_rules_check1|CHECK (approved_by <> reviewed_by)|
|167_trust_protection.sql|Contrainte|trust_release_rules|trust_release_rules_driver_min_check|CHECK (driver_min >= 1 AND driver_min <= 300)|
|167_trust_protection.sql|Contrainte|trust_release_rules|trust_release_rules_driver_min_not_null|NOT NULL driver_min|
|167_trust_protection.sql|Contrainte|trust_release_rules|trust_release_rules_enabled_not_null|NOT NULL enabled|
|167_trust_protection.sql|Contrainte|trust_release_rules|trust_release_rules_id_not_null|NOT NULL id|
|167_trust_protection.sql|Contrainte|trust_release_rules|trust_release_rules_pkey|PRIMARY KEY (id)|
|167_trust_protection.sql|Contrainte|trust_release_rules|trust_release_rules_protection_min_check|CHECK (protection_min >= 1 AND protection_min <= 1440)|
|167_trust_protection.sql|Contrainte|trust_release_rules|trust_release_rules_protection_min_not_null|NOT NULL protection_min|
|167_trust_protection.sql|Contrainte|trust_release_rules|trust_release_rules_reviewed_by_not_null|NOT NULL reviewed_by|
|167_trust_protection.sql|Contrainte|trust_release_rules|trust_release_rules_seller_min_not_null|NOT NULL seller_min|
|167_trust_protection.sql|Déclencheur|delivery_orders|trust_delivery_clock|CREATE TRIGGER trust_delivery_clock AFTER UPDATE OF status, delivered_at ON delivery_orders FOR EACH ROW EXECUTE FUNCTION trust_delivery_clock()|
|167_trust_protection.sql|Déclencheur|ledger_entries|trust_purchase_lines|CREATE TRIGGER trust_purchase_lines AFTER INSERT ON ledger_entries FOR EACH ROW EXECUTE FUNCTION trust_fund_lines()|
|167_trust_protection.sql|Déclencheur|ledger_entries|trust_reserve_min|CREATE CONSTRAINT TRIGGER trust_reserve_min AFTER INSERT ON ledger_entries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (new.direction = 'debit'::text) EXECUTE FUNCTION trust_minimum()|
|167_trust_protection.sql|Déclencheur|orders|trust_new_terms|CREATE TRIGGER trust_new_terms AFTER INSERT ON orders FOR EACH ROW EXECUTE FUNCTION trust_terms()|
|167_trust_protection.sql|Déclencheur|trust_order_terms|trust_terms_locked|CREATE TRIGGER trust_terms_locked BEFORE DELETE OR UPDATE ON trust_order_terms FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|167_trust_protection.sql|Index unique|trust_lines|trust_lines_hold_tx_key|CREATE UNIQUE INDEX trust_lines_hold_tx_key ON public.trust_lines USING btree (hold_tx)|
|167_trust_protection.sql|Index unique|trust_lines|trust_lines_pkey|CREATE UNIQUE INDEX trust_lines_pkey ON public.trust_lines USING btree (item_id)|
|167_trust_protection.sql|Index unique|trust_lines|trust_lines_release_tx_key|CREATE UNIQUE INDEX trust_lines_release_tx_key ON public.trust_lines USING btree (release_tx)|
|167_trust_protection.sql|Index unique|trust_lines|trust_lines_resolution_tx_key|CREATE UNIQUE INDEX trust_lines_resolution_tx_key ON public.trust_lines USING btree (resolution_tx)|
|167_trust_protection.sql|Index unique|trust_order_terms|trust_order_terms_pkey|CREATE UNIQUE INDEX trust_order_terms_pkey ON public.trust_order_terms USING btree (order_id)|
|167_trust_protection.sql|Index unique|trust_release_rules|trust_one_release|CREATE UNIQUE INDEX trust_one_release ON public.trust_release_rules USING btree (enabled) WHERE enabled|
|167_trust_protection.sql|Index unique|trust_release_rules|trust_release_rules_pkey|CREATE UNIQUE INDEX trust_release_rules_pkey ON public.trust_release_rules USING btree (id)|
|168_trust_review.sql|Contrainte|delivery_incidents|delivery_incidents_incident_type_check|CHECK (incident_type = ANY (ARRAY['location_unavailable'::text, 'package_damaged'::text, 'package_lost'::text, 'delivery_failed'::text, 'address_issue'::text, 'buyer_absent'::text, 'seller_unavailable'::text, 'payment_issue'::text, 'other'::text, 'theft'::text, 'accident'::text, 'assault'::text, 'breakdown'::text, 'packaging'::text, 'declared_value'::text, 'prohibited'::text, 'refused'::text]))|
|168_trust_review.sql|Contrainte|trust_appeals|trust_appeals_actor_not_null|NOT NULL actor|
|168_trust_review.sql|Contrainte|trust_appeals|trust_appeals_created_at_not_null|NOT NULL created_at|
|168_trust_review.sql|Contrainte|trust_appeals|trust_appeals_decision_fkey|FOREIGN KEY (decision) REFERENCES trust_decisions(id)|
|168_trust_review.sql|Contrainte|trust_appeals|trust_appeals_decision_not_null|NOT NULL decision|
|168_trust_review.sql|Contrainte|trust_appeals|trust_appeals_pkey|PRIMARY KEY (decision)|
|168_trust_review.sql|Contrainte|trust_appeals|trust_appeals_reason_check|CHECK (length(TRIM(BOTH FROM reason)) >= 5 AND length(TRIM(BOTH FROM reason)) <= 1500)|
|168_trust_review.sql|Contrainte|trust_appeals|trust_appeals_reason_not_null|NOT NULL reason|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_amount_check|CHECK (amount > 0)|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_article_check|CHECK (article > 0)|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_article_not_null|NOT NULL article|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_check|CHECK (approver <> proposer)|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_check1|CHECK (reviewer <> proposer AND reviewer <> approver)|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_check2|CHECK ((outcome = ANY (ARRAY['release'::text, 'refund'::text])) = (amount IS NOT NULL))|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_check3|CHECK ((outcome = ANY (ARRAY['warning'::text, 'restriction'::text, 'suspend'::text, 'exclude'::text])) = (subject_user IS NOT NULL))|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_check4|CHECK ((outcome <> ALL (ARRAY['restriction'::text, 'suspend'::text])) OR duration_days IS NOT NULL AND length(TRIM(BOTH FROM COALESCE(recovery, ''::text))) > 5)|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_created_at_not_null|NOT NULL created_at|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_dispute_id_fkey|FOREIGN KEY (dispute_id) REFERENCES delivery_disputes(id)|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_dispute_id_not_null|NOT NULL dispute_id|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_duration_days_check|CHECK (duration_days >= 1 AND duration_days <= 365)|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_evidence_fkey|FOREIGN KEY (evidence) REFERENCES trust_evidence(id)|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_evidence_not_null|NOT NULL evidence|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_id_not_null|NOT NULL id|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_item_id_fkey|FOREIGN KEY (item_id) REFERENCES trust_lines(item_id)|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_outcome_check|CHECK (outcome = ANY (ARRAY['release'::text, 'refund'::text, 'return'::text, 'replace'::text, 'warning'::text, 'restriction'::text, 'suspend'::text, 'exclude'::text]))|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_outcome_not_null|NOT NULL outcome|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_pkey|PRIMARY KEY (id)|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_proposer_not_null|NOT NULL proposer|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_reason_check|CHECK (length(TRIM(BOTH FROM reason)) >= 10 AND length(TRIM(BOTH FROM reason)) <= 1500)|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_reason_not_null|NOT NULL reason|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_rule_fkey|FOREIGN KEY (rule) REFERENCES trust_versions(id)|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_rule_not_null|NOT NULL rule|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_state_check|CHECK (state = ANY (ARRAY['proposed'::text, 'approved'::text, 'rejected'::text, 'appealed'::text, 'upheld'::text, 'overturned'::text]))|
|168_trust_review.sql|Contrainte|trust_decisions|trust_decisions_state_not_null|NOT NULL state|
|168_trust_review.sql|Déclencheur|trust_appeals|trust_appeal_history|CREATE TRIGGER trust_appeal_history BEFORE DELETE OR UPDATE ON trust_appeals FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|168_trust_review.sql|Index unique|trust_appeals|trust_appeals_pkey|CREATE UNIQUE INDEX trust_appeals_pkey ON public.trust_appeals USING btree (decision)|
|168_trust_review.sql|Index unique|trust_decisions|trust_decision_financial|CREATE UNIQUE INDEX trust_decision_financial ON public.trust_decisions USING btree (item_id) WHERE ((outcome = ANY (ARRAY['release'::text, 'refund'::text])) AND (state <> ALL (ARRAY['rejected'::text, 'overturned'::text])))|
|168_trust_review.sql|Index unique|trust_decisions|trust_decisions_pkey|CREATE UNIQUE INDEX trust_decisions_pkey ON public.trust_decisions USING btree (id)|
|170_trust_driver_clock.sql|Déclencheur|delivery_payouts|trust_release_driver_guard|CREATE TRIGGER trust_release_driver_guard BEFORE INSERT OR UPDATE OF status ON delivery_payouts FOR EACH ROW WHEN (new.status = 'available'::text) EXECUTE FUNCTION trust_guard_driver_release()|
|171_trust_legacy_outcomes.sql|Contrainte|ledger_transactions|trust_legacy_outcome|TRIGGER DEFERRABLE INITIALLY DEFERRED|
|171_trust_legacy_outcomes.sql|Contrainte|trust_legacy_outcomes|trust_legacy_outcomes_created_at_not_null|NOT NULL created_at|
|171_trust_legacy_outcomes.sql|Contrainte|trust_legacy_outcomes|trust_legacy_outcomes_order_id_fkey|FOREIGN KEY (order_id) REFERENCES orders(id)|
|171_trust_legacy_outcomes.sql|Contrainte|trust_legacy_outcomes|trust_legacy_outcomes_order_id_not_null|NOT NULL order_id|
|171_trust_legacy_outcomes.sql|Contrainte|trust_legacy_outcomes|trust_legacy_outcomes_pkey|PRIMARY KEY (order_id)|
|171_trust_legacy_outcomes.sql|Contrainte|trust_legacy_outcomes|trust_legacy_outcomes_purchase_fkey|FOREIGN KEY (purchase) REFERENCES ledger_transactions(id)|
|171_trust_legacy_outcomes.sql|Contrainte|trust_legacy_outcomes|trust_legacy_outcomes_purchase_key|UNIQUE (purchase)|
|171_trust_legacy_outcomes.sql|Contrainte|trust_legacy_outcomes|trust_legacy_outcomes_purchase_not_null|NOT NULL purchase|
|171_trust_legacy_outcomes.sql|Contrainte|trust_legacy_outcomes|trust_legacy_outcomes_result_fkey|FOREIGN KEY (result) REFERENCES ledger_transactions(id)|
|171_trust_legacy_outcomes.sql|Contrainte|trust_legacy_outcomes|trust_legacy_outcomes_result_key|UNIQUE (result)|
|171_trust_legacy_outcomes.sql|Contrainte|trust_legacy_outcomes|trust_legacy_outcomes_result_not_null|NOT NULL result|
|171_trust_legacy_outcomes.sql|Déclencheur|ledger_transactions|trust_legacy_outcome|CREATE CONSTRAINT TRIGGER trust_legacy_outcome AFTER INSERT ON ledger_transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (new.tx_type = ANY (ARRAY['sale_release'::text, 'refund'::text])) EXECUTE FUNCTION trust_legacy_check()|
|171_trust_legacy_outcomes.sql|Déclencheur|trust_legacy_outcomes|trust_legacy_locked|CREATE TRIGGER trust_legacy_locked BEFORE DELETE OR UPDATE ON trust_legacy_outcomes FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|171_trust_legacy_outcomes.sql|Index unique|trust_legacy_outcomes|trust_legacy_outcomes_pkey|CREATE UNIQUE INDEX trust_legacy_outcomes_pkey ON public.trust_legacy_outcomes USING btree (order_id)|
|171_trust_legacy_outcomes.sql|Index unique|trust_legacy_outcomes|trust_legacy_outcomes_purchase_key|CREATE UNIQUE INDEX trust_legacy_outcomes_purchase_key ON public.trust_legacy_outcomes USING btree (purchase)|
|171_trust_legacy_outcomes.sql|Index unique|trust_legacy_outcomes|trust_legacy_outcomes_result_key|CREATE UNIQUE INDEX trust_legacy_outcomes_result_key ON public.trust_legacy_outcomes USING btree (result)|
|172_trust_atomic_finance.sql|Contrainte|trust_beneficiaries|trust_beneficiaries_available_after_not_null|NOT NULL available_after|
|172_trust_atomic_finance.sql|Contrainte|trust_beneficiaries|trust_beneficiaries_check|CHECK (available_after >= verified_at)|
|172_trust_atomic_finance.sql|Contrainte|trust_beneficiaries|trust_beneficiaries_fingerprint_check|CHECK (fingerprint ~ '^[a-f0-9]{64}$'::text)|
|172_trust_atomic_finance.sql|Contrainte|trust_beneficiaries|trust_beneficiaries_fingerprint_not_null|NOT NULL fingerprint|
|172_trust_atomic_finance.sql|Contrainte|trust_beneficiaries|trust_beneficiaries_id_not_null|NOT NULL id|
|172_trust_atomic_finance.sql|Contrainte|trust_beneficiaries|trust_beneficiaries_method_not_null|NOT NULL method|
|172_trust_atomic_finance.sql|Contrainte|trust_beneficiaries|trust_beneficiaries_owner_id_fkey|FOREIGN KEY (owner_id) REFERENCES profiles(id)|
|172_trust_atomic_finance.sql|Contrainte|trust_beneficiaries|trust_beneficiaries_owner_id_method_fingerprint_key|UNIQUE (owner_id, method, fingerprint)|
|172_trust_atomic_finance.sql|Contrainte|trust_beneficiaries|trust_beneficiaries_owner_id_not_null|NOT NULL owner_id|
|172_trust_atomic_finance.sql|Contrainte|trust_beneficiaries|trust_beneficiaries_pkey|PRIMARY KEY (id)|
|172_trust_atomic_finance.sql|Contrainte|trust_beneficiaries|trust_beneficiaries_verified_at_not_null|NOT NULL verified_at|
|172_trust_atomic_finance.sql|Contrainte|trust_beneficiaries|trust_beneficiaries_verified_ref_key|UNIQUE (verified_ref)|
|172_trust_atomic_finance.sql|Contrainte|trust_beneficiaries|trust_beneficiaries_verified_ref_not_null|NOT NULL verified_ref|
|172_trust_atomic_finance.sql|Contrainte|trust_payout_confirmations|trust_payout_confirmations_amount_check|CHECK (amount > 0)|
|172_trust_atomic_finance.sql|Contrainte|trust_payout_confirmations|trust_payout_confirmations_amount_not_null|NOT NULL amount|
|172_trust_atomic_finance.sql|Contrainte|trust_payout_confirmations|trust_payout_confirmations_currency_check|CHECK (currency = 'XOF'::text)|
|172_trust_atomic_finance.sql|Contrainte|trust_payout_confirmations|trust_payout_confirmations_currency_not_null|NOT NULL currency|
|172_trust_atomic_finance.sql|Contrainte|trust_payout_confirmations|trust_payout_confirmations_destination_id_fkey|FOREIGN KEY (destination_id) REFERENCES trust_beneficiaries(id)|
|172_trust_atomic_finance.sql|Contrainte|trust_payout_confirmations|trust_payout_confirmations_destination_id_not_null|NOT NULL destination_id|
|172_trust_atomic_finance.sql|Contrainte|trust_payout_confirmations|trust_payout_confirmations_external_ref_not_null|NOT NULL external_ref|
|172_trust_atomic_finance.sql|Contrainte|trust_payout_confirmations|trust_payout_confirmations_paid_not_null|NOT NULL paid|
|172_trust_atomic_finance.sql|Contrainte|trust_payout_confirmations|trust_payout_confirmations_pkey|PRIMARY KEY (withdrawal_id)|
|172_trust_atomic_finance.sql|Contrainte|trust_payout_confirmations|trust_payout_confirmations_provider_external_ref_key|UNIQUE (provider, external_ref)|
|172_trust_atomic_finance.sql|Contrainte|trust_payout_confirmations|trust_payout_confirmations_provider_not_null|NOT NULL provider|
|172_trust_atomic_finance.sql|Contrainte|trust_payout_confirmations|trust_payout_confirmations_verified_at_not_null|NOT NULL verified_at|
|172_trust_atomic_finance.sql|Contrainte|trust_payout_confirmations|trust_payout_confirmations_withdrawal_id_fkey|FOREIGN KEY (withdrawal_id) REFERENCES wallet_withdrawals(id)|
|172_trust_atomic_finance.sql|Contrainte|trust_payout_confirmations|trust_payout_confirmations_withdrawal_id_not_null|NOT NULL withdrawal_id|
|172_trust_atomic_finance.sql|Déclencheur|trust_payout_confirmations|trust_payout_immutable|CREATE TRIGGER trust_payout_immutable BEFORE DELETE OR UPDATE ON trust_payout_confirmations FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|172_trust_atomic_finance.sql|Index unique|trust_beneficiaries|trust_beneficiaries_owner_id_method_fingerprint_key|CREATE UNIQUE INDEX trust_beneficiaries_owner_id_method_fingerprint_key ON public.trust_beneficiaries USING btree (owner_id, method, fingerprint)|
|172_trust_atomic_finance.sql|Index unique|trust_beneficiaries|trust_beneficiaries_pkey|CREATE UNIQUE INDEX trust_beneficiaries_pkey ON public.trust_beneficiaries USING btree (id)|
|172_trust_atomic_finance.sql|Index unique|trust_beneficiaries|trust_beneficiaries_verified_ref_key|CREATE UNIQUE INDEX trust_beneficiaries_verified_ref_key ON public.trust_beneficiaries USING btree (verified_ref)|
|172_trust_atomic_finance.sql|Index unique|trust_payout_confirmations|trust_payout_confirmations_pkey|CREATE UNIQUE INDEX trust_payout_confirmations_pkey ON public.trust_payout_confirmations USING btree (withdrawal_id)|
|172_trust_atomic_finance.sql|Index unique|trust_payout_confirmations|trust_payout_confirmations_provider_external_ref_key|CREATE UNIQUE INDEX trust_payout_confirmations_provider_external_ref_key ON public.trust_payout_confirmations USING btree (provider, external_ref)|
|173_trust_settings_cash.sql|Contrainte|payment_intents|payment_intents_purpose_check|CHECK (purpose = ANY (ARRAY['wallet_topup'::text, 'order_payment'::text, 'commission'::text]))|
|173_trust_settings_cash.sql|Contrainte|trust_commission_entries|trust_commission_entries_amount_check|CHECK (amount > 0)|
|173_trust_settings_cash.sql|Contrainte|trust_commission_entries|trust_commission_entries_amount_not_null|NOT NULL amount|
|173_trust_settings_cash.sql|Contrainte|trust_commission_entries|trust_commission_entries_check|CHECK (receipt IS NOT NULL AND payment IS NULL AND debit = 'receivable'::text AND credit = 'commission'::text OR receipt IS NULL AND payment IS NOT NULL AND debit = 'provider'::text AND credit = 'receivable'::text)|
|173_trust_settings_cash.sql|Contrainte|trust_commission_entries|trust_commission_entries_created_at_not_null|NOT NULL created_at|
|173_trust_settings_cash.sql|Contrainte|trust_commission_entries|trust_commission_entries_credit_not_null|NOT NULL credit|
|173_trust_settings_cash.sql|Contrainte|trust_commission_entries|trust_commission_entries_debit_not_null|NOT NULL debit|
|173_trust_settings_cash.sql|Contrainte|trust_commission_entries|trust_commission_entries_driver_id_fkey|FOREIGN KEY (driver_id) REFERENCES delivery_drivers(id)|
|173_trust_settings_cash.sql|Contrainte|trust_commission_entries|trust_commission_entries_driver_id_not_null|NOT NULL driver_id|
|173_trust_settings_cash.sql|Contrainte|trust_commission_entries|trust_commission_entries_id_not_null|NOT NULL id|
|173_trust_settings_cash.sql|Contrainte|trust_commission_entries|trust_commission_entries_payment_fkey|FOREIGN KEY (payment) REFERENCES trust_cash_settlements(transaction_id)|
|173_trust_settings_cash.sql|Contrainte|trust_commission_entries|trust_commission_entries_payment_key|UNIQUE (payment)|
|173_trust_settings_cash.sql|Contrainte|trust_commission_entries|trust_commission_entries_pkey|PRIMARY KEY (id)|
|173_trust_settings_cash.sql|Contrainte|trust_commission_entries|trust_commission_entries_receipt_fkey|FOREIGN KEY (receipt) REFERENCES trust_cash_receipts(receipt)|
|173_trust_settings_cash.sql|Contrainte|trust_commission_entries|trust_commission_entries_receipt_key|UNIQUE (receipt)|
|173_trust_settings_cash.sql|Contrainte|trust_order_terms|trust_order_terms_configuration_fkey|FOREIGN KEY (configuration) REFERENCES trust_settings(id)|
|173_trust_settings_cash.sql|Contrainte|trust_settings|trust_settings_author_not_null|NOT NULL author|
|173_trust_settings_cash.sql|Contrainte|trust_settings|trust_settings_check|CHECK (reviewer <> author)|
|173_trust_settings_cash.sql|Contrainte|trust_settings|trust_settings_created_at_not_null|NOT NULL created_at|
|173_trust_settings_cash.sql|Contrainte|trust_settings|trust_settings_id_not_null|NOT NULL id|
|173_trust_settings_cash.sql|Contrainte|trust_settings|trust_settings_pkey|PRIMARY KEY (id)|
|173_trust_settings_cash.sql|Contrainte|trust_settings|trust_settings_previous_fkey|FOREIGN KEY (previous) REFERENCES trust_settings(id)|
|173_trust_settings_cash.sql|Contrainte|trust_settings|trust_settings_reason_check|CHECK (length(btrim(reason)) >= 10 AND length(btrim(reason)) <= 500)|
|173_trust_settings_cash.sql|Contrainte|trust_settings|trust_settings_reason_not_null|NOT NULL reason|
|173_trust_settings_cash.sql|Contrainte|trust_settings|trust_settings_status_check|CHECK (status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text]))|
|173_trust_settings_cash.sql|Contrainte|trust_settings|trust_settings_status_not_null|NOT NULL status|
|173_trust_settings_cash.sql|Contrainte|trust_settings|trust_settings_values_json_not_null|NOT NULL values_json|
|173_trust_settings_cash.sql|Déclencheur|delivery_offers|trust_offer_limit|CREATE TRIGGER trust_offer_limit BEFORE INSERT OR UPDATE OF status ON delivery_offers FOR EACH ROW EXECUTE FUNCTION trust_offer_limit()|
|173_trust_settings_cash.sql|Déclencheur|trust_cash_receipts|trust_log_due|CREATE TRIGGER trust_log_due AFTER INSERT ON trust_cash_receipts FOR EACH ROW EXECUTE FUNCTION trust_commission_log()|
|173_trust_settings_cash.sql|Déclencheur|trust_cash_settlements|trust_log_settlement|CREATE TRIGGER trust_log_settlement AFTER INSERT ON trust_cash_settlements FOR EACH ROW EXECUTE FUNCTION trust_commission_log()|
|173_trust_settings_cash.sql|Déclencheur|trust_commission_entries|trust_commission_locked|CREATE TRIGGER trust_commission_locked BEFORE DELETE OR UPDATE ON trust_commission_entries FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|173_trust_settings_cash.sql|Index unique|payment_intents|trust_commission_pending|CREATE UNIQUE INDEX trust_commission_pending ON public.payment_intents USING btree (user_id) WHERE ((purpose = 'commission'::text) AND (status = 'pending'::text))|
|173_trust_settings_cash.sql|Index unique|trust_commission_entries|trust_commission_entries_payment_key|CREATE UNIQUE INDEX trust_commission_entries_payment_key ON public.trust_commission_entries USING btree (payment)|
|173_trust_settings_cash.sql|Index unique|trust_commission_entries|trust_commission_entries_pkey|CREATE UNIQUE INDEX trust_commission_entries_pkey ON public.trust_commission_entries USING btree (id)|
|173_trust_settings_cash.sql|Index unique|trust_commission_entries|trust_commission_entries_receipt_key|CREATE UNIQUE INDEX trust_commission_entries_receipt_key ON public.trust_commission_entries USING btree (receipt)|
|173_trust_settings_cash.sql|Index unique|trust_settings|trust_settings_pending|CREATE UNIQUE INDEX trust_settings_pending ON public.trust_settings USING btree (status) WHERE (status = 'pending'::text)|
|173_trust_settings_cash.sql|Index unique|trust_settings|trust_settings_pkey|CREATE UNIQUE INDEX trust_settings_pkey ON public.trust_settings USING btree (id)|
|174_trust_shipments.sql|Contrainte|trust_claim_receipts|trust_claim_receipts_actor_not_null|NOT NULL actor|
|174_trust_shipments.sql|Contrainte|trust_claim_receipts|trust_claim_receipts_category_not_null|NOT NULL category|
|174_trust_shipments.sql|Contrainte|trust_claim_receipts|trust_claim_receipts_created_at_not_null|NOT NULL created_at|
|174_trust_shipments.sql|Contrainte|trust_claim_receipts|trust_claim_receipts_dispute_fkey|FOREIGN KEY (dispute) REFERENCES delivery_disputes(id)|
|174_trust_shipments.sql|Contrainte|trust_claim_receipts|trust_claim_receipts_dispute_not_null|NOT NULL dispute|
|174_trust_shipments.sql|Contrainte|trust_claim_receipts|trust_claim_receipts_frozen_not_null|NOT NULL frozen|
|174_trust_shipments.sql|Contrainte|trust_claim_receipts|trust_claim_receipts_mission_fkey|FOREIGN KEY (mission) REFERENCES delivery_orders(id)|
|174_trust_shipments.sql|Contrainte|trust_claim_receipts|trust_claim_receipts_mission_not_null|NOT NULL mission|
|174_trust_shipments.sql|Contrainte|trust_claim_receipts|trust_claim_receipts_pkey|PRIMARY KEY (actor, reference)|
|174_trust_shipments.sql|Contrainte|trust_claim_receipts|trust_claim_receipts_reason_not_null|NOT NULL reason|
|174_trust_shipments.sql|Contrainte|trust_claim_receipts|trust_claim_receipts_reference_not_null|NOT NULL reference|
|174_trust_shipments.sql|Contrainte|trust_claim_receipts|trust_claim_receipts_selection_not_null|NOT NULL selection|
|174_trust_shipments.sql|Contrainte|trust_freight|trust_freight_check|CHECK (gross = (driver_amount + commission))|
|174_trust_shipments.sql|Contrainte|trust_freight|trust_freight_commission_check|CHECK (commission >= 0)|
|174_trust_shipments.sql|Contrainte|trust_freight|trust_freight_commission_not_null|NOT NULL commission|
|174_trust_shipments.sql|Contrainte|trust_freight|trust_freight_currency_check|CHECK (currency = 'XOF'::text)|
|174_trust_shipments.sql|Contrainte|trust_freight|trust_freight_currency_not_null|NOT NULL currency|
|174_trust_shipments.sql|Contrainte|trust_freight|trust_freight_driver_amount_check|CHECK (driver_amount >= 0)|
|174_trust_shipments.sql|Contrainte|trust_freight|trust_freight_driver_amount_not_null|NOT NULL driver_amount|
|174_trust_shipments.sql|Contrainte|trust_freight|trust_freight_gross_not_null|NOT NULL gross|
|174_trust_shipments.sql|Contrainte|trust_freight|trust_freight_mission_fkey|FOREIGN KEY (mission) REFERENCES delivery_orders(id)|
|174_trust_shipments.sql|Contrainte|trust_freight|trust_freight_mission_not_null|NOT NULL mission|
|174_trust_shipments.sql|Contrainte|trust_freight|trust_freight_pkey|PRIMARY KEY (mission)|
|174_trust_shipments.sql|Contrainte|trust_freight|trust_freight_sale_percent_check|CHECK (sale_percent >= 0::numeric AND sale_percent <= 50::numeric)|
|174_trust_shipments.sql|Contrainte|trust_freight|trust_freight_sale_percent_not_null|NOT NULL sale_percent|
|174_trust_shipments.sql|Contrainte|trust_freight|trust_freight_source_fkey|FOREIGN KEY (source) REFERENCES ledger_transactions(id)|
|174_trust_shipments.sql|Contrainte|trust_freight|trust_freight_source_not_null|NOT NULL source|
|174_trust_shipments.sql|Contrainte|trust_parcels|trust_parcels_author_not_null|NOT NULL author|
|174_trust_shipments.sql|Contrainte|trust_parcels|trust_parcels_mission_fkey|FOREIGN KEY (mission) REFERENCES delivery_orders(id)|
|174_trust_shipments.sql|Contrainte|trust_parcels|trust_parcels_mission_not_null|NOT NULL mission|
|174_trust_shipments.sql|Contrainte|trust_parcels|trust_parcels_original_item_fkey|FOREIGN KEY (original_item) REFERENCES order_items(id)|
|174_trust_shipments.sql|Contrainte|trust_parcels|trust_parcels_original_item_not_null|NOT NULL original_item|
|174_trust_shipments.sql|Contrainte|trust_parcels|trust_parcels_pkey|PRIMARY KEY (mission, original_item)|
|174_trust_shipments.sql|Contrainte|trust_parcels|trust_parcels_quantity_check|CHECK (quantity > 0)|
|174_trust_shipments.sql|Contrainte|trust_parcels|trust_parcels_quantity_not_null|NOT NULL quantity|
|174_trust_shipments.sql|Déclencheur|delivery_payouts|trust_driver_source|CREATE TRIGGER trust_driver_source BEFORE INSERT OR UPDATE OF amount, driver_id ON delivery_payouts FOR EACH ROW EXECUTE FUNCTION trust_driver_source()|
|174_trust_shipments.sql|Déclencheur|trust_claim_receipts|trust_locked_claim|CREATE TRIGGER trust_locked_claim BEFORE DELETE OR UPDATE ON trust_claim_receipts FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|174_trust_shipments.sql|Déclencheur|trust_freight|trust_locked_freight|CREATE TRIGGER trust_locked_freight BEFORE DELETE OR UPDATE ON trust_freight FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|174_trust_shipments.sql|Index unique|trust_claim_receipts|trust_claim_receipts_pkey|CREATE UNIQUE INDEX trust_claim_receipts_pkey ON public.trust_claim_receipts USING btree (actor, reference)|
|174_trust_shipments.sql|Index unique|trust_freight|trust_freight_pkey|CREATE UNIQUE INDEX trust_freight_pkey ON public.trust_freight USING btree (mission)|
|174_trust_shipments.sql|Index unique|trust_parcels|trust_parcels_pkey|CREATE UNIQUE INDEX trust_parcels_pkey ON public.trust_parcels USING btree (mission, original_item)|
|175_trust_execution.sql|Contrainte|ledger_entries|trust_refund_minimum|TRIGGER DEFERRABLE INITIALLY DEFERRED|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_amount_check|CHECK (amount >= 0)|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_amount_not_null|NOT NULL amount|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_attempt_not_null|NOT NULL attempt|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_decision_fkey|FOREIGN KEY (decision) REFERENCES trust_decisions(id)|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_decision_not_null|NOT NULL decision|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_fee_check|CHECK (fee = 0)|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_fee_not_null|NOT NULL fee|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_pkey|PRIMARY KEY (decision)|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_posting_fkey|FOREIGN KEY (posting) REFERENCES ledger_transactions(id)|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_posting_key|UNIQUE (posting)|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_reservation_fkey|FOREIGN KEY (reservation) REFERENCES ledger_transactions(id)|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_reservation_key|UNIQUE (reservation)|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_revision_not_null|NOT NULL revision|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_route_not_null|NOT NULL route|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_seller_remaining_check|CHECK (seller_remaining >= 0)|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_seller_remaining_not_null|NOT NULL seller_remaining|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_source_fkey|FOREIGN KEY (source) REFERENCES ledger_transactions(id)|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_status_check|CHECK (status = ANY (ARRAY['requested'::text, 'reserved'::text, 'submitted'::text, 'failed'::text, 'retry'::text, 'confirmed'::text, 'cancelled'::text, 'active'::text, 'restored'::text, 'in_transit'::text, 'received'::text]))|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_status_not_null|NOT NULL status|
|175_trust_execution.sql|Contrainte|trust_execution|trust_execution_updated_at_not_null|NOT NULL updated_at|
|175_trust_execution.sql|Contrainte|trust_refund_dispatch|trust_refund_dispatch_amount_check|CHECK (amount > 0)|
|175_trust_execution.sql|Contrainte|trust_refund_dispatch|trust_refund_dispatch_amount_not_null|NOT NULL amount|
|175_trust_execution.sql|Contrainte|trust_refund_dispatch|trust_refund_dispatch_attempt_check|CHECK (attempt > 0)|
|175_trust_execution.sql|Contrainte|trust_refund_dispatch|trust_refund_dispatch_attempt_not_null|NOT NULL attempt|
|175_trust_execution.sql|Contrainte|trust_refund_dispatch|trust_refund_dispatch_buyer_not_null|NOT NULL buyer|
|175_trust_execution.sql|Contrainte|trust_refund_dispatch|trust_refund_dispatch_currency_check|CHECK (currency = 'XOF'::text)|
|175_trust_execution.sql|Contrainte|trust_refund_dispatch|trust_refund_dispatch_currency_not_null|NOT NULL currency|
|175_trust_execution.sql|Contrainte|trust_refund_dispatch|trust_refund_dispatch_decision_attempt_provider_reference_key|UNIQUE (decision, attempt, provider, reference)|
|175_trust_execution.sql|Contrainte|trust_refund_dispatch|trust_refund_dispatch_decision_fkey|FOREIGN KEY (decision) REFERENCES trust_execution(decision)|
|175_trust_execution.sql|Contrainte|trust_refund_dispatch|trust_refund_dispatch_decision_not_null|NOT NULL decision|
|175_trust_execution.sql|Contrainte|trust_refund_dispatch|trust_refund_dispatch_pkey|PRIMARY KEY (decision, attempt)|
|175_trust_execution.sql|Contrainte|trust_refund_dispatch|trust_refund_dispatch_provider_not_null|NOT NULL provider|
|175_trust_execution.sql|Contrainte|trust_refund_dispatch|trust_refund_dispatch_provider_reference_key|UNIQUE (provider, reference)|
|175_trust_execution.sql|Contrainte|trust_refund_dispatch|trust_refund_dispatch_reference_not_null|NOT NULL reference|
|175_trust_execution.sql|Contrainte|trust_refund_dispatch|trust_refund_dispatch_source_fkey|FOREIGN KEY (source) REFERENCES ledger_transactions(id)|
|175_trust_execution.sql|Contrainte|trust_refund_dispatch|trust_refund_dispatch_source_not_null|NOT NULL source|
|175_trust_execution.sql|Contrainte|trust_refund_dispatch|trust_refund_dispatch_transmitted_at_not_null|NOT NULL transmitted_at|
|175_trust_execution.sql|Contrainte|trust_refund_proof|trust_refund_proof_amount_check|CHECK (amount > 0)|
|175_trust_execution.sql|Contrainte|trust_refund_proof|trust_refund_proof_amount_not_null|NOT NULL amount|
|175_trust_execution.sql|Contrainte|trust_refund_proof|trust_refund_proof_attempt_not_null|NOT NULL attempt|
|175_trust_execution.sql|Contrainte|trust_refund_proof|trust_refund_proof_buyer_not_null|NOT NULL buyer|
|175_trust_execution.sql|Contrainte|trust_refund_proof|trust_refund_proof_confirmed_not_null|NOT NULL confirmed|
|175_trust_execution.sql|Contrainte|trust_refund_proof|trust_refund_proof_currency_check|CHECK (currency = 'XOF'::text)|
|175_trust_execution.sql|Contrainte|trust_refund_proof|trust_refund_proof_currency_not_null|NOT NULL currency|
|175_trust_execution.sql|Contrainte|trust_refund_proof|trust_refund_proof_decision_attempt_provider_reference_fkey|FOREIGN KEY (decision, attempt, provider, reference) REFERENCES trust_refund_dispatch(decision, attempt, provider, reference)|
|175_trust_execution.sql|Contrainte|trust_refund_proof|trust_refund_proof_decision_fkey|FOREIGN KEY (decision) REFERENCES trust_execution(decision)|
|175_trust_execution.sql|Contrainte|trust_refund_proof|trust_refund_proof_decision_not_null|NOT NULL decision|
|175_trust_execution.sql|Contrainte|trust_refund_proof|trust_refund_proof_pkey|PRIMARY KEY (decision, attempt)|
|175_trust_execution.sql|Contrainte|trust_refund_proof|trust_refund_proof_provider_not_null|NOT NULL provider|
|175_trust_execution.sql|Contrainte|trust_refund_proof|trust_refund_proof_provider_reference_key|UNIQUE (provider, reference)|
|175_trust_execution.sql|Contrainte|trust_refund_proof|trust_refund_proof_reference_not_null|NOT NULL reference|
|175_trust_execution.sql|Contrainte|trust_refund_proof|trust_refund_proof_source_fkey|FOREIGN KEY (source) REFERENCES ledger_transactions(id)|
|175_trust_execution.sql|Contrainte|trust_refund_proof|trust_refund_proof_source_not_null|NOT NULL source|
|175_trust_execution.sql|Contrainte|trust_refund_proof|trust_refund_proof_verified_at_not_null|NOT NULL verified_at|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_carrier_check|CHECK (carrier = ANY (ARRAY['network'::text, 'seller'::text, 'external'::text]))|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_carrier_not_null|NOT NULL carrier|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_check|CHECK (receipt <> dispatch)|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_condition_check|CHECK (condition = ANY (ARRAY['intact'::text, 'damaged'::text, 'incomplete'::text]))|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_decision_fkey|FOREIGN KEY (decision) REFERENCES trust_execution(decision)|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_decision_not_null|NOT NULL decision|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_destination_not_null|NOT NULL destination|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_dispatch_fkey|FOREIGN KEY (dispatch) REFERENCES trust_evidence(id)|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_dispatch_not_null|NOT NULL dispatch|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_item_fkey|FOREIGN KEY (item) REFERENCES trust_lines(item_id)|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_item_not_null|NOT NULL item|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_original_fkey|FOREIGN KEY (original) REFERENCES delivery_orders(id)|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_original_not_null|NOT NULL original|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_payer_check|CHECK (payer = ANY (ARRAY['seller'::text, 'platform'::text, 'carrier'::text]))|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_payer_not_null|NOT NULL payer|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_pkey|PRIMARY KEY (decision)|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_quantity_check|CHECK (quantity > 0)|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_quantity_not_null|NOT NULL quantity|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_receipt_fkey|FOREIGN KEY (receipt) REFERENCES trust_evidence(id)|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_return_id_fkey|FOREIGN KEY (return_id) REFERENCES delivery_returns(id)|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_return_id_key|UNIQUE (return_id)|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_shipped_at_not_null|NOT NULL shipped_at|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_tracking_check|CHECK (tracking ~ '^[A-Za-z0-9_./-]{5,100}$'::text)|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_tracking_key|UNIQUE (tracking)|
|175_trust_execution.sql|Contrainte|trust_transit|trust_transit_tracking_not_null|NOT NULL tracking|
|175_trust_execution.sql|Déclencheur|ledger_entries|trust_refund_minimum|CREATE CONSTRAINT TRIGGER trust_refund_minimum AFTER INSERT ON ledger_entries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (new.direction = 'debit'::text) EXECUTE FUNCTION trust_refund_floor()|
|175_trust_execution.sql|Déclencheur|trust_decisions|trust_prepare|CREATE TRIGGER trust_prepare AFTER UPDATE OF state ON trust_decisions FOR EACH ROW EXECUTE FUNCTION trust_instructed()|
|175_trust_execution.sql|Déclencheur|trust_refund_dispatch|trust_dispatch_lock|CREATE TRIGGER trust_dispatch_lock BEFORE DELETE OR UPDATE ON trust_refund_dispatch FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|175_trust_execution.sql|Déclencheur|trust_refund_dispatch|trust_dispatch_verify|CREATE TRIGGER trust_dispatch_verify BEFORE INSERT ON trust_refund_dispatch FOR EACH ROW EXECUTE FUNCTION trust_authorize_dispatch()|
|175_trust_execution.sql|Déclencheur|trust_refund_proof|trust_refund_proof_lock|CREATE TRIGGER trust_refund_proof_lock BEFORE DELETE OR UPDATE ON trust_refund_proof FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|175_trust_execution.sql|Index unique|trust_execution|trust_execution_pkey|CREATE UNIQUE INDEX trust_execution_pkey ON public.trust_execution USING btree (decision)|
|175_trust_execution.sql|Index unique|trust_execution|trust_execution_posting_key|CREATE UNIQUE INDEX trust_execution_posting_key ON public.trust_execution USING btree (posting)|
|175_trust_execution.sql|Index unique|trust_execution|trust_execution_reservation_key|CREATE UNIQUE INDEX trust_execution_reservation_key ON public.trust_execution USING btree (reservation)|
|175_trust_execution.sql|Index unique|trust_refund_dispatch|trust_refund_dispatch_decision_attempt_provider_reference_key|CREATE UNIQUE INDEX trust_refund_dispatch_decision_attempt_provider_reference_key ON public.trust_refund_dispatch USING btree (decision, attempt, provider, reference)|
|175_trust_execution.sql|Index unique|trust_refund_dispatch|trust_refund_dispatch_pkey|CREATE UNIQUE INDEX trust_refund_dispatch_pkey ON public.trust_refund_dispatch USING btree (decision, attempt)|
|175_trust_execution.sql|Index unique|trust_refund_dispatch|trust_refund_dispatch_provider_reference_key|CREATE UNIQUE INDEX trust_refund_dispatch_provider_reference_key ON public.trust_refund_dispatch USING btree (provider, reference)|
|175_trust_execution.sql|Index unique|trust_refund_proof|trust_refund_proof_pkey|CREATE UNIQUE INDEX trust_refund_proof_pkey ON public.trust_refund_proof USING btree (decision, attempt)|
|175_trust_execution.sql|Index unique|trust_refund_proof|trust_refund_proof_provider_reference_key|CREATE UNIQUE INDEX trust_refund_proof_provider_reference_key ON public.trust_refund_proof USING btree (provider, reference)|
|175_trust_execution.sql|Index unique|trust_transit|trust_transit_pkey|CREATE UNIQUE INDEX trust_transit_pkey ON public.trust_transit USING btree (decision)|
|175_trust_execution.sql|Index unique|trust_transit|trust_transit_return_id_key|CREATE UNIQUE INDEX trust_transit_return_id_key ON public.trust_transit USING btree (return_id)|
|175_trust_execution.sql|Index unique|trust_transit|trust_transit_tracking_key|CREATE UNIQUE INDEX trust_transit_tracking_key ON public.trust_transit USING btree (tracking)|
|176_trust_eligibility.sql|Contrainte|delivery_orders|delivery_orders_parcel_volume_litres_check|CHECK (parcel_volume_litres > 0::numeric)|
|176_trust_eligibility.sql|Contrainte|driver_documents|driver_documents_doc_type_check|CHECK (doc_type = ANY (ARRAY['id_card'::text, 'selfie'::text, 'driver_license'::text, 'vehicle_registration'::text, 'insurance'::text, 'vehicle_photo'::text, 'criminal_record'::text, 'address_proof'::text, 'owner_consent'::text, 'commercial'::text, 'authorization'::text, 'other'::text]))|
|176_trust_eligibility.sql|Déclencheur|delivery_direct|trust_verify_direct|CREATE TRIGGER trust_verify_direct BEFORE INSERT OR UPDATE OF driver_id, state ON delivery_direct FOR EACH ROW EXECUTE FUNCTION trust_assignment()|
|176_trust_eligibility.sql|Déclencheur|delivery_offers|trust_verify_offer|CREATE TRIGGER trust_verify_offer BEFORE INSERT OR UPDATE OF driver_id, status ON delivery_offers FOR EACH ROW EXECUTE FUNCTION trust_assignment()|
|176_trust_eligibility.sql|Déclencheur|delivery_orders|trust_verify_assignment|CREATE TRIGGER trust_verify_assignment BEFORE INSERT OR UPDATE OF driver_id, status ON delivery_orders FOR EACH ROW EXECUTE FUNCTION trust_assignment()|
|177_trust_cases_notifications.sql|Contrainte|trust_notices|trust_notices_audience_not_null|NOT NULL audience|
|177_trust_cases_notifications.sql|Contrainte|trust_notices|trust_notices_event_not_null|NOT NULL event|
|177_trust_cases_notifications.sql|Contrainte|trust_notices|trust_notices_link_not_null|NOT NULL link|
|177_trust_cases_notifications.sql|Contrainte|trust_notices|trust_notices_pkey|PRIMARY KEY (event, recipient)|
|177_trust_cases_notifications.sql|Contrainte|trust_notices|trust_notices_recipient_not_null|NOT NULL recipient|
|177_trust_cases_notifications.sql|Contrainte|trust_notices|trust_notices_scheduled_not_null|NOT NULL scheduled|
|177_trust_cases_notifications.sql|Contrainte|trust_notices|trust_notices_title_not_null|NOT NULL title|
|177_trust_cases_notifications.sql|Déclencheur|delivery_disputes|trust_notify_progress|CREATE TRIGGER trust_notify_progress AFTER UPDATE OF trust_stage ON delivery_disputes FOR EACH ROW EXECUTE FUNCTION trust_notice()|
|177_trust_cases_notifications.sql|Déclencheur|trust_claim_receipts|trust_notify_case|CREATE TRIGGER trust_notify_case AFTER INSERT ON trust_claim_receipts FOR EACH ROW EXECUTE FUNCTION trust_notice()|
|177_trust_cases_notifications.sql|Déclencheur|trust_commission_entries|trust_notify_cash|CREATE TRIGGER trust_notify_cash AFTER INSERT ON trust_commission_entries FOR EACH ROW EXECUTE FUNCTION trust_notice()|
|177_trust_cases_notifications.sql|Déclencheur|trust_decisions|trust_notify_decision|CREATE TRIGGER trust_notify_decision AFTER UPDATE OF state ON trust_decisions FOR EACH ROW EXECUTE FUNCTION trust_notice()|
|177_trust_cases_notifications.sql|Déclencheur|trust_execution|trust_notify_execution|CREATE TRIGGER trust_notify_execution AFTER UPDATE OF status ON trust_execution FOR EACH ROW EXECUTE FUNCTION trust_notice()|
|177_trust_cases_notifications.sql|Déclencheur|trust_lines|trust_notify_sale|CREATE TRIGGER trust_notify_sale AFTER UPDATE OF release_tx ON trust_lines FOR EACH ROW WHEN (new.release_tx IS NOT NULL AND old.release_tx IS NULL) EXECUTE FUNCTION trust_notice()|
|177_trust_cases_notifications.sql|Index unique|trust_notices|trust_notices_pkey|CREATE UNIQUE INDEX trust_notices_pkey ON public.trust_notices USING btree (event, recipient)|
|179_trust_order_integrity.sql|Déclencheur|wallet_withdrawals|trust_limit_withdraw|CREATE TRIGGER trust_limit_withdraw BEFORE INSERT ON wallet_withdrawals FOR EACH ROW EXECUTE FUNCTION trust_withdrawal_limits()|
|180_trust_private_records.sql|Déclencheur|trust_evidence|trust_proof_limit|CREATE TRIGGER trust_proof_limit BEFORE INSERT ON trust_evidence FOR EACH ROW EXECUTE FUNCTION trust_evidence_limit()|
|181_trust_preservation.sql|Contrainte|trust_preservation|trust_preservation_author_not_null|NOT NULL author|
|181_trust_preservation.sql|Contrainte|trust_preservation|trust_preservation_check|CHECK (reviewer <> author)|
|181_trust_preservation.sql|Contrainte|trust_preservation|trust_preservation_complaint_check|CHECK (complaint ~ '^[A-Za-z0-9._/-]{4,80}$'::text)|
|181_trust_preservation.sql|Contrainte|trust_preservation|trust_preservation_complaint_not_null|NOT NULL complaint|
|181_trust_preservation.sql|Contrainte|trust_preservation|trust_preservation_created_at_not_null|NOT NULL created_at|
|181_trust_preservation.sql|Contrainte|trust_preservation|trust_preservation_dispute_complaint_key|UNIQUE (dispute, complaint)|
|181_trust_preservation.sql|Contrainte|trust_preservation|trust_preservation_dispute_fkey|FOREIGN KEY (dispute) REFERENCES delivery_disputes(id)|
|181_trust_preservation.sql|Contrainte|trust_preservation|trust_preservation_dispute_not_null|NOT NULL dispute|
|181_trust_preservation.sql|Contrainte|trust_preservation|trust_preservation_id_not_null|NOT NULL id|
|181_trust_preservation.sql|Contrainte|trust_preservation|trust_preservation_manifest_not_null|NOT NULL manifest|
|181_trust_preservation.sql|Contrainte|trust_preservation|trust_preservation_pkey|PRIMARY KEY (id)|
|181_trust_preservation.sql|Contrainte|trust_preservation|trust_preservation_reason_not_null|NOT NULL reason|
|181_trust_preservation.sql|Contrainte|trust_preservation|trust_preservation_state_check|CHECK (state = ANY (ARRAY['requested'::text, 'approved'::text, 'refused'::text, 'exported'::text, 'released'::text]))|
|181_trust_preservation.sql|Contrainte|trust_preservation|trust_preservation_state_not_null|NOT NULL state|
|181_trust_preservation.sql|Contrainte|trust_preservation|trust_preservation_updated_at_not_null|NOT NULL updated_at|
|181_trust_preservation.sql|Index unique|trust_preservation|trust_preservation_dispute_complaint_key|CREATE UNIQUE INDEX trust_preservation_dispute_complaint_key ON public.trust_preservation USING btree (dispute, complaint)|
|181_trust_preservation.sql|Index unique|trust_preservation|trust_preservation_pkey|CREATE UNIQUE INDEX trust_preservation_pkey ON public.trust_preservation USING btree (id)|
|182_trust_progression.sql|Contrainte|trust_progression|trust_progression_author_not_null|NOT NULL author|
|182_trust_progression.sql|Contrainte|trust_progression|trust_progression_check|CHECK (target >= 2 AND target <= 4 AND target = (previous + 1))|
|182_trust_progression.sql|Contrainte|trust_progression|trust_progression_check1|CHECK (reviewer <> author)|
|182_trust_progression.sql|Contrainte|trust_progression|trust_progression_configuration_fkey|FOREIGN KEY (configuration) REFERENCES trust_settings(id)|
|182_trust_progression.sql|Contrainte|trust_progression|trust_progression_configuration_not_null|NOT NULL configuration|
|182_trust_progression.sql|Contrainte|trust_progression|trust_progression_created_at_not_null|NOT NULL created_at|
|182_trust_progression.sql|Contrainte|trust_progression|trust_progression_driver_fkey|FOREIGN KEY (driver) REFERENCES delivery_drivers(id)|
|182_trust_progression.sql|Contrainte|trust_progression|trust_progression_driver_not_null|NOT NULL driver|
|182_trust_progression.sql|Contrainte|trust_progression|trust_progression_id_not_null|NOT NULL id|
|182_trust_progression.sql|Contrainte|trust_progression|trust_progression_pkey|PRIMARY KEY (id)|
|182_trust_progression.sql|Contrainte|trust_progression|trust_progression_previous_not_null|NOT NULL previous|
|182_trust_progression.sql|Contrainte|trust_progression|trust_progression_reason_not_null|NOT NULL reason|
|182_trust_progression.sql|Contrainte|trust_progression|trust_progression_state_check|CHECK (state = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text]))|
|182_trust_progression.sql|Contrainte|trust_progression|trust_progression_state_not_null|NOT NULL state|
|182_trust_progression.sql|Contrainte|trust_progression|trust_progression_target_not_null|NOT NULL target|
|182_trust_progression.sql|Déclencheur|delivery_drivers|trust_promotion|CREATE TRIGGER trust_promotion BEFORE UPDATE OF level ON delivery_drivers FOR EACH ROW EXECUTE FUNCTION trust_level_guard()|
|182_trust_progression.sql|Index unique|trust_progression|trust_one_level|CREATE UNIQUE INDEX trust_one_level ON public.trust_progression USING btree (driver) WHERE (state = 'pending'::text)|
|182_trust_progression.sql|Index unique|trust_progression|trust_progression_pkey|CREATE UNIQUE INDEX trust_progression_pkey ON public.trust_progression USING btree (id)|
|183_trust_business_documents.sql|Contrainte|trust_business_files|trust_business_files_author_not_null|NOT NULL author|
|183_trust_business_documents.sql|Contrainte|trust_business_files|trust_business_files_check|CHECK (reviewer <> author)|
|183_trust_business_documents.sql|Contrainte|trust_business_files|trust_business_files_created_at_not_null|NOT NULL created_at|
|183_trust_business_documents.sql|Contrainte|trust_business_files|trust_business_files_id_not_null|NOT NULL id|
|183_trust_business_documents.sql|Contrainte|trust_business_files|trust_business_files_kind_check|CHECK (kind = ANY (ARRAY['id_card'::text, 'selfie'::text, 'commercial'::text, 'rccm'::text, 'ifu'::text, 'company'::text, 'representative'::text, 'regulated'::text, 'insurance'::text, 'authorization'::text, 'owner_consent'::text, 'driver_license'::text, 'vehicle_registration'::text, 'vehicle_photo'::text, 'address_proof'::text]))|
|183_trust_business_documents.sql|Contrainte|trust_business_files|trust_business_files_kind_not_null|NOT NULL kind|
|183_trust_business_documents.sql|Contrainte|trust_business_files|trust_business_files_member_fkey|FOREIGN KEY (member) REFERENCES seller_delivery_drivers(id)|
|183_trust_business_documents.sql|Contrainte|trust_business_files|trust_business_files_object_key_key|UNIQUE (object_key)|
|183_trust_business_documents.sql|Contrainte|trust_business_files|trust_business_files_object_key_not_null|NOT NULL object_key|
|183_trust_business_documents.sql|Contrainte|trust_business_files|trust_business_files_pkey|PRIMARY KEY (id)|
|183_trust_business_documents.sql|Contrainte|trust_business_files|trust_business_files_seller_fkey|FOREIGN KEY (seller) REFERENCES seller_profiles(id)|
|183_trust_business_documents.sql|Contrainte|trust_business_files|trust_business_files_seller_not_null|NOT NULL seller|
|183_trust_business_documents.sql|Contrainte|trust_business_files|trust_business_files_sha256_check|CHECK (sha256 ~ '^[a-f0-9]{64}$'::text)|
|183_trust_business_documents.sql|Contrainte|trust_business_files|trust_business_files_sha256_not_null|NOT NULL sha256|
|183_trust_business_documents.sql|Contrainte|trust_business_files|trust_business_files_status_check|CHECK (status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'additional'::text, 'appealed'::text, 'superseded'::text]))|
|183_trust_business_documents.sql|Contrainte|trust_business_files|trust_business_files_status_not_null|NOT NULL status|
|183_trust_business_documents.sql|Déclencheur|delivery_orders|trust_business_check|CREATE TRIGGER trust_business_check BEFORE INSERT OR UPDATE OF mode, seller_driver_id ON delivery_orders FOR EACH ROW EXECUTE FUNCTION trust_business_guard()|
|183_trust_business_documents.sql|Index unique|trust_business_files|trust_business_files_object_key_key|CREATE UNIQUE INDEX trust_business_files_object_key_key ON public.trust_business_files USING btree (object_key)|
|183_trust_business_documents.sql|Index unique|trust_business_files|trust_business_files_pkey|CREATE UNIQUE INDEX trust_business_files_pkey ON public.trust_business_files USING btree (id)|
|183_trust_business_documents.sql|Index unique|trust_business_files|trust_business_pending|CREATE UNIQUE INDEX trust_business_pending ON public.trust_business_files USING btree (seller, member, kind) NULLS NOT DISTINCT WHERE (status = ANY (ARRAY['pending'::text, 'appealed'::text]))|
|184_trust_triage.sql|Contrainte|delivery_disputes|delivery_disputes_trust_priority_check|CHECK (trust_priority >= 0 AND trust_priority <= 2)|
|184_trust_triage.sql|Contrainte|delivery_disputes|delivery_disputes_trust_priority_not_null|NOT NULL trust_priority|
|184_trust_triage.sql|Contrainte|delivery_disputes|delivery_disputes_trust_routing_not_null|NOT NULL trust_routing|
|184_trust_triage.sql|Déclencheur|delivery_disputes|trust_rank_claim|CREATE TRIGGER trust_rank_claim BEFORE INSERT ON delivery_disputes FOR EACH ROW EXECUTE FUNCTION trust_triage()|
|184_trust_triage.sql|Déclencheur|delivery_incidents|trust_rank_incident|CREATE TRIGGER trust_rank_incident BEFORE INSERT ON delivery_incidents FOR EACH ROW EXECUTE FUNCTION trust_triage()|
|185_trust_admin_access.sql|Déclencheur|profiles|trust_profile_fields|CREATE TRIGGER trust_profile_fields BEFORE UPDATE ON profiles FOR EACH ROW EXECUTE FUNCTION trust_profile_write()|
|185_trust_admin_access.sql|Déclencheur|seller_profiles|trust_shop_fields|CREATE TRIGGER trust_shop_fields BEFORE INSERT OR UPDATE ON seller_profiles FOR EACH ROW EXECUTE FUNCTION trust_profile_write()|
|186_trust_installed_compat.sql|Contrainte|trust_invoice_payments|trust_invoice_payments_cash_check|CHECK (cash >= 0)|
|186_trust_installed_compat.sql|Contrainte|trust_invoice_payments|trust_invoice_payments_cash_not_null|NOT NULL cash|
|186_trust_installed_compat.sql|Contrainte|trust_invoice_payments|trust_invoice_payments_charged_check|CHECK (charged > 0)|
|186_trust_installed_compat.sql|Contrainte|trust_invoice_payments|trust_invoice_payments_charged_not_null|NOT NULL charged|
|186_trust_installed_compat.sql|Contrainte|trust_invoice_payments|trust_invoice_payments_invoice_fkey|FOREIGN KEY (invoice) REFERENCES chat_invoices(id)|
|186_trust_installed_compat.sql|Contrainte|trust_invoice_payments|trust_invoice_payments_invoice_not_null|NOT NULL invoice|
|186_trust_installed_compat.sql|Contrainte|trust_invoice_payments|trust_invoice_payments_payment_fkey|FOREIGN KEY (payment) REFERENCES ledger_transactions(id)|
|186_trust_installed_compat.sql|Contrainte|trust_invoice_payments|trust_invoice_payments_payment_key|UNIQUE (payment)|
|186_trust_installed_compat.sql|Contrainte|trust_invoice_payments|trust_invoice_payments_payment_not_null|NOT NULL payment|
|186_trust_installed_compat.sql|Contrainte|trust_invoice_payments|trust_invoice_payments_pkey|PRIMARY KEY (invoice)|
|186_trust_installed_compat.sql|Contrainte|trust_invoice_payments|trust_invoice_payments_rate_check|CHECK (rate >= 0::numeric AND rate <= 50::numeric)|
|186_trust_installed_compat.sql|Contrainte|trust_invoice_payments|trust_invoice_payments_rate_not_null|NOT NULL rate|
|186_trust_installed_compat.sql|Déclencheur|trust_invoice_payments|trust_invoice_locked|CREATE TRIGGER trust_invoice_locked BEFORE DELETE OR UPDATE ON trust_invoice_payments FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|186_trust_installed_compat.sql|Index unique|trust_invoice_payments|trust_invoice_payments_payment_key|CREATE UNIQUE INDEX trust_invoice_payments_payment_key ON public.trust_invoice_payments USING btree (payment)|
|186_trust_installed_compat.sql|Index unique|trust_invoice_payments|trust_invoice_payments_pkey|CREATE UNIQUE INDEX trust_invoice_payments_pkey ON public.trust_invoice_payments USING btree (invoice)|
|187_trust_cash_parcels.sql|Contrainte|trust_cash_incident|trust_cash_incident_actor_not_null|NOT NULL actor|
|187_trust_cash_parcels.sql|Contrainte|trust_cash_incident|trust_cash_incident_mission_fkey|FOREIGN KEY (mission) REFERENCES delivery_orders(id)|
|187_trust_cash_parcels.sql|Contrainte|trust_cash_incident|trust_cash_incident_mission_not_null|NOT NULL mission|
|187_trust_cash_parcels.sql|Contrainte|trust_cash_incident|trust_cash_incident_pkey|PRIMARY KEY (mission)|
|187_trust_cash_parcels.sql|Contrainte|trust_cash_incident|trust_cash_incident_reason_check|CHECK (length(TRIM(BOTH FROM reason)) >= 1 AND length(TRIM(BOTH FROM reason)) <= 500)|
|187_trust_cash_parcels.sql|Contrainte|trust_cash_incident|trust_cash_incident_reason_not_null|NOT NULL reason|
|187_trust_cash_parcels.sql|Contrainte|trust_cash_incident|trust_cash_incident_recorded_at_not_null|NOT NULL recorded_at|
|187_trust_cash_parcels.sql|Contrainte|trust_cash_receipts|trust_cash_receipts_order_id_key|SUPPRIMÉ|
|187_trust_cash_parcels.sql|Déclencheur|delivery_orders|trust_cash_identity|CREATE TRIGGER trust_cash_identity BEFORE UPDATE ON delivery_orders FOR EACH ROW EXECUTE FUNCTION trust_cash_identity()|
|187_trust_cash_parcels.sql|Index unique|trust_cash_incident|trust_cash_incident_pkey|CREATE UNIQUE INDEX trust_cash_incident_pkey ON public.trust_cash_incident USING btree (mission)|
|187_trust_cash_parcels.sql|Index unique|trust_cash_receipts|trust_cash_receipts_order_id_key|SUPPRIMÉ|
|188_trust_return_handover.sql|Contrainte|trust_handover|trust_handover_check|CHECK (checked_by <> recipient)|
|188_trust_return_handover.sql|Contrainte|trust_handover|trust_handover_decision_fkey|FOREIGN KEY (decision) REFERENCES trust_transit(decision)|
|188_trust_return_handover.sql|Contrainte|trust_handover|trust_handover_decision_not_null|NOT NULL decision|
|188_trust_return_handover.sql|Contrainte|trust_handover|trust_handover_digest_not_null|NOT NULL digest|
|188_trust_return_handover.sql|Contrainte|trust_handover|trust_handover_expires_at_not_null|NOT NULL expires_at|
|188_trust_return_handover.sql|Contrainte|trust_handover|trust_handover_pkey|PRIMARY KEY (decision)|
|188_trust_return_handover.sql|Contrainte|trust_handover|trust_handover_recipient_not_null|NOT NULL recipient|
|188_trust_return_handover.sql|Index unique|trust_handover|trust_handover_pkey|CREATE UNIQUE INDEX trust_handover_pkey ON public.trust_handover USING btree (decision)|
|189_trust_goods.sql|Contrainte|delivery_orders|delivery_orders_trust_goods_check|CHECK (trust_goods = ANY (ARRAY['standard'::text, 'fragile'::text, 'perishable'::text, 'regulated'::text]))|
|189_trust_goods.sql|Déclencheur|delivery_orders|trust_goods_lock|CREATE TRIGGER trust_goods_lock BEFORE UPDATE OF trust_goods ON delivery_orders FOR EACH ROW EXECUTE FUNCTION trust_goods_lock()|
|190_trust_contexts.sql|Contrainte|trust_acceptances|trust_acceptances_context_check|CHECK (context = ANY (ARRAY['web'::text, 'mobile'::text, 'checkout'::text, 'mission'::text, 'registration'::text, 'wallet'::text, 'withdrawal'::text, 'order'::text, 'payment'::text, 'delivery'::text, 'dispute'::text, 'kyc'::text, 'ads'::text, 'chat'::text, 'live'::text, 'ai'::text]))|
|190_trust_contexts.sql|Contrainte|trust_contexts|trust_contexts_accepted_at_not_null|NOT NULL accepted_at|
|190_trust_contexts.sql|Contrainte|trust_contexts|trust_contexts_context_check|CHECK (context = ANY (ARRAY['web'::text, 'mobile'::text, 'checkout'::text, 'mission'::text, 'registration'::text, 'wallet'::text, 'withdrawal'::text, 'order'::text, 'payment'::text, 'delivery'::text, 'dispute'::text, 'kyc'::text, 'ads'::text, 'chat'::text, 'live'::text, 'ai'::text]))|
|190_trust_contexts.sql|Contrainte|trust_contexts|trust_contexts_context_not_null|NOT NULL context|
|190_trust_contexts.sql|Contrainte|trust_contexts|trust_contexts_pkey|PRIMARY KEY (user_id, version_id, context)|
|190_trust_contexts.sql|Contrainte|trust_contexts|trust_contexts_user_id_not_null|NOT NULL user_id|
|190_trust_contexts.sql|Contrainte|trust_contexts|trust_contexts_user_id_version_id_fkey|FOREIGN KEY (user_id, version_id) REFERENCES trust_acceptances(user_id, version_id)|
|190_trust_contexts.sql|Contrainte|trust_contexts|trust_contexts_version_id_not_null|NOT NULL version_id|
|190_trust_contexts.sql|Déclencheur|delivery_orders|trust_mission_terms|CREATE TRIGGER trust_mission_terms BEFORE INSERT OR UPDATE OF status, driver_id ON delivery_orders FOR EACH ROW EXECUTE FUNCTION trust_terms_gate()|
|190_trust_contexts.sql|Déclencheur|orders|trust_checkout_terms|CREATE TRIGGER trust_checkout_terms BEFORE INSERT ON orders FOR EACH ROW EXECUTE FUNCTION trust_terms_gate()|
|190_trust_contexts.sql|Déclencheur|trust_contexts|trust_context_lock|CREATE TRIGGER trust_context_lock BEFORE DELETE OR UPDATE ON trust_contexts FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|190_trust_contexts.sql|Déclencheur|wallet_withdrawals|trust_withdrawal_terms|CREATE TRIGGER trust_withdrawal_terms BEFORE INSERT ON wallet_withdrawals FOR EACH ROW EXECUTE FUNCTION trust_terms_gate()|
|190_trust_contexts.sql|Index unique|trust_contexts|trust_contexts_pkey|CREATE UNIQUE INDEX trust_contexts_pkey ON public.trust_contexts USING btree (user_id, version_id, context)|
|191_trust_redisclosure.sql|Contrainte|trust_redisclosures|trust_redisclosures_author_not_null|NOT NULL author|
|191_trust_redisclosure.sql|Contrainte|trust_redisclosures|trust_redisclosures_dispute_fkey|FOREIGN KEY (dispute) REFERENCES delivery_disputes(id)|
|191_trust_redisclosure.sql|Contrainte|trust_redisclosures|trust_redisclosures_dispute_not_null|NOT NULL dispute|
|191_trust_redisclosure.sql|Contrainte|trust_redisclosures|trust_redisclosures_joined_at_not_null|NOT NULL joined_at|
|191_trust_redisclosure.sql|Contrainte|trust_redisclosures|trust_redisclosures_pkey|PRIMARY KEY (proof, recipient, routing)|
|191_trust_redisclosure.sql|Contrainte|trust_redisclosures|trust_redisclosures_proof_fkey|FOREIGN KEY (proof) REFERENCES trust_evidence(id)|
|191_trust_redisclosure.sql|Contrainte|trust_redisclosures|trust_redisclosures_proof_not_null|NOT NULL proof|
|191_trust_redisclosure.sql|Contrainte|trust_redisclosures|trust_redisclosures_recipient_not_null|NOT NULL recipient|
|191_trust_redisclosure.sql|Contrainte|trust_redisclosures|trust_redisclosures_routing_not_null|NOT NULL routing|
|191_trust_redisclosure.sql|Contrainte|trust_redisclosures|trust_redisclosures_shared_at_not_null|NOT NULL shared_at|
|191_trust_redisclosure.sql|Déclencheur|trust_redisclosures|trust_share_lock|CREATE TRIGGER trust_share_lock BEFORE DELETE OR UPDATE ON trust_redisclosures FOR EACH ROW EXECUTE FUNCTION trust_protect()|
|191_trust_redisclosure.sql|Index unique|trust_redisclosures|trust_redisclosures_pkey|CREATE UNIQUE INDEX trust_redisclosures_pkey ON public.trust_redisclosures USING btree (proof, recipient, routing)|
|192_trust_settings_validation.sql|Déclencheur|trust_settings|trust_validate_settings|CREATE TRIGGER trust_validate_settings BEFORE INSERT OR UPDATE ON trust_settings FOR EACH ROW EXECUTE FUNCTION trust_settings_guard()|
