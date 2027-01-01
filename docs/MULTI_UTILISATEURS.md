# Comptes et mondes personnels

## Parcours

1. L’administrateur active l’instance avec un lien local à usage unique.
2. Dans **Mon espace**, il génère une invitation pour une adresse email.
3. Il transmet lui-même le lien ; aucun email n’est envoyé automatiquement.
4. La personne choisit son nom et un mot de passe de 12 caractères minimum.
5. Elle crée ses propres mondes et les retrouve après reconnexion.

Un compte invité n’est pas administrateur. Une invitation ne donne accès à
aucun monde existant. L’administrateur de l’instance ne voit pas les mondes
des autres comptes par défaut ; chaque requête vérifie propriétaire ou membre.
Le propriétaire peut partager un monde privé avec un compte déjà inscrit, depuis **Mon espace** puis **Gérer les accès**.

Le premier outil disponible dans un monde personnel ajoute un lieu par
longitude/latitude, avec sauvegarde immédiate côté serveur. Les outils de dessin
complets et la publication publique ne sont pas encore disponibles.

## Première activation en développement natif

Après configuration et démarrage de PostgreSQL/PostGIS :

```sh
npm run db:migrate
npm run admin:setup
```

Ouvrir le lien contenu dans `secrets/admin-setup.txt`. Il expire après une heure
et ne peut être utilisé qu’une fois. Une nouvelle exécution renouvelle le lien
tant qu’aucun compte n’existe. Dès le premier compte créé, la commande et la
route d’initialisation refusent toute réinitialisation.

## Sur une instance Docker

Après le démarrage et les migrations, exécuter dans le conteneur :

```sh
docker compose exec alarmap-api node apps/api/dist/setup-admin.js
mkdir -p secrets
docker compose cp alarmap-api:/app/secrets/admin-setup.txt ./secrets/admin-setup.txt
```

Sous Windows, remplacer `mkdir -p secrets` par :

```powershell
New-Item -ItemType Directory -Force secrets
```

Sur le VPS, récupérer le fichier par SSH/SCP puis ouvrir son lien dans le
navigateur. Ne pas partager le lien administrateur avec les futurs utilisateurs.
Le dossier `secrets/` est ignoré par Git et exclu des images Docker.

## Sécurité et limites

- Mots de passe hachés avec Argon2id.
- JWT d’accès de 15 minutes, gardé uniquement en mémoire dans le navigateur.
- Renouvellement par cookie HttpOnly/SameSite Strict, Secure lorsque l’URL est HTTPS.
- Session de sept jours, renouvellement atomique du jeton, révocation à la déconnexion.
- Contrôle d’origine sur les opérations d’authentification et limitation des tentatives.
- Invitations de sept jours, révocables ; seule leur empreinte est persistée.
- Validation stricte des entrées et contrôle serveur des rôles.
- Ajout d’un lieu sous verrou de monde avec révision attendue ; conflit HTTP 409.

Pas encore de récupération de mot de passe, de MFA, de désactivation de comptes
ni de service email. Le limiteur est local à l’unique processus API ; une
installation à plusieurs réplicas nécessitera un stockage de limites partagé.
Les données existantes ne sont pas modifiées par le simple affichage d’une carte.

## API ajoutée

| Route | Accès |
|---|---|
| GET /api/v1/auth/status | État de l’initialisation, sans liste d’utilisateurs |
| POST /api/v1/auth/setup | Lien initial à usage unique, avant création du premier compte |
| POST /api/v1/auth/login | Email et mot de passe |
| POST /api/v1/auth/accept-invitation | Invitation valide |
| POST /api/v1/auth/refresh | Cookie de session et origine autorisée |
| POST /api/v1/auth/logout | Session authentifiée et origine autorisée |
| GET /api/v1/auth/me | Compte connecté |
| GET, POST /api/v1/invitations | Administrateur |
| DELETE /api/v1/invitations/:id | Administrateur |
| GET, POST /api/v1/worlds | Compte connecté |
| GET /api/v1/worlds/:id | Propriétaire ou membre |
| POST /api/v1/worlds/:id/points | Propriétaire ou éditeur |

