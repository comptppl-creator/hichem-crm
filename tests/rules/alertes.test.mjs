// alertes/{id} et compte « assistant » (ARCHITECTURE « Alertes et suivi ») : autorisé ET refusé pour chaque rôle.
// La matrice (matrice.test.mjs) vérifie en plus que l'assistant est refusé sur TOUTES les autres collections.
import { test } from 'node:test';
import {
  env, U, nid, seed, maj, ok, ko, creer, modifier, lire, supprimer, sans, NOW, TODAY, db, getDocs, collection, query, where,
  lireSansRegles,
} from './helpers.mjs';
import * as F from './fabriques.mjs';

await env();

const P = (id) => `alertes/${id}`;
const pathAssistant = (d) => P(`cle_${d.cle}`);
const regle = (uid) => ({ statut: 'resolue', resoluPar: uid, resoluLe: Date.now(), resoluParNom: 'X', resolution: 'Fait', ...maj(uid) });

// ------------------------------------------------------------------ assistant : création
test('assistant : crée une alerte (source assistant, id = cle_ + cle) : autorisé', async () => {
  const d = F.alerteAssistant(U.assistant);
  await ok(creer(U.assistant, pathAssistant(d), d));
});
test('assistant : id différent de cle_ + cle : refusé', async () => {
  const d = F.alerteAssistant(U.assistant);
  await ko(creer(U.assistant, P(nid('alr')), d));
  await ko(creer(U.assistant, P(`cle_${d.cle}x`), d));
});
test('assistant : sans clé : refusé', async () => {
  const d = F.alerteAssistant(U.assistant, { cle: null });
  await ko(creer(U.assistant, P(nid('alr')), d));
});
test('assistant : se faire passer pour l\'équipe (source equipe) : refusé', async () => {
  const d = F.alerteAssistant(U.assistant, { source: 'equipe' });
  await ko(creer(U.assistant, pathAssistant(d), d));
  const n = F.alerte(U.assistant);
  await ko(creer(U.assistant, P(nid('alr')), n));
});
test('assistant : clé invalide (caractères interdits) : refusée', async () => {
  for (const cle of ['a b', 'x'.repeat(101), '']) {
    const d = F.alerteAssistant(U.assistant, { cle });
    await ko(creer(U.assistant, P(`cle_${cle.replace(/ /g, '_') || 'vide'}`), d));
  }
});
test('assistant : texte trop long, titre vide, niveau ou catégorie hors liste, champ inconnu : refusés', async () => {
  const cas = [
    { texte: 'x'.repeat(2001) }, { titre: '' }, { titre: 'x'.repeat(121) }, { niveau: 'critique' },
    { categorie: 'argent' }, { pirate: true }, { lien: { type: 'client', id: 'a/b', nom: 'x' } },
    { lien: { type: 'banque', id: null, nom: 'x' } }, { lien: { type: 'autre', id: null, nom: 'x'.repeat(121) } },
    { date: '17/12/2026' }, { statut: 'resolue', resoluPar: U.assistant, resoluLe: NOW },
  ];
  for (const over of cas) {
    const d = F.alerteAssistant(U.assistant, over);
    await ko(creer(U.assistant, pathAssistant(d), d));
  }
});
test('assistant : métadonnées falsifiées (createdBy d\'un autre) : refusé', async () => {
  const d = F.alerteAssistant(U.assistant, { createdBy: U.admin });
  await ko(creer(U.assistant, pathAssistant(d), d));
});
test('assistant : champ obligatoire absent (lien) : refusé', async () => {
  const d = sans(F.alerteAssistant(U.assistant), 'lien');
  await ko(creer(U.assistant, pathAssistant(d), d));
});
test('assistant : lien valide vers un compte pub : autorisé', async () => {
  const d = F.alerteAssistant(U.assistant, { lien: { type: 'compte', id: 'pub_1', nom: 'Meta 1' } });
  await ok(creer(U.assistant, pathAssistant(d), d));
});

