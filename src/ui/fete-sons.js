// Sons de célébration, synthétisés avec la Web Audio API (aucun fichier audio).
//   preparerSon()                  à appeler dans un geste utilisateur (clic, touche)
//   jouerSon(niveau, { delai })    'tache' | 'jour' | 'semaine' | 'badge' ; delai en secondes
//   sonActif() / definirSonActif(bool)   réglage mémorisé, actif par défaut
//   couperSons()                   arrête ce qui joue
// Aucune de ces fonctions ne lève d'erreur ; sans Web Audio, elles ne font rien.

const CLE = 'hichem.fete.son';
const VOLUME = 0.8;
const PLAFOND = 0.7;          // crête maximale en sortie (≈ -3,1 dBFS), même si les sons se cumulent
const ATTENTE_MAX_MS = 400;   // au-delà, un son bloqué par le navigateur est abandonné

let contexte = null;
let sortie = null;
let memoire = null;           // réglage gardé ici si localStorage refuse l'écriture
let generation = 0;           // change à chaque coupure : annule les sons en attente
let derniereVariante = -1;
const enCours = new Set();    // { bus, sources, restantes }

export function sonActif() {
  if (memoire !== null) return memoire;
  try { return globalThis.localStorage?.getItem(CLE) !== '0'; } catch { return true; }
}

export function definirSonActif(actif) {
  const valeur = Boolean(actif);
  try {
    globalThis.localStorage.setItem(CLE, valeur ? '1' : '0');
    memoire = null;
  } catch {
    memoire = valeur;
  }
  if (!valeur) couperSons();
}

function obtenirContexte() {
  if (contexte && contexte.state !== 'closed') return contexte;
  const Contexte = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Contexte) return null;
  const nouveau = new Contexte();
  sortie = creerSortie(nouveau);
  contexte = nouveau;
  enCours.clear();
  return contexte;
}

function reprendre(ctx) {
  try {
    return Promise.resolve(ctx.resume()).catch(() => {});
  } catch {
    return Promise.resolve();
  }
}

export function preparerSon() {
  try {
    if (!sonActif()) return;
    const ctx = obtenirContexte();
    if (ctx && ctx.state !== 'running') reprendre(ctx);
  } catch { /* son indisponible */ }
}

export function jouerSon(niveau, { delai = 0 } = {}) {
  try {
    if (!Object.hasOwn(PARTITIONS, niveau) || !sonActif()) return;
    const ctx = contexte;
    if (!ctx || ctx.state === 'closed') return;
    if (ctx.state === 'running') { lancer(ctx, niveau, delai); return; }
    // Contexte pas encore réveillé : on ne programme rien (l'horloge est figée,
    // le son partirait bien plus tard). On ne joue que si la reprise est immédiate.
    const demande = Date.now();
    const gen = generation;
    reprendre(ctx).then(() => {
      try {
        if (ctx.state === 'running' && gen === generation && sonActif()
          && Date.now() - demande <= ATTENTE_MAX_MS) lancer(ctx, niveau, delai);
      } catch { /* son indisponible */ }
    });
  } catch { /* son indisponible */ }
}

function lancer(ctx, niveau, delai) {
  const attente = Number.isFinite(delai) ? Math.min(Math.max(delai, 0), 10) : 0;
  let variante = 0;
  if (niveau === 'tache') {
    // jamais deux fois de suite les mêmes notes
    variante = Math.floor(Math.random() * (NOTES_TACHE.length - 1));
    if (variante >= derniereVariante) variante += 1;
    variante %= NOTES_TACHE.length;
    derniereVariante = variante;
  }
  const { bus, sources } = planifierSon(ctx, sortie, niveau, ctx.currentTime + 0.01 + attente, variante);
  const son = { bus, sources, restantes: sources.length };
  enCours.add(son);
  for (const source of sources) {
    source.onended = () => {
      son.restantes -= 1;
      if (son.restantes > 0) return;
      enCours.delete(son);
      try { bus.disconnect(); } catch { /* déjà débranché */ }
    };
  }
}

export function couperSons() {
  generation += 1;
  for (const { bus, sources } of enCours) {
    try {
      const t = contexte.currentTime;
      // fondu très court pour éviter un clic
      bus.gain.setValueAtTime(1, t);
      bus.gain.linearRampToValueAtTime(0, t + 0.03);
      for (const source of sources) source.stop(t + 0.035);
      if (contexte.state !== 'running') bus.disconnect();
    } catch { /* déjà arrêté */ }
  }
  enCours.clear();
}

// ---------- Synthèse (utilisable avec n'importe quel contexte, dont OfflineAudioContext) ----------

// Gain général puis limiteur doux : linéaire jusqu'à 0,5, jamais au-dessus de PLAFOND.
export function creerSortie(ctx) {
  const volume = ctx.createGain();
  volume.gain.value = VOLUME;
  const limiteur = ctx.createWaveShaper();
  const courbe = new Float32Array(2049);
  const genou = 0.5;
  const marge = PLAFOND - genou;
  for (let i = 0; i < courbe.length; i += 1) {
    const x = (i / (courbe.length - 1)) * 2 - 1;
    const a = Math.abs(x);
    courbe[i] = a <= genou ? x : Math.sign(x) * (genou + marge * Math.tanh((a - genou) / marge));
  }
  limiteur.curve = courbe;
  volume.connect(limiteur);
  limiteur.connect(ctx.destination);
  return volume;
}

