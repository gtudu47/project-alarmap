# Installation par release et mises à jour

Ce parcours est expérimental. La branche de développement ne fournit pas
encore de release stable 0.1. Pour tester le dépôt, utiliser les scripts
[depuis les sources](../installer/README.md). Ne jamais diriger le gestionnaire
vers une installation existante créée par ces scripts.

## Préparer une release

Le workflow manuel `release.yml` exige la branche `main` du dépôt officiel
et une version stable `0.1.x` dans `version.json`. Il vérifie le projet, teste la
restauration, pousse les images Linux amd64 dans GHCR et produit l’artefact
`alarmap-manifest`. Vérifier les droits de lecture des images et le résultat
de la CI du commit. Après validation, joindre le fichier décompressé
`alarmap-manifest.json` à la release GitHub du tag `v0.1.x` ciblant `main`.
La publication reste manuelle. Le gestionnaire vérifie l’empreinte fournie par
GitHub et épingle chaque image par digest. La confiance repose sur le dépôt
et GitHub, sans signature indépendante.

## Utilisation

Depuis une copie du dépôt correspondant à la release, avec Node 24, Docker
Linux et Compose v2 récents, choisir un dossier neuf hors du dépôt. Le port
local 8080 doit être libre. Les commandes sont communes à Windows et Linux.

```sh
node updater/manage.mjs install ../alarmap-instance
node updater/manage.mjs backup ../alarmap-instance
node updater/manage.mjs update ../alarmap-instance
node updater/manage.mjs start ../alarmap-instance
```

Conserver cette copie du gestionnaire. Un changement du gabarit Compose,
du proxy ou de la configuration type impose une révision manuelle. Ne pas
définir dans le shell de variables qui remplaceraient les valeurs du fichier
`.env` de l’installation. Restreindre l’accès au dossier et aux sauvegardes
qui contiennent des secrets. Prévoir de la place pour les deux volumes
actifs, leurs archives et une seconde paire de volumes.

### Planification facultative

Avant de créer ou remplacer une tâche, les deux scripts vérifient le dossier
avec `node updater/manage.mjs check DOSSIER`. Cette commande contrôle l’état
local, le manifeste, les fichiers Compose et proxy et le canal, sans accès à
Docker ni à GitHub. Elle indique si les mises à jour sont activées. En cas
d’erreur, la tâche existante reste inchangée.

Le mode `auto` respecte `AUTO_UPDATE=true` et le canal `main`.
Le planificateur doit pouvoir lancer Node et Docker sous le compte courant.
Une seule installation est gérée par compte. Une session utilisateur active
peut être nécessaire.

- Linux avec systemd utilisateur, toutes les six heures à partir de minuit.
  `bash updater/schedule/systemd.sh install ../alarmap-instance`
- Windows, tâche « AlarMap Auto Update » toutes les six heures.
  `./updater/schedule/windows.ps1 install ../alarmap-instance`

Pour retirer la tâche, remplacer `install ../alarmap-instance` par `remove`.

## Fonctionnement et reprise

Le gestionnaire verrouille le dossier et télécharge les images avant la coupure.
Il arrête la pile et archive PostgreSQL et MinIO à froid avec la configuration,
le proxy et l’état courant. Il restaure ces archives sur des volumes neufs,
applique les migrations et attend les contrôles de santé internes avant
de remplacer atomiquement `current.json` et d’ouvrir le proxy.

Si une migration ou le démarrage interne échoue, il tente de relancer les
anciens volumes avec les anciennes images. Si le proxy échoue après bascule,
réparer puis lancer `start` sur la génération courante pour préserver les
écritures éventuelles. Après interruption brutale, vérifier les conteneurs
et le fichier `current.json` avant de retirer un verrou `.update-lock` orphelin.
En cas de première installation interrompue sans état courant, examiner le
dossier et les volumes conservés, puis réessayer dans un dossier neuf.

Seules les archives réussies tournent selon `BACKUP_RETENTION` (5 par défaut).
Les volumes précédents et les incidents sont conservés pour inspection.
Surveiller leur occupation disque. Copier les sauvegardes sur un support
distinct. Une archive physique PostgreSQL exige un serveur compatible.

## Vérification

`node --test updater/manage.test.mjs` simule les incidents, vérifie les
empreintes et le manifeste. Avec `ALARMAP_TEST_COMPOSE=1`, Compose analyse
aussi le gabarit généré. `node updater/restore-smoke.mjs` teste une restauration
sur des volumes temporaires avec PostGIS et un fichier binaire. Le test
de bout en bout avec deux releases et MinIO reste à réaliser.
