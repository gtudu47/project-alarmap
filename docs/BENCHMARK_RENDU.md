# Mesure du rendu interactif

Depuis la racine du dépôt, exécuter `npm run build` puis `npm run preview`.
Dans un second terminal, avec Chromium installé par Playwright, lancer

```sh
node --import tsx scripts/checks/bench-render.mjs
```

Pour utiliser le Chromium système sous Linux, préfixer cette commande par
`CHROMIUM_PATH=/usr/bin/chromium`. La variable `E2E_BASE_URL` permet de changer
l’origine du serveur local. Par défaut, le port utilisé est 8080.
Ce script indépendant des tests automatiques produit une ligne JSON pour
l’environnement et une par vue. Pour comparer deux versions, employer le même
navigateur, réserver la machine, répéter trois fois et comparer les médianes.

## Protocole

Playwright ouvre le Viewer avec une fenêtre de 1 280 × 800 pixels, densité 1.
Il intercepte la lecture du monde public pour fournir 1 000 territoires
rectangulaires sur un seul calque, répartis en 40 colonnes et 25 rangées.
Le rendu conserve ses mécanismes de filtrage et de masquage de la face cachée.
La mesure exclut le téléchargement, la base de données et le chargement initial.

Pour chaque vue, le script anime le curseur de zoom de sa valeur initiale
jusqu’à quatre points au-dessus puis revient au départ suivant une sinusoïde.
Un cycle de 30 pas chauffe le rendu. Les deux cycles suivants fournissent
60 intervalles entre rappels de `requestAnimationFrame`.

- `drawn` compte les intervalles pendant lesquels WebGL a reçu des commandes
  de dessin. `fps` divise ce nombre par la durée totale en secondes.
- `p95Ms` donne le 95e centile des 60 intervalles en millisecondes.
  La file de commandes GPU et la présentation physique restent asynchrones.
  La mesure inclut le coût de l’instrumentation et de la mise à jour Angular.
- `buffers` et `textures` comptent les ressources créées sans suppression
  explicite dans le contexte du canevas actif. `bufferBytes` additionne les
  dernières tailles demandées par `bufferData` pour ces tampons, en suivant
  les liaisons WebGL par cible. Les changements implicites liés aux VAO
  peuvent affecter cette estimation.
- `partialMiB` additionne ces octets et le coût théorique d’une surface RGBA8
  de la taille du canevas (`rgbaBytes`), puis divise par 1 048 576.
  WebGL ne fournit pas la mémoire GPU résidente. Les données des textures,
  le tampon de profondeur, l’anticrénelage, les autres surfaces et les coûts
  internes du pilote restent exclus. SwiftShader utilise la mémoire système.

## Essai sur la version compilée du moteur

Chromium 156.0.8078.79, ANGLE SwiftShader, Xeon Platinum 8370C,
quota de quatre processeurs, canevas de 980 × 724 pixels. Une seule passe,
après les tests navigateur. Ces mesures renseignent sur la
charge du rendu logiciel de cette instance. Elles ne prédisent pas les
performances d’une carte graphique matérielle.

| Vue | Intervalles dessinés | Images/s | p95 (ms) | Tampons | Textures | Estimation partielle (Mio) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Carte plane | 60/60 | 6,27 | 216,7 | 2 | 2 | 3,21 |
| Globe 3D | 60/60 | 6,82 | 250,0 | 2 005 | 4 | 5,64 |
