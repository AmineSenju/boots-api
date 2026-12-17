# Authentification de l'API

L'API utilise Users & Permissions de Strapi en mode access token + refresh token.

- Access token : 15 minutes, envoyé dans `Authorization: Bearer <jwt>`.
- Refresh token : expire après 14 jours d'inactivité et au plus tard après 30 jours.
- Les nouveaux comptes reçoivent le rôle `Authenticated`.

## Accès sans compte

Un visiteur peut lire les types d'activité, tags, itinéraires publics, waypoints, associations de tags et commentaires associés aux itinéraires publics. Les filtres côté serveur empêchent l'accès aux itinéraires privés, même si le client forge sa requête.

La construction d'un itinéraire avant sauvegarde reste dans l'état local de l'application cliente. La sauvegarde par `POST /api/itineraries` exige une connexion.

## Inscription et connexion

Remplacer `API_URL` par l'adresse utilisée, par exemple `http://25.8.96.119:1337` avec Hamachi.

```http
POST API_URL/api/auth/local/register
Content-Type: application/json

{
  "username": "alice",
  "email": "alice@example.com",
  "password": "mot-de-passe-solide"
}
```

```http
POST API_URL/api/auth/local
Content-Type: application/json

{
  "identifier": "alice@example.com",
  "password": "mot-de-passe-solide"
}
```

La réponse contient `jwt`, `refreshToken` et `user`. Le refresh token doit être conservé dans le stockage sécurisé de l'application cliente.

## Requête authentifiée

```http
POST API_URL/api/itineraries
Authorization: Bearer ACCESS_TOKEN
Content-Type: application/json

{
  "data": {
    "title": "Mon itinéraire",
    "activity_type": "DOCUMENT_ID_DU_TYPE",
    "is_public": false
  }
}
```

Le serveur ignore toute propriété `user` reçue et associe automatiquement l'entrée au propriétaire du token.

## Renouvellement et déconnexion

```http
POST API_URL/api/auth/refresh
Content-Type: application/json

{
  "refreshToken": "REFRESH_TOKEN"
}
```

Chaque renouvellement retourne un nouveau `jwt` et un nouveau `refreshToken`. Il faut remplacer les anciens.

```http
POST API_URL/api/auth/logout
Authorization: Bearer ACCESS_TOKEN
Content-Type: application/json

{
  "refreshToken": "REFRESH_TOKEN"
}
```

## Autorisations

| Ressource | Visiteur | Utilisateur connecté |
| --- | --- | --- |
| Types d'activité et tags | Lecture | Lecture |
| Itinéraires | Lecture des publics | Lecture des publics et des siens, création et modification des siens |
| Waypoints et associations de tags | Lecture si itinéraire accessible | Modification uniquement sur ses itinéraires |
| Commentaires | Lecture si itinéraire accessible | Création ; modification et suppression de ses commentaires |
| Favoris | Aucun accès | Lecture, création et suppression de ses favoris |

Les permissions sont synchronisées au démarrage dans `src/index.js`. Les contrôleurs appliquent en plus les règles de propriété : une permission Strapi seule ne permet pas de modifier les données d'un autre utilisateur.
