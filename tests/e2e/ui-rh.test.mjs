// =============================================================================
// tests/e2e/ui-rh.test.mjs — Équipe › RH (Playwright + émulateurs). Données FICTIVES.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-rh.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage, texte, capture,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';
import { joursOuvres } from '../../src/core/rh.js';

let S;
let urlBase;

async function semer() {
  S = await semerBase();
  const { today, meta } = S;
  for (let i = 1; i <= 9; i += 1) {
    await adminSet(`employes/e${i}`, { nom: `Salarié ${String(i).padStart(2, '0')}`, actif: true, chefId: null, objectifMensuel: 0, sansPrime: false, source: 'app', ...meta });
  }
  await adminSet('employes/ancien', { nom: 'Ancien Salarié', actif: false, chefId: null, objectifMensuel: 0, sansPrime: false, source: 'app', ...meta });
  const dos = (id, o) => adminSet(`dossiersRh/${id}`, { poste: '', contrat: '', telephone: '', urgence: '', notes: '', dateEmbauche: null, finContrat: null, finEssai: null, droitAnnuel: null, source: 'app', ...meta, ...o });
  await dos('e1', { contrat: 'CDD', finContrat: ajouterJours(today, 10) });
  await dos('e2', { contrat: 'Essai', finEssai: ajouterJours(today, 5) });
  await dos('e3', { contrat: 'CDI', droitAnnuel: 2 });
  await dos('e4', { contrat: 'CDI' });
  const an = Number(today.slice(0, 4));
  for (const [jour, justifiee, motif] of [[`${an}-02-03`, true, 'Médecin'], [`${an}-04-07`, false, ''], [`${an - 1}-06-09`, false, '']]) {
    await adminSet(`absences/e4_${jour}`, { employeId: 'e4', date: jour, justifiee, motif, source: 'app', ...meta });
  }
}

