// Journal local : un fichier par jour. Uniquement des identifiants et des codes (ni noms de clients, ni mots de passe).
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export function creerJournal(dossier) {
  mkdirSync(dossier, { recursive: true });
  return (message) => {
    const ligne = `${new Date().toISOString()} ${message}`;
    console.log(ligne);
    try { appendFileSync(join(dossier, `relais-${ligne.slice(0, 10)}.log`), `${ligne}\n`); } catch { /* disque plein : on continue */ }
  };
}
