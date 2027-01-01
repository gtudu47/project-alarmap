# Temps de réponse des tuiles dans l’API

Utiliser un environnement de test avec PostGIS et une instance Redis dédiée.
Après installation des dépendances, renseigner les paramètres PostgreSQL
`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` et `REDIS_URL`
dans l’environnement ou le fichier local `.env`, puis lancer `npm run bench:tiles`.

Le script ouvre une session PostgreSQL et crée uniquement des tables temporaires.
Il génère 10 000 villes sur une grille, avec des identifiants aléatoires.
Une emprise unique couvre tous les objets. La première page doit contenir 2 000
objets. Une lecture d’échauffement par mode précède les séries chronométrées.

Le script appelle directement la méthode de lecture des tuiles de l’API, onze fois
sans cache puis onze fois avec cache chaud, et compare chaque résultat à la page
de référence. Il compte les requêtes de calcul spatial. Avec Redis, chaque
lecture conserve la requête PostgreSQL de contrôle des droits et de la révision.
Les durées incluent la validation du modèle et excluent HTTP et le rendu.
Elles ne mesurent ni la navigation sur des régions différentes ni les performances
d’une base de production disposant de ses propres index et statistiques.

## Mesure sur la branche moteur

Environnement cloud Linux, Node 24, PostGIS 17-3.5 et Redis 7 sur la même
machine. Mesure après la suite navigateur sur le code de pagination de `40cada4`.

| Mode | Médiane des 11 lectures | Calculs spatiaux |
| --- | ---: | ---: |
| PostGIS seul | 155,00 ms | 11 |
| Redis chaud et contrôle PostgreSQL | 14,07 ms | 0 |

Ce résultat concerne une même région demandée plusieurs fois en moins de
30 secondes. Un déplacement vers une région absente du cache nécessite un
nouveau calcul PostGIS.
