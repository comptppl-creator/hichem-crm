// Les 5 chiffres de l'accueil, cas à décider, liste « à faire » (docs/ARCHITECTURE.md §6.4, §7.16).
import { DEFAUTS_REGLAGES } from './constants.js';
import { entier, margeParDollar } from './money.js';
import { jourDe, ajouterJours, minutesEntre } from './dates.js';
import { resteAEncaisser, clientsARelancer } from './debts.js';
import { comptesEnAlerte, etatCompte, ratioSeuil, pourcentAffiche } from './ad-accounts.js';
import { campagne, campagnesARenouveler } from './operations.js';
import { etatPassation } from './services.js';
import { sponsorsAConfirmer, plafondSponsor, jourCloture, estVivant } from './sponsors-ouverts.js';
import { champCampagne } from './campagne-nom.js';

function reglagesSurs(reglages) {
  const r = reglages ?? {};
  const D = DEFAUTS_REGLAGES;
  return {
    relanceEcartJours: Number.isFinite(r.relanceEcartJours) ? r.relanceEcartJours : D.relanceEcartJours,
    seuilAlertePub: Number.isFinite(r.seuilAlertePub) ? r.seuilAlertePub : D.seuilAlertePub,
    margeMinDzdParUsd: Number.isFinite(r.margeMinDzdParUsd) ? r.margeMinDzdParUsd : D.margeMinDzdParUsd,
    passation: {
      debut: r.passation?.debut ?? D.passation.debut,
      fin: r.passation?.fin ?? D.passation.fin,
    },
  };
}

const estMs = (v) => Number.isSafeInteger(v);
const liste = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);

/** Les 5 chiffres de l'accueil (§6.4). */
export function chiffresAccueil({ today, encaissements, clients, operations, comptesPub, reglages, aDecider } = {}) {
  const r = reglagesSurs(reglages);
  const mois = typeof today === 'string' ? today.slice(0, 7) : '';
  let jourDzd = 0;
  let moisDzd = 0;
  for (const e of liste(encaissements)) {
    if (typeof e.date !== 'string') continue;
    if (e.date === today) jourDzd += entier(e.montantDzd);
    if (mois !== '' && e.date.slice(0, 7) === mois) moisDzd += entier(e.montantDzd);
  }
  const ops = liste(operations);
  return {
    encaisse: { jourDzd, moisDzd },
    aEncaisser: {
      totalDzd: resteAEncaisser(liste(clients)),
      nbARelancer: clientsARelancer(liste(clients), today, r.relanceEcartJours).length,
    },
    sponsoring: {
      lancesAujourdhui: ops.filter((o) => o.jourExecution === today && o.statut !== 'en_attente').length,
      enAttente: ops.filter((o) => o.statut === 'en_attente').length,
    },
    pub: { nbAlerte: comptesEnAlerte(liste(comptesPub), r.seuilAlertePub).length },
    aDecider: { nb: liste(aDecider).length },
  };
}

function parAnciennete(a, b) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.ts !== b.ts) return a.ts - b.ts;
  return a.ref.id < b.ref.id ? -1 : a.ref.id > b.ref.id ? 1 : 0;
}

function finaliser(cas) {
  return cas.sort(parAnciennete).map(({ ts, ...c }) => c);
}

