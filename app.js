// =========================================================
// Clean to go — le « cerveau » de l'appli.
// Plan du fichier :
//   1. Réglages de base, données et calcul des dates
//   2. Stockage (Firebase, ou mode démo local)
//   3. Navigation entre les écrans
//   4. Affichage de chaque écran
//   5. Actions (fait, plus tard, pause, ajouter, supprimer...)
//   6. Glisser (la ligne qui suit le doigt)
//   7. Export / import Excel
//   8. Démarrage
// =========================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/12.4.0/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect,
  onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/12.4.0/firebase-auth.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  doc, onSnapshot, setDoc, serverTimestamp, collection, query, where
} from "https://www.gstatic.com/firebasejs/12.4.0/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { normaliserPlan, planVide, cadrage, contenuSVG } from "./plan.js";
import { chargerExcelJS, ajouterFeuille, telechargerClasseur, lireClasseur, lireFeuille } from "./excel-style.js";
import {
  lireReglage, changerReglage, peutVibrer, animationsCompletes,
  tacheFaite, tacheRepoussee, seuilAtteint, attrape, lache, cran, essai, bip, pieceComplete, modeBalatro,
  jouerDecor, finDePause
} from "./feeling.js";
import { DECORS } from "./decors-pause.js";

// ---------- 1. Réglages de base et données ----------

const VERSION = "v1.3.2";
const NOM_APPLI = "app-clean-to-go";   // nom du dossier dans Firestore et des fichiers Excel

// Les 8 couleurs possibles pour une pièce (mêmes que dans Stuff to go)
const COULEURS = ["jaune", "bleu", "vert", "corail", "rose", "violet", "turquoise", "gris"];

// Toutes les données tiennent dans un seul objet « etat » :
//   pieces : mes pièces, dans l'ordre d'affichage     [{ id, nom, couleur }]
//   taches : mes tâches de ménage                      [{ id, nom, piece, freq, fait, report, histo }]
//            freq   = tous les combien (nombre), unite = "j", "sem" ou "mois"
//                     (ex. freq 2 + unite "sem" = toutes les 2 semaines)
//            fait   = dernière fois faite ("AAAA-MM-JJ"), ou null si jamais
//            report = nouvelle échéance choisie avec « Plus tard » ("AAAA-MM-JJ"), ou null
//            histo  = les dernières dates où elle a été faite (la plus récente d'abord, 30 max)
//   pause  : pause start date, or null. pauseJours = planned length (0 = until I say so).
//            Per room: pause (true/false, absent = default by name) = setting; gel = date the room froze
//            (only while paused). Frozen room = time stopped at gel; on resume its dates shift by the days frozen.
const PIECES_DEPART = [
  { id: "cuisine", nom: "Cuisine", couleur: "jaune" },
  { id: "salle-de-bain", nom: "Salle de bain", couleur: "bleu" },
  { id: "salon", nom: "Salon", couleur: "vert" },
  { id: "chambre", nom: "Chambre", couleur: "violet" }
];
let etat = etatVide();
function etatVide() { return { pieces: structuredClone(PIECES_DEPART), taches: [], pause: null, pauseJours: 0, idees: "" }; }

// Remet d'aplomb des données venues d'ailleurs (Firebase, ancienne version, fichier Excel...)
function normaliser(d) {
  const tableau = v => Array.isArray(v) ? v : [];
  const dateOk = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
  // Pause started by a version < 1.2.2: every room was frozen
  const vieille = dateOk(d.pause) && d.pauseJours === undefined && !tableau(d.pieces).some(p => p.gel);
  return {
    pieces: tableau(d.pieces).map((p, i) => {
      const q = { ...p, couleur: COULEURS.includes(p.couleur) ? p.couleur : COULEURS[i % 8] };
      const gel = dateOk(d.pause) && (vieille ? d.pause : dateOk(p.gel));
      if (gel) q.gel = gel; else delete q.gel;
      return q;
    }),
    taches: tableau(d.taches).map(t => ({
      id: t.id, nom: String(t.nom || ""), piece: t.piece || "",
      ...convertirFreq(Math.max(1, parseInt(t.freq, 10) || 7), UNITES[t.unite] ? t.unite : "j"),
      fait: dateOk(t.fait), report: dateOk(t.report),
      histo: tableau(t.histo).filter(dateOk)
    })),
    pause: dateOk(d.pause), pauseJours: Math.max(0, parseInt(d.pauseJours, 10) || 0),
    idees: typeof d.idees === "string" ? d.idees : ""   // Réglages › Notes (bloc-notes d'idées)
  };
}

const nouvelId = () => Math.random().toString(36).slice(2, 10);
const $ = id => document.getElementById(id);
const PLANCHE = "icones/tabler.svg#";
// Texte simplifié pour la recherche : minuscules, sans accents (« Évier » = « evier »)
const simplifier = t => String(t).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
// Transforme l'état en texte, toujours dans le même ordre : sert à voir si quelque chose a vraiment changé.
const enTexte = v => JSON.stringify(v, (k, x) =>
  x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x);

const trouverTache = id => etat.taches.find(t => t.id === id);
const SANS_PIECE = { id: "?", nom: "Sans pièce", couleur: "gris" };
const trouverPiece = id => etat.pieces.find(p => p.id === id) || SANS_PIECE;

