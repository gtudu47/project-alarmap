# Roadmap AlarMap

Légende : `[ ]` non commencé · `[-]` en cours · `[x]` terminé · `[!]` bloqué.
Une case terminée décrit du travail réellement vérifié, pas une intention.

## V0.1 — Fondations

### Lot A — Dépôt
- [x] Branche dev ; cahier des charges conservé dans docs.
- [x] Licence fournie, README, .gitignore, .env.example, version.json.
- [x] Configuration locale générée sans affichage des secrets.
- [x] Architecture, roadmap et fiche de reprise.
- [x] Contrôle final des fichiers suivis et exclusions Git.

### Lot B — Services
- [x] Workspaces npm et configurations strictes.
- [x] Applications Angular Editor/Viewer et API NestJS de santé.
- [x] Migration PostgreSQL/PostGIS et contrat de stockage local/S3.
- [x] Dockerfiles, Compose, proxy et dépendances de démarrage.
- [x] Validation des builds, 12 tests unitaires, 3 parcours navigateur et démarrage natif de l’API.
- [x] Démarrage complet Docker/PostGIS validé sur Windows avec Docker Desktop (17 septembre 2026).
- [x] CI distante Windows/Linux et vérifications Docker sur GitHub.

### Lot C — Modèle et moteur
- [x] **Redis** — Mettre en cache les tuiles côté API après vérification des droits.
  Isoler les entrées par compte, monde, révision et région. Tester l’expiration,
  la révocation des droits et le retour à PostgreSQL si Redis est indisponible.
- [x] **IndexedDB** — Conserver un cache borné de tuiles dans le navigateur.
  Revalider les droits et la révision avant affichage, purger à la déconnexion
  et conserver le cache mémoire si le stockage local est indisponible.
- [x] Schémas de monde, calque, objet, période et fondations Religions.
- [x] Fonctions géographiques : sphère, distance, découpage de lignes à l’antiméridien.
- [x] Moteur commun au plan et au globe avec grille, points, lignes, zoom, déplacement et visibilité.
- [x] Territoires avec trous, contrôle PostGIS, traversée de l’antiméridien et calottes polaires simples.
- [x] Cadrages indépendants du plan et du globe, réutilisation des maillages 3D et cache privé des tuiles avec vérification des droits.
- [x] Sélection 2D indexée des points, libellés, images, lignes et territoires. Chargement spatial paginé, état de caméra et événements.
- [x] [Mesure de la sélection 2D sur 1 000 à 100 000 rectangles](BENCHMARK_TERRITOIRES.md).
- [x] Tests de rendu et de sélection en plan et globe, dont les calottes et l’antiméridien.
- [x] [Rendu interactif en 2D et 3D](BENCHMARK_RENDU.md) et [mesure du cache Redis](BENCHMARK_TUILES.md). Mesure de la mémoire graphique limitée aux ressources observables en WebGL.

### Lot D — Édition
- [x] Point, Polyline, Polygon, Text, Select, Pan et Delete. Dessin et déplacement des sommets des tracés, territoires et trous sur le plan et le globe.
- [x] Historique de session pour les objets et les calques avec raccourcis Annuler et Rétablir.
- [x] Sauvegarde serveur avec contrôle de révision des lieux, textes, repères, tracés et territoires. Après un conflit, le rechargement conserve les sommets des nouveaux dessins si le rôle autorise encore l’écriture. Les modifications d’objets existants doivent être reprises sur la dernière version.
- [x] Import PNG, JPEG et WebP, conversion en PNG, repères privés et sauvegarde JSON illustrée. Publication facultative des images.

### Lot E — Consultation
- [x] Code et tests de l’initialisation administrateur, invitations, Argon2/JWT et sessions.
- [x] Écran Mon espace, connexion, invitations et création de mondes privés.
- [x] Premier outil de lieux par coordonnées avec sauvegarde et révisions.
- [x] Tests API des comptes/mondes sur PostgreSQL/PostGIS réel : isolation, lecture seule, concurrence et révocation.
- [x] Partage privé entre comptes inscrits. Le propriétaire gère les accès, l’éditeur modifie la carte et le lecteur consulte. Changement de rôle et révocation vérifiés avec Chromium et HTTP/PostGIS.
- [x] Publication publique ou non répertoriée par calques et catégories, avec copie facultative des images et exclusion des propriétés internes.
- [x] Viewer et iframe sur copie publiée limitée à 16 Mio, catalogue paginé, commandes et vue initiale configurables, retrait d’accès, export PNG et import/export JSON versionné.

