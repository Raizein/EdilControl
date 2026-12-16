-- =============================================================================
-- Rollback della 0028 (guardia: nessun movimento senza il lock «mov:<org>»)
-- =============================================================================
-- Da eseguire a mano SOLO se serve tornare alla versione precedente. Non è una migrazione.
-- Toglie solo il trigger e la sua funzione: nessun dato viene toccato.
-- Le funzioni dell'app continuano a prendere il lock; senza la guardia però un
-- inserimento diretto (SQL Editor, script) potrebbe assegnare un seq senza lock e
-- l'ERP potrebbe saltare righe leggendo con il cursore.
-- =============================================================================
begin;
drop trigger if exists stock_movements_00_lock on public.stock_movements;
drop function if exists public.guard_movement_lock();
commit;
