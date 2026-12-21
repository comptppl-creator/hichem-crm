// Lot 23 — « Confirmer le lien de la campagne » : logique pure (src/core/campagnes.js) + champs facultatifs
// dans validerOperation / validerClient / nouvelleOperation.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CAMPAGNES_PUB, MAX_LIEES, MAX_ALIAS, idCampagnesPub, lireIdCampagnesPub, validerCampagnesPub, comptesDepuisDocs,
  filtrerCampagnes, parserAlias, validerAlias, proposerCampagne, validerLien, construireLien, lienDeOperation, resumeLien,
} from '../../src/core/campagnes.js';
import { validerClient } from '../../src/core/validation.js';
import { nouvelleOperation } from '../../src/core/operations.js';

const NOW = Date.UTC(2026, 11, 21, 10, 0, 0);
const doc = (over = {}) => ({ compteNom: 'Compte A', maj: NOW, campagnes: [{ id: '120001', nom: 'Promo Ramadan', statut: 'ACTIVE' }], ...over });

describe('identifiant campagnesPub', () => {
  test('plateforme + compteId, aller-retour', () => {
    assert.equal(idCampagnesPub('meta', 'act_123'), 'meta_act_123');
    assert.deepEqual(lireIdCampagnesPub('meta_act_123'), { plateforme: 'meta', compteId: 'act_123' });
    assert.deepEqual(lireIdCampagnesPub('tiktok_7001'), { plateforme: 'tiktok', compteId: '7001' });
  });
  test('refus : plateforme inconnue, compte vide ou avec caractères interdits', () => {
    assert.throws(() => idCampagnesPub('snap', '1'));
    assert.throws(() => idCampagnesPub('meta', ''));
    assert.throws(() => idCampagnesPub('meta', 'a/b'));
    assert.throws(() => idCampagnesPub('meta', 'x'.repeat(65)));
    assert.equal(lireIdCampagnesPub('snap_1'), null);
    assert.equal(lireIdCampagnesPub('meta_'), null);
    assert.equal(lireIdCampagnesPub('meta'), null);
    assert.equal(lireIdCampagnesPub(null), null);
  });
});

describe('validerCampagnesPub (miroir des règles)', () => {
  test('document valide', () => assert.equal(validerCampagnesPub(doc(), { id: 'meta_act_1' }).ok, true));
  test('exactement compteNom, maj, campagnes', () => {
    assert.equal(validerCampagnesPub({ ...doc(), jeton: 'x' }, { id: 'meta_a' }).ok, false);
    const sans = doc(); delete sans.maj;
    assert.equal(validerCampagnesPub(sans, { id: 'meta_a' }).ok, false);
  });
  test('id invalide, nom vide ou trop long, maj non plausible', () => {
    assert.equal(validerCampagnesPub(doc(), { id: 'snap_a' }).ok, false);
    assert.equal(validerCampagnesPub(doc({ compteNom: '' }), { id: 'meta_a' }).ok, false);
    assert.equal(validerCampagnesPub(doc({ compteNom: 'x'.repeat(81) }), { id: 'meta_a' }).ok, false);
    assert.equal(validerCampagnesPub(doc({ maj: 'hier' }), { id: 'meta_a' }).ok, false);
  });
  test('campagnes : liste ≤ 200 ; id, nom, statut chaînes courtes ; aucun champ en plus', () => {
    const c = (i) => ({ id: String(1000 + i), nom: `Camp ${i}`, statut: 'ACTIVE' });
    const pleine = Array.from({ length: MAX_CAMPAGNES_PUB }, (_, i) => c(i));
    assert.equal(validerCampagnesPub(doc({ campagnes: pleine }), { id: 'meta_a' }).ok, true);
    assert.equal(validerCampagnesPub(doc({ campagnes: [...pleine, c(999)] }), { id: 'meta_a' }).ok, false);
    assert.equal(validerCampagnesPub(doc({ campagnes: 'x' }), { id: 'meta_a' }).ok, false);
    for (const mauvais of [{ id: '', nom: 'a', statut: 'A' }, { id: 'a b', nom: 'a', statut: 'A' }, { id: '1', nom: '', statut: 'A' },
      { id: '1', nom: 'x'.repeat(121), statut: 'A' }, { id: '1', nom: 'a', statut: 'x'.repeat(31) }, { id: '1', nom: 'a' },
      { id: '1', nom: 'a', statut: 'A', budget: 5 }, { id: 5, nom: 'a', statut: 'A' }, null]) {
      assert.equal(validerCampagnesPub(doc({ campagnes: [mauvais] }), { id: 'meta_a' }).ok, false, JSON.stringify(mauvais));
    }
  });
});