Les comptes anonymes reçoivent 401. Un monde inaccessible retourne 404.
Un membre en lecture seule reçoit 403 s’il essaie d’ajouter un lieu.

## Modification et suppression des lieux

Dans l’Atlas, cliquer sur « Localiser » pour ouvrir la fiche d’un point.
Le propriétaire ou un éditeur peut modifier son nom, sa longitude et sa latitude.
La suppression demande une confirmation dans la fiche. Les deux opérations
vérifient la révision du monde et le verrouillage du calque côté serveur.
Un conflit impose de recharger le monde avant de réessayer. L’identité du lieu
reste stable après modification. La suppression peut être annulée pendant la session, tant que l’action figure
dans les 50 dernières actions et que le monde n’a pas été rechargé.
API : PATCH /api/v1/worlds/:id/points/:pointId (nom, coordonnées, révision),
DELETE sur la même route (révision). Toutes les routes exigent une session.

## Annuler et rétablir

Les boutons « Annuler l’action » et « Rétablir l’action » concernent l’ajout,
la modification et la suppression de lieux. Les actions sont sauvegardées sur
le serveur ; elles ne rétablissent pas une ancienne révision entière du monde.
L’historique reste en mémoire dans l’onglet (50 actions), sans stockage local
persistant. Fermer/recharger le monde ou se déconnecter efface cet historique.
Une nouvelle action après une annulation efface la suite de rétablissement.
Un conflit serveur laisse les piles intactes ; recharger abandonne l’historique.
Ce mécanisme ne remplace pas une sauvegarde ou le futur historique durable.

Sur la page Carte, utilisez aussi Ctrl+Z pour annuler et Ctrl+Y ou
Ctrl+Maj+Z pour rétablir (Cmd+Z et Cmd+Maj+Z sur Mac). Les raccourcis
respectent l’historique du texte dans les champs et sont inactifs dans les
fenêtres de dialogue ou pendant un tracé ou une modification de géométrie.


### Sélection directe

Cliquer sur un point dans la carte plane ou le globe ouvre sa fiche.
Un clic dans une zone vide ferme la fiche. Les déplacements de plus de cinq
pixels sont traités comme des mouvements de caméra. Les objets invisibles
(calque masqué ou opacité nulle) ne sont pas sélectionnables. Le globe teste
également la sphère pour ne pas sélectionner un point derrière la planète.
Les lignes sont sélectionnables dans les deux vues. Les territoires simples sont sélectionnables par leur surface et leur contour dans les deux vues. La fiche apparaît en haut du panneau latéral ; le panneau défile pour la rendre visible si nécessaire.

## Gestion des calques

Dans un monde privé ouvert, les réglages de chaque calque permettent de modifier
son nom, son opacité et le verrouillage de ses objets. Le verrouillage empêche
l’écriture des objets ; un propriétaire ou éditeur peut le désactiver.
Le nouveau calque est ajouté après les calques existants. Le formulaire d’ajout
de lieu permet de choisir un calque déverrouillé. Supprimer un calque demande
une confirmation ; le serveur refuse les calques verrouillés, non vides ou
le dernier calque du monde. Un lecteur ne peut modifier aucun calque.
La case de visibilité conserve son rôle de filtre local de consultation.
Les boutons Annuler et Rétablir couvrent les objets et les calques pendant la session.

## Grille kilométrique et détails au zoom

Dans la carte plane, ouvrir « Détail et tuiles ». Choisir largeur et hauteur
en kilomètres (par exemple 1 × 1 ou 10 × 12), puis appliquer les dimensions.
« Voir ce niveau de détail » rapproche la caméra. Les grandes mailles se
subdivisent au zoom jusqu’aux dimensions choisies ; le panneau indique le
niveau effectivement affiché. Le rayon du monde sert au calcul.
Les mêmes méridiens continus sont utilisés sur la carte et sur le globe. La
largeur choisie est mesurée à l’équateur et diminue vers les pôles ; les cases
aux pôles et à l’antiméridien peuvent être partielles. Réglages limités à la session.

Les mondes privés chargent les objets de la zone visible après le déplacement
ou le zoom. Une vue éloignée conserve un représentant par cellule et calque ;
le rapprochement révèle les autres points. Les lignes sont simplifiées selon
la résolution. Les noms des points apparaissent au rapprochement. Ce mécanisme
affiche les données existantes : il ne génère pas de nouveaux paysages.