// --- Dates ---
// Une date est rangée en texte « AAAA-MM-JJ ». Pour compter les jours, on la transforme
// en « numéro de jour » (nombre de jours depuis 1970) : la différence de deux numéros = l'écart en jours.
const aujourdhui = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const numero = s => Math.round(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5);
const enDate = n => new Date(n * 864e5).toISOString().slice(0, 10);
const courte = s => `${s.slice(8, 10)}/${s.slice(5, 7)}`;              // « 07/11 »
const longue = s => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`; // « 07/11/2026 »
// --- Pause par pièce ---
// Moi et Numérique continuent pendant les vacances, sauf si je coche
const enPauseParDefaut = p => !/^(moi|numerique)$/.test(simplifier(p.nom).trim());
const pausable = p => typeof p.pause === "boolean" ? p.pause : enPauseParDefaut(p);
// Date où la pièce d'une tâche s'est figée, ou null si le temps y passe
function gelDe(t) {
  if (!etat.pause) return null;
  const p = trouverPiece(t.piece);
  return p === SANS_PIECE ? etat.pause : p.gel || null;
}
// « Aujourd'hui » vu par une tâche : le jour du gel si sa pièce est en pause
const jourRef = t => gelDe(t) || aujourdhui();
const finPause = () => etat.pause && etat.pauseJours ? numero(etat.pause) + etat.pauseJours : null;   // jour du retour
const decaler = (t, n) => {
  const d = s => s ? enDate(numero(s) + n) : s;
  t.fait = d(t.fait); t.report = d(t.report);
};
// Le temps repart dans une pièce (null = tâches sans pièce) au jour n
function degelerPiece(p, n) {
  const gel = p ? p.gel : etat.pause;
  if (gel) etat.taches.filter(t => p ? t.piece === p.id : trouverPiece(t.piece) === SANS_PIECE)
    .forEach(t => decaler(t, Math.max(0, n - numero(gel))));
  if (p) delete p.gel;
}
function finirPause(n) {
  [...etat.pieces, null].forEach(p => degelerPiece(p, n));
  etat.pause = null; etat.pauseJours = 0;
}
// Mes choix de pièces appliqués à la pause en cours (nouvelle pièce, case changée, import)
function appliquerPause() {
  etat.pieces.forEach(p => {
    if (!etat.pause) delete p.gel;
    else if (pausable(p)) p.gel = p.gel || aujourdhui();
    else if (p.gel && p.pause === false) degelerPiece(p, numero(aujourdhui()));   // pas « Moi » figé par une pause d'avant la 1.2.2
  });
}
// Retour automatique le jour prévu. Applied in memory at once, but only written once the server copy is known:
// writing from a stale cache would wipe changes made on the other device.
let retourAEcrire = false;
function retourAuto(serveurVu) {
  const f = finPause();
  if (f && numero(aujourdhui()) >= f) {
    finirPause(f);
    retourAEcrire = true;
    afficherToast("De retour : compteurs repartis", null);
  }
  if (retourAEcrire && serveurVu) sauver();
}
const serveurOK = () => MODE_DEMO || (navigator.onLine && !!metaSynchro && !metaSynchro.fromCache);

// --- Fréquences : jours, semaines ou mois ---
const UNITES = { j: "j", sem: "sem.", mois: "mois" };
const MAX_FREQ = { j: 365, sem: 52, mois: 24 };
const texteFreq = t => `${t.freq} ${UNITES[t.unite] || "j"}`;
// Conversion automatique des jours « ronds » : 30, 60, 90 j → 1, 2, 3 mois ;
// 7, 14, 21 j → 1, 2, 3 sem. ; 15 j → 2 sem. (Excel, lui, garde tout en jours.)
function convertirFreq(freq, unite) {
  if (unite !== "j") return { freq, unite };
  if (freq % 30 === 0) return { freq: freq / 30, unite: "mois" };
  if (freq === 15) return { freq: 2, unite: "sem" };
  if (freq % 7 === 0) return { freq: freq / 7, unite: "sem" };
  return { freq, unite };
}
// Fréquence en jours, pour Excel (1 mois = 30 j, 1 sem. = 7 j)
const enJours = t => t.freq * (t.unite === "mois" ? 30 : t.unite === "sem" ? 7 : 1);
// Ajoute la fréquence d'une tâche à un jour (numéro de jour).
// En mois, on garde le même jour du mois (7 nov. → 7 fév.) ; un 31 qui n'existe pas
// devient le dernier jour du mois (31 janv. + 1 mois → 28 ou 29 fév.).
function plusFreq(n, t) {
  if (t.unite === "mois") {
    const d = new Date(n * 864e5), jour = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + t.freq);
    const dernier = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(jour, dernier));
    return Math.round(d / 864e5);
  }
  return n + t.freq * (t.unite === "sem" ? 7 : 1);
}
// Longueur d'un « tour » de la tâche, en jours (sert à remplir la barre de vie)
const duree = t => t.fait ? plusFreq(numero(t.fait), t) - numero(t.fait)
  : t.freq * (t.unite === "mois" ? 30 : t.unite === "sem" ? 7 : 1);

// Échéance d'une tâche (numéro de jour) : la date choisie avec « Plus tard » s'il y en a une,
// sinon dernière fois + fréquence. Jamais faite = à faire tout de suite.
const echeance = t => t.report ? numero(t.report) : t.fait ? plusFreq(numero(t.fait), t) : numero(jourRef(t));
// Jours restants avant l'échéance (négatif = en retard)
const reste = t => echeance(t) - numero(jourRef(t));
// Vie de la tâche, de 1 (toute propre) à 0 (à faire) : c'est la barre de vie
const vie = t => Math.max(0, Math.min(1, reste(t) / duree(t)));
// --- Équilibrage (v1.2.1) ---
// Limite « à faire » en jours : x % du délai (Réglages › Tâches), plafonnée à 1 semaine
// (sinon une tâche de 90 j serait à faire 18 j avant). Propre = au-dessus de la limite.
const limite = t => Math.min((+lireReglage("limite") || 20) / 100 * duree(t), 7);
const estPropre = t => reste(t) > limite(t);
const classeTache = t => estPropre(t) ? "ok" : reste(t) > limite(t) / 2 ? "moyen" : "bas";
const VERT = 70; // score à partir duquel jauge et plan sont verts ; plancher d'une tâche propre
const classeScore = s => s >= VERT ? "ok" : s >= VERT / 2 ? "moyen" : "bas";
const joursCourt = r => r > 0 ? r + " j" : r === 0 ? "auj." : "+" + -r + " j";
const joursLong = r => r > 1 ? `dans ${r} j` : r === 1 ? "demain" : r === 0 ? "aujourd'hui" : `retard ${-r} j`;
// Score de propreté (jauge, pièces, plan), en % :
// - propre = 70 à 100 %, donc une pièce où rien n'est à faire est toujours verte
// - à faire = 70 à 0 % ; en retard = négatif, jusqu'à -0,5 (une fréquence entière de retard)
// - plus une tâche est basse, plus elle pèse (x1 à x2)
function valeurTache(t) {
  const r = reste(t), v = vie(t), l = limite(t) / duree(t), p = VERT / 100;
  if (r < 0) return Math.max(-1, r / duree(t)) / 2;
  return estPropre(t) ? p + (1 - p) * (v - l) / (1 - l) : p * v / l;
}
const score = taches => {
  if (!taches.length) return 100;
  let somme = 0, poids = 0;
  taches.forEach(t => { const v = valeurTache(t), w = 2 - Math.max(0, v); somme += w * v; poids += w; });
  return Math.max(0, Math.round(somme / poids * 100));
};
// Tri par urgence : la plus en retard d'abord
const parUrgence = (a, b) => reste(a) - reste(b) || vie(a) - vie(b) || a.nom.localeCompare(b.nom, "fr");

// --- Semaine et périodes (vue À faire, v1.2.0) ---
const JOURS_SEM = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const MOIS = ["janv.", "févr.", "mars", "avril", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const jourUTC = n => new Date(n * 864e5);
const jourMois = n => `${jourUTC(n).getUTCDate()} ${MOIS[jourUTC(n).getUTCMonth()]}`;
const lundi = n => n - (jourUTC(n).getUTCDay() + 6) % 7;
// Calendar day where a task sits; late = today. Frozen tasks are left out of À faire and the calendar.
const actives = () => etat.taches.filter(t => !gelDe(t));
const jourPrevu = t => numero(aujourdhui()) + Math.max(0, reste(t));
// « Régulière » = 1 semaine ou moins : hors des cadres par semaine
const reguliere = t => enJours(t) <= 7;
function quand(t) {
  const r = reste(t), n = jourPrevu(t), auj = numero(aujourdhui());
  if (r <= 0) return joursCourt(r);
  if (r === 1) return "demain";
  return n > lundi(auj) + 20 ? jourMois(n) : `${JOURS_SEM[jourUTC(n).getUTCDay()]} ${jourUTC(n).getUTCDate()}`;
}

// ---------- 2. Stockage ----------
// Mode démo (adresse se terminant par ?demo) : données gardées dans ce navigateur seulement.
const MODE_DEMO = new URLSearchParams(location.search).has("demo");

let refDoc = null;          // emplacement de mes données dans Firestore
let auth = null;
let dernierJSON = "";       // pour ne pas tout redessiner si rien n'a changé

// Enregistre l'état. Firestore garde l'écriture en attente si on est hors ligne,
// et l'envoie tout seul au retour du réseau. La dernière modification gagne.
let videHorsLigne = false;  // données pas encore reçues (1er lancement sans réseau)
// false until refDoc's 1st snapshot: Inventaire's listeners can answer first (shared cache) and used to draw an
// empty home; saving from there replaced the whole document
let charge = false;
function sauver() {
  if (!charge && !MODE_DEMO) { afficherToast("Chargement : réessaie dans un instant", null); return; }
  // Écrire maintenant écraserait mes vraies données au retour du réseau
  if (videHorsLigne) { afficherToast("Hors ligne : attends le réseau pour modifier", null); return; }
  dernierJSON = enTexte(etat);
  retourAEcrire = false;
  if (MODE_DEMO) {
    try { localStorage.setItem("clean-demo", dernierJSON); } catch (e) { /* stockage plein ou bloqué */ }
    return;
  }
  if (!refDoc) return;
  setDoc(refDoc, { ...etat, maj: serverTimestamp() }).catch(err => {
    console.error(err);
    afficherToast("Échec de l'enregistrement", null);
  });
}

function demarrerFirebase() {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  // Cache local permanent : l'appli fonctionne hors ligne avec la dernière copie connue
  const db = initializeFirestore(app, {
    ignoreUndefinedProperties: true,
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
  });
  onAuthStateChanged(auth, user => {
    if (!user) { montrer("connexion"); return; }
    texteCompte = `Connecté : ${user.displayName || user.email}`;
    // Mes données : users/{mon uid}/app-clean-to-go/donnees
    refDoc = doc(db, "users", user.uid, NOM_APPLI, "donnees");
    ecouterInventaire(db, user.uid);
    onSnapshot(refDoc, { includeMetadataChanges: true }, snap => {
      majSynchro(snap.metadata);
      charge = true;
      if (!snap.exists()) {
        // Première utilisation : données de départ. Seulement si la réponse vient vraiment
        // du serveur, sinon on risquerait d'écraser mes vraies données en étant hors ligne.
        if (!snap.metadata.fromCache) { videHorsLigne = false; GardeFiche.horsLigne(false); etat = etatVide(); sauver(); router(); }
        // Hors ligne et rien en mémoire : appli vide + bandeau (sinon écran blanc), sans rien enregistrer
        else if (!dernierJSON) { videHorsLigne = true; GardeFiche.horsLigne(true); etat = etatVide(); router(); }
        return;
      }
      if (videHorsLigne) { videHorsLigne = false; GardeFiche.horsLigne(false); }
      const recu = normaliser(snap.data());
      const json = enTexte(recu);
      if (json === dernierJSON) { retourAuto(!snap.metadata.fromCache); return; } // rien de neuf (souvent : mon propre enregistrement)
      etat = recu;
      retourAEcrire = false;
      NotesIdees.maj(etat.idees); // Réglages › Notes : un autre appareil a pu les changer
      dernierJSON = json;
      retourAuto(!snap.metadata.fromCache);
      router();
    });
  });
}

function demarrerDemo() {
  try { etat = normaliser(JSON.parse(localStorage.getItem("clean-demo")) || etatVide()); }
  catch (e) { etat = etatVide(); }
  texteCompte = "Mode démo : sur cet appareil seulement";
  planInv = PLAN_DEMO;
  majSynchro(null);
  retourAuto(true);
  router();
}

async function seConnecter() {
  const fournisseur = new GoogleAuthProvider();
  $("connexion-erreur").hidden = true;
  try {
    await signInWithPopup(auth, fournisseur);
  } catch (err) {
    // Si la fenêtre de connexion est bloquée, on passe par une redirection
    if (err.code === "auth/popup-blocked" || err.code === "auth/operation-not-supported-in-this-environment") {
      signInWithRedirect(auth, fournisseur);
    } else if (err.code !== "auth/popup-closed-by-user" && err.code !== "auth/cancelled-popup-request") {
      $("connexion-erreur").textContent = "Connexion impossible : " + err.message;
      $("connexion-erreur").hidden = false;
    }
  }
}

// Indicateur de synchro (Réglages → Compte) : synchronisé / en attente / hors ligne
let metaSynchro = null;
function majSynchro(meta) {
  if (meta !== undefined) metaSynchro = meta;
  let classe = "ok", ic = "cloud-check", texte = "Synchronisé";
  if (!navigator.onLine) { classe = "off"; ic = "cloud-off"; texte = "Hors ligne : envoi au retour du réseau"; }
  else if (metaSynchro && metaSynchro.hasPendingWrites) { classe = "attente"; ic = "cloud-up"; texte = "En attente d'envoi"; }
  if (MODE_DEMO) { classe = "off"; ic = "cloud-off"; texte = "Mode démo : pas de synchro"; }
  document.querySelectorAll(".synchro").forEach(el => {
    el.className = "synchro " + classe;
    el.querySelector("use").setAttribute("href", PLANCHE + ic);
  });
  $("synchro-texte").textContent = texte;
}
window.addEventListener("online", () => majSynchro());
window.addEventListener("offline", () => majSynchro());

// ---------- Plan de l'appart (lu dans Inventaire, même compte Firebase) ----------
// On lit en direct le plan d'un lieu d'Inventaire et les noms de ses pièces :
// users/{uid}/app-inventaire/donnees/elements. Lecture seule, jamais d'écriture.
// Le cache Firestore garde la dernière copie : ça marche aussi hors ligne.
let planInv = null;            // plan normalisé (plan.js), ou null
let nomsInv = new Map();       // id d'élément Inventaire -> nom (pièces reliées au plan)
let erreurPlan = "";           // affichée à la place du plan si la lecture échoue
function ecouterInventaire(db, uid) {
  const base = collection(db, "users", uid, "app-inventaire", "donnees", "elements");
  const erreur = err => { console.warn("Plan Inventaire illisible", err); erreurPlan = "Plan d'Inventaire illisible"; router(); };
  // Requêtes sur un seul champ : pas besoin d'index composé, et on évite de charger les photos de tous les objets.
  // Lieu choisi : le lieu principal d'Inventaire, sinon le premier lieu qui a un plan
  // (piège rencontré : souvent aucun lieu n'est marqué principal).
  onSnapshot(query(base, where("type", "==", "lieu")), snap => {
    const avecPlan = snap.docs.map(d => d.data()).filter(d => !d.archive && !d.parent)
      .map(d => ({ d, p: normaliserPlan(d.plan) })).filter(x => !planVide(x.p))
      .sort((a, b) => (b.d.principal ? 1 : 0) - (a.d.principal ? 1 : 0) || (a.d.cree || 0) - (b.d.cree || 0));
    planInv = avecPlan.length ? avecPlan[0].p : null;
    erreurPlan = "";
    router();
  }, erreur);
  onSnapshot(query(base, where("type", "==", "piece")), snap => {
    nomsInv = new Map(snap.docs.map(d => [d.id, String(d.data().nom || "")]));
    router();
  }, erreur);
}
// Mode démo : un petit appart pour essayer
const rect = (id, nom, x, y, w, h) => ({ id, nom, pts: [x, y, x + w, y, x + w, y + h, x, y + h] });
const PLAN_DEMO = normaliserPlan({
  pieces: [rect("d1", "Salon", 0, 0, 420, 360), rect("d2", "Cuisine", 420, 0, 260, 220), rect("d3", "Salle de bain", 420, 220, 260, 140),
    rect("d4", "Chambre", 0, 360, 380, 300), rect("d5", "Entrée", 380, 360, 300, 140)],
  portes: [], meubles: [{ id: "m1", mod: "canape", x: 200, y: 60, w: 200, h: 90 }, { id: "m2", mod: "lit2", x: 190, y: 510, w: 160, h: 200 },
    { id: "m3", mod: "plaques", x: 640, y: 40, w: 60, h: 60 }, { id: "m4", mod: "baignoire", x: 550, y: 320, w: 170, h: 75 }]
});

const vraiNom = pp => pp.nom || nomsInv.get(pp.lien) || "";
// Pièce sans nom dans Inventaire : « Pièce 2 »… (pour pouvoir la reconnaître et la choisir)
const nomPlan = pp => vraiNom(pp) || "Pièce " + (planInv.pieces.indexOf(pp) + 1);
// Où va une pièce de Clean to go sur le plan (réglé dans Mes pièces, champ « plan », synchronisé) :
//   ""  = auto : la pièce du plan qui a le même nom (« Tout… » = tout l'appart), sinon à côté
//   "tout" = bouton sous le plan ; "cote" = vignette à côté ; sinon id d'une pièce du plan
function lienPiece(p) {
  if (!planInv) return "cote";
  if (p.plan === "tout" || p.plan === "cote") return p.plan;
  if (p.plan && planInv.pieces.some(x => x.id === p.plan)) return p.plan;
  const n = simplifier(p.nom).trim();
  if (n.startsWith("tout")) return "tout";
  // Même nom, sinon l'un contient l'autre (« Principale » = « Pièce principale »)
  const noms = planInv.pieces.map(x => [x, simplifier(vraiNom(x)).trim()]).filter(([, m]) => m.length >= 4);
  const pp = (noms.find(([, m]) => m === n) || noms.find(([, m]) => n.includes(m) || m.includes(n)) || [])[0];
  return pp ? pp.id : "cote";
}
// Couleur de propreté : vert à partir de VERT, puis jaune (moitié) et rouge (0 %)
const teinte = s => `hsl(${s >= VERT ? 120 : Math.round(s * 120 / VERT)} var(--plan-sat) var(--plan-lum))`;
// Vignettes à côté du plan : icône devinée d'après le nom
function iconeVignette(nom) {
  const n = simplifier(nom);
  if (/^moi|perso|corps|hygien/.test(n)) return "user";
  if (/numer|ordi|info|pc\b|tel/.test(n)) return "device-laptop";
  if (/lessive|linge/.test(n)) return "wash-machine";
  return "";
}
// Tâches d'une case du plan (celles de ses pièces), ou d'une pièce de Clean to go (vignette, bouton Tout l'appart)
const tachesSalle = cle => cle.piece
  ? etat.taches.filter(t => trouverPiece(t.piece).id === cle.piece)
  : etat.taches.filter(t => lienPiece(trouverPiece(t.piece)) === cle.plan);

function afficherPlanMaison() {
  const zone = $("plan-maison");
  const veut = lireReglage("haut") === "plan", actif = veut && planInv;
  zone.hidden = !veut;
  zone.classList.toggle("sans-plan", !actif);
  if (!actif) { zone.textContent = erreurPlan || (MODE_DEMO || refDoc ? "Pas de plan dessiné dans Inventaire" : ""); return; }
  const { box } = cadrage(planInv, []);
  const W = Math.max(200, zone.clientWidth - 64), H = 170;
  const k = Math.max(box.w / W, box.h / H);   // cm par pixel : textes de taille fixe à l'écran
  let fonds = "", textes = "";
  for (const pp of planInv.pieces) {
    const ts = tachesSalle({ plan: pp.id });
    const s = ts.length ? score(ts) : null;
    if (s !== null) fonds += `#plan-maison [data-id="${pp.id}"] { fill: ${teinte(s)}; }`;
    const [x, y] = centroide(pp.pts), nom = nomPlan(pp);
    textes += `<text class="pa-nom${s === null ? " neutre" : ""}" x="${x}" y="${y - (s !== null ? 6 * k : 0)}" font-size="${10 * k}">${echapper(nom)}</text>`
      + (s !== null ? `<text class="pa-pct" x="${x}" y="${y + 7 * k}" font-size="${11 * k}">${s} %</text>` : "");
  }
  const avec = l => etat.pieces.filter(p => lienPiece(p) === l && etat.taches.some(t => t.piece === p.id));
  const cote = avec("cote"), tout = avec("tout");
  const sc = p => score(etat.taches.filter(t => t.piece === p.id));
  zone.innerHTML = `<style>${fonds}</style><div class="pa-haut">
    <svg class="pa-svg" viewBox="${box.x} ${box.y} ${box.w} ${box.h}" preserveAspectRatio="xMidYMid meet">${contenuSVG(planInv, { k, sansNoms: true })}${textes}</svg>
    ${cote.length ? `<div class="pa-cote">${cote.map(p => {
      const s = sc(p), ic = iconeVignette(p.nom);
      return `<button class="pa-vign" data-vign="${p.id}" style="--pa-t:${teinte(s)}" aria-label="${echapper(p.nom)}">
        ${ic ? icone(ic) : `<b>${echapper(p.nom.slice(0, 3))}</b>`}<span class="mono">${s}%</span></button>`;
    }).join("")}</div>` : ""}</div>
    ${tout.map(p => { const s = sc(p);
      return `<button class="pa-tout" data-vign="${p.id}" style="--pa-t:${teinte(s)}">${icone("home")}<span class="nom">${echapper(p.nom)}</span><span class="mono">${s} %</span></button>`;
    }).join("")}`;
}
function centroide(f) {
  let A = 0, cx = 0, cy = 0;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const c = f[j] * f[i + 1] - f[i] * f[j + 1];
    A += c; cx += (f[j] + f[i]) * c; cy += (f[j + 1] + f[i + 1]) * c;
  }
  if (Math.abs(A) < 1) return [f[0], f[1]];
  return [cx / (3 * A), cy / (3 * A)];
}

