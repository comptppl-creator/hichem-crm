import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOM, texteCellule, echapperCellule, ligneCsv, genererCsv, csvClients, csvEncaissements, csvDepenses, csvOperations,
  lignesClients, ENTETES,
} from '../../src/core/csv.js';

test('texte simple et accents : inchangés', () => {
  assert.equal(echapperCellule('Hichem Déco Été'), 'Hichem Déco Été');
  assert.equal(echapperCellule('نادي'), 'نادي');
  assert.equal(echapperCellule(''), '');
  assert.equal(echapperCellule(null), '');
  assert.equal(echapperCellule(undefined), '');
});

test('virgules, point-virgules : la cellule est entourée de guillemets', () => {
  assert.equal(echapperCellule('a,b'), '"a,b"');
  assert.equal(echapperCellule('a;b'), '"a;b"');
});

test('guillemets : doublés et la cellule est entourée de guillemets', () => {
  assert.equal(echapperCellule('Il a dit "oui"'), '"Il a dit ""oui"""');
  assert.equal(echapperCellule('"'), '""""');
});

test('retours à la ligne (LF, CR, CRLF) : entre guillemets, contenu conservé', () => {
  assert.equal(echapperCellule('ligne1\nligne2'), '"ligne1\nligne2"');
  assert.equal(echapperCellule('a\r\nb'), '"a\r\nb"');
  // « \r » en début de cellule est aussi une amorce de formule : apostrophe PUIS guillemets
  assert.equal(echapperCellule('\rx'), '"\'\rx"');
});

test('injection de formule : = + - @ (et tabulation) au début → apostrophe', () => {
  assert.equal(echapperCellule('=1+1'), "'=1+1");
  assert.equal(echapperCellule('+33 6 12'), "'+33 6 12");
  assert.equal(echapperCellule('-5'), "'-5");
  assert.equal(echapperCellule('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(echapperCellule('\t=cmd'), "'\t=cmd");
  assert.equal(echapperCellule('=HYPERLINK("http://x";"y")'), '"\'=HYPERLINK(""http://x"";""y"")"');
});

test('une formule au milieu du texte n\'est pas touchée', () => {
  assert.equal(echapperCellule('a=b'), 'a=b');
  assert.equal(echapperCellule('Pack - 7 jours'), 'Pack - 7 jours');
  assert.equal(echapperCellule(' =1'), ' =1');
});

test('nombres : jamais préfixés, négatifs conservés, virgule décimale française', () => {
  assert.equal(echapperCellule(-5000), '-5000');
  assert.equal(echapperCellule(0), '0');
  assert.equal(echapperCellule(255.5), '255,5');
  assert.equal(echapperCellule(NaN), '');
  assert.equal(echapperCellule(Infinity), '');
  assert.equal(texteCellule(true), 'oui');
});

test('ligneCsv : séparateur « ; »', () => {
  assert.equal(ligneCsv(['a', 'b,c', 3, null]), 'a;"b,c";3;');
  assert.equal(ligneCsv(null), '');
});

test('genererCsv : BOM, CRLF, en-têtes, dernière ligne terminée', () => {
  const s = genererCsv(['A', 'B'], [['x', 1], ['y;z', 2]]);
  assert.ok(s.startsWith(BOM + 'A;B\r\n'));
  assert.equal(s, `${BOM}A;B\r\nx;1\r\n"y;z";2\r\n`);
  assert.equal(genererCsv(['A'], []), `${BOM}A\r\n`);
});

test('csvClients : tri par nom, cellules protégées, arguments inchangés', () => {
  const clients = [
    { id: 'b', nom: 'Zed', nomRecherche: 'zed', telephone: '+213 555', soldeDzd: -300, studio: true, archive: false },
    { id: 'a', nom: '=Ali, "le" chef', nomRecherche: 'ali', telephone: '0555 12 34 56', soldeDzd: 12000, detteDepuis: '2026-12-01', creditMaxDzd: 50000, notes: 'a\nb' },
  ];
  const copie = JSON.stringify(clients);
  const s = csvClients(clients);
  assert.equal(JSON.stringify(clients), copie);
  const lignes = s.slice(1).split('\r\n');
  assert.equal(lignes[0], ENTETES.clients.join(';'));
  assert.equal(lignes[1], '"\'=Ali, ""le"" chef";0555 12 34 56;;normal;12000;2026-12-01;50000;non;"a\nb"'.replace('\n', '\n'));
  assert.equal(lignes[2], "Zed;'+213 555;;studio;-300;;;non;");
  assert.equal(lignesClients(null).length, 0);
});

test('csvEncaissements / csvDepenses / csvOperations : colonnes et ordre par date', () => {
  const e = csvEncaissements([
    { id: 'e2', date: '2026-12-02', clientNom: 'B', caisse: 'usdt', montantDzd: 25000, montantUsdCents: 10000, note: '' },
    { id: 'e1', date: '2026-12-01', clientNom: 'A', caisse: 'liquide', montantDzd: 5000, note: '=x' },
  ]).slice(1).split('\r\n');
  assert.equal(e[0], ENTETES.encaissements.join(';'));
  assert.equal(e[1], "2026-12-01;A;liquide;5000;0;'=x");
  assert.equal(e[2], '2026-12-02;B;usdt;25000;10000;');

  const d = csvDepenses([{ id: 'd', date: '2026-12-03', categorie: 'loyer', libelle: 'Loyer, décembre', caisse: 'liquide', montantDzd: 40000 }]).slice(1).split('\r\n');
  assert.equal(d[1], '2026-12-03;loyer;"Loyer, décembre";liquide;40000;0;');

  const o = csvOperations([{ id: 'o', date: '2026-12-04', clientNom: 'Sami', libelle: 'Pack 7 jours', plateforme: 'meta', prixDzd: 30000,
    budgetUsdCents: 10000, tauxAchat: 255.5, dureeJours: 7, statut: 'lance', executePar: 'douaa', dateExecution: Date.UTC(2026, 11, 4, 9), note: '' }]).slice(1).split('\r\n');
  assert.equal(o[0], ENTETES.operations.join(';'));
  assert.equal(o[1], '2026-12-04;Sami;Pack 7 jours;meta;30000;10000;255,5;7;lance;douaa;2026-12-04;;');
});

test('entrées absentes ou invalides : jamais d\'exception', () => {
  assert.equal(csvClients(undefined), `${BOM}${ENTETES.clients.join(';')}\r\n`);
  assert.doesNotThrow(() => csvOperations([null, {}, { prixDzd: 'x' }]));
  assert.doesNotThrow(() => genererCsv(undefined, undefined));
});
