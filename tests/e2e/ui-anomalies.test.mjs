// =============================================================================
// tests/e2e/ui-anomalies.test.mjs — Détecteur d'anomalies (§59) : une vraie erreur sur le téléphone d'un employé arrive, sans donnée
// personnelle, dans la Supervision de l'admin ; une même erreur ne crée qu'un document ; le bruit connu est ignoré.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SAUTER, playwright, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage } from './lot-ui-c-outils.mjs';

let urlBase;

describe('Détecteur d\'anomalies (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semerBase();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('employé : une erreur du code et un rejet non traité sont enregistrés, nettoyés, une seule fois', async () => {
    const { page, contexte } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients', titre: 'Clients' });
    await page.evaluate(() => {
      const boum = () => { throw new Error('Calcul impossible pour contact@exemple.dz au 0555123456'); };
      setTimeout(boum, 0);
      setTimeout(boum, 20);                                          // la même erreur, au même endroit : pas de doublon
      setTimeout(() => { throw new Error('ResizeObserver loop completed with undelivered notifications.'); }, 40);   // bruit : ignoré
      Promise.reject(new Error('Enregistrement refusé'));
    });
    const attendu = async () => {
      for (let i = 0; i < 60; i += 1) {
        const l = await adminList('anomalies');
        if (l.length >= 2) return l;
        await new Promise((r) => setTimeout(r, 250));
      }
      return adminList('anomalies');
    };
    const liste = await attendu();
    await new Promise((r) => setTimeout(r, 1500));                 // laisse le temps à un éventuel doublon indésirable
    const finale = await adminList('anomalies');
    assert.equal(finale.length, 2, JSON.stringify(finale.map((a) => a.message)));
    const js = finale.find((a) => a.type === 'js');
    const rejet = finale.find((a) => a.type === 'promesse');
    assert.equal(js.message, 'Calcul impossible pour [mail] au [n]');
    assert.equal(js.page, 'clients');
    assert.equal(js.role, 'equipe');
    assert.match(js.appareil, /Chrome/);
    assert.equal(rejet.message, 'Enregistrement refusé');
    assert.equal(JSON.stringify(finale).includes('exemple.dz'), false);
    assert.equal(JSON.stringify(finale).includes('0555123456'), false);
    assert.ok(liste.length >= 2);
    await contexte.close();
  });

  it('admin : la Supervision montre les anomalies, 390 px sans débordement', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/alertes/supervision', titre: 'Supervision' });
    await page.locator('#sup-anomalies').waitFor();
    assert.match(await page.locator('#sup-anomalies-resume').textContent(), /2 ces dernières 24 h, 2 sur 7 jours/);
    assert.equal(await page.locator('#sup-anom-liste li').count(), 2);
    const texte = await page.locator('#sup-anom-liste').textContent();
    assert.match(texte, /Calcul impossible pour \[mail\] au \[n\]/);
    assert.match(texte, /Enregistrement refusé/);
    assert.match(texte, /écran « clients »/);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('admin : aucune anomalie du fait de l\'admin qui navigue ; l\'écran vide dit « Aucune anomalie »', async () => {
    await viderEmulateurs();
    await semerBase();
    const { page, contexte } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/alertes/supervision', titre: 'Supervision' });
    await page.locator('#sup-anomalies').waitFor();
    await page.getByText('Aucune anomalie détectée.').waitFor();
    assert.equal((await adminList('anomalies')).length, 0);
    await contexte.close();
  });
});
