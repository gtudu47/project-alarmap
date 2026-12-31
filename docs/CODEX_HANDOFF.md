# Fiche de reprise

Les premières sections ci-dessous sont historiques ; consulter les dernières
sections pour l’état le plus récent. Le dépôt actif est sur la branche dev.

# État initial du projet

Version : 0.1.0-dev.1
Branche : dev
Dernier commit examiné : aucun ; dépôt initial sans commit.

## Travail terminé

Socle npm/Angular/NestJS, modèles géographiques, prototypes carte/globe,
configuration Docker/PostGIS et documentation complète V0.1–V3.0.

Ajout demandé : plusieurs personnes doivent créer leurs propres mondes.
- Initialisation administrateur locale à usage unique, sans premier compte public libre.
- Comptes sur invitation, mots de passe Argon2id, JWT et sessions renouvelables/révocables.
- Création/révocation des invitations réservée à l’administrateur.
- Liste/création/ouverture de mondes personnels, permissions serveur owner/editor/viewer.
- Premier ajout de lieux par coordonnées, persistance SQL et conflit de révision HTTP 409.
- Écran Mon espace, connexion, inscription, invitations, création et ouverture de mondes.
- Configuration Caddy/Compose pour VPS avec HTTPS ; documentation d’activation et déploiement.

## Travail en cours

Validation réelle du socle et des comptes avec Docker/PostGIS. Aucun déploiement distant.
L’utilisateur a choisi un VPS accessible par Internet, puis indiqué ne posséder
aucun VPS, domaine ni accès SSH. Ne pas supposer l’existence d’un serveur.

## Fichiers principaux modifiés

apps/api/src/auth, apps/api/src/worlds, apps/api/migrations/002_accounts.sql,
apps/ui/accounts/account-panel.ts, apps/ui/accounts/accounts-client.ts, apps/ui/map-shell.ts,
docker-compose.production.yml, docker/Caddyfile et documentation des comptes/VPS.

## Fonctionnalités fonctionnelles

Démo plan/globe, zoom, déplacement, recentrage, visibilité du calque.
API native démarre. Les routes privées refusent les anonymes ; les opérations
sur cookies contrôlent l’origine. Comptes testés avec SQL PostgreSQL embarqué.
Parcours d’interface testés avec HTTP contrôlé et mode serveur indisponible.

## Fonctionnalités incomplètes

Le service multi-utilisateur n’est pas encore activé sur une base réelle locale
ni accessible sur Internet. Les mondes/PostGIS n’ont pas été testés intégralement
ici. Partage de mondes dans l’interface, récupération de mot de passe, MFA,
désactivation de comptes et emails absents. Dessin complet, sélection, polygones,
publication publique, exports, installateur de releases et updater restent futurs.
Le SDK est interne. La roadmap V0.2–V3.0 reste non implémentée.

## Bugs connus et limites

Docker absent ; aucune exécution de Compose, de Caddy ou de PostGIS natif.
Pas de serveur ni domaine fournis. Pas de push ou CI distante exécutée.
Avertissement Angular sur @xmldom/xmldom provenant de PixiJS.
Validation GeoJSON structurelle, pas encore topologique.
Le limiteur de tentatives fonctionne pour une seule instance API.

## Dette technique

Séparer rôle DB de migration et rôle applicatif avant une exploitation publique
renforcée. Finaliser caméra/sélection, géométries polaires et cycle de vie d’erreur.
Fixer les digests d’images et tester les sauvegardes/restaurations au lot F.

## Tests exécutés

- npm run check : lint, types, 19 tests, builds packages/API/Editor/Viewer réussis.
- 4 tests du service comptes avec PGlite : initialisation unique, Argon2, invitation
  à usage unique/révocation/expiration, login et rotation/révocation des sessions.
- Tests des signatures/expiration JWT, origines et cookies.
- 6 tests Playwright réussis sous Edge : trois parcours moteur et trois parcours
  de comptes (ces derniers avec réponses HTTP contrôlées).
- API réelle via le proxy local : worlds/invitations anonymes=401, origine étrangère=403,
  initialisation malformée=400. Base absente : ready reste indisponible.
- Syntaxe YAML production parsée.
- npm install : aucune vulnérabilité signalée lors de l’installation.

## Tests en échec ou non exécutés

Pas d’échec connu dans les suites exécutées.
accounts.integration.ts et database.integration.ts nécessitent PostgreSQL/PostGIS
et restent non exécutés ici. La suite HTTP préparée teste l’isolation entre comptes,
le rôle viewer, les coordonnées, les révisions concurrentes et la déconnexion.
Dockerfiles, HTTPS réel et mise en ligne non validés faute d’infrastructure.

## Prochaine tâche recommandée

1. Mettre Docker à disposition pour valider les migrations et les tests PostGIS.
2. Valider Compose et les parcours complets de comptes sur base persistante.
3. Quand l’utilisateur dispose d’un VPS et d’un domaine, obtenir seulement les
   paramètres publics et un accès SSH configuré ; suivre DEPLOIEMENT_VPS.md.
4. Activer le premier compte via le lien local unique, puis tester deux personnes distinctes.
5. Continuer les lots C/D/F et le reste de la roadmap sans annoncer une V1 stable.

## Commandes utiles

npm ci
npm run config:init
npm run check
npm run test:integration
npm run admin:setup
npm run dev:api
npm run preview
npm run check:secrets

Pour Playwright avec Edge : $env:E2E_CHANNEL = 'msedge'; npm run test:e2e.
Prévisualisation locale : http://127.0.0.1:8080 ; bouton Mon espace.
Sans base, l’interface affiche l’indisponibilité du serveur de comptes.

## Points importants à ne pas casser

Ne jamais exposer une inscription administrateur libre : secret local obligatoire.
Le statut administrateur ne donne pas accès aux mondes d’autrui.
Le refresh token et les invitations ne sont persistés que sous forme d’empreinte.
Pas de token de session dans localStorage. Pas de mot de passe ni de lien secret dans les logs.
.env et secrets/ ignorés ; LICENSE suivi. Aucun secret du poste copié au VPS.
Un seul modèle et moteur commun ; coordonnées angulaires et rayon planétaire configurable.

## Décisions architecturales

Voir ARCHITECTURE.md. Instance privée sur invitation, mondes personnels,
VPS Internet avec HTTPS. Le besoin multi-utilisateur a explicitement priorisé
le lot comptes malgré le blocage Docker précédent. Aucune dépense ni abonnement créé.

## Notes pour la prochaine session

Lire ce fichier et ROADMAP.md, vérifier version.json et Git.
Le socle est dans l’index, les ajouts seront aussi indexés ; aucun commit ni push.
Ne pas confondre tests PGlite/HTTP contrôlé et exécution réelle de toute la pile.
La mise en ligne requiert encore le choix et la fourniture d’un hébergement.

## Pages de l’atelier (16 septembre 2026)

Navigation ajoutée dans l’Editor : Accueil, Carte, Atlas et Guide, accessible
par ?page=accueil, ?page=carte, ?page=atlas et ?page=guide.
L’Atlas lit uniquement les objets du monde déjà ouvert ; recherche sans accents
et filtres de géométrie. Aucun endpoint public ni publication implicite.
La carte reste montée pendant la navigation. Les pages expliquent les limites
actuelles et donnent accès au panneau de comptes existant.
WSL 2.7.14 est désormais installé et vérifié ; Docker reste bloqué au démarrage.
Un redémarrage Windows a été demandé, pas exécuté automatiquement.

Validation de ces pages : lint et typecheck réussis, build complet réussi,
8 tests Playwright Edge réussis (dont navigation/recherche et mobile).
Capture de l’accueil vérifiée visuellement. Les parcours de comptes restent
simulés dans les tests navigateur ; validation PostgreSQL/Docker toujours à faire.

## Export de la vue et calques (17 septembre 2026)

Le moteur commun expose exportPng() : image PNG de la vue plane ou globe,
sans interface superposée, au cadrage courant. Accessible aussi dans le Viewer.
Les calques disposent d’une visibilité indépendante dans l’interface ; ce choix
reste local à la consultation et ne modifie pas la sauvegarde serveur.
Le globe ignore les dimensions nulles quand la carte est masquée par une page.
Docker vérifié à nouveau : moteur indisponible, tests PostGIS toujours bloqués.