Limites : réponse limitée à 2 000 objets avec indication de réduction. Le chargement initial du
monde reste intégral pour l’éditeur et l’Atlas. Le streaming complet des grandes
cartes, la pagination, le cache de tuiles et les mesures à 100 000 objets restent
à réaliser. La démonstration locale utilise ses objets intégrés sans requête API.

## Échelle cartographique

Dans la carte plane, ouvrir « Échelle cartographique », saisir le dénominateur
(par exemple 25000 pour 1:25 000), puis appliquer. Valeurs de 100 à un milliard.
L’échelle actuelle se recalcule au zoom et au redimensionnement ; les limites
de zoom peuvent empêcher certaines valeurs extrêmes, la valeur affichée fait foi.
À 1:25 000, 1 cm nominal représente 250 m dans la direction nord-sud.
Le calcul utilise le rayon du monde et 96 pixels CSS par pouce. La projection
équirectangulaire déforme les distances est-ouest hors de l’équateur ; cette
échelle ne constitue pas une garantie de mesure physique sur le moniteur.

Pour imprimer un PNG exporté, utiliser la largeur en centimètres indiquée au
moment de l’export, conserver les proportions et désactiver l’ajustement à la
page. Cette largeur tient compte de la taille CSS de la vue, indépendamment
de la densité de pixels du moniteur. Le PNG n’inclut pas encore de légende
d’échelle ni de mise en page d’impression automatique.

## Curseur de zoom

Une barre verticale avec poignée circulaire se trouve en bas à droite de la
carte et du globe. Monter rapproche la vue ; descendre l’éloigne. Le curseur
suit la molette, le recentrage et les changements d’échelle. Il fonctionne
au clavier avec les flèches et conserve le centre de la vue lors du réglage.

## Placer un lieu par clic

Dans un monde privé, en vue plane ou globe, cliquer sur « Placer sur la carte ».
Un clic dans les limites de la carte ou sur la surface visible du globe remplit
longitude et latitude du formulaire. Un clic hors du globe ne choisit pas de
position. Saisir un nom, choisir un calque déverrouillé et enregistrer. Aucune
écriture n’est faite avant « Enregistrer le lieu ». Annuler/Rétablir fonctionne
ensuite comme pour un lieu ajouté par coordonnées. Un glissement déplace la
caméra ; Échap ou « Annuler le placement » désactive l’outil. Réservé aux
propriétaires et éditeurs.

## Dessiner routes et rivières

Dans un monde privé, ouvrir « Routes et rivières » en vue plane. Renseigner le
nom, le type et un calque déverrouillé, puis commencer le tracé. Chaque clic
ajoute un sommet ; les glissements déplacent la caméra. Retirer le dernier
sommet corrige le dessin. Enregistrer sauvegarde la ligne (2 à 2 000 sommets,
au moins deux distincts). Échap ou Abandonner supprime le brouillon local.
La ligne sauvegardée est visible dans les deux vues et dans l’Atlas.
Annuler/Rétablir couvre sa création pendant la session ; recharger efface cet
historique. Les lignes peuvent être sélectionnées, modifiées et supprimées avec confirmation. Les rivières sont descriptives : aucun
calcul d’écoulement n’est appliqué.

## Échelle du globe

Le panneau Échelle cartographique est aussi disponible en vue Globe 3D.
Le rapport choisi (par exemple 1:25 000) règle le grossissement optique autour
du centre visible sans entrer dans la sphère. Le rayon du monde, le champ de
vision et la hauteur CSS déterminent l’échelle nominale locale centrale.
Elle se recalcule lors du zoom, du redimensionnement et du recentrage ; le
curseur vertical suit le grossissement. La taille écran des marqueurs reste
constante. L’échelle varie vers les bords du globe : elle ne constitue pas une
échelle uniforme de toute l’image imprimée. La grille kilométrique adaptative
et les demandes de détails par zone restent pour l’instant réservées à la 2D.

## Grille kilométrique sur le globe