// ---------- 3. Navigation ----------
// Chaque écran a son adresse (#reglages, #theme, #pieces) : le bouton « retour »
// du téléphone ramène à l'écran précédent, comme dans une vraie appli.

let ecranActuel = "";
let aNavigue = false; // a-t-on changé d'écran depuis l'ouverture ?
function aller(adresse) { aNavigue = true; location.hash = adresse; }
function retour() { if (aNavigue) history.back(); else location.replace("#"); }

function montrer(nom) {
  document.querySelectorAll(".ecran").forEach(e => { e.hidden = e.id !== "ecran-" + nom; });
  if (ecranActuel !== nom) {
    window.scrollTo(0, 0);
    // Petite transition : le nouvel écran glisse depuis la droite (depuis la gauche au retour)
    const e = $("ecran-" + nom);
    if (ecranActuel && animationsCompletes()) {
      e.classList.remove("entre-droite", "entre-gauche");
      void e.offsetWidth; // force le navigateur à relancer l'animation
      e.classList.add(nom === "accueil" ? "entre-gauche" : "entre-droite");
    }
  }
  ecranActuel = nom;
}

function router() {
  if (!MODE_DEMO && !charge) return; // pas encore connecté, ou données pas encore arrivées
  majBoutonsRanger();
  const h = location.hash.slice(1);
  if (h === "reglages") { afficherReglages(); montrer("reglages"); }
  else if (h === "pieces") { afficherPieces(); montrer("pieces"); }
  else if (h === "pause") { afficherPiecesPause(); montrer("pause"); }
  else {
    if (ecranActuel !== "accueil") arrivee = "distribue"; // on revient sur l'écran principal : on redistribue
    afficherAccueil(); montrer("accueil");
  }
  // Une fiche ouverte se met à jour (ex. modification arrivée de l'autre appareil)
  if (ficheOuverte) afficherFiche();
  if (salleOuverte) afficherSalle();
}
window.addEventListener("hashchange", () => {
  modeRanger = false;
  fermerFenetres();
  router();
});

// ---------- 4. Affichage ----------

