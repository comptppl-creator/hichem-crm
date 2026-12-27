import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filtrerContexte, serialiserContexte, prochainNumero, etatAffichage, idDiscussion, MAX_CONTEXTE } from '../../src/core/discussion.js';

const SECRETS = { tauxAchat: 111, margeDzd: 222, coutDzd: 333, salaireDzd: 444, performance: 'SECRET', ecartDzd: 555, notes: 'SECRET', telKey: 'SECRET' };
const BRUT = {
  aujourdhui: '2026-12-24', ...SECRETS,
  clients: [{
    nom: 'Darkom', soldeDzd: 25000, detteDepuis: '2026-12-01', ...SECRETS,
    pages: [{ plateforme: 'facebook', nom: 'Darkom Meuble', principale: true, pageId: 'x' }, { plateforme: 'instagram', nom: 'vieille', archivee: true }],
    paiements: [{ date: '2026-12-20', montantDzd: 5000, caisse: 'liquide', ...SECRETS }],
    sponsors: [{ libelle: 'Pack', statut: 'lance', prixDzd: 10000, budgetUsdCents: 999, ...SECRETS }],
  }],
  compteurs: { sponsorsActifs: 4, ...SECRETS },
  societe: { totalDettesDzd: 90000, nbClientsEnDette: 3, ...SECRETS },
};

test('aucun champ secret ne passe, quel que soit le rôle', () => {
  for (const role of ['admin', 'equipe']) {
    const json = serialiserContexte(BRUT, role);
    assert.doesNotMatch(json, /SECRET|tauxAchat|marge|cout|salaire|perf|ecart|111|222|333|444|555|999/);
  }
});
test('les totaux de la société sont réservés à l’admin ; les autres rôles n’ont rien', () => {
  assert.equal(filtrerContexte(BRUT, 'admin').societe.totalDettesDzd, 90000);
  assert.equal(filtrerContexte(BRUT, 'equipe').societe, undefined);
  for (const role of ['assistant', 'comptable', '', undefined]) assert.deepEqual(filtrerContexte(BRUT, role), {});
});
test('pages archivées écartées ; filtrer deux fois ne change rien', () => {
  const une = filtrerContexte(BRUT, 'equipe');
  assert.deepEqual(une.clients[0].pages, [{ plateforme: 'facebook', nom: 'Darkom Meuble', pageId: 'x', principale: true }]);
  assert.deepEqual(filtrerContexte(une, 'equipe'), une);
});
test('contexte trop long : raccourci, dit, et toujours du JSON', () => {
  const gros = { clients: Array.from({ length: 3 }, () => ({ nom: 'n', pages: Array.from({ length: 20 }, () => ({ nom: 'x'.repeat(120) })),
    sponsors: Array.from({ length: 10 }, () => ({ libelle: 'y'.repeat(120), campagne: 'z'.repeat(120) })),
    paiements: Array.from({ length: 10 }, () => ({ client: 'c'.repeat(120) })) })),
    societe: { plusGrosDebiteurs: Array.from({ length: 20 }, () => ({ nom: 'w'.repeat(120) })) } };
  const big = { ...gros, clientsPossibles: Array(10).fill('p'.repeat(120)) };
  const json = serialiserContexte(big, 'admin');
  assert.ok(json.length <= MAX_CONTEXTE);
  assert.equal(JSON.parse(json).listesRaccourcies, true);
});
test('numéro de question : 1, suivant, limite à 20', () => {
  assert.equal(prochainNumero([]), 1);
  assert.equal(prochainNumero([{ id: idDiscussion('a_b', '2026-12-24', 3) }, { id: 'a_b_2026-12-24_1' }]), 4);
  assert.equal(prochainNumero([{ id: 'u_2026-12-24_20' }]), null);
});
test('PC éteint visible après 60 s sans prise en charge', () => {
  const d = { etat: 'en_attente', creeLe: 1000 };
  assert.equal(etatAffichage(d, 2000), 'envoyee');
  assert.equal(etatAffichage(d, 62_000), 'pc_eteint');
  assert.equal(etatAffichage({ ...d, etat: 'en_cours', priseLe: 2000 }, 3000), 'reflexion');
  assert.equal(etatAffichage({ ...d, etat: 'en_cours', priseLe: 2000 }, 400_000), 'lente');
  assert.equal(etatAffichage({ ...d, etat: 'repondu' }, 9e9), 'repondu');
});

test('mes paiements partiels : drapeau gardé seulement s’il est vrai, et filtrer deux fois ne change rien', () => {
  const une = filtrerContexte({ mesPaiementsPartiels: true }, 'equipe');
  assert.equal(une.mesPaiementsPartiels, true);
  assert.deepEqual(filtrerContexte(une, 'equipe'), une);
  for (const v of [false, 'oui', 1, undefined]) assert.equal(filtrerContexte({ mesPaiementsPartiels: v }, 'admin').mesPaiementsPartiels, undefined);
});

test('fiche : numéro de la page et téléphone du client (visibles par l’équipe), rien d’autre', () => {
  const brut = { clients: [{ nom: 'Client Essai', telephone: '0550 00 00 00', instagram: 'essai.dz', telKey: '550000000', notes: 'privé',
    pages: [{ plateforme: 'facebook', nom: 'Page Essai', pageId: '1000000001', lien: 'https://example.com/p', autre: 'x' }] }] };
  for (const role of ['equipe', 'admin']) {
    const c = filtrerContexte(brut, role).clients[0];
    assert.equal(c.telephone, '0550 00 00 00');
    assert.equal(c.instagram, undefined);
    assert.deepEqual(c.pages, [{ plateforme: 'facebook', nom: 'Page Essai', pageId: '1000000001' }]);
    assert.equal(c.notes, undefined);
    assert.equal(c.telKey, undefined);
  }
});
