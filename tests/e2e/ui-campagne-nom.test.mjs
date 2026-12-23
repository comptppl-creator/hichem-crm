// =============================================================================
// tests/e2e/ui-campagne-nom.test.mjs — D44 : « Nom de la campagne » + colonne « Compte pub » (navigateur + émulateurs).
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-campagne-nom.test.mjs"
// Noms de test inventés ; aucun montant réel.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

let S;
let urlBase;
const J = (n) => ajouterJours(S.today, n);
/** Après « Enregistrer » : confirme l'avertissement éventuel (doublon…) puis attend l'écran d'arrivée. */
async function terminer(page, titre) {
  const quand = page.getByRole('button', { name: 'Enregistrer quand même' });
  const h = page.getByRole('heading', { level: 1, name: titre });
  await Promise.race([quand.waitFor({ timeout: 15_000 }), h.waitFor({ timeout: 15_000 })]).catch(() => null);
  if (await quand.isVisible().catch(() => false)) await quand.click();
  await h.waitFor();
}
const dlg = (page) => page.locator('dialog.modale').last();

async function semer() {
  S = await semerBase();
  const { meta, uids, now, today } = S;
  const client = (id, nom) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '0555 12 34 56', telKey: '555123456', instagram: '', notes: '',
    studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null,
    creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
  await client('cli_a', '3amo Lahcen');
  await client('cli_b', 'Client Beta');
  await adminSet('comptesPub/pub_a', { nom: 'Compte Alpha', plateforme: 'meta', idExterne: 'act_111', seuilUsdCents: 50000, soldeDuUsdCents: 0, soldeMisAJourLe: now, actif: true, ...meta });
  const op = (id, clientId, clientNom, o = {}) => adminSet(`operations/${id}`, {
    clientId, clientNom, offreId: null, libelle: 'Pack', plateforme: 'meta', comptePubId: null,
    prixDzd: 10000, budgetUsdCents: 10000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now - 3_600_000, statut: 'lance',
    executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now - 3_600_000, jourExecution: today, verifiePar: null,
    verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now - 3_600_000, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin, ...o,
  });
  await op('ope_1', 'cli_a', '3amo Lahcen', { comptePubId: 'pub_a', campagne: 'Plastique été', createdAt: now });
  await op('ope_2', 'cli_a', '3amo Lahcen', { statut: 'termine', verifiePar: 'ryma', verifieParUid: uids.admin, verifieLe: now - 1000, termineLe: now - 500, createdAt: now - 1000 });
  await op('ope_3', 'cli_b', 'Client Beta', { comptePubId: 'pub_zz', createdAt: now - 2000 });
  const so = (id, clientId, clientNom, o = {}) => adminSet(`sponsorsOuverts/${id}`, {
    clientId, clientNom, plateforme: 'meta', comptePubId: 'pub_a', executePar: 'douaa', enregistrePar: uids.admin,
    debut: J(-20), fin: null, statut: 'actif',
    paliers: [{ du: J(-20), budgetUsdCents: 500, tauxVente: 360, parUid: uids.admin, le: now - 20 * 86_400_000 }],
    tauxAchat: 255, note: '', arreteLe: null, arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null,
    clotureLe: null, clotureParUid: null, ...meta, ...o,
  });
  await so('so_vivant00000001', 'cli_a', '3amo Lahcen', { debut: J(0), paliers: [{ du: J(0), budgetUsdCents: 500, tauxVente: 360, parUid: uids.admin, le: now }], campagne: 'Chaussures' });
  await so('so_clos000000001', 'cli_b', 'Client Beta', {
    statut: 'cloture', fin: J(-12), arreteLe: now - 11 * 86_400_000, arreteJour: J(-11), arreteParUid: uids.admin,
    recap: { du: J(-20), au: J(-12), nbJours: 0, nbEstimes: 0, totalUsdCents: 0, totalDzd: 0, jourRecap: J(-12) }, clotureLe: now - 3 * 86_400_000, clotureParUid: uids.admin,
    comptePubId: null, campagne: 'Vieille campagne',
  });
}

