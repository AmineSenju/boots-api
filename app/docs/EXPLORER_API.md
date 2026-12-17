# Explorer — contrat API et recette

## Données de démonstration

Le bootstrap crée six itinéraires publics à partir du service interne api::routing.routing : Cristallina, Bachalpsee, Val Roseg, Pilatus, Jorat et Zermatt. Les géométries et toutes les analyses sont calculées réellement ; une cotation inconnue reste inconnue.

Le propriétaire est le compte dédié Boots Démo, bloqué à la connexion, avec un mot de passe aléatoire jamais communiqué. Une clé interne demo_key, privée et unique, assure l'idempotence sans dépendre du titre ni changer les documentId existants. Les utilisateurs clients ne peuvent pas écrire cette clé. Un itinéraire supprimé peut être recréé au bootstrap suivant. BOOTS_DEMO_SEED_ENABLED=false dans app/.env désactive les nouvelles créations sans supprimer les données existantes. Si GraphHopper est indisponible, le démarrage de Strapi reste possible et le seed manquant sera retenté au prochain bootstrap.

Six démos ont été créées. Les itinéraires préexistants ont été conservés. Le script de migration a recalculé les champs de carte de neuf documents sans géométrie invalide.

## Champs de carte en lecture seule

Les hooks beforeCreate/beforeUpdate de itinerary calculent depuis route_geometry :

- start_lng/start_lat : première position ; ce sont des décimaux Strapi, à convertir en Number au besoin côté JavaScript.
- bbox : [ouest,sud,est,nord], sur la géométrie complète.
- route_preview : LineString 2D, au maximum 60 points, extrémités conservées. Simplification Douglas–Peucker avec subdivision par erreur maximale, arrêt à 60 points et seuil de 5 m quand possible. Le plafond peut imposer une approximation plus grossière : cet aperçu sert à l'affichage, pas à la navigation.

Les valeurs client de ces champs sont ignorées. Une modification du titre seule conserve des champs dérivés conformes à la géométrie stockée. Une géométrie nulle donne des champs nuls ; une LineString invalide est rejetée avec une ValidationError Strapi 400. La source route_geometry n'est pas simplifiée et son altitude est conservée.

Migration idempotente (dossier app dans le conteneur) :

```powershell
docker exec strapi node scripts/backfill-itinerary-map.js
```

## Auteur et popularité publics

La liste et le détail ajoutent automatiquement author: {username} et favorites_count aux itinéraires publics, même avec une sélection fields réduite. Aucun e-mail ni identifiant utilisateur n'est renvoyé dans author. La relation user est retirée de la sortie des itinéraires. Pour un itinéraire privé autorisé, author et favorites_count sont omis.

Ces deux valeurs sont calculées à la lecture et ignorées à l'écriture. Ne pas les ajouter dans fields ni populate : il s'agit de métadonnées virtuelles, pas de colonnes sélectionnables ou de relations. favorites_count utilise une agrégation groupée ; les utilisateurs ayant ajouté des favoris ne sont pas exposés. Le compteur n'est pas un champ de tri/filtre Strapi standard.

## Liste légère et filtre géographique

Le paramètre fields fonctionne sur GET /api/itineraries et /mine ; il ne modifie pas le format {data:[...],meta:{pagination:...}}. Les identifiants id/documentId et les métadonnées publiques s'ajoutent aux champs sélectionnés.

Champs conseillés : title, description, difficulty, technical_difficulty, hiking_grade, distance_km, estimated_duration_min, elevation_gain_m, has_dangerous_sections, start_lng, start_lat, route_preview, createdAt. Ajouter bbox dans fields si nécessaire.

Le frontend doit ajouter cette sélection : une requête sans fields conserve le comportement historique et peut contenir les analyses lourdes. Charger le détail complet au clic avec GET /api/itineraries/:documentId.

Filtres standard : filters[start_lng][$gte], filters[start_lng][$lte], filters[start_lat][$gte], filters[start_lat][$lte]. Ils cadrent les points de départ, pas tous les tracés traversant le rectangle. Ils restent combinés avec le contrôle d'accès : aucun filtre client ne donne accès aux privés d'un autre utilisateur.

## Pagination au-delà de 100