« Détail et tuiles » est disponible dans les deux vues. Largeur, hauteur et
visibilité restent partagées pendant la session. « Voir ce niveau de détail »
cadre aussi le globe jusqu’à la résolution choisie ; éloigner la vue agrandit
les mailles par puissances de deux. Les distances utilisent le rayon du monde.
Sur le globe, les segments suivent la sphère dans une emprise autour de la
zone regardée ; les emprises sont coupées à l’antiméridien et couvrent les
pôles si nécessaire. Les cases aux limites des bandes restent partielles.
Cette étape ajoute la grille ; le chargement API des objets par zone reste
réservé à la vue plane.

## Chargement des détails sur le globe

Les mondes privés demandent désormais les objets selon la zone regardée et le
niveau de détail en 3D aussi. Une vue traversant l’antiméridien charge ses
deux emprises et dédoublonne les objets. Les deux réponses doivent avoir la
même révision que le monde ouvert ; une réponse obsolète n’est pas appliquée.
Un changement de vue annule les requêtes en cours.
Le chargement initial reste intégral pour édition/Atlas. Les emprises sont
conservatrices autour de la vue : certains objets hors écran sont encore
chargés. Limite actuelle de 2 000 objets par emprise (jusqu’à 4 000 avant
dédoublonnage au raccordement), sans pagination ni cache persistant.

## Ouverture légère des mondes

Ouvrir ou recharger un monde privé demande d’abord ses paramètres et ses
calques, sans liste d’objets. La carte charge ensuite les zones visibles.
Les points ainsi chargés restent sélectionnables. L’Atlas et les autres pages
de synthèse attendent la liste complète avant d’afficher leurs résultats.
La première modification charge également cette liste pour conserver le
fonctionnement de l’édition et de l’historique actuels. Les réponses d’édition
restent complètes ; leur allègement et la pagination de l’Atlas restent à faire.

## Atlas paginé

Après une ouverture légère, l’Atlas charge des pages de 50 objets au lieu du
monde entier. La recherche porte sur tous les noms du monde, sans distinction
de casse ou d’accents ; le filtre de géométrie est appliqué côté serveur.
Page suivante/précédente naviguent dans un ordre stable d’identifiants.
Une modification du monde invalide la pagination : actualiser la recherche.
Les recherches précédentes sont annulées lors d’une nouvelle saisie.
Localiser un point fonctionne même s’il n’avait pas encore été chargé sur la
carte. Si l’édition ou l’accueil a déjà chargé le monde complet, l’Atlas
utilise cette liste locale. L’édition et l’accueil restent à optimiser.

## Accueil et Guide sans chargement intégral

L’Accueil affiche le nombre total d’objets de la révision ouverte, fourni par le serveur avec les métadonnées du monde. Il ne compte pas seulement les objets visibles à l’écran. L’Accueil et le Guide restent accessibles sans télécharger toutes les géométries. Si le serveur ne fournit pas encore ce compteur, un tiret indique une valeur inconnue. Les opérations d’édition continuent à charger le monde complet.

## Modification légère des lieux

Modifier ou supprimer un lieu, puis annuler ou rétablir cette action, ne nécessite plus de charger tous les objets du monde. Le serveur renvoie seulement l’objet concerné (aucun après suppression), avec les métadonnées, le compteur et la révision issus de la même transaction. Les droits et verrous de calque restent contrôlés. Une révision périmée exige un rechargement.
Les changements de calques utilisent encore le chargement complet.

## Création sans chargement intégral

L’ajout d’un lieu et l’enregistrement d’un tracé utilisent maintenant une réponse limitée à l’objet créé. Le compteur et la révision sont mis à jour, et Annuler/Rétablir conserve ce fonctionnement léger. Seules les opérations sur les calques exigent encore le chargement complet dans ces parcours d’édition.

## Sélection des tracés

En vue plane, cliquez près d’une route ou d’une rivière visible pour ouvrir sa fiche. Les tracés coupés à l’antiméridien se sélectionnent aux deux bords de la carte. Dans l’Atlas, le bouton Localiser centre la carte sur le début d’un tracé et ouvre sa fiche. La sélection directe des tracés est également disponible sur le globe.

Sur le globe, cliquez également près d’une route ou rivière pour ouvrir sa fiche. Un tracé masqué par la planète ou par son calque ne peut pas être sélectionné ; la tolérance de clic s’adapte au zoom.