Validation : npm run check réussi (lint, types, 19 tests, builds) ;
11 tests Playwright Edge réussis, dont export PNG carte/globe et calques séparés.
Prochaine étape : sélection d’objets et édition géographique, après validation
réelle du socle Docker/PostGIS dès que le moteur peut démarrer.

## Validation réelle Docker (17 septembre 2026)

Docker 29.8.0 répond désormais. PostgreSQL/PostGIS et MinIO démarrés.
Les deux tests d’intégration réels passent : migrations et références entre
mondes ; comptes HTTP, permissions, révisions concurrentes, révocation.
Images MinIO déplacées vers quay.io/minio (Docker Hub inaccessible).
Lockfile npm régénéré sous Linux propre pour inclure les dépendances optionnelles
manquantes sous Windows. Construction complète Docker en cours.
Localisation des points depuis l’Atlas ajoutée au moteur commun et aux deux vues.
Le commit initial 7f5d095 a été poussé sur origin/dev ; les changements ci-dessus
sont postérieurs et encore locaux.

### Résultat final de la validation Docker

Construction et démarrage complets réussis sur Windows/Docker Desktop.
API, Editor, Viewer, proxy et PostgreSQL sains ; MinIO initialisé.
GET http://127.0.0.1:8080/api/v1/health/ready retourne status ok.
19 tests unitaires, 2 tests d’intégration PostgreSQL/PostGIS et 12 parcours
Playwright Edge réussis. Les parcours comptes Playwright utilisent encore
leurs réponses contrôlées ; les tests HTTP d’intégration utilisent la vraie base.
Lien administrateur généré dans secrets/admin-setup.txt (ignoré par Git),
valable une heure. Aucun compte personnel créé automatiquement.
Pour régénérer après expiration : docker compose exec -T alarmap-api node
apps/api/dist/setup-admin.js, puis docker compose cp
alarmap-api:/app/secrets/admin-setup.txt secrets/admin-setup.txt.
La validation Linux natif, installation autonome et mise en ligne VPS restent à faire.

## Édition des lieux (17 septembre 2026)

PATCH et DELETE /api/v1/worlds/:id/points/:pointId disponibles. Validation stricte,
permissions owner/editor, monde et objet liés, verrouillage du calque, révision
optimiste et transaction PostgreSQL. Nom/coordonnées modifiables depuis la fiche
Atlas ; suppression avec confirmation explicite dans l’interface.
Tests d’intégration PostGIS étendus et réussis : viewer refusé, autre monde
refusé, coordonnées invalides, calque verrouillé, révision obsolète, modification
avec identité conservée et suppression autorisée à un éditeur.
Typecheck, lint et build Docker réussis. Conteneurs reconstruits et démarrés.
Correction proxy Nginx : upstreams avec résolution DNS Docker dynamique pour
éviter les 502 après remplacement des conteneurs. Configuration nginx -t validée.
Pas de migration nouvelle. Undo/Redo reste à développer.
Après correction du proxy : les 13 tests Playwright Edge passent sur la pile Docker. API health/ready retourne ok.

## Scripts d’installation depuis les sources

install.ps1 et install.sh ajoutés : détection Docker/Compose, configuration
via conteneur Node si absente, build/démarrage Compose avec attente de santé.
Mode de vérification seule. Aucun secret local ou volume inclus dans Git.
CheckOnly PowerShell et bash -n Linux réussis. Installation neuve Linux
et installateur de releases encore non validés/non livrés.

## Annulation/rétablissement des lieux

PointHistory dans le moteur commun : instantanés isolés, curseur avancé seulement
après succès, 50 entrées, nouvelle action coupe la branche de rétablissement.
UI : annuler/rétablir ajout, modification et suppression ; reset au changement
ou rechargement du monde et à la déconnexion. Conflit sans avancée de curseur.
PUT /api/v1/worlds/:id/points/:pointId restaure un point avec identité, style,
propriétés et dates ; autorisation, révision, géométrie, monde/calque et verrous
vérifiés. Aucune migration nécessaire. Historique limité à la session.

Validation finale : npm run check réussi (lint, types, 21 tests unitaires,
builds). Construction et démarrage Docker réussis, health/ready ok.
13 parcours Playwright Edge passent, dont la séquence annulation de suppression,
annulation de modification puis rétablissement des deux actions.

## Sélection directe des points

Callback de sélection partagé par MapEngine et ses adaptateurs. Carte plane :
proximité de 10 pixels des points visibles. Globe : intersection des marqueurs
et de la sphère (occlusion), sans sélection des objets derrière la planète.
Séparation clic/déplacement et libération des écouteurs à la destruction.
La fiche sélectionnée permet l’édition selon les droits existants.
Validation sélection : lint/typecheck, build Docker et 15 tests Playwright Edge réussis. Annulation/rétablissement inclus dans cette livraison.

## Gestion des calques (17 septembre 2026)

POST/PATCH/DELETE layers ajoutés sous worlds : droits, révision et transaction.
Création en fin de pile, nom, opacité et verrouillage ; suppression uniquement
si vide, déverrouillé et au moins un autre calque. Ajout de point avec layerId
facultatif pour compatibilité API ; calque choisi et déverrouillé côté serveur.
UI : réglages repliables, création, suppression confirmée, choix du calque.
Une modification de calque vide l’historique local des lieux. Pas de migration.
Typecheck et lint réussis ; intégration PostGIS étendue réussie (droits, calques
verrouillés/non vides, dernier calque, conflit et références entre mondes).
Push au seuil de 5 % demandé : reconstruction Docker en cours ; test navigateur layers.spec.ts écrit mais non encore exécuté pour ce lot.

## Tuiles et détail au zoom (18 septembre 2026)

Grille adaptative Pixi : dimensions km indépendantes, rayon du monde, bandes
de latitude et bords partiels, limite de lignes visibles, zoom étendu. Points
et traits gardent une taille écran ; noms au rapprochement. Nouveau panneau
« Détail et tuiles », bouton de cadrage et indication du niveau effectif.
GET /api/v1/worlds/:id/tiles : session et appartenance requises, bounds validés,
filtre spatial PostGIS, représentant par cellule/calque, simplification des
lignes, maximum 2 000 objets. Réponse avec révision, total et reduced.
Client : délai de 180 ms, annulation des anciennes requêtes, rejet des réponses
obsolètes et contrôle de révision. Aucune migration supplémentaire.

Validation : 24 tests unitaires, 2 tests d’intégration PostgreSQL/PostGIS, lint,
typecheck et construction Docker réussis. 18 parcours Playwright Edge réussis,
y compris le test de calques qui restait à exécuter au précédent push.
Les conteneurs API, Editor et Viewer sont sains.

Limites : vue plane uniquement, réglages non persistés ; objets du monde encore
chargés intégralement à l’ouverture pour édition/Atlas. Ce premier LOD ne livre
pas la V0.9 entière. Pas de génération de terrain. Prochaine tâche : étendre le
contrat de scène pour charger les objets à la demande sans instantané intégral,
puis pagination/cache et cohérence du globe.

## Choix d’échelle (18 septembre 2026)

Échelle cartographique en vue plane : dénominateur personnalisable, suggestions,
zoom autour du centre actuel et affichage recalculé à chaque transformation.
Calcul nord-sud fondé sur le rayon et 96 pixels CSS/pouce. Indication de largeur
d’impression du PNG ; pas de légende exportée ni de mise en page automatique.
La distorsion est-ouest et les limites de zoom sont documentées.
Validation : typecheck, lint, 26 tests unitaires et build Docker réussis. Six
parcours Edge ciblés réussis (Editor, Viewer, iframe, tuiles, échelle). Première
exécution : deux dépassements de délai avec capture navigateur concurrente ;
relance isolée intégralement réussie sans modification des délais.

## Curseur de zoom vertical