function icone(nom, classe = "") {
  return `<svg class="ic ${classe}"><use href="${PLANCHE}${nom}"></use></svg>`;
}
// Protège le texte tapé avant de l'afficher (évite qu'un « < » casse la page)
function echapper(t) {
  return String(t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Mode « Modifier » : l'ajout, les croix et la modification n'apparaissent qu'après
// avoir touché le bouton crayon (évite les fausses manips). Il se coupe en changeant d'écran.
let modeRanger = false;
function majBoutonsRanger() {
  document.querySelectorAll("[data-ranger]").forEach(b => {
    b.classList.toggle("actif", modeRanger);
    b.innerHTML = modeRanger ? "OK" : icone(b.dataset.ranger === "modifier" ? "pencil-plus" : "arrows-sort");
  });
}

let rechercheOuverte = false;
let dernierFait = null;   // tâche qu'on vient de faire (pour l'animation de la barre qui se recharge)

// Double barre de vie : la couche rayée se vide de 100 à 50 %, puis celle du dessous de 50 à 0 %
function couchesVie(t) {
  const v = vie(t);
  if (reste(t) < 0) return "";
  // Échéance aujourd'hui : un tout petit bout de barre, pour la distinguer d'une tâche en retard
  return `<i class="${classeTache(t)}" style="width:${Math.max(Math.min(1, v * 2) * 100, 4)}%"></i>`
    + (v > 0.5 ? `<i class="raye" style="width:${(v - 0.5) * 200}%"></i>` : "");
}
const barreVie = t => `<span class="vie">${couchesVie(t)}</span>`;

// Une ligne de tâche. En mode normal : un « rail » avec les actions derrière (Fait / Plus tard)
// et la ligne devant, qu'on fait glisser. En mode Modifier : fréquence + croix.
function ligneTache(t, avecCarre, grise = false, parDate) {
  const p = trouverPiece(t.piece);
  const carre = avecCarre ? `<span class="carre coul-${p.couleur}" title="${echapper(p.nom)}"></span>` : "";
  if (modeRanger) {
    return `<div class="glissiere" data-tache="${t.id}"><div class="tache">${carre}
      <span class="nom">${echapper(t.nom)}</span><span class="freq">${texteFreq(t)}</span>
      <button class="btn-icone retirer" data-suppr="${t.id}" aria-label="Supprimer">${icone("x")}</button></div></div>`;
  }
  const r = reste(t);
  const anim = dernierFait === t.id && animationsCompletes() ? " vient-fait" : "";
  return `<div class="glissiere${anim}${grise ? " propre" : ""}${r < 0 ? " en-retard" : ""}" data-tache="${t.id}">
    <div class="derriere derriere-fait">${icone("check")}Fait</div>
    <div class="derriere derriere-tard">Plus tard${icone("clock")}</div>
    <div class="tache">${carre}<span class="nom">${echapper(t.nom)}</span>
      <span class="jours${r < 0 ? " retard" : ""}">${parDate ? quand(t) : joursCourt(r)}</span>${barreVie(t)}</div></div>`;
}

// --- Haut de l'accueil : bascule Calendrier (7 jours) / Plan ---
let semaineVue = 0;     // 0 = semaine en cours, 1 = la suivante...
let jourVu = null;      // jour touché (numéro) : la liste ne montre que lui
const plisOuverts = new Set();   // cadres dépliés (repliés à chaque ouverture de l'appli)
// Un carré par tâche : plein = rare, creux = régulière
const points = ts => `<span class="points">${ts.map(t =>
  `<i class="coul-${trouverPiece(t.piece).couleur}${reguliere(t) ? " creux" : ""}"></i>`).join("")}</span>`;
function afficherHaut() {
  const plan = lireReglage("haut") === "plan", auj = numero(aujourdhui()), l = lundi(auj) + 7 * semaineVue;
  const debut = jourUTC(l).getUTCMonth() === jourUTC(l + 6).getUTCMonth() ? jourUTC(l).getUTCDate() : jourMois(l);
  $("haut-tete").innerHTML = (plan ? `<span class="nom gauche">Plan</span>`
    : `<button class="btn-icone" data-semaine="-1" aria-label="Semaine précédente"${semaineVue ? "" : ' style="visibility:hidden"'}>${icone("chevron-left")}</button>
      <span class="nom">${debut} – ${jourMois(l + 6)}</span>
      <button class="btn-icone" data-semaine="1" aria-label="Semaine suivante">${icone("chevron-right")}</button>`)
    + `<span class="bascule-vue"><button data-haut="cal" aria-label="Calendrier" aria-pressed="${!plan}">${icone("calendar")}</button>
      <button data-haut="plan" aria-label="Plan" aria-pressed="${plan}">${icone("plan")}</button></span>`;
  $("semaine").hidden = plan;
  if (!plan) $("semaine").innerHTML = [..."LMMJVSD"].map((lettre, i) => {
    const n = l + i, ts = actives().filter(t => jourPrevu(t) === n).sort((a, b) => reguliere(a) - reguliere(b));
    return `<button class="jour${n < auj ? " passe" : n === auj ? " auj" : ""}" data-jour="${n}" aria-pressed="${n === jourVu}">
      <small>${lettre}</small><b>${jourUTC(n).getUTCDate()}</b>${points(ts)}</button>`;
  }).join("");
  afficherPlanMaison();
}
$("haut").addEventListener("click", e => {
  const v = e.target.closest("[data-haut]"), s = e.target.closest("[data-semaine]"), j = e.target.closest("[data-jour]");
  if (v) { changerReglage("haut", v.dataset.haut); jourVu = null; }
  else if (s) { semaineVue = Math.max(0, semaineVue + +s.dataset.semaine); jourVu = null; }
  else if (j) {
    jourVu = jourVu === +j.dataset.jour ? null : +j.dataset.jour;
    // Un jour se lit dans « À faire », hors recherche et hors mode Modifier
    changerReglage("vue", "afaire");
    rechercheOuverte = modeRanger = false;
    $("recherche").value = "";
    majBoutonsRanger();
  } else return;
  cran();
  afficherAccueil();
});

// Vue À faire : un cadre par période
function cadresPeriodes() {
  const auj = numero(aujourdhui()), l = lundi(auj), tout = actives().sort(parUrgence);
  const lignes = ts => ts.map(t => ligneTache(t, true, false, true)).join("");
  let i = 0;
  const ouvert = (titre, ts, vide, classe = "", croix = "") => `<div class="boite" style="--i:${i++}">
    <h2 class="titre-section periode ${classe}"><span class="nom">${titre}</span><span>${ts.length || ""}</span>${croix}</h2>
    ${lignes(ts) || `<p class="vide court">${vide}</p>`}</div>`;
  const pli = (cle, titre, ts) => {
    if (!ts.length) return "";
    const o = plisOuverts.has(cle);
    return `<div class="boite" style="--i:${i++}"><button class="titre-section periode pli${o ? " ouvert" : ""}" data-pli="${cle}" aria-expanded="${o}">
      ${icone("chevron-right")}<span class="nom">${titre}</span>${o ? "" : points(ts.slice(0, 10))}<span class="nb-pli">${ts.length}</span></button>${o ? lignes(ts) : ""}</div>`;
  };
  if (jourVu !== null) {
    return ouvert(jourVu === auj ? "Aujourd'hui" : `${JOURS_SEM[jourUTC(jourVu).getUTCDay()]} ${jourMois(jourVu)}`,
      tout.filter(t => jourPrevu(t) === jourVu), "Rien de prévu", "coul-turquoise",
      `<button class="btn-icone" data-jour-fermer aria-label="Revoir toute la liste">${icone("x")}</button>`);
  }
  const rares = (a, b) => tout.filter(t => !reguliere(t) && jourPrevu(t) >= a && jourPrevu(t) <= b);
  return ouvert("Aujourd'hui", tout.filter(t => jourPrevu(t) === auj), "Tout est fait", "coul-turquoise")
    + ouvert("Cette semaine", rares(auj + 1, l + 6), "Rien de plus")
    + pli("regulieres", "Régulières", tout.filter(t => reguliere(t) && jourPrevu(t) > auj))
    + pli("s1", "Semaine prochaine", rares(l + 7, l + 13))
    + pli("s2", "Dans 2 semaines", rares(l + 14, l + 20))
    + pli("tard", "Plus tard", rares(l + 21, Infinity));
}

// --- En-tête pendant la pause : un banc dans un décor (réglage par appareil) ---
let decorVu;   // drawn scene id, null = none, undefined = nothing drawn yet
function decorActuel() {
  const r = lireReglage("decor");
  if (r !== "aleatoire") return DECORS[r] ? r : "quai";
  // Aléatoire : un tirage par pause, jamais deux fois le même de suite
  if (lireReglage("decorPour") !== etat.pause) {
    const reste = Object.keys(DECORS).filter(k => k !== lireReglage("decorTire"));
    changerReglage("decorTire", reste[Math.floor(Math.random() * reste.length)]);
    changerReglage("decorPour", etat.pause);
  }
  return lireReglage("decorTire");
}
let minuteurDecor = null;
function afficherPause() {
  const ecran = $("ecran-accueil"), nappe = $("nappe"), id = etat.pause ? decorActuel() : null, f = finPause();
  if (id) $("pause-titre").innerHTML = `${DECORS[id].titre}<small>${f ? "retour le " + courte(enDate(f)) : "depuis le " + courte(etat.pause)}</small>`;
  else if (lireReglage("decorPour")) changerReglage("decorPour", null);
  $("btn-pause").setAttribute("aria-label", id ? "Changer la durée ou reprendre" : "Pause");
  if (id === decorVu) return;
  // First draw, or scenery swapped mid-pause: no circle, nothing passing by
  const calme = decorVu === undefined || !!(id && decorVu);
  clearTimeout(minuteurDecor);
  nappe.classList.toggle("calme", calme);
  if (id) { ecran.style.cssText = DECORS[id].v; nappe.innerHTML = DECORS[id].d; }
  else minuteurDecor = setTimeout(() => { nappe.innerHTML = $("pause-titre").innerHTML = ""; }, 800);
  const b = $("btn-pause");
  if (b.offsetWidth) nappe.style.setProperty("--x", b.offsetLeft + b.offsetWidth / 2 + "px");
  void nappe.offsetWidth;
  ecran.classList.toggle("en-pause", !!id);
  $("titre-accueil").setAttribute("aria-label", id ? "Clean to go, en pause" : "Clean to go");
  decorVu = id;
}

function afficherAccueil() {
  const vue = lireReglage("vue") === "pieces" ? "pieces" : "afaire";
  document.querySelectorAll("[data-vue]").forEach(b => b.setAttribute("aria-pressed", b.dataset.vue === vue));
  afficherPause();
  // Jauge « maison propre » (le chiffre tangue doucement, façon jeu, en animations complètes)
  const pct = score(etat.taches);
  $("jauge-remplie").style.width = pct + "%";
  $("jauge-remplie").className = classeScore(pct);
  $("jauge-pct").textContent = pct + " %";
  $("jauge-pct").classList.toggle("tangue", animationsCompletes());
  afficherHaut();
  // Recherche
  $("zone-recherche").hidden = !rechercheOuverte;
  $("btn-recherche").classList.toggle("actif", rechercheOuverte);
  const q = rechercheOuverte ? simplifier($("recherche").value.trim()) : "";
  const garde = t => !q || simplifier(t.nom + " " + trouverPiece(t.piece).nom).includes(q);
  const ajout = piece => modeRanger
    ? `<button class="ligne-ajout" data-ajouter="${piece || ""}">${icone("plus")}Ajouter une tâche</button>` : "";

  // Les lignes d'une boîte : d'abord ce qui presse, puis la ligne repliable « › N tâches propres »
  // (dépliée : les tâches propres, grisées). En mode Modifier ou pendant une recherche, tout est visible.
  const ouvertes = lireReglage("propres") === "ouvertes";
  const lignes = (taches, avecCarre) => {
    if (modeRanger || q) return taches.map(t => ligneTache(t, avecCarre)).join("");
    const aFaire = taches.filter(t => !estPropre(t)), propres = taches.filter(estPropre);
    let h = aFaire.map(t => ligneTache(t, avecCarre)).join("");
    if (propres.length && lireReglage("propres") !== "cachees") {
      h += `<button class="ligne-propres${ouvertes ? " ouvert" : ""}" data-replier>${icone("chevron-right")}
        <span class="nom">${propres.length} tâche${propres.length > 1 ? "s" : ""} propre${propres.length > 1 ? "s" : ""}</span></button>`;
      if (ouvertes) h += propres.map(t => ligneTache(t, avecCarre, true)).join("");
    }
    return h;
  };

  let html = "";
  // Mode 2 colonnes (Réglages) : seulement pour la vue Pièces
  $("liste-taches").classList.toggle("aff-colonnes", vue === "pieces" && lireReglage("colonnes") === "2col");
  if (vue === "afaire") {
    // Par période ; en recherche ou en mode Modifier : une seule boîte, tout visible
    const liste = actives().filter(garde).sort(parUrgence);
    html = !q && !modeRanger && etat.taches.length ? cadresPeriodes() : `<div class="boite" style="--i:0">${lignes(liste, true)}
      ${!liste.length && !modeRanger ? `<p class="vide">${q ? "Rien trouvé" : "Aucune tâche"}</p>` : ""}${ajout("")}</div>`;
  } else {
    // Une boîte par pièce (avec son propre %), puis les tâches sans pièce s'il y en a
    const groupes = [...etat.pieces, SANS_PIECE].map(p => ({
      p, taches: etat.taches.filter(t => (trouverPiece(t.piece).id === p.id) && garde(t)).sort(parUrgence),
      toutes: etat.taches.filter(t => trouverPiece(t.piece).id === p.id)
    })).filter(g => g.p.id === "?" ? g.taches.length : (!q || g.taches.length));
    // --i = numéro du cadre : décale ses mouvements (flotter, reflet, distribution) par rapport aux voisins
    html = groupes.map((g, i) => `<div class="boite${gelDe({ piece: g.p.id }) ? " gelee" : ""}" data-boite="${g.p.id}" style="--i:${i}">
      <h2 class="titre-section coul-${g.p.couleur}"><span class="nom">${echapper(g.p.nom)}</span>${gelDe({ piece: g.p.id }) ? icone("pause-ronde") : ""}<span>${g.toutes.length ? score(g.toutes) + " %" : ""}</span></h2>
      ${lignes(g.taches, false)}${g.p.id === "?" ? "" : ajout(g.p.id)}</div>`).join("")
      || `<p class="vide">Rien trouvé</p>`;
  }
  $("liste-taches").innerHTML = html;
  dernierFait = null;
  // Arrivée des cadres façon cartes (mode Balatro) : distribués à l'ouverture, retournés au changement d'onglet
  if (arrivee && modeBalatro()) {
    document.querySelectorAll("#liste-taches .boite").forEach(b => b.classList.add(arrivee));
  }
  arrivee = null;
}
// Prochaine arrivée de cadres à animer : "distribue" (ouverture) ou "retourne" (onglet), ou rien
let arrivee = "distribue";

// --- Réglages ---
// --- Réglages : écran dessiné par reglages-communs.js (même ordre partout) ---
let texteCompte = "";
ReglagesCommuns.init({
  appli: NOM_APPLI, nom: "Clean to go", version: VERSION, noteAppareil: "CET APPAREIL",
  classes: { titre: "section", ligne: "ligne-choix", nom: "nom", valeur: "valeur", segments: "segments",
    inter: "interrupteur", bascule: "bascule", boutons: "boutons", bouton: "btn",
    panneau: "panneau-plein", tete: "barre coul-gris", teteTitre: "titre", retour: "btn-icone" },
  icone: nom => nom === "chevron" ? icone("chevron-right", "fleche-droite") : "",
  theme: { lire: () => lireReglage("theme"), changer: v => { changerReglage("theme", v); window.appliquerTheme(v); } },
  // pas ouvert à vide hors ligne : la suite de la frappe remplacerait les vraies notes au retour du réseau
  notes: () => { if (videHorsLigne) sauver(); else NotesIdees.ouvrir(etat.idees, texte => { etat.idees = texte; sauver(); }); },
  excel: { exporter: exporterExcel, importer: () => $("fichier-import").click() },
  compte: { info: () => texteCompte, synchro: $("bloc-synchro"), deconnecter: MODE_DEMO ? null : () => {
    if (confirm("Se déconnecter ? Tes données restent en sécurité dans ton compte.")) signOut(auth).then(() => location.reload());
  } },
  reinit: { cles: ["clean-feeling"] },
  pret: () => MODE_DEMO || !!refDoc,
  apres: () => majSynchro()
});
const regl = (nom, apres = () => {}) => ({ lire: () => lireReglage(nom), changer: v => { changerReglage(nom, v); apres(); } });
// Vibration / son : un essai pour sentir / entendre le résultat
const interFeeling = (nom, titre) => ({ nom: titre, interrupteur: true, ...regl(nom, essai) });
function afficherReglages() {
  ReglagesCommuns.dessiner($("reglages-communs"), {
    avant: [
      { titre: "Pièces", lignes: [
        { nom: "Mes pièces", valeur: String(etat.pieces.length), ouvrir: () => aller("pieces") }
      ] },
      { titre: "Tâches", lignes: [
        { nom: "Propre jusqu'à", choix: [[10, "10 %"], [20, "20 %"], [30, "30 %"]], ...regl("limite") },
        { nom: "Plus tard", choix: [[0, "Demander"], [1, "1 j"], [2, "2 j"], [3, "3 j"]], ...regl("tard") },
        { nom: "Cacher les propres", interrupteur: true, lire: () => lireReglage("propres") === "cachees",
          changer: v => changerReglage("propres", v ? "cachees" : "fermees") },
        { nom: "Pièces en pause", valeur: `${etat.pieces.filter(estEnPause).length} sur ${etat.pieces.length}`, ouvrir: () => aller("pause") }
      ] }
    ],
    affichage: [
      { nom: "Style", choix: [["net", "Brut net"], ["eponge", "Éponge"], ["actuel", "Actuel"]], lire: () => lireReglage("style"),
        changer: v => { changerReglage("style", v); window.appliquerStyle(v); } },
      { nom: "Vue Pièces", choix: [["liste", "Liste"], ["2col", "2 col."]], lire: () => lireReglage("colonnes") || "liste",
        changer: v => changerReglage("colonnes", v) },
      { nom: "Animations", choix: [["simples", "Simples"], ["completes", "Complètes"], ["balatro", "Balatro"]], ...regl("animations", appliquerAnimations) },
      { nom: "Vieil écran", choix: [["aucun", "Aucun"], ["leger", "Léger"], ["fort", "Fort"]], lire: () => lireReglage("ecran") || "aucun",
        changer: v => { changerReglage("ecran", v); appliquerAnimations(); } },
      { nom: "Décor de pause", liste: [...Object.entries(DECORS).map(([k, d]) => [k, d.nom]), ["aleatoire", "Aléatoire"]], ...regl("decor") },
      peutVibrer ? interFeeling("vibration", "Vibration") : null,
      interFeeling("son", "Son")
    ]
  });
}
// --- Pièces en pause (réglage synchronisé ; agit tout de suite si une pause est en cours) ---
const estEnPause = p => etat.pause ? !!p.gel : pausable(p);
function afficherPiecesPause() {
  $("liste-pause").innerHTML = etat.pieces.map(p => `<button class="interrupteur" data-pause-piece="${p.id}" aria-pressed="${estEnPause(p)}">
    <span class="carre coul-${p.couleur}"></span><span class="nom">${echapper(p.nom)}</span><span class="bascule"></span></button>`).join("")
    || `<p class="vide">Aucune pièce</p>`;
}
$("liste-pause").addEventListener("click", e => {
  const b = e.target.closest("[data-pause-piece]"), p = b && etat.pieces.find(x => x.id === b.dataset.pausePiece);
  if (!p) return;
  p.pause = !estEnPause(p);
  appliquerPause();
  cran();
  sauver();
  afficherPiecesPause();
});
// --- Mes pièces ---
function afficherPieces() {
  $("liste-pieces").innerHTML = etat.pieces.map(p => {
    const nb = etat.taches.filter(t => t.piece === p.id).length;
    return `<div class="piece" data-piece="${p.id}">
      <div class="ligne">
        ${modeRanger ? `<span class="poignee" aria-label="Déplacer">${icone("grip-vertical")}</span>` : `<span class="carre coul-${p.couleur}"></span>`}
        <input class="p-nom" value="${echapper(p.nom)}" aria-label="Nom de la pièce">
        <span class="nb">${String(nb).padStart(2, "0")}</span>
        <button class="btn-icone" data-suppr-piece="${p.id}" aria-label="Supprimer">${icone("trash")}</button>
      </div>
      ${modeRanger ? "" : `<div class="nuancier">${COULEURS.map(k =>
        `<button type="button" class="coul-${k} ${k === p.couleur ? "choisie" : ""}" data-couleur="${k}" aria-label="Couleur ${k}"></button>`).join("")}</div>
        ${planInv ? choixPlan(p) : ""}`}
    </div>`;
  }).join("");
}

// Liste « Plan » d'une pièce (Mes pièces) : auto / une pièce du plan / tout l'appart / à côté
function choixPlan(p) {
  const auto = { ...p, plan: "" }, l = lienPiece(auto);
  const nomAuto = l === "tout" ? "Tout l'appart" : l === "cote" ? "À côté" : nomPlan(planInv.pieces.find(x => x.id === l));
  const opt = (v, t) => `<option value="${v}"${(p.plan || "") === v ? " selected" : ""}>${echapper(t)}</option>`;
  return `<label class="p-plan"><span>Plan</span><select data-plan-piece aria-label="Place sur le plan">
    ${opt("", "Auto · " + nomAuto)}${planInv.pieces.filter(x => nomPlan(x)).map(x => opt(x.id, nomPlan(x))).join("")}
    ${opt("tout", "Tout l'appart")}${opt("cote", "À côté du plan")}</select></label>`;
}

// ---------- 5. Actions ----------

// Message en bas de l'écran pendant 5 secondes, avec un bouton « Annuler » optionnel
let minuteurToast = null;
let actionAnnuler = null;
function afficherToast(texte, annuler) {
  $("toast-texte").textContent = texte;
  $("toast-annuler").hidden = !annuler;
  actionAnnuler = annuler;
  $("toast").hidden = false;
  clearTimeout(minuteurToast);
  minuteurToast = setTimeout(() => { $("toast").hidden = true; actionAnnuler = null; }, 5000);
}
$("toast-annuler").addEventListener("click", () => {
  if (actionAnnuler) actionAnnuler();
  $("toast").hidden = true;
});

// Fait un changement en gardant une photo de l'état d'avant, pour pouvoir
// tout remettre si j'appuie sur « Annuler ».
function avecAnnulation(texte, action) {
  const avant = structuredClone(etat);
  action();
  sauver();
  router();
  afficherToast(texte, () => { etat = avant; sauver(); router(); });
}

// Tâche faite (aujourd'hui, ou un autre jour choisi au calendrier) : l'échéance repart de la date la plus récente
// « origine » = l'endroit de l'écran d'où partent les effets (la ligne glissée, ou le bouton Fait).
function marquerFait(id, origine, j) {
  const t = trouverTache(id);
  if (!t) return;
  j = j || jourRef(t);
  // On note les scores AVANT, pour savoir combien on a gagné (et si une pièce passe à 100 %)
  const avant = { maison: score(etat.taches), piece: scorePiece(t.piece) };
  tacheFaite();
  dernierFait = id;
  const recent = !t.fait || j >= t.fait;
  avecAnnulation(`« ${t.nom} » fait${j === jourRef(t) ? "" : " le " + courte(j)}`, () => {
    if (recent) { t.fait = j; t.report = null; }
    t.histo = [...new Set([j, ...t.histo])].sort().reverse().slice(0, 30);
  });
  if (recent && animationsCompletes()) feteFait(t, origine, avant);
}
// Dates connues. After a pause, fait is shifted but histo keeps the real dates.
const datesFaites = t => t.histo.length ? t.histo : t.fait ? [t.fait] : [];
function retirerDate(id, j) {
  const t = trouverTache(id);
  if (!t) return;
  avecAnnulation(`« ${t.nom} » : ${courte(j)} retiré`, () => {
    const derniere = j === t.fait || (j === datesFaites(t)[0] && !t.histo.includes(t.fait));
    t.histo = t.histo.filter(x => x !== j);
    if (derniere) { t.fait = t.histo[0] || null; t.report = null; }
  });
}

// --- Petit calendrier maison, par-dessus tout ---
// ouvrirCal(bouton, dates cochées, choisir(jour), dernier jour permis, mois affiché) ; jours futurs bloqués.
// Pas de jeton GardeFiche à lui : toujours ouvert depuis une fenêtre, c'est quitterFenetres() qui le ferme au retour.
let calOuvert = null;
function ouvrirCal(ancre, dates, choisir, max, debut = max) {
  calOuvert = { ancre, dates, choisir, max, mois: debut.slice(0, 7) };
  $("cal-voile").hidden = false;
  dessinerCal();
}
function fermerCal() { calOuvert = null; $("cal-voile").hidden = true; }
function dessinerCal() {
  const { ancre, dates, mois, max } = calOuvert;
  const [a, m] = mois.split("-").map(Number), p = numero(mois + "-01"), nb = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const fleche = (sens, nom, cache) => `<button type="button" class="btn-icone" data-cal-mois="${sens}" aria-label="${nom}"${cache ? ' style="visibility:hidden"' : ""}>${icone(sens < 0 ? "chevron-left" : "chevron-right")}</button>`;
  let h = `<h2 class="titre-section">${fleche(-1, "Mois précédent")}<span class="nom">${MOIS[m - 1]} ${a}</span>${fleche(1, "Mois suivant", mois >= max.slice(0, 7))}</h2>
    <div class="cal-jours">${[..."LMMJVSD"].map(x => `<small>${x}</small>`).join("")}${"<i></i>".repeat(p - lundi(p))}`;
  for (let k = 0; k < nb; k++) {
    const j = enDate(p + k), fait = dates.includes(j);
    h += j > max ? `<span>${k + 1}</span>`
      : `<button type="button" class="${fait ? "fait" : ""}${j === max ? " auj" : ""}" data-cal-jour="${j}" aria-pressed="${fait}">${k + 1}</button>`;
  }
  const boite = $("cal");
  boite.innerHTML = h + "</div>";
  // Sous le bouton ; au-dessus s'il n'y a pas la place ; jamais hors de l'écran
  const r = ancre.getBoundingClientRect(), H = boite.offsetHeight, L = boite.offsetWidth, borne = (v, max) => Math.max(8, Math.min(v, max));
  const y = r.bottom + 6 + H + 8 <= innerHeight ? r.bottom + 6 : r.top - 6 - H;
  boite.style.top = borne(y, innerHeight - H - 11) + "px";
  boite.style.left = borne(r.left + r.width / 2 - L / 2, innerWidth - L - 11) + "px";
}
$("cal-voile").addEventListener("click", e => {
  if (e.target === $("cal-voile")) { fermerCal(); return; }
  const m = e.target.closest("[data-cal-mois]"), j = e.target.closest("[data-cal-jour]");
  if (m) {
    const [a, mo] = calOuvert.mois.split("-").map(Number);
    calOuvert.mois = new Date(Date.UTC(a, mo - 1 + +m.dataset.calMois, 1)).toISOString().slice(0, 7);
    dessinerCal();
  } else if (j) { const { choisir } = calOuvert; fermerCal(); choisir(j.dataset.calJour); }
});
const scorePiece = id => score(etat.taches.filter(x => trouverPiece(x.piece).id === trouverPiece(id).id));

// Plus tard : repousse l'échéance de n jours (à partir d'aujourd'hui si elle est déjà dépassée)
function reporter(id, n, origine) {
  const t = trouverTache(id);
  if (!t) return;
  tacheRepoussee();
  avecAnnulation(`« ${t.nom} » repoussé de ${n} j`, () => {
    t.report = enDate(Math.max(echeance(t), numero(jourRef(t))) + n);
  });
  if (animationsCompletes() && origine) volant(`+${n} j`, origine, { x: origine.x, y: origine.y - 70 }, "jaune");
}

// ---------- Les effets « façon jeu » (seulement en Animations : Complètes) ----------
// Calque transparent posé sur tout l'écran, où naissent confettis et chiffres volants.
const centreDe = el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
const PASTELS = ["#FAC775", "#97C459", "#85B7EB", "#ED93B1", "#F0997B", "#AFA9EC", "#5DCAA5"];

// Confettis : de petits carrés colorés qui jaillissent puis retombent (gravité)
function confettis(o, nombre) {
  for (let i = 0; i < nombre; i++) {
    const c = document.createElement("i");
    c.className = "confetti";
    c.style.cssText = `left:${o.x}px;top:${o.y}px;background:${PASTELS[i % PASTELS.length]}`;
    $("effets").appendChild(c);
    const angle = Math.random() * Math.PI * 2, force = 60 + Math.random() * 110;
    c.animate([
      { transform: "translate(-50%,-50%) rotate(0)" },
      { transform: `translate(${Math.cos(angle) * force}px, ${Math.sin(angle) * force + 90}px) rotate(${Math.random() * 540}deg)`, opacity: 0 }
    ], { duration: 700 + Math.random() * 500, easing: "cubic-bezier(.2,.6,.4,1)" }).onfinish = () => c.remove();
  }
}
// Texte qui s'envole d'un point à un autre (« +3 % » vers la jauge, « +2 j »...) : il gonfle, tangue, puis file
function volant(texte, de, vers, couleur = "vert") {
  const s = document.createElement("span");
  s.className = "volant " + couleur;
  s.textContent = texte;
  s.style.cssText = `left:${de.x}px;top:${de.y}px`;
  $("effets").appendChild(s);
  s.animate([
    { transform: "translate(-50%,-50%) scale(.5)", opacity: 1 },
    { transform: "translate(-50%,-130%) scale(1.5) rotate(-8deg)", opacity: 1, offset: .35 },
    { transform: `translate(calc(-50% + ${vers.x - de.x}px), calc(-50% + ${vers.y - de.y}px)) scale(.7)`, opacity: .2 }
  ], { duration: 950, easing: "cubic-bezier(.5,0,.8,.6)" }).onfinish = () => s.remove();
}
// Petite secousse de l'écran, comme un coup de manette
function secousse() {
  $("ecran-accueil").animate([
    { transform: "translate(0,0)" }, { transform: "translate(-4px,2px)" }, { transform: "translate(4px,-2px)" },
    { transform: "translate(-3px,-1px)" }, { transform: "translate(2px,2px)" }, { transform: "translate(0,0)" }
  ], { duration: 280 });
}
// Un élément « saute » (gros, penché, puis revient)
function saute(el, fort = 1.4) {
  if (el) el.animate([{ transform: "scale(1)" }, { transform: `scale(${fort}) rotate(-5deg)` }, { transform: "scale(.92) rotate(3deg)" }, { transform: "scale(1)" }],
    { duration: 320, easing: "cubic-bezier(.3,1.6,.5,1)" });
}
// La jauge compte de l'ancien score au nouveau, un point à la fois, avec un bip
// de plus en plus aigu à chaque point (comme les scores qui grimpent dans Balatro)
let minuteurCompte = null;
function compterJauge(de, a) {
  clearTimeout(minuteurCompte);
  if (a <= de) return;
  const pas = Math.max(25, Math.min(90, 700 / (a - de)));
  let actuel = de, i = 0;
  const avance = () => {
    actuel++; i++;
    $("jauge-pct").textContent = actuel + " %";
    $("jauge-remplie").style.width = actuel + "%";
    bip(i);
    saute($("jauge-pct"), 1.35);
    if (actuel < a) minuteurCompte = setTimeout(avance, pas);
  };
  $("jauge-pct").textContent = de + " %";
  $("jauge-remplie").style.width = de + "%";
  minuteurCompte = setTimeout(avance, 420); // on attend que le « +X % » arrive à la jauge
}
// Grande bannière en tampon (« CUISINE 100 % ») : jingle, grosse vibration, pluie de confettis
function banniere(texte) {
  const b = document.createElement("div");
  b.className = "banniere";
  b.innerHTML = `<span>${echapper(texte)}</span>`;
  $("effets").appendChild(b);
  b.firstChild.animate([
    { transform: "scale(3) rotate(-30deg)", opacity: 0 },
    { transform: "scale(.9) rotate(-6deg)", opacity: 1, offset: .6 },
    { transform: "scale(1) rotate(-8deg)", opacity: 1 }
  ], { duration: 380, easing: "ease-out", fill: "forwards" });
  pieceComplete();
  confettis({ x: innerWidth / 2, y: innerHeight * 0.4 }, 70);
  setTimeout(() => b.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300 }).onfinish = () => b.remove(), 1500);
}
// Toute la fête d'une tâche faite
function feteFait(t, origine, avant) {
  const o = origine || centreDe($("jauge-pct"));
  const maison = score(etat.taches), piece = scorePiece(t.piece);
  confettis(o, 34);
  secousse();
  const gain = maison - avant.maison;
  volant(gain > 0 ? `+${gain} %` : "OK", o, centreDe($("jauge-pct")));
  compterJauge(avant.maison, maison);
  // La ligne « tâches propres » saute aussi (vue Pièces)
  setTimeout(() => {
    saute(document.querySelector(`[data-boite="${trouverPiece(t.piece).id}"] .ligne-propres`) || document.querySelector(".ligne-propres"), 1.08);
  }, 500);
  if (piece === 100 && avant.piece < 100) {
    setTimeout(() => banniere(`${trouverPiece(t.piece).nom} 100 %`), 1000);
    // Mode Balatro : le cadre de la pièce brille d'un grand reflet
    setTimeout(() => {
      const b = document.querySelector(`[data-boite="${trouverPiece(t.piece).id}"]`);
      if (b && modeBalatro()) { b.classList.remove("brille"); void b.offsetWidth; b.classList.add("brille"); }
    }, 1100);
  }
  else if (maison === 100 && avant.maison < 100) setTimeout(() => banniere("Maison 100 %"), 1000);
}

