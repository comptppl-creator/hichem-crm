// Ce qui se vérifie avant de lancer le relais : un seul à la fois, claude présent, erreurs expliquées.
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * Verrou « un seul relais » : un tube nommé (Windows) que le système libère dès que le programme s'arrête,
 * même après une coupure de courant. Un fichier contenant le numéro du programme ne suffit pas : après un
 * redémarrage, Windows donne ce numéro à un autre programme. Renvoie null si le verrou est déjà pris.
 */
export function prendreVerrou(dossier, platform = process.platform) {
  const cle = createHash('sha256').update(resolve(dossier).toLowerCase()).digest('hex').slice(0, 16);
  const adresse = platform === 'win32' ? { path: `\\\\.\\pipe\\relais-crm-${cle}` }
    : platform === 'linux' ? { path: `\0relais-crm-${cle}` }
      : { host: '127.0.0.1', port: 40_000 + (parseInt(cle.slice(0, 4), 16) % 20_000) };
  return new Promise((ok, non) => {
    const serveur = createServer((c) => c.destroy());
    serveur.once('error', (e) => (e.code === 'EADDRINUSE' ? ok(null) : non(e)));
    serveur.listen(adresse, () => { serveur.unref(); ok(serveur); });
  });
}

/** L'installation Windows de Claude Code n'ajoute pas toujours son dossier au PATH. */
export function trouverClaude(nom, { platform = process.platform, home = homedir(), existe = existsSync } = {}) {
  if (nom !== 'claude' || platform !== 'win32') return nom;
  const installe = join(home, '.local', 'bin', 'claude.exe');
  return existe(installe) ? installe : nom;
}

/** `claude --version` : ne consomme rien, dit seulement si le programme se lance. */
export function claudeRepond(commande) {
  return new Promise((fin) => {
    const script = commande.endsWith('.mjs');
    try {
      const p = spawn(script ? process.execPath : commande, script ? [commande, '--version'] : ['--version'], { stdio: 'ignore', timeout: 30_000, windowsHide: true });
      p.on('error', () => fin(false));
      p.on('close', (code) => fin(code === 0));
    } catch { fin(false); }
  });
}

const REGLAGE_FAUX = /^auth\/(invalid-credential|invalid-login-credentials|invalid-email|wrong-password|user-not-found|user-disabled|missing-password|missing-email|operation-not-allowed)$/;

/** Vrai = relancer ne servira à rien (réglage à corriger). Tout le reste est réessayé. */
export function erreurDefinitive(e) {
  return REGLAGE_FAUX.test(String(e?.code ?? '')) || /compte assistant/.test(e?.message ?? '');
}

const EXPLICATIONS = [
  [REGLAGE_FAUX, 'e-mail ou mot de passe refusé : corrige le fichier .env'],
  [/network-request-failed|unavailable/, 'pas d\'internet'],
  [/too-many-requests/, 'trop d\'essais de connexion, nouvel essai plus tard'],
  [/permission-denied/, 'accès refusé par le CRM : vérifie que le compte assistant est toujours actif'],
  [/claude_introuvable/, 'Claude Code introuvable'],
  [/claude_erreur/, 'Claude est déconnecté ou la limite d\'utilisation est atteinte'],
  [/claude_trop_long/, 'Claude a mis trop de temps'],
  [/aucune_lecture|outil_indisponible|compte_inaccessible/, 'Claude n\'a rien pu lire : connecteurs ou noms du fichier .env'],
  [/campagne_introuvable/, 'campagne non trouvée'],
  [/plusieurs_candidates/, 'plusieurs campagnes possibles : lier la campagne dans le CRM'],
  [/devise_non_usd/, 'le compte publicitaire n\'est pas en dollars'],
];
export const expliquer = (code) => EXPLICATIONS.find(([re]) => re.test(code))?.[1] ?? code;