Commande en bas à droite, poignée circulaire, adaptée au mobile et au clavier.
Contrat partagé setZoom/onZoom : niveau logarithmique 0–100 pour carte plane
et globe, synchronisé à la molette, au recentrage et au choix d’échelle.
Validation : typecheck/lint et build Docker réussis ; trois parcours tuiles/
échelle et deux parcours du curseur réussis. Contrôle visuel du globe effectué.
Le test attend explicitement la fin du changement de vue (jusqu’à 15 secondes
pour le démarrage WebGL logiciel) avant de mesurer le niveau de zoom.

## Placement par clic (19 septembre 2026)

Commits de grille, échelle et curseur poussés sur dev avant cette étape.
Mode « Placer sur la carte » en vue plane pour propriétaire/éditeur : conversion
écran vers longitude/latitude, remplissage du formulaire et saisie du nom.
Validation explicite avant sauvegarde avec l’API existante et historique de
points. Glissement exclu, Échap et bouton d’annulation ; changement de vue
ou de monde désactive le mode. Pas de migration ni de nouvelle route API.
Validation : types, lint, build Docker et quatre parcours Edge réussis
(placement/sauvegarde/annulation, modification/suppression, sélection plane/globe).
Prochaine étape : outil de lignes avec validation géographique, persistance et
commandes d’annulation ; puis polygones avec trous.

## Routes et rivières : création (19 septembre 2026)

Outil de tracé en vue plane : aperçu local, ajout/retrait de sommets, abandon,
nom/type/calque, sauvegarde. Validation partagée lineObjectSchema : LineString,
road/river, nom et 2–2000 sommets dont deux distincts.
PUT/DELETE worlds/:id/lines/:lineId réutilisent les transactions de restauration
et suppression avec un type géométrique explicite. Les routes points restent
limitées aux points. Historique commun dirigé vers la route selon la géométrie.
Aucune migration requise. Consultation existante plane/globe et Atlas.

Validation : types/lint et build Docker réussis ; deux tests d’intégration
PostGIS passent avec droits, calques, révisions, rechargement, raccordement
antiméridien et restauration des lignes. Parcours rivière et placement réussis.
Le parcours existant d’édition de point a dépassé le délai avant connexion au
premier chargement puis réussi seul sans modification.
Limites : pas de sélection/édition des sommets d’une ligne enregistrée, pas
de simulation hydrologique. Prochaine étape : édition des lignes et polygones.

## Échelle en 3D (19 septembre 2026)

Panneau d’échelle partagé entre les vues. Globe : échelle différentielle au
centre de la sphère, calculée à partir du rayon, de la distance caméra, du
champ vertical, de la hauteur CSS et du grossissement. setScale utilise le
zoom optique pour atteindre les petites échelles sans traverser la surface.
Callback onScale partagé ; curseur logarithmique synchronisé avec distance
et grossissement. Recentrer rétablit le grossissement initial. Marqueurs
redimensionnés pour rester lisibles. Pas de grille km ni streaming 3D livré.
Validation : types/lint, 27 tests unitaires, build Docker et huit parcours
Edge réussis (échelles, tuiles, zoom et sélection). Capture à 1:25 000 centrée
sur Origine contrôlée visuellement.

## Grille kilométrique 3D (19 septembre 2026)

Adaptateur globe : setGrid et zoomToGrid, grille métrique sur la sphère,
emprise conservatrice de la vue, découpage à l’antiméridien et couverture
polaire. Utilise visibleGrid partagé avec la 2D ; géométrie remplacée et
libérée à chaque changement d’emprise/résolution, cache du dernier état.
Dimensions et visibilité communes dans le panneau. Les colonnes sont
positionnées indépendamment par bande pour respecter leur largeur locale.
Aucun streaming API 3D ajouté dans ce lot.
Validation : types/lint, 29 tests unitaires et build Docker réussis. Sept
parcours navigateur réussis (grilles, échelles, zoom, dimensions partagées,
masquage). Capture globe à 1 × 1 km contrôlée visuellement.

## Chargement des objets sur le globe (19 septembre 2026)

Callback de grille étendu avec les emprises (une ou deux). Le client commun
charge chacune via l’API tiles existante, fusionne par identifiant et exige
la même révision pour toutes les réponses. Changement de vue : annulation
et invalidation des requêtes. Les modifications du monde déclenchent les
notifications même lorsque la géométrie de grille est conservée en cache.
Aucune modification de l’API ni migration. Maximum 2 000 objets par emprise.
Le chargement initial du monde pour édition/Atlas reste intégral.
Validation : types/lint et build Docker réussis ; six parcours Edge passent,
dont globe centré à 179,999°, deux réponses dédoublonnées et refus d’une
révision périmée. Les tests 2D et grilles/échelles restent verts.

## Ouverture légère (19 septembre 2026)

GET worlds/:id?summary=1 renvoie objects=[] et objectsComplete=false ; SQL
évite l’agrégation des objets dans cette branche. GET sans option conserve
la réponse complète. AccountPanel et Recharger utilisent le résumé.
En mode partiel, les objets reçus par zone alimentent aussi la sélection
canonique de l’éditeur. Atlas/synthèses et mutations demandent un instantané
complet avec contrôle du monde, de la session et de la révision. Protection
contre les doubles soumissions après attente du chargement.
Limite assumée : édition et Atlas chargent encore tous les objets ; pas de
pagination ajoutée. Pas de migration.
Validation : types/lint, intégration PostgreSQL/PostGIS (2 tests) et builds
Docker réussis. Quatre parcours Edge passent : ouverture légère/Atlas, détails
3D au raccordement, lignes et placement de points.

## Correction CI (21 septembre 2026)

Run 35459066663 : quality Linux échouait lors de la résolution de
@alarmap/map-model dans editing/object-history.test.ts avant compilation. Compose réussissait,
Windows était annulé par la matrice. Cause reproduite localement en masquant
temporairement le dossier dist du modèle. Vitest résout maintenant les quatre
packages internes vers leurs sources TypeScript. Sans dist, les 29 tests
passent après correction ; lint validé. Exports de production inchangés.

## Atlas paginé (22 septembre 2026)

GET worlds/:id/atlas : curseur UUID stable, 50 objets par défaut (100 max),
recherche littérale sans accents et filtre de géométrie. Droits du monde et
révision contrôlés. Migration 003 : extension unaccent et index world_id/id.
Pour les mondes ouverts en mode léger, l’Atlas utilise le serveur et ne
charge plus la liste entière. Recherches différées et annulables, navigation
précédente/suivante et actualisation. Localiser transmet l’objet au moteur.
Si le monde est déjà complet en mémoire, la consultation locale est conservée.
Validation avant pause : types/lint, deux tests API/PostGIS et build Docker
réussis. Reprise : cinq parcours Edge réussis (Atlas paginé, navigation, mobile,
localisation et édition de lieux). L’édition et l’accueil chargent encore le
monde complet ; optimisation restante, sans prétendre livrer toute la V0.9.

## Accueil et Guide légers (22 septembre 2026)

Les métadonnées autorisées incluent objectCount, calculé dans la même requête que la révision. Accueil et Guide ne déclenchent plus ensureComplete, y compris via l’historique du navigateur. Le total reste indépendant des objets des tuiles et est recalculé après une édition complète. Ancien serveur sans compteur : valeur inconnue affichée par un tiret.
Validation : npm run check (29 tests), build Docker et contrôles de santé réussis ; deux tests API/PostGIS et cinq parcours Edge validés. Lors du premier passage sous compilation simultanée, un test SQL et deux initialisations du globe ont dépassé leur délai ; relance isolée réussie sans modification des délais. Contrôle des secrets et diff réussis. L’édition charge encore les objets complets : prochaine optimisation à traiter séparément.

## Édition légère validée (24 septembre 2026)

PATCH/DELETE/PUT des points et PUT/DELETE des lignes acceptent compact=1 : métadonnées avec zéro ou un objet, compteur et révision capturés dans la transaction. Sans cette option, le contrat complet reste disponible. Le client fusionne la réponse ciblée ; modifier/supprimer un lieu et Annuler/Rétablir ne déclenchent plus ensureComplete. Le chargement complet reste utilisé pour la création et les calques.
Validation : npm run check réussi (lint, types, 29 tests, builds), build Docker et santé des services réussis, deux tests API/PostGIS, quatre parcours Edge (édition complète et partielle, navigation légère, tracés avec historique), contrôle des secrets et diff réussis.

