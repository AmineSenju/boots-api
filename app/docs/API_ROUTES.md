# API Strapi — contrat frontend

Le contrat Explorer (seed, champs de carte, sélection légère, pagination, auteur, favoris, via et cascade) et la recette curl sont dans [EXPLORER_API.md](./EXPLORER_API.md).

## Connexion

Base URL actuelle via Tailscale.

```text
https://pc-gaming-amine.tail3853d5.ts.net
```

Le contrat de routage actuel utilise un profil terrestre unique : voir [TERRESTRIAL_ROUTING.md](./TERRESTRIAL_ROUTING.md). Les activités sont facultatives et les nouveaux tracés incluent difficulty et hiking_grade.

Toutes les routes métier commencent par `/api`. Une requête privée doit envoyer :

```http
Authorization: Bearer ACCESS_TOKEN
Content-Type: application/json
```

Les paramètres `:id` des routes correspondent au `documentId` Strapi, par exemple `abc123xyz`, et non à l'identifiant SQL numérique `id`.

Les créations et modifications de ressources utilisent une enveloppe `data` (sauf auth et `/routing`) :

```json
{
  "data": {
    "title": "Exemple"
  }
}
```

## Authentification

| Méthode | Route | Accès | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/local/register` | Public | Créer un compte |
| `POST` | `/api/auth/local` | Public | Se connecter |
| `GET` | `/api/connect/google` | Public | Démarrer la connexion Google |
| `GET` | `/api/connect/google/callback` | Public | Recevoir le retour de Google |
| `GET` | `/api/auth/google/callback` | Public avec code Boots | Créer une session Strapi |
| `POST` | `/api/auth/refresh` | Public avec refresh token | Renouveler les deux tokens |
| `POST` | `/api/auth/logout` | JWT | Révoquer la session |
| `GET` | `/api/users/me` | JWT | Récupérer l'utilisateur courant |
| `POST` | `/api/auth/change-password` | JWT | Modifier le mot de passe |
| `POST` | `/api/auth/forgot-password` | Public | Demander une réinitialisation |
| `POST` | `/api/auth/reset-password` | Public | Appliquer la réinitialisation |

### Inscription

```http
POST /api/auth/local/register

{
  "username": "alice",
  "email": "alice@example.com",
  "password": "mot-de-passe-solide"
}
```

### Connexion

```http
POST /api/auth/local