## Modifier un tracé

Sélectionnez une route ou une rivière puis choisissez « Modifier le tracé ». Modifiez le nom et les coordonnées, une paire longitude, latitude par ligne, puis enregistrez. Le tracé complet est chargé avant l’édition pour conserver les sommets qui ne sont pas visibles à l’échelle courante. Les boutons Annuler et Rétablir permettent de revenir sur la modification. Sur le plan et le globe, vous pouvez aussi faire glisser les points dorés. Les changements restent un brouillon jusqu’à « Enregistrer le tracé modifié ».

## Supprimer un tracé

Sélectionnez une route ou une rivière dans votre monde, puis choisissez « Supprimer le tracé » et confirmez. Le bouton Annuler peut restaurer le tracé complet pendant la session. Un calque verrouillé ou un accès en lecture seule empêche la suppression.

## Dessiner un territoire

Dans un monde personnel, ouvrez **Territoires** sur le plan ou le globe, choisissez un
nom, une couleur et un calque déverrouillé, puis cliquez au moins trois fois sur
la carte et enregistrez. Le dernier sommet peut être retiré ; Échap ou
« Abandonner le territoire » annule le dessin en cours. La carte et le globe affichent la
surface colorée et les éventuels trous. Le territoire peut être
localisé dans l’Atlas, sélectionné, supprimé après confirmation et restauré
avec l’historique de session. Les lecteurs ne peuvent pas le modifier.

Le dessin initial accepte un contour simple, sans traversée de
l’antiméridien ou des pôles, avec 2 000 sommets au maximum. Le serveur refuse
les contours croisés ou de surface nulle. Les trous sont ajoutés et modifiés
par coordonnées ou dessin dans la fiche du territoire. Le remplissage de
polygones très complexes peut être limité ; leur contour reste visible.

### Modifier un territoire

Sélectionnez le territoire puis choisissez **Modifier le territoire**. Le nom,
la couleur et les sommets sont modifiables. Saisissez un sommet par ligne sous
la forme longitude, latitude : le contour se ferme automatiquement. Sur le plan et le
globe, les points dorés se déplacent à la souris. La forme enregistrée reste
inchangée jusqu’à validation ; le changement de vue conserve le brouillon en
cours. Le serveur contrôle à nouveau les droits, le calque, la révision et la
validité du contour. Un refus conserve le brouillon pour le corriger.
Annuler/Rétablir retrouve l’ancienne ou la nouvelle version pendant la session.

Pour ajouter un trou, cliquez sur **Dessiner un trou**, placez au
moins trois sommets puis choisissez **Terminer le trou**. Il reste provisoire
jusqu’à l’enregistrement du territoire. Vous pouvez aussi renseigner le contour
dans **Trous du territoire**, avec un sommet par ligne. Séparez plusieurs trous par une ligne vide. Ils doivent se
trouver à l’intérieur du contour extérieur, sans chevauchement ni croisement.
La limite de 2 000 sommets s’applique à tous les contours réunis. Sur le plan et
le globe, choisissez **Contour à déplacer** pour déplacer les sommets du
contour extérieur ou d’un trou. Le serveur valide la géométrie complète.

### Après un conflit de révision

Si un autre éditeur enregistre avant vous, choisissez **Recharger le monde**.
Les sommets d’un nouveau tracé ou territoire restent disponibles si vous avez
toujours le droit d’écrire. Vérifiez le calque avant de réessayer.
Pour un objet existant, reprenez vos modifications sur sa dernière version.

## Partager un monde privé

Le propriétaire ouvre **Mon espace**, puis **Gérer les accès** à côté de son
monde. Il renseigne l’adresse email d’une personne déjà inscrite sur la même
instance et choisit **Lecture seule** ou **Éditeur**. Il peut modifier ce rôle
ou retirer l’accès après confirmation. Le monde apparaît dans l’espace du membre.
Le propriétaire conserve son accès et reste seul habilité à gérer les membres.
Les permissions sont vérifiées côté serveur à chaque opération ; le retrait
empêche les prochains accès, sans effacer les données déjà consultées ou copiées.