## Reprise du stockage (27 septembre 2026)

Les images officielles MinIO/mc utilisées par Compose refusent le téléchargement sur Quay et Docker Hub. Ajout de docker/Minio.Dockerfile : compilation des mêmes tags officiels via Go, images serveur et client séparées. Compose conserve les noms de services, volumes et paramètres S3. Validation locale réussie : construction des deux images depuis les sources, redémarrage sur le volume existant, initialisation du bucket (code 0), écriture/lecture/nettoyage S3 et API ready. Lint et diff vérifiés. Images de base figées par digest et licences incluses. Le contrôle S3 est ajouté à la CI ; sa validation distante reste à suivre après push.

## Création légère (27 octobre 2026)

Dépôt de travail déplacé vers C:/Users/fred/OneDrive/Documents/GitHub/project-alarmap. Les jonctions npm des sept workspaces ont été réparées localement après le déplacement (elles visaient encore l’ancien dossier).
POST points accepte compact=1 et renvoie le seul objet créé avec révision/compteur dans la transaction. Ajout des lieux et création des lignes ne chargent plus le monde complet ; les opérations de calque restent à optimiser. Historique conservé.
Validation : lint, types, 29 tests unitaires, builds natifs et Docker réussis ; deux tests API/PostGIS, six parcours navigateur validés. Un test d’édition attend désormais la fin effective de la mutation plutôt que le bouton désactivé pendant la requête. Santé API et contrôle des secrets réussis.

## Sélection des tracés (27 octobre 2026)

Après demande utilisateur, optimisation des calques abandonnée au profit de la roadmap. La vue plane détecte les clics à dix pixels des segments affichés, en utilisant le découpage à l’antiméridien et en ignorant les calques ou objets invisibles. L’Atlas localise les lignes à leur premier sommet, avec fiche dédiée. Sélection directe des lignes sur globe, modification des sommets et polygones restent à faire.
Validation : lint, types, 30 tests unitaires et build Docker réussis ; huit parcours navigateur validés, dont le chargement partiel relancé après un délai au premier démarrage. La CI du commit 65110df a réussi sur Windows, Linux et Docker.

## Sélection des tracés sur le globe (28 octobre 2026)

Le raycaster détecte les lignes rendues avec une tolérance de 10 pixels convertie selon la profondeur et le zoom. La sphère participe au calcul et bloque les tracés de la face cachée ; les couches masquées et objets transparents ne sont pas rendus ni sélectionnables. Validation : lint, types, 30 tests unitaires, build Docker et cinq parcours de sélection ; test supplémentaire du zoom et de la face cachée réussi. Un délai plus long est prévu pour le démarrage WebGL dans les tests sur machines lentes. Prochain travail : sélection des polygones et édition des sommets.

## Chargement à l’ouverture d’un monde (28 octobre 2026)

La CI a révélé une course : quand la scène de démonstration et le monde ouvert avaient le même identifiant, la même révision et la même vue, la clé des tuiles pouvait être réutilisée et empêcher le chargement des détails. L’ouverture annule maintenant les anciennes demandes et réinitialise cette clé. Le test attend la fin du chargement de la démonstration avant l’ouverture pour vérifier le cas. Validation : lint, types, builds Docker et six parcours navigateur réussis.

## Édition des sommets de tracés (28 octobre 2026)

Nouvelle route GET worlds/:id/objects/:objectId : accès membre, géométrie non simplifiée et révision cohérente, 404 si objet absent ou hors monde. Depuis une fiche de tracé, éditeur du nom et des coordonnées longitude/latitude (2 à 2 000 sommets) ; propriétés et identité conservées, calque verrouillé et révisions contrôlés par le serveur, Undo/Redo sur le tracé complet. Modification directe des sommets sur la carte encore à faire.
Validation : npm run check (30 tests), build Docker, deux tests API/PostGIS et huit parcours Edge réussis, dont un tracé simplifié chargé intégralement avant sauvegarde, erreur de saisie et Undo/Redo.

## Déplacement des sommets en vue plane (29 octobre 2026)

Dans l’éditeur de tracé, des poignées permettent de déplacer les sommets à la souris ; la liste des coordonnées se synchronise. Le déplacement reste local jusqu’à la sauvegarde et utilise la révision et l’historique existants. L’annulation abandonne le brouillon. Les poignées reviennent après un passage 2D/3D/2D. La saisie invalide suspend les poignées ; le placement est borné aux coordonnées géographiques et arrondi à dix décimales. Sur le globe, édition par coordonnées uniquement.
Validation : npm run check (30 tests), build Docker ; huit parcours Edge dont glisser-déposer, saisie, annulation, conservation lors du changement de vue et Undo/Redo. Le premier test de glisser-déposer a révélé un écart d’arrondi sub-pixel ; l’assertion utilise une tolérance.

## Suppression des tracés (30 octobre 2026)

La fiche d’une route/rivière permet sa suppression après confirmation. Le client récupère d’abord l’objet complet à la révision courante afin d’enregistrer un historique fidèle, puis supprime via l’API avec vérification serveur des droits et du verrou de calque. Undo/Redo de session restaure les sommets et propriétés ; aucun chargement complet du monde. Validation : npm run check (30 tests), build Docker, deux tests API/PostGIS et trois parcours Edge, incluant annulation de la confirmation, suppression, Undo/Redo et calque verrouillé.

## Reprise — premiers territoires (30 octobre 2026)

Branche `dev`, dépôt `C:\Users\fred\OneDrive\Documents\GitHub\project-alarmap`.
Les sections antérieures conservent l’historique et peuvent décrire un état dépassé.
Dessin de territoires simples en vue plane, nom/couleur/calque, contrôle des droits,
révisions, verrouillage et topologie PostGIS ; surface 2D, contour 3D, sélection,
Atlas, suppression confirmée et annulation/rétablissement de session. Les
polygones d’autres catégories ne peuvent être écrasés ou supprimés par l’API
territoires. Création limitée à un anneau, hors pôles et antiméridien, sans trou.
Les tracés croisés ou de surface nulle sont refusés. Tests unitaires, intégration
PostGIS et parcours navigateur exécutés ; voir la CI du commit pour les contrôles
complets. À poursuivre : édition des sommets des territoires enregistrés,
remplissage sur globe, trous et géométries aux raccordements/pôles. Le VPS n’est
toujours pas fourni ; aucun déploiement public n’a été effectué.

## Reprise — édition des territoires simples (30 octobre 2026)

Édition du nom, de la couleur et des sommets d’un territoire simple : chargement
de la géométrie complète avant modification, coordonnées ou poignées en 2D,
fermeture automatique de l’anneau, conservation du brouillon en cas d’erreur,
contrôle de révision et historique de session. Le changement de vue conserve
le brouillon ; la modification graphique des sommets reste limitée à la 2D.
À poursuivre : contours à trous et aux raccordements/pôles, remplissage sur
le globe et autres fonctionnalités du lot V0.1-D puis consultation/publication.
Validation du lot précédent : CI GitHub 41121285745 réussie sur Windows et Linux,
avec intégration PostGIS, conteneurs et tests navigateur.

## Reprise — trous des territoires (30 octobre 2026)

Les territoires peuvent comporter plusieurs trous, ajoutés ou modifiés par
coordonnées dans leur fiche après dessin du contour extérieur. Chaque anneau
est fermé automatiquement ; 2 000 sommets au total. PostGIS refuse les trous
hors du contour ou les croisements ; la carte plane découpe leur surface et ne
les sélectionne pas, le globe affiche les contours. Suppression et historique
conservent les anneaux. Les poignées ne déplacent que le contour extérieur.
À poursuivre : dessin des trous à la souris, globe rempli, antiméridien et pôles.
La CI GitHub 41122648285 du lot d’édition précédent est réussie.

## Reprise — dessin des trous (30 octobre 2026)

Depuis la fiche d’édition d’un territoire en vue plane, **Dessiner un trou**
collecte des sommets, permet d’en retirer ou d’abandonner avec Échap, puis ajoute
le contour au brouillon. La sauvegarde reste explicite et le changement de vue
est suspendu pendant le dessin. Les trous existants restent modifiables par
coordonnées ; les poignées concernent uniquement le contour extérieur.