### Lot F — Distribution
- [-] Gestionnaire de release en une commande depuis le dépôt. Essais Windows et Linux sur release réelle à effectuer.
- [-] Vérification du manifeste et des digests testée avec des données simulées. Publication GHCR à valider.
- [-] Restauration physique PostGIS et fichier binaire vérifiés. Bascule et retour arrière sur deux versions réelles à tester.
- [-] Planification toutes les six heures. Unités systemd vérifiées hors ligne, tâche Windows à tester.
- [-] Workflow manuel de préparation et tests d’incidents simulés. Première release stable en attente.

### Lot G — Grand nettoyage du code avant la sortie de la V0.1

Dernière étape après intégration de tous les chantiers de la V0.1.
Créer la branche dédiée `chore/nettoyage-v0.1` depuis `dev` à ce moment-là.
Effectuer tout le nettoyage sur cette branche et ouvrir une pull request vers
`dev`. Fusionner uniquement après revue des changements et réussite des tests.

- [ ] Examiner l’ensemble du dépôt et supprimer le code et les dépendances
  inutilisés après vérification des usages et des interfaces publiques.
- [ ] Simplifier les traitements redondants et optimiser les parties les plus
  coûteuses. Comparer les temps d’exécution et la mémoire avant et après
  sur les mêmes scénarios.
- [ ] Vérifier la compilation, le typage et le lint, puis exécuter les tests
  unitaires et les parcours navigateur pour détecter les régressions.

## Chantier transversal — Lisibilité et organisation

Objectif : rendre le code lisible, documenter les choix non évidents et donner
aux fichiers des noms explicites regroupés par responsabilité, sans modifier les
comportements ni rompre les interfaces publiques.

- [x] A. Inventorier les dossiers et les références avant chaque lot.
- [x] B. Regrouper les modules de navigation et leurs tests et vérifier les URL existantes.
- [x] C. Regrouper comptes, images et pages. Extraire le gabarit de la carte et la lecture des coordonnées.
- [x] D. Séparer calculs cartographiques, rendus et édition. Isoler les géométries et la démonstration du modèle.
- [x] E. Regrouper l’infrastructure de l’API et les scripts de contrôle. Adapter la CI et la documentation.
- [x] F. Réorganisation validée par la CI 49384213474 sur le commit 841839b.

Pour chaque déplacement ou renommage : inventorier les références entrantes et
sortantes dans un CSV local caché, adapter imports, configurations, scripts,
Docker, tests et documentation, puis vérifier les anciens chemins. Enregistrer
les références conservées et les raisons. Les migrations déjà appliquées, les
routes publiques et les contrats SDK conservent leur compatibilité. Le CSV est
local, hors Git et supprimé seulement lorsque tous les lots sont vérifiés.

## V0.2 — Monde physique

**Objectif.** Dessiner une carte physique sur le plan, la sauvegarder et
la consulter sur le globe depuis l’éditeur ou la visionneuse. Le périmètre
reprend la section 43 du [cahier des charges](CAHIER_DES_CHARGES.txt) et
le chantier Web Workers. L’édition sur le globe reste prévue en V0.3.

**Ordre proposé.** Commencer par A. Après A, avancer en parallèle sur B, C,
D, E et G. Le lot F peut démarrer avec les premiers objets de B. Terminer
par H une fois les autres lots validés. Les cases suivent le développement.

### Lot A — Modèle et compatibilité

- [x] Inventorier les bases de la V0.1. Dans `packages/map-model/src/world.ts`,
  les objets ont déjà un type, une géométrie, un style et des propriétés.
  Les rivières utilisent déjà le type `river` et une ligne.