// ------------------------------------------------------------------ assistant : mise à jour (même clé)
test('assistant : met à jour SA alerte (même clé) : autorisé', async () => {
  const d = F.alerteAssistant(U.assistant);
  await seed(pathAssistant(d), d);
  await ok(modifier(U.assistant, pathAssistant(d), { texte: 'Meta 1 à 95 %', niveau: 'urgent', ...maj(U.assistant) }));
});
test('assistant : rouvre son alerte réglée par l\'équipe : autorisé', async () => {
  const d = F.alerteAssistant(U.assistant, { statut: 'resolue', resoluPar: U.douaa, resoluLe: NOW });
  await seed(pathAssistant(d), d);
  await ok(modifier(U.assistant, pathAssistant(d), { statut: 'nouvelle', resoluPar: null, resoluLe: null, ...maj(U.assistant) }));
});
test('assistant : changer source, clé ou date de création : refusé', async () => {
  const d = F.alerteAssistant(U.assistant);
  await seed(pathAssistant(d), d);
  await ko(modifier(U.assistant, pathAssistant(d), { source: 'equipe', ...maj(U.assistant) }));
  await ko(modifier(U.assistant, pathAssistant(d), { cle: 'autre', ...maj(U.assistant) }));
  await ko(modifier(U.assistant, pathAssistant(d), { createdAt: NOW - 1000, ...maj(U.assistant) }));
});
test('assistant : modifier une note de l\'équipe : refusé', async () => {
  const id = nid('alr'); await seed(P(id), F.alerte(U.douaa));
  await ko(modifier(U.assistant, P(id), { texte: 'piraté', ...maj(U.assistant) }));
  await ko(modifier(U.assistant, P(id), regle(U.assistant)));
});
test('assistant : régler au nom d\'un autre : refusé', async () => {
  const d = F.alerteAssistant(U.assistant);
  await seed(pathAssistant(d), d);
  await ko(modifier(U.assistant, pathAssistant(d), regle(U.douaa)));
});
test('assistant : ne supprime jamais (ni la sienne, ni une note)', async () => {
  const d = F.alerteAssistant(U.assistant);
  await seed(pathAssistant(d), d);
  await ko(supprimer(U.assistant, pathAssistant(d)));
  const id = nid('alr'); await seed(P(id), F.alerte(U.douaa));
  await ko(supprimer(U.assistant, P(id)));
});
test('assistant : lit les alertes (document et requête) : autorisé', async () => {
  const id = nid('alr'); await seed(P(id), F.alerte(U.douaa));
  await ok(lire(U.assistant, P(id)));
  await ok(getDocs(query(collection(await db(U.assistant), 'alertes'), where('source', '==', 'assistant'))));
  await ok(getDocs(query(collection(await db(U.assistant), 'alertes'), where('visibilite', '==', 'equipe'))));
  await ok(lire(U.assistant, P(`cle_libre_${process.pid}`))); // clé libre : lisible (document absent)
});
test('assistant désactivé : ni lecture ni écriture', async () => {
  const id = nid('alr'); await seed(P(id), F.alerte(U.douaa));
  await ko(lire(U.assistantInactif, P(id)));
  const d = F.alerteAssistant(U.assistantInactif);
  await ko(creer(U.assistantInactif, pathAssistant(d), d));
});