/** Cas à décider par le dirigeant, regroupés par type dans l'ordre du contrat, le plus ancien d'abord. */
export function casADecider({ today, operations, clients, reclamations, services, reglages, sponsorsOuverts = [] } = {}) {
  const r = reglagesSurs(reglages);
  const ops = liste(operations);
  const cls = liste(clients);
  const clientsParId = new Map(cls.map((c) => [c.id, c]));
  const nomClient = (id, defaut) => clientsParId.get(id)?.nom ?? defaut ?? '';

  const problemes = ops.filter((o) => o.statut === 'probleme').map((o) => {
    const client = clientsParId.get(o.clientId);
    return {
      type: 'operation_probleme',
      ref: { col: 'operations', id: o.id },
      cle: 'decider.operation_probleme',
      vars: {
        client: o.clientNom ?? nomClient(o.clientId), libelle: o.libelle ?? '', prixDzd: entier(o.prixDzd),
        motif: o.erreur?.motif ?? '', executePar: o.executePar ?? null,
        // solde < 0 : le client avait payé, il a maintenant une avance (rembourser ou relancer, D1)
        soldeClientDzd: client ? entier(client.soldeDzd) : null,
      },
      date: estMs(o.erreur?.le) ? jourDe(o.erreur.le) : (o.date ?? today),
      ts: estMs(o.erreur?.le) ? o.erreur.le : entier(o.createdAt),
    };
  });

  const recl = liste(reclamations).filter((x) => x.statut === 'ouverte').map((x) => ({
    type: 'reclamation_ouverte',
    ref: { col: 'reclamations', id: x.id },
    cle: 'decider.reclamation_ouverte',
    vars: { client: x.cible === 'compte' ? (x.comptePubNom ?? x.plateforme ?? '') : nomClient(x.clientId), motif: x.motif ?? '', operationId: x.operationId ?? null,
      executePar: x.executePar ?? null },
    date: x.date ?? today,
    ts: entier(x.createdAt),
  }));

  const credits = cls.filter((c) => c.archive !== true && entier(c.creditMaxDzd) > 0
    && entier(c.soldeDzd) > c.creditMaxDzd).map((c) => ({
    type: 'credit_depasse',
    ref: { col: 'clients', id: c.id },
    cle: 'decider.credit_depasse',
    vars: { client: c.nom ?? '', soldeDzd: entier(c.soldeDzd), creditMaxDzd: c.creditMaxDzd,
      depassementDzd: entier(c.soldeDzd) - c.creditMaxDzd },
    date: c.detteDepuis ?? today,
    ts: entier(c.createdAt),
  }));

  const marges = [];
  for (const o of ops) {
    if (o.statut !== 'en_attente' || o.prixDzd === 0) continue;      // 0 DA : nos comptes, pas une marge
    const m = margeParDollar(o.prixDzd, o.budgetUsdCents, o.tauxAchat);
    if (m === null || m >= r.margeMinDzdParUsd) continue;
    marges.push({
      type: 'marge_faible',
      ref: { col: 'operations', id: o.id },
      cle: 'decider.marge_faible',
      vars: { client: o.clientNom ?? nomClient(o.clientId), libelle: o.libelle ?? '', margeParDollar: m,
        min: r.margeMinDzdParUsd },
      date: o.date ?? today,
      ts: estMs(o.commandeLe) ? o.commandeLe : entier(o.createdAt),
    });
  }

  const ecarts = liste(services).filter((s) => s.ecartTraite !== true
    && ((estMs(s.ecart?.liquideDzd) && s.ecart.liquideDzd !== 0)
      || (estMs(s.ecart?.baridimobDzd) && s.ecart.baridimobDzd !== 0))).map((s) => ({
    type: 'ecart_caisse',
    ref: { col: 'services', id: s.id ?? `${s.jour}_${s.membre}` },
    cle: 'decider.ecart_caisse',
    vars: { membre: s.membre ?? null, liquideDzd: s.ecart.liquideDzd ?? null, baridimobDzd: s.ecart.baridimobDzd ?? null },
    date: s.jour ?? today,
    ts: entier(s.createdAt),
  }));

  // Sponsors ouverts (D20) : dette ≥ N jours de budget (alerte seulement), clôture en retard de plus de 2 jours
  // (jour manquant, écart : « clôture suspendue »).
  const plafonds = [];
  const clotures = [];
  for (const so of liste(sponsorsOuverts)) {
    if (!estVivant(so)) continue;
    const client = clientsParId.get(so.clientId);
    const p = plafondSponsor(so, client, today, reglages);
    if (p.atteint) {
      plafonds.push({
        type: 'sponsor_ouvert_plafond', ref: { col: 'sponsorsOuverts', id: so.id }, cle: 'decider.sponsor_ouvert_plafond',
        vars: { client: client?.nom ?? so.clientNom ?? '', soldeDzd: p.detteDzd, limiteDzd: p.limiteDzd, jours: p.jours },
        date: so.debut ?? today, ts: entier(so.createdAt),
      });
    }
    const jc = jourCloture(so, reglages);
    if (jc && typeof today === 'string' && ajouterJours(jc, 2) <= today) {
      clotures.push({
        type: 'sponsor_ouvert_cloture', ref: { col: 'sponsorsOuverts', id: so.id }, cle: 'decider.sponsor_ouvert_cloture',
        vars: { client: client?.nom ?? so.clientNom ?? '', jourCloture: jc },
        date: jc, ts: entier(so.createdAt),
      });
    }
  }

  return [problemes, recl, credits, marges, ecarts, plafonds, clotures].flatMap(finaliser);
}

