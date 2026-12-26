export type LanguageCode = 'de' | 'en' | 'fr' | 'es' | 'it' | 'ru';

export interface LanguageOption {
  code: LanguageCode;
  label: string;
  nativeName: string;
}

export const LANGUAGES: readonly LanguageOption[] = [
  { code: 'de', label: 'DE', nativeName: 'Deutsch' },
  { code: 'en', label: 'EN', nativeName: 'English' },
  { code: 'fr', label: 'FR', nativeName: 'Français' },
  { code: 'es', label: 'ES', nativeName: 'Español' },
  { code: 'it', label: 'IT', nativeName: 'Italiano' },
  { code: 'ru', label: 'RU', nativeName: 'Русский' },
];

const LANG_STORAGE_KEY = 'apex_horizon_lang_v1';

export function loadLanguage(): LanguageCode {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'de';
    const raw = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (raw === 'de' || raw === 'en' || raw === 'fr' || raw === 'es' || raw === 'it' || raw === 'ru') {
      return raw;
    }
    return 'de';
  } catch {
    return 'de';
  }
}

export function saveLanguage(lang: LanguageCode): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // ignore quota errors
  }
}

export interface TranslationDict {
  common: {
    options: string;
    back: string;
    done: string;
    on: string;
    off: string;
    defaults: string;
    close: string;
    language: string;
    best: string;
    you: string;
    ready: string;
  };
  loading: {
    title: string;
    subtitle: string;
    preparing: string;
    loadingCar: string;
    compiling: string;
    loadingCircuit: string;
    readyText: string;
  };
  time: {
    afternoon: string;
    golden: string;
    overcast: string;
    night: string;
  };
  difficulty: {
    easy: string;
    medium: string;
    pro: string;
  };
  countries: {
    hungary: string;
    belgium: string;
    uk: string;
    italy: string;
    netherlands: string;
  };
  trackSelect: {
    stepLabel: string;
    chooseTrack: string;
    difficultyLabel: string;
    timeLabel: string;
    lengthLabel: string;
    turnsLabel: string;
    scaleLabel: string;
    selectCarBtn: string;
    comingSoon: string;
    prevTrack: string;
    nextTrack: string;
    hint: string;
  };
  carSelect: {
    stepLabel: string;
    backToTrack: string;
    paintLabel: string;
    paintHint: string;
    statSpeed: string;
    statGrip: string;
    statDrift: string;
    startRaceBtn: string;
    prevCar: string;
    nextCar: string;
    orbitHint: string;
    hint: string;
    originalPaint: string;
    specsTitle: string;
    specPower: string;
    specWeight: string;
    specDrivetrain: string;
    specTopSpeed: string;
    specZeroToHundred: string;
  };
  hud: {
    pos: string;
    lap: string;
    time: string;
    best: string;
    drift: string;
    gForce: string;
    steering: string;
    lightsReady: string;
    go: string;
    wrongWay: string;
    damage: string;
    repair: string;
    cameras: {
      chase: string;
      cockpit: string;
      dash: string;
      hood: string;
      bumper: string;
    };
  };
  status: {
    pause: string;
    raceWin: string;
    finishPos: string;
    raceFinished: string;
    newRecord: string;
    totalTime: string;
    bestLap: string;
    driftPoints: string;
    resume: string;
    settingsBtn: string;
    photoMode: string;
    tvCamera: string;
    tvOutLap: string;
    showResult: string;
    raceAgain: string;
    restartRace: string;
    garageMenu: string;
  };
  photo: {
    title: string;
    hint: string;
    hideUi: string;
    showUi: string;
    back: string;
    zoom: string;
    fov: string;
    capture: string;
  };
  settings: {
    title: string;
    subtitle: string;
    savedNote: string;
    liveAssists: string;
    tabs: {
      graphics: string;
      camera: string;
      driving: string;
      audio: string;
    };
    items: Record<number, { label: string; desc: string }>;
    opt: {
      fps60: string;
      ultra: string;
      medium: string;
      high: string;
      subtle: string;
      strong: string;
      normal: string;
      auto: string;
      manual: string;
      camChase: string;
      camCockpit: string;
      camDash: string;
      camHood: string;
      camBumper: string;
      camTv: string;
    };
  };
}