- [x] Figer un exemple V0.1 dans `packages/map-model/src/compatibility-v01.test.ts`. Vérifier le cycle JSON du modèle, les périodes, un trou et une rivière traversant l’antiméridien. Les essais via l’API restent à faire pour les nouveaux types.
- [ ] Définir les géométries et propriétés autorisées pour chaque élément
  physique dans le modèle partagé. Appliquer les mêmes règles à l’édition,
  à l’API et à l’import.
- [ ] **Validation.** Importer puis réexporter un monde V0.1 sans perdre
  ses objets. Refuser une géométrie incompatible sans altérer la carte.

### Lot B — Océans, continents et îles

- [ ] Créer et modifier les surfaces terrestres et marines dans l’éditeur 2D.
  Réutiliser les outils de contour, de trous et de calques.
- [ ] **Validation.** Dessiner un continent qui traverse l’antiméridien et
  une île distincte. Les retrouver après rechargement et les sélectionner
  des deux côtés du raccord sur le plan et sur le globe.

### Lot C — Lacs et rivières

- [ ] Ajouter les lacs et intégrer les rivières existantes aux outils du
  monde physique. Permettre de corriger les rives et le tracé d’un cours d’eau.
- [ ] **Validation.** Dessiner un lac avec une île et une rivière qui le
  rejoint. Annuler puis rétablir une modification et vérifier le résultat
  après sauvegarde dans les deux vues.

### Lot D — Relief

- [ ] Représenter les montagnes isolées par des points et les chaînes
  montagneuses par des tracés. Permettre de les nommer et de les déplacer.
- [ ] **Validation.** Modifier le tracé d’une chaîne sans déplacer un sommet
  indépendant. Vérifier la sélection et la visibilité par calque sur le globe.

### Lot E — Biomes et milieux naturels

- [ ] Définir un type de zone de biome et proposer les forêts, marais et
  déserts. Permettre de changer le milieu sans redessiner son contour.
- [ ] **Validation.** Transformer une forêt en marais en conservant son
  identifiant, ses trous et son calque. Contrôler le rendu d’un désert voisin.

### Lot F — Textures, symboles et légende

- [ ] Associer des textures aux surfaces et des symboles aux reliefs.
  Prévoir un style de secours si une ressource manque.
- [ ] **Validation.** Comparer le plan, le globe, la légende et l’export PNG.
  Vérifier qu’une carte publiée ne révèle aucune ressource privée.

### Lot G — Web Workers

- [ ] Mesurer les calculs géométriques les plus coûteux et déplacer le premier
  traitement retenu dans un Web Worker. Annuler les travaux obsolètes et
  prévoir un traitement de secours si le navigateur refuse le worker.
- [ ] **Validation.** Comparer la réactivité et les résultats sur les mêmes
  scènes [2D et 3D](BENCHMARK_RENDU.md). Changer de monde pendant un calcul
  et vérifier qu’aucun résultat de l’ancien monde ne s’affiche.

### Lot H — Intégration et validation de la V0.2

- [ ] Préparer un monde de référence réunissant tous les éléments des lots
  B à F. Tester la sauvegarde, l’import, la publication et le retrait d’accès.
- [ ] **Validation.** Parcourir la carte publiée sur ordinateur et mobile,
  vérifier le passage plan/globe, les pôles et l’antiméridien. Exécuter les
  tests unitaires, d’intégration et navigateur puis consigner les résultats.

## V0.3 à V1.0

### Évolution du moteur cartographique

- [ ] **0.3 — PMTiles et MVT** pour lire les tuiles vectorielles Mapbox Vector Tile
  depuis une archive PMTiles par requêtes HTTP partielles. Vérifier la concordance
  des objets sur le plan et le globe, y compris à l’antiméridien.
- [ ] **0.9 — WebGPU** pour les appareils compatibles. Conserver WebGL en secours
  et comparer le rendu, la sélection et les performances sur les deux moteurs.

### Fonctionnalités par version

- [ ] **0.3 Monde politique** : royaumes, provinces, frontières, capitales, villes,
  villages, forteresses, ports, routes terrestres/commerciales/maritimes, blasons ; édition globe.
- [ ] **0.4 Chronologie** : année, timeline, frontières historiques, fondations,
  destructions, changements de noms et versions des entités.