// ------------------------------------------------------------------ assistant : RIEN d'autre
test('assistant : lit son propre profil (connexion) ET celui des autres (lot 29, D31)', async () => {
  await ok(lire(U.assistant, `users/${U.assistant}`));
  await ok(lire(U.assistant, `users/${U.admin}`));
});
test('assistant : ne change ni son rôle, ni son membre, ni même sa langue', async () => {
  await ko(modifier(U.assistant, `users/${U.assistant}`, { role: 'admin', ...maj(U.assistant) }));
  await ko(modifier(U.assistant, `users/${U.assistant}`, { membre: 'douaa', ...maj(U.assistant) }));
  await ko(modifier(U.assistant, `users/${U.assistant}`, { langue: 'ar', ...maj(U.assistant) }));
});
test('assistant : réglages et journal LUS (lot 29), mais journal non écrit ; sous-collections d\'alertes refusées', async () => {
  await ok(lire(U.assistant, 'settings/general'));
  await ko(creer(U.assistant, `journal/${nid('jrn')}`, F.journal(U.assistant)));
  await seed(`alertes/${nid('alr')}/notes/n1`, { a: 1 });
  await ko(creer(U.assistant, `alertes/${nid('alr')}/notes/n1`, { a: 2 }));
});
test('assistant : requêtes sur clients, argent, employés, paie, primes AUTORISÉES en lecture (lot 29, D31)', async () => {
  for (const col of ['clients', 'operations', 'encaissements', 'ventes', 'depenses', 'achatsUsd', 'mouvementsCaisse',
    'comptesPub', 'reclamations', 'services', 'employes', 'tachesPerf', 'absences', 'contratsPaie', 'avancesSalaire',
    'paieMois', 'evaluationsPrimes', 'journal', 'imports', 'users', 'offres', 'pixels', 'pubPaiements', 'chargesFixes']) {
    await ok(getDocs(query(collection(await db(U.assistant), col))));
  }
});

// ------------------------------------------------------------------ équipe
test('équipe : crée une note (source equipe, sans clé) : autorisé', async () => {
  await ok(creer(U.douaa, P(nid('alr')), F.alerte(U.douaa)));
});
test('équipe : crée une note avec lien client : autorisé', async () => {
  await ok(creer(U.douaa, P(nid('alr')), F.alerte(U.douaa, { lien: { type: 'client', id: 'cli_1', nom: 'Amine' }, niveau: 'urgent' })));
});
test('équipe : se faire passer pour l\'assistant ou occuper un id de clé : refusé', async () => {
  const d = F.alerteAssistant(U.douaa);
  await ko(creer(U.douaa, pathAssistant(d), d));
  await ko(creer(U.douaa, P(`cle_squat_${process.pid}`), F.alerte(U.douaa)));
  await ko(creer(U.douaa, P(nid('alr')), F.alerte(U.douaa, { cle: 'x' })));
});
test('équipe : créer une note déjà réglée : refusé', async () => {
  await ko(creer(U.douaa, P(nid('alr')), F.alerte(U.douaa, { statut: 'resolue', resoluPar: U.douaa, resoluLe: NOW })));
});
test('équipe : règle une alerte de l\'assistant (en son nom) : autorisé ; puis la rouvre : autorisé', async () => {
  const d = F.alerteAssistant(U.assistant);
  await seed(pathAssistant(d), d);
  await ok(modifier(U.douaa, pathAssistant(d), regle(U.douaa)));
  const apres = await lireSansRegles(pathAssistant(d));
  if (apres.resoluPar !== U.douaa || apres.statut !== 'resolue') throw new Error('résolution non tracée');
  await ok(modifier(U.douaa, pathAssistant(d), { statut: 'nouvelle', resoluPar: null, resoluLe: null, resoluParNom: null, ...maj(U.douaa) }));
});
test('équipe : régler au nom d\'un autre, ou sans date : refusé', async () => {
  const id = nid('alr'); await seed(P(id), F.alerte(U.douaa));
  await ko(modifier(U.douaa, P(id), regle(U.ryma)));
  await ko(modifier(U.douaa, P(id), { statut: 'resolue', resoluPar: U.douaa, resoluLe: null, ...maj(U.douaa) }));
  await ko(modifier(U.douaa, P(id), { statut: 'ignoree', ...maj(U.douaa) }));
});
test('équipe : modifier le texte d\'une alerte de l\'assistant : refusé ; d\'une note : autorisé', async () => {
  const d = F.alerteAssistant(U.assistant);
  await seed(pathAssistant(d), d);
  await ko(modifier(U.douaa, pathAssistant(d), { texte: 'changé', ...maj(U.douaa) }));
  const id = nid('alr'); await seed(P(id), F.alerte(U.ryma));
  await ok(modifier(U.douaa, P(id), { texte: 'complété', niveau: 'attention', ...maj(U.douaa) }));
});
test('équipe : changer la source d\'une note : refusé', async () => {
  const id = nid('alr'); await seed(P(id), F.alerte(U.douaa));
  await ko(modifier(U.douaa, P(id), { source: 'assistant', ...maj(U.douaa) }));
});
test('équipe : supprimer : refusé', async () => {
  const id = nid('alr'); await seed(P(id), F.alerte(U.douaa));
  await ko(supprimer(U.douaa, P(id)));
});
test('compte partagé : crée une note et règle : autorisé', async () => {
  const id = nid('alr');
  await ok(creer(U.partage, P(id), F.alerte(U.partage)));
  await ok(modifier(U.partage, P(id), regle(U.partage)));
});