Ce partage ne crée pas de compte et n’envoie pas d’email. L’administrateur doit
d’abord inviter la personne sur l’instance, puis le propriétaire peut partager
son monde. Pour un accès par Internet, l’instance doit encore être installée sur
un serveur accessible et disposer d’un domaine et d’HTTPS.

## Publier une copie de carte

Dans le monde ouvert, le propriétaire choisit **Publier cette carte**, les
calques et la visibilité. **Lien non répertorié** permet la consultation à
quiconque possède le lien ; **Public et répertorié** ajoute aussi la carte à
la liste publique de l’instance via son API. Le lien fourni s’ouvre dans le Viewer et peut
être utilisé comme source d’une iframe. Le bouton de retrait désactive les
prochains accès au lien.

La publication est une copie de la révision indiquée : modifier ensuite le
brouillon ne modifie pas cette copie. Pour actualiser la carte consultable,
publiez de nouveau. La copie contient uniquement les calques choisis, les
noms, formes, styles et périodes de leurs objets. Les propriétés des objets ne
sont pas publiées ; les assets et catégories de worldbuilding ne sont pas encore
pris en charge. Les rôles privés et les autres calques ne sont pas exposés.
Les visiteurs peuvent conserver une copie des données qu’ils ont consultées.
Un lien local en `localhost` n’est accessible que depuis cet ordinateur : pour
le partager sur Internet, il faut héberger l’instance sur un serveur accessible.

Exemple de code pour intégrer le lien fourni à une page web :

```html
<iframe src="LIEN_DE_CONSULTATION" title="Carte AlarMap" width="100%" height="600"></iframe>
```

### Découvrir les cartes publiques

Le lien **Cartes publiques** de la navigation ouvre le catalogue de l’instance.
Il affiche les cartes que leurs auteurs ont rendues publiques, avec leur
révision publiée. Les cartes non répertoriées n’y apparaissent pas et restent
accessibles uniquement par leur lien. Le catalogue affiche actuellement les
100 publications les plus récentes ; la pagination reste à développer.

## Ajouter une annotation textuelle

Dans un monde personnel, choisissez **Texte** dans **Type de repère**, saisissez
jusqu’à 80 caractères, choisissez une couleur et un calque, puis indiquez les
coordonnées ou utilisez **Placer sur la carte**. Enregistrez pour créer le texte.
Il reste lisible à taille d’écran constante sur la carte et sur le globe ; sur
le globe, il disparaît derrière la planète. Sélectionnez son texte pour modifier
son contenu, sa couleur ou ses coordonnées. La suppression et Annuler/Rétablir
fonctionnent pendant la session. Les polices et tailles personnalisables restent
à développer.

## Exporter les données JSON

Dans la carte, ouvrez **Exporter les données**, puis **Télécharger le JSON**.
Pour un monde privé, le fichier contient tous les calques et objets autorisés,
y compris ceux qui sont masqués ou hors de la zone affichée, ainsi que leurs
propriétés. Conservez-le comme un document privé. Si le monde a changé depuis
son ouverture, rechargez-le avant de réessayer. Dans le Viewer, seul le contenu
de la copie publiée est exporté.

Le document est identifié par le format `alarmap-world` et une version de
format. Il ne contient pas les fichiers d’assets et ne remplace donc pas une
sauvegarde complète de l’instance et de ses volumes.

### Importer un monde JSON

Dans **Mon espace**, ouvrez **Importer un monde JSON**, indiquez un nom et
choisissez un fichier `alarmap-world` version 1. L’import crée un nouveau
monde privé en brouillon et ne modifie pas le monde source. Les identifiants
sont renouvelés, et les références exactes à ces identifiants dans les
propriétés sont mises à jour. Les références extérieures restent inchangées.

Limites actuelles : 8 Mio, 100 calques, 2 000 objets et 100 000 coordonnées.
Un avertissement après l’export signale si le fichier dépasse ces limites,
sans empêcher son téléchargement.
Les géométries invalides ou les champs non pris en charge sont refusés sans
création partielle. Le format v2 importe les images référencées par les repères. Les polygones
traversant les pôles ou l’antiméridien ne sont pas encore affichés en 2D.


## Images privées d’un monde