{
  "identifier": "alice@example.com",
  "password": "mot-de-passe-solide"
}
```

L'inscription et la connexion retournent :

```json
{
  "jwt": "ACCESS_TOKEN",
  "refreshToken": "REFRESH_TOKEN",
  "user": {
    "id": 1,
    "documentId": "...",
    "username": "alice",
    "email": "alice@example.com"
  }
}
```

L'access token dure 15 minutes. Le refresh token expire après 14 jours d'inactivité et au plus tard après 30 jours.

### Connexion Google

Dans Google Auth Platform, configurez une audience **Externe** en mode **Test**, ajoutez les deux comptes Gmail dans les utilisateurs de test et configurez les portées `openid`, `email`, `profile`. Créez un client **Application Web** et enregistrez cette URI de redirection exacte dans **URI de redirection autorisés**.

```text
https://pc-gaming-amine.tail3853d5.ts.net/api/connect/google/callback
```

Renseignez les valeurs suivantes dans `app/.env` sur le serveur, puis redémarrez Strapi. L’extension active le parcours Google à partir de ces variables. Elle gère elle-même les routes du plugin pour Google.

```dotenv
PUBLIC_URL=https://pc-gaming-amine.tail3853d5.ts.net
GOOGLE_CLIENT_ID=<ID du client>
GOOGLE_CLIENT_SECRET=<secret du client>
FRONT_REDIRECT_URLS=http://localhost:5173/connexion/google,https://desktop-n4v7f1j.tail3853d5.ts.net/connexion/google
```

1. Depuis Vue, faites naviguer le navigateur vers `GET /api/connect/google?redirect=<URL encodée>` sur l’origine de l’API. Le serveur répond `302` vers Google. Une valeur absente ou différente des URL exactes de la liste sélectionne la première URL.
2. Google revient sur `GET /api/connect/google/callback`. Strapi vérifie l’état OAuth dans le navigateur et échange le code Google côté serveur. Le navigateur revient sur la route Vue avec `?access_token=…` ou `?error=…`. Le paramètre `access_token` contient un code Boots à usage unique de 60 secondes. Le jeton Google reste côté serveur. Les erreurs de retour sont `access_denied`, `invalid_state` et `google_failed`.
3. Sur `/connexion/google`, lisez le code, retirez-le de l’URL du navigateur (par exemple avec `history.replaceState`) et envoyez immédiatement `GET /api/auth/google/callback?access_token=<code encodé>` à l’API. La réponse `200` contient les mêmes champs `jwt`, `refreshToken` et `user` que la connexion locale. Les requêtes OAuth en cours expirent lors d’un redémarrage du serveur.
4. Un code absent, invalide, expiré ou déjà utilisé renvoie `400` avec l’enveloppe d’erreur Strapi `{ data: null, error: { status, name, message } }`. Une configuration Google incomplète renvoie `400` avec `This provider is disabled`. Un compte bloqué renvoie `403`.

À la première connexion, le compte Google reçoit le rôle Authenticated, un nom dérivé de son adresse et un identifiant Google privé (`sub`). Pour rattacher automatiquement un compte local, il doit être confirmé dans Strapi et Google doit vérifier une adresse Gmail ou Google Workspace identique. Le rattachement enregistre le `sub` sur le compte local en conservant son `documentId`, son mot de passe et ses itinéraires. Vérifiez la propriété des comptes locaux existants avant d’activer Google sur une base où la confirmation d’adresse était désactivée à l’inscription. Pour un compte créé via Google, `POST /api/auth/local` renvoie `400` avec « Ce compte utilise la connexion Google. »

#### Recette Google

1. Ouvrez `/api/connect/google?redirect=http%3A%2F%2Flocalhost%3A5173%2Fconnexion%2Fgoogle` sur l’API. Vérifiez le `302` vers `accounts.google.com`.
2. Acceptez le consentement avec un Gmail de test. Vérifiez le retour sur `http://localhost:5173/connexion/google?access_token=…`.
3. Échangez ce code via `GET /api/auth/google/callback` et vérifiez le `200` et les trois champs. Rejouez le code et vérifiez le `400`.
4. Appelez `POST /api/auth/refresh` avec le `refreshToken` reçu et vérifiez les nouveaux jetons.
5. Appelez `GET /api/itineraries/mine` avec le nouveau JWT et vérifiez le `200`.
6. Répétez avec le Gmail d’un compte local confirmé et vérifiez que le `documentId` est identique et que ses itinéraires restent accessibles.
7. Essayez `redirect=https%3A%2F%2Fexemple.com` et vérifiez le retour sur la première URL de la liste.
8. Refusez le consentement Google et vérifiez le retour avec `?error=access_denied`. Répétez le test avec le front Tailscale.

### Renouvellement

```http
POST /api/auth/refresh

{
  "refreshToken": "REFRESH_TOKEN_ACTUEL"
}
```

La réponse contient un nouveau `jwt` et un nouveau `refreshToken`. Le frontend doit remplacer les deux anciennes valeurs.

## Routes métier

`Public` signifie utilisable sans token. `JWT` signifie qu'un utilisateur connecté est obligatoire.

