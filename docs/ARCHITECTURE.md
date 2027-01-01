# Décisions d’architecture

## ADR-001 — Socle et dépendances

Monorepo npm, TypeScript strict, Angular 21.2 / TypeScript 5.9 pour rester
compatible avec Node 24.13 installé. NestJS 12 pour l’API. Le lockfile fixe les
versions transitives. Toute montée majeure exige les tests communs.

Ordre de dépendance : map-model → map-engine → map-sdk ; les applications
consomment ces packages. `shared` contient les textes et utilitaires sans
Angular. `apps/ui` contient uniquement la coque Angular commune.

## ADR-002 — Une scène, deux rendus

MapEngine valide une World et possède l’état partagé. PixiJS et Three.js sont
des adaptateurs chargés à la demande. Le cycle de vie détruit les canvas,
contrôles, observers et ressources GPU lors d’un changement de rendu.
Les prototypes actuels rendent grille, points et lignes. Les polygones,
sélection, culling et commandes d’édition ne sont pas encore implémentés.

Projection plane équirectangulaire. Longitude en [-180,180], latitude en
[-90,90]. Distances calculées sur une sphère avec le rayon du monde. Le SRID
4326 exprime les coordonnées angulaires du stockage ; les fonctions terrestres
de distance PostGIS ne doivent pas être utilisées comme distances du monde.

Les lignes de la scène sont interpolées en longitude/latitude et coupées à
l’antiméridien pour le plan. Le globe utilise la même interpolation densifiée.
Pour les territoires, projectPolygon déroule chaque arête par le chemin
le plus court en longitude, puis aligne les trous sur la même copie du monde.
Un contour qui effectue un tour complet délimite la plus petite des deux
calottes selon son aire sphérique, quel que soit le sens du tracé. Sa fermeture
au pôle sert au remplissage et à la sélection. Seuls les bords réels sont tracés.

Un sommet au pôle n’a pas de longitude unique. Entourer le pôle en restant
en deçà de 90° de latitude. Les contours de plusieurs tours, les calottes
d’aires égales, les trous entourant un pôle et les calottes sans coupure
possible sur un sommet hors des trous sont exclus. Un écart de 180° est
admis sur les anciens contours plans sans traversée de l’antiméridien.

La vue plane indexe les surfaces visibles par cellules et réutilise la
projection lors des clics. Le SDK expose getCamera() et on() sur MapEngine.
Les événements camera, view, coordinate, select, world et layer disposent
chacun d’une fonction de désabonnement retournée lors de l’inscription.

## ADR-003 — Persistance et migrations

PostgreSQL/PostGIS, SQL versionné et accès `pg`. Migrations sous verrou
consultatif, transaction par migration et empreinte SHA-256 : une migration
déjà appliquée ne se modifie pas. Les clés étrangères composites empêchent
les références entre mondes différents.

Le schéma initial prépare utilisateurs, mondes, membres, calques, objets,
publications et religions. Les routes de comptes et de mondes personnels sont maintenant exposées avec
contrôle d’accès serveur ; le CRUD et les versions historiques restent partiels. Les snapshots publics seront filtrés côté serveur.

La migration 006 ajoute map_objects.source_geometry. Pour un polygone
déroulé, cette colonne garde les sommets d’origine pour l’éditeur, l’Atlas,
les publications et les exports. La colonne indexée geometry contient
la projection continue validée par PostGIS. Ses longitudes peuvent donc
dépasser ±180°. Les requêtes par emprise cherchent aussi dans les fenêtres
décalées de ±360°. Les autres objets conservent le stockage précédent.

La migration 007 conserve les 50 dernières suppressions de calques vides
par utilisateur et par monde. Une restauration utilise les données du serveur
et vérifie les droits et la révision comme les autres mutations.

## ADR-004 — Authentification et publication prévues

Instance privée, premier administrateur créé via un jeton d’initialisation
unique, comptes sur invitation. Argon2, JWT court, renouvellement révocable.
Chaque opération vérifiera l’appartenance au monde et le rôle. Aucun endpoint
temporairement ouvert ne doit être ajouté pour contourner cette étape.

