# Journal des nouveautés — Clean to go

## 1.3.2 — 2026-12-26
- Corrigé : l’appli ne s’ouvrait plus sans réseau après la mise à jour d’une autre appli. Chacune ne supprime plus que ses propres anciennes copies.

## 1.3.1 — 2026-12-23
- Corrigé : avec un réseau lent, une modification faite avant l’arrivée des données pouvait remplacer toutes les pièces et les tâches. L’appli attend maintenant de les avoir reçues.

## 1.3.0 — 2026-12-23
- Réglages › Affichage › « Style » : trois apparences au choix, sur chaque appareil. **Brut net** (au départ) : l’ancien style nettoyé, traits plus fins, sans grand cadre ni quadrillage. **Éponge** : coins arrondis, bandeau jaune, blocs épais qui s’écrasent sous le doigt. **Actuel** : l’apparence d’avant, inchangée.
- Brut net et Éponge : les couleurs des pièces évitent le vert, le jaune et le corail, réservés à l’état des tâches. Rien ne change dans les données ni dans l’Excel.

## 1.2.2 — 2026-12-23
- Bouton Pause : il ouvre une bulle pour choisir la durée (− / +, 1 j, 2 j, 1 sem. ou indéterminé). Le jour du retour, les compteurs repartent tout seuls à l’ouverture de l’appli.
- Pendant la pause, l’en-tête devient un banc dans un décor, avec son et vibration. Réglages › Affichage › « Décor de pause » : Quai, Mer, Clairière, Neige, Cerisier, Toit, Automne ou Aléatoire.
- Réglages › Tâches › « Pièces en pause » : choisir les pièces figées (toutes sauf Moi et Numérique au départ). Leurs tâches sont cachées dans « À faire » et le calendrier, et restent visibles dans « Pièces ».
- Excel : colonne « Pause » dans la feuille Pièces.

## 1.2.1 — 2026-12-23
- Double barre : la couche rayée se vide jusqu’à la moitié du délai, puis la barre verte prend le relais. Jaune puis corail quand il est temps de faire la tâche.
- Une tâche est propre tant qu’il lui reste plus de 20 % de son délai ou plus d’une semaine. Réglages › Tâches : « Propre jusqu’à » 10 / 20 / 30 % (remplace « À faire sous »).
- Plan, pièces et jauge : vert quand rien n’est à faire. Une tâche en retard fait moins chuter le score.

## 1.2.0 — 2026-12-23
- Sous la jauge : une bascule **Calendrier / Plan**. Le calendrier montre 7 jours, avec un carré par tâche (plein = rare, vide = régulière). Toucher un jour ne montre que ses tâches. Remplace les mini-barres et le réglage « Résumé ».
- « À faire » est rangé par période : Aujourd’hui et Cette semaine ouverts ; Régulières (1 semaine ou moins), Semaine prochaine, Dans 2 semaines et Plus tard repliés.
- Fiche d’une tâche : une icône calendrier collée à « Fait » pour dire qu’elle a été faite un autre jour, ou retirer une date. L’historique laisse la place à « fait il y a 9 j » (les dates restent dans l’Excel).
- Petit calendrier maison à la place de celui du téléphone, aussi dans « Modifier ».

## 1.1.6 — 2026-12-18
- Réglages dans l’ordre commun à toutes mes applis : Pièces, Tâches, puis Affichage › Données › Compte › À propos.
- Tâches : seuil « à faire » réglable (sous 50 / 70 / 90 % de barre), « Plus tard » qui demande ou repousse directement de 1, 2 ou 3 jours, et option pour cacher complètement les tâches propres.
- Données : rappel de sauvegarde Excel (Jamais / 2 sem. / 1 mois) avec la date de la dernière sauvegarde.
- À propos : version, Nouveautés (ce journal), Réinitialiser cet appareil.

## v1.1.5 — 2026-12-04
- Sans réseau : l’appli ne reste plus sur un écran blanc ou un chargement sans fin (copie de secours au bout de 3 s si le réseau est faible ; Firebase gardé d’une version à l’autre ; tout premier lancement hors ligne : appli vide + bandeau « Hors ligne »).
- Quitter une fiche modifiée (retour, croix, toucher à côté) demande « Enregistrer / Ne pas enregistrer / Continuer à modifier ».
- Touche retour d’Android : ferme d’abord la fenêtre ouverte (fiche, menu, Notes…), puis remonte jusqu’à l’accueil.

## v1.1.4 — 2026-11-27
- Calcul de propreté plus sévère, partout (jauge, mini-barres, pièces, plan) : une tâche en retard compte en négatif selon son retard, et les tâches presque à faire pèsent jusqu'à 4 fois plus que les propres. Une seule tâche en retard fait donc vite baisser sa pièce.
- Plan : vert seulement à partir de 70 % (puis jaune vers 35 %, rouge à 0 %).
- « Tout l'appart » : un bouton pleine largeur sous le plan (couleur + %, toucher = ses tâches). Ses tâches ne colorent plus les pièces.

## v1.1.3 — 2026-11-27
- Correctif : le plan s'affiche même si aucun lieu n'est marqué « principal » dans Inventaire (on prend alors le premier lieu qui a un plan).
- Les pièces sans nom sur le plan s'appellent « Pièce 2 », « Pièce 3 »… et peuvent être choisies dans Mes pièces.
- Liaison auto plus souple : « Principale » est reliée à « Pièce principale ».
- Option Plan sans plan trouvé : une petite ligne le dit, au lieu de ne rien montrer.