- [ ] **0.5 Intégration** : SDK JS stable, événements, API publique, personnalisation,
  liens profonds, postMessage avec contrôle des origines.
- [ ] **0.6 Worldbuilding** : peuples, cultures, langues, population, ressources,
  magie, ruines, créatures et module Religions détaillé ci-dessous.
- [ ] **0.7 Génération** : seed reproductible, côtes, îles, relief, champ d’altitude
  minimal, bassins, rivières, forêts, biomes ; résultats modifiables et annulables.
- [ ] **0.8 Cohérence** : alertes explicables sur écoulements, bassins, routes,
  mers, localités, capitales et provinces ; aucune correction automatique destructive.
- [ ] **0.9 Grandes cartes** : index spatial, chunking, streaming, LOD, workers,
  cache ; jeux de 1k/10k/100k objets et mesures matérielles documentées.
- [ ] **1.0 Stable** : tests complets plan/globe, installation, sauvegarde,
  rollback, API/SDK, chronologie, exports PNG/JSON versionné et import, documentation.

### V0.6 — Religions
- [ ] Entités religion, branches, hérésies, filiations, histoire et siège.
- [ ] Zones d’influence superposables, majorité et importance 1–5.
- [ ] Lieux saints multireligieux, types, importance, statut, fiches et liens d’articles.
- [ ] Centres religieux distincts, routes de pèlerinage, événements et conflits.
- [ ] Relations historiques, score -100/+100 facultatif, persécutions directionnelles.
- [ ] Religions officielles et politiques des royaumes distinctes des relations.
- [ ] Six sous-couches, opacité, isolation et combinaison politique/religion.
- [ ] Filtres religion/type/importance, légende dynamique, recherche et centrage.
- [ ] Permissions publiques par catégorie et filtrage des recherches/assets.
- [ ] API publique religions, religion par id, holy-sites, religious-relations.

## V1.1 à V2.0

- [-] **1.1 Collaboration** : partage privé initial entre comptes inscrits ; commentaires, audit, versions et restauration à développer.
- [ ] **1.2 Temps réel** : WebSocket, présence, curseurs et documents CRDT autorisés côté serveur.
- [ ] **1.3 Encyclopédie** : articles et liens aux entités/périodes, personnages,
  événements, batailles ; graphe/statistiques religieux, ordres, reliques, conciles, pèlerinages.
- [ ] **1.4 Militaire** : armées, fortifications, fronts, batailles, sièges et campagnes.
- [ ] **1.5 Économie** : production, consommation, ressources, marchés, ports et réseaux commerciaux.
- [ ] **1.6 Climat** : température, précipitations, vents, saisons et zones climatiques.
- [ ] **1.7 Relief avancé** : heightmaps, altitude, pente, ombrage et topographie plan/globe.
- [ ] **1.8 Styles** : parchemin, politique, topographique, atlas, militaire, minimaliste, fantasy.
- [ ] **1.9 Plugins** : API versionnée, permissions et isolation ; outils, formats, objets, panneaux, styles.
- [ ] **2.0 Plateforme** : navigation unifiée géographie, politique, population,
  cultures, religions, langues, économie, histoire, guerres, personnages, magie et bestiaire.

## V2.1 à V3.0

- [ ] **2.1 Démographie** : scénarios population, croissance, migrations.
- [ ] **2.2 Économie** : production, consommation, échanges, pénuries.
- [ ] **2.3 Diplomatie** : alliances, tensions, traités, influence.
- [ ] **2.4 Militaire** : mouvements, ravitaillement, conflits.
- [ ] **2.5 Génération assistée** : propositions modifiables avec origine documentée.
- [ ] **2.6 Mobile** : PWA installable, consultation, recherche, édition légère.
- [ ] **2.7 Desktop** : Electron, packages et moteur partagés.
- [ ] **2.8 Hors ligne** : mondes/assets téléchargés, stockage local, modifications en attente.
- [ ] **2.9 Synchronisation** : reprise, résolution visible des conflits, compatibilité des versions.
- [ ] **3.0 Simulation intégrée** : scénarios combinés, comparaison et application sélective.