## Reprise — partage privé entre comptes (30 octobre 2026)

Le propriétaire d’un monde peut ajouter un compte déjà inscrit comme lecteur ou
éditeur, changer son rôle et retirer son accès dans Mon espace. Routes privées
`GET/POST /worlds/:id/members` et `DELETE /worlds/:id/members/:memberId` :
propriétaire uniquement, droits vérifiés à chaque requête, rôle propriétaire
protégé, contrôles HTTP/PostGIS et parcours navigateur. Aucun email n’est envoyé.
Les invitations créent les comptes mais ne partagent aucun monde automatiquement.
Aucun VPS ni domaine fourni ; cette fonctionnalité locale ne met pas le service
sur Internet. À poursuivre : publication de révisions et Viewer public filtré.
Validation du partage : tests HTTP/PostGIS réussis (accès, changement de rôle,
révocation immédiate et isolement des mondes), navigateur propriétaire et lecteur
réussis. La suite navigateur a révélé deux sélecteurs ambigus et un délai WebGL
insuffisant : corrigés et parcours concernés relancés avec succès. La CI du
commit bb95b0e est réussie.

## Reprise — publication filtrée (31 octobre 2026)

Le propriétaire publie explicitement une copie d’une révision avec un choix de
calques et une visibilité publique ou par lien non répertorié. L’API publique
expose uniquement la copie publiée : géométries, noms, styles et dates des
objets retenus, propriétés vidées, aucun calque exclu. Le brouillon reste
indépendant jusqu’à republication ; le retrait bloque les accès suivants.
Le Viewer et l’intégration iframe chargent la copie sans authentification.
Les assets et catégories de worldbuilding ne sont pas encore publiables.
La CI du partage privé e7539db est réussie. Toujours aucun VPS ni domaine fourni.

Compléments de validation : les propriétés sont également vidées à la lecture,
même dans une copie ancienne. Les droits de modification sont revérifiés après
verrouillage du monde ; un test PostGIS couvre la révocation pendant une écriture
en attente. Pour une instance configurée localement, `localhost` et `127.0.0.1`
sont acceptés uniquement avec le protocole et le port configurés.
Validation réelle : un compte et un monde temporaires ont été créés puis
supprimés après connexion sur 127.0.0.1, ajout d’un lieu, publication par
calque, consultation dans un contexte navigateur anonyme et retrait. Le test
iframe entre localhost et 127.0.0.1 vérifie deux origines distinctes ; un site
public simulé vers une adresse locale est normalement bloqué par la protection
réseau du navigateur, sans incidence sur un déploiement HTTPS accessible.
Validation finale : `npm run check` (lint, types, 33 tests unitaires et builds),
tests HTTP/PostGIS, parcours réel anonyme et 42 tests navigateur réussis.
La publication nécessite un choix explicite des calques ; au maximum 100 calques
par publication. Aucun partage Internet n’a été déployé automatiquement.

## Reprise — catalogue public (31 octobre 2026)

Le catalogue anonyme liste les cartes de visibilité publique, ouvre leur copie
dans le Viewer et ne liste pas celles accessibles par lien non répertorié.
L’interface valide la réponse, présente un état vide ou une erreur récupérable
et fonctionne sur mobile. L’API limite actuellement la liste aux 100 dernières
publications ; la pagination et la recherche restent à développer.
Validation : lint, types et build Docker réussis ; 14 tests navigateur ciblés
passés. Un essai réel avec deux mondes temporaires a confirmé qu’une carte
publique apparaît au catalogue, qu’une carte non répertoriée reste absente et
que le Viewer s’ouvre anonymement ; comptes et mondes de test supprimés.

## Reprise — annotations textuelles (31 octobre 2026)

Le formulaire de repère permet de créer un texte géolocalisé (80 caractères
maximum), avec couleur et calque. Modification, suppression et historique
réutilisent les contrôles de droits et de révision des points. Le rendu affiche
le texte à taille d’écran constante en 2D et sur le globe, où la face cachée est
masquée. Les textures du globe sont libérées lors du changement de scène.
Polices, tailles personnalisées et placement direct sur globe restent à faire.
Validation : tests HTTP/PostGIS (y compris la publication du texte), captures
comparatives 2D/globe et masquage de la face cachée, 47 parcours navigateur
réussis. Un compte et un monde temporaires ont confirmé la création, la
publication et la consultation anonyme sur globe ; ils ont été supprimés.
La CI GitHub 41174902281 du catalogue public est réussie. Prochain lot : export JSON versionné.

## Reprise — export JSON d’un monde (31 octobre 2026)

Le bouton d’export produit un document `alarmap-world`, version 1, validé par
`worldBackupSchema`. Pour un monde privé, il récupère la révision complète auprès
de l’API et refuse un résultat partiel ou périmé ; tous les calques et propriétés
sont présents, même masqués. Le Viewer exporte uniquement sa copie publiée.
Attention : les fichiers d’assets ne sont pas pris en charge ;
il ne s’agit pas d’une sauvegarde complète de l’instance.
Validation : test réel avec un compte temporaire, un objet hors écran et un
calque masqué ; le fichier téléchargé contient la révision complète et ses
propriétés, puis les données de test ont été supprimées. Les tests navigateur
couvrent aussi les réponses périmées ou partielles et le Viewer public.

## Reprise — import JSON dans un nouveau monde (31 octobre 2026)

L’import `alarmap-world` version 1 crée un monde privé en brouillon, sans jamais
remplacer la source. Identifiants de monde, calques et objets renouvelés ; les
références exactes dans les propriétés sont adaptées. Contrôle des champs,
limites 8 Mio / 100 calques / 2 000 objets / 100 000 coordonnées, géométries
validées par PostGIS et transaction atomique. Les assets ne sont pas inclus ;
les polygones polaires et au raccordement ne sont pas encore rendus en 2D.

Validation : npm run check (lint, typage, 34 tests unitaires et builds),
`npm run test:integration` sur PostgreSQL/PostGIS (dont taille, version,
références, géométrie invalide et profondeur), et test réel navigateur : export
puis import dans une copie privée distincte avec conservation de la source ; 9 parcours navigateur import, export et comptes réussis.
Les données temporaires ont été supprimées. CI GitHub du lot export 41176507437
réussie. Prochaine étape : poursuivre la V0.1, notamment les assets et la
sauvegarde complète ; l’import JSON actuel ne comprend pas les fichiers d’assets.
Le déploiement Internet attend toujours un serveur et un domaine.

## Reprise — raccourcis de l’historique (31 octobre 2026)

Sur Carte, Ctrl/Cmd+Z annule ; Ctrl+Y ou Ctrl/Cmd+Maj+Z rétablit. Les
champs de saisie, fenêtres de dialogue, outils de tracé actifs et accès en
lecture seule ne déclenchent pas ces commandes. L’historique reste limité
aux objets et à la session ; les opérations de calque ne sont pas couvertes.
Validation : lint, vérification TypeScript et deux parcours navigateur (monde complet et chargement partiel), avec test des champs et du dialogue.


## Reprise — limites des exports (31 octobre 2026)

L’export JSON reste téléchargeable lorsque les plafonds d’import sont dépassés,
mais affiche un avertissement pour éviter de confondre export et réimport possible.
Les plafonds concernent la taille, les calques, les objets et les coordonnées.
Validation : lint, typage et quatre parcours navigateur, dont un export de 2 001 objets.


## Reprise — bibliothèque d’images privées (31 octobre 2026)

Migration 003 et bibliothèque par monde : import PNG, aperçu, suppression
confirmée ; limites 4 Mio, 100 images, 8 192 pixels par côté et 25 millions
de pixels. Stockage local ou MinIO avec clés aléatoires, vérification des
droits côté serveur, révocation vérifiée après verrouillage du monde et accès
réservé aux membres. Le PNG est vérifié par structure et CRC, sans garantie
de décodage complet. L’import de fichiers est distinct de la révision de carte.

