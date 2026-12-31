# Mesure de la sélection de territoires en 2D

Lancer `npm run bench:territories` après installation des dépendances.
Le script utilise le véritable index de sélection du plan, sans navigateur.
Il génère une grille de rectangles disjoints et vérifie les identifiants
retournés pour 5 000 points intérieurs et 5 000 points extérieurs par taille.
Une erreur de sélection interrompt la mesure.

## Premier essai sur Linux x64

Node 24.22.3, Intel Xeon Platinum 8370C à 2,80 GHz, environnement cloud
partagé avec un quota de quatre processeurs. Autres tâches en parallèle.

| Rectangles | Génération et indexation | Variation du tas JS | 10 000 recherches |
| ---: | ---: | ---: | ---: |
| 1 000 | 8,15 ms | 0,86 Mio | 1,61 ms |
| 10 000 | 131,99 ms | 7,21 Mio | 5,71 ms |
| 100 000 | 610,59 ms | 70,57 Mio | 29,32 ms |

La construction est chronométrée une fois après un échauffement sur 500 objets.
La mémoire est estimée par différence après ramasse-miettes, avant la création
des requêtes. Les recherches sont la médiane de sept passages sur les mêmes points.

Comparer plusieurs exécutions sur la même machine avant de conclure à un gain.
Ces chiffres excluent les échanges réseau, le dessin, le GPU et la 3D.
Des territoires complexes ou superposés peuvent augmenter le coût de sélection.