Critère commun des simulations : état initial, paramètres, seed et version
d’algorithme enregistrés ; monde original inchangé avant validation ; application annulable.

## Ordre et portes de validation

Sécurité du dépôt → licence → installation/socle → modèle géographique → moteur
→ persistance → Editor/Viewer → distribution → intégration → domaines métier.
Ne pas commencer le métier avancé avant le démarrage reproductible du socle
et la validation initiale des coordonnées partagées.

## Hébergement demandé

- [x] Configuration VPS/Caddy et guide HTTPS préparés.
- [!] Mise en ligne : aucun VPS, domaine ni accès SSH disponible.
- [ ] Validation externe HTTPS, comptes distincts, sauvegarde et restauration.

### Pages de l’atelier

Accueil, Atlas du monde ouvert (recherche et filtre de géométrie), Guide et
navigation avec historique du navigateur sont disponibles dans l’Editor.
La publication par calques et le catalogue initial sont disponibles ; les modules métier avancés restent à développer.

### Export de consultation

Export PNG de la vue courante dans Editor et Viewer (carte plane et globe).
Visibilité indépendante des calques. Export et import JSON versionné disponibles ; le format v2 inclut les images privées utilisées par les repères.

### Édition de points

Ajout, modification du nom et des coordonnées, suppression confirmée depuis
la fiche d’un point. Permissions, verrouillage de calque et révisions vérifiés
sur PostgreSQL/PostGIS réel. Annulation et dessin des tracés et territoires simples disponibles.

### Annuler et rétablir les lieux

Historique de session limité à 50 actions : ajout, modification et suppression.
Les opérations inverses sont sauvegardées avec contrôle de révision et de droits.
L’historique de session couvre aussi les tracés et territoires ; l’historique durable reste à développer.

### Sélection directe des lieux

Sélection des points visibles par clic dans la carte plane et le globe,
ouverture de la fiche existante et distinction avec le déplacement de caméra.
La sélection des lignes fonctionne dans les deux vues. Les territoires simples sont sélectionnables par leur surface et leur contour dans les deux vues.

### Gestion des calques

Création, nom, opacité, verrouillage et suppression de calques vides sauvegardés.
Choix du calque à l’ajout d’un lieu. Contrôles serveur de droits et de révision.
Réordonnancement et déplacement des objets avec contrôle des droits, des verrous et de la révision ; annulation des déplacements pendant la session. Undo/Redo des opérations sur les calques restent à faire. La CI a validé les permissions, verrous, géométries, concurrence et parcours navigateur du déplacement.

### Grille kilométrique et premiers niveaux de détail

- [x] Grille plane adaptative : largeur/hauteur choisies, rayon personnalisé,
  subdivision au zoom et cadrage au niveau choisi.
- [x] Objets demandés selon la zone visible et la résolution pour les mondes
  privés, permissions serveur, regroupement des points et simplification.
- [x] Même grille sur globe et pagination par région.


### Échelle cartographique plane

- [x] Choix du dénominateur, zoom centré, indication de l’échelle nominale
  nord-sud et de la largeur physique d’impression du PNG.
- [x] Export PNG pour impression A4 avec échelle et légende facultatives.

### Commande de zoom

- [x] Curseur vertical circulaire en bas à droite, commun à la carte et au
  globe, synchronisé avec les autres commandes et accessible au clavier.

### Placement des lieux

- [x] Choix des coordonnées par clic en vue plane, validation par formulaire,
  sauvegarde et historique des points existant.
- [x] Placement des lieux par clic sur carte plane et globe ; dessin des lignes et territoires simples disponible en vue plane.

### Premiers tracés

- [x] Dessin de routes/rivières par sommets en vue plane, aperçu, retrait du
  dernier sommet, abandon et sauvegarde ; rendu plane/globe et Undo/Redo.
- [-] Édition des sommets des lignes existantes par coordonnées et glisser-déposer en vue plane ; dessin et modification des sommets de territoires simples disponibles.

### Échelle du globe

- [x] Rapport d’échelle local au centre, grossissement perspective, indication
  actualisée et curseur synchronisé ; marqueurs de taille écran constante.
