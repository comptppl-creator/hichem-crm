#!/usr/bin/env node
// Contrôle d'import À BLANC sur une vraie sauvegarde de l'ancien CRM (ou du nouveau).
// N'écrit RIEN (ni Firestore, ni fichier) : lit le fichier, prépare l'import comme l'écran Réglages,
// puis compare les totaux de l'ancien calcul et ceux du nouveau CRM.
//
//   node tools/controle-import.mjs <sauvegarde.json> [--details 30] [--json]
//
// --details N : nombre de lignes affichées par liste (défaut 20)
// --json      : affiche aussi le rapport complet en JSON (aucun mot de passe ni preuve : jamais importés)
// Code de sortie : 0 si les totaux concordent, 1 si erreur de lecture, 2 si un écart de dette est trouvé.
import { readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { preparerImport, texteRapport, messageErreurImport } from '../src/import/index.js';
import { nettoyer, nombre } from '../src/import/nettoyer.js';
import { detecterFormat } from '../src/import/detecter.js';
import { anciennesCaisses } from '../src/import/ancien-calcul.js';
import { soldesClients } from '../src/core/debts.js';
import { lignesCaisse, soldes } from '../src/core/ledger.js';
import { resultatPeriode } from '../src/core/resultat.js';
import { arrondi } from '../src/core/money.js';

const args = process.argv.slice(2);
const fichier = args.find((a) => !a.startsWith('--'));
const iDet = args.indexOf('--details');
const maxLignes = iDet >= 0 ? Math.max(1, Number(args[iDet + 1]) || 20) : 20;
const enJson = args.includes('--json');

if (!fichier) {
  console.error('Usage : node tools/controle-import.mjs <sauvegarde.json> [--details 30] [--json]');
  process.exit(1);
}

const NBSP = ' ';
const fmt = (n) => (n < 0 ? '-' : '') + String(Math.abs(Math.trunc(n))).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
const da = (n) => `${fmt(n)} DA`;
const usd = (c) => `${c < 0 ? '-' : ''}${fmt(Math.trunc(Math.abs(c) / 100))},${String(Math.abs(Math.trunc(c)) % 100).padStart(2, '0')} $`;
const ligne = (lib, ancien, nouveau, f = da) => {
  const ecart = nouveau - ancien;
  return `  ${lib.padEnd(26)} ancien ${f(ancien).padStart(18)}   nouveau ${f(nouveau).padStart(18)}   ${ecart === 0 ? 'OK' : 'ÉCART ' + f(ecart)}`;
};

let texte;
try {
  const taille = statSync(fichier).size;
  console.log(`Lecture de ${basename(fichier)} (${fmt(Math.round(taille / 1024))} Ko)…`);
  texte = readFileSync(fichier, 'utf8');
} catch (e) {
  console.error(`Fichier illisible : ${e.code === 'ENOENT' ? 'introuvable' : e.message}`);
  process.exit(1);
}

const now = Date.now();
let plan;
try {
  plan = preparerImport(texte, { nomFichier: basename(fichier), now, uid: 'controle-a-blanc', importExistant: false });
} catch (e) {
  console.error(`Import impossible : ${messageErreurImport(e)}`);
  process.exit(1);
}

console.log('\n================ APERÇU (rien n\'est écrit) ================\n');
console.log(texteRapport(plan, { maxLignes }));

const c = plan.collections;
let ecartDette = false;

// ------------------------------------------------------------------ dettes clients
console.log('\n================ DETTES CLIENTS ================\n');
const recalc = soldesClients(c.clients ?? [], c.operations ?? [], c.ventes ?? [], c.encaissements ?? []);
let detteAncienne = 0;
let avanceAncienne = 0;
let detteNouvelle = 0;
let avanceNouvelle = 0;
const ecartsClients = [];
for (const cl of c.clients ?? []) {
  const ancien = cl.soldeDzd; // ancien `unpaid` arrondi (soldeDzd importé)
  const nouveau = recalc.get(cl.id) ?? 0; // formule du nouveau CRM sur les documents importés
  if (ancien > 0) detteAncienne += ancien; else avanceAncienne += -ancien;
  if (nouveau > 0) detteNouvelle += nouveau; else avanceNouvelle += -nouveau;
  if (ancien !== nouveau) ecartsClients.push({ nom: cl.nom, ancien, nouveau });
}
console.log(ligne('Reste à encaisser', detteAncienne, detteNouvelle));
console.log(ligne('Avances clients', avanceAncienne, avanceNouvelle));
if (ecartsClients.length) {
  ecartDette = true;
  console.log(`\n  ${ecartsClients.length} client(s) dont le solde recalculé diffère :`);
  for (const e of ecartsClients.slice(0, maxLignes)) console.log(`   • ${e.nom} : ancien ${da(e.ancien)}, nouveau ${da(e.nouveau)}`);
} else {
  console.log('\n  Chaque client retrouve exactement son ancien solde (alignement §10.5).');
}

// ------------------------------------------------------------------ caisses
console.log('\n================ CAISSES ================\n');
const o = plan.ouvertureCaisses;
if (plan.format === 'N') {
  console.log(`  Restauration : caisses au ${o.depuis} = liquide ${da(o.liquideDzd)}, BaridiMob ${da(o.baridimobDzd)}, USDT ${usd(o.usdtCents)}`);
} else {
  const anc = plan.rapport.anciennesCaisses;
  console.log('  Solde d\'ouverture repris (= solde affiché par l\'ancien CRM) :');
  console.log(ligne('Liquide', anc.liquideDzd, o.liquideDzd));
  console.log(ligne('BaridiMob / CCP', anc.baridimobDzd, o.baridimobDzd));
  console.log(ligne('USDT', anc.usdtCents, o.usdtCents, usd));

  // Contre-épreuve : les documents importés comptés comme des lignes du nouveau CRM (§6.2),
  // sans nouveau départ, plus les ajustements manuels de l'ancien CRM.
  const { donnees } = detecterFormat(JSON.parse(texte.charCodeAt(0) === 0xfeff ? texte.slice(1) : texte), { texte, nomFichier: basename(fichier) });
  const base = nettoyer(donnees, plan.format).base;
  const manuel = base.manualBalances;
  const commeApp = (l) => (l ?? []).map((d) => ({ ...d, source: 'app' }));
  const s = soldes({ liquide: arrondi(nombre(manuel.liquide)), baridimob: arrondi(nombre(manuel.baridimob)), usdt: arrondi(nombre(manuel.usdt) * 100) },
    lignesCaisse({ encaissements: commeApp(c.encaissements), depenses: commeApp(c.depenses), achatsUsd: commeApp(c.achatsUsd), operations: commeApp(c.operations) }, { depuis: null }));
  const brut = anciennesCaisses({ ...base, ext: { ...base.ext, ledgerStart: null } });
  console.log('\n  Contre-épreuve (tout l\'historique, sans « nouveau départ ») : ancien calcul vs règles du nouveau CRM');
  console.log(ligne('Liquide', arrondi(brut.liquide), s.liquide));
  console.log(ligne('BaridiMob / CCP', arrondi(brut.baridimob), s.baridimob));
  console.log(ligne('USDT', arrondi(brut.usdt * 100), s.usdt, usd));
  console.log('  Un écart ici n\'affecte pas l\'ouverture. Causes connues : paiement de vente « ccp » (ancien : liquide,');
  console.log('  nouveau : BaridiMob, D2), moyen « RedotPay », frais en USDT sans taux (repris en liquide), arrondis USDT,');
  console.log('  montants invalides écartés, documents d\'un client disparu.');
  if (base.ext.ledgerStart) console.log(`  Nouveau départ de l'ancien CRM détecté (${base.ext.ledgerStart.date}) : seule l'ouverture ci-dessus fait foi.`);
}

// ------------------------------------------------------------------ chiffre d'affaires (information)
console.log('\n================ CHIFFRE D\'AFFAIRES (tout l\'historique) ================\n');
const r = resultatPeriode({ operations: c.operations ?? [], ventes: c.ventes ?? [], depenses: c.depenses ?? [] }, null, null);
console.log(`  CA ${da(r.caDzd)} · coût ${da(r.coutDzd)} · dépenses ${da(r.depensesDzd)} · résultat ${da(r.resultatDzd)}`);
console.log(`  ${fmt(r.nbSponsoring)} sponsorings réalisés, ${fmt(r.nbVentes)} ventes studio / shooting`);

if (enJson) {
  console.log('\n================ RAPPORT JSON ================\n');
  console.log(JSON.stringify(plan.rapport, null, 2));
}

console.log(`\nContrôle terminé : ${ecartDette ? 'ÉCART DE DETTE À EXAMINER' : 'dettes alignées'}. Rien n'a été écrit.`);
process.exit(ecartDette ? 2 : 0);
