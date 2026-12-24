// src/data/tableau-dirigeant.js — lectures du tableau de bord du dirigeant (ARCHITECTURE §52). Aucune écriture.
import { repos } from './repo.js';
import { chargerVerificationsRecentes } from './verifications.js';
import { chargerComptages } from './comptages-caisse.js';
import { chargerActiviteDuJour } from './activite.js';
import { listerUtilisateurs } from './utilisateurs.js';
import { ajouterJours } from '../core/dates.js';

export async function chargerTableauDirigeant(today) {
  const [operations, demandes, comptages, activite, utilisateurs] = await Promise.all([
    repos.operations.list({ where: [['statut', 'in', ['en_attente', 'lance', 'probleme']]] }),
    chargerVerificationsRecentes(),
    chargerComptages({ du: ajouterJours(today, -6), au: today }),
    chargerActiviteDuJour(today),
    listerUtilisateurs(),
  ]);
  return { operations, demandes, comptages, activite, utilisateurs };
}
