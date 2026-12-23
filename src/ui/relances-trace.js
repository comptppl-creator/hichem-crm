// =============================================================================
// src/ui/relances-trace.js — écriture « best-effort » de la trace d'une relance (D43, ARCHITECTURE §36).
//   tracerSansBloquer(ctx, {type, client}) → Promise<bool>   (true = trace écrite ; false = avertissement affiché)
// Ne lève JAMAIS et ne bloque jamais l'ouverture de WhatsApp : l'appelant ouvre wa.me D'ABORD ; ici on attend au plus
// 1,5 s (pour que l'écran rechargé voie la trace), puis on continue. En cas d'échec (réseau, règles) : un avertissement discret.
// Séparé de relances.js pour éviter un import circulaire avec clients-commun.js.
// =============================================================================
import { t } from '../i18n/index.js';

const DELAI_MS = 1500;

export async function tracerSansBloquer(ctx, { type, client }) {
  let avertie = false;
  const avertir = () => { if (!avertie) { avertie = true; try { ctx.toast(t('relances.avertissement'), 'alerte'); } catch { /* écran quitté */ } } };
  try {
    const M = await import('../data/relances.js');
    const ecriture = M.tracerRelance({ type, client, today: ctx.today() }).then(() => true, () => { avertir(); return false; });
    return await Promise.race([ecriture, new Promise((r) => setTimeout(() => r(true), DELAI_MS))]);
  } catch {
    avertir();
    return false;
  }
}