function supprimerTache(id) {
  const t = trouverTache(id);
  if (!t) return;
  avecAnnulation("Tâche supprimée", () => { etat.taches = etat.taches.filter(x => x.id !== id); });
}

// --- Pause : bulle sous le bouton (durée, puis S'asseoir / De retour) ---
// bulle = { jours } : durée totale depuis le début de la pause, 0 = indéterminé
const PAUSE_MAX = 90;
let bulle = null, jetonBulle = null;
const debutPause = () => numero(etat.pause || aujourdhui());
const pauseMin = () => numero(aujourdhui()) - debutPause() + 1;   // le retour est au plus tôt demain
$("btn-pause").addEventListener("click", () => {
  cran();
  bulle = { jours: etat.pause ? etat.pauseJours : 7 };
  $("pause-voile").hidden = false;
  dessinerBulle();
  jetonBulle = GardeFiche.ouvrir(() => { fermerBulle(); return true; });
});
function fermerBulle() {
  if (!bulle) return;
  bulle = null;
  $("pause-voile").hidden = true;
  GardeFiche.fermer(jetonBulle); jetonBulle = null;
  if (rechargementEnAttente) location.reload();
}
function dessinerBulle() {
  const n = bulle.jours, min = pauseMin(), r = debutPause() + n, change = etat.pause && n !== etat.pauseJours;
  $("pause-duree").innerHTML = n ? `${n} jour${n > 1 ? "s" : ""}<small>retour ${JOURS_SEM[jourUTC(r).getUTCDay()]} ${jourMois(r)}</small>`
    : "Indéterminé<small>jusqu'à mon retour</small>";
  document.querySelectorAll("[data-pause-jours]").forEach(b => {
    const v = +b.dataset.pauseJours;
    b.setAttribute("aria-pressed", v === n);
    b.disabled = v > 0 && v < min;
  });
  $("pause-voile").querySelector('[data-pause-pas="-1"]').disabled = n > 0 && n <= min;
  $("pause-ok").textContent = etat.pause ? "Changer" : "S'asseoir";
  $("pause-ok").hidden = !!etat.pause && !change;
  $("pause-retour").hidden = !etat.pause;
  $("pause-retour").textContent = change ? "De retour" : "Je suis de retour";
  // Bouton à la couleur du décor (sauf tirage au sort pas encore fait)
  const boite = $("pause-bulle"), decor = decorVu || (lireReglage("decor") !== "aleatoire" && decorActuel());
  boite.style.cssText = decor ? DECORS[decor].v : "";
  // Sous le bouton, sans jamais sortir de l'écran
  const a = $("btn-pause").getBoundingClientRect(), L = boite.offsetWidth;
  const x = Math.max(8, Math.min(a.left + a.width / 2 - L / 2, document.documentElement.clientWidth - L - 12));
  boite.style.left = x + "px";
  boite.style.top = a.bottom + 10 + "px";
  boite.style.transformOrigin = `${a.left + a.width / 2 - x}px 0`;
}
$("pause-voile").addEventListener("click", e => {
  if (e.target === $("pause-voile")) { fermerBulle(); return; }
  const pas = e.target.closest("[data-pause-pas]"), duree = e.target.closest("[data-pause-jours]");
  if (pas || duree) {
    const min = pauseMin();
    if (duree) bulle.jours = +duree.dataset.pauseJours;
    else bulle.jours = bulle.jours ? Math.max(min, Math.min(Math.max(PAUSE_MAX, min), bulle.jours + +pas.dataset.pausePas)) : Math.max(7, min);
    cran();
    dessinerBulle();
  } else if (e.target.closest("#pause-ok")) {
    const jours = bulle.jours, deja = !!etat.pause;
    fermerBulle();
    if (videHorsLigne) { sauver(); return; }   // affiche « Hors ligne »
    avecAnnulation(deja ? "Durée changée" : "", () => {
      if (!deja) etat.pause = aujourdhui();
      etat.pauseJours = jours;
      if (!deja) appliquerPause();
    });
    if (!deja) { const d = DECORS[decorVu] || DECORS.quai; $("toast-texte").textContent = d.toast; jouerDecor(d); }
  } else if (e.target.closest("#pause-retour")) {
    fermerBulle();
    avecAnnulation("Compteurs repartis", () => finirPause(numero(aujourdhui())));
    finDePause();
  }
});

