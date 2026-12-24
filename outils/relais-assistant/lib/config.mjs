// Lecture du fichier .env local (jamais committé) et contrôle des réglages.
const RE_SERVEUR = /^[A-Za-z0-9_-]{1,80}$/;

export function lireEnv(texte) {
  const env = {};
  for (const ligne of String(texte).split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=(.*)$/.exec(ligne);
    if (!m) continue;
    let v = m[2].trim();
    if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.endsWith(v[0])) v = v.slice(1, -1);
    env[m[1]] = v;
  }
  return env;
}

export function chargerConfig(env) {
  const requis = (nom) => {
    if (!env[nom]) throw new Error(`Réglage manquant dans le fichier .env : ${nom}`);
    return env[nom];
  };
  const serveur = (nom) => {
    const v = requis(nom);
    if (!RE_SERVEUR.test(v)) throw new Error(`${nom} : seulement des lettres, chiffres, _ et - (pas d'espace ni de virgule)`);
    return v;
  };
  const minutes = Number(env.RELAIS_DELAI_MINUTES ?? 5);
  return {
    email: requis('RELAIS_EMAIL'),
    motDePasse: requis('RELAIS_MOT_DE_PASSE'),
    serveurMeta: serveur('RELAIS_MCP_META'),
    serveurTiktok: serveur('RELAIS_MCP_TIKTOK'),
    claude: env.RELAIS_CLAUDE || 'claude',
    delaiMs: (minutes > 0 && minutes <= 30 ? minutes : 5) * 60_000,
  };
}