// ------------------------------------------------------------------ admin
test('admin : supprime une alerte (assistant ou note) : autorisé', async () => {
  const d = F.alerteAssistant(U.assistant);
  await seed(pathAssistant(d), d);
  await ok(supprimer(U.admin, pathAssistant(d)));
  const id = nid('alr'); await seed(P(id), F.alerte(U.douaa));
  await ok(supprimer(U.admin, P(id)));
});
test('admin : corrige le texte d\'une alerte de l\'assistant, mais jamais sa source ni sa clé', async () => {
  const d = F.alerteAssistant(U.assistant);
  await seed(pathAssistant(d), d);
  await ok(modifier(U.admin, pathAssistant(d), { texte: 'Corrigé', ...maj(U.admin) }));
  await ko(modifier(U.admin, pathAssistant(d), { source: 'equipe', ...maj(U.admin) }));
  await ko(modifier(U.admin, pathAssistant(d), { cle: 'autre', ...maj(U.admin) }));
});
test('admin : ne crée pas d\'alerte « assistant »', async () => {
  const d = F.alerteAssistant(U.admin);
  await ko(creer(U.admin, pathAssistant(d), d));
});

// ------------------------------------------------------------------ contrôle interne (lot 17)
const ctl = (uid, over = {}) => F.alerte(uid, { source: 'controle', visibilite: 'admin', niveau: 'attention', categorie: 'suivi', auteurNom: null, ...over });
test('contrôle : l\'admin crée une alerte source controle (id ctl_…, visibilité admin) : autorisé', async () => {
  await ok(creer(U.admin, P(`ctl_prix_ecart_fort_${nid('ope')}`), ctl(U.admin)));
});
test('contrôle : l\'admin la met à jour (contenu, rouvre) : autorisé', async () => {
  const id = `ctl_doublon_${nid('ope')}`; await seed(P(id), ctl(U.admin));
  await ok(modifier(U.admin, P(id), { texte: 'Valeur changée', ...maj(U.admin) }));
  await ok(modifier(U.admin, P(id), regle(U.admin)));
});
test('contrôle : id hors motif ctl_, clé, visibilité équipe : refusés', async () => {
  await ko(creer(U.admin, P(nid('alr')), ctl(U.admin)));
  await ko(creer(U.admin, P(`cle_x`), ctl(U.admin)));
  await ko(creer(U.admin, P(`ctl_a_${nid('ope')}`), ctl(U.admin, { cle: 'x' })));
  await ko(creer(U.admin, P(`ctl_a_${nid('ope')}`), ctl(U.admin, { visibilite: 'equipe' })));
  await ko(creer(U.admin, P("ctl_a b"), ctl(U.admin)));
});
test('contrôle : un compte équipe ou assistant ne la crée pas, ne la modifie pas ; l\'équipe ne la lit pas (l\'assistant la lit, lot 29)', async () => {
  await ko(creer(U.douaa, P(`ctl_x_${nid('ope')}`), ctl(U.douaa)));
  await ko(creer(U.assistant, P(`ctl_x_${nid('ope')}`), ctl(U.assistant)));
  const id = `ctl_y_${nid('ope')}`; await seed(P(id), ctl(U.admin));
  await ko(lire(U.douaa, P(id)));
  await ok(lire(U.assistant, P(id)));
  await ko(modifier(U.assistant, P(id), { statut: 'ignoree', resoluPar: U.assistant, resoluLe: Date.now(), ...maj(U.assistant) }));
  await ko(modifier(U.douaa, P(id), { statut: 'ignoree', resoluPar: U.douaa, resoluLe: Date.now(), ...maj(U.douaa) }));
  await ko(supprimer(U.douaa, P(id)));
});
test('contrôle : source ou clé jamais modifiables', async () => {
  const id = `ctl_z_${nid('ope')}`; await seed(P(id), ctl(U.admin));
  await ko(modifier(U.admin, P(id), { source: 'equipe', ...maj(U.admin) }));
  await ko(modifier(U.admin, P(id), { cle: 'x', ...maj(U.admin) }));
});