## v1.1.2 — 2026-11-27
- Réglages › Résumé : **Barres** ou **Plan**. En Plan, le plan de l'appart dessiné dans Inventaire (lieu principal, lu en direct) remplace les mini-barres : chaque pièce est colorée selon sa propreté (vert jusqu'à 50 %, puis jaune, puis rouge à 0 %).
- Les tâches de « Tout l'appart » comptent dans chaque pièce du plan. Les catégories sans pièce (Moi, Numérique, Lessive…) ont une vignette à côté du plan (bonhomme, ordi, lave-linge).
- Toucher une pièce ou une vignette ouvre sa mini-fiche : ses tâches, la plus urgente en haut, avec un bouton Fait sur chaque ligne.
- Mes pièces : liste « Plan » pour choisir où va chaque pièce (Auto = même nom que sur le plan).

## v1.1.1 — 2026-11-09
- Réglages › Notes : bloc-notes libre pour noter mes idées d'amélioration, synchronisé entre le téléphone et le PC, avec un bouton Copier.

## v1.1.0 — 2026-11-07
Encore plus « jeu ».
- Réglages → Animations : Simples / Complètes / **Balatro** (nouveau, par défaut sur un nouvel appareil). En Balatro : les cadres flottent doucement, penchent en 3D sous le doigt, sont distribués comme des cartes à l'ouverture et se retournent quand on change d'onglet, un reflet les traverse de temps en temps (grand reflet quand une pièce passe à 100 %). La ligne glissée penche selon la vitesse du doigt, les retards tremblent et leur barre clignote, tout rebondit au toucher.
- Appui long sur le bandeau d'une pièce (vue Pièces) : on attrape le cadre et on le déplace pour changer l'ordre des pièces ; il se balance selon la vitesse, les autres s'écartent. Marche aussi en 2 colonnes.
- Réglages → Vieil écran : Aucun / Léger / Fort (lignes de balayage et bords assombris façon télé cathodique).

## v1.0.0 — 2026-11-07
Première version définitive.
- Conversion automatique des fréquences « rondes » : 30, 60, 90 j → 1, 2, 3 mois ; 7, 14, 21 j → 1, 2, 3 sem. ; 15 j → 2 sem.
- Excel : la colonne « Tous les (jours) » reste toujours en jours (1 sem. = 7 j, 1 mois = 30 j).

## v0.2.0 — 2026-11-07
Côté jeu et affichage.
- Fréquence au choix : tous les X jours, semaines ou mois (en mois, même jour du mois). Excel : colonne « Tous les » (« 2 sem. », « 1 mois »…) ; les anciens fichiers en jours se réimportent toujours.
- Mini-barres par pièce (sur 2 colonnes) sous la jauge maison.
- Tâches propres (barre ≥ 70 %) rangées sous une ligne « › N tâches propres » qu'on déplie ; dépliées, elles sont grisées.
- Réglages → Vue Pièces : Liste ou 2 colonnes (sur chaque appareil).
- Effets façon jeu (Animations : Complètes) : confettis, petite secousse, « +X % » qui s'envole vers la jauge, jauge qui compte point par point avec un bip de plus en plus aigu, chiffre qui tangue, mini-barre qui saute, grosse bannière « PIÈCE 100 % » avec jingle et vibration. « +2 j » qui s'envole quand on repousse.
- Sons 8-bit plus riches, crans de vibration pendant le glisser. Son activé par défaut sur un nouvel appareil.

## v0.1.1 — 2026-11-07
- Correctif : plus de barre de remplissage automatique (clé / carte / adresse) au-dessus du clavier dans les cases de saisie.
- Sur téléphone, les listes déroulantes s'ouvrent dans un petit panneau en bas (coche sur le choix actuel, case « Chercher… » au-delà de 10 choix). Sur PC, rien ne change.

## v0.1.0 — 2026-11-07
Première version.
- Tâches de ménage qui reviennent « tous les X jours », le compteur repartant du jour où on l'a faite.
- Barre de vie sur chaque tâche : se vide jusqu'à l'échéance (vert → jaune → corail), « +2 j » en rouge quand c'est en retard.
- Jauge « maison propre à X % » en haut (moyenne des barres), et un % par pièce.
- Deux vues : « À faire » (tout, le plus urgent en haut, carré de couleur de la pièce) et « Pièces » (un cadre par pièce).
- Glisser une tâche à droite = Fait (avec « Annuler ») ; à gauche = Plus tard (+1 j, +2 j, +3 j, +1 sem.).
- Toucher une tâche : mini-fiche avec Fait / Plus tard, historique des dates, et Modifier / Supprimer dans le menu « ⋯ ».
- Pause (vacances) : les compteurs sont gelés ; à la reprise, toutes les échéances avancent d'autant.
- Mode Modifier (crayon) : ajouter une tâche (nom, pièce, fréquence, dernière fois), croix pour supprimer.
- Recherche par nom de tâche ou de pièce.
- Réglages : Mes pièces (nom, couleur, ordre par glisser-déposer), Thème (Auto / Clair / Sombre), Animations, Vibration, Son, Export / Import Excel, synchro, version.
- Synchro tel + PC (Firebase), marche hors ligne, mise à jour automatique.