Les images restent exclues des publications et des échanges JSON. Pas encore
de placement sur la carte ni d’autres formats. Une suppression ou un échec
ambigu lors de la transaction peut laisser un fichier orphelin si le nettoyage
du stockage échoue : prévoir un mécanisme de réconciliation. La sauvegarde doit
préserver ensemble la base et le volume d’assets. Prochaine étape : concevoir
le placement géographique des images et leur publication explicite avec droits.

Validation : npm run check (38 tests unitaires, lint, typage et builds), tests
HTTP/PostGIS des rôles, révocation concurrente, publication et nettoyage après
échec SQL ; adaptateurs local et MinIO vérifiés. Parcours réel avec compte et
image temporaires : import, rechargement, aperçu et suppression, puis nettoyage.
Suite navigateur complète : 54/55 au premier passage, un délai dépassé pendant
les compilations concurrentes ; les deux variantes du test concerné réussissent
lors de leur relance après compilation. Les 55 scénarios ont ainsi réussi.


Correctif de reprise : le formulaire d’import est vidé lors d’un changement
de monde pour éviter de réutiliser par inadvertance un fichier non envoyé.
Validation : lint, typage et deux scénarios navigateur propriétaire et lecteur.


Contrôle de reprise : la migration 003_assets locale a été normalisée en LF
et son empreinte PostgreSQL réalignée après vérification que le contenu était
identique à Git. Un test vérifie les fins de ligne de toutes les migrations.


## Travail en cours — repères illustrés (31 octobre 2026)

Objectif : associer une image privée de la bibliothèque à un repère placé
sur le monde, puis assurer sa présentation dans les vues concernées. Points
de vigilance : contrôler l’appartenance de l’image au monde, empêcher sa
suppression tant qu’elle est utilisée, préserver les droits à la publication
et signaler les limites de l’export JSON. Les CI des trois lots précédents
sont réussies. Cette étape est en cours et ne doit pas être considérée livrée.


## Travail en cours — alignement de la grille (31 octobre 2026)

Demande utilisateur : corriger l’alignement du quadrillage en vue plane et
appliquer la même logique au globe. Observation : la largeur angulaire des
colonnes dépend actuellement de chaque bande de latitude, ce qui décale leurs
limites d’une bande à l’autre. Analyse des compromis géographiques en cours.
Les repères illustrés restent en cours : contrôles serveur modifiés, tests
et interface à terminer avant livraison.

Correction en cours : méridiens calculés aux mêmes longitudes pour toutes les
bandes, largeur nominale à l’équateur, suppression du réseau de référence
superposé et segments courts au-dessus de la sphère 3D. Les 17 tests ciblés
du modèle et du quadrillage passent ; validation navigateur et reconstruction
Docker en cours. Les repères illustrés restent une préparation serveur, non
livrée dans l’interface.

Validation quadrillage : 43 tests unitaires, lint, typage, construction Docker
des deux interfaces et 6 scénarios Playwright avec Edge réussis. Les conteneurs
locaux sont sains ; recharger la page pour voir la correction. Chromium de test
n’est pas installé localement, Edge a servi à ces essais. La largeur des cases
est nominale à l’équateur et diminue vers les pôles.

Les fondations serveur des repères illustrés sont inachevées : leur interface
et leurs rendus sont à développer. L’API locale fonctionne toujours avec sa
version précédente ; le code préparé est destiné à la branche dev.

Repères illustrés : ajout d’une protection de l’export JSON si le monde
contient déjà un repère illustré, car les images ne sont pas comprises dans
ce format et une telle sauvegarde ne serait pas réimportable. Le serveur vérifie
également que l’image appartient au monde et empêche de la supprimer pendant
son utilisation. Publication et sauvegarde portable des images restent à
concevoir ; interface et rendus 2D/3D ne sont pas encore réalisés.

Validation de la préparation : tests d’intégration HTTP/PostGIS réussis pour
les permissions, la publication, l’import et la suppression concurrente ; lint
et typage réussis. Quatre cas navigateur d’export réussis avec Edge : le cas
normal a dû être relancé après dépassement du délai pendant la compilation.
Le placement et le rendu restent à réaliser ; ne pas présenter cette étape
comme une fonctionnalité complète.

CI GitHub de la correction du quadrillage : qualité Windows et Linux, Docker,
PostGIS et parcours navigateur réussis (exécution 41229170650).


## Travail en cours — remplissage des territoires sur le globe

Demande utilisateur : l’intérieur des territoires n’apparaît pas en 3D. Le
globe dessine actuellement uniquement leurs contours. Prévoir des surfaces
projetées sur la sphère, les trous, la sélection, les calques et la face cachée ;
valider dans l’éditeur et le Viewer. La prise en charge des territoires aux
pôles et à l’antiméridien conserve les limites de l’éditeur actuel.

Implémentation : triangulation des polygones simples et de leurs trous, puis
subdivision et projection sur une sphère légèrement surélevée ; sélection par
la surface et masquage par le globe. Le quadrillage est placé au-dessus des
surfaces. Le nombre de triangles par polygone est borné ; au-delà seul le
contour est dessiné. Tests géométriques réussis ; validation visuelle en cours.

Validation intermédiaire : 45 tests unitaires, lint et typage réussis ; six
parcours navigateur Edge réussis, dont surface, trou, calque masqué, face
cachée et sélection des points et tracés. Reconstruction Docker et vérification
du Viewer en cours. CI du précédent commit ecd9664 entièrement réussie.

Validation finale : construction Docker Editor/Viewer réussie ; huit parcours
supplémentaires avec Edge sur l’instance locale, incluant carte publiée,
territoire rempli et grille, réussis. Les services sont sains. Recharger
http://127.0.0.1:8080/?page=carte. Les territoires traversant l’antiméridien
ou les pôles et le remplissage de polygones dépassant 200 000 triangles
restent à prendre en charge ; leurs contours restent visibles.


## Travail en cours — ouverture des fiches de territoire

Signalement utilisateur : cliquer sur la surface ne donne pas accès à la fiche.
La fiche existe, mais elle apparaît en bas d’un panneau latéral défilant et
peut donc rester hors écran. Correction en cours : affichage prioritaire de la
fiche et vérification des clics en vues plane et globe, y compris en chargement
progressif. La demande de refonte de l’URL nécessite une précision utilisateur.

Reproduction confirmée : la fiche était bien créée, mais située hors de la
partie visible du panneau. Elle est maintenant placée en haut ; le panneau
défile si besoin après une sélection sur la carte ou depuis l’Atlas. Le test
spécifique passe en 2D et sur globe avec des objets chargés progressivement.
Le cas MultiPolygon utilise également le libellé de territoire.

Validation en cours : lint, typage et sept parcours navigateur Edge réussis,
notamment fiche en zone visible, sélection plane/globe, édition et historique.
La CI du précédent commit 7ddfbe4 est entièrement réussie. Reconstruction des
interfaces Docker en cours.

Validation finale : interfaces Docker reconstruites et services sains. Trois
parcours Edge supplémentaires réussis sur l’instance locale, dont la fiche
visible en 2D/3D et la consultation publique. La question sur la refonte de
l’URL reste en attente de précision ; aucune modification des liens effectuée.


## Travail en cours — adresses des mondes et fiches

Demande confirmée : adresses propres aux mondes et objets, segments opaques
alphanumériques de 50 caractères ; ces identifiants masquent les noms mais ne
donnent aucun droit supplémentaire. Les fiches restent sur la carte. Prévoir
un lien stable au rechargement et lors de l’annulation d’une suppression, les
droits privés et la publication existante, ainsi que la compatibilité avec les
anciennes adresses. Une véritable clé de chiffrement n’est pas nécessaire :
l’utilisateur a confirmé préférer des identifiants aléatoires opaques.

Socle serveur des liens : migration additive avec clés aléatoires en hexadécimal
de 50 caractères ; la clé d’un objet survit à sa suppression puis restauration.
Routes privées avec contrôle d’appartenance, routes publiques limitées à la
révision publiée ; tests PostGIS/HTTP des permissions et de la révocation
réussis. L’intégration navigateur et la compatibilité des anciennes adresses
sont en cours ; la fonctionnalité n’est pas encore livrée.