// ------------------------------------------------------------------ users : création du compte assistant
test('admin : crée un compte assistant (sans membre) : autorisé', async () => {
  await ok(creer(U.admin, `users/${nid('u')}`, F.userDoc(U.admin, { role: 'assistant', membre: null })));
});
test('admin : compte assistant lié à un membre : refusé', async () => {
  await ko(creer(U.admin, `users/${nid('u')}`, F.userDoc(U.admin, { role: 'assistant', membre: 'douaa' })));
});
test('équipe : créer un compte assistant : refusé', async () => {
  await ko(creer(U.douaa, `users/${nid('u')}`, F.userDoc(U.douaa, { role: 'assistant', membre: null })));
});
test('rôle inconnu : refusé', async () => {
  await ko(creer(U.admin, `users/${nid('u')}`, F.userDoc(U.admin, { role: 'robot', membre: null })));
});
test('équipe : sa langue reste modifiable (droits actuels inchangés)', async () => {
  await ok(modifier(U.ryma, `users/${U.ryma}`, { langue: 'fr', ...maj(U.ryma) }));
});

// ------------------------------------------------------------------ états et visibilité (« Alertes et suivi »)
test('équipe : en cours, confirmée (actifs) puis ignorée (tracée) : autorisé', async () => {
  const id = nid('alr'); await seed(P(id), F.alerte(U.douaa));
  await ok(modifier(U.douaa, P(id), { statut: 'en_cours', ...maj(U.douaa) }));
  await ok(modifier(U.douaa, P(id), { statut: 'confirmee', ...maj(U.douaa) }));
  await ok(modifier(U.douaa, P(id), { statut: 'ignoree', resoluPar: U.douaa, resoluLe: Date.now(), ...maj(U.douaa) }));
});
test('état inconnu ou actif avec clôture : refusé', async () => {
  const id = nid('alr'); await seed(P(id), F.alerte(U.douaa));
  await ko(modifier(U.douaa, P(id), { statut: 'fermee', ...maj(U.douaa) }));
  await ko(modifier(U.douaa, P(id), { statut: 'en_cours', resoluPar: U.douaa, resoluLe: Date.now(), ...maj(U.douaa) }));
});
test('ancien format (ouvert/regle) : reste lisible et peut être résolu', async () => {
  const id = nid('alr'); await seed(P(id), F.alerte(U.douaa, { statut: 'ouvert' }));
  await ok(lire(U.douaa, P(id)));
  await ok(modifier(U.douaa, P(id), regle(U.douaa)));
});
test('création dans un autre état que « nouvelle » : refusée', async () => {
  await ko(creer(U.douaa, P(nid('alr')), F.alerte(U.douaa, { statut: 'en_cours' })));
  const d = F.alerteAssistant(U.assistant, { statut: 'ouvert' });
  await ko(creer(U.assistant, pathAssistant(d), d));
});
test('visibilité admin : l\'équipe ne la lit pas, ne la modifie pas, ne la crée pas', async () => {
  const id = nid('alr'); await seed(P(id), F.alerte(U.admin, { visibilite: 'admin' }));
  await ko(lire(U.douaa, P(id)));
  await ko(modifier(U.douaa, P(id), regle(U.douaa)));
  await ko(creer(U.douaa, P(nid('alr')), F.alerte(U.douaa, { visibilite: 'admin' })));
  await ok(lire(U.admin, P(id)));
  await ok(creer(U.admin, P(nid('alr')), F.alerte(U.admin, { visibilite: 'admin' })));
});
test('équipe : passer une note en visibilité admin : refusé', async () => {
  const id = nid('alr'); await seed(P(id), F.alerte(U.douaa));
  await ko(modifier(U.douaa, P(id), { visibilite: 'admin', ...maj(U.douaa) }));
});
test('requêtes : équipe filtrée sur visibilite equipe autorisée, sans filtre refusée ; admin sans filtre autorisée', async () => {
  await ok(getDocs(query(collection(await db(U.douaa), 'alertes'), where('visibilite', '==', 'equipe'))));
  await ko(getDocs(query(collection(await db(U.douaa), 'alertes'))));
  await ok(getDocs(query(collection(await db(U.admin), 'alertes'))));
  await ok(getDocs(query(collection(await db(U.assistant), 'alertes')))); // lot 29 : l'assistant lit tout, sans filtre
  await ko(getDocs(query(collection(await db(U.inactif), 'alertes'), where('visibilite', '==', 'equipe'))));
});
test('assistant : alerte sensible (visibilité admin) : créée ; l\'équipe ne la voit pas ; visibilité hors liste refusée', async () => {
  const d = F.alerteAssistant(U.assistant, { visibilite: 'admin' });
  await ok(creer(U.assistant, pathAssistant(d), d));
  await ok(lire(U.assistant, pathAssistant(d)));
  await ko(lire(U.douaa, pathAssistant(d)));
  await ok(lire(U.admin, pathAssistant(d)));
  const x = F.alerteAssistant(U.assistant, { visibilite: 'tous' });
  await ko(creer(U.assistant, pathAssistant(x), x));
});
test('assistant : lit une note admin de l\'équipe (lot 29), sans pouvoir la modifier', async () => {
  const id = nid('alr'); await seed(P(id), F.alerte(U.admin, { visibilite: 'admin' }));
  await ok(lire(U.assistant, P(id)));
  await ko(modifier(U.assistant, P(id), { texte: 'piraté', ...maj(U.assistant) }));
});