// --- Écran principal ---
document.querySelectorAll("[data-vue]").forEach(b => b.addEventListener("click", () => {
  if (lireReglage("vue") !== b.dataset.vue) arrivee = "retourne";
  changerReglage("vue", b.dataset.vue);
  afficherAccueil();
}));
$("btn-recherche").addEventListener("click", () => {
  rechercheOuverte = !rechercheOuverte;
  if (!rechercheOuverte) $("recherche").value = "";
  afficherAccueil();
  if (rechercheOuverte) $("recherche").focus();
});
$("recherche").addEventListener("input", afficherAccueil);
document.querySelectorAll("[data-ranger]").forEach(b => b.addEventListener("click", () => {
  modeRanger = !modeRanger;
  router();
}));

let ignorerClic = false; // vrai juste après un glisser : le doigt levé ne doit pas « toucher » la ligne
$("liste-taches").addEventListener("click", e => {
  if (ignorerClic) return;
  const suppr = e.target.closest("[data-suppr]");
  if (suppr) { supprimerTache(suppr.dataset.suppr); return; }
  const ajout = e.target.closest("[data-ajouter]");
  if (ajout) { ouvrirEdition(null, ajout.dataset.ajouter); return; }
  const pli = e.target.closest("[data-pli]");
  if (pli) {
    const cle = pli.dataset.pli;
    if (!plisOuverts.delete(cle)) plisOuverts.add(cle);
    cran();
    afficherAccueil();
    return;
  }
  if (e.target.closest("[data-jour-fermer]")) { jourVu = null; afficherAccueil(); return; }
  // Ligne « › N tâches propres » : déplie / replie (réglage gardé sur cet appareil)
  if (e.target.closest("[data-replier]")) {
    changerReglage("propres", lireReglage("propres") === "ouvertes" ? "fermees" : "ouvertes");
    cran();
    afficherAccueil();
    return;
  }
  const rail = e.target.closest("[data-tache]");
  if (!rail) return;
  if (modeRanger) ouvrirEdition(rail.dataset.tache);
  else ouvrirFiche(rail.dataset.tache);
});

// --- Fenêtres ---
let ficheOuverte = null;      // id de la tâche dont la mini-fiche est ouverte
let tardPour = null;          // id de la tâche à repousser
let brouillon = null;         // tâche en cours d'ajout / de modification
let rechargementEnAttente = false;

let jetonFen = null;     // GardeFiche : la touche retour ferme la fenêtre
let photoTache = "";
function montrerFenetre(id) {
  $(id).hidden = false;
  if (!jetonFen) jetonFen = GardeFiche.ouvrir(quitterFenetres);
}
// Retour, fond ou croix : la fiche Modifier demande si on a changé quelque chose
function quitterFenetres() {
  if (calOuvert) { fermerCal(); return false; }   // retour : d'abord le calendrier
  const modifie = brouillon && !$("fenetre-tache").hidden && GardeFiche.photo($("form-tache"), brouillon) !== photoTache;
  return GardeFiche.quitter(modifie, () => $("form-tache").requestSubmit(), fermerFenetres);
}
function fermerFenetres() {
  fermerCal();
  fermerBulle();
  document.querySelectorAll(".fenetre").forEach(f => { f.hidden = true; });
  GardeFiche.fermer(jetonFen); jetonFen = null;
  ficheOuverte = tardPour = brouillon = salleOuverte = null;
  // Une nouvelle version attendait qu'aucune fiche ne soit ouverte : c'est le moment
  if (rechargementEnAttente) location.reload();
}
const fenetreOuverte = () => !!bulle || [...document.querySelectorAll(".fenetre")].some(f => !f.hidden);
document.querySelectorAll(".fenetre").forEach(f => f.addEventListener("click", e => {
  // Toucher le fond sombre (à côté de la boîte) ou une croix ferme la fenêtre.
  // (Sauf le « clic » envoyé en levant le doigt à la fin d'un glisser : il tomberait
  // sur le fond de la fenêtre « Plus tard » qui vient de s'ouvrir.)
  if (ignorerClic) return;
  if (e.target === f || e.target.closest("[data-fermer]")) quitterFenetres();
}));

// Mini-fiche : Fait (ou un autre jour) / Plus tard, menu ⋯ (Modifier / Supprimer)
function ouvrirFiche(id) {
  ficheOuverte = id;
  $("fiche-menu-choix").hidden = true;
  afficherFiche();
  montrerFenetre("fenetre-fiche");
}
function afficherFiche() {
  const t = trouverTache(ficheOuverte);
  if (!t) { fermerFenetres(); return; }
  const p = trouverPiece(t.piece);
  const r = reste(t);
  $("fiche-titre").className = `fenetre-titre coul-${p.couleur}`;
  $("fiche-nom").textContent = t.nom;
  $("fiche-detail").textContent = `${p.nom} · tous les ${texteFreq(t)}${t.report ? " · repoussé" : ""}`;
  $("fiche-vie").innerHTML = couchesVie(t);
  $("fiche-jours").textContent = joursLong(r);
  $("fiche-jours").style.color = r < 0 ? "var(--danger)" : "";
  const d = t.fait ? numero(jourRef(t)) - numero(t.fait) : null;
  $("fiche-dernier").textContent = d === null ? "jamais faite" : d <= 0 ? "fait aujourd'hui" : d === 1 ? "fait hier" : `fait il y a ${d} j`;
}
$("fiche-menu").addEventListener("click", () => { $("fiche-menu-choix").hidden = !$("fiche-menu-choix").hidden; });
$("fiche-fait").addEventListener("click", () => { const id = ficheOuverte, o = centreDe($("fiche-fait")); fermerFenetres(); marquerFait(id, o); });
$("fiche-date").addEventListener("click", () => {
  const id = ficheOuverte, o = centreDe($("fiche-date")), dates = datesFaites(trouverTache(id));
  ouvrirCal($("fiche-date"), dates, j => {
    fermerFenetres();
    if (dates.includes(j)) retirerDate(id, j); else marquerFait(id, o, j);
  }, jourRef(trouverTache(id)));
});
$("fiche-tard").addEventListener("click", () => { const id = ficheOuverte; fermerFenetres(); ouvrirTard(id); });
$("fiche-modifier").addEventListener("click", () => { const id = ficheOuverte; fermerFenetres(); ouvrirEdition(id); });
$("fiche-supprimer").addEventListener("click", () => { const id = ficheOuverte; fermerFenetres(); supprimerTache(id); });

// Mini-fiche d'une pièce du plan (ou d'une vignette) : ses tâches, la plus urgente en haut, Fait en un geste.
// salleOuverte = { plan: id d'une pièce du plan } ou { piece: id d'une pièce de Clean to go }
let salleOuverte = null;
$("plan-maison").addEventListener("click", e => {
  const v = e.target.closest("[data-vign]"), pp = e.target.closest(".pl-piece");
  if (v) ouvrirSalle({ piece: v.dataset.vign });
  else if (pp) ouvrirSalle({ plan: pp.dataset.id });
});
function ouvrirSalle(cle) {
  salleOuverte = cle;
  afficherSalle();
  montrerFenetre("fenetre-salle");
}
function afficherSalle() {
  const cle = salleOuverte;
  const pp = cle.plan && planInv && planInv.pieces.find(x => x.id === cle.plan);
  const p = cle.piece && etat.pieces.find(x => x.id === cle.piece);
  if (!pp && !p) { fermerFenetres(); return; }
  const ts = tachesSalle(cle).sort(parUrgence), s = ts.length ? score(ts) : null;
  $("salle-nom").textContent = pp ? nomPlan(pp) || "Pièce" : p.nom;
  $("salle-pct").textContent = s === null ? "" : s + " %";
  $("salle-titre").style.cssText = s === null ? "" : `--cf:${teinte(s)};--ct:#111`;
  $("salle-taches").innerHTML = ts.map(t => {
    const r = reste(t), q = trouverPiece(t.piece);
    return `<div class="salle-ligne" data-voir="${t.id}"><span class="carre coul-${q.couleur}" title="${echapper(q.nom)}"></span>
      <span class="nom">${echapper(t.nom)}</span><span class="jours${r < 0 ? " retard" : ""}">${joursCourt(r)}</span>${barreVie(t)}
      <button class="btn-icone" data-fait-salle="${t.id}" aria-label="Fait">${icone("check")}</button></div>`;
  }).join("") || `<p class="vide">Aucune tâche</p>`;
}
$("salle-taches").addEventListener("click", e => {
  const f = e.target.closest("[data-fait-salle]");
  if (f) { marquerFait(f.dataset.faitSalle, centreDe(f)); return; }   // la fiche reste ouverte (router la redessine)
  const l = e.target.closest("[data-voir]");
  if (l) { const id = l.dataset.voir; fermerFenetres(); ouvrirFiche(id); }
});

// Plus tard : choix du nombre de jours (ou direct si réglé dans Réglages › Tâches)
function ouvrirTard(id, origine) {
  const t = trouverTache(id);
  if (!t) return;
  const direct = +lireReglage("tard");
  if (direct) { reporter(id, direct, origine || centreDe(document.body)); return; }
  tardPour = id;
  origineTard = origine || null;
  $("tard-titre").textContent = "Plus tard : " + t.nom;
  montrerFenetre("fenetre-tard");
}
$("tard-choix").addEventListener("click", e => {
  const b = e.target.closest("[data-jours]");
  if (!b) return;
  const id = tardPour, o = origineTard || centreDe(b);
  fermerFenetres();
  reporter(id, +b.dataset.jours, o);
});
let origineTard = null; // d'où part le « +2 j » (la ligne glissée)

// Ajouter / modifier une tâche
function ouvrirEdition(id, piece) {
  const t = id && trouverTache(id);
  brouillon = t
    ? { id: t.id, nom: t.nom, piece: t.piece, freq: t.freq, unite: t.unite, fait: t.fait || "" }
    : { id: null, nom: "", piece: piece || (etat.pieces[0] || {}).id || "", freq: 1, unite: "sem", fait: "" };
  if (!t) brouillon.fait = jourRef(brouillon);
  $("tache-titre").textContent = t ? "Modifier la tâche" : "Nouvelle tâche";
  $("ft-nom").value = brouillon.nom;
  $("ft-supprimer").hidden = !t;
  afficherEdition();
  montrerFenetre("fenetre-tache");
  photoTache = GardeFiche.photo($("form-tache"), brouillon);
  if (!t) $("ft-nom").focus();
}
function afficherEdition() {
  $("ft-piece").innerHTML = etat.pieces.map(p =>
    `<button type="button" class="coul-${p.couleur}" data-piece-choix="${p.id}" aria-pressed="${p.id === brouillon.piece}">${echapper(p.nom)}</button>`).join("");
  $("ft-freq").textContent = brouillon.freq;
  $("ft-fait-texte").textContent = brouillon.fait ? longue(brouillon.fait) : "Jamais";
  document.querySelectorAll("[data-unite]").forEach(b => b.setAttribute("aria-pressed", b.dataset.unite === brouillon.unite));
  document.querySelectorAll("[data-freq-fixe]").forEach(b => b.setAttribute("aria-pressed",
    +b.dataset.freqFixe === brouillon.freq && b.dataset.uniteFixe === brouillon.unite));
}
$("form-tache").addEventListener("click", e => {
  if (!brouillon) return;
  const p = e.target.closest("[data-piece-choix]");
  if (p) {
    // Frozen <-> running room: keep the same number of days since « fait »
    const avant = numero(jourRef(brouillon));
    brouillon.piece = p.dataset.pieceChoix;
    if (brouillon.fait) brouillon.fait = enDate(numero(brouillon.fait) + numero(jourRef(brouillon)) - avant);
    afficherEdition();
    return;
  }
  const f = e.target.closest("[data-freq]");
  if (f) { brouillon.freq = Math.min(MAX_FREQ[brouillon.unite], Math.max(1, brouillon.freq + +f.dataset.freq)); afficherEdition(); return; }
  const u = e.target.closest("[data-unite]");
  if (u) { brouillon.unite = u.dataset.unite; brouillon.freq = Math.min(MAX_FREQ[brouillon.unite], brouillon.freq); afficherEdition(); return; }
  const ff = e.target.closest("[data-freq-fixe]");
  if (ff) { brouillon.freq = +ff.dataset.freqFixe; brouillon.unite = ff.dataset.uniteFixe; afficherEdition(); }
});
// Toucher le jour déjà coché = « Jamais »
$("ft-fait").addEventListener("click", () => ouvrirCal($("ft-fait"), brouillon.fait ? [brouillon.fait] : [], j => {
  brouillon.fait = j === brouillon.fait ? "" : j;
  afficherEdition();
}, jourRef(brouillon), brouillon.fait || undefined));
$("ft-supprimer").addEventListener("click", () => { const id = brouillon && brouillon.id; fermerFenetres(); if (id) supprimerTache(id); });
$("form-tache").addEventListener("submit", e => {
  e.preventDefault();
  const b = brouillon;
  const nom = $("ft-nom").value.trim();
  if (!b || !nom) return;
  const fait = b.fait || null;
  let t = b.id && trouverTache(b.id);
  if (!t) { t = { id: nouvelId(), histo: [], report: null, fait: null }; etat.taches.push(t); }
  if (b.id && t.piece !== b.piece) decaler(t, numero(jourRef(b)) - numero(jourRef(t)));   // même décalage que dans la fiche
  t.nom = nom; t.piece = b.piece;
  Object.assign(t, convertirFreq(b.freq, b.unite)); // ex. « 14 j » devient « 2 sem. »
  // Date « Dernière fois » changée à la main : l'échéance repart de cette date
  if (fait !== t.fait) {
    t.fait = fait;
    t.report = null;
    // Date reculée = correction : les dates plus récentes partent, sinon elles resteraient cochées au calendrier
    t.histo = fait ? [...new Set([fait, ...t.histo.filter(x => x < fait)])].sort().reverse().slice(0, 30) : [];
  }
  fermerFenetres();
  sauver();
  router();
});