describe('Nom de la campagne + Compte pub (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('Historique : « Compte pub » (nom / Organique / Inconnu) + campagne ; la recherche « 3amo plastique » trouve le sponsor', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients', titre: 'Clients' });
    await page.locator('#btn-historique').click();
    await page.getByRole('heading', { level: 1, name: 'Historique des sponsors' }).waitFor();
    await page.locator('#histo-nombre').getByText('3', { exact: true }).waitFor();
    const carte = (id) => page.locator(`#histo-${id}`);
    await carte('ope_1').getByText('Compte pub : Compte Alpha').waitFor();
    await carte('ope_1').getByText('Campagne : Plastique été').waitFor();
    await carte('ope_2').getByText('Compte pub : Organique').waitFor();
    assert.equal(await carte('ope_2').getByText(/^Campagne :/).count(), 0, 'pas de campagne : aucune ligne vide');
    await carte('ope_3').getByText('Compte pub : Inconnu').waitFor();
    await controlesMiseEnPage(page);
    // recherche : client + campagne
    await page.locator('#histo-recherche').fill('3amo plastique');
    await page.locator('#histo-nombre').getByText('1', { exact: true }).waitFor();
    assert.equal(await page.locator('#histo-liste .liste-item').count(), 1);
    await carte('ope_1').waitFor();
    await page.locator('#histo-recherche').fill('PLASTIQUE ete');
    await page.locator('#histo-nombre').getByText('1', { exact: true }).waitFor();
    await page.locator('#histo-recherche').fill('3amo');
    await page.locator('#histo-nombre').getByText('2', { exact: true }).waitFor();
    await page.locator('#histo-recherche').fill('zzz');
    await page.getByText('Aucun sponsor pour ces filtres').waitFor();
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('fiche client : détail du sponsor (type Fermé en badge), modifier le nom de la campagne même terminé (équipe), rien d\'autre ne bouge', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_a', titre: 'Fiche client' });
    // les sponsors se lisent dans l'onglet « Sponsors » (liste à curseur)
    await page.locator('#onglet-sponsors').click();
    await page.locator('#fsp-ope_1').waitFor();
    await page.locator('#fsp-ope_1').getByText('Compte pub : Compte Alpha').waitFor();
    await page.locator('#fsp-ope_1').getByText('Campagne : Plastique été').waitFor();
    await page.locator('#fsp-ope_2').getByText('Compte pub : Organique').waitFor();
    assert.equal(await page.locator('#fsp-ope_1').getByText(/^(Ouvert|Fermé)/).count(), 0, 'le type n\'est plus dans la liste');
    // détail d'un sponsor TERMINÉ : type Fermé, compte, campagne vide ; l'équipe modifie
    await page.locator('#fsp-ope_2 .carte-res-lien').click();
    await dlg(page).getByText('Fermé (date fixe)').waitFor();
    await dlg(page).getByText('Organique').waitFor();
    await dlg(page).locator('#btn-nom-campagne').click();
    await dlg(page).locator('input[name="campagne"]').fill('  Soldes   hiver ');
    await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
    await page.locator('#fsp-ope_2').getByText('Campagne : Soldes hiver').waitFor();
    const avant = await adminGet('operations/ope_2');
    assert.equal(avant.campagne, 'Soldes hiver', 'trim + espaces réduits');
    assert.equal(avant.statut, 'termine', 'ne rouvre rien');
    assert.equal(avant.prixDzd, 10000, 'aucun montant touché');
    assert.equal((await adminGet('clients/cli_a')).soldeDzd, 0, 'aucune dette touchée');
    // effacer
    await page.locator('#fsp-ope_2 .carte-res-lien').click();
    await dlg(page).locator('#btn-nom-campagne').click();
    await dlg(page).locator('input[name="campagne"]').fill('');
    await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
    await page.locator('#fsp-ope_2').waitFor();
    await page.waitForFunction(() => !document.querySelector('#fsp-ope_2')?.textContent.includes('Campagne :'));
    assert.equal((await adminGet('operations/ope_2')).campagne, '');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('sponsors ouverts : carte « Compte pub » + campagne (fiche, liste Ouverts), écran du sponsor clôturé modifiable sans rien rouvrir', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients?filtre=ouverts', titre: 'Clients' });
    const carte = page.locator('#ouvert-so_vivant00000001');
    await carte.waitFor();
    await carte.getByText('Compte pub : Compte Alpha').waitFor();
    await carte.getByText('Campagne : Chaussures').waitFor();
    assert.equal(await carte.getByText(/^Ouvert$/).count(), 0, 'le type Ouvert n\'est plus une colonne de la liste');
    await controlesMiseEnPage(page);
    // la recherche de la liste Ouverts trouve aussi la campagne
    await page.locator('#recherche-client').fill('3amo chaussures');
    await carte.waitFor();
    await page.locator('#recherche-client').fill('3amo plastique');
    await carte.waitFor({ state: 'detached' });
    // fiche client : même carte
    await page.evaluate(() => { location.hash = '#/clients/cli_a'; });
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();
    await page.locator('#so-so_vivant00000001').getByText('Compte pub : Compte Alpha').waitFor();
    // écran du sponsor CLÔTURÉ : badge Ouvert en détail, compte « Organique », modification de la campagne
    await page.evaluate(() => { location.hash = '#/sponsor-ouvert/so_clos000000001'; });
    await page.getByRole('heading', { level: 1, name: 'Sponsor ouvert' }).waitFor();
    await page.locator('#so-pastilles').getByText('Ouvert', { exact: true }).waitFor();
    await page.locator('#so-compte-pub').getByText('Organique').waitFor();
    await page.locator('#so-campagne-nom').getByText('Vieille campagne').waitFor();
    await controlesMiseEnPage(page);
    await page.locator('#btn-so-campagne').click();
    await dlg(page).locator('input[name="campagne"]').fill('Campagne rebaptisée');
    await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
    await page.locator('#so-campagne-nom').getByText('Campagne rebaptisée').waitFor();
    const apres = await adminGet('sponsorsOuverts/so_clos000000001');
    assert.equal(apres.campagne, 'Campagne rebaptisée');
    assert.equal(apres.statut, 'cloture', 'ne rouvre rien');
    assert.equal(apres.recap.totalDzd, 0);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('créer : le champ « Nom de la campagne » est facultatif (sponsoring à date fixe et sponsor ouvert), 120 caractères au plus', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/nouveau-sponsoring', titre: 'Nouveau sponsoring' });
    const f = page.locator('#form-sponsoring');
    await f.waitFor();
    const remplir = async (campagne) => {
      await f.locator('[data-champ="client"] [role="combobox"]').fill('3amo');
      await f.getByRole('option', { name: '3amo Lahcen', exact: true }).click();
      await f.locator('select[name="offre"]').selectOption('perso');
      await f.locator('input[name="libelle"]').fill('Pack test');
      await f.locator('input[name="prix"]').fill('30000');
      await f.locator('input[name="budget"]').fill('100');
      await f.locator('input[name="duree"]').fill('7');
      await f.locator('label.choix', { hasText: 'Douaa' }).click();
      if (campagne !== null) await f.locator('#champ-campagne-nom').fill(campagne);
    };
    await controlesMiseEnPage(page);
    // 1. SANS campagne : enregistré, aucun champ vide écrit
    await remplir(null);
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await terminer(page, 'Fiche client');
    const sans = (await adminList('operations')).find((o) => o.libelle === 'Pack test');
    assert.ok(sans, 'sponsoring créé sans campagne');
    assert.equal('campagne' in sans, false);
    // 2. AVEC campagne
    await page.evaluate(() => { location.hash = '#/nouveau-sponsoring'; });
    await page.locator('#form-sponsoring').waitFor();
    await remplir('  Plastique printemps ');
    assert.equal(await f.locator('#champ-campagne-nom').getAttribute('maxlength'), '120');
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await terminer(page, 'Fiche client');
    const avec = (await adminList('operations')).filter((o) => o.libelle === 'Pack test' && o.campagne);
    assert.equal(avec.length, 1);
    assert.equal(avec[0].campagne, 'Plastique printemps');
    // 3. Sponsor ouvert avec campagne
    await page.evaluate(() => { location.hash = '#/nouveau-sponsoring'; });
    await page.locator('#btn-type-ouvert').click();
    const o = page.locator('#form-sponsor-ouvert');
    await o.waitFor();
    await o.locator('[data-champ="client"] [role="combobox"]').fill('beta');
    await o.getByRole('option', { name: 'Client Beta', exact: true }).click();
    await o.locator('input[name="debut"]').fill(S.today);
    await o.locator('input[name="budget"]').fill('10');
    await o.locator('label.choix', { hasText: 'Douaa' }).click();
    await o.locator('#champ-campagne-nom').fill('Sacs ouverts');
    await o.getByRole('button', { name: 'Démarrer le sponsor ouvert' }).click();
    await terminer(page, 'Sponsor ouvert');
    await page.locator('#so-campagne-nom').getByText('Sacs ouverts').waitFor();
    assert.equal((await adminList('sponsorsOuverts')).filter((x) => x.campagne === 'Sacs ouverts').length, 1);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('arabe 390 px : libellés traduits, aucune clé visible', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients', titre: 'Clients' });
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.lang === 'ar');
    await page.evaluate(() => { location.hash = '#/sponsor-ouvert/so_clos000000001'; });
    await page.locator('#so-identite').waitFor();
    const texte = await page.locator('#so-identite').innerText();
    assert.match(texte, /اسم الحملة/);
    assert.doesNotMatch(texte, /cnom\./);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
