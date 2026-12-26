// =============================================================================
// tests/e2e/ui-equipe.test.mjs — Écran « Équipe » (src/ui/equipe.js) dans un vrai navigateur.
//
// Lancement (depuis la racine du dépôt) :
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-equipe.test.mjs"
// Ports libres : ajouter --config <firebase.json avec d'autres ports> (les ports lus dans l'environnement sont redirigés).
// Ne pas lancer en parallèle d'un autre test e2e sur les MÊMES émulateurs (chacun vide les données).
// CAPTURES_DIR=/chemin  dossier des captures (téléphone 390×844, ordinateur 1280×800).
//
// Parcours : indicateurs avec valeurs connues (période, exécutant) → performance et tâches manuelles →
//   compte équipe : passation + compte rendu avec écart de caisse, vérification par un AUTRE membre
//   (impossible pour son propre lancement), réclamation, paie/primes refusées → autre membre : confirme la
//   passation et vérifie → admin : écart traité, paie (absences, avance, paiement, avertissement de dépassement,
//   figer/rouvrir), primes (mode Équipe puis classique) et simulateur, arabe, ordinateur.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fusionnerReglages } from '../../src/core/constants.js';
import { ajouterJours, decalerMois, msDe } from '../../src/core/dates.js';
import {
  SAUTER, playwright, FS, adminSet, adminGet, adminList, creerCompte, viderEmulateurs, jourAlger, serveurStatique,
  nouvellePage, capture, seConnecter, allerA, norm, controlesMiseEnPage,
} from './ui-aide-lot-d.mjs';

// ---------------------------------------------------------------------------
// Données
// ---------------------------------------------------------------------------
const now = Date.now();
const today = jourAlger(now);
const mois = today.slice(0, 7);
const moisPrec = decalerMois(mois, -1);
const jourPrec = `${moisPrec}-10`;
const T0 = msDe(jourPrec, '10:00');
const UIDS = {};
const MIN = 60_000;

function reglages(mode = 'equipe') {
  const r = fusionnerReglages({ caisses: { depuis: `${moisPrec}-01`, liquideDzd: 50000, baridimobDzd: 0, usdtCents: 0 } });
  r.primes.mode = mode;
  return { ...r, updatedAt: now, updatedBy: UIDS.admin };
}

async function semer() {
  for (const [cle, email] of [['admin', 'admin@test.dz'], ['douaa', 'douaa@test.dz'], ['ryma', 'ryma@test.dz'], ['partage', 'partage@test.dz']]) UIDS[cle] = await creerCompte(email);
  const meta = { createdAt: now, createdBy: UIDS.admin, updatedAt: now, updatedBy: UIDS.admin };
  const profils = { admin: ['Hichem', 'admin', 'dirigeant'], douaa: ['Douaa', 'equipe', 'douaa'], ryma: ['Ryma', 'equipe', 'ryma'], partage: ['Compte partagé', 'equipe', null] };
  for (const [cle, [nom, role, membre]] of Object.entries(profils)) {
    await adminSet(`users/${UIDS[cle]}`, { nom, email: `${cle === 'admin' ? 'admin' : cle}@test.dz`, role, membre, actif: true, langue: 'fr', ...meta });
  }
  await adminSet('settings/general', reglages());
  for (const [id, nom, soldeDzd] of [['cli_test', 'Client Test', 0], ['cli_xss', '<img src=x onerror="window.__xss=1">', 0]]) {
    await adminSet(`clients/${id}`, {
      nom, nomRecherche: nom.toLowerCase(), telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
      soldeOuvertureDzd: 0, soldeDzd, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
    });
  }
  // Employés : Ryma responsable de Douaa et Wissem ; le dirigeant ne touche pas de prime
  const emp = (id, nom, chefId, objectifMensuel, sansPrime = false) => adminSet(`employes/${id}`, { nom, actif: true, chefId, objectifMensuel, sansPrime, source: 'app', ...meta });
  await emp('douaa', 'Douaa', 'ryma', 100);
  await emp('ryma', 'Ryma', null, 0);
  await emp('wissem', 'Wissem', 'ryma', 0);
  await emp('dirigeant', 'Dirigeant', null, 0, true);
  for (const [id, base] of [['douaa', 40000], ['ryma', 60000], ['wissem', 30000], ['dirigeant', 0]]) await adminSet(`contratsPaie/${id}`, { salaireBaseDzd: base, source: 'app', ...meta });
  // Tâches manuelles du mois en cours : Ryma 100, Douaa 80, Wissem 70 → 250 points → primes 8 000 / 5 920 / 4 000
  for (const [id, n] of [['ryma', 100], ['douaa', 80], ['wissem', 70]]) await adminSet(`tachesPerf/tp_${id}`, { employeId: id, date: `${mois}-01`, nombre: n, note: 'seed', source: 'app', ...meta });
  // Sponsorings du MOIS PRÉCÉDENT (pour ne pas modifier les tâches du mois en cours)
  const op = (id, c) => adminSet(`operations/${id}`, {
    clientId: 'cli_test', clientNom: 'Client Test', offreId: null, libelle: 'Offre 7 jours', plateforme: 'meta', comptePubId: null,
    prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 255, dureeJours: 7, date: jourPrec, commandeLe: T0, statut: 'lance',
    executePar: 'douaa', enregistrePar: UIDS.admin, dateExecution: null, jourExecution: jourPrec, verifiePar: null, verifieParUid: null,
    verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: T0, createdBy: UIDS.admin, updatedAt: T0, updatedBy: UIDS.admin, ...c,
  });
  const verifie = (delaiMin) => ({ statut: 'verifie', dateExecution: T0 + delaiMin * MIN, verifiePar: 'ryma', verifieParUid: UIDS.ryma, verifieLe: T0 + (delaiMin + 30) * MIN });
  await op('ope_A', verifie(10));
  await op('ope_B', verifie(20));
  await op('ope_C', verifie(30));
  await op('ope_D', { statut: 'lance', dateExecution: T0 + 100 * MIN, nbErreurs: 1, erreur: { motif: 'Mauvais compte', le: T0, parUid: UIDS.admin } });
  await op('ope_E', { statut: 'lance', executePar: 'wissem', dateExecution: T0 + 60 * MIN });
  await op('ope_attente', { statut: 'en_attente', executePar: 'wissem', jourExecution: null, date: today, commandeLe: now - 3_600_000, libelle: 'Offre en attente' });
  await adminSet(`services/${jourPrec}_douaa`, {
    jour: jourPrec, membre: 'douaa', uid: UIDS.douaa, debut: null, fin: null, compteRendu: 'Rapport ancien', nbLances: 4, enAttenteFin: ['ope_x', 'ope_y'], nbEnAttenteFin: 2,
    problemes: '', caisseComptee: { liquideDzd: null, baridimobDzd: null }, caisseTheorique: { liquideDzd: 0, baridimobDzd: 0 }, ecart: { liquideDzd: null, baridimobDzd: null },
    ecartTraite: false, passation: { versMembre: null, faiteLe: null, notes: '', confirmeeLe: null, confirmeeParUid: null }, source: 'app', ...meta,
  });
  const recl = (id, c) => adminSet(`reclamations/${id}`, {
    clientId: 'cli_test', date: jourPrec, operationId: null, executePar: 'douaa', motif: 'Pas de résultats', statut: 'ouverte', resolution: '',
    resolueLe: null, resolueParUid: null, source: 'app', ...meta, ...c,
  });
  await recl('rcl_1', {});
  await recl('rcl_2', { statut: 'resolue', motif: 'Ancien souci', resolution: 'Remboursé', resolueLe: now, resolueParUid: UIDS.admin });
  await recl('rcl_xss', { clientId: 'cli_xss', date: today, executePar: null, motif: '<script>window.__xss=1</script>' });
}

