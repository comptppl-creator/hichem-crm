// Événements du site de réservation à signaler : nouvelle demande, acompte reçu, annulation. Logique pure.
// Une clé stable par événement (`type:commande`) : l'écran ne la signale qu'une fois.
import { msDe } from './dates.js';

export const JOURS_NOTIF = 7;

/** `commandes` = commandes normalisées du pont (pont-site.commandeDepuis). Plus récent d'abord. */
export function evenementsSite(commandes, now) {
  const limite = now - JOURS_NOTIF * 86400000;
  const sortie = [];
  const ajouter = (type, c, ts, montantDzd = 0) => {
    const rdv = c.lignes.find((l) => l.rdv)?.rdv ?? null;
    sortie.push({ cle: `${type}:${c.id}`, type, id: c.id, client: c.client.nom || '', date: rdv?.date ?? '', heure: rdv?.heure ?? '', montantDzd, ts });
  };
  for (const c of commandes ?? []) {
    // Une demande en attente reste à signaler quel que soit son âge tant que son créneau n'est pas passé.
    const aVenir = c.lignes.some((l) => l.rdv && msDe(l.rdv.date, '00:00') + l.rdv.fin * 60000 > now);
    if (c.statut === 'pending' && (aVenir || c.creeLe > limite)) ajouter('demande', c, c.creeLe);
    if ((c.statut === 'confirmed' || c.statut === 'done') && c.acompteDzd > 0 && c.acompteLe > limite) ajouter('acompte', c, c.acompteLe, c.acompteDzd);
    if (c.statut === 'cancelled' && c.annuleeLe > limite) ajouter('annulation', c, c.annuleeLe);
  }
  return sortie.sort((a, b) => b.ts - a.ts);
}
