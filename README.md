# Boots API

Backend de **Boots**, une application de découverte et de préparation d’itinéraires de randonnée. L’API repose sur **Strapi 5.55.1** et utilise **GraphHopper 11.1** pour calculer des parcours sur les routes et chemins de Suisse à partir des données OpenStreetMap.

## Fonctionnalités

- Authentification locale et connexion Google facultative, avec JWT et renouvellement de session.
- Création et gestion d’itinéraires publics ou privés, avec points de passage.
- Exploration des itinéraires, pagination, filtres, favoris, commentaires et tags.
- Calcul de parcours avec étapes intermédiaires, géométrie 3D, distance, durée et dénivelé.
- Analyse de la difficulté technique, des cotations de randonnée, des passages et des revêtements.
- Administration des contenus et des utilisateurs avec Strapi.

## Prérequis

- Docker avec Docker Compose v2 pour démarrer les services.
- Une connexion Internet pour télécharger les images, les dépendances et les données cartographiques au premier lancement.
- Suffisamment de mémoire pour GraphHopper : sa limite est configurée à **5 Go**, auxquels s’ajoutent Strapi et la base de données.
- Node.js 24 et npm pour exécuter les commandes et tests Node en dehors des conteneurs.

## Démarrage avec MySQL et GraphHopper

Les commandes suivantes s’exécutent depuis la racine du dépôt, dans PowerShell.

### 1. Récupérer le projet

```powershell
git clone https://github.com/AmineSenju/boots-api.git
cd boots-api
Copy-Item app/.env.example app/.env
```

Si `app/.env` existe déjà, conservez-le plutôt que de le remplacer.

### 2. Configurer les variables d’environnement

Dans `app/.env`, remplacez les valeurs d’exemple de `APP_KEYS`, `API_TOKEN_SALT`, `ADMIN_JWT_SECRET`, `TRANSFER_TOKEN_SALT`, `JWT_SECRET` et `ENCRYPTION_KEY` par des valeurs aléatoires distinctes. `APP_KEYS` contient plusieurs clés séparées par des virgules.

Pour générer une valeur avec Node.js, répétez cette commande pour chaque secret :

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Créez également un fichier **`.env` à la racine** pour les variables utilisées par Docker Compose :

```dotenv
DATABASE_NAME=strapi
DATABASE_USERNAME=strapi
DATABASE_PASSWORD=remplacer-par-un-mot-de-passe-aleatoire
MYSQL_ROOT_PASSWORD=remplacer-par-un-autre-mot-de-passe-aleatoire
```

Reportez le même `DATABASE_PASSWORD` dans `app/.env`. La configuration MySQL fournie utilise `DATABASE_HOST=mysql` et `DATABASE_PORT=3306` dans le conteneur.

Le fichier racine configure Compose ; `app/.env` configure Strapi. Les variables définies par Compose dans le conteneur sont prioritaires. Ces deux fichiers sont exclus de Git.

La connexion Google est facultative. Sa configuration est décrite dans le [contrat d’authentification](app/docs/API_ROUTES.md#connexion-google).

### 3. Lancer les services

```powershell
docker compose -f docker-compose.mysql.yaml -f docker-compose.graphhopper.yaml up -d --build
```

Au premier démarrage, GraphHopper télécharge la carte de Suisse et importe les routes et les altitudes. Cette étape peut être longue ; Strapi attend que GraphHopper soit prêt. Les données sont conservées dans des volumes Docker pour les lancements suivants.

Pour suivre le démarrage :

```powershell
docker compose -f docker-compose.mysql.yaml -f docker-compose.graphhopper.yaml logs -f
```

### 4. Accéder à l’application

| Service | Adresse |
| --- | --- |
| Administration Strapi | http://localhost:1337/admin |
| API REST | http://localhost:1337/api |
| Informations GraphHopper | http://localhost:8989/info |

Créez le premier compte administrateur depuis l’interface Strapi. Les permissions métier sont synchronisées au démarrage. Des itinéraires de démonstration sont créés par défaut ; `BOOTS_DEMO_SEED_ENABLED=false` dans `app/.env` empêche les nouvelles créations sans supprimer les données existantes.

Pour arrêter les services en conservant les données :

```powershell
docker compose -f docker-compose.mysql.yaml -f docker-compose.graphhopper.yaml down
```

L’option `down -v` supprime les volumes et leurs données.

## Variante PostgreSQL

Le fichier `docker-compose.yaml` propose une variante avec PostgreSQL 17 :

```powershell
docker compose -f docker-compose.yaml -f docker-compose.graphhopper.yaml up -d --build
```

Arrêtez la variante MySQL avant de lancer celle-ci : les deux utilisent le même nom de conteneur Strapi et le port 1337. La configuration PostgreSQL fournie contient des identifiants de développement ; adaptez-les avant tout déploiement.

## Développement et vérification

Depuis `app/`, les commandes npm disponibles sont :

| Commande | Usage |
| --- | --- |
| `npm ci` | Installer les dépendances à partir du fichier de verrouillage |
| `npm run develop` | Démarrer Strapi avec rechargement automatique |
| `npm run build` | Construire le panneau d’administration |
| `npm start` | Démarrer Strapi sans rechargement automatique |

Pour lancer Strapi directement sur la machine, adaptez les hôtes et ports de `app/.env` et rendez la base de données accessible depuis la machine. Les noms `mysql` et `graphhopper` correspondent au réseau Docker ; GraphHopper est accessible depuis l’hôte à `http://localhost:8989`.

Tests automatisés sans services actifs, depuis la racine après installation des dépendances :

```powershell
node --test app/scripts/boots-contract.test.js app/scripts/route-analysis.test.js app/scripts/explorer.test.js
```

Test de routage avec Strapi et GraphHopper démarrés :

```powershell
node app/scripts/graphhopper-docker-smoke-test.js
```

## Structure du dépôt

```text
app/
  config/             Configuration Strapi
  src/api/            Ressources, contrôleurs et services métier
  src/extensions/     Extension de l’authentification
  src/utils/          Analyse des parcours, accès et données de démonstration
  scripts/            Tests et scripts de maintenance
  docs/               Contrats API et guides techniques
graphhopper/          Image Docker, configuration et modèle de routage
docker-compose*.yaml Services MySQL, PostgreSQL et GraphHopper
```

## Documentation

- [Routes API et authentification](app/docs/API_ROUTES.md)
- [Contrat Explorer et étapes intermédiaires](app/docs/EXPLORER_API.md)
- [Routage terrestre et difficulté](app/docs/TERRESTRIAL_ROUTING.md)
- [Analyse des passages et revêtements](app/docs/ROUTE_SECTIONS.md)
- [Configuration GraphHopper](app/docs/GRAPHHOPPER_SETUP.md)
- [Recette et tests d’intégration](app/docs/ACCEPTANCE.md)
- [Collection Postman](app/docs/Strapi-Itineraries.postman_collection.json)

Les configurations Compose démarrent Strapi en mode développement. Pour un déploiement, configurez les secrets, les accès réseau, HTTPS et les sauvegardes selon votre environnement.