| Ressource | Méthode | Route | Accès | Règle |
| --- | --- | --- | --- | --- |
| Types d'activité | `GET` | `/api/activity-types` | Public | Liste |
| Types d'activité | `GET` | `/api/activity-types/:id` | Public | Détail |
| Tags | `GET` | `/api/tags` | Public | Liste |
| Tags | `GET` | `/api/tags/:id` | Public | Détail |
| Itinéraires | `GET` | `/api/itineraries` | Public/JWT | Publics ; avec JWT, publics + personnels |
| Itinéraires | `GET` | `/api/itineraries/:id` | Public/JWT | Public ou propriétaire ; sinon `404` |
| Itinéraires | `GET` | `/api/itineraries/mine` | JWT | Uniquement ceux du propriétaire du token |
| Itinéraires | `POST` | `/api/itineraries` | JWT | Le propriétaire vient du JWT |
| Itinéraires | `PUT` | `/api/itineraries/:id` | JWT propriétaire | Modification |
| Itinéraires | `DELETE` | `/api/itineraries/:id` | JWT propriétaire | Suppression |
| Waypoints | `GET` | `/api/waypoints` | Public/JWT | Filtrés selon l'accès à l'itinéraire |
| Waypoints | `GET` | `/api/waypoints/:id` | Public/JWT | Filtré selon l'accès à l'itinéraire |
| Waypoints | `POST` | `/api/waypoints` | JWT propriétaire de l'itinéraire | Création |
| Waypoints | `PUT` | `/api/waypoints/:id` | JWT propriétaire de l'itinéraire | Modification |
| Waypoints | `DELETE` | `/api/waypoints/:id` | JWT propriétaire de l'itinéraire | Suppression |
| Commentaires | `GET` | `/api/comments` | Public/JWT | Filtrés selon l'accès à l'itinéraire |
| Commentaires | `GET` | `/api/comments/:id` | Public/JWT | Détail |
| Commentaires | `POST` | `/api/comments` | JWT | Auteur déduit du JWT |
| Commentaires | `PUT` | `/api/comments/:id` | JWT auteur | Modification du contenu |
| Commentaires | `DELETE` | `/api/comments/:id` | JWT auteur | Suppression |
| Favoris | `GET` | `/api/favorites` | JWT | Uniquement les favoris du compte |
| Favoris | `GET` | `/api/favorites/:id` | JWT propriétaire | Détail |
| Favoris | `POST` | `/api/favorites` | JWT | Ajout d'un itinéraire accessible |
| Favoris | `DELETE` | `/api/favorites/:id` | JWT propriétaire | Retrait |
| Associations de tags | `GET` | `/api/itinerary-tags` | Public/JWT | Filtrées selon l'accès à l'itinéraire |
| Associations de tags | `GET` | `/api/itinerary-tags/:id` | Public/JWT | Détail |
| Associations de tags | `POST` | `/api/itinerary-tags` | JWT propriétaire de l'itinéraire | Associer un tag existant |
| Associations de tags | `DELETE` | `/api/itinerary-tags/:id` | JWT propriétaire de l'itinéraire | Retirer l'association |
| Routage | `POST` | `/api/routing` | Public | Calcul GraphHopper sans sauvegarde |

Les créations/modifications de types d'activité et de tags sont réservées à l'administration Strapi. `PUT /api/favorites/:id` et `PUT /api/itinerary-tags/:id` ne sont pas autorisés pour l'application cliente.

## Corps des requêtes

### Créer un itinéraire

```json
{
  "data": {
    "title": "Tour du lac",
    "description": "Boucle facile",
    "activity_type": "DOCUMENT_ID_ACTIVITY_TYPE",
    "distance_km": 12.5,
    "elevation_gain_m": 320,
    "elevation_loss_m": 320,
    "estimated_duration_min": 180,
    "route_geometry": {
      "type": "LineString",
      "coordinates": [[6.63, 46.51], [6.64, 46.52]]
    },
    "is_public": false
  }
}
```

Ne pas envoyer `user` : le backend utilise le propriétaire du JWT.

### Créer un waypoint

```json
{
  "data": {
    "itinerary": "DOCUMENT_ID_ITINERARY",
    "sequence_number": 0,
    "name": "Départ",
    "latitude": 46.51965351,
    "longitude": 6.63227341,
    "elevation_m": 420,
    "type": "start"
  }
}
```

### Ajouter un commentaire

Le champ de relation porte le nom `itineraire` dans cette ressource.

```json
{
  "data": {
    "content": "Très bel itinéraire !",
    "itineraire": "DOCUMENT_ID_ITINERARY"
  }
}
```

### Ajouter aux favoris

```json
{
  "data": {
    "itinerary": "DOCUMENT_ID_ITINERARY"
  }
}
```

### Associer un tag

```json
{
  "data": {
    "itinerary": "DOCUMENT_ID_ITINERARY",
    "tag": "DOCUMENT_ID_TAG"
  }
}
```

