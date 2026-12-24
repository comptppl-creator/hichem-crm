#!/usr/bin/env node
// RESTAURATION d'une sauvegarde du CRM (docs/sauvegarde-restauration.md).
// Sans --ecrire : SIMULATION (compare le fichier à la base, n'écrit rien).
//
//   Émulateur : node tools/restaurer-sauvegarde.mjs fichier.json --emulateur [--ecrire] [--effacer-en-trop]
//   Vraie base : node tools/restaurer-sauvegarde.mjs fichier.json --projet new-crm-2027 --cle cle.json
//                [--ecrire --confirmer "RESTAURER new-crm-2027"] [--effacer-en-trop]
//
// --effacer-en-trop : supprime aussi les documents absents du fichier (seulement dans les collections du fichier).
// Code de sortie : 0 = terminé (et vérifié si --ecrire), 1 = refus ou erreur, 2 = la base diffère après écriture.
// N'affiche que des noms de collections, des identifiants et des nombres (jamais de nom de client).
import { readFileSync } from 'node:fs';
import { createSign } from 'node:crypto';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { COLLECTIONS_SAUVEGARDE } from '../src/core/sauvegarde.js';

const LOT_DOCS = 300;
const LOT_OCTETS = 5_000_000;
const ID_SUR = /^[^/]{1,1500}$/;

class Refus extends Error {}

/** Valeur JSON de la sauvegarde → valeur Firestore (API REST). `ts` : horodatages exacts par chemin. */
function versValeur(v, chemin, ts) {
  const t = ts.get(JSON.stringify(chemin));
  if (t) return { timestampValue: horodatage(t[0], t[1]) };
  if (v === null) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isSafeInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map((x, i) => versValeur(x, [...chemin, i], ts)) } };
  return { mapValue: { fields: versChamps(v, chemin, ts) } };
}
const versChamps = (o, chemin, ts) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, versValeur(x, [...chemin, k], ts)]));

function horodatage(secondes, nanos) {
  return new Date(secondes * 1000).toISOString().replace(/\.\d{3}Z$/, `.${String(nanos).padStart(9, '0')}Z`);
}

/** Forme canonique pour comparer : l'émulateur et Firestore omettent les listes et objets vides. */
function canonique(v) {
  if ('timestampValue' in v) {
    const [, base, frac = ''] = /^(.*?)(?:\.(\d+))?Z$/.exec(v.timestampValue);
    return { t: `${base}.${frac.padEnd(9, '0').slice(0, 6)}` }; // Firestore garde la microseconde
  }
  if ('arrayValue' in v) return { a: (v.arrayValue.values ?? []).map(canonique) };
  if ('mapValue' in v) return { m: canoniques(v.mapValue.fields ?? {}) };
  return v;
}
const canoniques = (champs) => Object.fromEntries(Object.entries(champs).map(([k, x]) => [k, canonique(x)]));

/** Lit et contrôle le fichier. Renvoie { collections: Map<nom, Map<id, fields>>, exporteLe }. */
export function lireSauvegarde(texte) {
  let s;
  try { s = JSON.parse(texte); } catch { throw new Refus('Fichier illisible : il est abîmé ou incomplet.'); }
  if (s?.format !== 'hichem-crm' || s.version !== 1 || !s.collections || typeof s.collections !== 'object') {
    throw new Refus('Ce fichier n\'est pas une sauvegarde de ce CRM.');
  }
  const collections = new Map();
  for (const [nom, liste] of Object.entries(s.collections)) {
    if (!COLLECTIONS_SAUVEGARDE.includes(nom)) throw new Refus(`Collection inconnue dans le fichier : ${nom}.`);
    if (!Array.isArray(liste)) throw new Refus(`Collection illisible : ${nom}.`);
    const attendu = s.controle?.parCollection?.[nom];
    if (attendu !== undefined && attendu !== liste.length) {
      throw new Refus(`Fichier modifié ou incomplet : ${nom} contient ${liste.length} document(s) au lieu de ${attendu}.`);
    }
    const docs = new Map();
    for (const d of liste) {
      if (typeof d?.id !== 'string' || !ID_SUR.test(d.id) || d.id === '.' || d.id === '..' || docs.has(d.id)) {
        throw new Refus(`Identifiant absent, invalide ou en double dans ${nom}.`);
      }
      const { id, ...champs } = d;
      const ts = new Map((s.horodatages?.[`${nom}/${id}`] ?? []).map(([c, sec, nanos]) => [JSON.stringify(c), [sec, nanos]]));
      docs.set(id, versChamps(champs, [], ts));
    }
    collections.set(nom, docs);
  }
  return { collections, exporteLe: s.exporteLe, ancienFormat: !s.controle };
}

