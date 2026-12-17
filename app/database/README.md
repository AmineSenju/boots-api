# Modèle des itinéraires

Les schémas se trouvent dans `src/api/*/content-types/*/schema.json` et sont synchronisés par Strapi au démarrage.

| Collection | Relations |
| --- | --- |
| `itinerary` | Un utilisateur, un type d'activité, plusieurs waypoints, favoris et associations de tags |
| `waypoint` | Un itinéraire |
| `activity-type` | Plusieurs itinéraires |
| `favorite` | Un utilisateur et un itinéraire |
| `tag` | Plusieurs associations d'itinéraires |
| `itinerary-tag` | Un itinéraire et un tag |

L'utilisateur natif de Users & Permissions est étendu dans `src/extensions/users-permissions/content-types/user/schema.json`. Ses champs d'authentification sont conservés, son e-mail est unique et les relations `itineraries` et `favorites` sont ajoutées.

Les clés étrangères du diagramme sont représentées par des champs relationnels (`user`, `itinerary`, `activity_type`, `tag`). Strapi gère leur stockage dans ses tables de liaison. `itinerary-tag` reste une collection explicite avec ses propres dates, comme sur le diagramme ; chaque itinéraire peut avoir plusieurs associations de tags.

Strapi génère `id`, `documentId`, `createdAt` et `updatedAt`, ainsi que ses champs internes. Draft & Publish est désactivé pour les six collections.

Les distances utilisent `DECIMAL(6,2)`, les latitudes `DECIMAL(10,8)` et les longitudes `DECIMAL(11,8)`. Les coordonnées sont bornées à ±90 et ±180. Les distances, dénivelés cumulés, durées et numéros de séquence sont positifs ou nuls ; l'altitude peut être négative. Le type de waypoint reste un texte libre de 50 caractères (`start`, `stop`, `poi`, etc.). Les nouveaux itinéraires sont privés par défaut.

Les routes REST standard sont disponibles sous `/api/itineraries`, `/api/waypoints`, `/api/activity-types`, `/api/favorites`, `/api/tags` et `/api/itinerary-tags`, sous réserve des permissions configurées dans Strapi. `is_public` stocke la visibilité souhaitée ; les règles d'accès métier doivent être définies avant d'ouvrir ces routes aux utilisateurs.

La collection `comment`, créée dans le Content-type Builder, possède deux relations `manyToOne` : `user` vers l'utilisateur et `itineraire` vers l'itinéraire. Leurs relations inverses `comments` sont en `oneToMany`. Le champ `itineraire` conserve le nom choisi dans l'éditeur. Draft & Publish reste activé sur cette collection.

Avec Docker, si les changements de fichiers ne déclenchent pas de rechargement automatique sous Windows, exécuter `docker compose restart strapi` depuis la racine du projet.
