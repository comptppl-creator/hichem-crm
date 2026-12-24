// Jeu INVENTÉ au format de l'ancien CRM (répétition d'import). Aucune donnée réelle.
// Le corrigé (`verite`) est calculé ici, au fil de la génération, SANS aucune fonction de src/import :
// c'est ce qui permet de vérifier l'import au lieu de le recopier.

export function genererJeu({ graine = 27, nbClients = 5000, nouveauDepart = false } = {}) {
  let g = graine >>> 0;
  const alea = () => { g = (g + 0x6D2B79F5) >>> 0; let t = g; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const entre = (a, b) => a + Math.floor(alea() * (b - a + 1));
  const un = (l) => l[entre(0, l.length - 1)];
  const chance = (p) => alea() < p;

  const DEPART = '2026-12-01';   // « nouveau départ comptable » : au milieu des mouvements
  const departMs = Date.UTC(2026, 10, 1, 8);
  const departAt = Date.UTC(2026, 11, 1);
  const jour = () => { const m = chance(0.5) ? 11 : 12; return `2026-${m}-${String(entre(1, m === 11 ? 30 : 20)).padStart(2, '0')}`; };
  const ms = (j) => Date.parse(`${j}T11:00:00Z`);
  const R = 250;

  const verite = {
    unpaid: new Map(),                       // id client → solde de l'ancien CRM (DA, non arrondi)
    caisses: { liquide: 0, baridimob: 0, usdt: 0 },
    ca: 0, nbSponsoring: 0, nbVentesStudio: 0, ventesStudio: 0,
    encaisse: 0, fraisDzd: 0, paieDzd: 0, achatsUsdCents: 0, achatsDzd: 0, avancesSalaire: 0,
    attente: { nb: 0, dzd: 0, usd: 0, ids: [] },   // to-do non payées (ou payées par avance), pas encore faites
    probleme: { nb: 0, usd: 0, ids: [] },
    sponsorsOuverts: { actifs: 0, joursDzd: 0 },
  };
  const du = (id, v) => verite.unpaid.set(id, (verite.unpaid.get(id) ?? 0) + v);
  // ancien « nouveau départ » : seuls les mouvements depuis le départ comptent, sur une ouverture saisie
  const ouverture = { liquide: 150000, baridimob: -20000, usdt: 800 };
  const manuel = { liquide: -3500, baridimob: 1200.5, usdt: 12.34 };
  const compte = (acc, date, inn, out) => { if (nouveauDepart && date < DEPART) return; verite.caisses[acc] += inn - out; };
  if (nouveauDepart) for (const a of Object.keys(ouverture)) verite.caisses[a] += ouverture[a];
  for (const a of Object.keys(manuel)) verite.caisses[a] += manuel[a];
  const argent = (acc, date, inn, out) => compte(acc, date, acc === 'usdt' ? inn / R : inn, acc === 'usdt' ? out / R : out);

  const employees = [
    { id: 'emp_1', name: 'Employe Fictif A', username: 'fa', salary: 45000, active: true, password: 'fictif' },
    { id: 'emp_2', name: 'Employe Fictif B', username: 'fb', salary: 42000, active: true },
    { id: 'emp_3', name: 'Employe Fictif C', username: 'fc', salary: 40000, active: true },
    { id: 'emp_4', name: 'Stagiaire Fictif', username: 'stag', salary: 20000, active: false },
  ];
  const offers = [1, 2, 3, 4, 5].map((i) => ({ id: `offer_${i}`, name: `Pack fictif ${i}`, priceDzd: i * 4000, costPerUnit: i * 10, duration: '7' }));
  const adAccounts = [1, 2, 3].map((i) => ({ id: `act_${i}`, name: `Compte pub fictif ${i}`, platform: i === 3 ? 'tiktok' : 'meta', balance: 10 * i }));

  const clients = [];
  for (let i = 0; i < nbClients; i++) {
    const id = `client_${String(i).padStart(5, '0')}`;
    const jumeau = i > 10 && chance(0.04) ? clients[entre(0, i - 1)] : null;   // doublons : même nom et/ou téléphone
    const c = {
      id, createdAt: departMs + i, updatedAt: departMs + i,
      name: jumeau ? (chance(0.5) ? jumeau.name : jumeau.name.toUpperCase()) : (chance(0.05) ? `زبون تجريبي ${i}` : `Client Fictif ${i}`),
      phone: jumeau && chance(0.6) ? jumeau.phone : `0550${String(100000 + i)}`,
    };
    if (chance(0.1)) c.debtStartDate = jour();
    clients.push(c);
    verite.unpaid.set(id, 0);
  }

  const transactions = []; const payments = []; const todoTransactions = [];
  let n = 0;
  const methodes = [['Cash', 'liquide'], ['BaridiMob', 'baridimob'], ['ccp', 'baridimob'], ['virement', 'baridimob'], ['usdt', 'usdt'], ['RedotPay', 'liquide'], ['', 'liquide']];
  const prixAlea = () => (chance(0.05) ? entre(1000, 30000) + 0.5 : entre(1, 60) * 500);

  for (const c of clients) {
    const nbTx = chance(0.15) ? 0 : entre(1, chance(0.05) ? 30 : 7);
    for (let k = 0; k < nbTx; k++) {
      const date = jour(); const id = `tx_${++n}`;
      const prix = prixAlea(); const usd = entre(5, 120) + (chance(0.1) ? 0.55 : 0);
      const paid = chance(0.45);
      const paidAccount = paid ? un(['liquide', 'liquide', 'baridimob', 'usdt', 'avance', 'ccp', null]) : null;
      const status = un(['active', 'active', 'completed', 'completed', 'problem', undefined]);
      transactions.push({ id, clientId: c.id, clientName: c.name, offerId: `offer_${entre(1, 5)}`, offerName: 'Pack fictif', priceDzd: prix, amount: usd, paid, paidAccount, status, date, createdAt: ms(date) + n, customDurationDays: 7, buyRate: R, employeeName: un(['Employe Fictif A', 'Employe Fictif B', 'Inconnu']) });
      if (status !== 'problem') { verite.ca += prix; verite.nbSponsoring += 1; if (!paid || paidAccount === 'avance') du(c.id, prix); }
      else { verite.probleme.nb += 1; verite.probleme.usd += usd; verite.probleme.ids.push({ id, usd, date }); }
      if (paid && paidAccount !== 'avance') argent(paidAccount === 'baridimob' ? 'baridimob' : paidAccount === 'usdt' ? 'usdt' : 'liquide', date, prix, 0);
      if (status !== 'problem' && status !== 'completed') compte('usdt', date, 0, usd);
    }
    // paiements : parfois plus que la dette → avance
    const nbPay = chance(0.5) ? entre(1, 3) : 0;
    for (let k = 0; k < nbPay; k++) {
      const date = jour(); const id = `pay_${++n}`; const [method, acc] = un(methodes);
      const amount = chance(0.05) ? entre(20, 80) * 1000 : entre(1, 30) * 500;
      payments.push({ id, clientId: c.id, clientName: c.name, amount, method, date, createdAt: ms(date) + n });
      du(c.id, -amount); verite.encaisse += amount;
      argent(acc, date, amount, 0);
    }
    if (chance(0.05)) {   // commandes « à faire » : absentes de la dette de l'ancien CRM tant qu'elles ne sont pas validées
      const date = jour(); const id = `todo_${++n}`; const prix = entre(2, 20) * 500; const usd = entre(5, 40);
      const paid = chance(0.3); const paidAccount = paid ? un(['liquide', 'baridimob', 'avance']) : null;
      todoTransactions.push({ id, clientId: c.id, clientName: c.name, offerName: 'Pack fictif', priceDzd: prix, amount: usd, paid, paidAccount, status: 'pending', date, createdAt: ms(date) + n, buyRate: R });
      verite.ca += prix;
      if (!paid || paidAccount === 'avance') { verite.attente.nb += 1; verite.attente.dzd += prix; }
      verite.attente.ids.push({ id, usd, prix, impayee: !paid || paidAccount === 'avance', clientId: c.id });
      if (paid && paidAccount !== 'avance') argent(paidAccount, date, prix, 0);
    }
  }

  // sponsors ouverts : jours facturés directement dans la dette, sauf ceux déjà regroupés en transaction tx-os-
  const openSponsors = []; const openSponsorDays = [];
  for (let i = 0; i < 40; i++) {
    const c = clients[entre(0, nbClients - 1)]; const sid = `os_${i}`;
    openSponsors.push({ id: sid, clientId: c.id, status: 'active', dailyBudget: 10 }); verite.sponsorsOuverts.actifs += 1;
    for (let d = 1; d <= entre(2, 12); d++) {
      const dzd = 2700;
      openSponsorDays.push({ id: `osd_${sid}_${d}`, sponsorId: sid, clientId: c.id, dzd, usd: 10, rate: 270 });
      du(c.id, dzd); verite.sponsorsOuverts.joursDzd += dzd;
    }
  }
  // liens du site studio : reste dû compté dans la dette ancienne
  const studioSiteLinks = [];
  for (let i = 0; i < 30; i++) {
    const c = clients[entre(0, nbClients - 1)]; const charge = entre(4, 20) * 500;
    studioSiteLinks.push({ id: `lnk_${i}`, clientId: c.id, charge }); du(c.id, charge);
  }

  // studio : versements = ventes + encaissements, sans effet sur la dette
  const studioBookings = []; const productShoots = [];
  for (let i = 0; i < 400; i++) {
    const c = clients[entre(0, nbClients - 1)]; const date = jour(); const prix = entre(6, 30) * 500;
    const verse = chance(0.5) ? prix : prix / 2; const account = un(['liquide', 'baridimob', 'ccp']);
    const shoot = i % 3 === 0;
    const pays = [{ amount: verse, date, account, ts: ms(date) }];
    const base = { id: `${shoot ? 'shoot' : 'bk'}_${i}`, clientId: c.id, clientName: c.name, price: prix, payments: pays };
    if (shoot) productShoots.push({ ...base, product: 'Produit fictif', deliveryDate: date, status: 'done' });
    else studioBookings.push({ ...base, date, start: `${9 + (i % 9)}:00`, durationMin: 60, status: 'done' });
    verite.ca += verse; verite.ventesStudio += verse; verite.nbVentesStudio += 1; verite.encaisse += verse;
    argent(account === 'baridimob' ? 'baridimob' : 'liquide', date, verse, 0);
  }

  const expenses = []; const usdPurchases = []; const usdtExpenses = []; const employeePayments = []; const advances = [];
  for (let i = 0; i < 1500; i++) {
    const date = jour(); const amount = entre(1, 40) * 250; const account = un(['liquide', 'liquide', 'baridimob']);
    expenses.push({ id: `exp_${i}`, date, amount, account, category: un(['Loyer', 'Transport', 'Matériel', 'Divers']), label: 'Frais fictif', createdAt: ms(date) + i });
    verite.fraisDzd += amount; argent(account, date, 0, amount);
  }
  for (let i = 0; i < 600; i++) {
    const date = jour(); const amount = entre(50, 500); const rate = entre(235, 260); const dzdAccount = un(['liquide', 'baridimob']);
    usdPurchases.push({ id: `usd_${i}`, date, amount, rate, totalDzd: amount * rate, dzdAccount, createdAt: ms(date) + i });
    verite.achatsUsdCents += amount * 100; verite.achatsDzd += amount * rate;
    compte(dzdAccount, date, 0, amount * rate); compte('usdt', date, amount, 0);
  }
  for (let i = 0; i < 100; i++) {
    const date = jour(); const amount = entre(2, 40);
    usdtExpenses.push({ id: `dep_usdt_${i}`, date, amount, buyRate: R, note: 'Dépense fictive', createdAt: ms(date) + i });
    verite.fraisDzd += amount * R; compte('usdt', date, 0, amount);
  }
  for (let i = 0; i < 24; i++) {
    const e = employees[i % 3]; const date = `2026-${i % 2 ? '11' : '12'}-05`; const amount = e.salary; const paid = i % 8 !== 7;
    const p = { id: `ep_${i}`, employeeId: e.id, type: 'salaire', amount, paid, date, period: date.slice(0, 7), method: 'liquide', createdAt: ms(date) + i };
    employeePayments.push(p);
    if (!paid) continue;
    verite.paieDzd += amount;
    if (i % 4 === 0) {   // paie avec frais lié : ne doit compter qu'une fois
      expenses.push({ id: `exp_pay_${p.id}`, date, amount, account: 'liquide', category: 'Salaire', createdAt: p.createdAt });
      argent('liquide', date, 0, amount);
    } else argent('liquide', date, 0, amount);
  }
  for (let i = 0; i < 6; i++) { const e = employees[i % 3]; advances.push({ id: `adv-${i}`, employeeId: e.id, amount: 10000, months: 2, startMonth: '2026-12' }); verite.avancesSalaire += 10000; }

  for (const c of clients) c.unpaid = verite.unpaid.get(c.id);

  const donnees = {
    clients, offers, transactions, todoTransactions, payments, usdPurchases, expenses, usdtExpenses, employees, employeePayments, adAccounts,
    recurringExpenses: [{ id: 'rec_loyer', label: 'Loyer fictif', amount: 30000, account: 'liquide' }],
    absences: [{ id: 'abs_1', employeeId: 'emp_1', date: '2026-12-02' }],
    openSponsors, openSponsorDays, studioSiteLinks, manualBalances: manuel,
    globalConfig: { rates: { buy: 250, sell: 270 }, redotpay: { rate: R }, ext: { advances, studioBookings, productShoots,
      ...(nouveauDepart ? { ledgerStart: { date: DEPART, at: departAt, opening: ouverture } } : {}) } },
    currentTab: 'x', sync: {},
  };
  return { texte: JSON.stringify(donnees), verite };
}