## Lecture, relations, filtres et pagination

Charger les relations :

```http
GET /api/itineraries?populate=*
```

Charger des relations choisies :

```http
GET /api/itineraries?populate[activity_type]=true&populate[waypoints]=true&populate[itinerary_tags][populate][tag]=true&populate[comments]=true
```

Filtrer et trier :

```http
GET /api/itineraries?filters[activity_type][documentId][$eq]=ACTIVITY_TYPE_ID&sort=createdAt:desc
```

Pagination :

```http
GET /api/itineraries?pagination[page]=1&pagination[pageSize]=20
```

La limite par défaut est 25 et la limite maximale 100.

Réponse de collection :

```json
{
  "data": [],
  "meta": {
    "pagination": {
      "page": 1,
      "pageSize": 25,
      "pageCount": 0,
      "total": 0
    }
  }
}
```

## Codes HTTP utiles

| Code | Signification |
| --- | --- |
| `200` | Lecture ou modification réussie |
| `201` | Création réussie |
| `204` | Suppression réussie |
| `400` | Corps ou paramètres invalides |
| `401` | Token absent, invalide ou expiré |
| `403` | Permission/authentification refusée |
| `404` | Ressource absente ou appartenant à un autre utilisateur |
| `502` | GraphHopper absent, indisponible ou réponse inexploitable |

Un itinéraire préparé par un visiteur doit rester dans le state/store local du frontend. Au clic sur « Sauvegarder », le frontend ouvre l'inscription/connexion puis envoie le brouillon à `POST /api/itineraries` avec le JWT.


## Utilisateur connecté et déconnexion

### GET /api/users/me

JWT requis. Réponse 200 sans enveloppe data, sans mot de passe ni tokens privés :

```json
{"id":1,"documentId":"user-example","username":"alice","email":"alice@example.com","provider":"local","confirmed":true,"blocked":false,"createdAt":"2026-10-29T09:00:00.000Z","updatedAt":"2026-10-29T09:00:00.000Z","publishedAt":"2026-10-29T09:00:00.000Z"}
```

### POST /api/auth/logout

JWT requis, corps sans enveloppe : {"refreshToken":"REFRESH_TOKEN"}. Réponse Strapi 5.55.1 :

```json
{"ok":true}
```

Le refresh token permet de cibler la session. Le client efface ses deux tokens après succès. Les détails sont vérifiés dans le contrôleur installé du plugin users-permissions.


## Contrat actuel : routage terrestre et analyse des passages

Voir [TERRESTRIAL_ROUTING.md](./TERRESTRIAL_ROUTING.md) pour calcul/sauvegarde et [ROUTE_SECTIONS.md](./ROUTE_SECTIONS.md) pour les avertissements, géométries rouges, statistiques et revêtements.

POST /api/routing renvoie toujours {data:{...}}. Les métriques historiques sont conservées ; les nouvelles propriétés sont également acceptées dans POST /api/itineraries. GET /api/routing/difficulties renvoie les trois niveaux et des métadonnées expliquant la distinction technique/physique ainsi que les seuils.

## Activités historiques et détail

GET /api/activity-types reste disponible pour les anciennes relations. Les quatre activités ne sont plus créées par le seed et ne filtrent plus le routage. Le frontend peut retirer leur sélection.

GET /api/itineraries/:id?populate=* conserve les relations et les champs historiques. Avec les permissions gérées par bootstrap, la relation user est retirée de la sortie ; author: {username} est ajouté aux itinéraires publics. Le frontend ne doit pas dépendre de ce champ. populate[activity_type]=true reste disponible pour les données historiques.

GET /api/itineraries/mine exige un JWT et renvoie 401 sans connexion. Les filtres clients sont combinés par ET avec le filtre de propriétaire, après sanitisation. La route est déclarée avant /itineraries/:id.

Types waypoint autorisés : start, via, end, poi ; step n’est pas accepté.

## Étapes intermédiaires

POST /api/routing accepte via: [[longitude,latitude], ...] (8 maximum). Un seul appel GraphHopper renvoie le tracé complet et ses analyses : aucune fusion côté client n’est nécessaire. Voir EXPLORER_API.md.