const valeur = (page, id) => page.locator(`${id} .chiffre-valeur`).textContent().then((s) => norm(s));
const detail = (page, id) => page.locator(`${id} .chiffre-detail`).textContent().then((s) => norm(s));
const kvTexte = (page, id) => page.locator(id).textContent().then(norm);

// ---------------------------------------------------------------------------
describe('Équipe (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur, base;

  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    base = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => {
    await navigateur?.close();
    serveur?.close();
  });

  it('admin : accueil, indicateurs aux valeurs connues, performance et tâches manuelles', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/equipe');
    await seConnecter(page, 'admin@test.dz');
    await page.getByRole('heading', { level: 1, name: 'Équipe' }).waitFor();
    await page.locator('#carte-passation').waitFor();
    assert.equal(await page.locator('[id^="equipe-lien-"]').count(), 8, 'admin : 5 écrans + paie + primes + RH');
    assert.match(norm(await page.locator('#carte-passation').textContent()), /Entre 16:00 et 16:30/);
    await controlesMiseEnPage(page);
    await capture(page, 'equipe-01-accueil-admin');

    // ----- Indicateurs : mois dernier, tous -----
    await page.locator('#equipe-lien-indicateurs').click();
    await page.getByRole('heading', { level: 1, name: 'Indicateurs' }).waitFor();
    await page.locator('#ind-executes').waitFor();
    // le mois en cours ne contient aucun sponsoring : tout est vide et lisible
    assert.equal(await valeur(page, '#ind-executes'), '0');
    assert.equal(await valeur(page, '#ind-erreur'), '—');
    await page.locator('[name="periode"]').selectOption('mois_precedent');
    await page.waitForFunction(() => document.querySelector('#ind-executes .chiffre-valeur')?.textContent.trim() === '5');
    assert.equal(await valeur(page, '#ind-executes'), '5');
    assert.equal(await valeur(page, '#ind-erreur'), '20 %');
    assert.equal(await valeur(page, '#ind-delai'), '44 min');
    assert.match(await detail(page, '#ind-delai'), /Médiane : 30 min/);
    assert.equal(await valeur(page, '#ind-verifiees'), '60 %');
    assert.equal(await valeur(page, '#ind-tracables'), '60 %');
    assert.equal(await valeur(page, '#ind-attente'), '2');
    assert.equal(await valeur(page, '#ind-reclamations'), '2');
    assert.match(await detail(page, '#ind-reclamations'), /Ouvertes : 1/);
    await controlesMiseEnPage(page);
    await capture(page, 'equipe-02-indicateurs');
    // ----- … pour Douaa : l'exemple du contrat (4 sponsorings, délais 10/20/30/100, 1 erreur, 3 vérifiés) -----
    await page.locator('[name="membre"]').selectOption('douaa');
    assert.equal(await valeur(page, '#ind-executes'), '4');
    assert.equal(await valeur(page, '#ind-erreur'), '25 %');
    assert.equal(await valeur(page, '#ind-delai'), '40 min');
    assert.match(await detail(page, '#ind-delai'), /Médiane : 25 min/);
    assert.equal(await valeur(page, '#ind-verifiees'), '75 %');
    assert.equal(await valeur(page, '#ind-tracables'), '75 %');
    assert.match(norm(await page.locator('#ind-periode').textContent()), /Douaa/);
    // par personne (toujours tous les exécutants)
    assert.match(norm(await page.locator('#ind-membre-douaa').textContent()), /Exécutés 4 · erreurs 25 %/);
    assert.match(norm(await page.locator('#ind-membre-wissem').textContent()), /Exécutés 1 · erreurs 0 %/);
    assert.match(norm(await page.locator('#ind-membre-ryma').textContent()), /Exécutés 0 · erreurs —/);
    // ----- période au choix -----
    await page.locator('[name="membre"]').selectOption('');
    await page.locator('[name="periode"]').selectOption('perso');
    await page.locator('[name="du"]').fill(`${moisPrec}-01`);
    await page.locator('[name="au"]').fill(`${moisPrec}-28`);
    await page.waitForFunction(() => document.querySelector('#ind-executes .chiffre-valeur')?.textContent.trim() === '5');
    await page.locator('[name="au"]').fill(`${moisPrec}-05`); // avant le 10 : plus rien
    await page.waitForFunction(() => document.querySelector('#ind-executes .chiffre-valeur')?.textContent.trim() === '0');
    await page.locator('[name="du"]').fill(`${moisPrec}-20`); // début après la fin : message
    await page.locator('#ind-resultat').getByText('Choisissez deux dates valides').waitFor();
    await capture(page, 'equipe-02b-periode-invalide');

    // ----- Performance du mois dernier -----
    await allerA(page, '#/equipe/performance', 'Performance');
    await page.locator('#perf-douaa').waitFor();
    await page.locator('[name="mois"]').selectOption(moisPrec);
    await page.locator('#perf-douaa', { hasText: 'Avec une erreur 1 (25 %)' }).waitFor();
    const perfDouaa = norm(await page.locator('#perf-douaa').textContent());
    assert.match(perfDouaa, /Sponsorings exécutés 4/);
    assert.match(perfDouaa, /Avec une erreur 1 \(25 %\)/);
    assert.match(perfDouaa, /Tâches comptées pour les primes 4/);
    assert.match(norm(await page.locator('#perf-ryma').textContent()), /Vérifications faites 3/);
    assert.match(norm(await page.locator('#perf-douaa').textContent()), /Réclamations 2/);
    // mois en cours : tâches manuelles
    await page.locator('[name="mois"]').selectOption(mois);
    await page.waitForFunction(() => /Tâches comptées pour les primes 80/.test(document.querySelector('#perf-douaa')?.textContent.replace(/\s+/g, ' ') ?? ''));
    await page.locator('#carte-taches').waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'equipe-03-performance');
    // ajout puis suppression d'une tâche manuelle (admin)
    await page.locator('#carte-taches summary').click();
    await page.locator('#form-taches [name="employeId"]').selectOption('douaa');
    await page.locator('#form-taches [name="nombre"]').fill('5');
    await page.getByRole('button', { name: 'Ajouter des tâches' }).last().click();
    await page.getByText('Tâches ajoutées.').waitFor();
    await page.waitForFunction(() => /Tâches comptées pour les primes 85/.test(document.querySelector('#perf-douaa')?.textContent.replace(/\s+/g, ' ') ?? ''));
    const nouvelle = page.locator('#carte-taches .ligne', { hasText: '5 tâche(s)' });
    await nouvelle.getByRole('button', { name: 'Supprimer' }).click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Supprimer' }).click();
    await page.waitForFunction(() => /Tâches comptées pour les primes 80/.test(document.querySelector('#perf-douaa')?.textContent.replace(/\s+/g, ' ') ?? ''));
    assert.equal((await adminList('tachesPerf')).length, 3, 'la tâche ajoutée a bien été supprimée');
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('équipe (Douaa) : passation et compte rendu, vérification par un autre, réclamation, paie refusée', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/equipe');
    await seConnecter(page, 'douaa@test.dz');
    await page.getByRole('heading', { level: 1, name: 'Équipe' }).waitFor();
    await page.locator('#carte-passation').waitFor();
    assert.equal(await page.locator('[id^="equipe-lien-"]').count(), 5, 'équipe : ni paie ni primes');
    assert.equal(await page.locator('#equipe-lien-paie').count(), 0);
    await capture(page, 'equipe-04-accueil-equipe');

    // ----- Passation et compte rendu -----
    await page.locator('#equipe-lien-service').click();
    await page.getByRole('heading', { level: 1, name: 'Fin de service' }).waitFor();
    await page.locator('#form-service').waitFor();
    await page.locator('#carte-attente').getByText('Offre en attente').waitFor();
    assert.equal(await page.locator('#carte-etat .badge').count(), 1);
    assert.match(norm(await page.locator('#carte-etat .badge').textContent()), /Pas encore l’heure|C’est l’heure de la passation|Passation en retard/);
    // le compte lié à un membre n'a pas à dire qui il est
    assert.equal(await page.locator('#form-service [name="membre"]').count(), 0);
    await capture(page, 'equipe-05-service');
    // formulaire vide : erreurs visibles
    await page.locator('#form-service').getByRole('button', { name: 'Envoyer le rapport' }).click();
    await page.getByText('Ce champ est obligatoire.').first().waitFor();
    // montant illisible
    await page.locator('#form-service [name="compteRendu"]').fill('Lancé 3 sponsorings, relancé 2 clients.');
    await page.locator('#form-service [name="caisseLiquide"]').fill('abc');
    await page.locator('#form-service').getByRole('button', { name: 'Envoyer le rapport' }).click();
    await page.getByText('Montant illisible').waitFor();
    await page.locator('#form-service [name="caisseLiquide"]').fill('49000');
    await page.locator('#details-passation summary').click();
    await page.locator('#form-service [name="problemes"]').fill('Un compte pub bloqué.');
    await page.locator('#form-service .champ[data-champ="versMembre"] .choix', { hasText: 'Ryma' }).click();
    await page.locator('#form-service [name="notesPassation"]').fill('Relancer le client Test demain.');
    await page.locator('#form-service').getByRole('button', { name: 'Envoyer le rapport' }).click();
    await page.getByText('Rapport envoyé.').waitFor();
    await page.waitForFunction(() => /Passation faite/.test(document.querySelector('#carte-etat')?.textContent ?? ''));
    const svc = await adminGet(`services/${today}_douaa`);
    assert.equal(svc.uid, UIDS.douaa);
    assert.equal(svc.nbEnAttenteFin, 1, 'le sponsoring en attente est noté dans le rapport');
    assert.deepEqual(svc.enAttenteFin, ['ope_attente']);
    assert.equal(svc.caisseTheorique.liquideDzd, null, 'à l\'aveugle');
    assert.equal(svc.caisseComptee.liquideDzd, 49000);
    assert.equal(svc.ecart.liquideDzd, null);
    assert.equal(svc.passation.versMembre, 'ryma');
    assert.equal(svc.passation.confirmeeLe, null);
    const ligne = norm(await page.locator(`#rapport-${today}_douaa`).textContent());
    assert.match(ligne, /Douaa/);
    assert.match(ligne, /En attente à la fin : 1/);
    assert.doesNotMatch(ligne, /Écart|50 000/);
    assert.match(ligne, /Passation vers Ryma : à confirmer/);
    assert.equal(await page.locator(`#rapport-${today}_douaa`).getByRole('button', { name: 'Confirmer la passation' }).count(), 0, 'on ne confirme pas sa propre passation');
    await controlesMiseEnPage(page);
    await capture(page, 'equipe-06-service-envoye');
    // le rapport se corrige
    assert.equal(await page.locator('#carte-rapport .carte-titre').textContent(), 'Mon rapport du jour (vous pouvez le corriger)');

    // ----- À vérifier : pas son propre lancement -----
    await allerA(page, '#/equipe/verifier', 'À vérifier');
    await page.locator('#verif-ope_D').waitFor();
    assert.match(norm(await page.locator('#verif-ope_D').textContent()), /Vous l’avez lancé : une autre personne doit le vérifier/);
    assert.equal(await page.locator('#verif-ope_D').getByRole('button').count(), 0, 'pas de bouton Vérifier sur son propre lancement');
    await controlesMiseEnPage(page);
    await capture(page, 'equipe-07-a-verifier');
    // … mais elle vérifie le sponsoring de Wissem, en son nom
    await page.locator('#verif-ope_E').getByRole('button', { name: 'Vérifier' }).click();
    await page.locator('dialog.modale').getByText('Vous vérifiez en votre nom : Douaa.').waitFor();
    await capture(page, 'equipe-07b-verifier-modale');
    await page.locator('dialog.modale').getByRole('button', { name: 'Vérifier' }).click();
    await page.getByText('Vérification enregistrée.').waitFor();
    await page.locator('#verif-ope_E').waitFor({ state: 'detached' });
    await page.locator('#verifiee-ope_E').waitFor();
    assert.match(norm(await page.locator('#verifiee-ope_E').textContent()), /lancé par Wissem, vérifié par Douaa/);
    const opE = await adminGet('operations/ope_E');
    assert.equal(opE.statut, 'verifie');
    assert.equal(opE.verifiePar, 'douaa');
    assert.notEqual(opE.verifiePar, opE.executePar, '« Vérifié par » est différent de l’exécutant');
    assert.equal(opE.verifieParUid, UIDS.douaa);
    assert.ok(Number.isInteger(opE.verifieLe));

    // ----- Réclamations : créer -----
    await allerA(page, '#/equipe/reclamations', 'Réclamations');
    await page.locator('#recl-rcl_1').waitFor();
    assert.equal(await page.locator('#recl-liste .ligne').count(), 2, 'ouvertes : rcl_1 et rcl_xss');
    assert.equal(await page.locator('#recl-rcl_2').count(), 0, 'la réclamation résolue est filtrée');
    // XSS : le texte piégé reste du texte
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    assert.equal(await page.locator('#recl-liste img, #recl-liste script').count(), 0);
    await page.locator('summary', { hasText: 'Nouvelle réclamation' }).click();
    await page.locator('#form-reclamation').getByRole('button', { name: 'Enregistrer la réclamation' }).click();
    await page.getByText('Ce champ est obligatoire.').first().waitFor();
    await page.locator('#form-reclamation [data-champ="clientId"] [role="combobox"]').fill('test');
    await page.locator('#form-reclamation').getByRole('option', { name: 'Client Test', exact: true }).click();
    await page.locator('#form-reclamation [name="operationId"] option', { hasText: 'Offre 7 jours' }).first().waitFor({ state: 'attached' });
    await page.locator('#form-reclamation [name="operationId"]').selectOption({ index: 1 });
    await page.locator('#form-reclamation [name="motif"]').fill('Le client attend toujours ses résultats');
    await capture(page, 'equipe-08-reclamation-formulaire');
    await page.locator('#form-reclamation').getByRole('button', { name: 'Enregistrer la réclamation' }).click();
    await page.getByText('Réclamation enregistrée.').waitFor();
    await page.getByText('Le client attend toujours ses résultats').waitFor();
    const rcl = (await adminList('reclamations')).find((r) => r.motif === 'Le client attend toujours ses résultats');
    assert.ok(rcl);
    assert.equal(rcl.statut, 'ouverte');
    assert.ok(['douaa', 'wissem'].includes(rcl.executePar), `exécutant copié depuis le sponsoring : ${rcl.executePar}`);
    assert.ok(rcl.operationId);
    await controlesMiseEnPage(page);
    await capture(page, 'equipe-09-reclamations');

    // ----- Paie et primes : refusées à l'équipe -----
    for (const sous of ['paie', 'primes']) {
      await page.evaluate((s) => { location.hash = `#/equipe/${s}`; }, sous);
      await page.getByText('Réservé au responsable').waitFor();
      assert.equal(await page.locator('#paie-zone, #primes-zone').count(), 0, `${sous} : aucune donnée affichée`);
    }
    await capture(page, 'equipe-10-paie-refusee');
    assert.equal(await page.evaluate(() => window.__xss), undefined, 'aucun code injecté exécuté');
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('équipe (Ryma) : confirme la passation de Douaa et vérifie à son tour', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/equipe/service');
    await seConnecter(page, 'ryma@test.dz');
    await page.getByRole('heading', { level: 1, name: 'Fin de service' }).waitFor();
    const ligne = page.locator(`#rapport-${today}_douaa`);
    await ligne.waitFor();
    assert.match(norm(await ligne.textContent()), /Passation vers Ryma : à confirmer/);
    await capture(page, 'equipe-11-passation-a-confirmer');
    await ligne.getByRole('button', { name: 'Confirmer la passation' }).click();
    await page.getByText('Passation confirmée.').waitFor();
    await page.waitForFunction((id) => /Passation vers Ryma : confirmée/.test(document.querySelector(id)?.textContent ?? ''), `#rapport-${today}_douaa`);
    assert.equal(await page.locator(`#rapport-${today}_douaa`).getByRole('button', { name: 'Confirmer la passation' }).count(), 0);
    const svc = await adminGet(`services/${today}_douaa`);
    assert.equal(svc.passation.confirmeeParUid, UIDS.ryma);
    assert.ok(Number.isInteger(svc.passation.confirmeeLe));
    // Ryma vérifie le sponsoring de Douaa (erreur passée) : vérificateur ≠ exécutant
    await allerA(page, '#/equipe/verifier', 'À vérifier');
    await page.locator('#verif-ope_D').getByRole('button', { name: 'Vérifier' }).click();
    await page.locator('dialog.modale').getByText('Vous vérifiez en votre nom : Ryma.').waitFor();
    await page.locator('dialog.modale').getByRole('button', { name: 'Vérifier' }).click();
    await page.getByText('Vérification enregistrée.').waitFor();
    const opD = await adminGet('operations/ope_D');
    assert.equal(opD.verifiePar, 'ryma');
    assert.equal(opD.executePar, 'douaa');
    assert.equal(await page.locator('#carte-a-verifier .ligne').count(), 0);
    await page.locator('#carte-a-verifier').getByText('Rien à vérifier.').waitFor();
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('compte partagé (sans membre) : choisit qui il est, et qui vérifie (jamais l’exécutant)', async () => {
    await adminSet('operations/ope_F', {
      clientId: 'cli_test', clientNom: 'Client Test', offreId: null, libelle: 'Offre partagée', plateforme: 'meta', comptePubId: null,
      prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 255, dureeJours: 7, date: jourPrec, commandeLe: T0, statut: 'lance',
      executePar: 'ryma', enregistrePar: UIDS.admin, dateExecution: T0 + 15 * MIN, jourExecution: jourPrec, verifiePar: null, verifieParUid: null,
      verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
      createdAt: T0, createdBy: UIDS.admin, updatedAt: T0, updatedBy: UIDS.admin,
    });
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/equipe/service');
    await seConnecter(page, 'partage@test.dz');
    await page.getByRole('heading', { level: 1, name: 'Fin de service' }).waitFor();
    await page.locator('#form-service').waitFor();
    // sans membre : le choix est obligatoire et rien n'est présélectionné
    assert.equal(await page.locator('#form-service .champ[data-champ="membre"] input:checked').count(), 0);
    await page.locator('#form-service summary', { hasText: 'Plus de détails' }).click();
    await page.locator('#form-service [name="compteRendu"]').fill('Rapport du compte partagé');
    await page.locator('#form-service').getByRole('button', { name: 'Envoyer le rapport' }).click();
    await page.locator('#form-service .champ[data-champ="membre"] .champ-erreur').waitFor({ state: 'visible' });
    await allerA(page, '#/equipe/verifier', 'À vérifier');
    await page.locator('#verif-ope_F').getByRole('button', { name: 'Vérifier' }).click();
    const modale = page.locator('dialog.modale');
    // l'exécutant (Ryma) n'est pas proposé, et rien n'est présélectionné
    assert.equal(await modale.locator('.choix', { hasText: 'Ryma' }).count(), 0, 'l’exécutant ne peut pas être le vérificateur');
    assert.equal(await modale.locator('input:checked').count(), 0);
    await modale.getByRole('button', { name: 'Vérifier' }).click();
    await modale.getByText('Choisissez qui a vérifié.').waitFor();
    await modale.locator('.choix', { hasText: 'Wissem' }).click();
    await capture(page, 'equipe-12-verifier-compte-partage');
    await modale.getByRole('button', { name: 'Vérifier' }).click();
    await page.getByText('Vérification enregistrée.').waitFor();
    const opF = await adminGet('operations/ope_F');
    assert.equal(opF.verifiePar, 'wissem');
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('admin : écart de caisse traité, paie complète, primes (Équipe puis classique), simulateur, arabe, ordinateur', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/equipe/service');
    await seConnecter(page, 'admin@test.dz');
    await page.getByRole('heading', { level: 1, name: 'Fin de service' }).waitFor();
    // ----- écart de caisse -----
    const ligne = page.locator(`#rapport-${today}_douaa`);
    await ligne.waitFor();
    await ligne.getByRole('button', { name: 'Écart traité' }).click();
    await page.getByText('Écart marqué comme traité.').waitFor();
    await page.locator(`#rapport-${today}_douaa .badge`, { hasText: 'Traité' }).waitFor();
    assert.equal((await adminGet(`services/${today}_douaa`)).ecartTraite, true);
    // l'admin (membre « dirigeant ») ne peut pas confirmer une passation destinée à Ryma
    assert.equal(await ligne.getByRole('button', { name: 'Confirmer la passation' }).count(), 0);

    // ----- Paie -----
    await allerA(page, '#/equipe/paie', 'Paie de l’équipe');
    await page.locator('#paie-douaa').waitFor();
    assert.equal(await page.locator('#paie-zone > .carte').count(), 5, 'résumé + 4 salariés');
    assert.equal(norm(await page.locator('#paie-net-douaa dd').textContent()), '45 920 DA', 'base 40 000 + prime d’équipe 5 920');
    assert.match(norm(await page.locator('#paie-douaa').textContent()), /Prime de performance 5 920 DA/);
    assert.equal(norm(await page.locator('#paie-net-ryma dd').textContent()), '68 000 DA', 'base 60 000 + prime du responsable 8 000');
    assert.equal(norm(await page.locator('#paie-net-wissem dd').textContent()), '34 000 DA', 'base 30 000 + 4 000');
    assert.equal(norm(await page.locator('#paie-total-net dd').textContent()), '147 920 DA');
    await controlesMiseEnPage(page);
    await capture(page, 'equipe-13-paie');
    // absences : 2 jours non justifiés → retenue 40 000 × 2 / 30 = 2 667
    for (const jour of [`${mois}-01`, `${mois}-02`]) {
      await page.locator('#btn-absence-douaa').click();
      await page.locator('dialog.modale [name="date"]').fill(jour);
      await page.locator('dialog.modale [name="motif"]').fill('Non prévenue');
      await page.locator('dialog.modale').getByRole('button', { name: 'Enregistrer' }).click();
      await page.getByText('Absence enregistrée.').waitFor();
      await page.locator(`#absence-douaa_${jour}`).waitFor({ state: 'attached' });
    }
    assert.equal(norm(await page.locator('#paie-net-douaa dd').textContent()), '43 253 DA');
    assert.match(norm(await page.locator('#paie-douaa').textContent()), /Absences non justifiées \(2 j\) − 2 667 DA/);
    // ressaisir un jour déjà saisi ne l'écrase pas en silence
    await page.locator('#btn-absence-douaa').click();
    await page.locator('dialog.modale [name="date"]').fill(`${mois}-01`);
    await page.locator('dialog.modale [name="justifiee"]').selectOption('oui');
    await page.locator('dialog.modale').getByRole('button', { name: 'Enregistrer' }).click();
    await page.locator('dialog.modale').getByText('Une absence est déjà saisie ce jour-là').waitFor();
    await page.locator('dialog.modale').getByRole('button', { name: 'Annuler' }).click();
    assert.equal(norm(await page.locator('#paie-net-douaa dd').textContent()), '43 253 DA', 'la retenue n’a pas changé');
    // une absence justifiée ne retient rien
    await page.locator('#paie-douaa summary', { hasText: 'Absences du mois (2)' }).click();
    await page.locator(`#absence-douaa_${mois}-02 button`).first().click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Marquer comme justifiée' }).click();
    await page.waitForFunction(() => document.querySelector('#paie-net-douaa dd')?.textContent.replace(/[\s\u00A0\u2066\u2069]/g, '') === '44587DA');
    await page.locator('#paie-douaa summary', { hasText: 'Absences du mois (2)' }).click();
    await page.locator(`#absence-douaa_${mois}-02 button`).first().click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Marquer comme non justifiée' }).click();
    await page.waitForFunction(() => document.querySelector('#paie-net-douaa dd')?.textContent.replace(/[\s\u00A0\u2066\u2069]/g, '') === '43253DA');
    // avance de 30 000 DA sur 3 mois, dès ce mois : retenue 10 000
    await page.locator('#btn-avance-douaa').click();
    await page.locator('dialog.modale [name="montantDzd"]').fill('30000');
    await page.locator('dialog.modale [name="mois"]').fill('30'); // hors 1-24
    await page.locator('dialog.modale').getByRole('button', { name: 'Donner l’avance' }).click();
    await page.locator('dialog.modale').getByText('Choix non reconnu.').waitFor();
    await page.locator('dialog.modale [name="mois"]').fill('3');
    await capture(page, 'equipe-14-avance');
    await page.locator('dialog.modale').getByRole('button', { name: 'Donner l’avance' }).click();
    await page.getByText('Avance enregistrée.').waitFor();
    await page.waitForFunction(() => document.querySelector('#paie-net-douaa dd')?.textContent.replace(/[\s\u00A0\u2066\u2069]/g, '') === '33253DA');
    assert.match(norm(await page.locator('#paie-douaa').textContent()), /Retenue d’avances − 10 000 DA/);
    const avances = await adminList('avancesSalaire');
    assert.equal(avances.length, 1);
    assert.equal(avances[0].mois, 3);
    assert.equal(avances[0].montantDzd, 30000);
    assert.equal(avances[0].debut, mois);
    const depAvance = (await adminList('depenses')).find((d) => d.categorie === 'avance_salaire');
    assert.equal(depAvance.montantDzd, 30000);
    assert.equal(depAvance.employeId, 'douaa');
    // paiement avec avertissement de dépassement (refusé), puis paiement normal de 20 000
    await page.locator('#btn-payer-douaa').click();
    await page.locator('dialog.modale [name="montantDzd"]').fill('99000');
    await page.locator('dialog.modale').getByRole('button', { name: 'Payer' }).click();
    await page.locator('dialog.modale', { hasText: 'dépasse le net' }).last().waitFor();
    await capture(page, 'equipe-15-depassement');
    await page.locator('dialog.modale').last().getByRole('button', { name: 'Annuler' }).click();
    await page.locator('dialog.modale', { hasText: 'Payer Douaa' }).waitFor();
    assert.equal((await adminList('depenses')).filter((d) => d.categorie === 'salaire').length, 0, 'aucun paiement après refus');
    await page.locator('dialog.modale [name="montantDzd"]').fill('20000');
    await page.locator('dialog.modale').getByRole('button', { name: 'Payer' }).click();
    await page.getByText('Paiement enregistré.').waitFor();
    await page.waitForFunction(() => document.querySelector('#paie-paye-douaa dd')?.textContent.replace(/[\s\u00A0\u2066\u2069]/g, '') === '20000DA');
    assert.equal(norm(await page.locator('#paie-reste-douaa dd').textContent()), '13 253 DA');
    assert.match(norm(await page.locator('#paie-douaa .badge').first().textContent()), /Payé en partie/);
    const salaire = (await adminList('depenses')).find((d) => d.categorie === 'salaire');
    assert.equal(salaire.montantDzd, 20000);
    assert.equal(salaire.periode, mois);
    assert.equal(salaire.employeId, 'douaa');
    await capture(page, 'equipe-16-paie-douaa');
    // figer la paie : les chiffres sont gardés
    await page.locator('#btn-figer-paie').click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Figer la paie du mois' }).click();
    await page.getByText('Paie figée.').waitFor();
    await page.locator('#btn-rouvrir-paie').waitFor();
    assert.match(norm(await page.locator('#paie-resume').textContent()), /Paie figée le/);
    const fige = await adminGet(`paieMois/${mois}`);
    assert.equal(fige.lignes.douaa.netDzd, 33253);
    assert.equal(fige.lignes.douaa.joursAbsence, 2);
    assert.equal(await page.locator('#btn-avance-douaa').count(), 0, 'plus d’avance ni d’absence sur une paie figée');
    assert.equal(norm(await page.locator('#paie-reste-douaa dd').textContent()), '13 253 DA');
    await capture(page, 'equipe-17-paie-figee');
    // rouvrir (motif obligatoire)
    await page.locator('#btn-rouvrir-paie').click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Rouvrir la paie' }).click();
    await page.locator('dialog.modale').getByText('Ce champ est obligatoire.').waitFor();
    await page.locator('dialog.modale [name="motif"]').fill('Erreur de saisie');
    await page.locator('dialog.modale').getByRole('button', { name: 'Rouvrir la paie' }).click();
    await page.getByText('Paie rouverte.').waitFor();
    await page.locator('#btn-figer-paie').waitFor();
    assert.equal(await adminGet(`paieMois/${mois}`), null);

    // ----- Primes : mode Équipe -----
    await allerA(page, '#/equipe/primes', 'Primes de l’équipe');
    await page.locator('#prime-ryma').waitFor();
    assert.match(norm(await page.locator('#primes-mode').textContent()), /Mode Équipe/);
    assert.match(norm(await page.locator('#prime-ryma').textContent()), /Ryma — 8 000 DA/);
    assert.match(norm(await page.locator('#prime-douaa').textContent()), /Douaa — 5 920 DA/);
    assert.match(norm(await page.locator('#prime-douaa').textContent()), /80 tâches · 80 points d’équipe · membre · 74 %/);
    assert.match(norm(await page.locator('#prime-wissem').textContent()), /Wissem — 4 000 DA/);
    assert.match(norm(await page.locator('#prime-dirigeant').textContent()), /Dirigeant — 0 DA/);
    assert.equal(norm(await page.locator('#primes-total dd').textContent()), '17 920 DA');
    // simulateur : 250 points, 2 membres, 74 % → 8 000 + 2 × 5 920
    await page.locator('#primes-simulateur [name="points"]').fill('250');
    await page.locator('#primes-simulateur [name="membres"]').fill('2');
    await page.locator('#primes-simulateur [name="pct"]').fill('74');
    assert.equal(norm(await page.locator('#simu-chef dd').textContent()), '8 000 DA');
    assert.equal(norm(await page.locator('#simu-membre dd').textContent()), '5 920 DA');
    assert.equal(norm(await page.locator('#simu-cout dd').textContent()), '19 840 DA');
    await page.locator('#primes-simulateur [name="points"]').fill('x');
    await page.locator('#simu-sortie').getByText('Entrez des nombres entiers').waitFor();
    await page.locator('#primes-simulateur [name="points"]').fill('250');
    await controlesMiseEnPage(page);
    await capture(page, 'equipe-18-primes');
    // ----- mode classique (réglage changé hors de l'écran) -----
    await adminSet('settings/general', reglages('classique'));
    await page.reload();
    await page.locator('#prime-ryma').waitFor();
    assert.match(norm(await page.locator('#primes-mode').textContent()), /Mode classique/);
    assert.match(norm(await page.locator('#prime-ryma').textContent()), /Ryma — 5 000 DA/, '100 tâches × 1 700 = 170 000 DA de gain');
    assert.match(norm(await page.locator('#prime-douaa').textContent()), /Douaa — 0 DA/, '80 × 1 700 = 136 000 < 150 000');
    await page.locator('#primes-simulateur [name="taches"]').fill('150');
    assert.equal(norm(await page.locator('#simu-gain dd').textContent()), '255 000 DA');
    assert.equal(norm(await page.locator('#simu-prime dd').textContent()), '8 000 DA');
    await capture(page, 'equipe-19-primes-classique');
    await adminSet('settings/general', reglages('equipe'));

    // ----- Arabe (RTL) -----
    await page.reload();
    await page.locator('#prime-ryma').waitFor();
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.getByRole('heading', { level: 1, name: 'مكافآت الفريق' }).waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'equipe-20-primes-arabe');
    await allerA(page, '#/equipe/indicateurs', 'المؤشرات');
    await page.locator('#ind-executes').waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'equipe-21-indicateurs-arabe');
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'ltr');
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();

    // ----- Ordinateur -----
    const pc = await nouvellePage(navigateur, base, { width: 1280, height: 800 });
    await pc.aller('#/equipe/paie');
    await seConnecter(pc.page, 'admin@test.dz');
    await pc.page.locator('#paie-douaa').waitFor();
    await controlesMiseEnPage(pc.page);
    await capture(pc.page, 'equipe-22-pc-paie');
    assert.deepEqual(pc.erreurs, [], `erreurs JavaScript : ${pc.erreurs.join(' | ')}`);
    await pc.contexte.close();
    void FS; void ajouterJours;
  });
});
