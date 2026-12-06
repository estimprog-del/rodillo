/**
 * locales/fr.js - Diccionario en francés (próximo idioma adicional a activar).
 * Estructura: claves planas por dominio con separadores "." (ej: "toast.workoutLoaded").
 */

const fr = {
  app: {
    name: "Rodillo Interactif",
    tagline: "Laboratoire d'entraînement interactif",
  },
  nav: {
    dashboard: "Tableau",
    routes: "Itinéraires",
    workouts: "Entraînements",
    help: "Aide",
    stats: "Stats",
    history: "Historique",
    connections: "Connexions",
    settings: "Paramètres",
    user: "Profil",
  },
  toast: {
    fileInvalid:
      "Erreur : le fichier n'est pas valide ou est corrompu. Assurez-vous qu'il contient des données de route.",
    fileInvalidType: "Veuillez sélectionner un fichier valide (.gpx ou .tcx).",
    workoutLoaded: "Entraînement chargé : {{name}}",
    needSensor:
      "Au moins un capteur (rouleau intelligent, capteur de cadence, capteur de vitesse) doit être connecté ou le Rouleur Virtuel doit être activé pour démarrer des entraînements interactifs.",
    noWorkoutSelected:
      "Sélectionnez d'abord un entraînement ERG ou importez-en un .zwo/.erg.",
    noWorkoutSelectedErg: "Sélectionnez d'abord un entraînement ERG.",
    dbError: "La base de données des entraînements n'a pas pu être initialisée.",
    fullscreenUnsupported: "Le navigateur ne permet pas le plein écran sur cet appareil.",
    virtualGearsDisabled: "Les marottes virtuelles sont désactivées. Activez-les dans les Paramètres.",
    map3dNotConfigured: "La carte 3D n'est pas configurée : clé MapTiler manquante.",
    mapAuthError: "Erreur d'autorisation de la carte 3D. Vérifiez la clé MapTiler.",
    exportManualNoRoute: "Les séances manuelles n'ont pas d'itinéraire GPS à exporter.",
    exportNoValidRoute: "Cette séance ne contient pas de coordonnées GPS valides à exporter.",
    exportNoTelemetryError: "Erreur : aucune donnée de télémétrie valide à exporter.",
    exportNoTelemetryData: "Cette séance ne possède pas de données de télémétrie exportables.",
    exportFitFailed: "Le fichier FIT n'a pas pu être généré pour cette séance.",
    exportCsvFailed: "Le fichier CSV n'a pas pu être généré pour cette séance.",
    mapeoSaved: "Mappage enregistré",
    mandoRestored: "Les deux manettes sont restaurées",
    workoutDeleted: "Entraînement supprimé avec succès",
    confirmDeleteWorkout: "Êtes-vous sûr de vouloir supprimer cet entraînement ?",
    routeNameEmpty: "Le nom de l'itinéraire ne peut pas être vide.",
    routeRenameFailed: "Le nom de l'itinéraire n'a pas pu être modifié.",
    sessionNoReusableCopy: "Cette séance ne contient pas de copie réutilisable de l'itinéraire.",
    routeLoadFailed: "L'itinéraire sélectionné n'a pas pu être chargé.",
    sessionNotFound: "La séance sélectionnée est introuvable.",
    summaryOpenFailed: "Le résumé de séance n'a pas pu être ouvert.",
    sessionRecovered: "Séance récupérée avec succès.",
    ftpUpdated: "FTP mis à jour à {{ftp}} W",
    ftpKept: "Le FTP précédent est conservé.",
  },
  workout: {
    warmupActivated: "⏱️ Échauffement à allure basse de 5 min activé (0% en attente)",
    warmupFinished: "🚀 Échauffement terminé ! Démarrage du tranche...",
    routeCompleted: "🧘 Parcours terminé ! Échauffement bas de 5 min (0% en attente).",
    freewheeling: "Vitesse simulée en descente activée (freewheeling).",
    cooldownCompleted: "✅ Retour au calme terminé. Enregistrement de la séance...",
  },
  backup: {
    downloadSuccess: "Sauvegarde téléchargée avec succès.",
  },
  voice: {
    automatic: "Automatique (espagnol)",
    pinganilloConnected: "Pinganillo connecté, prêt à rouler.",
    blockNew: "Nouveau bloc : {{dur}} min à {{watts}} W.",
    blockRecovery: "Récupération, baisse d'intensité.",
    rampAhead: "Attention, en {{dist}}m rampe du {{pct}}%, préparez le développement.",
    crested: "Tu as atteint le sommet, récupère les jambes.",
    clickNoPulse: "Commande {{side}} sans réponse. Si ce n'est pas le cas, ouvre Zwift une fois par jour pour débloquer le Click.",
  },
  hud: {
    powerTarget: "Puissance cible",
    changeToPending: "Passer au mode repos (%)",
    pending: "Repos",
    changeToErg: "Passer au mode ERG (W)",
  },
};

export default fr;