États : draft, private, unlisted, public. Publication explicite d’une révision
filtrée et indépendante des modifications suivantes du brouillon. Unlisted
permet l’accès anonyme au lien ; private exige une authentification.

## ADR-005 — Distribution prévue

Windows + Linux ; releases validées provenant de main uniquement, jamais
chaque commit de développement. Contrôle toutes les six heures. Mise à jour
sous verrou et suspension des écritures, sauvegarde cohérente, restauration
de la base et de la version applicative avant réouverture en cas d’échec.

Les images Compose actuelles sont destinées au socle de développement. La
publication de digests immuables, la signature du manifeste et l’installateur
de releases appartiennent au lot F. Aucun updater automatique n’est actif.

## ADR-006 — Chronologie et simulations

Années entières signées, intervalles [startYear,endYear), bornes absentes =
illimitées. Identité métier stable, états historiques distincts à partir de
V0.4. Une persécution religieuse va de religionAId (auteur) à religionBId
(cible). Absence d’information et neutralité sont deux états distincts.

Les simulations V2.x s’exécuteront sur des scénarios isolés, avec état initial,
seed, paramètres et version d’algorithme. Aucun résultat ne modifiera le monde
avant validation explicite par l’auteur.

## ADR-007 — Comptes et VPS

La demande de plusieurs utilisateurs a priorisé le lot E avant la validation
Docker restante du socle. Les comptes et sessions sont testés sur PostgreSQL
embarqué ; les tests de mondes spatiaux sur PostGIS restent à exécuter.

Un administrateur crée des invitations. Chaque compte crée ses propres mondes,
et aucun rôle administrateur ne contourne les permissions de lecture des mondes.
Le JWT reste en mémoire ; le refresh token est en cookie HttpOnly. La déconnexion
révoque la session par identifiant, y compris après rotation du refresh token.

La cible choisie est un VPS Internet avec domaine, mais l’utilisateur ne possède
encore ni serveur ni domaine. Caddy termine TLS et transmet directement aux
services internes ; un seul proxy de confiance est déclaré à Express.

## Repères dans le code

- `apps/ui/map-shell.ts` coordonne les vues Angular. Son gabarit est dans
  `map-shell.html`, les pages dans `pages/` et la lecture des sommets dans
  `editing/parse-vertices.ts`. Cette dernière vérifie la saisie. Les schémas du
  modèle valident ensuite les coordonnées et les contraintes de chaque objet.
- `packages/map-model/src/index.ts` réexporte les géométries, les schémas du
  monde et la démonstration. Importer depuis `@alarmap/map-model` côté client.
- Dans `packages/map-engine/src`, les calculs de `cartography/` sont communs
  aux deux vues. La façade charge les adaptateurs de `renderers/` à la demande
  pour éviter de charger simultanément PixiJS et Three.js au démarrage.
- `apps/api/src/infrastructure/` regroupe configuration, PostgreSQL, stockage et
  exécution des migrations. Les fichiers SQL restent dans `apps/api/migrations/`,
  à la même distance du module source et de sa version compilée sous `dist/`.
- `scripts/checks/` contient les contrôles Git et S3. Utiliser
  `npm run check:secrets` pour Git et suivre [la procédure Docker](STOCKAGE_DOCKER.md)
  pour S3. Les commandes de démarrage et de diagnostic restent dans `scripts/`.

### Navigation entre le plan et le globe

Le moteur conserve en mémoire un cadrage par projection pour le monde ouvert.
Le plan stocke le centre géographique pour résister au redimensionnement.
Le globe conserve aussi la distance orbitale. Une localisation explicite remplace
les deux cadrages. Un changement de monde les efface. Les objets filtrés par
la vue restent filtrés lors du changement de projection ou de visibilité des calques.

Le globe réutilise les maillages dont la géométrie reste identique et libère
les ressources des objets retirés. Le cache de tuiles de l’interface conserve
jusqu’à 16 régions pendant 15 secondes, dans une limite estimée à 4 Mio de JSON.
La clé associe compte, monde, révision et paramètres de région. Avant de
réutiliser une région, le client vérifie les droits et la révision auprès du
serveur via une autre région de la même vue ou le résumé du monde.

### Cache persistant des tuiles privées

