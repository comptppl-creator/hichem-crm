import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ficheDuJour, cocher, noter, resteAFaire, NOTE_MAX } from '../../src/core/fiche-jour.js';

const code = (c) => (e) => e.name === 'ErreurMetier' && e.code === c;
const cles = (over) => ficheDuJour({ jour: '2027-01-10', uid: 'u1', ...over }).lignes.map((l) => l.cle);
const FIN = ['fin_messages', 'fin_crm', 'fin_passation'];

describe('fiche du jour : blocs validés', () => {
  it('contrôle : blocs 1, 3, 4, 7, 8, 10 puis la fin de journée', () => {
    assert.deepEqual(cles({ profil: 'controle' }), ['comptes_pub', 'messages', 'sponsors_veille', 'reverification', 'story', 'sponsors_ouverts', ...FIN]);
  });
  it('relation client : blocs 2, 3, 5, 8, 9, 10 puis la fin de journée', () => {
    assert.deepEqual(cles({ profil: 'relation_client' }), ['rappels_clients', 'messages', 'retour_clients', 'story', 'credits', 'sponsors_ouverts', ...FIN]);
  });
  it('production : bloc 6 puis la fin de journée', () => assert.deepEqual(cles({ profil: 'production' }), ['lancement_modification', ...FIN]));
  it('équipe du soir sans poste : seulement « finir avant 23:00 »', () => assert.deepEqual(cles({ equipe: 'soir', profil: null }), ['fin_soir']));
  it('équipe du soir avec un poste : ses blocs et la fin du soir', () => assert.deepEqual(cles({ equipe: 'soir', profil: 'production' }), ['lancement_modification', 'fin_soir']));

  it('pas de fiche un jour de repos ni, pour l\'équipe de jour, sans poste', () => {
    assert.equal(ficheDuJour({ jour: '2027-01-08', uid: 'u1', profil: 'repos' }), null);
    assert.equal(ficheDuJour({ jour: '2026-12-28', uid: 'u1', profil: null }), null);
    assert.equal(ficheDuJour({ jour: '2027-01-08', uid: 'u1', profil: 'repos', equipe: 'soir' }), null);
    assert.throws(() => cles({ profil: 'vente' }), code('valeur_inconnue'));
  });

  it('cocher et noter « qui a répondu », sans modifier l\'original', () => {
    const f = ficheDuJour({ jour: '2027-01-10', uid: 'u1', profil: 'controle' });
    const g = noter(cocher(f, 'messages', true), 'messages', '  moi  puis u2 ');
    assert.equal(f.lignes[1].fait, false);
    assert.deepEqual(g.lignes[1], { cle: 'messages', fait: true, note: 'moi puis u2' });
    assert.equal(resteAFaire(g), f.lignes.length - 1);
    assert.equal(resteAFaire(cocher(g, 'messages', false)), f.lignes.length);
    assert.throws(() => cocher(f, 'autre', true), code('valeur_inconnue'));
    assert.throws(() => noter(f, 'comptes_pub', 'x'), code('valeur_inconnue'));
    assert.throws(() => noter(f, 'messages', 'x'.repeat(NOTE_MAX + 1)), code('trop_long'));
  });
});