Navigation en cours : format /[propriétaire]/monde/[monde]/[type]/[objet],
avec suffixe objet facultatif ; les quatre types prévus sont point, trace,
territoire et objet. Les anciennes URL restent reconnues. La fiche reste sur
la carte. Chargement direct, historique navigateur, connexion et Viewer
demandent encore des tests et corrections avant livraison.

Avancement : les clés et routes côté serveur passent les tests PostgreSQL ;
les essais navigateur couvrent lien privé, connexion, rechargement, historique,
fiche publiée et catalogue. Les anciennes URL de publication sont conservées.
Le lien public s’écrit /viewer/[propriétaire]/monde/[monde]/[type]/[objet].
Reste à reconstruire l’API et les interfaces Docker, exécuter les tests finaux
et vérifier les accès avec la vraie instance avant de considérer le lot livré.

Validation : 47 tests unitaires, lint, typage et tests PostgreSQL réussis.
Treize des quatorze parcours navigateur ont réussi au premier passage ; le
parcours iframe a dépassé son délai et a réussi à la relance isolée. Un vrai
compte et un vrai monde temporaires ont confirmé les liens du monde et d’un
territoire, le rechargement et le refus anonyme ; ils ont été supprimés.
Un premier chargement de tuiles a atteint le délai SQL après redémarrage ; les
essais suivants ont réussi. La migration 005 prépare les liens des objets
encore présents dans d’anciennes publications mais supprimés du brouillon ;
son test PostGIS est réussi. Reconstruction finale des images en cours.

Allègement du panneau : quand une fiche est sélectionnée, les autres outils
sont repliés et restent accessibles par un bouton ; l’historique et les
messages de modification restent visibles. Retour navigateur bloqué pendant
une modification non enregistrée, pour conserver le brouillon. Vérifications
navigateur en cours avant la reconstruction finale.

Validation finale du 1er novembre 2026 : reconstruction Docker réussie ; API,
PostgreSQL, stockage, Editor et Viewer opérationnels. Lint, typage, contrôle des
secrets et 47 tests unitaires réussis. Les 17 parcours navigateur ciblés passent
sur les conteneurs reconstruits, notamment fiches 2D/3D, liens privés et publics,
connexion, historique, publication, catalogue et iframe. Les tests PostgreSQL et
le parcours réel avec compte temporaire avaient également réussi précédemment.
Les identifiants masquent les noms sans remplacer les contrôles d'autorisation.
Prochaine étape : poursuivre la roadmap depuis l'état réellement livré et
surveiller les résultats CI après l'envoi de ce lot sur dev.

## Correction CI du 3 novembre 2026

La CI du commit d59bb29 avait échoué sur 13 parcours navigateur. Les faux
serveurs de plusieurs tests confondaient les nouvelles routes de liens avec les
routes de lecture d'un monde ou d'un objet ; les compteurs sont maintenant
limités aux chemins exacts. Le test du globe ouvre aussi les outils repliés
avant de choisir les détails. Les 14 parcours concernés ont réussi localement
sur l'éditeur de développement avec Edge sans interface. Docker Desktop était
arrêté : la validation complète avec conteneurs reste à confirmer par la CI.
D'autres faux serveurs utilisent encore des correspondances larges, sans échec
observé ; les resserrer lors d'une prochaine intervention sur ces tests.

Le 4 novembre, la CI 41895890009 a validé Windows, Linux, Docker et 64 des
65 tests navigateur. Le test restant enchaînait les raccourcis d'historique
avant la fin possible d'une réponse. Il attend maintenant la disponibilité de
Rétablir avant le raccourci suivant ; huit répétitions locales avec deux
workers ont réussi. Relancer et vérifier la CI complète après le correctif.

## Reprise multi-agent — 4 novembre 2026

La CI 41897544242 du commit bf5e305 est réussie (Windows, Linux, Docker et
suite navigateur). La roadmap a été actualisée pour refléter les fonctions déjà
livrées. Travaux en cours : ordre des calques, précision des routes simulées
dans les tests et correction du découpage d'une ligne sur l'antiméridien.
Docker Desktop est arrêté localement ; la validation PostGIS locale dépend de
son redémarrage ou d'une exécution CI. Aucun de ces lots n'est encore livré.

Reprise : correction de splitAntimeridian pour les extrémités +180/-180,
qui représentent le même méridien et provoquaient une division par zéro.
Six tests géographiques réussis, dont les deux sens et les segments qui touchent
le raccordement. Le réordonnancement des calques et les autres faux serveurs
n'ont pas été modifiés : commandes des agents interrompues avant validation.

## Réordonnancement des calques — travail en cours

API transactionnelle, boutons de déplacement, rendu et sélection des territoires
superposés sur le globe ajoutés. Lint, typage et 48 tests unitaires réussis ;
quatre parcours navigateur ciblés et huit parcours globe existants réussis.
Docker Desktop ne démarre pas sur cette machine (délai dépassé), donc les tests
PostgreSQL/PostGIS et la validation finale du lot restent à confirmer en CI.

Validation CI 42406646858 réussie : Windows, Linux, PostgreSQL/PostGIS et
suite navigateur complète. Commit fonctionnel 2ab8096. Les objets ponctuels
et tracés proches gardent la priorité de sélection sur les surfaces, comme
avant le réordonnancement. Docker Desktop local n'a pas démarré.

## Placement d’un lieu sur le globe — en cours

La conversion d’un clic sur la sphère mathématique en longitude/latitude est
intégrée au placement existant ; le formulaire et ses permissions sont communs
à la carte plane. L’agent local prépare les tests navigateur (clic hors globe,
glissement, annulation, rôles et sauvegarde). Validation finale en cours.

Validation : lint, typage et 48 tests unitaires réussis ; cinq parcours
navigateur passent pour propriétaire, éditeur et lecteur, y compris clic hors
globe, glissement, Échap, coordonnées, enregistrement et placement 2D.

## Déplacement d’un objet entre calques — en cours

La CI 42512407149 du placement sur globe est réussie. Prochain lot : déplacer
un objet sans réécrire sa géométrie, avec contrôle des deux calques, des droits
et de la révision. L’historique doit mémoriser le changement de calque sans
sauvegarder une géométrie simplifiée reçue par tuiles. API et historique en
préparation par les agents locaux ; aucune validation de ce lot à ce stade.

Avancement : API, contrôle des deux verrous et historique sans géométrie
simplifiée intégrés ; lint, typage, 49 tests unitaires et les parcours
navigateur ciblés réussis. Un premier essai de fiche a été gêné par une
reconstruction du serveur de développement ; la relance a réussi. Docker
local reste indisponible : tests PostGIS à confirmer sur la CI après envoi.
Le test local de placement sur globe couvre également un clic décentré ; trois
parcours propriétaire, éditeur et lecteur ont réussi après démarrage du serveur.

Validation finale : la CI 43479974855 du commit 69cc775 est verte sur Windows,
Linux, PostgreSQL/PostGIS et les parcours navigateur. La publication reste une
copie figée et les tests couvrent les verrous, les permissions, la concurrence
et la conservation des géométries. Le lot déplacement est livré.

## Repères illustrés privés — en cours

La base de l’API protège déjà l’accès aux images et exclut les repères illustrés
des publications et sauvegardes JSON. Travail en cours : choix dans l’éditeur,
chargement privé borné et rendu 2D/globe via des images décodées injectées au
moteur. Les tests et la revue des changements de monde et de session restent
à faire ; ne pas considérer cette fonctionnalité comme livrée.


### Reprise du 1er décembre 2026

Le typage, le lint et 51 tests unitaires ont réussi avant le dernier ajustement
de la bibliothèque. Le test navigateur de déconnexion a été corrigé : il
attendait un ancien texte de la carte. Cinq parcours ont réussi en une série,
dont déconnexion, globe, changement de monde, lecteur et création par éditeur ;
le parcours propriétaire a été interrompu par une superposition d’erreur lors
d’une recompilation transitoire. Il avait réussi auparavant. Une relance finale
reste à confirmer après stabilisation du serveur ; ne pas annoncer une suite
complète réussie sans résultat vérifié.