/** Jeton d'accès à partir d'une clé de compte de service (sans dépendance). */
export async function jetonDeCle(cle) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const iat = Math.floor(Date.now() / 1000);
  const url = 'https://oauth2.googleapis.com/token';
  const aSigner = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: cle.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: url, iat, exp: iat + 3600 })}`;
  const signature = createSign('RSA-SHA256').update(aSigner).sign(cle.private_key, 'base64url');
  const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${aSigner}.${signature}` }) });
  const j = await r.json();
  if (!j.access_token) throw new Refus(`Clé refusée par Google : ${j.error_description ?? j.error ?? r.status}`);
  return j.access_token;
}

function client({ origine, projet, jeton }) {
  const racine = `projects/${projet}/databases/(default)/documents`;
  async function appel(url, options = {}) {
    const r = await fetch(url, { ...options, headers: { authorization: `Bearer ${jeton}`, 'content-type': 'application/json' } });
    if (!r.ok) throw new Refus(`Firestore a répondu ${r.status} : ${(await r.text()).slice(0, 300)}`);
    return r.json();
  }
  return {
    nomDoc: (col, id) => `${racine}/${col}/${id}`,
    async lister(col) {
      const docs = new Map();
      let page = '';
      do {
        const j = await appel(`${origine}/v1/${racine}/${col}?pageSize=${LOT_DOCS}${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
        for (const d of j.documents ?? []) docs.set(d.name.slice(d.name.lastIndexOf('/') + 1), d.fields ?? {});
        page = j.nextPageToken;
      } while (page);
      return docs;
    },
    async ecrire(ecritures) {
      let lot = [];
      let octets = 0;
      const envoyer = async () => {
        if (lot.length) await appel(`${origine}/v1/${racine}:commit`, { method: 'POST', body: JSON.stringify({ writes: lot }) });
        lot = [];
        octets = 0;
      };
      for (const e of ecritures) {
        const n = JSON.stringify(e).length;
        if (lot.length >= LOT_DOCS || octets + n > LOT_OCTETS) await envoyer();
        lot.push(e);
        octets += n;
      }
      await envoyer();
    },
  };
}

async function comparer(base, collections) {
  const bilan = [];
  for (const [nom, voulu] of collections) {
    const actuel = await base.lister(nom);
    const creer = [];
    const remplacer = [];
    for (const [id, champs] of voulu) {
      if (!actuel.has(id)) creer.push(id);
      else if (!isDeepStrictEqual(canoniques(actuel.get(id)), canoniques(champs))) remplacer.push(id);
    }
    // Un lien de suivi révoqué n'est jamais supprimé (règles : delete interdit) et n'est pas dans la sauvegarde.
    const revoque = (id) => nom === 'trackingPublic' && actuel.get(id).actif?.booleanValue === false;
    bilan.push({ nom, creer, remplacer, enTrop: [...actuel.keys()].filter((id) => !voulu.has(id) && !revoque(id)), total: voulu.size });
  }
  return bilan;
}

function afficher(bilan) {
  console.log('Collection                  fichier  à créer  à remplacer  en trop');
  for (const b of bilan) {
    if (!b.total && !b.enTrop.length) continue;
    console.log(`${b.nom.padEnd(26)} ${String(b.total).padStart(8)} ${String(b.creer.length).padStart(8)} ${String(b.remplacer.length).padStart(12)} ${String(b.enTrop.length).padStart(8)}`);
  }
  const enTrop = bilan.flatMap((b) => b.enTrop.map((id) => `${b.nom}/${id}`));
  if (enTrop.length) console.log(`En trop dans la base (absents du fichier) : ${enTrop.slice(0, 30).join(', ')}${enTrop.length > 30 ? ', …' : ''}`);
}

async function main(argv) {
  const { values: o, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: {
      emulateur: { type: 'boolean' }, ecrire: { type: 'boolean' }, 'effacer-en-trop': { type: 'boolean' },
      projet: { type: 'string' }, cle: { type: 'string' }, confirmer: { type: 'string' },
    },
  });
  if (positionals.length !== 1 || (!o.emulateur && !o.projet)) {
    throw new Refus('Usage : node tools/restaurer-sauvegarde.mjs fichier.json (--emulateur | --projet P --cle cle.json) [--ecrire …]');
  }
  const { collections, exporteLe, ancienFormat } = lireSauvegarde(readFileSync(positionals[0], 'utf8'));

  let cible;
  if (o.emulateur) {
    const hote = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
    if (!/^(127\.0\.0\.1|localhost):\d+$/.test(hote)) throw new Refus('L\'émulateur doit être sur cet ordinateur.');
    const projet = o.projet ?? process.env.GCLOUD_PROJECT ?? 'demo-crm';
    if (!projet.startsWith('demo-')) throw new Refus('Avec --emulateur, le projet doit commencer par « demo- ».');
    cible = { origine: `http://${hote}`, projet, jeton: 'owner' };
  } else {
    if (o.ecrire && o.confirmer !== `RESTAURER ${o.projet}`) {
      throw new Refus(`Écriture sur la vraie base : ajoutez --confirmer "RESTAURER ${o.projet}".`);
    }
    if (!o.cle) throw new Refus('Il manque --cle cle.json (clé du compte de service).');
    const cle = JSON.parse(readFileSync(o.cle, 'utf8'));
    if (cle.project_id !== o.projet) throw new Refus(`La clé vise le projet ${cle.project_id}, pas ${o.projet}.`);
    cible = { origine: 'https://firestore.googleapis.com', projet: o.projet, jeton: await jetonDeCle(cle) };
  }
  const base = client(cible);

  console.log(`Sauvegarde du ${new Date(exporteLe).toISOString()} → projet ${cible.projet}${o.emulateur ? ' (émulateur)' : ''}`);
  const absentes = COLLECTIONS_SAUVEGARDE.filter((n) => !collections.has(n));
  if (absentes.length) console.log(`ATTENTION : fichier partiel, ces collections ne seront pas touchées : ${absentes.join(', ')}`);

  if (ancienFormat) console.log('ATTENTION : ANCIEN FORMAT de sauvegarde (incomplet, dates serveur non conservées). Préférez un fichier récent.');

  const bilan = await comparer(base, collections);
  afficher(bilan);
  if (!o.ecrire) {
    console.log('SIMULATION : rien n\'a été écrit. Ajoutez --ecrire pour restaurer.');
    return 0;
  }

  const ecritures = [];
  for (const b of bilan) {
    const voulu = collections.get(b.nom);
    for (const id of [...b.creer, ...b.remplacer]) ecritures.push({ update: { name: base.nomDoc(b.nom, id), fields: voulu.get(id) } });
    if (o['effacer-en-trop']) for (const id of b.enTrop) ecritures.push({ delete: base.nomDoc(b.nom, id) });
  }
  await base.ecrire(ecritures);
  console.log(`${ecritures.length} écriture(s) envoyée(s). Vérification…`);

  const apres = await comparer(base, collections);
  const ecarts = apres.reduce((n, b) => n + b.creer.length + b.remplacer.length + (o['effacer-en-trop'] ? b.enTrop.length : 0), 0);
  if (ecarts) {
    afficher(apres);
    console.error(`ÉCHEC : ${ecarts} différence(s) restent. Relancez la même commande.`);
    return 2;
  }
  console.log('RESTAURATION VÉRIFIÉE : chaque document du fichier est identique dans la base.');
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => {
    console.error(e instanceof Refus || e.code ? e.message : e);
    process.exitCode = 1;
  });
}
