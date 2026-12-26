// =============================================================================
// tests/e2e/ui-reglages.test.mjs — Écran « Réglages » (src/ui/reglages.js) dans un vrai navigateur.
//
// Lancement (depuis la racine du dépôt) :
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-reglages.test.mjs"
// Ports libres : ajouter --config <firebase.json avec d'autres ports> (les ports lus dans l'environnement sont redirigés).
// Ne pas lancer en parallèle d'un autre test e2e sur les MÊMES émulateurs (chacun vide les données).
// CAPTURES_DIR=/chemin  dossier des captures (téléphone 390×844).
//
// Parcours : contrôle d'intégrité (écart de solde, réparation) → taux, passation, caisses, primes →
//   membres de l'équipe → sauvegarde JSON téléchargée → IMPORT par le navigateur (fichiers de tests/fixtures :
//   6 fichiers corrompus, aperçu puis annulation, import réel, rapport téléchargé, relance idempotente,
//   écriture refusée au milieu de l'import → rapport d'erreurs → relance réussie) → compte équipe refusé
//   (réglages, import, contrôle…) → création d'utilisateur (compte utilisable, doublon refusé, désactivation).
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fusionnerReglages } from '../../src/core/constants.js';
import { preparerImport } from '../../src/import/index.js';
import {
  SAUTER, playwright, RACINE, adminSet, adminGet, adminList, adminDelete, creerCompte, viderEmulateurs, definirRegles, jourAlger, serveurStatique,
  nouvellePage, capture, seConnecter, seDeconnecter, allerA, norm, controlesMiseEnPage,
} from './ui-aide-lot-d.mjs';

const now = Date.now();
const today = jourAlger(now);
const UIDS = {};
const FIX = (nom) => path.join(RACINE, 'tests/fixtures', nom);

async function semer() {
  UIDS.admin = await creerCompte('admin@test.dz');
  UIDS.douaa = await creerCompte('douaa@test.dz');
  const meta = { createdAt: now, createdBy: UIDS.admin, updatedAt: now, updatedBy: UIDS.admin };
  await adminSet(`users/${UIDS.admin}`, { nom: 'Hichem', email: 'admin@test.dz', role: 'admin', membre: 'dirigeant', actif: true, langue: 'fr', ...meta });
  await adminSet(`users/${UIDS.douaa}`, { nom: 'Douaa', email: 'douaa@test.dz', role: 'equipe', membre: 'douaa', actif: true, langue: 'fr', ...meta });
  await adminSet('settings/general', { ...fusionnerReglages({ caisses: { depuis: `${today.slice(0, 7)}-01`, liquideDzd: 0, baridimobDzd: 0, usdtCents: 0 } }), updatedAt: now, updatedBy: UIDS.admin });
  const client = (id, nom, soldeDzd) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd, detteDepuis: soldeDzd > 0 ? today : null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
  await client('cli_ok', 'Client Juste', 30000);
  await client('cli_ecart', 'Client Écart', 99999); // aucun sponsoring : le recalcul donne 0
  await adminSet('operations/ope_inconnu', {
    clientId: 'cli_ok', clientNom: 'Client Juste', offreId: null, libelle: 'Ancien', plateforme: 'meta', comptePubId: null, prixDzd: 30000,
    budgetUsdCents: 0, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now, statut: 'lance', executePar: 'inconnu', enregistrePar: UIDS.admin,
    dateExecution: now, jourExecution: today, verifiePar: null, verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null,
    stockUsd: false, note: '', source: 'import', ...meta,
  });
  // une dépense en liquide sans entrée : la caisse liquide est négative
  await adminSet('depenses/dep_neg', { date: today, categorie: 'autre', libelle: 'Sortie', caisse: 'liquide', montantDzd: 5000, montantUsdCents: 0, employeId: null, periode: null, avanceId: null, note: '', source: 'app', ...meta });
}

const texte = async (page, sel) => norm(await page.locator(sel).textContent());