/** Liste « à faire », triée par priorité puis ancienneté, tronquée à `max`. */
export function aFaire({ now, today, membre = null, operations, clients, comptesPub, servicesDuJour, reglages, max = 20,
  sponsorsOuverts = [], lignesSo = [] } = {}) {
  const r = reglagesSurs(reglages);
  const ops = liste(operations);
  const taches = [];
  const tache = (type, priorite, ref, vars) => ({ type, priorite, ref, cle: `afaire.${type}`, vars });
  const client = (o) => o.clientNom ?? '';

  // 1 passation
  if (membre !== null && membre !== undefined && estMs(now)) {
    const aRapport = liste(servicesDuJour).some((s) => s.membre === membre && (s.jour === undefined || s.jour === today));
    const etat = etatPassation(now, r.passation, aRapport);
    if (etat === 'maintenant' || etat === 'en_retard') {
      taches.push(tache('passation', 1, null, { etat, debut: r.passation.debut, fin: r.passation.fin }));
    }
  }

  // 2 lancer : en attente, les plus anciennes d'abord
  const depart = (o) => (estMs(o.commandeLe) ? o.commandeLe : entier(o.createdAt));
  const parDepart = (a, b) => depart(a) - depart(b) || String(a.id).localeCompare(String(b.id));
  for (const o of ops.filter((x) => x.statut === 'en_attente').sort(parDepart)) {
    taches.push(tache('lancer', 2, { col: 'operations', id: o.id }, {
      client: client(o), libelle: o.libelle ?? '', executePar: o.executePar ?? null, ...champCampagne(o.campagne),
      attenteMin: estMs(now) ? Math.max(0, minutesEntre(depart(o), now)) : null,
    }));
  }

  // 3 vérifier : statut lance (un membre ne vérifie pas son propre travail)
  const parExec = (a, b) => entier(a.dateExecution) - entier(b.dateExecution) || String(a.id).localeCompare(String(b.id));
  for (const o of ops.filter((x) => x.statut === 'lance' && (membre === null || membre === undefined || x.executePar !== membre)).sort(parExec)) {
    taches.push(tache('verifier', 3, { col: 'operations', id: o.id }, {
      client: client(o), libelle: o.libelle ?? '', executePar: o.executePar ?? null, ...champCampagne(o.campagne),
    }));
  }

  // 3 bis : sponsors ouverts — UNE seule ligne « N jours à confirmer (S sponsors ouverts) »
  const aConf = sponsorsAConfirmer(sponsorsOuverts, lignesSo);
  if (aConf.nbLignes > 0) {
    taches.push(tache('confirmer_ouverts', 3, null, { n: aConf.nbLignes, s: aConf.nbSponsors, depuis: aConf.plusAncien }));
  }

  // 4 payer la pub
  const aPayer = liste(comptesPub).filter((c) => c.actif === true && etatCompte(c, r.seuilAlertePub) === 'a_payer')
    .map((c) => ({ c, ratio: ratioSeuil(c) }))
    .sort((a, b) => b.ratio - a.ratio || String(a.c.id).localeCompare(String(b.c.id)));
  for (const { c, ratio } of aPayer) {
    taches.push(tache('payer_pub', 4, { col: 'comptesPub', id: c.id }, {
      compte: c.nom ?? '', soldeDuUsdCents: entier(c.soldeDuUsdCents), pct: pourcentAffiche(ratio),
    }));
  }

  // 5 relancer : les 5 premiers
  for (const x of clientsARelancer(liste(clients), today, r.relanceEcartJours).slice(0, 5)) {
    taches.push(tache('relancer', 5, { col: 'clients', id: x.client.id }, {
      client: x.client.nom ?? '', soldeDzd: x.soldeDzd, jours: x.jours, tranche: x.tranche,
    }));
  }

  // 6 fin de campagne (aujourd'hui ou demain) ; 7 clôturer (vérifiée et finie)
  const demain = typeof today === 'string' ? ajouterJours(today, 1) : null;
  const fins = [];
  const clotures = [];
  for (const o of ops) {
    if (o.statut !== 'lance' && o.statut !== 'verifie') continue;
    const c = campagne(o, today);
    if (!c) continue;
    if (c.dernierJour === today || c.dernierJour === demain) fins.push({ o, c });
    if (o.statut === 'verifie' && c.etat === 'finie') clotures.push({ o, c });
  }
  const parFin = (a, b) => (a.c.dernierJour < b.c.dernierJour ? -1 : a.c.dernierJour > b.c.dernierJour ? 1 : 0)
    || String(a.o.id).localeCompare(String(b.o.id));
  for (const { o, c } of fins.sort(parFin)) {
    taches.push(tache('fin_campagne', 6, { col: 'operations', id: o.id }, {
      client: client(o), libelle: o.libelle ?? '', dernierJour: c.dernierJour, joursRestants: c.joursRestants, ...champCampagne(o.campagne),
    }));
  }
  for (const { o, c } of clotures.sort(parFin)) {
    taches.push(tache('cloturer', 7, { col: 'operations', id: o.id }, {
      client: client(o), libelle: o.libelle ?? '', dernierJour: c.dernierJour, ...champCampagne(o.campagne),
    }));
  }

  // 8 renouveler : UNE seule ligne récapitulative (jamais un chiffre de plus à l'accueil)
  const ren = campagnesARenouveler(ops, today);
  if (ren.length > 0) {
    taches.push(tache('renouveler', 8, null, { n: ren.length, client: ren[0].clientNom, libelle: ren[0].libelle }));
  }

  const limite = Number.isSafeInteger(max) && max >= 0 ? max : 20;
  return taches.slice(0, limite);
}
