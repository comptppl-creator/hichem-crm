// Lot « Fin de journée » (ARCHITECTURE §34, D41) — logique pure du bilan de fin de journée.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  ETATS, RAISON_MAX, MAX_ENTREES, idBilan, nettoyerTexte, tachesDuBilan, construireEntrees, encoderLignes, decoderLignes,
  validerEntrees, resumeEntrees, resumeParPersonne, partiesResume, cleReportees, annoterTableau, joursChoix, jourPrecedent, fusionnerEntrees,
} from '../../src/core/bilan-jour.js';

const TODAY = '2026-12-23';
const ligne = (type, id, extra = {}) => ({ id: `${type}:${id}`, type, ref: { col: 'operations', id }, vars: { client: 'Client', libelle: 'Pack' }, lien: '#/x', ...extra });
const tableau = (...groupes) => ({ groupes: groupes.map((g) => ({ type: g[0].type, total: g.length, lignes: g })), total: groupes.reduce((n, g) => n + g.length, 0) });

describe('constantes et identifiants', () => {
  test('états, bornes et id déterministe', () => {
    assert.deepEqual(ETATS, ['fait', 'reporte', 'non_traite']);
    assert.equal(RAISON_MAX, 140);
    assert.equal(MAX_ENTREES, 60);
    assert.equal(idBilan('u1', TODAY), 'u1_2026-12-23');
    assert.throws(() => idBilan('', TODAY));
    assert.throws(() => idBilan('u1', '23/12/2026'));
  });
  test('jours : veille, 7 derniers jours (aujourd\'hui d\'abord), passage d\'année', () => {
    assert.equal(jourPrecedent('2027-01-01'), '2026-12-31');
    assert.deepEqual(joursChoix('2027-01-02'), ['2027-01-02', '2027-01-01', '2026-12-31', '2026-12-30', '2026-12-29', '2026-12-28', '2026-12-27']);
    assert.equal(joursChoix(TODAY).length, 7);
  });
});

describe('nettoyerTexte', () => {
  test('retire retours à la ligne, ~ et espaces multiples ; borne la longueur', () => {
    assert.equal(nettoyerTexte('  a\nb~c\t d  ', 140), 'a b c d');
    assert.equal(nettoyerTexte(null, 140), '');
    assert.equal(nettoyerTexte(12, 140), '');
    assert.equal(nettoyerTexte('x'.repeat(200), 140).length, 140);
  });
});

describe('tachesDuBilan', () => {
  test('aplati les groupes dans l\'ordre, une clé stable par ligne, titre court', () => {
    const t = tableau([ligne('fins', 'o1')], [ligne('liens', 'o2', { vars: { client: 'C', libelle: 'L'.repeat(200) } })]);
    const r = tachesDuBilan(t);
    assert.deepEqual(r.taches.map((x) => x.cle), ['fins:o1', 'liens:o2']);
    assert.equal(r.taches[0].titre, 'Client — Pack');
    assert.ok(r.taches[1].titre.length <= 80);
    assert.equal(r.tronque, 0);
  });
  test('rappel / relance : titre depuis titre ou client ; plafond 60 avec le nombre ignoré', () => {
    const t = tableau([{ id: 'rappels:a1', type: 'rappels', vars: { titre: 'Appeler' } }], [{ id: 'relances:c1', type: 'relances', vars: { client: 'Karim' } }]);
    assert.deepEqual(tachesDuBilan(t).taches.map((x) => x.titre), ['Appeler', 'Karim']);
    const gros = tableau(Array.from({ length: 75 }, (_, i) => ligne('relances', `c${i}`)));
    const r = tachesDuBilan(gros);
    assert.equal(r.taches.length, 60);
    assert.equal(r.tronque, 15);
  });
  test('entrée absente ou dégénérée : aucune tâche', () => {
    assert.deepEqual(tachesDuBilan(null), { taches: [], tronque: 0 });
    assert.deepEqual(tachesDuBilan({ groupes: [{ lignes: [null, {}] }] }).taches, []);
  });
});