La limite reste 100 par page. Utiliser pagination[page]=1, puis 2, etc., jusqu'à meta.pagination.pageCount. Le total se trouve dans meta.pagination.total. Ne pas considérer la première page comme l'ensemble des itinéraires. Pour Explorer, privilégier aussi le filtre de la zone visible.

## Routage avec étapes

POST /api/routing, sans enveloppe data :

```json
{
  "start": [8.5756, 46.4796],
  "via": [[8.54, 46.4513]],
  "end": [8.526976585388184, 46.47138214111328]
}
```

via est facultatif, contient au maximum huit coordonnées [longitude,latitude] et respecte leur ordre. Le serveur appelle GraphHopper une seule fois avec [start,...via,end]. Le format de réponse ne change pas. Les indices des passages dangereux/path_segments et les positions kilométriques se rapportent à la géométrie complète ; le frontend n'a plus à fusionner les analyses. Le contrôle du rattachement à 500 m concerne aussi toutes les étapes. Un parcours en boucle est accepté s'il comporte au moins un point distinct ; un parcours dont tous les points sont identiques est rejeté.

Le test Naret → Lago Nero → Cristallina donne environ 9,52 km / 323 min : technique moyen (T3), physique difficile et difficulté globale difficile.

### Règles de regroupement historiques

La règle physique proposée par le frontend est correcte : facile si durée <=120 min ET D+ <=300 m ; sinon moyen si durée <=300 min ET D+ <=1000 m ; sinon difficile. Les valeurs exactes sont publiées dans GET /api/routing/difficulties.

La règle globale proposée doit être corrigée : si la technique est connue, prendre le maximum technique/physique. Si elle est inconnue, difficulty vaut null, SAUF quand physical_difficulty est déjà difficile : difficulty vaut alors difficile. Un effort important suffit à ce classement, même si la cotation technique est absente. Ce comportement existant a été conservé.

## Intégrité et suppression

Les analyses warnings, dangerous_sections, path_segments, path_summary et analysis_metadata sont relues à l'identique après sauvegarde ; la géométrie complète conserve ses coordonnées 3D. Les champs dérivés sont les seuls nouveaux calculs effectués lors de la sauvegarde. La difficulté globale/technique/physique reste celle de l'analyse transmise.

La suppression normale d'un itinerary par le Document Service (utilisé par REST et l'administration) supprime ses waypoints avant le parent, dans la transaction du Document Service. Les hooks gèrent aussi beforeDeleteMany. Le test vérifie la disparition réelle des entités waypoint en base, pas seulement l'impossibilité de les lire.

## Recette curl

Les commandes suivantes sont pour Bash/Git Bash/WSL (les $ entre crochets sont protégés par des guillemets simples).

