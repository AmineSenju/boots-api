# Audit backend BOOTS

## État constaté

- Strapi `5.55.1` et Users & Permissions avec access/refresh tokens.
- Content Types : User, Itinerary, Activity Type, Waypoint, Comment, Favorite, Tag et Itinerary Tag.
- L'Itinerary contient déjà le propriétaire, le Type d'activité, le GeoJSON, la distance, la durée, les deux dénivelés et `is_public`.
- La création d'un itinéraire retire déjà le champ `user` fourni par le client et utilise `ctx.state.user.id`.
- Les mutations contrôlent déjà le propriétaire côté serveur.
- Waypoint représente `start`, `via`, `end`, `poi`.
- L'ancien routage Valhalla a été remplacé par GraphHopper dans l'unique route `/api/routing`.
- Aucune route de proxy de tuiles ou de frontend n'a été créée.

## Corrections de sécurité

- `GET /api/itineraries`, `/mine` et `/:documentId` exigent un JWT et filtrent par propriétaire.
- Une ressource d'un autre compte répond `404`, y compris pour PUT/DELETE, afin de ne pas divulguer son existence.
- Le client ne peut jamais choisir le propriétaire à la création ou à la modification.

## Base de données

`config/database.js` supportait déjà MySQL, mais le compose actif utilise PostgreSQL et le paquet `mysql2` manquait. `mysql2` est maintenant installé et `docker-compose.mysql.yaml` permet de démarrer la même application sur MySQL 8.4. Cette pile MySQL a été démarrée réellement et le scénario CRUD/authentification complet y passe.

La base PostgreSQL contient actuellement un utilisateur applicatif et un administrateur Strapi. Elle n'a pas été remplacée automatiquement : passer au compose MySQL sans transfert ferait disparaître ces comptes de la nouvelle base. Le volume PostgreSQL est conservé.

Procédure de démarrage MySQL après sauvegarde/transfert des comptes :

```powershell
docker compose down
docker compose -f docker-compose.mysql.yaml up -d
```

Variables à définir dans le `.env` racine :

```env
DATABASE_NAME=strapi
DATABASE_USERNAME=strapi
DATABASE_PASSWORD=mot-de-passe-fort
MYSQL_ROOT_PASSWORD=autre-mot-de-passe-fort
GRAPHHOPPER_URL=http://host.docker.internal:8989
GRAPHHOPPER_TIMEOUT_MS=10000
```

Le transfert PostgreSQL vers MySQL reste une opération de données distincte. Il doit être réalisé à partir d'un export contrôlé avant le basculement définitif.