describe('construireEntrees', () => {
  const taches = [{ cle: 'fins:o1', titre: 'A' }, { cle: 'liens:o2', titre: 'B' }, { cle: 'relances:c1', titre: 'C' }];
  test('sans marque : tout est « non traité » ; la raison ne vaut que pour « reporté »', () => {
    const r = construireEntrees(taches, { 'fins:o1': { etat: 'fait', raison: 'ignorée' }, 'liens:o2': { etat: 'reporte', raison: '  client absent\n' } });
    assert.deepEqual(r, [
      { cle: 'fins:o1', etat: 'fait', titre: 'A', raison: '' },
      { cle: 'liens:o2', etat: 'reporte', titre: 'B', raison: 'client absent' },
      { cle: 'relances:c1', etat: 'non_traite', titre: 'C', raison: '' },
    ]);
  });
  test('état inconnu → non traité ; raison > 140 coupée ; marques d\'autres tâches ignorées', () => {
    const r = construireEntrees(taches, { 'fins:o1': { etat: 'zzz' }, 'liens:o2': { etat: 'reporte', raison: 'x'.repeat(300) }, autre: { etat: 'fait' } });
    assert.equal(r[0].etat, 'non_traite');
    assert.equal(r[1].raison.length, 140);
    assert.equal(r.length, 3);
  });
});

describe('encoderLignes / decoderLignes / validerEntrees', () => {
  const entrees = [
    { cle: 'fins:o1', etat: 'fait', titre: 'Client — Pack', raison: '' },
    { cle: 'liens:o2', etat: 'reporte', titre: 'B', raison: 'Appeler demain' },
  ];
  test('aller-retour exact, une ligne par entrée', () => {
    const s = encoderLignes(entrees);
    assert.equal(s.split('\n').length, 3);
    assert.ok(s.endsWith('\n'));
    assert.deepEqual(decoderLignes(s), entrees);
    assert.equal(encoderLignes([]), '');
    assert.deepEqual(decoderLignes(''), []);
    assert.deepEqual(decoderLignes(null), []);
  });
  test('décodage tolérant : les lignes mal formées sont ignorées', () => {
    assert.deepEqual(decoderLignes('n’importe quoi\nfins:o1~fait~T~\nfins:o2~bizarre~T~\n').map((x) => x.cle), ['fins:o1']);
  });
  test('validation : bornes et formes', () => {
    assert.equal(validerEntrees(entrees).ok, true);
    assert.equal(validerEntrees(Array.from({ length: 61 }, (_, i) => ({ cle: `fins:o${i}`, etat: 'fait', titre: '', raison: '' }))).ok, false);
    assert.equal(validerEntrees(Array.from({ length: 60 }, (_, i) => ({ cle: `fins:o${i}`, etat: 'fait', titre: '', raison: '' }))).ok, true);
    assert.equal(validerEntrees([{ cle: 'fins:o1', etat: 'fait', titre: '', raison: 'x'.repeat(141) }]).ok, false);
    assert.equal(validerEntrees([{ cle: 'pas de deux points', etat: 'fait', titre: '', raison: '' }]).ok, false);
    assert.equal(validerEntrees([{ cle: 'fins:o1', etat: 'detruit', titre: '', raison: '' }]).ok, false);
    assert.equal(validerEntrees([entrees[0], entrees[0]]).ok, false, 'doublon de clé');
    assert.equal(validerEntrees('x').ok, false);
  });
});