```bash
BASE=http://localhost:1337
TOKEN='ACCESS_TOKEN_D_UN_COMPTE_NORMAL'

# 1. Au moins six publics ; départ, bbox, aperçu et auteur présents.
curl -gfsS "$BASE/api/itineraries" --get \
  --data-urlencode 'filters[is_public][$eq]=true' \
  --data-urlencode 'pagination[pageSize]=100' > /tmp/boots-public.json
jq '.meta.pagination, (.data[] | {documentId,title,start_lng,start_lat,bbox,preview_points:(.route_preview.coordinates|length),author,favorites_count})' /tmp/boots-public.json

# 2. Liste légère, sans les champs lourds.
curl -gfsS "$BASE/api/itineraries" --get \
  --data-urlencode 'filters[is_public][$eq]=true' \
  --data-urlencode 'sort=createdAt:desc' \
  --data-urlencode 'pagination[pageSize]=100' \
  --data-urlencode 'fields[0]=title' \
  --data-urlencode 'fields[1]=description' \
  --data-urlencode 'fields[2]=difficulty' \
  --data-urlencode 'fields[3]=technical_difficulty' \
  --data-urlencode 'fields[4]=hiking_grade' \
  --data-urlencode 'fields[5]=distance_km' \
  --data-urlencode 'fields[6]=estimated_duration_min' \
  --data-urlencode 'fields[7]=elevation_gain_m' \
  --data-urlencode 'fields[8]=has_dangerous_sections' \
  --data-urlencode 'fields[9]=start_lng' \
  --data-urlencode 'fields[10]=start_lat' \
  --data-urlencode 'fields[11]=route_preview' \
  --data-urlencode 'fields[12]=createdAt' > /tmp/boots-light.json
jq -e '.data | all(.[]; (has("path_segments")|not) and (has("dangerous_sections")|not) and (has("route_geometry")|not))' /tmp/boots-light.json

# 3. Oberland bernois : Bachalpsee dans la base de démo actuelle.
curl -gfsS "$BASE/api/itineraries" --get \
  --data-urlencode 'filters[is_public][$eq]=true' \
  --data-urlencode 'filters[start_lng][$gte]=7.95' \
  --data-urlencode 'filters[start_lng][$lte]=8.15' \
  --data-urlencode 'filters[start_lat][$gte]=46.60' \
  --data-urlencode 'filters[start_lat][$lte]=46.75' \
  --data-urlencode 'fields[0]=title' | jq .

# 4. Une requête avec étape, puis sauvegarde sans activité.
curl -fsS "$BASE/api/routing" -H 'Content-Type: application/json' \
  -d '{"start":[8.5756,46.4796],"via":[[8.54,46.4513]],"end":[8.526976585388184,46.47138214111328]}' > /tmp/boots-via.json
jq '.data | {distance_km,estimated_duration_min,difficulty,technical_difficulty,physical_difficulty,hiking_grade}' /tmp/boots-via.json
jq '{data:(.data + {title:"Recette Explorer avec étape",is_public:false})}' /tmp/boots-via.json > /tmp/boots-save.json
curl -fsS "$BASE/api/itineraries" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  --data-binary @/tmp/boots-save.json > /tmp/boots-saved.json
ID=$(jq -r '.data.documentId' /tmp/boots-saved.json)
curl -gfsS "$BASE/api/itineraries/$ID?populate=*" -H "Authorization: Bearer $TOKEN" > /tmp/boots-detail.json
jq -e '.data.route_geometry.coordinates | all(.[]; length==3)' /tmp/boots-detail.json
jq -S '.data | {route_geometry,warnings,dangerous_sections,path_segments,path_summary,analysis_metadata}' /tmp/boots-via.json > /tmp/boots-original-analysis.json
jq -S '.data | {route_geometry,warnings,dangerous_sections,path_segments,path_summary,analysis_metadata}' /tmp/boots-detail.json > /tmp/boots-read-analysis.json
diff /tmp/boots-original-analysis.json /tmp/boots-read-analysis.json

# 5. Créer une étape puis supprimer son itinéraire : DELETE 204, GET waypoint 404.
curl -fsS "$BASE/api/waypoints" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"data\":{\"itinerary\":\"$ID\",\"sequence_number\":0,\"type\":\"start\",\"longitude\":8.5756,\"latitude\":46.4796}}" > /tmp/boots-waypoint.json
WAYPOINT=$(jq -r '.data.documentId' /tmp/boots-waypoint.json)
curl -sS -o /dev/null -w '%{http_code}\n' -X DELETE "$BASE/api/itineraries/$ID" -H "Authorization: Bearer $TOKEN"
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/api/waypoints/$WAYPOINT" -H "Authorization: Bearer $TOKEN"

# 6. Pagination : continuer sur les pages suivantes quand meta.pagination.pageCount > 1.
curl -gfsS "$BASE/api/itineraries" --get \
  --data-urlencode 'filters[is_public][$eq]=true' \
  --data-urlencode 'fields[0]=title' \
  --data-urlencode 'pagination[pageSize]=2' \
  --data-urlencode 'pagination[page]=2' | jq .
```

## Vérifications automatisées exécutées

```powershell
cd C:\strapi-api\app
node --test scripts/boots-contract.test.js scripts/route-analysis.test.js scripts/explorer.test.js
docker exec strapi node scripts/explorer-smoke-test.js
```

16 tests locaux passent. La recette HTTP vérifie six démos/idempotence, sélection légère (~12,5 Ko pour les sept publics actuels), pagination complète, filtre Oberland, via/indices globaux, refus des étapes invalides, auteur public privé, compteur de favoris, champs dérivés non falsifiables, conservation exacte des analyses/altitudes et cascade réelle des waypoints. Le compte et toutes les données de test temporaires ont été supprimés.

L'option cover_image/upload propriétaire n'est pas ajoutée ; route_preview sert d'aperçu sans modifier les permissions d'upload.