Dans un monde personnel, ouvrez **Images du monde**. Un propriétaire ou un
éditeur peut donner un nom à un fichier PNG, l’importer, l’afficher, puis le
supprimer après confirmation. Les lecteurs autorisés peuvent voir la liste et
les aperçus, mais ne peuvent pas les modifier. La bibliothèque est propre au
monde ; changer de monde retire l’aperçu précédent et vide le formulaire d’import.

Les fichiers JPEG et WebP sont convertis en PNG. Chaque monde peut contenir
100 images de 4 Mio chacune, limitées à 8 192 pixels par dimension et
25 millions de pixels. Le serveur vérifie la structure et les sommes de contrôle.
Conservez la base et les volumes de stockage ensemble dans les sauvegardes.

Pour placer un repère, choisissez « Repère illustré » dans Type de repère,
sélectionnez une image du monde, puis renseignez le nom et les coordonnées.
Les membres autorisés le voient sur la carte et sur le globe. Supprimez les
repères associés avant de supprimer une image. L’export JSON v2 inclut les
images des repères. Au-delà de 64 images visibles différentes, le moteur
affiche des repères simples pour les autres images.

## Publication par calques et catégories

Le propriétaire choisit les calques et les catégories à partager. Les lieux,
textes, routes et autres tracés, rivières et territoires sont sélectionnés
par défaut. Les repères illustrés demandent une sélection explicite.
Les images correspondantes sont copiées en pleine résolution dans le document
publié, avec un nouvel identifiant et sans le nom du fichier. Le Viewer lit
ce document sans accès à la bibliothèque privée. La limite est de 64 images
différentes et 8 Mio de PNG au total. Le JSON publié est limité à 16 Mio,
encodage des images compris. Si une limite est dépassée, la version précédente
reste disponible.

Une modification du brouillon ou la suppression d’une image privée ne change
pas la copie publiée. Pour retirer l’accès à une image, republiez sans elle
ou retirez la publication. Les destinataires peuvent avoir conservé une copie.

## Adresses des mondes et des fiches

Chaque monde possède une adresse stable composée de segments opaques de
50 caractères, par exemple `/[propriétaire]/monde/[monde]`. Sélectionner
un objet ajoute son type et son propre identifiant ; la fiche reste sur la
carte. Copiez l’adresse du navigateur pour retrouver ou partager cette fiche.
Quand une fiche est ouverte, les outils du panneau sont repliés ; utilisez
« Afficher les outils de la carte » pour les retrouver. L’historique reste
disponible. Si une modification de tracé ou de territoire est en cours,
enregistrez-la ou annulez-la avant de changer de page avec le navigateur.

Les liens privés demandent toujours une connexion et une autorisation sur le
monde. Une carte publiée utilise le préfixe `/viewer/` et ne donne accès qu’à
sa révision publiée. Les noms ne sont pas inclus dans les segments opaques ;
ce sont des identifiants aléatoires, et non des mots de passe.

Les anciennes adresses de cartes publiées restent acceptées. Si un objet est
supprimé, son lien devient indisponible et redevient utilisable si l’objet est
restauré par l’historique. Les identifiants sont conservés dans PostgreSQL :
inclure la base dans les sauvegardes de l’instance.

## Changer l’ordre des calques

Dans un monde personnel, un propriétaire ou éditeur utilise **Monter** et
**Descendre** dans la liste des calques. Le dernier calque est dessiné au-dessus
des précédents, sur la carte et sur le globe. Les lecteurs ne peuvent pas changer
cet ordre. La modification est sauvegardée avec contrôle de la révision et
réinitialise l’historique de session, comme les autres opérations de calque.
La carte publiée conserve son ordre jusqu’à une nouvelle publication.

## Déplacer un objet entre calques

Dans la fiche d’un objet privé, choisir son nouveau calque puis cliquer sur
**Déplacer vers ce calque**. Les propriétaires et éditeurs peuvent utiliser
cette commande lorsque les calques de départ et d’arrivée sont déverrouillés.
La géométrie, les propriétés et l’identité de l’objet sont conservées.
Annuler ou rétablir le déplacement reste possible pendant la session, tant que
les droits et les verrous l’autorisent ; les modifications ne changent pas une
copie publiée avant une nouvelle publication.