- [x] Grille kilométrique adaptative et premiers chargements spatiaux sur le globe.

### Grille métrique 3D

- [x] Dimensions partagées, grille adaptative sur la sphère, cadrage au détail
  choisi et emprises traversant l’antiméridien ou couvrant un pôle.
- [x] Chargement des objets 3D selon la zone visible et mesure du rendu logiciel.

### Détails selon la vue 3D

- [x] Chargement des objets pour les emprises du globe, niveau de détail,
  requêtes jumelées au raccordement et dédoublonnage. Contrôle des révisions.
- [x] Ouverture légère, cache spatial et pagination de 2 000 objets par région avec contrôle de révision.

### Ouverture légère

- [x] Ouverture/rechargement avec paramètres et calques seuls ; objets visibles
  demandés ensuite. Sélection des points reçus par zone.
- [x] Chargement complet explicite avant les pages de synthèse et l’édition.
- [-] Atlas paginé et réponses de mutation partielles disponibles ; opérations sur calques à poursuivre.

### Atlas à la demande

- [x] Pagination par identifiant, recherche serveur sans accents et filtre
  géométrique pour les mondes ouverts sans chargement complet.
- [x] Révision contrôlée, localisation depuis les résultats et messages d’erreur.
- [ ] Édition/résumés sans chargement complet ; index de recherche pour 100k objets.

- Chargement progressif : Accueil et Guide accessibles sans récupération intégrale des objets ; compteur total autorisé fourni avec les métadonnées. L’édition reste à optimiser.

- Édition progressive : modification/suppression des lieux et historique avec réponses compactes transactionnelles ; création et calques encore à optimiser.

- Création progressive : ajout des lieux et tracés sans téléchargement préalable du monde complet ; historique et compteurs conservés.

- V0.1 sélection : clic sur les routes et rivières visibles en vue plane, y compris aux deux côtés de l’antiméridien ; localisation d’un tracé depuis l’Atlas. Édition des lignes en vue plane disponible ; dessin, sélection et modification des territoires simples disponibles.

- V0.1 globe : sélection directe des routes et rivières visibles, avec tolérance adaptée au zoom et masquage par la planète.

- V0.1 tracés : édition du nom et des sommets par coordonnées, lecture de la géométrie complète, contrôle des révisions et historique.

- V0.1 édition : déplacement des sommets en vue plane et sur le globe, brouillon avant validation et historique après sauvegarde. Les tracés et territoires en création restent disponibles au changement de vue.

- V0.1 édition : suppression confirmée des routes et rivières, avec restauration de la géométrie complète par l’historique de session.

### V0.1 — Premiers territoires

- [x] Contour simple dessiné en vue plane, nom, couleur, calque, sauvegarde,
  suppression confirmée et historique de session ; contrôle topologique PostGIS.
- [x] Surface en 2D et sur globe, sélection et localisation dans l’Atlas.
- [x] Modifier le nom, la couleur et les sommets d’un territoire simple en vue plane ; annuler ou rétablir la modification.
- [x] Ajouter, modifier et restaurer des trous par coordonnées ; affichage et sélection dans les deux vues.
- [x] Dessiner les trous à la souris en vue plane, puis valider la modification.
- [x] Remplir et sélectionner les territoires simples sur le globe, avec leurs trous.
- [x] Territoires traversant l’antiméridien ou entourant un pôle. Voir les limites dans ARCHITECTURE.md.

- V0.1 quadrillage : méridiens continus communs aux vues plane et globe, largeur nominale à l’équateur, limites partielles et masquage du réseau superposé.

### V0.1 — Repères illustrés

- [x] Contrôles serveur : image du même monde, permissions, suppression protégée et exclusion par défaut des publications.
- [x] Empêcher un export JSON non restaurable lorsque des repères illustrés existent.
- [x] Placement et rendu privés en 2D et sur le globe, avec contrôle des accès.
- [x] Les exports privés incluent les images des repères. La publication sur demande copie les images utilisées, sans nom de fichier ni identifiant privé.

- V0.1 liens : adresses opaques stables pour mondes et fiches, ouverture après connexion, historique navigateur et liens de publication compatibles avec les anciens.