// --- Réglages ---
document.querySelectorAll("[data-aller]").forEach(b => b.addEventListener("click", () => aller(b.dataset.aller)));
document.querySelectorAll("[data-retour]").forEach(b => b.addEventListener("click", retour));
$("btn-connexion").addEventListener("click", seConnecter);
// Les attributs posés sur la page (data-anim, data-crt) servent au CSS pour allumer / couper les effets
function appliquerAnimations() {
  document.documentElement.dataset.anim = lireReglage("animations");
  document.documentElement.dataset.crt = lireReglage("ecran") || "aucun";
}
appliquerAnimations();
// --- Mes pièces ---
const couleurLibre = () => COULEURS.find(k => !etat.pieces.some(p => p.couleur === k)) || "gris";
$("form-piece").addEventListener("submit", e => {
  e.preventDefault();
  const nom = $("piece-nom").value.trim();
  if (!nom) return;
  etat.pieces.push({ id: nouvelId(), nom, couleur: couleurLibre() });
  appliquerPause();
  $("piece-nom").value = "";
  sauver();
  afficherPieces();
});
$("liste-pieces").addEventListener("change", e => {
  const choix = e.target.closest("[data-plan-piece]");
  if (choix) {
    const p = etat.pieces.find(x => x.id === choix.closest("[data-piece]").dataset.piece);
    if (p) { if (choix.value) p.plan = choix.value; else delete p.plan; sauver(); afficherPieces(); }
    return;
  }
  const champ = e.target.closest(".p-nom");
  if (!champ) return;
  const p = etat.pieces.find(x => x.id === champ.closest("[data-piece]").dataset.piece);
  if (p && champ.value.trim()) { p.nom = champ.value.trim(); sauver(); }
  else afficherPieces(); // nom vidé : on remet l'ancien
});
$("liste-pieces").addEventListener("click", e => {
  const ligne = e.target.closest("[data-piece]");
  if (!ligne) return;
  const p = etat.pieces.find(x => x.id === ligne.dataset.piece);
  const coul = e.target.closest("[data-couleur]");
  if (coul && p) { p.couleur = coul.dataset.couleur; sauver(); afficherPieces(); return; }
  if (e.target.closest("[data-suppr-piece]") && p) {
    // La pièce part avec ses tâches (« Annuler » remet tout)
    const nb = etat.taches.filter(t => t.piece === p.id).length;
    avecAnnulation(nb ? `Pièce supprimée (${nb} tâche${nb > 1 ? "s" : ""})` : "Pièce supprimée", () => {
      etat.pieces = etat.pieces.filter(x => x.id !== p.id);
      etat.taches = etat.taches.filter(t => t.piece !== p.id);
    });
  }
});

// ---------- 6. Glisser ----------

// a) Glisser une tâche à droite (Fait) ou à gauche (Plus tard).
// La ligne suit le doigt ; derrière elle apparaît l'action. Au-delà d'un seuil
// (un tiers de la largeur), petite vibration : en lâchant, l'action se fait.
// En dessous du seuil, la ligne revient à sa place et rien ne se passe.
$("liste-taches").addEventListener("pointerdown", e => {
  if (modeRanger || e.button > 0) return;
  const ligne = e.target.closest(".tache");
  const rail = ligne && ligne.closest("[data-tache]");
  if (!rail) return;
  const doigt = e.pointerId;
  const x0 = e.clientX, y0 = e.clientY;
  const largeur = rail.offsetWidth;
  const seuil = Math.min(120, largeur / 3);
  const fondFait = rail.querySelector(".derriere-fait"), fondTard = rail.querySelector(".derriere-tard");
  let sens = null;    // null = pas encore décidé, "h" = on glisse la ligne, "v" = on fait défiler la page
  let dx = 0, depasse = false;

  const bouger = ev => {
    if (ev.pointerId !== doigt) return;
    dx = ev.clientX - x0;
    const dy = ev.clientY - y0;
    if (!sens) {
      // On attend quelques pixels pour savoir si le doigt part sur le côté ou vers le bas
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
        sens = "h";
        try { ligne.setPointerCapture(doigt); } catch (err) { /* pas grave */ }
        ligne.style.transition = "none";
      } else if (Math.abs(dy) > 8) { sens = "v"; finir(); return; }
      else return;
    }
    ev.preventDefault();
    // Mode Balatro : la ligne penche selon la vitesse du doigt, comme une carte qu'on tire
    if (modeBalatro()) {
      penche = penche * 0.7 + Math.max(-7, Math.min(7, (dx - dernierDx) * 0.5)) * 0.3;
      dernierDx = dx;
      ligne.style.transform = `translateX(${dx}px) rotate(${penche}deg)`;
    } else ligne.style.transform = `translateX(${dx}px)`;
    fondFait.style.visibility = dx > 0 ? "visible" : "hidden";
    fondTard.style.visibility = dx < 0 ? "visible" : "hidden";
    const d = Math.abs(dx) >= seuil;
    if (d !== depasse) { depasse = d; if (d) seuilAtteint(); }
    // Petits crans tous les 30 pixels (vibration légère), comme une molette
    const c = Math.floor(Math.abs(dx) / 30);
    if (c !== cranActuel) { cranActuel = c; if (!depasse) cran(); }
  };
  let cranActuel = 0, penche = 0, dernierDx = 0;
  const remettre = () => {
    ligne.style.transition = "transform .18s ease-out";
    ligne.style.transform = "";
    setTimeout(() => { fondFait.style.visibility = fondTard.style.visibility = ""; ligne.style.transition = ""; }, 200);
  };
  const finir = () => {
    document.removeEventListener("pointermove", bouger);
    document.removeEventListener("pointerup", lacherDoigt);
    document.removeEventListener("pointercancel", annulerDoigt);
  };
  const lacherDoigt = ev => {
    if (ev.pointerId !== doigt) return;
    finir();
    if (sens !== "h") return;
    // Le navigateur va envoyer un « clic » en levant le doigt : on l'ignore
    ignorerClic = true;
    setTimeout(() => { ignorerClic = false; }, 60);
    const id = rail.dataset.tache;
    // Point de départ des effets : le bout droit de la ligne (là où est la barre de vie)
    const r = rail.getBoundingClientRect();
    const origine = { x: r.right - 40, y: r.top + r.height / 2 };
    if (depasse && dx > 0) {
      // Fait : la ligne file vers la droite, puis la liste se redessine
      if (animationsCompletes()) {
        ligne.style.transition = "transform .16s ease-in";
        ligne.style.transform = `translateX(${largeur}px)`;
        setTimeout(() => marquerFait(id, origine), 160);
      } else marquerFait(id, origine);
    } else if (depasse && dx < 0) {
      remettre();
      ouvrirTard(id, origine);
    } else remettre();
  };
  const annulerDoigt = ev => { if (ev.pointerId !== doigt) return; finir(); if (sens === "h") remettre(); };
  document.addEventListener("pointermove", bouger, { passive: false });
  document.addEventListener("pointerup", lacherDoigt);
  document.addEventListener("pointercancel", annulerDoigt);
});

// c) Mode Balatro : le cadre touché penche en 3D vers le doigt, comme une carte qu'on tient.
// (À la souris sur PC, il penche dès qu'on passe dessus.)
let cadrePenche = null;
function pencherCadre(b, x, y) {
  const r = b.getBoundingClientRect();
  const dx = (x - r.left) / r.width - 0.5, dy = (y - r.top) / r.height - 0.5;
  b.style.transform = `perspective(700px) rotateY(${dx * 10}deg) rotateX(${-dy * 10}deg) scale(1.015)`;
}
function redresserCadre() {
  if (!cadrePenche) return;
  cadrePenche.style.transform = "";
  cadrePenche = null;
}
$("liste-taches").addEventListener("pointerdown", e => {
  if (!modeBalatro() || cadreAttrape) return;
  const b = e.target.closest(".boite");
  if (!b) return;
  cadrePenche = b;
  pencherCadre(b, e.clientX, e.clientY);
});
$("liste-taches").addEventListener("pointermove", e => {
  if (!modeBalatro() || cadreAttrape) return;
  const b = e.target.closest(".boite");
  if (e.pointerType === "mouse" && b !== cadrePenche) { redresserCadre(); if (b) cadrePenche = b; }
  if (cadrePenche && (e.pointerType === "mouse" || e.buttons)) pencherCadre(cadrePenche, e.clientX, e.clientY);
});
["pointerup", "pointercancel", "pointerleave"].forEach(t => $("liste-taches").addEventListener(t, e => {
  if (t === "pointerleave" || e.pointerType !== "mouse") redresserCadre();
}));

// d) Appui long sur le bandeau d'une pièce (vue Pièces) : on attrape le cadre entier et on le
// déplace pour changer l'ordre des pièces. Il suit le doigt en se balançant selon la vitesse,
// les autres cadres s'écartent en douceur. Marche aussi en 2 colonnes.
let cadreAttrape = null;
$("liste-taches").addEventListener("pointerdown", e => {
  const bandeau = e.target.closest(".titre-section");
  const boite = bandeau && bandeau.closest(".boite[data-boite]");
  if (!boite || boite.dataset.boite === "?" || lireReglage("vue") !== "pieces") return;
  const doigt = e.pointerId, x0 = e.clientX, y0 = e.clientY;
  // On attend 400 ms sans bouger : si le doigt bouge avant, c'est qu'on fait défiler la page
  const attente = setTimeout(() => attraper(boite, doigt, x0, y0), 400);
  const annuler = ev => {
    if (ev.pointerId !== doigt) return;
    if (ev.type === "pointermove" && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 8) return;
    clearTimeout(attente);
    document.removeEventListener("pointermove", annuler);
    document.removeEventListener("pointerup", annuler);
    document.removeEventListener("pointercancel", annuler);
  };
  document.addEventListener("pointermove", annuler);
  document.addEventListener("pointerup", annuler);
  document.addEventListener("pointercancel", annuler);
});
// Pendant qu'on tient un cadre, on empêche la page de défiler sous le doigt
document.addEventListener("touchmove", e => { if (cadreAttrape) e.preventDefault(); }, { passive: false });
document.addEventListener("contextmenu", e => { if (cadreAttrape || e.target.closest(".titre-section")) e.preventDefault(); });

