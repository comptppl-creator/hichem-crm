// =============================================================================
// tests/e2e/ui-fiche-sections.test.mjs — Lot 16 (fiche client en sections, 3 chiffres serveur, chiffres dans la liste
// Clients) et lot 22 (carte résultat : état de fin, chiffres, bandeau, carte entière cliquable, 390 px, arabe).
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-fiche-sections.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage, allerA,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

let S;
let urlBase;
const lectures = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__hichemLectures?.parCollection ?? {})));
const cartes = (page, id) => page.locator(`#${id}-liste .carte-res`).count();
/** Clic réel au centre d'une zone de la carte (pas sur le titre) : prouve que toute la carte est cliquable. */
async function cliquerZone(page, loc) {
  await loc.evaluate((n) => n.scrollIntoView({ block: 'center' }));
  const b = await loc.boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

async function semer() {
  S = await semerBase();
  const { now, today, meta, uids } = S;
  const client = (id, nom, soldeDzd = 0) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '', telKey: '', instagram: '', notes: '',
    studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd, detteDepuis: soldeDzd > 0 ? today : null,
    creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
  await client('cli_s', 'Sara Boutique', 12000);
  await client('cli_v', 'Vide Client');
  const op = (id, o) => adminSet(`operations/${id}`, {
    clientId: 'cli_s', clientNom: 'Sara Boutique', offreId: null, libelle: 'Pack', plateforme: 'meta', comptePubId: null,
    prixDzd: 10000, budgetUsdCents: 2000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now, statut: 'lance',
    executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now, jourExecution: today, verifiePar: null,
    verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin, ...o,
  });
  // Réalisés (comptent dans « Dépensé ») : 8 × 10 000 (lancés) + 1 terminé 5 000 = 85 000 ; problème et en attente exclus.
  await op('ope_auj', { libelle: 'Fin aujourd’hui', jourExecution: ajouterJours(today, -6), date: ajouterJours(today, -6), createdAt: now - 1000 });
  await op('ope_retard', { libelle: 'Finie à clôturer', statut: 'verifie', verifiePar: 'dirigeant', dureeJours: 3,
    jourExecution: ajouterJours(today, -6), date: ajouterJours(today, -6), createdAt: now - 2000 });
  await op('ope_term', { libelle: 'Terminé', statut: 'termine', prixDzd: 5000, jourExecution: ajouterJours(today, -20), date: ajouterJours(today, -20), createdAt: now - 3000 });
  await op('ope_pb', { libelle: 'En problème', statut: 'probleme', erreur: { motif: 'Compte bloqué', le: now, parUid: uids.admin }, nbErreurs: 1, createdAt: now - 500 });
  await op('ope_att', { libelle: 'À lancer', statut: 'en_attente', dateExecution: null, jourExecution: null, createdAt: now });
  for (let i = 1; i <= 6; i += 1) await op(`ope_n${i}`, { libelle: `Pack ${i}`, createdAt: now - 10_000 - i });
  const enc = (id, date, montantDzd) => adminSet(`encaissements/${id}`, {
    clientId: 'cli_s', caisse: 'liquide', montantDzd, montantUsdCents: 0, date, note: '', source: 'app', ...meta,
  });
  await enc('enc_1', today, 30000);
  await enc('enc_2', ajouterJours(today, -100), 43000);
  const recl = (id, statut, date) => adminSet(`reclamations/${id}`, {
    clientId: 'cli_s', date, operationId: null, executePar: null, motif: `Réclamation ${id}`, statut, resolution: '',
    resolueLe: null, resolueParUid: null, ...meta,
  });
  await recl('rcl_o', 'ouverte', today);
  await recl('rcl_r', 'resolue', ajouterJours(today, -2));
}

describe('Fiche client en sections et carte résultat (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('liste Clients : dépensé, sponsors, réclamations sur chaque ligne (compteurs serveur)', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients', titre: 'Clients' });
    const stats = page.locator('#client-cli_s .ligne-stats');
    await stats.getByText(/11 sponsor/).waitFor();
    const txt = (await stats.textContent()).replace(/[\s\u00A0\u2066\u2069]/g, '');
    assert.match(txt, /Dépensé85000DA/);
    assert.match(txt, /2réclamation/);
    await page.locator('#client-cli_v .ligne-stats').getByText(/0 sponsor/).waitFor();
    const l = await lectures(page);
    assert.equal(l.operations ?? 0, 0, 'aucune opération téléchargée pour ces chiffres');
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('fiche : 3 chiffres, onglets lus à la 1re ouverture, cartes résultat, filtres, détail', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients/cli_s', titre: 'Fiche client' });
    await page.locator('#fiche-total .chiffre-valeur').getByText(/85/).waitFor();
    const net = (s) => s.replace(/[\s\u00A0\u2066\u2069]/g, '');
    assert.equal(net(await page.locator('#fiche-total .chiffre-valeur').textContent()), '85000DA');
    assert.equal(await page.locator('#fiche-nb-sponsors .chiffre-valeur').textContent(), '11');
    assert.equal(await page.locator('#fiche-nb-recl .chiffre-valeur').textContent(), '2');
    assert.equal(await page.locator('#onglet-resume').getAttribute('aria-selected'), 'true');
    await page.locator('#histo-fiche-liste .liste-item').first().waitFor();
    let l = await lectures(page);
    assert.equal(l.reclamations ?? 0, 0, 'réclamations pas lues avant leur onglet');

    // -- Sponsors : 5 cartes par page, état de fin, bandeau, pages numérotées ---------------------------------------------
    await page.locator('#onglet-sponsors').click();
    await page.locator('#fsp-liste .carte-res').first().waitFor();
    assert.equal(await cartes(page, 'fsp'), 5);
    assert.equal(await page.locator('#section-resume').isHidden(), true);
    // 11 sponsors : pages de 5, 5, 1 ; on ouvre la page où se trouve chaque carte contrôlée
    await allerA(page, 'fsp', '#fsp-ope_auj');
    await page.locator('#fsp-ope_auj .carte-res-etat').getByText("Se termine aujourd'hui").waitFor();
    await allerA(page, 'fsp', '#fsp-ope_retard');
    assert.match(await page.locator('#fsp-ope_retard .carte-res-etat').textContent(), /En retard de 4 j/);
    assert.match(await page.locator('#fsp-ope_retard .carte-res-bandeau').textContent(), /à clôturer/);
    await allerA(page, 'fsp', '#fsp-ope_pb');
    assert.match(await page.locator('#fsp-ope_pb .carte-res-bandeau').textContent(), /Compte bloqué/);
    await allerA(page, 'fsp', '#fsp-ope_att');
    assert.match(await page.locator('#fsp-ope_att .carte-res-etat').textContent(), /À lancer/);
    await allerA(page, 'fsp', '#fsp-ope_auj');
    assert.equal(await page.locator('#fsp-ope_auj .carte-res-chiffre').count(), 3);
    await controlesMiseEnPage(page);
    // filtre statut
    await page.locator('#fsp-statut').selectOption('probleme');
    await page.waitForFunction(() => document.querySelectorAll('#fsp-liste .carte-res').length === 1);
    assert.equal(await page.locator('#fsp-ope_pb').count(), 1);
    await page.locator('#fsp-statut').selectOption('');
    await page.waitForFunction(() => document.querySelectorAll('#fsp-liste .carte-res').length === 5, null, { timeout: 10_000 });
    await allerA(page, 'fsp', '#fsp-ope_pb');
    // toute la carte est cliquable : un clic sur le chiffre ouvre le détail
    await cliquerZone(page, page.locator('#fsp-ope_pb .carte-res-chiffre').first());
    const dlg = page.locator('dialog.modale');
    await dlg.waitFor();
    assert.match(await dlg.textContent(), /Dernier jour/);
    await dlg.getByRole('button', { name: 'Fermer' }).click();
    // menu ⋮ (admin : Gérer)
    await page.locator('#fsp-ope_pb .carte-res-menu').click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Gérer' }).waitFor();
    await page.locator('dialog.modale').getByRole('button', { name: 'Annuler' }).click();
    // clavier : le lien de la carte prend le focus, Entrée ouvre le détail
    await page.locator('#fsp-ope_pb .carte-res-lien').focus();
    await page.keyboard.press('Enter');
    await page.locator('dialog.modale').waitFor();
    await page.keyboard.press('Escape');

    // -- Paiements : total du serveur sur la période ---------------------------------------------------
    await page.locator('#onglet-paiements').click();
    await page.locator('#fpa-total .chiffre-valeur').getByText(/73/).waitFor();
    await page.waitForFunction(() => document.querySelectorAll('#fpa-liste .liste-item').length === 2);
    await page.locator('#fpa-periode-30j').click();
    await page.locator('#fpa-total .chiffre-valeur').getByText(/30/).waitFor();
    await page.waitForFunction(() => document.querySelectorAll('#fpa-liste .liste-item').length === 1);

    // -- Réclamations : lues maintenant, filtre statut --------------------------------------------------
    await page.locator('#onglet-reclamations').click();
    await page.locator('#frc-rcl_o').waitFor();
    l = await lectures(page);
    assert.ok((l.reclamations ?? 0) >= 2, 'réclamations lues à l’ouverture de l’onglet');
    await page.locator('#frc-statut').selectOption('resolue');
    await page.locator('#frc-rcl_o').waitFor({ state: 'detached' });
    await page.locator('#frc-rcl_r').waitFor();
    assert.equal(await page.locator('#frc-rcl_o').count(), 0);
    await controlesMiseEnPage(page);

    // -- Arabe (RTL) : mêmes cartes, pas de défilement horizontal --------------------------------------
    await page.locator('#onglet-sponsors').click();
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.locator('#onglet-sponsors').click();
    await page.locator('#fsp-liste .carte-res').first().waitFor();
    await allerA(page, 'fsp', '#fsp-ope_att');
    await page.locator('#fsp-ope_att .carte-res-etat').getByText('للإطلاق').waitFor();
    await controlesMiseEnPage(page);
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir !== 'rtl');
    // Le retour au français est enregistré sur le profil en tâche de fond : on l'attend, sinon le test suivant
    // (même compte) pourrait s'ouvrir en arabe.
    for (let i = 0; i < 50; i += 1) {
      const u = (await adminList('users')).find((x) => x.email === 'admin@test.dz');
      if (u?.langue === 'fr') break;
      await new Promise((r) => setTimeout(r, 200));
    }
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('Historique des sponsors : cartes résultat, bandeau dette, clic → fiche', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients?vue=historique', titre: 'Historique des sponsors' });
    await page.locator('#histo-liste .carte-res').first().waitFor();
    await page.locator('#histo-periode-tout').click();
    await page.locator('#histo-nombre').getByText('11').waitFor();
    await page.locator('#histo-liste .carte-res').nth(4).waitFor();
    assert.equal(await cartes(page, 'histo'), 5);
    await allerA(page, 'histo', '#histo-ope_auj'); // 11 sponsorings : pages de 5, 5, 1
    await page.locator('#histo-ope_auj').waitFor();
    assert.match(await page.locator('#histo-ope_auj .carte-res-bandeau').textContent(), /Dette\s\u2066?12\s?000/);
    assert.match(await page.locator('#histo-ope_auj .carte-res-etat').textContent(), /aujourd/);
    await controlesMiseEnPage(page);
    await cliquerZone(page, page.locator('#histo-ope_auj .carte-res-bandeau'));
    await page.waitForURL(/#\/clients\/cli_s/);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
