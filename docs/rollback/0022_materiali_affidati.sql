-- =============================================================================
-- ROLLBACK DI EMERGENZA della migrazione 0022 (Materiali affidati: giacenza al salvataggio)
-- =============================================================================
-- NON è una migrazione: si esegue a mano nel SQL Editor.
--
-- Cosa fa:
--   - elimina i trigger work_entries_10_stock e daily_report_materials_10_stock;
--   - elimina guard_work_entry_stock, guard_report_material_stock, _mat_available, _mat_label.
--
-- La 0022 non ridefinisce funzioni esistenti (register_work_entry, update_work_entry,
-- save_daily_report, save_daily_report_with_work restano quelle della 0017/0018, e la 0021
-- non le tocca): non c'è nessuna definizione precedente da ripristinare.
-- Dati: la 0022 non crea tabelle né colonne; il rollback non perde dati e non si rifiuta mai.
-- Dopo il rollback la giacenza torna a essere controllata solo all'invio (submit_daily_report,
-- _post_movement sotto lock), come prima della 0022.
--
-- Per la CLI: npx supabase migration repair --status reverted 20261216000022
-- =============================================================================

begin;

drop trigger if exists work_entries_10_stock on public.work_entries;
drop trigger if exists daily_report_materials_10_stock on public.daily_report_materials;
drop function if exists public.guard_work_entry_stock();
drop function if exists public.guard_report_material_stock();
drop function if exists public._mat_label(uuid, uuid);
drop function if exists public._mat_available(uuid, uuid, uuid);

commit;