describe('comptesDepuisDocs', () => {
  test('liste triée par nom, plateforme et compteId tirés de l\'id, campagnes invalides ignorées', () => {
    const l = comptesDepuisDocs([
      { id: 'tiktok_9', ...doc({ compteNom: 'Zed' }) },
      { id: 'meta_act_1', ...doc({ compteNom: 'Alpha', campagnes: [{ id: '1', nom: 'ok', statut: 'ACTIVE' }, { id: 'a b', nom: 'mauvais', statut: 'X' }] }) },
      { id: 'inconnu_1', ...doc() },
      { id: 'meta_vide', compteNom: 5, maj: NOW, campagnes: [] },
    ]);
    assert.deepEqual(l.map((c) => c.cle), ['meta_act_1', 'tiktok_9']);
    assert.equal(l[0].plateforme, 'meta');
    assert.equal(l[0].compteId, 'act_1');
    assert.deepEqual(l[0].campagnes.map((c) => c.id), ['1']);
  });
  test('entrée absente ou vide → liste vide', () => {
    assert.deepEqual(comptesDepuisDocs([]), []);
    assert.deepEqual(comptesDepuisDocs(null), []);
  });
});

describe('filtrerCampagnes', () => {
  const l = [{ id: '11', nom: 'Promo Ramadan', statut: 'ACTIVE' }, { id: '22', nom: 'Été Décalé', statut: 'PAUSED' }];
  test('recherche sans accent ni casse, par nom ou identifiant', () => {
    assert.deepEqual(filtrerCampagnes(l, 'ete').map((c) => c.id), ['22']);
    assert.deepEqual(filtrerCampagnes(l, 'RAMADAN').map((c) => c.id), ['11']);
    assert.deepEqual(filtrerCampagnes(l, '22').map((c) => c.id), ['22']);
    assert.equal(filtrerCampagnes(l, '').length, 2);
    assert.equal(filtrerCampagnes(l, 'zzz').length, 0);
  });
});

describe('alias de campagnes du client', () => {
  test('parserAlias : une ligne = un nom, sans doublon ni ligne vide, espaces nettoyés', () => {
    assert.deepEqual(parserAlias(' Promo A \n\nPromo A\npromo   b\n'), ['Promo A', 'promo b']);
    assert.deepEqual(parserAlias(''), []);
    assert.deepEqual(parserAlias(null), []);
  });
  test('validerAlias : ≤ 10 noms de ≤ 80 caractères', () => {
    assert.equal(validerAlias([]).ok, true);
    assert.equal(validerAlias(Array.from({ length: MAX_ALIAS }, (_, i) => `n${i}`)).ok, true);
    assert.equal(validerAlias(Array.from({ length: MAX_ALIAS + 1 }, (_, i) => `n${i}`)).ok, false);
    assert.equal(validerAlias(['x'.repeat(81)]).ok, false);
    assert.equal(validerAlias([5]).ok, false);
    assert.equal(validerAlias('texte').ok, false);
  });
});

describe('proposerCampagne (nom / alias, jamais automatique)', () => {
  const comptes = comptesDepuisDocs([
    { id: 'meta_a', ...doc({ compteNom: 'Compte A', campagnes: [
      { id: '1', nom: 'Soldes Janvier', statut: 'ACTIVE' }, { id: '2', nom: 'Boutique Nour - Ramadan', statut: 'ACTIVE' }] }) },
    { id: 'tiktok_b', ...doc({ compteNom: 'Compte B', campagnes: [{ id: '9', nom: 'Promo Nour', statut: 'ACTIVE' }] }) },
  ]);
  test('alias exact > nom du client contenu', () => {
    const p = proposerCampagne({ nomClient: 'Nour', aliases: ['soldes janvier'], comptes });
    assert.deepEqual({ cle: p.cle, campagneId: p.campagneId, via: p.via }, { cle: 'meta_a', campagneId: '1', via: 'alias' });
  });
  test('nom du client contenu dans le nom de campagne (sans accent ni casse)', () => {
    const p = proposerCampagne({ nomClient: 'NOUR', aliases: [], comptes });
    assert.equal(p.via, 'nom');
    assert.ok(['2', '9'].includes(p.campagneId));
  });
  test('rien à proposer : nom trop court, aucun rapport, aucun compte', () => {
    assert.equal(proposerCampagne({ nomClient: 'Al', aliases: [], comptes }), null);
    assert.equal(proposerCampagne({ nomClient: 'Zorglub', aliases: ['xyz'], comptes }), null);
    assert.equal(proposerCampagne({ nomClient: 'Nour', aliases: [], comptes: [] }), null);
    assert.equal(proposerCampagne({ nomClient: '', aliases: [], comptes }), null);
  });
  test('déterministe : même entrée, même proposition', () => {
    const a = proposerCampagne({ nomClient: 'Nour', aliases: [], comptes });
    const b = proposerCampagne({ nomClient: 'Nour', aliases: [], comptes });
    assert.deepEqual(a, b);
  });
});

