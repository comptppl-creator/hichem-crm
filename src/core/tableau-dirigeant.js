// =============================================================================
// src/core/tableau-dirigeant.js — Tableau de bord RÉDUIT du dirigeant (ARCHITECTURE §50). Logique pure, aucune écriture.
//   à contrôler : écart signalé par l'assistante, demande sans réponse depuis 2 h, sponsor lancé pas encore vérifié
//   en retard   : sponsor « problème », sponsor en attente depuis plus de 24 h
//   caisse      : les deux comptages du jour et les écarts des 7 derniers jours
// =============================================================================
import { derniereDemande, estActive } from './verification.js';
import { etatCreneaux, heureFermeture, lignesEcarts } from './cloture-caisse.js';

export const SANS_REPONSE_MS = 2 * 3_600_000;
export const NON_LANCE_MS = 24 * 3_600_000;

const depuis = (o) => o.commandeLe ?? o.createdAt ?? 0;
const ancienDAbord = (a, b) => a.ts - b.ts || String(a.id).localeCompare(String(b.id));

export function construireTableau({ now, today, operations = [], demandes = [], comptages = [], reglages = null }) {
  const ecarts = [];
  const sansReponse = [];
  for (const sponsorId of new Set(demandes.map((d) => d.sponsorId))) {
    const d = derniereDemande(demandes, sponsorId);
    const ligne = { id: sponsorId, client: d.clientNom ?? '', clientId: d.clientId ?? null, typeSponsor: d.type, ts: d.demandeLe ?? 0 };
    if (d.etat === 'ecart') ecarts.push({ type: 'ecart', ...ligne });
    else if (estActive(d) && now - ligne.ts >= SANS_REPONSE_MS) sansReponse.push({ type: 'sans_reponse', ...ligne });
  }
  const deOp = (type, o, ts) => ({ type, id: o.id, client: o.clientNom ?? '', clientId: o.clientId ?? null, typeSponsor: 'operation', ts });
  const lances = operations.filter((o) => o.statut === 'lance').map((o) => deOp('lance', o, o.dateExecution ?? depuis(o)));
  const problemes = operations.filter((o) => o.statut === 'probleme').map((o) => deOp('probleme', o, depuis(o)));
  const nonLances = operations.filter((o) => o.statut === 'en_attente' && now - depuis(o) >= NON_LANCE_MS)
    .map((o) => deOp('non_lance', o, depuis(o)));
  return {
    aControler: [...ecarts.sort(ancienDAbord), ...sansReponse.sort(ancienDAbord), ...lances.sort(ancienDAbord)],
    retard: [...problemes.sort(ancienDAbord), ...nonLances.sort(ancienDAbord)],
    caisse: {
      creneaux: etatCreneaux({ now, heureFermeture: heureFermeture(reglages), comptages }),
      ecarts: lignesEcarts(comptages, { today }),
    },
  };
}
