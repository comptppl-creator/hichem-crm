// =============================================================================
// tests/e2e/ui-lots-9-10-planning.test.mjs — planning, registre des problèmes, fiche du jour, passation (390 px).
// Données inventées.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SAUTER, playwright, FS, PROJET, adminSet, adminGet, adminList, creerCompte, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran,
  controlesMiseEnPage, capture,
} from './lot-ui-c-outils.mjs';
import { bornesSemaine, heureDe } from '../../src/core/dates.js';

describe('Planning, problèmes, fiche, passation (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur, urlBase, S, ryma, du;
  const ouvrir = (email, hash, titre) => ouvrirEcran(navigateur, urlBase, { email, hash, titre });
  const fin = async ({ page, contexte, erreurs }, nom) => {
    await controlesMiseEnPage(page);
    await capture(page, nom);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  };

  before(async () => {
    await viderEmulateurs();
    S = await semerBase();
    du = bornesSemaine(S.today).du;
    const profil = (uid, nom, email) => adminSet(`users/${uid}`, { nom, email, role: 'equipe', membre: null, actif: true, langue: 'fr', ...S.meta });
    ryma = await creerCompte('ryma@test.dz');
    await profil(ryma, 'Ryma', 'ryma@test.dz');
    for (const n of ['Trois', 'Quatre']) await profil(await creerCompte(`${n}@test.dz`), `Employé ${n}`, `${n}@test.dz`);
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => {
    await navigateur?.close();
    serveur?.close();
  });

  it('admin : remplit la semaine, réaffecte un jour, ajoute un férié', async () => {
    const o = await ouvrir('admin@test.dz', '#/planning', 'Planning');
    const { page } = o;
    const autres = (await adminList('users')).filter((u) => u.nom.startsWith('Employé'));
    await page.locator('#sem-rot-0').selectOption(S.uids.douaa);
    await page.locator('#sem-rot-1').selectOption(ryma);
    await page.locator('#sem-rot-2').selectOption(autres[0].id);
    await page.locator('#sem-prod').selectOption(autres[1].id);
    await page.locator('#sem-enregistrer').click();
    await page.locator('summary', { hasText: 'Réaffecter pour un jour' }).click();
    await page.locator('#re-jour').selectOption(S.today);
    await page.locator('#re-qui').selectOption(S.uids.douaa);
    await page.locator('#re-poste').selectOption('controle');
    await page.locator('#re-appliquer').click();
    await page.getByText(/^Douaa : Contrôle/).first().waitFor();
    const doc = await adminGet(`planningSemaines/${du}`);
    assert.equal(doc.reaffectations[`${S.today}_${S.uids.douaa}`], 'controle');
    await page.locator('summary', { hasText: 'Jours fériés' }).click();
    await page.locator('#ferie-date').fill('2027-01-01');
    await page.locator('#ferie-ajouter').click();
    await page.locator('#ferie-retirer-2027-01-01').waitFor({ state: 'attached' });
    assert.ok(await adminGet('planningFeries/2027-01-01'));
    await fin(o, 'planning-admin');
  });

  it('admin : règle les repos d’une personne ; la semaine suivante est reprise sans rien saisir', async () => {
    const o = await ouvrir('admin@test.dz', '#/planning', 'Planning');
    const { page } = o;
    await page.locator('summary', { hasText: 'Horaires et repos' }).click();
    await page.locator(`#hor-horaire-${S.uids.douaa}`).selectOption('soir');
    await page.locator(`#hor-vendredi-${S.uids.douaa}`).selectOption('non');
    await page.locator(`#hor-samedi-${S.uids.douaa}`).selectOption('jamais');
    assert.equal(await page.locator(`#hor-ref-${S.uids.douaa}`).isVisible(), false);
    await page.locator('#hor-enregistrer').click();
    await page.getByText(/Douaa : .*\(soir/).first().waitFor();
    const h = await adminGet(`planningHoraires/${du}`);
    assert.equal(h.personnes[S.uids.douaa].horaire, 'soir');
    assert.equal(await page.getByText(/^Douaa : /).count(), 7, 'une seule ligne par jour');
    await capture(page, 'planning-horaires');
    await page.locator('#sem-apres').click();
    await page.locator('#sem-reprise').waitFor();
    assert.equal(await page.getByText(/^Douaa : .*\(soir/).count(), 7);
    await page.locator('#sem-avant').click();
    await page.locator('#sem-avant').click();
    await page.locator('#sem-passee').waitFor();
    await fin(o, 'planning-repos');
  });

  it('admin : retire une réaffectation d’un jour', async () => {
    const o = await ouvrir('admin@test.dz', '#/planning', 'Planning');
    const { page } = o;
    await page.locator('summary', { hasText: 'Réaffecter pour un jour' }).click();
    await page.locator('#re-jour').selectOption(du);
    await page.locator('#re-qui').selectOption(ryma);
    await page.locator('#re-poste').selectOption('production');
    await page.locator('#re-appliquer').click();
    await page.getByText(/^Ryma : .*réaffecté/).waitFor();
    await page.locator('summary', { hasText: 'Réaffecter pour un jour' }).click();
    await page.locator(`#re-retirer-${du}-${ryma}`).click();
    await page.getByText(/^Ryma : .*réaffecté/).waitFor({ state: 'detached' });
    assert.equal((await adminGet(`planningSemaines/${du}`)).reaffectations[`${du}_${ryma}`], undefined);
    await fin(o, 'planning-retrait');
  });

  it('congés : visibles au planning pour l’équipe, sans le type', async () => {
    await adminSet('conges/cgeE2e', { employeId: 'emp_x', type: 'maladie', du: S.today, au: S.today, jours: 1, note: 'privé', ...S.meta });
    await adminSet('employes/emp_x', { nom: 'Ryma', actif: true, ...S.meta });
    const a = await ouvrir('admin@test.dz', '#/planning', 'Planning'); // recopie les congés déjà saisis
    await a.page.getByText('Ryma : En congé').waitFor();
    await fin(a, 'planning-conge-admin');
    const copie = await adminGet('planningConges/cgeE2e');
    assert.deepEqual([copie.employeId, copie.type, copie.note], ['emp_x', undefined, undefined]);
    const o = await ouvrir('douaa@test.dz', '#/planning', 'Planning');
    await o.page.getByText('Ryma : En congé').waitFor();
    assert.equal(await o.page.getByText(/maladie|privé/i).count(), 0);
    await fin(o, 'planning-conge-equipe');
  });

  it('équipe : la fiche suit le poste du jour, se coche et garde « qui répond »', async () => {
    const o = await ouvrir('douaa@test.dz', '#/aujourdhui', 'Aujourd’hui');
    const { page } = o;
    await page.locator('#accueil-onglet-journee').click();
    await page.locator('#fiche-comptes_pub').click();
    await page.locator('#fiche-note').fill('Douaa puis Ryma');
    await page.locator('#fiche-note').blur();
    await page.locator('#fiche-messages').click();
    await page.waitForTimeout(800);
    const f = await adminGet(`fichesJour/${S.today}_${S.uids.douaa}`);
    assert.deepEqual(Object.keys(f.faits).sort(), ['comptes_pub', 'messages']);
    assert.equal(f.note, 'Douaa puis Ryma');
    assert.equal(await page.locator('#fiche-rappels_clients').count(), 0, 'ligne relation client absente pour le contrôle');
    await fin(o, 'fiche-accueil');
  });

  it('équipe : signale un problème, le prend, le résout', async () => {
    const o = await ouvrir('douaa@test.dz', '#/problemes', 'Problèmes');
    const { page } = o;
    await page.locator('summary', { hasText: 'Signaler un problème' }).click();
    await page.locator('#pb-titre').fill('Compte pub bloqué');
    await page.locator('#pb-urgence').selectOption('urgent');
    await page.locator('#pb-signaler').click();
    await page.getByRole('heading', { name: 'Compte pub bloqué' }).waitFor();
    const [p] = await adminList('problemes');
    await page.locator(`#pb-en_cours-${p.id}`).click();
    await page.getByText('Suivi par Douaa', { exact: false }).waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'problemes-en-cours');
    await page.locator(`#pb-resolu-${p.id}`).click();
    await page.getByText('Ouverts : 0', { exact: false }).waitFor();
    assert.equal((await adminGet(`problemes/${p.id}`)).etat, 'resolu');
    await fin(o, 'problemes');
  });

  it('passation : envoyée par Douaa, lue par Ryma ; rapport de 15:00 selon l\'heure', async () => {
    const a = await ouvrir('douaa@test.dz', '#/journee', 'Ma journée');
    if (heureDe(Date.now()) >= '15:00') {
      await a.page.locator('#midi-fait').fill('Lancements faits');
      await a.page.locator('#midi-envoyer').click();
      await a.page.locator('#midi-envoye').waitFor();
    } else {
      await a.page.getByText('À envoyer à partir de 15:00.').waitFor();
    }
    await a.page.locator('#passation-a').selectOption(ryma);
    await a.page.locator('#passation-notes').fill('Un client rappelle à 18h');
    await a.page.locator('#passation-envoyer').click();
    await a.page.locator('#passation-envoyee').waitFor();
    await fin(a, 'journee-douaa');
    const b = await ouvrir('ryma@test.dz', '#/journee', 'Ma journée');
    await b.page.locator(`#passation-lu-${S.uids.douaa}`).click();
    await b.page.getByText('Lue par Ryma').waitFor();
    assert.ok((await adminGet(`passationsSoir/${S.today}_${S.uids.douaa}`)).confirmeeLe > 0);
    await fin(b, 'journee-ryma');
  });

  it('admin : la sauvegarde contient les nouvelles données, avec des libellés lisibles', async () => {
    const o = await ouvrir('admin@test.dz', '#/reglages/sauvegarde', 'Sauvegarde');
    const [dl] = await Promise.all([o.page.waitForEvent('download'), o.page.locator('#btn-sauvegarde').click()]);
    const e = JSON.parse(readFileSync(await dl.path(), 'utf8'));
    for (const n of ['planningSemaines', 'planningFeries', 'problemes', 'passationsSoir', 'fichesJour']) assert.ok(e.collections[n].length, n);
    assert.deepEqual(e.nonLues ?? [], []);   // la sauvegarde complète (lot 3) lit tout sur le serveur : plus de « nonLues »
    await o.page.getByText('Registre des problèmes').waitFor();
    assert.ok(!(await o.page.locator('#app').innerText()).includes('import.coll.'));
    // Restauration (docs/restauration-lots.md) : on efface le registre et les fiches, puis on les recrée depuis le fichier.
    const avant = await adminList('problemes');
    for (const col of ['problemes', 'fichesJour']) {
      for (const d of e.collections[col]) await fetch(`http://${FS}/v1/projects/${PROJET}/databases/(default)/documents/${col}/${d.id}`, { method: 'DELETE', headers: { authorization: 'Bearer owner' } });
    }
    const bilan = await o.page.evaluate(async (sauvegarde) => (await import('/src/data/restauration-lots.js')).restaurerLots(sauvegarde), e);
    assert.deepEqual(bilan.refuses, []);
    assert.equal(bilan.ecrits, e.collections.problemes.length + e.collections.fichesJour.length);
    assert.ok(bilan.presents > 0);
    assert.deepEqual(await adminList('problemes'), avant);

    // Même chose par l'écran « Importer » : les six collections sont annoncées à l'aperçu puis recréées.
    for (const d of e.collections.problemes) await fetch(`http://${FS}/v1/projects/${PROJET}/databases/(default)/documents/problemes/${d.id}`, { method: 'DELETE', headers: { authorization: 'Bearer owner' } });
    await o.page.goto(o.page.url().replace('#/reglages/sauvegarde', '#/reglages/import'));
    await o.page.locator('input[name="fichier"]').setInputFiles(await dl.path());
    await o.page.locator('#import-n-problemes').waitFor();
    await o.page.locator('#btn-importer').click();
    await o.page.locator('dialog.modale').getByRole('button', { name: 'Importer' }).click();
    await o.page.locator('#import-succes').waitFor({ timeout: 60_000 });
    assert.equal(await o.page.locator('#import-lots-refuses').count(), 0);
    assert.deepEqual(await adminList('problemes'), avant);
    await fin(o, 'sauvegarde');
  });

  it('admin : voit la journée de l\'équipe', async () => {
    const o = await ouvrir('admin@test.dz', '#/journee', 'Journée de l\'équipe');
    await o.page.getByText('Qui répond aux messages ? Douaa puis Ryma').waitFor();
    await fin(o, 'journee-admin');
  });
});