// Une note : attaque linéaire, extinction exponentielle, retour exact à zéro.
function note(v, { f, debut, duree, niveau, forme = 'sine', attaque = 0.008, tenue = 0, desaccord = 0, filtre = 0 }) {
  const { ctx, bus, t0, sources } = v;
  const t = t0 + debut;
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = forme;
  osc.frequency.setValueAtTime(f, t);
  if (desaccord) osc.detune.setValueAtTime(desaccord, t);
  env.gain.value = 0;
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(niveau, t + attaque);
  if (tenue) env.gain.linearRampToValueAtTime(niveau * 0.7, t + attaque + tenue);
  env.gain.exponentialRampToValueAtTime(niveau * 0.01, t + duree - 0.012);
  env.gain.linearRampToValueAtTime(0, t + duree);
  let entree = env;
  if (filtre) {
    const passeBas = ctx.createBiquadFilter();
    passeBas.type = 'lowpass';
    passeBas.frequency.value = filtre;
    passeBas.connect(env);
    entree = passeBas;
  }
  osc.connect(entree);
  env.connect(bus);
  osc.start(t);
  osc.stop(t + duree + 0.01);
  sources.push(osc);
}

// Paires de notes montantes (Hz), douces et dans la même couleur.
const NOTES_TACHE = [
  [587.33, 880.00],   // ré – la
  [659.25, 987.77],   // mi – si
  [554.37, 880.00],   // do# – la
  [739.99, 987.77],   // fa# – si
];

const PARTITIONS = {
  // Deux petites touches de bois, discrètes.
  tache(v, variante) {
    const [a, b] = NOTES_TACHE[variante % NOTES_TACHE.length];
    [[a, 0, 0.22], [b, 0.085, 0.36]].forEach(([f, debut, duree]) => {
      note(v, { f, debut, duree, niveau: 0.16 });
      note(v, { f: f * 4, debut, duree: 0.07, niveau: 0.018, attaque: 0.004 });
    });
  },
  // Appel en ré majeur puis accord tenu, timbre chaud et cuivré.
  jour(v) {
    [[440.00, 0], [587.33, 0.13], [659.25, 0.26]].forEach(([f, debut]) => {
      note(v, { f, debut, duree: 0.26, niveau: 0.16, forme: 'triangle' });
      note(v, { f, debut, duree: 0.22, niveau: 0.05, forme: 'sawtooth', filtre: 2200 });
    });
    [587.33, 739.99, 880.00].forEach((f) => {
      note(v, { f, debut: 0.44, duree: 1.06, niveau: 0.09, forme: 'triangle', attaque: 0.02, tenue: 0.35 });
      note(v, { f, debut: 0.44, duree: 0.95, niveau: 0.028, forme: 'sawtooth', attaque: 0.03, tenue: 0.3, filtre: 2400, desaccord: 6 });
    });
    note(v, { f: 146.83, debut: 0.44, duree: 1.0, niveau: 0.16, attaque: 0.02, tenue: 0.3 });
    note(v, { f: 1174.66, debut: 0.54, duree: 0.8, niveau: 0.06 });
  },
  // Harpe montante en fa, deux accords qui s'ouvrent vers do, clochettes.
  semaine(v) {
    [349.23, 440.00, 523.25, 659.25, 783.99, 880.00, 1046.50].forEach((f, i) => {
      note(v, { f, debut: i * 0.075, duree: 0.55, niveau: 0.11, forme: 'triangle', attaque: 0.006 });
    });
    const nappe = (frequences, debut, duree, tenue) => frequences.forEach((f) => {
      [-7, 7].forEach((desaccord) => {
        note(v, { f, debut, duree, tenue, desaccord, niveau: 0.035, forme: 'sawtooth', attaque: 0.09, filtre: 1800 });
      });
      note(v, { f, debut, duree, tenue, niveau: 0.05, attaque: 0.06 });
    });
    nappe([392.00, 493.88, 587.33], 0.55, 0.55, 0.25);
    nappe([392.00, 523.25, 659.25, 783.99], 1.02, 1.18, 0.4);
    note(v, { f: 87.31 * 2, debut: 0.55, duree: 0.52, niveau: 0.12, attaque: 0.03 });
    note(v, { f: 130.81, debut: 1.02, duree: 1.15, niveau: 0.15, attaque: 0.03, tenue: 0.35 });
    [[1567.98, 1.10], [2093.00, 1.24], [1760.00, 1.38], [2637.02, 1.52]].forEach(([f, debut]) => {
      note(v, { f, debut, duree: 0.62, niveau: 0.05, attaque: 0.004 });
      note(v, { f: f * 2.76, debut, duree: 0.18, niveau: 0.01, attaque: 0.003 });
    });
  },
  // Scintillement bref, assez léger pour se superposer à un autre son.
  badge(v) {
    [1864.66, 2489.02, 2093.00, 3135.96, 3729.31].forEach((f, i) => {
      note(v, { f, debut: i * 0.055, duree: i === 4 ? 0.28 : 0.16, niveau: 0.075, attaque: 0.004 });
    });
  },
};

// Programme un son à l'instant t0 ; renvoie son bus et ses oscillateurs.
export function planifierSon(ctx, destination, niveau, t0, variante = 0) {
  const bus = ctx.createGain();
  bus.gain.value = 1;
  bus.connect(destination);
  const v = { ctx, bus, t0, sources: [] };
  PARTITIONS[niveau](v, variante);
  return { bus, sources: v.sources };
}