describe('lien de campagne d\'un sponsor', () => {
  const ok = { plateforme: 'meta', compteId: 'act_1', campagnesLiees: ['1', '2'], statutLien: 'confirme' };
  test('valide', () => assert.equal(validerLien(ok).ok, true));
  test('refus : plateforme, compte, liste, statut', () => {
    assert.equal(validerLien({ ...ok, plateforme: 'autre' }).ok, false);
    assert.equal(validerLien({ ...ok, compteId: 'a b' }).ok, false);
    assert.equal(validerLien({ ...ok, compteId: '' }).ok, false);
    assert.equal(validerLien({ ...ok, campagnesLiees: [] }).ok, false);
    assert.equal(validerLien({ ...ok, campagnesLiees: Array.from({ length: MAX_LIEES + 1 }, (_, i) => String(i)) }).ok, false);
    assert.equal(validerLien({ ...ok, campagnesLiees: ['1', '1'] }).ok, false);
    assert.equal(validerLien({ ...ok, campagnesLiees: ['Promo Ramadan'] }).ok, false, 'pas de noms : des identifiants');
    assert.equal(validerLien({ ...ok, statutLien: 'automatique' }).ok, false);
  });
  test('construireLien : champs de l\'opération (lienPlateforme, compteId, campagnesLiees, statutLien)', () => {
    assert.deepEqual(construireLien(ok), { lienPlateforme: 'meta', compteId: 'act_1', campagnesLiees: ['1', '2'], statutLien: 'confirme' });
    assert.throws(() => construireLien({ ...ok, statutLien: 'x' }));
  });
  test('lienDeOperation : null si absent ou incomplet, sinon forme lisible', () => {
    assert.equal(lienDeOperation({}), null);
    assert.equal(lienDeOperation({ campagnesLiees: [] }), null);
    assert.deepEqual(lienDeOperation({ lienPlateforme: 'meta', compteId: 'act_1', campagnesLiees: ['1'], statutLien: 'propose' }),
      { plateforme: 'meta', compteId: 'act_1', campagnesLiees: ['1'], statutLien: 'propose' });
  });
  test('resumeLien : noms depuis campagnesPub, sinon l\'identifiant seul', () => {
    const comptes = comptesDepuisDocs([{ id: 'meta_act_1', ...doc({ compteNom: 'Compte A' }) }]);
    const r = resumeLien({ lienPlateforme: 'meta', compteId: 'act_1', campagnesLiees: ['120001', '777'], statutLien: 'confirme' }, comptes);
    assert.equal(r.compteNom, 'Compte A');
    assert.deepEqual(r.campagnes, [{ id: '120001', nom: 'Promo Ramadan' }, { id: '777', nom: '' }]);
    assert.equal(resumeLien({}, comptes), null);
  });
});

describe('champs facultatifs dans les validations existantes', () => {
  const base = { clientId: 'cli_1', libelle: 'Pack', plateforme: 'meta', prixDzd: 1000, budgetUsdCents: 1000, tauxAchat: 255, dureeJours: 7, executePar: 'douaa', note: '' };
  test('validerClient : aliasCampagnes facultatif, ≤ 10 noms ≤ 80', () => {
    assert.equal(validerClient({ nom: 'A' }).ok, true);
    assert.equal(validerClient({ nom: 'A', aliasCampagnes: ['x'] }).ok, true);
    assert.equal(validerClient({ nom: 'A', aliasCampagnes: Array.from({ length: 11 }, (_, i) => `n${i}`) }).ok, false);
    assert.equal(validerClient({ nom: 'A', aliasCampagnes: ['x'.repeat(81)] }).ok, false);
  });
  test('nouvelleOperation : le lien ne se pose JAMAIS à la création (modification ensuite : règles à 1000 expressions)', () => {
    const op = nouvelleOperation({ ...base, lienPlateforme: 'tiktok', compteId: '700', campagnesLiees: ['9'], statutLien: 'propose' }, { uid: 'u', now: NOW, today: '2026-12-21' });
    for (const k of ['lienPlateforme', 'compteId', 'campagnesLiees', 'statutLien']) assert.ok(!(k in op), k);
  });
});
