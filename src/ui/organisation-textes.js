// Libellés (fr / ar) du planning, des problèmes et de la journée. Séparés de src/i18n pour ne pas toucher index.js ;
// voir docs/integration-lot9-10.md. `tl(cle, vars)` remplace {nom} comme t().
import { langue } from '../i18n/index.js';

const FR = {
  'planning.titre': 'Planning', 'problemes.titre': 'Problèmes', 'journee.titre': 'Ma journée', 'journee.equipe': 'Journée de l\'équipe',
  'poste.relation_client': 'Relation client', 'poste.controle': 'Contrôle', 'poste.production': 'Production', 'poste.repos': 'Repos',
  'repos.ferie': 'Férié', 'repos.vendredi': 'Repos du vendredi', 'repos.samedi': 'Samedi de repos',
  'fiche.titre': 'Ma fiche du jour', 'fiche.equipe': 'Fiche du jour', 'fiche.reste': '{n} à faire', 'fiche.finie': 'Tout est fait', 'fiche.qui': 'Qui répond aux messages ?',
  'fiche.sans': 'Pas de fiche aujourd\'hui.', 'fiche.hors_planning': 'Pas de fiche : votre poste n\'est pas encore au planning de cette semaine.', 'fiche.enregistree': 'Enregistré',
  'ligne.comptes_pub': '1. Comptes pub', 'ligne.rappels_clients': '2. Rappels clients', 'ligne.messages': '3. Messages',
  'ligne.sponsors_veille': '4. Sponsors de la veille', 'ligne.retour_clients': '5. Retour réel des clients',
  'ligne.lancement_modification': '6. Lancement / modification (selon la charge)', 'ligne.reverification': '7. Revérifier un collègue (jamais le mien)',
  'ligne.story': '8. Story + mise à la une', 'ligne.credits': '9. Crédits', 'ligne.sponsors_ouverts': '10. Sponsors ouverts',
  'ligne.fin_messages': 'Fin : stop messages à 16:00', 'ligne.fin_crm': 'Fin : CRM à jour', 'ligne.fin_passation': 'Fin : passation avant 16:30',
  'ligne.fin_soir': 'Fin : terminer avant 23:00',
  'liens.probleme': 'Signaler ou suivre un problème', 'liens.journee': 'Mi-journée et passation', 'liens.planning': 'Planning',
  'midi.titre': 'Rapport de 15:00', 'midi.avant': 'À envoyer à partir de 15:00.', 'midi.fait': 'Ce qui est fait', 'midi.reste': 'Ce qui reste',
  'midi.envoyer': 'Envoyer le rapport', 'midi.envoye': 'Rapport envoyé',
  'passation.titre': 'Passation au soir', 'passation.a': 'À qui', 'passation.notes': 'Notes', 'passation.envoyer': 'Envoyer la passation',
  'passation.envoyee': 'Envoyée à {nom}', 'passation.de': 'De {nom}', 'passation.lu': 'J\'ai lu', 'passation.confirmee': 'Lue par {nom}',
  'passation.attente': 'Pas encore lue', 'passation.problemes': 'Problèmes ouverts transmis : {n}',
  'pb.nouveau': 'Signaler un problème', 'pb.titre': 'Problème', 'pb.detail': 'Détail', 'pb.urgence': 'Urgence', 'pb.urgent': 'Urgent', 'pb.normal': 'Normal',
  'pb.signaler': 'Signaler', 'pb.resume': 'Ouverts : {ouverts} · urgents : {urgents} · en retard : {retard}', 'pb.aucun': 'Aucun problème.',
  'pb.retard': 'En retard', 'pb.note': 'Note', 'etat.nouveau': 'Nouveau', 'etat.en_cours': 'En cours', 'etat.en_attente': 'En attente', 'etat.resolu': 'Résolu',
  'pb.prendre': 'Je m\'en occupe', 'pb.attendre': 'En attente', 'pb.resoudre': 'Résolu', 'pb.par': 'Signalé par {nom}', 'pb.responsable': 'Suivi par {nom}',
  'sem.titre': 'Semaine du {du} au {au}', 'sem.avant': '← Semaine', 'sem.apres': 'Semaine →', 'sem.vide': 'Semaine pas encore remplie.',
  'sem.equipe': 'Équipe de la semaine', 'sem.erreur_double': 'La même personne est choisie à deux places.', 'sem.erreur_personnes': 'Choisissez une personne pour chaque rotation et pour la production.', 'sem.profil': 'Rotation {n}', 'sem.production': 'Toujours production', 'sem.soir': 'Équipe du soir {n}',
  'sem.enregistrer': 'Enregistrer la semaine', 'sem.changer': 'Réaffecter pour un jour', 'sem.jour': 'Jour', 'sem.personne': 'Personne',
  'sem.poste': 'Poste', 'sem.appliquer': 'Réaffecter', 'sem.reaffecte': 'réaffecté', 'sem.soir_court': 'soir',
  'ferie.titre': 'Jours fériés', 'ferie.date': 'Date', 'ferie.soir': 'Le soir travaille', 'ferie.jour': 'Le jour travaille', 'ferie.ajouter': 'Ajouter', 'ferie.retirer': 'Retirer', 'ferie.qui': 'Qui travaille ?',
  'commun.enregistre': 'Enregistré', 'commun.erreur': 'Non enregistré.', 'commun.virgule': ', ',
  'coll.planningSemaines': 'Semaines de planning', 'coll.planningFeries': 'Jours fériés', 'coll.problemes': 'Registre des problèmes',
  'coll.rapportsMidi': 'Rapports de 15:00', 'coll.passationsSoir': 'Passations au soir', 'coll.fichesJour': 'Fiches du jour',
  'sauvegarde.non_lues': 'Attention, non sauvegardé : {liste}.',
  'import.lots_refuses': 'Attention, non restauré : {liste}.',
};