void TODAY;

// ------------------------------------------------------------------ supervision admin : settings/controle
const CTL = { dernierLe: NOW, nbConstats: 3, nbErreurs: 0 };
test('settings/controle : l\'admin l\'écrit et le lit : autorisé', async () => {
  await ok(creer(U.admin, 'settings/controle', CTL));
  await ok(creer(U.admin, 'settings/controle', { ...CTL, seuilAssistantHeures: 12 }));
  await ok(lire(U.admin, 'settings/controle'));
});
test('settings/controle : valeurs invalides ou champ inconnu : refusé', async () => {
  await ko(creer(U.admin, 'settings/controle', { ...CTL, nbConstats: -1 }));
  await ko(creer(U.admin, 'settings/controle', { ...CTL, seuilAssistantHeures: 0 }));
  await ko(creer(U.admin, 'settings/controle', { ...CTL, seuilAssistantHeures: 500 }));
  await ko(creer(U.admin, 'settings/controle', { ...CTL, intrus: 'x' }));
});
test('settings/controle : l\'équipe ne lit ni n\'écrit ; l\'assistant la LIT (lot 29) mais n\'écrit jamais', async () => {
  await seed('settings/controle', CTL);
  await ko(lire(U.douaa, 'settings/controle'));
  await ok(lire(U.assistant, 'settings/controle'));
  for (const u of [U.douaa, U.assistant]) {
    await ko(creer(u, 'settings/controle', CTL));
    await ko(modifier(u, 'settings/controle', { nbErreurs: 9 }));
  }
});