describe('Réglages (navigateur + émulateurs)', { skip: SAUTER, timeout: 900_000 }, () => {
  let navigateur, serveur, base;

  before(async () => {
    await viderEmulateurs();
    await definirRegles(null);
    await semer();
    serveur = await serveurStatique();
    base = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => {
    try { await definirRegles(null); } catch { /* ignoré */ }
    await navigateur?.close();
    serveur?.close();
  });

  it('admin : accueil, contrôle d’intégrité (écart de solde, réparation), taux, passation, caisses, primes', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/reglages');
    await seConnecter(page, 'admin@test.dz');
    await page.getByRole('heading', { level: 1, name: 'Réglages' }).waitFor();
    await page.locator('#reglages-compte').waitFor();
    assert.equal(await page.locator('[id^="reglages-lien-"]').count(), 19);   // (19 : + « Journal des modifications », lot 5) (18 : + « Site de réservation », pont du site §39) (16 avant un lot antérieur : un lien de plus, constaté sans rapport avec la pagination) 11 + Infos légales, Paiements, Messages de relance, Modèles WhatsApp, Alertes clients
    assert.match(await texte(page, '#compte-role'), /Responsable \(admin\)/);
    await controlesMiseEnPage(page);
    await capture(page, 'reglages-01-accueil');

    // ----- Contrôle -----
    await page.locator('#reglages-lien-controle').click();
    await page.getByRole('heading', { level: 1, name: 'Contrôle' }).waitFor();
    await page.locator('#controle-soldes-etat').waitFor();
    assert.match(await texte(page, '#controle-soldes-etat'), /1 solde\(s\) à corriger/);
    assert.match(await texte(page, '#ecart-cli_ecart'), /Client Écart.*Affiché 99 999 DA · recalculé 0 DA · écart 99 999 DA/);
    assert.equal(await page.locator('#ecart-cli_ok').count(), 0, 'le client juste n’est pas signalé');
    assert.match(await texte(page, '#controle-inconnus-etat'), /1 sponsoring\(s\) sans exécutant connu/);
    assert.match(await texte(page, '#controle-caisses-etat'), /1 caisse\(s\) négative\(s\)/);
    await controlesMiseEnPage(page);
    await capture(page, 'reglages-02-controle');
    await page.locator('#btn-reparer').click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Réparer les soldes' }).click();
    await page.getByText('1 solde(s) corrigé(s).').waitFor();
    await page.locator('#controle-soldes-etat', { hasText: 'Tous les soldes sont justes (2 clients)' }).waitFor();
    assert.equal((await adminGet('clients/cli_ecart')).soldeDzd, 0);
    assert.equal((await adminGet('clients/cli_ecart')).detteDepuis, null);
    assert.equal((await adminGet('clients/cli_ok')).soldeDzd, 30000, 'le solde juste n’est pas touché');
    await capture(page, 'reglages-03-controle-ok');
    // relancer les contrôles
    await page.locator('#btn-relancer-controle').click();
    await page.locator('#controle-soldes-etat', { hasText: 'Tous les soldes sont justes' }).waitFor();

    // ----- Taux et seuils -----
    await allerA(page, '#/reglages/taux', 'Taux et seuils');
    await page.locator('#form-taux').waitFor();
    assert.equal(await page.locator('[name="tauxAchat"]').inputValue(), '255');
    assert.equal(await page.locator('[name="seuilAlertePub"]').inputValue(), '80');
    await page.locator('[name="tauxAchat"]').fill('abc');
    await page.locator('#form-taux').getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Taux impossible.').waitFor();
    await capture(page, 'reglages-04-taux-erreur');
    await page.locator('[name="tauxAchat"]').fill('300'); // hors de la plage habituelle 240–265 : confirmation
    await page.locator('[name="tauxVente"]').fill('380');
    await page.locator('[name="seuilAlertePub"]').fill('90');
    await page.locator('#form-taux').getByRole('button', { name: 'Enregistrer' }).click();
    await page.locator('dialog.modale').getByText('en dehors de la plage habituelle').waitFor();
    await page.locator('dialog.modale').getByRole('button', { name: 'Annuler' }).click();
    assert.equal((await adminGet('settings/general')).tauxAchat, 255, 'rien n’est enregistré après refus');
    await page.locator('[name="tauxAchat"]').fill('260,5');
    await page.evaluate(() => document.getElementById('toasts')?.replaceChildren());
    await page.locator('#form-taux').getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Réglages enregistrés.').waitFor();
    const r1 = await adminGet('settings/general');
    assert.equal(r1.tauxAchat, 260.5);
    assert.equal(r1.tauxVente, 380);
    assert.equal(r1.seuilAlertePub, 0.9);
    assert.equal(r1.primes.mode, 'equipe', 'le reste des réglages est gardé');
    await page.reload();
    await page.locator('#form-taux').waitFor();
    assert.equal(await page.locator('[name="tauxAchat"]').inputValue(), '260,5');
    await controlesMiseEnPage(page);
    await capture(page, 'reglages-05-taux');

    // ----- Passation -----
    await allerA(page, '#/reglages/passation', 'Passation');
    await page.locator('[name="debut"]').fill('15:00');
    await page.locator('[name="fin"]').fill('14:00');
    await page.locator('#form-passation').getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Heure invalide.').waitFor();
    await page.locator('[name="fin"]').fill('15:45');
    await page.evaluate(() => document.getElementById('toasts')?.replaceChildren());
    await page.locator('#form-passation').getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Réglages enregistrés.').waitFor();
    assert.deepEqual((await adminGet('settings/general')).passation, { debut: '15:00', fin: '15:45' });
    await capture(page, 'reglages-06-passation');

    // ----- Caisses : nouveau départ -----
    await allerA(page, '#/reglages/caisses', 'Caisses');
    await page.locator('#form-caisses').waitFor();
    await page.locator('[name="depuis"]').fill(today);
    await page.locator('[name="liquideDzd"]').fill('1000');
    await page.locator('[name="baridimobDzd"]').fill('2 000');
    await page.locator('[name="usdtCents"]').fill('12,50');
    await capture(page, 'reglages-07-caisses');
    await page.locator('#form-caisses').getByRole('button', { name: 'Valider le nouveau départ' }).click();
    await page.evaluate(() => document.getElementById('toasts')?.replaceChildren());
    await page.locator('dialog.modale').getByRole('button', { name: 'Valider le nouveau départ' }).click();
    await page.getByText('Réglages enregistrés.').waitFor();
    assert.deepEqual((await adminGet('settings/general')).caisses, { depuis: today, liquideDzd: 1000, baridimobDzd: 2000, usdtCents: 1250 });
    await page.locator('#caisses-actuel', { hasText: '12,50' }).waitFor();

    // ----- Primes -----
    await allerA(page, '#/reglages/primes', 'Primes');
    await page.locator('#form-primes').waitFor();
    await page.locator('[name="eq0prime"]').fill('');
    await page.locator('#form-primes').getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Ce champ est obligatoire.').first().waitFor();
    await page.locator('[name="eq0prime"]').fill('5000');
    await page.locator('[name="mode"]').selectOption('classique');
    await page.locator('[name="clTarif"]').fill('2000');
    await controlesMiseEnPage(page);
    await capture(page, 'reglages-08-primes');
    await page.evaluate(() => document.getElementById('toasts')?.replaceChildren());
    await page.locator('#form-primes').getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Réglages enregistrés.').waitFor();
    const r2 = await adminGet('settings/general');
    assert.equal(r2.primes.mode, 'classique');
    assert.equal(r2.primes.classique.tarifTacheDzd, 2000);
    assert.deepEqual(r2.primes.bareme.map((p) => p.min), [130, 200, 300, 400]);
    assert.deepEqual(r2.passation, { debut: '15:00', fin: '15:45' });
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('admin : membres de l’équipe, sauvegarde JSON téléchargée', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/reglages/membres');
    await seConnecter(page, 'admin@test.dz');
    await page.getByRole('heading', { level: 1, name: 'Membres de l’équipe' }).waitFor();
    await page.getByText('Aucun membre pour l’instant.').waitFor();
    await page.locator('#btn-ajouter-douaa').click();
    await page.locator('#membre-douaa').waitFor();
    await page.locator('#btn-ajouter-ryma').click();
    await page.locator('#membre-ryma').waitFor();
    assert.equal(await page.locator('#btn-ajouter-douaa').count(), 0);
    await page.locator('#membre-douaa .ligne-principal').click();
    await page.locator('dialog.modale [name="chefId"]').selectOption({ label: 'Ryma' });
    await page.locator('dialog.modale [name="objectifMensuel"]').fill('100');
    await page.locator('dialog.modale [name="salaireBaseDzd"]').fill('40000');
    await capture(page, 'reglages-09-membre-modale');
    await page.evaluate(() => document.getElementById('toasts')?.replaceChildren());
    await page.locator('dialog.modale').getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Réglages enregistrés.').waitFor();
    assert.match(await texte(page, '#membre-douaa'), /Responsable : Ryma — Objectif 100 — Salaire 40 000 DA/);
    const douaa = await adminGet('employes/douaa');
    assert.equal(douaa.chefId, 'ryma');
    assert.equal(douaa.objectifMensuel, 100);
    assert.equal((await adminGet('contratsPaie/douaa')).salaireBaseDzd, 40000);
    // salarié hors exécutants
    await page.locator('summary', { hasText: 'Ajouter un salarié' }).click();
    await page.locator('#form-salarie [name="nom"]').fill('Sarah');
    await page.locator('#form-salarie').getByRole('button', { name: 'Ajouter un salarié' }).click();
    await page.getByText('Membre ajouté.').first().waitFor();
    assert.ok((await adminList('employes')).some((e) => e.nom === 'Sarah' && e.id.startsWith('emp_')));
    await controlesMiseEnPage(page);
    await capture(page, 'reglages-10-membres');

    // ----- Sauvegarde -----
    await allerA(page, '#/reglages/sauvegarde', 'Sauvegarde');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-sauvegarde').click()]);
    assert.equal(dl.suggestedFilename(), `hichem-crm-sauvegarde-${today}.json`);
    const json = JSON.parse(await fs.readFile(await dl.path(), 'utf8'));
    assert.equal(json.format, 'hichem-crm');
    assert.equal(json.version, 1);
    assert.equal(json.collections.clients.length, 2);
    assert.equal(json.collections.employes.length, 3);
    assert.deepEqual(json.collections.imports, [], 'les imports sont exportés (aucun à ce stade)');
    await page.locator('#sauvegarde-resultat').getByText('Clients').waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'reglages-11-sauvegarde');
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('admin : importer mes anciennes données (fichiers corrompus, aperçu, import, rapport, relance, échec puis relance)', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/reglages/import');
    await seConnecter(page, 'admin@test.dz');
    await page.getByRole('heading', { level: 1, name: 'Importer mes anciennes données' }).waitFor();
    await page.locator('#import-choix').waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'reglages-12-import-choix');
    const choisir = (fichier) => page.locator('input[name="fichier"]').setInputFiles(FIX(fichier));

    // ----- fichiers corrompus : message lisible, rien d'écrit -----
    const avant = (await adminList('clients')).length;
    for (const f of ['corrompu-pas-json.json', 'corrompu-vide.json', 'corrompu-tronque.json', 'corrompu-inconnu.json', 'corrompu-sans-donnees.json']) {
      await choisir(f);
      await page.locator('#import-erreur').waitFor();
      const msg = await texte(page, '#import-erreur');
      assert.match(msg, /Ce fichier ne peut pas être importé/, f);
      assert.match(msg, /Rien n’a été importé/, f);
      assert.ok((await texte(page, '#import-erreur-texte')).length > 10, `message pour ${f}`);
      assert.doesNotMatch(msg, /undefined|null|\[object|SyntaxError|Unexpected token/, f);
      assert.equal(await page.locator('#btn-importer').count(), 0, `pas d’import possible : ${f}`);
    }
    await capture(page, 'reglages-13-import-fichier-corrompu');
    assert.equal((await adminList('clients')).length, avant, 'aucune écriture');
    // types faux : le fichier est lisible, l'aperçu signale les avertissements et écarte ce qui est illisible
    await choisir('corrompu-types-faux.json');
    await page.locator('#import-comptes').waitFor();
    assert.match(await texte(page, '#import-zone'), /Avertissements \(\d+\)/);
    await page.locator('#btn-annuler-import').click();
    await page.locator('#import-choix').waitFor();

    // ----- aperçu d'un fichier de l'ancien CRM, puis annulation -----
    const planA = preparerImport(await fs.readFile(FIX('ancien-a.json'), 'utf8'), { nomFichier: 'ancien-a.json', now, uid: UIDS.admin });
    await choisir('ancien-a.json');
    await page.locator('#import-comptes').waitFor();
    assert.match(await texte(page, '#import-format'), /^Format A/);
    for (const n of ['clients', 'operations', 'encaissements', 'employes']) {
      assert.equal(await texte(page, `#import-n-${n} dd`), String(planA.collections[n].length), `aperçu : ${n}`);
    }
    assert.equal(await page.locator('#import-ecarts').count(), planA.rapport.ecartsAnciens.length ? 1 : 0);
    assert.equal(await page.locator('#import-doublons').count(), planA.rapport.doublonsClients.length ? 1 : 0);
    assert.ok((await texte(page, '#import-reste')).includes('DA'));
    assert.equal(await page.locator('#btn-importer').count(), 1);
    // les demandes de sponsoring en ligne de l'ancien CRM n'apparaissent nulle part
    assert.doesNotMatch(await texte(page, '#import-zone'), /demande|clientRequests/i);
    await controlesMiseEnPage(page);
    await capture(page, 'reglages-14-import-apercu');
    await page.locator('#btn-annuler-import').click();
    await page.locator('#import-choix').waitFor();
    assert.equal((await adminList('clients')).length, avant, 'annuler n’écrit rien');

    // ----- import réel d'une sauvegarde de ce CRM (format N) -----
    await choisir('nouveau-n.json');
    await page.locator('#import-comptes').waitFor();
    assert.match(await texte(page, '#import-format'), /^Format N/);
    assert.equal(await texte(page, '#import-n-clients dd'), '1');
    assert.equal(await texte(page, '#import-n-operations dd'), '1');
    assert.match(await texte(page, '#import-zone'), /sauvegarde de ce CRM/);
    await page.locator('#btn-importer').click();
    await page.locator('dialog.modale .modale-texte').getByText('Importer 3 documents maintenant').waitFor();
    await capture(page, 'reglages-15-import-confirmation');
    await page.locator('dialog.modale').getByRole('button', { name: 'Importer' }).click();
    await page.locator('#import-succes').waitFor();
    assert.match(await texte(page, '#import-succes-texte'), /documents écrits/);
    const ecrits = Number((await texte(page, '#import-ecrits dd')).replace(/\D/g, ''));
    assert.ok(ecrits >= 4, `documents écrits : ${ecrits}`);
    assert.equal(await page.locator('#import-avertissement').count(), 0, 'recalcul des soldes réussi');
    const cli = await adminGet('clients/cli_0000000000000001');
    assert.equal(cli.nom, 'Fleuriste Azur');
    assert.equal(cli.soldeDzd, 20000, 'solde recalculé : 30 000 − 10 000 reçus');
    assert.ok(await adminGet('operations/ope_0000000000000001'));
    assert.ok(await adminGet('encaissements/enc_0000000000000001'));
    assert.equal(await adminGet('clients/bad id!'), null);
    await capture(page, 'reglages-16-import-succes');
    // rapport téléchargeable
    const [rapport] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-rapport').click()]);
    assert.match(rapport.suggestedFilename(), /^rapport-import-\d{4}-\d{2}-\d{2}\.txt$/);
    const txt = await fs.readFile(await rapport.path(), 'utf8');
    assert.match(txt, /Rapport d’import/);
    assert.match(txt, /nouveau-n\.json/);
    assert.match(txt, /importé, \d+ documents écrits/);
    assert.match(txt, /Clients : 1/);
    assert.match(txt, /identifiant non sûr/, 'le client à identifiant piégé est listé comme écarté');
    // relance : aucun doublon
    const nbAvant = { clients: (await adminList('clients')).length, ops: (await adminList('operations')).length, enc: (await adminList('encaissements')).length };
    await page.locator('#btn-relancer-import').click();
    await page.locator('#import-succes').waitFor();
    assert.equal((await adminList('clients')).length, nbAvant.clients);
    assert.equal((await adminList('operations')).length, nbAvant.ops);
    assert.equal((await adminList('encaissements')).length, nbAvant.enc);
    assert.equal((await adminGet('clients/cli_0000000000000001')).soldeDzd, 20000);
    const imports = await adminList('imports');
    assert.equal(imports.filter((i) => i.etat === 'termine').length, 2);

    // ----- écriture refusée au milieu de l'import : rapport d'erreurs, puis relance réussie -----
    await definirRegles('rules_version = \'2\'; service cloud.firestore { match /databases/{d}/documents { match /{col}/{id} { allow read: if true; allow write: if col != \'clients\'; } } }');
    await page.locator('#btn-importer, #lien-terminer').first().waitFor();
    await page.evaluate(() => { location.hash = '#/reglages'; });
    await allerA(page, '#/reglages/import', 'Importer mes anciennes données');
    await choisir('ancien-b.json');
    await page.locator('#import-comptes').waitFor();
    const planB = preparerImport(await fs.readFile(FIX('ancien-b.json'), 'utf8'), { nomFichier: 'ancien-b.json', now, uid: UIDS.admin });
    await page.locator('[name="remplacer"]').selectOption('non');
    await page.locator('#btn-importer').click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Importer' }).click();
    await page.locator('#import-echec').waitFor();
    assert.match(await texte(page, '#import-echec-texte'), /Vous n’avez pas le droit de faire cela\./);
    assert.match(await texte(page, '#import-echec'), /Relancer l’import est sans risque/);
    await capture(page, 'reglages-17-import-echec');
    const [rErr] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-rapport').click()]);
    const txtErr = await fs.readFile(await rErr.path(), 'utf8');
    assert.match(txtErr, /arrêté : Vous n’avez pas le droit/);
    assert.match(txtErr, /ancien-b\.json/);
    assert.ok((await adminList('imports')).some((i) => i.etat === 'erreur'), 'la trace d’import est marquée en erreur');
    assert.equal((await adminList('clients')).length, nbAvant.clients, 'aucun client écrit');
    // les règles reviennent : relancer l'import
    await definirRegles(null);
    await page.locator('#btn-relancer-import').click();
    await page.locator('#import-succes').waitFor();
    for (const c of planB.collections.clients) assert.ok(await adminGet(`clients/${c.id}`), `client ${c.id} importé`);
    assert.equal((await adminList('clients')).length, nbAvant.clients + planB.collections.clients.length);
    assert.equal((await adminGet('settings/general')).caisses.depuis, today, 'les caisses n’ont pas été remplacées (réponse « non »)');

    // ----- import delta : une ligne liée à un client supprimé n'est pas importée, et l'écran dit laquelle -----
    const disparu = planB.collections.clients[0];
    await adminDelete(`clients/${disparu.id}`);
    const delta = JSON.parse(await fs.readFile(FIX('ancien-b.json'), 'utf8'));
    const lignes = (delta.data ?? delta).payments;
    const efface = planB.collections.encaissements.find((e) => e.clientId !== disparu.id && !e.operationId);
    const retire = lignes.findIndex((p) => `enc_${p.id}` === efface.id || p.id === efface.id);
    assert.ok(retire >= 0, 'paiement du fichier à effacer');
    lignes.splice(retire, 1);
    lignes.push({ id: 'pay_delta_test', clientId: disparu.id, clientName: disparu.nom, amount: 4321, method: 'Cash', date: today, createdAt: now });
    await page.evaluate(() => { location.hash = '#/reglages'; });
    await allerA(page, '#/reglages/import', 'Importer mes anciennes données');
    await page.locator('input[name="fichier"]').setInputFiles({ name: 'delta.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(delta)) });
    await page.locator('#import-comptes').waitFor();
    await page.locator('#btn-importer').click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Importer' }).click();
    await page.locator('#import-non-importes').waitFor();
    const liste = norm(await texte(page, '#import-non-importes'));
    assert.ok(liste.includes(norm(disparu.nom)) && /4 321/.test(liste), `ligne non importée lisible : ${liste}`);
    const [rDelta] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-rapport').click()]);
    assert.match(norm(await fs.readFile(await rDelta.path(), 'utf8')), /Non importés, à vérifier à la main \(\d+\)/);
    assert.equal(await adminGet('encaissements/pay_delta_test'), null);
    // le paiement retiré du fichier est listé, puis supprimé à la demande
    await page.locator('#btn-supprimer-restes').click();
    await page.locator('dialog.modale').getByRole('button', { name: /Supprimer ces lignes/ }).click();
    await page.locator('#import-restes-fait').waitFor();
    assert.equal(await adminGet(`encaissements/${efface.id}`), null);
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);

    // ----- arabe -----
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.getByRole('heading', { level: 1, name: 'استيراد بياناتي القديمة' }).waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'reglages-18-import-arabe');
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'ltr');
    for (let i = 0; i < 50 && (await adminGet(`users/${UIDS.admin}`)).langue !== 'fr'; i += 1) await new Promise((r) => setTimeout(r, 100));
    await contexte.close();
  });

  it('compte équipe : réglages réduits à son compte, sous-écrans admin refusés', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/reglages');
    await seConnecter(page, 'douaa@test.dz');
    await page.getByRole('heading', { level: 1, name: 'Réglages' }).waitFor();
    await page.locator('#reglages-compte').waitFor();
    assert.equal(await page.locator('[id^="reglages-lien-"]').count(), 0);
    assert.match(await texte(page, '#compte-role'), /^Rôle Équipe$/);
    await controlesMiseEnPage(page);
    await capture(page, 'reglages-19-equipe');
    for (const sous of ['taux', 'passation', 'caisses', 'primes', 'utilisateurs', 'membres', 'sauvegarde', 'import', 'controle']) {
      await page.evaluate((s) => { location.hash = `#/reglages/${s}`; }, sous);
      await page.getByText('Réservé au responsable').waitFor();
      assert.equal(await page.locator('#import-zone, #form-taux, #form-utilisateur, #btn-sauvegarde, #btn-reparer').count(), 0, `${sous} : rien d’affiché`);
      await page.evaluate(() => { location.hash = '#/reglages'; });
      await page.locator('#reglages-compte').waitFor();
    }
    await page.evaluate(() => { location.hash = '#/reglages/import'; });
    await page.getByText('Réservé au responsable').waitFor();
    await capture(page, 'reglages-20-import-refuse');
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('admin : utilisateurs et rôles (création de compte liée à un membre, doublon, désactivation)', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/reglages/utilisateurs');
    await seConnecter(page, 'admin@test.dz');
    await page.getByRole('heading', { level: 1, name: 'Utilisateurs et rôles' }).waitFor();
    await page.locator(`#user-${UIDS.admin}`).waitFor();
    assert.match(await texte(page, `#user-${UIDS.admin}`), /Hichem \(vous\)/);
    assert.match(await texte(page, `#user-${UIDS.douaa}`), /Douaa.*Membre : Douaa/);
    await capture(page, 'reglages-21-utilisateurs');
    await page.locator('summary', { hasText: 'Créer un compte' }).click();
    const f = page.locator('#form-utilisateur');
    await f.getByRole('button', { name: 'Créer le compte' }).click();
    await page.getByText('Ce champ est obligatoire.').first().waitFor();
    // mot de passe trop court
    await f.locator('[name="nom"]').fill('Ryma');
    await f.locator('[name="email"]').fill('ryma@test.dz');
    await f.locator('[name="motDePasse"]').fill('abc');
    await f.locator('[name="role"]').selectOption('equipe');
    await f.locator('[name="membre"]').selectOption('ryma');
    await f.getByRole('button', { name: 'Créer le compte' }).click();
    await f.locator('.champ[data-champ="motDePasse"] .champ-erreur').waitFor({ state: 'visible' });
    await f.locator('[name="motDePasse"]').fill('motdepasse-test-1');
    await capture(page, 'reglages-22-utilisateur-formulaire');
    await f.getByRole('button', { name: 'Créer le compte' }).click();
    await page.getByText('Compte créé pour Ryma.').waitFor();
    // la session de l'admin est intacte
    await page.locator('#btn-deconnexion').waitFor();
    assert.match(await texte(page, '.barre-utilisateur'), /Hichem/);
    const users = await adminList('users');
    const ryma = users.find((u) => u.email === 'ryma@test.dz');
    assert.ok(ryma);
    assert.equal(ryma.role, 'equipe');
    assert.equal(ryma.membre, 'ryma');
    assert.equal(ryma.actif, true);
    assert.equal(ryma.createdBy, UIDS.admin);
    await page.locator(`#user-${ryma.id}`).waitFor();
    // e-mail déjà utilisé
    await page.locator('summary', { hasText: 'Créer un compte' }).click();
    await f.locator('[name="nom"]').fill('Autre');
    await f.locator('[name="email"]').fill('ryma@test.dz');
    await f.locator('[name="motDePasse"]').fill('motdepasse-test-2');
    await f.locator('[name="role"]').selectOption('admin');
    await f.getByRole('button', { name: 'Créer le compte' }).click();
    await f.getByText('Cet e-mail a déjà un compte', { exact: false }).waitFor();
    assert.equal((await adminList('users')).length, 3);
    // son propre compte : ni rôle ni état modifiables
    await page.locator(`#user-${UIDS.admin} .ligne-principal`).click();
    const modale = page.locator('dialog.modale');
    await modale.getByText('vous ne pouvez changer ni votre rôle').waitFor();
    assert.equal(await modale.locator('[name="role"], [name="actif"]').count(), 0);
    await modale.getByRole('button', { name: 'Annuler' }).click();
    // désactiver Douaa
    await page.locator(`#user-${UIDS.douaa} .ligne-principal`).click();
    await modale.locator('[name="actif"]').selectOption('non');
    await capture(page, 'reglages-23-utilisateur-modifier');
    await page.evaluate(() => document.getElementById('toasts')?.replaceChildren());
    await modale.getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Réglages enregistrés.').waitFor();
    assert.equal((await adminGet(`users/${UIDS.douaa}`)).actif, false);
    await page.locator(`#user-${UIDS.douaa} .badge`, { hasText: 'Désactivé' }).waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'reglages-24-utilisateurs');
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();

    // le nouveau compte se connecte ; le compte désactivé est refusé
    const n = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await n.aller('#/aujourdhui');
    await seConnecter(n.page, 'ryma@test.dz');
    await n.page.locator('#chiffre-encaisse').waitFor();
    assert.match(await texte(n.page, '.barre-utilisateur'), /Ryma/);
    await n.page.evaluate(() => { location.hash = '#/reglages'; });
    await n.page.locator('#reglages-compte').waitFor();
    assert.match(await texte(n.page, '#compte-membre'), /Ryma/);
    await seDeconnecter(n.page);
    await seConnecter(n.page, 'douaa@test.dz');
    await n.page.getByText('Ce compte est désactivé.').waitFor();
    assert.deepEqual(n.erreurs, [], `erreurs JavaScript : ${n.erreurs.join(' | ')}`);
    await n.contexte.close();
  });
});