describe('résumés', () => {
  const e = (etat) => ({ cle: `fins:${Math.random()}`, etat, titre: '', raison: '' });
  test('resumeEntrees compte par état', () => {
    assert.deepEqual(resumeEntrees([e('fait'), e('fait'), e('reporte'), e('non_traite')]), { faits: 2, reportes: 1, nonTraites: 1, total: 4 });
    assert.deepEqual(resumeEntrees(null), { faits: 0, reportes: 0, nonTraites: 0, total: 0 });
  });
  test('une ligne par personne, triée par nom ; « sans bilan » pour les membres absents', () => {
    const bilans = [
      { uid: 'u2', nom: 'Ryma', jour: TODAY, lignes: encoderLignes([{ cle: 'fins:a', etat: 'fait', titre: '', raison: '' }]) },
      { uid: 'u1', nom: 'Douaa', jour: TODAY, lignes: encoderLignes([
        ...['a', 'b', 'c', 'd', 'e', 'f'].map((k) => ({ cle: `fins:${k}`, etat: 'fait', titre: '', raison: '' })),
        { cle: 'liens:x', etat: 'reporte', titre: '', raison: '' }, { cle: 'liens:y', etat: 'reporte', titre: '', raison: '' },
        { cle: 'liens:z', etat: 'non_traite', titre: '', raison: '' }]) },
    ];
    const r = resumeParPersonne(bilans, { equipe: [{ uid: 'u1', nom: 'Douaa' }, { uid: 'u2', nom: 'Ryma' }, { uid: 'u3', nom: 'Wissem' }] });
    assert.deepEqual(r.map((x) => x.nom), ['Douaa', 'Ryma', 'Wissem']);
    assert.deepEqual([r[0].faits, r[0].reportes, r[0].nonTraites, r[0].total], [6, 2, 1, 9]);
    assert.equal(r[0].aBilan, true);
    assert.equal(r[2].aBilan, false);
    assert.equal(r[2].total, 0);
    assert.equal(r[0].entrees.length, 9);
  });
  test('sans liste d\'équipe : seulement ceux qui ont fait un bilan ; doublon d\'uid : le dernier écrase', () => {
    const r = resumeParPersonne([{ uid: 'u1', nom: 'A', lignes: '' }, { uid: 'u1', nom: 'A', lignes: '' }]);
    assert.equal(r.length, 1);
  });
  test('partiesResume : seulement les nombres non nuls, dans l\'ordre faits / reportés / non traités', () => {
    assert.deepEqual(partiesResume({ faits: 6, reportes: 2, nonTraites: 1 }), [['faits', 6], ['reportes', 2], ['non_traites', 1]]);
    assert.deepEqual(partiesResume({ faits: 0, reportes: 0, nonTraites: 3 }), [['non_traites', 3]]);
    assert.deepEqual(partiesResume({ faits: 0, reportes: 0, nonTraites: 0 }), []);
  });
});

describe('report au lendemain', () => {
  const hier = { uid: 'u1', jour: '2026-12-22', lignes: encoderLignes([
    { cle: 'fins:a', etat: 'reporte', titre: '', raison: 'client absent' }, { cle: 'fins:b', etat: 'fait', titre: '', raison: '' },
    { cle: 'liens:c', etat: 'non_traite', titre: '', raison: '' }]) };
  test('cleReportees : seulement les « reporté » de la veille', () => {
    assert.deepEqual([...cleReportees(hier)], ['fins:a']);
    assert.equal(cleReportees(null).size, 0);
  });
  test('annoterTableau : badge « reportée hier » (avec la raison) et « fait aujourd\'hui », sans muter ni retirer de lignes', () => {
    const t = tableau([ligne('fins', 'a'), ligne('fins', 'b')], [ligne('liens', 'c')]);
    const copie = JSON.stringify(t);
    const aujourdhui = { uid: 'u1', jour: TODAY, lignes: encoderLignes([{ cle: 'liens:c', etat: 'fait', titre: '', raison: '' }]) };
    const r = annoterTableau(t, { hier, aujourdhui });
    assert.equal(JSON.stringify(t), copie);
    assert.equal(r.total, 3);
    const [a, b] = r.groupes[0].lignes;
    assert.equal(a.reporteeHier, true);
    assert.equal(a.raisonReport, 'client absent');
    assert.equal(b.reporteeHier, undefined);
    assert.equal(r.groupes[1].lignes[0].faitAujourdhui, true);
  });
  test('sans bilan : tableau inchangé', () => {
    const t = tableau([ligne('fins', 'a')]);
    assert.deepEqual(annoterTableau(t, {}), t);
    assert.deepEqual(annoterTableau(null, {}), { groupes: [], total: 0 });
  });
});

describe('fusionnerEntrees', () => {
  const e = (cle, etat = 'fait') => ({ cle, etat, titre: '', raison: '' });
  test('garde les entrées déjà enregistrées dont la tâche a disparu ; les nouvelles priment ; plafond 60', () => {
    const r = fusionnerEntrees([e('fins:a', 'reporte')], [e('fins:a', 'fait'), e('relances:c1')]);
    assert.deepEqual(r.map((x) => [x.cle, x.etat]), [['fins:a', 'reporte'], ['relances:c1', 'fait']]);
    assert.equal(fusionnerEntrees(Array.from({ length: 60 }, (_, i) => e(`fins:n${i}`)), [e('fins:vieux')]).length, 60);
    assert.deepEqual(fusionnerEntrees(null, null), []);
  });
});