const AR = {
  'planning.titre': 'جدول العمل', 'problemes.titre': 'المشاكل', 'journee.titre': 'يومي', 'journee.equipe': 'يوم الفريق',
  'poste.relation_client': 'علاقة الزبائن', 'poste.controle': 'المراقبة', 'poste.production': 'الإنتاج', 'poste.repos': 'راحة',
  'repos.ferie': 'عطلة رسمية', 'repos.vendredi': 'راحة الجمعة', 'repos.samedi': 'سبت راحة',
  'fiche.titre': 'بطاقة يومي', 'fiche.equipe': 'بطاقة اليوم', 'fiche.reste': 'بقي {n}', 'fiche.finie': 'كل شيء منجز', 'fiche.qui': 'من يرد على الرسائل؟',
  'fiche.hors_planning': 'لا توجد بطاقة: منصبك غير مسجل بعد في جدول هذا الأسبوع.', 'fiche.sans': 'لا توجد بطاقة اليوم.', 'fiche.enregistree': 'تم الحفظ',
  'ligne.comptes_pub': '1. حسابات الإعلانات', 'ligne.rappels_clients': '2. تذكير الزبائن', 'ligne.messages': '3. الرسائل',
  'ligne.sponsors_veille': '4. سبونسورات الأمس', 'ligne.retour_clients': '5. الرد الحقيقي للزبائن',
  'ligne.lancement_modification': '6. إطلاق / تعديل (حسب العمل)', 'ligne.reverification': '7. مراجعة عمل زميل (ليس عملي)',
  'ligne.story': '8. ستوري + تثبيت', 'ligne.credits': '9. الديون', 'ligne.sponsors_ouverts': '10. السبونسورات المفتوحة',
  'ligne.fin_messages': 'النهاية: توقيف الرسائل 16:00', 'ligne.fin_crm': 'النهاية: النظام محدَّث', 'ligne.fin_passation': 'النهاية: التسليم قبل 16:30',
  'ligne.fin_soir': 'النهاية: قبل 23:00',
  'liens.probleme': 'الإبلاغ عن مشكلة أو متابعتها', 'liens.journee': 'منتصف اليوم والتسليم', 'liens.planning': 'جدول العمل',
  'midi.titre': 'تقرير 15:00', 'midi.avant': 'يُرسل ابتداءً من 15:00.', 'midi.fait': 'ما أُنجز', 'midi.reste': 'ما بقي',
  'midi.envoyer': 'إرسال التقرير', 'midi.envoye': 'تم إرسال التقرير',
  'passation.titre': 'التسليم للمساء', 'passation.a': 'إلى', 'passation.notes': 'ملاحظات', 'passation.envoyer': 'إرسال التسليم',
  'passation.envoyee': 'أُرسل إلى {nom}', 'passation.de': 'من {nom}', 'passation.lu': 'قرأت', 'passation.confirmee': 'قرأه {nom}',
  'passation.attente': 'لم يُقرأ بعد', 'passation.problemes': 'المشاكل المفتوحة المرسلة: {n}',
  'pb.nouveau': 'الإبلاغ عن مشكلة', 'pb.titre': 'المشكلة', 'pb.detail': 'التفاصيل', 'pb.urgence': 'الأولوية', 'pb.urgent': 'مستعجلة', 'pb.normal': 'عادية',
  'pb.signaler': 'إبلاغ', 'pb.resume': '{ouverts} مفتوحة · {urgents} مستعجلة · {retard} متأخرة', 'pb.aucun': 'لا توجد مشاكل.',
  'pb.retard': 'متأخرة', 'pb.note': 'ملاحظة', 'etat.nouveau': 'جديدة', 'etat.en_cours': 'قيد المعالجة', 'etat.en_attente': 'في الانتظار', 'etat.resolu': 'محلولة',
  'pb.prendre': 'أتكفل بها', 'pb.attendre': 'في الانتظار', 'pb.resoudre': 'محلولة', 'pb.par': 'أبلغ عنها {nom}', 'pb.responsable': 'يتابعها {nom}',
  'sem.titre': 'الأسبوع من {du} إلى {au}', 'sem.avant': '→ الأسبوع', 'sem.apres': 'الأسبوع ←', 'sem.vide': 'الأسبوع غير معبأ بعد.',
  'sem.equipe': 'فريق الأسبوع', 'sem.erreur_double': 'نفس الشخص مختار في منصبين.', 'sem.erreur_personnes': 'اختر شخصا لكل تناوب وللإنتاج.', 'sem.profil': 'التناوب {n}', 'sem.production': 'دائماً الإنتاج', 'sem.soir': 'فريق المساء {n}',
  'sem.enregistrer': 'حفظ الأسبوع', 'sem.changer': 'تغيير المنصب ليوم', 'sem.jour': 'اليوم', 'sem.personne': 'الشخص',
  'sem.poste': 'المنصب', 'sem.appliquer': 'تغيير', 'sem.reaffecte': 'مُغيَّر', 'sem.soir_court': 'مساء',
  'ferie.titre': 'أيام العطل', 'ferie.date': 'التاريخ', 'ferie.soir': 'المساء يعمل', 'ferie.jour': 'النهار يعمل', 'ferie.ajouter': 'إضافة', 'ferie.retirer': 'حذف', 'ferie.qui': 'من يعمل؟',
  'commun.enregistre': 'تم الحفظ', 'commun.erreur': 'لم يتم الحفظ.', 'commun.virgule': '، ',
  'coll.planningSemaines': 'أسابيع العمل', 'coll.planningFeries': 'أيام العطل', 'coll.problemes': 'سجل المشاكل',
  'coll.rapportsMidi': 'تقارير 15:00', 'coll.passationsSoir': 'تسليمات المساء', 'coll.fichesJour': 'بطاقات اليوم',
  'sauvegarde.non_lues': 'انتباه، لم يُحفظ: {liste}.',
  'import.lots_refuses': 'انتباه، لم يُسترجع: {liste}.',
};

export const TEXTES = Object.freeze({ fr: FR, ar: AR });

export function tl(cle, vars = {}) {
  const brut = (langue() === 'ar' ? AR[cle] : FR[cle]) ?? FR[cle] ?? cle;
  return brut.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}