describe('Équipe › RH (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  const ouvrir = (email = 'admin@test.dz', hash = '#/equipe/rh', titre = 'RH') => ouvrirEcran(navigateur, urlBase, { email, hash, titre });

  it('liste : 5 par page (téléphone), pages numérotées, alertes, filtres', async () => {
    const { page, contexte, erreurs } = await ouvrir();
    await page.locator('#rh-n-actifs').waitFor();
    assert.equal(await texte(page, '#rh-n-actifs .chiffre-valeur'), '9');
    assert.equal(await texte(page, '#rh-n-alertes .chiffre-valeur'), '2');
    assert.equal(await page.locator('#rh-liste-liste .liste-item').count(), 5, '5 salariés dessinés');
    await page.locator('#rh-liste-page-2').click();
    assert.equal(await page.locator('#rh-liste-liste .liste-item').count(), 4, 'les 4 restants (l\'archivé est masqué)');
    assert.equal(await page.locator('#rh-liste-suiv').isDisabled(), true);
    // filtres
    await page.getByLabel('Chercher un salarié').fill('salarié 03');
    await page.getByText('1 salarié(s) trouvé(s)').waitFor();
    await page.getByLabel('Chercher un salarié').fill('');
    await page.getByLabel('Contrat').selectOption('CDI');
    await page.getByText('2 salarié(s) trouvé(s)').waitFor();
    await page.getByLabel('Contrat').selectOption('');
    await page.locator('#rh-carte-liste').getByLabel('Alertes').selectOption('avec');
    await page.getByText('2 salarié(s) trouvé(s)').waitFor();
    await page.locator('#rh-carte-liste').getByLabel('Alertes').selectOption('');
    await page.getByLabel('Statut').selectOption('archive');
    await page.getByText('1 salarié(s) trouvé(s)').waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'rh-liste');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('fiche : dossier enregistré, congé avec solde insuffisant (avertissement), annulation', async () => {
    const { page, contexte, erreurs } = await ouvrir('admin@test.dz', '#/equipe/rh?emp=e3', 'Fiche RH');
    await page.locator('#rh-solde').waitFor();
    assert.match(await texte(page, '#rh-solde .chiffre-valeur'), /^2\s?j$/);
    await page.getByLabel('Poste').fill('Media buyer');
    await page.getByLabel('Téléphone').fill('0550000000');
    await page.getByLabel('Date d’embauche').fill('2025-02-03');
    await page.getByLabel('Fin de contrat').fill('2025-01-01');
    await page.getByRole('button', { name: 'Enregistrer le dossier' }).click();
    await page.getByText('La fin de contrat est avant l’embauche.').first().waitFor();
    assert.equal((await adminGet('dossiersRh/e3')).poste, '');
    await page.getByLabel('Fin de contrat').fill('');
    await page.getByRole('button', { name: 'Enregistrer le dossier' }).click();
    await page.getByText('Dossier enregistré.').waitFor();
    const d = await adminGet('dossiersRh/e3');
    assert.equal(d.poste, 'Media buyer');
    assert.equal(d.dateEmbauche, '2025-02-03');
    assert.equal(d.droitAnnuel, 2);

    // Congé de plus de 2 jours ouvrés → avertissement, puis enregistré quand même.
    const annee = S.today.slice(0, 4);
    const du = `${annee}-03-01`, au = `${annee}-03-12`;
    const attendu = joursOuvres(du, au);
    await page.locator('#form-rh-conge [name="du"]').fill(du);
    await page.locator('#form-rh-conge [name="au"]').fill(au);
    await page.getByText(`${attendu} jour(s) ouvré(s)`).first().waitFor();
    await page.getByRole('button', { name: 'Enregistrer le congé' }).click();
    await page.locator('dialog.modale').getByText('Solde insuffisant').waitFor();
    assert.equal((await adminList('conges')).length, 0, 'rien écrit avant confirmation');
    await page.locator('dialog.modale').getByRole('button', { name: 'Enregistrer quand même' }).click();
    await page.getByText(`Congé enregistré : ${attendu} jour(s) ouvré(s).`).waitFor();
    const conges = await adminList('conges');
    assert.equal(conges.length, 1);
    assert.equal(conges[0].jours, attendu);
    assert.equal(conges[0].employeId, 'e3');
    assert.ok(Number.isInteger(conges[0].jours));
    await page.locator('#rh-solde .chiffre-valeur').waitFor();
    assert.match(await texte(page, '#rh-solde .chiffre-valeur'), new RegExp(`^${2 - attendu}\\s?j$`));
    await controlesMiseEnPage(page);

    // Annulation
    await page.locator(`#rh-conge-${conges[0].id}`).getByRole('button', { name: 'Annuler' }).click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Annuler ce congé' }).click();
    await page.getByText('Congé annulé.').waitFor();
    assert.equal((await adminList('conges')).length, 0);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('fiche : historique annuel des absences, lu seulement sur demande, FR et arabe', async () => {
    const { page, contexte, erreurs } = await ouvrir('admin@test.dz', '#/equipe/rh?emp=e4', 'Fiche RH');
    const an = Number(S.today.slice(0, 4));
    await page.locator('#rh-abs-voir').waitFor();
    assert.equal(await page.locator('#rh-abs-total').count(), 0, 'rien avant la demande');
    await page.locator('#rh-abs-voir').click();
    await page.locator('#rh-abs-total').waitFor();
    assert.equal(await texte(page, '#rh-abs-total'), 'Total : 2 · justifiées : 1 · non justifiées : 1');
    const zone = await texte(page, '#rh-carte-absences');
    assert.ok(zone.includes(`03/02/${an}`) && zone.includes('Médecin') && zone.includes(`07/04/${an}`), zone);
    assert.ok(!zone.includes(`09/06/${an - 1}`), zone);
    await page.locator('#rh-carte-absences [name="annee-abs"]').selectOption(String(an - 1));
    assert.match(await texte(page, '#rh-carte-absences'), new RegExp(`09/06/${an - 1}`));
    await controlesMiseEnPage(page);
    await page.locator('#btn-langue').click();
    await page.locator('#rh-abs-voir').click();
    await page.locator('#rh-abs-total').waitFor();
    assert.match(await texte(page, '#rh-abs-total'), /المجموع/);
    // La langue est enregistrée sur le compte : revenir au français et attendre l'écriture.
    await page.locator('#btn-langue').click();
    for (let i = 0; i < 50 && (await adminGet(`users/${S.uids.admin}`)).langue !== 'fr'; i += 1) await page.waitForTimeout(100);
    assert.equal((await adminGet(`users/${S.uids.admin}`)).langue, 'fr');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('accès : l\'équipe ne voit ni le bouton RH ni l\'écran', async () => {
    let o = await ouvrir('admin@test.dz', '#/equipe', 'Équipe');
    await o.page.locator('#equipe-lien-rh').click();
    await o.page.getByRole('heading', { level: 1, name: 'RH' }).waitFor();
    await o.contexte.close();
    o = await ouvrir('douaa@test.dz', '#/equipe', 'Équipe');
    await o.page.locator('#equipe-lien-service').waitFor();
    assert.equal(await o.page.locator('#equipe-lien-rh').count(), 0);
    await o.page.evaluate(() => { location.hash = '#/equipe/rh'; });
    await o.page.getByText('Réservé au responsable').first().waitFor();
    assert.equal(await o.page.locator('#rh-n-actifs').count(), 0);
    assert.deepEqual(o.erreurs, []);
    await o.contexte.close();
  });
});