export const TRANSLATIONS: Record<LanguageCode, TranslationDict> = {
  de: {
    common: {
      options: 'Optionen',
      back: 'Zurück',
      done: 'Fertig',
      on: 'AN',
      off: 'AUS',
      defaults: 'Standard',
      close: 'Schließen',
      language: 'Sprache',
      best: 'BEST',
      you: 'Du',
      ready: 'Bereit',
    },
    loading: {
      title: 'APEX HORIZON',
      subtitle: 'INITIALISIERE RENNSTUDIO',
      preparing: 'Motoren & Shader werden vorbereitet…',
      loadingCar: 'Lade Fahrzeug',
      compiling: 'Kompiliere Materialien & Reflexionen…',
      loadingCircuit: 'Bereite 1:1-Rennstrecke vor…',
      readyText: 'Startbereit',
    },
    time: { afternoon: 'Tag', golden: 'Sonnenuntergang', overcast: 'Bewölkt', night: 'Nacht' },
    difficulty: { easy: 'Leicht', medium: 'Mittel', pro: 'Profi' },
    countries: {
      hungary: 'Ungarn',
      belgium: 'Belgien',
      uk: 'Großbritannien',
      italy: 'Italien',
      netherlands: 'Niederlande',
    },
    trackSelect: {
      stepLabel: 'SCHRITT 01 / 02 · STRECKENAUSWAHL',
      chooseTrack: 'STRECKE WÄHLEN',
      difficultyLabel: 'SCHWIERIGKEIT',
      timeLabel: 'TAGESZEIT',
      lengthLabel: 'LÄNGE',
      turnsLabel: 'KURVEN',
      scaleLabel: 'MASSSTAB',
      selectCarBtn: 'FAHRZEUG WÄHLEN',
      comingSoon: 'BALD VERFÜGBAR',
      prevTrack: 'Vorherige Strecke',
      nextTrack: 'Nächste Strecke',
      hint: '←/→ Strecke wechseln · Enter Weiter zur Fahrzeugauswahl',
    },
    carSelect: {
      stepLabel: 'SCHRITT 02 / 02 · GARAGE',
      backToTrack: 'Strecke',
      paintLabel: 'Lackierung',
      paintHint: 'Scrollen / ↑↓',
      statSpeed: 'TEMPO',
      statGrip: 'GRIP',
      statDrift: 'DRIFT',
      startRaceBtn: 'RENNEN STARTEN',
      prevCar: 'Vorheriges Fahrzeug',
      nextCar: 'Nächstes Fahrzeug',
      orbitHint: 'Ziehen: Drehen · Scroll: Zoom',
      hint: '←/→ Auto wechseln · ↑/↓ Farbe · Ziehen: 360° Ansicht · Enter Starten',
      originalPaint: 'Original',
      specsTitle: 'TECHNISCHE DATEN',
      specPower: 'Leistung',
      specWeight: 'Gewicht',
      specDrivetrain: 'Antrieb',
      specTopSpeed: 'Topspeed',
      specZeroToHundred: '0–100 km/h',
    },
    hud: {
      pos: 'POS',
      lap: 'RUNDE',
      time: 'ZEIT',
      best: 'BEST',
      drift: 'DRIFT',
      gForce: 'G-FORCE',
      steering: 'LENKUNG',
      lightsReady: 'BEREIT',
      go: 'GO!',
      wrongWay: 'FALSCHE RICHTUNG',
      damage: 'SCHADEN',
      repair: 'REPARIEREN',
      cameras: {
        chase: 'VERFOLGER',
        cockpit: 'COCKPIT',
        dash: 'DASH',
        hood: 'HAUBE',
        bumper: 'STOSSST.',
      },
    },
    status: {
      pause: 'PAUSE',
      raceWin: 'RENNSIEG · PLATZ 1',
      finishPos: 'ZIEL ERREICHT · PLATZ',
      raceFinished: 'RENNEN BEENDET',
      newRecord: 'NEUER REKORD',
      totalTime: 'GESAMTZEIT',
      bestLap: 'BESTE RUNDE',
      driftPoints: 'DRIFT-PUNKTE',
      resume: 'Weiterfahren',
      settingsBtn: 'Einstellungen (20)',
      photoMode: 'Foto-Modus',
      tvCamera: 'TV-Kamera ansehen',
      tvOutLap: 'TV-Auslaufrunde',
      showResult: 'Ergebnis anzeigen',
      raceAgain: 'Noch ein Rennen',
      restartRace: 'Rennen neu starten',
      garageMenu: 'Garage & Streckenwahl',
    },
    photo: {
      title: 'FOTO-MODUS',
      hint: 'Ziehen: Drehen · Scroll: Zoom · H: UI aus · Esc: Beenden',
      hideUi: 'UI aus',
      showUi: 'UI [H]',
      back: 'Zurück',
      zoom: 'Zoom',
      fov: 'FOV',
      capture: 'Foto speichern',
    },
    settings: {
      title: 'Einstellungen',
      subtitle: '20 Optionen für Grafik, Kamera, Physik, KI, Audio & HUD',
      savedNote: 'Änderungen werden sofort gespeichert & angewendet',
      liveAssists: 'Fahrhilfen (Live)',
      tabs: {
        graphics: 'Grafik (6)',
        camera: 'Kamera & Effekte (5)',
        driving: 'Fahren & KI (5)',
        audio: 'Audio & HUD (4)',
      },
      items: {
        1: { label: 'Grafik-Preset', desc: 'Basis-Profil für Bildrate vs. Detailtiefe' },
        2: { label: 'Auflösungsskala', desc: 'Render-Auflösung relativ zum Bildschirm' },
        3: { label: 'Sonnenschatten', desc: 'Echtzeit-Schattenkarte der Sonne' },
        4: { label: 'Unterboden-Kontaktschatten', desc: 'Intensität des weichen Schattens direkt unter dem Auto' },
        5: { label: 'Bloom / Lichtglanz', desc: 'Glüheffekt für Rücklichter, Ampeln & Scheinwerfer' },
        6: { label: 'Sichtweite', desc: 'Maximale Darstellungsdistanz für Strecken & Berge' },
        7: { label: 'Motion Blur Stärke', desc: '0% = komplett scharf · Standard minimal (20%)' },
        8: { label: 'Basis-FOV (Sichtfeld)', desc: 'Standard-Blickwinkel der Rennkamera in Grad' },
        9: { label: 'Dynamisches Tempo-FOV', desc: 'Leichte Erweiterung des Sichtfelds bei hohem Tempo' },
        10: { label: 'Kamera-Perspektive', desc: 'Standard-Kamerawinkel im Rennen (Taste C)' },
        11: { label: 'Reifenrauch & Partikel', desc: 'Dichte von Drift-Rauch, Kiesstaub & Funken' },
        12: { label: 'Lenk-Empfindlichkeit', desc: 'Direktheit des Lenkeinschlags für alle Fahrzeuge' },
        13: { label: 'Bremskraft', desc: 'Stärke und Ansprechverhalten der Verzögerung' },
        14: { label: 'KI-Gegnerstärke', desc: 'Tempo und Aggressivität der 3 KI-Rennfahrer' },
        15: { label: 'KI-Gegner auf 1:1-Strecken', desc: '3 schnelle KI-Gegner auf den echten GLB-Strecken aktivieren' },
        16: { label: 'Getriebe', desc: 'Automatik oder manuelles Schalten mit Q / E' },
        17: { label: 'Gesamtlautstärke', desc: 'Motor-, Reifen-, Wind- und Effekt-Lautstärke' },
        18: { label: 'Ideallinie anzeigen', desc: 'Dynamische Brems- und Kurvenpfeile auf dem Asphalt' },
        19: { label: 'FPS-Zähler anzeigen', desc: 'Live-Bildrate oben rechts im HUD einblenden' },
        20: { label: 'Geschwindigkeitseinheit', desc: 'Anzeige auf dem Tacho unten rechts' },
      },
      opt: {
        fps60: '60 FPS Fokus',
        ultra: 'Ultra Grafik',
        medium: 'Mittel',
        high: 'Hoch',
        subtle: 'Dezent',
        strong: 'Stark',
        normal: 'Normal',
        auto: 'Automatik',
        manual: 'Manuell',
        camChase: 'Verfolger',
        camCockpit: 'Cockpit',
        camDash: 'Dash',
        camHood: 'Haube',
        camBumper: 'Stoßst.',
        camTv: 'TV',
      },
    },
  },
  en: {
    common: {
      options: 'Options',
      back: 'Back',
      done: 'Done',
      on: 'ON',
      off: 'OFF',
      defaults: 'Defaults',
      close: 'Close',
      language: 'Language',
      best: 'BEST',
      you: 'You',
      ready: 'Ready',
    },
    loading: {
      title: 'APEX HORIZON',
      subtitle: 'INITIALIZING RACING STUDIO',
      preparing: 'Preparing engines & shaders…',
      loadingCar: 'Loading vehicle',
      compiling: 'Compiling materials & reflections…',
      loadingCircuit: 'Preparing 1:1 race circuit…',
      readyText: 'Ready to race',
    },
    time: { afternoon: 'Day', golden: 'Sunset', overcast: 'Overcast', night: 'Night' },
    difficulty: { easy: 'Easy', medium: 'Medium', pro: 'Pro' },
    countries: {
      hungary: 'Hungary',
      belgium: 'Belgium',
      uk: 'United Kingdom',
      italy: 'Italy',
      netherlands: 'Netherlands',
    },
    trackSelect: {
      stepLabel: 'STEP 01 / 02 · CIRCUIT SELECT',
      chooseTrack: 'CHOOSE CIRCUIT',
      difficultyLabel: 'DIFFICULTY',
      timeLabel: 'TIME OF DAY',
      lengthLabel: 'LENGTH',
      turnsLabel: 'CORNERS',
      scaleLabel: 'SCALE',
      selectCarBtn: 'SELECT VEHICLE',
      comingSoon: 'COMING SOON',
      prevTrack: 'Previous circuit',
      nextTrack: 'Next circuit',
      hint: '←/→ Switch circuit · Enter Continue to garage',
    },
    carSelect: {
      stepLabel: 'STEP 02 / 02 · GARAGE',
      backToTrack: 'Circuit',
      paintLabel: 'Paint Finish',
      paintHint: 'Scroll / ↑↓',
      statSpeed: 'SPEED',
      statGrip: 'GRIP',
      statDrift: 'DRIFT',
      startRaceBtn: 'START RACE',
      prevCar: 'Previous vehicle',
      nextCar: 'Next vehicle',
      orbitHint: 'Drag: Orbit · Scroll: Zoom',
      hint: '←/→ Switch car · ↑/↓ Paint · Drag: 360° view · Enter Start',
      originalPaint: 'Original',
      specsTitle: 'SPECIFICATIONS',
      specPower: 'Power',
      specWeight: 'Weight',
      specDrivetrain: 'Drivetrain',
      specTopSpeed: 'Top Speed',
      specZeroToHundred: '0–100 km/h',
    },
    hud: {
      pos: 'POS',
      lap: 'LAP',
      time: 'TIME',
      best: 'BEST',
      drift: 'DRIFT',
      gForce: 'G-FORCE',
      steering: 'STEERING',
      lightsReady: 'READY',
      go: 'GO!',
      wrongWay: 'WRONG WAY',
      damage: 'DAMAGE',
      repair: 'REPAIR',
      cameras: {
        chase: 'CHASE',
        cockpit: 'COCKPIT',
        dash: 'DASH',
        hood: 'HOOD',
        bumper: 'BUMPER',
      },
    },
    status: {
      pause: 'PAUSED',
      raceWin: 'VICTORY · 1ST PLACE',
      finishPos: 'FINISHED · PLACE',
      raceFinished: 'RACE FINISHED',
      newRecord: 'NEW RECORD',
      totalTime: 'TOTAL TIME',
      bestLap: 'BEST LAP',
      driftPoints: 'DRIFT SCORE',
      resume: 'Resume',
      settingsBtn: 'Settings (20)',
      photoMode: 'Photo Mode',
      tvCamera: 'Watch TV Camera',
      tvOutLap: 'TV Cooldown Lap',
      showResult: 'Show Results',
      raceAgain: 'Race Again',
      restartRace: 'Restart Race',
      garageMenu: 'Garage & Circuit Select',
    },
    photo: {
      title: 'PHOTO MODE',
      hint: 'Drag: Orbit · Scroll: Zoom · H: Hide UI · Esc: Exit',
      hideUi: 'Hide UI',
      showUi: 'UI [H]',
      back: 'Back',
      zoom: 'Zoom',
      fov: 'FOV',
      capture: 'Save Photo',
    },
    settings: {
      title: 'Settings',
      subtitle: '20 options for graphics, camera, physics, AI, audio & HUD',
      savedNote: 'Changes are saved & applied immediately',
      liveAssists: 'Driving Assists (Live)',
      tabs: {
        graphics: 'Graphics (6)',
        camera: 'Camera & FX (5)',
        driving: 'Driving & AI (5)',
        audio: 'Audio & HUD (4)',
      },
      items: {
        1: { label: 'Graphics Preset', desc: 'Base profile balancing framerate vs. detail' },
        2: { label: 'Resolution Scale', desc: 'Render resolution relative to display' },
        3: { label: 'Sun Shadows', desc: 'Real-time directional shadow map' },
        4: { label: 'Contact Shadow', desc: 'Soft ambient shadow beneath the chassis' },
        5: { label: 'Bloom / Glow', desc: 'Glow for tail lights, start lights & lamps' },
        6: { label: 'Draw Distance', desc: 'Maximum visibility range for track & terrain' },
        7: { label: 'Motion Blur', desc: '0% = razor sharp · default subtle (20%)' },
        8: { label: 'Base FOV', desc: 'Default camera field of view in degrees' },
        9: { label: 'Dynamic Speed FOV', desc: 'Subtle FOV widening at high speed' },
        10: { label: 'Camera Perspective', desc: 'Default racing camera angle (key C)' },
        11: { label: 'Smoke & Particles', desc: 'Density of drift smoke, gravel dust & sparks' },
        12: { label: 'Steering Sensitivity', desc: 'Steering responsiveness for all vehicles' },
        13: { label: 'Brake Power', desc: 'Deceleration strength & bite' },
        14: { label: 'AI Difficulty', desc: 'Pace and racecraft of the 3 AI rivals' },
        15: { label: 'AI on 1:1 Circuits', desc: 'Enable 3 competitive AI rivals on GLB tracks' },
        16: { label: 'Transmission', desc: 'Automatic or manual shifting with Q / E' },
        17: { label: 'Master Volume', desc: 'Engine, tire, wind and effects volume' },
        18: { label: 'Racing Line', desc: 'Dynamic braking & corner chevrons on asphalt' },
        19: { label: 'FPS Counter', desc: 'Show live frame rate in top-right HUD' },
        20: { label: 'Speed Unit', desc: 'Speedometer display unit' },
      },
      opt: {
        fps60: '60 FPS Focus',
        ultra: 'Ultra Graphics',
        medium: 'Medium',
        high: 'High',
        subtle: 'Subtle',
        strong: 'Strong',
        normal: 'Normal',
        auto: 'Automatic',
        manual: 'Manual',
        camChase: 'Chase',
        camCockpit: 'Cockpit',
        camDash: 'Dash',
        camHood: 'Hood',
        camBumper: 'Bumper',
        camTv: 'TV',
      },
    },
  },
  fr: {
    common: {
      options: 'Options',
      back: 'Retour',
      done: 'Terminé',
      on: 'OUI',
      off: 'NON',
      defaults: 'Défaut',
      close: 'Fermer',
      language: 'Langue',
      best: 'BEST',
      you: 'Vous',
      ready: 'Prêt',
    },
    loading: {
      title: 'APEX HORIZON',
      subtitle: 'INITIALISATION DU STUDIO',
      preparing: 'Préparation des moteurs et shaders…',
      loadingCar: 'Chargement du véhicule',
      compiling: 'Compilation des matériaux…',
      loadingCircuit: 'Préparation du circuit 1:1…',
      readyText: 'Prêt au départ',
    },
    time: { afternoon: 'Jour', golden: 'Coucher', overcast: 'Couvert', night: 'Nuit' },
    difficulty: { easy: 'Facile', medium: 'Moyen', pro: 'Pro' },
    countries: {
      hungary: 'Hongrie',
      belgium: 'Belgique',
      uk: 'Royaume-Uni',
      italy: 'Italie',
      netherlands: 'Pays-Bas',
    },
    trackSelect: {
      stepLabel: 'ÉTAPE 01 / 02 · CHOIX DU CIRCUIT',
      chooseTrack: 'CHOISIR LE CIRCUIT',
      difficultyLabel: 'DIFFICULTÉ',
      timeLabel: 'HEURE',
      lengthLabel: 'LONGUEUR',
      turnsLabel: 'VIRAGES',
      scaleLabel: 'ÉCHELLE',
      selectCarBtn: 'CHOISIR LA VOITURE',
      comingSoon: 'BIENTÔT DISPONIBLE',
      prevTrack: 'Circuit précédent',
      nextTrack: 'Circuit suivant',
      hint: '←/→ Changer de circuit · Entrée Vers le garage',
    },
    carSelect: {
      stepLabel: 'ÉTAPE 02 / 02 · GARAGE',
      backToTrack: 'Circuit',
      paintLabel: 'Peinture',
      paintHint: 'Molette / ↑↓',
      statSpeed: 'VITESSE',
      statGrip: 'GRIP',
      statDrift: 'DRIFT',
      startRaceBtn: 'LANCER LA COURSE',
      prevCar: 'Voiture précédente',
      nextCar: 'Voiture suivante',
      orbitHint: 'Glisser : Tourner · Molette : Zoom',
      hint: '←/→ Voiture · ↑/↓ Couleur · Glisser : 360° · Entrée Départ',
      originalPaint: 'Origine',
      specsTitle: 'FICHE TECHNIQUE',
      specPower: 'Puissance',
      specWeight: 'Poids',
      specDrivetrain: 'Transmission',
      specTopSpeed: 'Vitesse max',
      specZeroToHundred: '0–100 km/h',
    },
    hud: {
      pos: 'POS',
      lap: 'TOUR',
      time: 'TEMPS',
      best: 'BEST',
      drift: 'DRIFT',
      gForce: 'G-FORCE',
      steering: 'VOLANT',
      lightsReady: 'PRÊT',
      go: 'GO!',
      wrongWay: 'SENS INTERDIT',
      damage: 'DÉGÂTS',
      repair: 'RÉPARER',
      cameras: {
        chase: 'POURSUITE',
        cockpit: 'COCKPIT',
        dash: 'DASH',
        hood: 'CAPOT',
        bumper: 'PARE-CH.',
      },
    },
    status: {
      pause: 'PAUSE',
      raceWin: 'VICTOIRE · 1RE PLACE',
      finishPos: 'ARRIVÉE · PLACE',
      raceFinished: 'COURSE TERMINÉE',
      newRecord: 'NOUVEAU RECORD',
      totalTime: 'TEMPS TOTAL',
      bestLap: 'MEILLEUR TOUR',
      driftPoints: 'SCORE DRIFT',
      resume: 'Reprendre',
      settingsBtn: 'Paramètres (20)',
      photoMode: 'Mode Photo',
      tvCamera: 'Caméra TV',
      tvOutLap: 'Tour de décélération TV',
      showResult: 'Voir résultats',
      raceAgain: 'Rejouer',
      restartRace: 'Recommencer',
      garageMenu: 'Garage & Circuits',
    },
    photo: {
      title: 'MODE PHOTO',
      hint: 'Glisser : Tourner · Molette : Zoom · H : UI · Esc : Quitter',
      hideUi: 'Masquer UI',
      showUi: 'UI [H]',
      back: 'Retour',
      zoom: 'Zoom',
      fov: 'FOV',
      capture: 'Enregistrer',
    },
    settings: {
      title: 'Paramètres',
      subtitle: '20 options pour graphismes, caméra, physique, IA, audio & HUD',
      savedNote: 'Modifications enregistrées immédiatement',
      liveAssists: 'Aides (En direct)',
      tabs: {
        graphics: 'Graphismes (6)',
        camera: 'Caméra & FX (5)',
        driving: 'Conduite & IA (5)',
        audio: 'Audio & HUD (4)',
      },
      items: {
        1: { label: 'Profil graphique', desc: 'Équilibre fluidité vs. détails' },
        2: { label: 'Échelle de résolution', desc: 'Résolution de rendu' },
        3: { label: 'Ombres solaires', desc: 'Ombres dynamiques en temps réel' },
        4: { label: 'Ombre de contact', desc: 'Ombre douce sous le châssis' },
        5: { label: 'Bloom / Éclat', desc: 'Halo des feux et phares' },
        6: { label: 'Distance d’affichage', desc: 'Visibilité maximale du circuit' },
        7: { label: 'Flou de mouvement', desc: '0% = net · défaut subtil (20%)' },
        8: { label: 'FOV de base', desc: 'Champ de vision en degrés' },
        9: { label: 'FOV dynamique', desc: 'Élargissement à haute vitesse' },
        10: { label: 'Vue caméra', desc: 'Angle par défaut (touche C)' },
        11: { label: 'Fumée & particules', desc: 'Densité de fumée et d’étincelles' },
        12: { label: 'Sensibilité direction', desc: 'Réactivité du volant' },
        13: { label: 'Puissance de freinage', desc: 'Force de décélération' },
        14: { label: 'Niveau de l’IA', desc: 'Rythme des 3 adversaires' },
        15: { label: 'IA sur circuits 1:1', desc: 'Activer 3 adversaires sur les pistes GLB' },
        16: { label: 'Boîte de vitesses', desc: 'Automatique ou manuelle (Q / E)' },
        17: { label: 'Volume général', desc: 'Moteur, pneus, vent et effets' },
        18: { label: 'Trajectoire idéale', desc: 'Flèches de freinage et virage' },
        19: { label: 'Compteur FPS', desc: 'Afficher les images par seconde' },
        20: { label: 'Unité de vitesse', desc: 'Affichage du compteur' },
      },
      opt: {
        fps60: 'Focus 60 FPS',
        ultra: 'Ultra',
        medium: 'Moyen',
        high: 'Élevé',
        subtle: 'Subtil',
        strong: 'Fort',
        normal: 'Normal',
        auto: 'Automatique',
        manual: 'Manuelle',
        camChase: 'Poursuite',
        camCockpit: 'Cockpit',
        camDash: 'Dash',
        camHood: 'Capot',
        camBumper: 'Pare-ch.',
        camTv: 'TV',
      },
    },
  },
  es: {
    common: {
      options: 'Opciones',
      back: 'Atrás',
      done: 'Listo',
      on: 'SÍ',
      off: 'NO',
      defaults: 'Defecto',
      close: 'Cerrar',
      language: 'Idioma',
      best: 'MEJOR',
      you: 'Tú',
      ready: 'Listo',
    },
    loading: {
      title: 'APEX HORIZON',
      subtitle: 'INICIALIZANDO ESTUDIO',
      preparing: 'Preparando motores y shaders…',
      loadingCar: 'Cargando vehículo',
      compiling: 'Compilando materiales…',
      loadingCircuit: 'Preparando circuito 1:1…',
      readyText: 'Listo para correr',
    },
    time: { afternoon: 'Día', golden: 'Atardecer', overcast: 'Nublado', night: 'Noche' },
    difficulty: { easy: 'Fácil', medium: 'Media', pro: 'Pro' },
    countries: {
      hungary: 'Hungría',
      belgium: 'Bélgica',
      uk: 'Reino Unido',
      italy: 'Italia',
      netherlands: 'Países Bajos',
    },
    trackSelect: {
      stepLabel: 'PASO 01 / 02 · SELECCIÓN DE CIRCUITO',
      chooseTrack: 'ELEGIR CIRCUITO',
      difficultyLabel: 'DIFICULTAD',
      timeLabel: 'HORA DEL DÍA',
      lengthLabel: 'LONGITUD',
      turnsLabel: 'CURVAS',
      scaleLabel: 'ESCALA',
      selectCarBtn: 'ELEGIR VEHÍCULO',
      comingSoon: 'PRÓXIMAMENTE',
      prevTrack: 'Circuito anterior',
      nextTrack: 'Siguiente circuito',
      hint: '←/→ Cambiar circuito · Enter Ir al garaje',
    },
    carSelect: {
      stepLabel: 'PASO 02 / 02 · GARAJE',
      backToTrack: 'Circuito',
      paintLabel: 'Pintura',
      paintHint: 'Rueda / ↑↓',
      statSpeed: 'VELOC.',
      statGrip: 'AGARRE',
      statDrift: 'DRIFT',
      startRaceBtn: 'INICIAR CARRERA',
      prevCar: 'Vehículo anterior',
      nextCar: 'Siguiente vehículo',
      orbitHint: 'Arrastrar: Girar · Rueda: Zoom',
      hint: '←/→ Coche · ↑/↓ Color · Arrastrar: 360° · Enter Empezar',
      originalPaint: 'Original',
      specsTitle: 'ESPECIFICACIONES',
      specPower: 'Potencia',
      specWeight: 'Peso',
      specDrivetrain: 'Tracción',
      specTopSpeed: 'Vel. máx.',
      specZeroToHundred: '0–100 km/h',
    },
    hud: {
      pos: 'POS',
      lap: 'VUELTA',
      time: 'TIEMPO',
      best: 'MEJOR',
      drift: 'DRIFT',
      gForce: 'FUERZA G',
      steering: 'GIRO',
      lightsReady: 'LISTO',
      go: '¡YA!',
      wrongWay: 'DIRECCIÓN INCORRECTA',
      damage: 'DAÑO',
      repair: 'REPARAR',
      cameras: {
        chase: 'PERSEC.',
        cockpit: 'CABINA',
        dash: 'DASH',
        hood: 'CAPÓ',
        bumper: 'PARAG.',
      },
    },
    status: {
      pause: 'PAUSA',
      raceWin: 'VICTORIA · 1.º LUGAR',
      finishPos: 'META · PUESTO',
      raceFinished: 'CARRERA FINALIZADA',
      newRecord: 'NUEVO RÉCORD',
      totalTime: 'TIEMPO TOTAL',
      bestLap: 'MEJOR VUELTA',
      driftPoints: 'PUNTOS DRIFT',
      resume: 'Continuar',
      settingsBtn: 'Ajustes (20)',
      photoMode: 'Modo Foto',
      tvCamera: 'Ver cámara TV',
      tvOutLap: 'Vuelta TV',
      showResult: 'Ver resultados',
      raceAgain: 'Correr de nuevo',
      restartRace: 'Reiniciar carrera',
      garageMenu: 'Garaje y circuitos',
    },
    photo: {
      title: 'MODO FOTO',
      hint: 'Arrastrar: Girar · Rueda: Zoom · H: UI · Esc: Salir',
      hideUi: 'Ocultar UI',
      showUi: 'UI [H]',
      back: 'Atrás',
      zoom: 'Zoom',
      fov: 'FOV',
      capture: 'Guardar foto',
    },
    settings: {
      title: 'Ajustes',
      subtitle: '20 opciones de gráficos, cámara, física, IA, audio y HUD',
      savedNote: 'Los cambios se guardan al instante',
      liveAssists: 'Asistencias (En vivo)',
      tabs: {
        graphics: 'Gráficos (6)',
        camera: 'Cámara y FX (5)',
        driving: 'Conducción e IA (5)',
        audio: 'Audio y HUD (4)',
      },
      items: {
        1: { label: 'Perfil gráfico', desc: 'Equilibrio entre FPS y detalle' },
        2: { label: 'Escala de resolución', desc: 'Resolución de renderizado' },
        3: { label: 'Sombras solares', desc: 'Mapa de sombras en tiempo real' },
        4: { label: 'Sombra de contacto', desc: 'Sombra suave bajo el coche' },
        5: { label: 'Bloom / Brillo', desc: 'Resplandor de luces y faros' },
        6: { label: 'Distancia de visión', desc: 'Alcance visible del circuito' },
        7: { label: 'Desenfoque de mov.', desc: '0% = nítido · defecto sutil (20%)' },
        8: { label: 'FOV base', desc: 'Campo de visión en grados' },
        9: { label: 'FOV dinámico', desc: 'Ampliación a alta velocidad' },
        10: { label: 'Perspectiva', desc: 'Cámara por defecto (tecla C)' },
        11: { label: 'Humo y partículas', desc: 'Densidad de humo y chispas' },
        12: { label: 'Sensibilidad dirección', desc: 'Respuesta del volante' },
        13: { label: 'Fuerza de frenado', desc: 'Potencia de deceleración' },
        14: { label: 'Dificultad IA', desc: 'Ritmo de los 3 rivales' },
        15: { label: 'IA en circuitos 1:1', desc: 'Activar rivales en pistas GLB' },
        16: { label: 'Transmisión', desc: 'Automática o manual (Q / E)' },
        17: { label: 'Volumen general', desc: 'Motor, neumáticos y viento' },
        18: { label: 'Trazada ideal', desc: 'Flechas de frenada y curva' },
        19: { label: 'Contador FPS', desc: 'Mostrar fotogramas por segundo' },
        20: { label: 'Unidad de velocidad', desc: 'Unidad del velocímetro' },
      },
      opt: {
        fps60: 'Enfoque 60 FPS',
        ultra: 'Ultra',
        medium: 'Media',
        high: 'Alta',
        subtle: 'Sutil',
        strong: 'Fuerte',
        normal: 'Normal',
        auto: 'Automática',
        manual: 'Manual',
        camChase: 'Persec.',
        camCockpit: 'Cabina',
        camDash: 'Dash',
        camHood: 'Capó',
        camBumper: 'Parag.',
        camTv: 'TV',
      },
    },
  },
  it: {
    common: {
      options: 'Opzioni',
      back: 'Indietro',
      done: 'Fatto',
      on: 'ON',
      off: 'OFF',
      defaults: 'Default',
      close: 'Chiudi',
      language: 'Lingua',
      best: 'BEST',
      you: 'Tu',
      ready: 'Pronto',
    },
    loading: {
      title: 'APEX HORIZON',
      subtitle: 'INIZIALIZZAZIONE STUDIO',
      preparing: 'Preparazione motori e shader…',
      loadingCar: 'Caricamento auto',
      compiling: 'Compilazione materiali…',
      loadingCircuit: 'Preparazione circuito 1:1…',
      readyText: 'Pronto alla partenza',
    },
    time: { afternoon: 'Giorno', golden: 'Tramonto', overcast: 'Nuvoloso', night: 'Notte' },
    difficulty: { easy: 'Facile', medium: 'Media', pro: 'Pro' },
    countries: {
      hungary: 'Ungheria',
      belgium: 'Belgio',
      uk: 'Regno Unito',
      italy: 'Italia',
      netherlands: 'Paesi Bassi',
    },
    trackSelect: {
      stepLabel: 'FASE 01 / 02 · SCELTA CIRCUITO',
      chooseTrack: 'SCEGLI CIRCUITO',
      difficultyLabel: 'DIFFICOLTÀ',
      timeLabel: 'ORARIO',
      lengthLabel: 'LUNGHEZZA',
      turnsLabel: 'CURVE',
      scaleLabel: 'SCALA',
      selectCarBtn: 'SCEGLI AUTO',
      comingSoon: 'IN ARRIVO',
      prevTrack: 'Circuito precedente',
      nextTrack: 'Circuito successivo',
      hint: '←/→ Cambia circuito · Invio Vai al garage',
    },
    carSelect: {
      stepLabel: 'FASE 02 / 02 · GARAGE',
      backToTrack: 'Circuito',
      paintLabel: 'Vernice',
      paintHint: 'Scroll / ↑↓',
      statSpeed: 'VELOCITÀ',
      statGrip: 'GRIP',
      statDrift: 'DRIFT',
      startRaceBtn: 'AVVIA GARA',
      prevCar: 'Auto precedente',
      nextCar: 'Auto successiva',
      orbitHint: 'Trascina: Ruota · Scroll: Zoom',
      hint: '←/→ Auto · ↑/↓ Colore · Trascina: 360° · Invio Avvia',
      originalPaint: 'Originale',
      specsTitle: 'SPECIFICHE',
      specPower: 'Potenza',
      specWeight: 'Peso',
      specDrivetrain: 'Trazione',
      specTopSpeed: 'Vel. max',
      specZeroToHundred: '0–100 km/h',
    },
    hud: {
      pos: 'POS',
      lap: 'GIRO',
      time: 'TEMPO',
      best: 'BEST',
      drift: 'DRIFT',
      gForce: 'G-FORCE',
      steering: 'STERZO',
      lightsReady: 'PRONTI',
      go: 'VIA!',
      wrongWay: 'CONTROMANO',
      damage: 'DANNI',
      repair: 'RIPARA',
      cameras: {
        chase: 'INSEGUIM.',
        cockpit: 'ABITAC.',
        dash: 'DASH',
        hood: 'COFANO',
        bumper: 'PARAUR.',
      },
    },
    status: {
      pause: 'PAUSA',
      raceWin: 'VITTORIA · 1° POSTO',
      finishPos: 'TRAGUARDO · POSTO',
      raceFinished: 'GARA TERMINATA',
      newRecord: 'NUOVO RECORD',
      totalTime: 'TEMPO TOTALE',
      bestLap: 'GIRO VELOCE',
      driftPoints: 'PUNTI DRIFT',
      resume: 'Riprendi',
      settingsBtn: 'Impostazioni (20)',
      photoMode: 'Modalità Foto',
      tvCamera: 'Telecamera TV',
      tvOutLap: 'Giro TV',
      showResult: 'Mostra risultati',
      raceAgain: 'Altra gara',
      restartRace: 'Ricomincia gara',
      garageMenu: 'Garage e circuiti',
    },
    photo: {
      title: 'MODALITÀ FOTO',
      hint: 'Trascina: Ruota · Scroll: Zoom · H: UI · Esc: Esci',
      hideUi: 'Nascondi UI',
      showUi: 'UI [H]',
      back: 'Indietro',
      zoom: 'Zoom',
      fov: 'FOV',
      capture: 'Salva foto',
    },
    settings: {
      title: 'Impostazioni',
      subtitle: '20 opzioni per grafica, camera, fisica, IA, audio & HUD',
      savedNote: 'Modifiche salvate immediatamente',
      liveAssists: 'Aiuti guida (Live)',
      tabs: {
        graphics: 'Grafica (6)',
        camera: 'Camera & FX (5)',
        driving: 'Guida & IA (5)',
        audio: 'Audio & HUD (4)',
      },
      items: {
        1: { label: 'Preset grafico', desc: 'Bilanciamento tra FPS e dettagli' },
        2: { label: 'Scala risoluzione', desc: 'Risoluzione di rendering' },
        3: { label: 'Ombre solari', desc: 'Mappa ombre in tempo reale' },
        4: { label: 'Ombra di contatto', desc: 'Ombra morbida sotto il telaio' },
        5: { label: 'Bloom / Bagliore', desc: 'Alone di stop, semaforo e fari' },
        6: { label: 'Distanza visiva', desc: 'Distanza massima visibile' },
        7: { label: 'Motion Blur', desc: '0% = nitido · default minimo (20%)' },
        8: { label: 'FOV base', desc: 'Campo visivo in gradi' },
        9: { label: 'FOV dinamico', desc: 'Apertura ad alta velocità' },
        10: { label: 'Prospettiva', desc: 'Visuale predefinita (tasto C)' },
        11: { label: 'Fumo & particelle', desc: 'Densità fumo e scintille' },
        12: { label: 'Sensibilità sterzo', desc: 'Reattività dello sterzo' },
        13: { label: 'Forza frenata', desc: 'Potenza di decelerazione' },
        14: { label: 'Difficoltà IA', desc: 'Ritmo dei 3 rivali' },
        15: { label: 'IA sui circuiti 1:1', desc: 'Attiva rivali sui tracciati GLB' },
        16: { label: 'Cambio', desc: 'Automatico o manuale (Q / E)' },
        17: { label: 'Volume master', desc: 'Motore, gomme e vento' },
        18: { label: 'Traiettoria ideale', desc: 'Frecce di frenata e curva' },
        19: { label: 'Contatore FPS', desc: 'Mostra FPS in alto a destra' },
        20: { label: 'Unità velocità', desc: 'Unità tachimetro' },
      },
      opt: {
        fps60: 'Focus 60 FPS',
        ultra: 'Ultra',
        medium: 'Media',
        high: 'Alta',
        subtle: 'Leggero',
        strong: 'Forte',
        normal: 'Normale',
        auto: 'Automatico',
        manual: 'Manuale',
        camChase: 'Inseguim.',
        camCockpit: 'Abitac.',
        camDash: 'Dash',
        camHood: 'Cofano',
        camBumper: 'Paraur.',
        camTv: 'TV',
      },
    },
  },
  ru: {
    common: {
      options: 'Настройки',
      back: 'Назад',
      done: 'Готово',
      on: 'ВКЛ',
      off: 'ВЫКЛ',
      defaults: 'Сброс',
      close: 'Закрыть',
      language: 'Язык',
      best: 'ЛУЧШ.',
      you: 'Вы',
      ready: 'Готово',
    },
    loading: {
      title: 'APEX HORIZON',
      subtitle: 'ЗАПУСК ГОНОЧНОЙ СТУДИИ',
      preparing: 'Подготовка двигателей и шейдеров…',
      loadingCar: 'Загрузка автомобиля',
      compiling: 'Компиляция материалов…',
      loadingCircuit: 'Подготовка трассы 1:1…',
      readyText: 'Готово к старту',
    },
    time: { afternoon: 'День', golden: 'Закат', overcast: 'Пасмурно', night: 'Ночь' },
    difficulty: { easy: 'Легко', medium: 'Средне', pro: 'Профи' },
    countries: {
      hungary: 'Венгрия',
      belgium: 'Бельгия',
      uk: 'Великобритания',
      italy: 'Италия',
      netherlands: 'Нидерланды',
    },
    trackSelect: {
      stepLabel: 'ШАГ 01 / 02 · ВЫБОР ТРАССЫ',
      chooseTrack: 'ВЫБЕРИТЕ ТРАССУ',
      difficultyLabel: 'СЛОЖНОСТЬ',
      timeLabel: 'ВРЕМЯ СУТОК',
      lengthLabel: 'ДЛИНА',
      turnsLabel: 'ПОВОРОТЫ',
      scaleLabel: 'МАСШТАБ',
      selectCarBtn: 'ВЫБРАТЬ АВТО',
      comingSoon: 'СКОРО',
      prevTrack: 'Предыдущая трасса',
      nextTrack: 'Следующая трасса',
      hint: '←/→ Сменить трассу · Enter К выбору авто',
    },
    carSelect: {
      stepLabel: 'ШАГ 02 / 02 · ГАРАЖ',
      backToTrack: 'Трасса',
      paintLabel: 'Цвет кузова',
      paintHint: 'Колесо / ↑↓',
      statSpeed: 'СКОР.',
      statGrip: 'СЦЕПЛ.',
      statDrift: 'ДРИФТ',
      startRaceBtn: 'НАЧАТЬ ГОНКУ',
      prevCar: 'Предыдущее авто',
      nextCar: 'Следующее авто',
      orbitHint: 'Тяните: Вращение · Колесо: Зум',
      hint: '←/→ Авто · ↑/↓ Цвет · Тяните: 360° · Enter Старт',
      originalPaint: 'Оригинал',
      specsTitle: 'ХАРАКТЕРИСТИКИ',
      specPower: 'Мощность',
      specWeight: 'Вес',
      specDrivetrain: 'Привод',
      specTopSpeed: 'Макс. скор.',
      specZeroToHundred: '0–100 км/ч',
    },
    hud: {
      pos: 'ПОЗ',
      lap: 'КРУГ',
      time: 'ВРЕМЯ',
      best: 'ЛУЧШ.',
      drift: 'ДРИФТ',
      gForce: 'ПЕРЕГР.',
      steering: 'РУЛЬ',
      lightsReady: 'ГОТОВЫ',
      go: 'СТАРТ!',
      wrongWay: 'ВСТРЕЧНОЕ ДВИЖЕНИЕ',
      damage: 'УРОН',
      repair: 'РЕМОНТ',
      cameras: {
        chase: 'СЗАДИ',
        cockpit: 'КОКПИТ',
        dash: 'ТОРПЕДО',
        hood: 'КАПОТ',
        bumper: 'БАМПЕР',
      },
    },
    status: {
      pause: 'ПАУЗА',
      raceWin: 'ПОБЕДА · 1 МЕСТО',
      finishPos: 'ФИНИШ · МЕСТО',
      raceFinished: 'ГОНКА ЗАВЕРШЕНА',
      newRecord: 'НОВЫЙ РЕКОРД',
      totalTime: 'ОБЩЕЕ ВРЕМЯ',
      bestLap: 'ЛУЧШИЙ КРУГ',
      driftPoints: 'ОЧКИ ДРИФТА',
      resume: 'Продолжить',
      settingsBtn: 'Настройки (20)',
      photoMode: 'Фоторежим',
      tvCamera: 'ТВ-камера',
      tvOutLap: 'ТВ-повтор',
      showResult: 'Показать итоги',
      raceAgain: 'Ещё гонка',
      restartRace: 'Заново',
      garageMenu: 'Гараж и трассы',
    },
    photo: {
      title: 'ФОТОРЕЖИМ',
      hint: 'Тяните: Вращение · Колесо: Зум · H: UI · Esc: Выход',
      hideUi: 'Скрыть UI',
      showUi: 'UI [H]',
      back: 'Назад',
      zoom: 'Зум',
      fov: 'FOV',
      capture: 'Сохранить фото',
    },
    settings: {
      title: 'Настройки',
      subtitle: '20 параметров графики, камеры, физики, ИИ, звука и HUD',
      savedNote: 'Изменения сохраняются автоматически',
      liveAssists: 'Помощники (Онлайн)',
      tabs: {
        graphics: 'Графика (6)',
        camera: 'Камера и FX (5)',
        driving: 'Вождение и ИИ (5)',
        audio: 'Звук и HUD (4)',
      },
      items: {
        1: { label: 'Профиль графики', desc: 'Баланс FPS и детализации' },
        2: { label: 'Масштаб разрешения', desc: 'Разрешение рендера' },
        3: { label: 'Тени от солнца', desc: 'Карта теней в реальном времени' },
        4: { label: 'Контактная тень', desc: 'Мягкая тень под днищем' },
        5: { label: 'Bloom / Свечение', desc: 'Ореол фар и стоп-сигналов' },
        6: { label: 'Дальность прорисовки', desc: 'Видимость трассы и окружения' },
        7: { label: 'Размытие в движ.', desc: '0% = чётко · по умолч. 20%' },
        8: { label: 'Базовый FOV', desc: 'Угол обзора в градусах' },
        9: { label: 'Динамический FOV', desc: 'Расширение на высокой скорости' },
        10: { label: 'Перспектива камеры', desc: 'Вид по умолчанию (клавиша C)' },
        11: { label: 'Дым и частицы', desc: 'Плотность дыма и искр' },
        12: { label: 'Чувств. руля', desc: 'Отклик рулевого управления' },
        13: { label: 'Сила торможения', desc: 'Эффективность тормозов' },
        14: { label: 'Сложность ИИ', desc: 'Темп 3 соперников' },
        15: { label: 'ИИ на трассах 1:1', desc: 'Включить соперников на GLB-трассах' },
        16: { label: 'Коробка передач', desc: 'Автомат или ручная (Q / E)' },
        17: { label: 'Общая громкость', desc: 'Звук мотора, шин и ветра' },
        18: { label: 'Гоночная линия', desc: 'Подсказки торможения и поворотов' },
        19: { label: 'Счётчик FPS', desc: 'Показывать частоту кадров' },
        20: { label: 'Единица скорости', desc: 'Км/ч или мили/ч' },
      },
      opt: {
        fps60: 'Фокус 60 FPS',
        ultra: 'Ультра',
        medium: 'Средне',
        high: 'Высоко',
        subtle: 'Слабо',
        strong: 'Сильно',
        normal: 'Норма',
        auto: 'Автомат',
        manual: 'Ручная',
        camChase: 'Сзади',
        camCockpit: 'Кокпит',
        camDash: 'Торпедо',
        camHood: 'Капот',
        camBumper: 'Бампер',
        camTv: 'ТВ',
      },
    },
  },
};
