import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { prefixesClients, trouverClients, MAX_PREFIXES } from '../../src/core/discussion-recherche.js';
import { normaliser } from '../../src/core/text.js';

const c = (id, nom, extra = {}) => ({ id, nom, nomRecherche: normaliser(nom), ...extra });
const noms = (r) => r.clients.map((x) => x.id);

describe('client repéré dans la question', () => {
  it('préfixes : mots utiles sans accents, mot courant suivi du suivant, nombre borné', () => {
    const p = prefixesClients('Combien doit La Perle Dorée ?').map((x) => x.prefixe);
    assert.ok(p.includes('perle') && p.includes('doree') && p.includes('la perle') && !p.includes('combien'));
    assert.ok(prefixesClients('aa bb cc dd ee ff gg hh ii jj kk ll mm nn').length <= MAX_PREFIXES);
    assert.deepEqual(prefixesClients(''), []);
  });
  it('arabe : particule collée détachée, hamza comme dans nomRecherche', () => {
    assert.ok(prefixesClients('كم دين لأمين ؟').some((x) => x.prefixe === normaliser('أمين')));
    assert.deepEqual(noms(trouverClients('كم دين لأمين ؟', [c('a', 'أمين')])), ['a']);
    assert.deepEqual(noms(trouverClients('آخر دفعة للمطعم', [c('m', 'المطعم')])), ['m']);
  });
  it('nom entier d’abord ; sinon l’unique premier mot ; sinon des propositions', () => {
    const l = [c('a', 'Amine'), c('ap', 'Amine Pizza'), c('z', 'Zed Shop')];
    assert.deepEqual(noms(trouverClients('solde de amine pizza ?', l)), ['ap']);
    assert.deepEqual(noms(trouverClients('solde de Zed ?', l)), ['z']);
    const r = trouverClients('dette de Sara ?', [c('1', 'Sara Mode'), c('2', 'Sara Déco')]);
    assert.deepEqual(r.clients, []);
    assert.deepEqual(r.possibles, ['Sara Mode', 'Sara Déco']);
  });
  it('archivée ignorée, sauf fusionnée', () => {
    assert.deepEqual(noms(trouverClients('Vieux', [c('v', 'Vieux', { archive: true })])), []);
    assert.deepEqual(noms(trouverClients('Vieux', [c('v', 'Vieux', { archive: true, fusionneDans: 'x' })])), ['v']);
  });
});

describe('noms à apostrophe', () => {
  const droit = c('o', "L'Olivier");
  const courbe = c('a', 'L’Atelier Vert');
  const trouvables = (question, fiche) => prefixesClients(question).some((p) => fiche.nomRecherche.startsWith(p.prefixe));
  it('les deux apostrophes sont cherchées, quelle que soit celle tapée', () => {
    for (const q of ["Combien doit L'Olivier ?", 'Combien doit l’olivier ?']) {
      assert.ok(trouvables(q, droit), q);
      assert.deepEqual(noms(trouverClients(q, [droit])), ['o']);
    }
    assert.ok(trouvables("solde de l'atelier", courbe));
    assert.deepEqual(noms(trouverClients("solde de l'atelier", [courbe])), ['a']);   // nom partiel
  });
  it('article élidé devant un nom sans apostrophe', () => {
    assert.ok(trouvables('le solde d’Amine', c('m', 'Amine')));
    assert.deepEqual(noms(trouverClients('le solde d’Amine', [c('m', 'Amine')])), ['m']);
    assert.ok(!prefixesClients('aujourd’hui').some((p) => p.prefixe.includes('hui')));
  });
});