En cas d’absence en mémoire, l’éditeur consulte le magasin `tiles` de la base
IndexedDB `alarmap-private-tiles`. Les deux caches partagent la même clé et les
mêmes contrôles serveur. Une région relue sur disque passe en mémoire après
validation. La consultation ne prolonge pas son expiration sur disque.

- Le navigateur stocke au maximum 32 régions de 131 072 unités UTF-16 chacune,
  soit environ 8 Mio de JSON au maximum hors clés et métadonnées. Les régions
  plus grandes restent éligibles au cache mémoire.
- Une entrée expire après cinq minutes. Le client supprime les entrées expirées
  lors du renouvellement de session et des écritures. Il évince les plus
  anciennes dans la transaction d’écriture si la limite est dépassée.
- Une lecture bloquée pendant 500 ms, une erreur de stockage ou une région
  invalide déclenche le chargement réseau. Si le serveur est indisponible,
  le client ne réaffiche aucune région depuis le cache.
- Les tuiles contiennent des données cartographiques privées en clair dans le
  profil du navigateur. Les jetons de connexion restent hors du cache.
  La déconnexion, le refus d’accès aux tuiles et un conflit de révision
  déclenchent une purge de la base dédiée. Si le navigateur empêche la purge,
  les données peuvent subsister sur disque. Sur un appareil partagé, effacer
  les données du site après utilisation.

Les tests de `tests/e2e/tile-cache.spec.ts` utilisent le véritable IndexedDB
de Chromium avec des réponses API simulées.

### Cache Redis facultatif des tuiles

Sans `REDIS_URL`, l’API conserve la requête PostGIS directe. Pour une API
lancée localement, renseigner dans le fichier privé `.env` une URL `redis://`
ou `rediss://` vers une instance dédiée. Avec Docker Compose depuis le dépôt,
après `npm run config:init`, utiliser la commande suivante.

```sh
docker compose -f docker-compose.yml -f docker-compose.redis.yml up -d --build --wait
```

La surcharge Compose réserve 128 Mio de mémoire de données à Redis, active
l’éviction LRU et désactive la persistance. Le port reste interne au réseau
Compose. Réserver ce réseau à des services de confiance car les régions privées
peuvent contenir des propriétés personnelles. Utiliser une instance par
installation et vider son cache après une restauration de PostgreSQL.

Quand Redis est prêt, PostgreSQL vérifie l’accès et fournit la révision avant
chaque lecture. La clé inclut le compte, le monde, sa révision, l’emprise
et le niveau de détail. Une réponse de 1 Mio au maximum peut être conservée
30 secondes. Un refus d’accès empêche la lecture même si la clé existe.
Un échec de lecture, un délai de commande dépassant 150 ms ou une valeur
invalide déclenche la requête PostGIS habituelle, qui vérifie aussi les droits.
Le cache ne remplace jamais PostgreSQL et ne permet pas une consultation hors ligne.

### Pagination de la carte 2D et du globe

Pour chaque emprise, `GET /api/v1/worlds/:id/tiles` renvoie jusqu’à 2 000
objets par ordre d’identifiant. Le serveur regroupe d’abord les points proches
selon le niveau de détail. Le champ `total` compte les candidats avant regroupement.
Le booléen `reduced` indique si des points ont été regroupés. Le champ
`nextCursor` indique séparément la présence d’une page supplémentaire.

Pour demander la suite, renvoyer `nextCursor` dans le paramètre `cursor` en
conservant les bornes et le niveau de détail. Chaque page fait l’objet d’un
contrôle des droits. En cas de changement de révision, le serveur recommence
à la première page et le client invite à recharger le monde. Les clés des
caches incluent le curseur et utilisent une nouvelle version pour écarter
les anciennes réponses sans pagination.

Le bouton « Charger plus d’objets » ajoute les résultats à la scène. Chaque
côté de l’antiméridien dispose de son propre curseur. L’interface ignore les
doublons et ne redemande pas les régions déjà terminées. Une erreur réseau
laisse la page en cours visible et permet de réessayer. Un changement
d’emprise annule la demande précédente et recommence la pagination.
La mémoire de la scène augmente avec les pages ajoutées manuellement.