La bibliothèque reçoit maintenant l’identité du compte pour réinitialiser son
état lors d’un changement de compte, en plus du changement de monde. Vérifier
ce cas explicitement et relancer lint, typage et tests. Les images restent
privées et exclues des publications et de l’export JSON ; au maximum 64 images
distinctes visibles sont conservées en mémoire simultanément. Ces changements
sont locaux, non committés et non poussés. Mettre à jour la documentation
utilisateur et la roadmap après validation, puis vérifier la CI après livraison.
Validation complémentaire : les six parcours navigateur des repères illustrés
ont réussi après stabilisation du serveur ; lint réussi après la modification
du compte. Le changement direct de compte reste à tester explicitement, ainsi
que les tests de sécurité du Viewer public et la CI après livraison. La roadmap
et le guide utilisateur ont été mis à jour.
Revue multi-agent : un changement direct de compte peut laisser affiché le monde
privé précédent. Correctif et test ciblé en cours avant tout envoi. La revue
confirme le filtrage serveur des repères illustrés dans les publications et les
contrôles des assets ; un test navigateur du Viewer public reste utile. Le code
nouveau doit être clarifié et commenté aux endroits non évidents, selon la
consigne utilisateur. Lint et 51 tests unitaires ont réussi avant ce correctif.
La revue a aussi relevé un risque de relance sous un autre compte après un 401
et un renouvellement de session. Une garde centrale est en cours dans le client
de comptes ; tester les écritures et les ouvertures de monde déjà en vol avant
livraison. Les agents clarifient le code du moteur et les commentaires.
Validation complémentaire : fermeture du monde sur changement de compte, garde
centrale contre la relance ou réception de requêtes sous une autre identité,
et remise à zéro des listes du panneau de comptes. Le test navigateur couvre
une écriture refusée après changement de compte ; les 14 parcours ciblés des
comptes, repères, import et partage passent. Lint et typage ont réussi avant
la dernière mise en forme sans changement de comportement. Les tests unitaires
étaient au nombre de 51 réussis avant la correction de session. Contrôler les
tests CI complets après le commit. Les données restent locales avant push.
Validation GitHub : CI 46949479100 réussie pour le commit 5b8ec3f sur Windows,
Linux et Docker, avec tests PostgreSQL/PostGIS et suite navigateur complète.
Les repères illustrés privés sont livrés sur dev ; leur publication et leur
export JSON avec images restent à développer. Le VPS reste à fournir pour la
mise en ligne publique.
## Chantier lisibilité et réorganisation — démarrage

La roadmap principale suit désormais ce chantier par lots. Un inventaire CSV
local caché se trouve à la racine des métadonnées Git sous le nom
alarmap-refactor-links.csv ; il ne doit pas être committé ni supprimé avant la
validation finale de tous les lots. Chaque référence affectée et ses contrôles
y sont consignés. Premier lot en cours : regrouper et renommer le code des
adresses de mondes et son test dans apps/ui/navigation, avec URLs inchangées.
Premier lot : le module des adresses de mondes et son test sont regroupés sous
apps/ui/navigation/ avec le nom world-link-path. Les trois imports concernés
ont été mis à jour ; les formats des URL sont conservés. Le code est découpé
et commenté sur le rôle des identifiants. Lint, typage, 51 tests unitaires et
sept parcours navigateur ciblés réussis en local. Docker est arrêté ; la CI
complète reste à valider. Le CSV caché conserve les références de ce lot et
ne doit pas être supprimé avant la fin du chantier transversal entier.
Compilation complète API, packages, Editor et Viewer également réussie.
Poursuivre la CI puis les lots suivants ; le CSV caché reste nécessaire.
Lot suivant préparé : regrouper le panneau et le client de comptes dans
apps/ui/accounts, avec un nom cohérent pour le client. Les fichiers, imports,
références documentaires et sélecteurs ont été inventoriés dans le CSV avant
modification. Conserver les routes API et la gestion des sessions.
Le panneau et le client de comptes sont déplacés dans apps/ui/accounts ; les
imports et la référence documentaire ont été adaptés. Le client est remis en
forme et les routes API conservées. Lint, 51 tests unitaires et 16 parcours
navigateur ciblés réussis ; typage et compilation complète en cours. Les
références, y compris les occurrences de routes, restent dans le CSV caché.
Validation complémentaire : CI 47146646098 verte pour le premier lot de
navigation sur Windows, Linux et Docker. Pour le lot de comptes, typage et
compilation complète sont réussis ; 19 occurrences de routes API ont été
comparées dans le CSV et restent identiques. La CI du second lot reste à lancer.
Lot suivant préparé : placer la bibliothèque privée des images dans
apps/ui/assets. Ses imports, sélecteurs, routes et aperçus ont été inscrits
dans le CSV avant déplacement ; les permissions et URL restent inchangées.
Validation complémentaire : CI 47148417946 verte pour le lot de comptes ;
les 33 références associées sont marquées vérifiées dans le CSV caché.
Le déplacement de la bibliothèque des images reste en cours de validation ;
le CSV doit être conservé jusqu'à la fin du chantier complet.
La bibliothèque privée est désormais regroupée dans apps/ui/assets ; son
import entrant et son import vers les comptes ont été adaptés. Les cinq
occurrences de routes et aperçus ont été comparées dans le CSV. Lint, typage,
51 tests unitaires, neuf parcours navigateur ciblés et compilation complète
réussis. La CI du lot des images reste à exécuter après son envoi.
Lot moteur préparé : regrouper dans editing le code et les tests de
historique des objets, en conservant les exports publics du moteur. Les
références, dépendances et usages ont été inscrits dans le CSV avant déplacement.
Validation complémentaire : CI 49017327023 verte pour le lot de la bibliothèque
des images ; ses 13 références sont marquées vérifiées dans le CSV. Le fichier
de historique et son test sont maintenant regroupés sous editing ; les exports
publics restent identiques. Les vérifications du lot moteur sont en cours.
Pause demandée à 20 h 58, heure de Paris : conserver le CSV et cet état.
Le lot historique a passé lint, typage, 51 tests unitaires et cinq parcours
navigateur de modification et annulation. Les neuf références sont consignées
dans le CSV ; la compilation complète est en cours, puis la CI reste à valider.
Compilation complète du lot historique réussie également. Envoyer le lot,
suivre sa CI puis reprendre les autres étapes du chantier après la pause.
## Réorganisation après 1177689

La CI 49019028022 du commit 1177689 a réussi. Le CSV précédent était absent
de la machine cloud. L’inventaire a été reconstitué à partir de Git dans
`/workspace/.alarmap-references.csv` et complété pour les nouveaux lots.

Voir [les repères dans le code](ARCHITECTURE.md#repères-dans-le-code).
Les 25 déplacements ont été contrôlés. Les noms exportés sont inchangés
(27 pour le modèle, 26 pour le moteur). Les migrations SQL restent intactes.
Lint, typage, compilation, contrôle Git, migration et santé de l’API compilée,
54 tests unitaires et 2 tests PostgreSQL réussis. Les 80 parcours Chromium
ont réussi sur la première compilation. Après extraction de la lecture des
sommets, 9 parcours ciblés ont été rejoués avec succès sur la version finale.

La CI Windows, Linux et Docker reste à vérifier sur ce nouveau lot après
envoi. Le stockage S3 n’a pas été retesté localement. Conserver le CSV
jusqu’à la validation finale du lot F du chantier transversal.

## Reprise après 841839b

La CI 49384213474 a validé la réorganisation sur 841839b. Les travaux suivants
ont été reconstruits à partir de l’historique sur la branche recover-v01.
Appliquer les migrations 006 et 007 par npm run db:migrate avant le démarrage
natif. Les territoires, l’index de sélection et les événements sont décrits
dans ARCHITECTURE.md. Les exports privés illustrés utilisent le format JSON
v2. Les documents v1 restent lisibles. Les publications excluent toujours les
repères privés.

La distribution reste expérimentale. Voir updater/README.md. Les tests locaux
ont vérifié le contrat du manifeste, les échecs simulés, la restauration
PostGIS et la copie d’un fichier binaire sur des volumes neufs. La validation
sur Windows du planificateur et un essai d’installation et de retour arrière
entre deux releases publiées restent nécessaires. Conserver la version de
développement en attendant ces vérifications.