function attraper(boite, doigt, x0, y0) {
  redresserCadre();
  cadreAttrape = boite;
  attrape();
  const conteneur = $("liste-taches");
  const depart = boite.getBoundingClientRect();
  const prisA = { x: x0 - depart.left, y: y0 - depart.top }; // où le doigt tient le cadre
  let dernier = { x: x0, y: y0 }, balance = 0, dx = 0, dy = 0;
  boite.classList.add("attrape");
  boite.style.transition = "none"; // pas de retard : le cadre colle au doigt
  // Place le cadre pile sous le doigt (sa « vraie » place = sa position sans le décalage actuel)
  const suivre = () => {
    const r = boite.getBoundingClientRect();
    const vraie = { x: r.left - dx, y: r.top - dy };
    dx = dernier.x - prisA.x - vraie.x;
    dy = dernier.y - prisA.y - vraie.y;
    boite.style.transform = `translate(${dx}px, ${dy}px) rotate(${balance}deg) scale(1.05)`;
  };
  suivre();
  const voisins = () => [...conteneur.querySelectorAll(".boite[data-boite]")].filter(b => b !== boite);
  const deplacer = action => {
    cran();
    const avant = new Map(voisins().map(b => { const r = b.getBoundingClientRect(); return [b, { x: r.left, y: r.top }]; }));
    action();
    for (const [b, p] of avant) {
      const r = b.getBoundingClientRect();
      if (p.x !== r.left || p.y !== r.top)
        b.animate([{ transform: `translate(${p.x - r.left}px, ${p.y - r.top}px)` }, { transform: "none" }], { duration: 180, easing: "ease-out" });
    }
    suivre();
  };
  const bouger = ev => {
    if (ev.pointerId !== doigt) return;
    ev.preventDefault();
    // Balancement : le cadre penche dans le sens où il va, puis se redresse
    balance = balance * 0.75 + Math.max(-12, Math.min(12, (ev.clientX - dernier.x) * 0.8)) * 0.25;
    dernier = { x: ev.clientX, y: ev.clientY };
    if (ev.clientY < 80) window.scrollBy(0, -14);
    else if (ev.clientY > innerHeight - 80) window.scrollBy(0, 14);
    suivre();
    const sous = document.elementFromPoint(ev.clientX, ev.clientY);
    const cible = sous && sous.closest(".boite[data-boite]");
    if (!cible || cible === boite || cible.dataset.boite === "?" || !conteneur.contains(cible)) return;
    const r = cible.getBoundingClientRect();
    const apres = ev.clientY > r.top + r.height / 2;
    if (apres && cible.nextElementSibling !== boite) deplacer(() => cible.after(boite));
    else if (!apres && cible.previousElementSibling !== boite) deplacer(() => cible.before(boite));
  };
  const lacher = ev => {
    if (ev.pointerId !== doigt) return;
    document.removeEventListener("pointermove", bouger);
    document.removeEventListener("pointerup", lacher);
    document.removeEventListener("pointercancel", lacher);
    lache();
    ignorerClic = true;
    setTimeout(() => { ignorerClic = false; }, 60);
    // Le cadre se pose : il revient en douceur à sa nouvelle place, puis on enregistre l'ordre
    boite.style.transition = "transform .2s cubic-bezier(.3,1.5,.5,1)";
    boite.style.transform = "";
    setTimeout(() => {
      boite.classList.remove("attrape");
      boite.style.transition = "";
      cadreAttrape = null;
      const ordre = [...conteneur.querySelectorAll(".boite[data-boite]")].map(b => b.dataset.boite);
      etat.pieces.sort((a, b) => ordre.indexOf(a.id) - ordre.indexOf(b.id));
      sauver();
      afficherAccueil();
    }, 210);
  };
  document.addEventListener("pointermove", bouger, { passive: false });
  document.addEventListener("pointerup", lacher);
  document.addEventListener("pointercancel", lacher);
}

// b) Glisser-déposer pour réordonner (repris de Stuff to go) : la ligne attrapée par
// sa poignée suit le doigt pixel par pixel, les autres s'écartent en douceur.
function rendreTriable(conteneur, selecteur, auLacher) {
  conteneur.addEventListener("pointerdown", e => {
    const prise = e.target.closest(".poignee");
    const ligne = prise && prise.closest(selecteur);
    if (!ligne) return;
    e.preventDefault();
    const doigt = e.pointerId;
    // Où le doigt a attrapé la ligne : on garde ce décalage pour qu'elle reste « collée » au doigt
    const prisA = e.clientY - ligne.getBoundingClientRect().top;
    let decalage = 0;
    let dernierY = e.clientY;
    ligne.classList.add("glisse");
    ligne.style.pointerEvents = "none"; // pour « voir » la ligne qui est sous le doigt
    ligne.style.transition = "box-shadow .12s";
    attrape();
    const suivre = () => {
      const vraieHaut = ligne.getBoundingClientRect().top - decalage;
      decalage = dernierY - prisA - vraieHaut;
      ligne.style.transform = `translateY(${decalage}px) scale(1.03)`;
    };
    // Change la ligne de place, et fait glisser en douceur les voisines (technique « FLIP »)
    const voisines = () => [...conteneur.querySelectorAll(selecteur)].filter(x => x !== ligne);
    const deplacer = action => {
      cran();
      const avant = new Map(voisines().map(x => [x, x.getBoundingClientRect().top]));
      action();
      for (const [x, haut] of avant) {
        const ecart = haut - x.getBoundingClientRect().top;
        if (ecart) x.animate([{ transform: `translateY(${ecart}px)` }, { transform: "none" }], { duration: 160, easing: "ease-out" });
      }
      suivre();
    };
    const bouger = ev => {
      if (ev.pointerId !== doigt) return;
      ev.preventDefault();
      dernierY = ev.clientY;
      if (ev.clientY < 80) window.scrollBy(0, -14);
      else if (ev.clientY > innerHeight - 80) window.scrollBy(0, 14);
      suivre();
      const sous = document.elementFromPoint(ev.clientX, ev.clientY);
      const cible = sous && sous.closest(selecteur);
      if (!cible || cible === ligne || !conteneur.contains(cible)) return;
      const r = cible.getBoundingClientRect();
      const apres = ev.clientY > r.top + r.height / 2;
      if (apres && cible.nextElementSibling !== ligne) deplacer(() => cible.after(ligne));
      else if (!apres && cible.previousElementSibling !== ligne) deplacer(() => cible.before(ligne));
    };
    const lacher = ev => {
      if (ev.pointerId !== doigt) return;
      document.removeEventListener("pointermove", bouger);
      document.removeEventListener("pointerup", lacher);
      document.removeEventListener("pointercancel", lacher);
      lache();
      ligne.style.transition = "transform .15s ease-out";
      ligne.style.transform = "translateY(0) scale(1)";
      setTimeout(() => {
        ligne.classList.remove("glisse");
        ligne.style.transform = ligne.style.transition = ligne.style.pointerEvents = "";
        auLacher();
      }, 160);
    };
    document.addEventListener("pointermove", bouger, { passive: false });
    document.addEventListener("pointerup", lacher);
    document.addEventListener("pointercancel", lacher);
  });
}
// Mes pièces : l'ordre des pièces (c'est aussi l'ordre de la vue « Pièces »)
rendreTriable($("liste-pieces"), ".piece", () => {
  const ordre = [...$("liste-pieces").querySelectorAll(".piece")].map(el => el.dataset.piece);
  etat.pieces.sort((a, b) => ordre.indexOf(a.id) - ordre.indexOf(b.id));
  sauver();
  afficherPieces();
});

// ---------- 7. Export / import Excel ----------
// Feuille « Tâches » (une ligne par tâche) et feuille « Pièces » (ordre et couleur).
// Les dates sont écrites JJ/MM/AAAA, lisibles telles quelles.

// Appelé par Réglages › Données (et le rappel de sauvegarde) : true si le fichier est parti
async function exporterExcel() {
  try {
    const ExcelJS = await chargerExcelJS();
    const classeur = new ExcelJS.Workbook();
    classeur.creator = "Clean to go";
    const ordre = etat.pieces.map(p => p.id);
    const rang = id => { const i = ordre.indexOf(id); return i < 0 ? 999 : i; };
    const lignes = [...etat.taches]
      .sort((a, b) => rang(a.piece) - rang(b.piece) || a.nom.localeCompare(b.nom, "fr"))
      .map(t => ({
        piece: trouverPiece(t.piece).id === "?" ? "" : trouverPiece(t.piece).nom,
        tache: t.nom, freq: enJours(t),
        fait: t.fait ? longue(t.fait) : "", report: t.report ? longue(t.report) : "",
        histo: t.histo.map(longue).join(", ")
      }));
    ajouterFeuille(classeur, "Tâches", [
      { header: "Pièce", key: "piece", width: 18 },
      { header: "Tâche", key: "tache", width: 30 },
      { header: "Tous les (jours)", key: "freq", width: 16 },
      { header: "Dernière fois", key: "fait", width: 15 },
      { header: "Repoussée au", key: "report", width: 15 },
      { header: "Historique", key: "histo", width: 60 }
    ], lignes);
    ajouterFeuille(classeur, "Pièces", [
      { header: "Ordre", key: "ordre", width: 8 },
      { header: "Pièce", key: "piece", width: 22 },
      { header: "Couleur", key: "couleur", width: 12 },
      { header: "Pause", key: "pause", width: 10 }
    ], etat.pieces.map((p, i) => ({ ordre: i + 1, piece: p.nom, couleur: p.couleur, pause: pausable(p) ? "oui" : "non" })));
    await telechargerClasseur(classeur, NOM_APPLI);
    return true;
  } catch (err) {
    afficherToast("Export impossible : " + err.message, null);
    return false;
  }
}

// Lit une date écrite à la main ou par Excel : « 07/11/2026 », « 7/11/26 », « 2026-11-07 »...
function lireDate(texte) {
  const t = String(texte || "").trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  const d = t ? new Date(t) : null; // ex. date au format anglais renvoyée par Excel
  if (d && !isNaN(d)) return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return null;
}

// Lit une fréquence écrite dans Excel : « 3 j », « 2 sem. », « 1 mois », ou juste « 14 » (= jours,
// comme dans les fichiers de la v0.1). Renvoie { freq, unite }.
function lireFreq(texte) {
  const m = String(texte || "").trim().toLowerCase().match(/^(\d+)\s*([a-zé]*)/);
  const nb = m ? parseInt(m[1], 10) : 7;
  const mot = m ? m[2] : "";
  const unite = mot.startsWith("s") ? "sem" : mot.startsWith("m") ? "mois" : "j";
  return convertirFreq(Math.min(MAX_FREQ[unite], Math.max(1, nb || 1)), unite);
}

$("fichier-import").addEventListener("change", async e => {
  const fichier = e.target.files[0];
  e.target.value = ""; // pour pouvoir réimporter le même fichier plus tard
  if (!fichier) return;
  if (!confirm("Remplacer toutes tes pièces et tes tâches par le contenu de ce fichier ?")) return;
  try {
    const classeur = await lireClasseur(fichier);
    const lignesTaches = lireFeuille(classeur.getWorksheet("Tâches"));
    const lignesPieces = lireFeuille(classeur.getWorksheet("Pièces"));
    if (!lignesTaches.length && !lignesPieces.length) throw new Error("feuille « Tâches » introuvable ou vide");

    // Les pièces : on réutilise les identifiants existants quand le nom correspond
    const pieces = [];
    const memeNom = (a, b) => simplifier(a).trim() === simplifier(b).trim();
    const trouverOuCreer = nom => {
      if (!nom) return "";
      let p = pieces.find(x => memeNom(x.nom, nom));
      if (!p) {
        const ancienne = etat.pieces.find(x => memeNom(x.nom, nom));
        p = { id: ancienne ? ancienne.id : nouvelId(), nom, couleur: "" };
        // Pas dans le fichier : place sur le plan, pause (colonne absente des vieux fichiers)
        if (ancienne) ["plan", "pause", "gel"].forEach(k => { if (k in ancienne) p[k] = ancienne[k]; });
        pieces.push(p);
      }
      return p.id;
    };
    [...lignesPieces].sort((a, b) => (+a["Ordre"] || 0) - (+b["Ordre"] || 0)).forEach(l => {
      const id = trouverOuCreer(l["Pièce"]);
      const p = pieces.find(x => x.id === id);
      if (p && COULEURS.includes(l["Couleur"])) p.couleur = l["Couleur"];
      const pause = simplifier(l["Pause"] || "").trim();
      if (p && /^(oui|non)$/.test(pause)) p.pause = pause === "oui";
    });
    const taches = [];
    lignesTaches.forEach(l => {
      if (!l["Tâche"]) return;
      const fait = lireDate(l["Dernière fois"]);
      const histo = String(l["Historique"] || "").split(/[,;·]+/).map(lireDate).filter(Boolean);
      if (fait && !histo.includes(fait)) histo.push(fait);
      taches.push({
        id: (etat.taches.find(t => memeNom(t.nom, l["Tâche"])) || {}).id || nouvelId(),
        nom: l["Tâche"], piece: trouverOuCreer(l["Pièce"]),
        ...lireFreq(l["Tous les"] || l["Tous les (jours)"]),
        fait, report: lireDate(l["Repoussée au"]),
        histo: [...new Set(histo)].sort().reverse().slice(0, 30)
      });
    });
    // Pièces sans couleur dans le fichier : première couleur libre
    pieces.forEach(p => {
      if (!p.couleur) p.couleur = COULEURS.find(k => !pieces.some(x => x.couleur === k)) || "gris";
    });
    avecAnnulation(`Import terminé : ${taches.length} tâche(s)`, () => {
      etat.pieces = pieces;
      etat.taches = taches;
      // Dates du fichier prises telles quelles : une pièce qui n'est plus en pause n'est pas décalée
      pieces.forEach(p => { if (!pausable(p)) delete p.gel; });
      appliquerPause();
    });
  } catch (err) {
    afficherToast("Import impossible : " + err.message, null);
  }
});

// ---------- 8. Démarrage ----------

// Service worker : permet d'ouvrir l'appli sans réseau, de l'installer, et de se mettre à jour seule
if ("serviceWorker" in navigator && location.protocol === "https:") {
  // updateViaCache "none" : pour savoir s'il existe une nouvelle version, toujours
  // demander sw.js au serveur, jamais à la mémoire du téléphone
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(reg => {
    // L'appli installée reste souvent ouverte en arrière-plan : à chaque retour dessus,
    // on vérifie s'il y a une mise à jour
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") reg.update().catch(() => {});
    });
  }).catch(() => {});
  // Quand la nouvelle version prend le relais, on recharge une fois pour l'afficher
  // (pas à la toute première installation ; et on attend qu'aucune fiche ne soit ouverte)
  const avaitUneVersion = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!avaitUneVersion || rechargementEnAttente) return;
    rechargementEnAttente = true;
    if (!fenetreOuverte()) location.reload();
  });
}

// En revenant sur l'appli le lendemain, les barres doivent avoir baissé : on redessine
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  retourAuto(false);
  router();
  setTimeout(() => retourAuto(serveurOK()), 5000);   // laisse à la synchro le temps de revenir avant d'écrire
});

if (MODE_DEMO) demarrerDemo(); else demarrerFirebase();

