# Recette courante — routage terrestre

Depuis C:\strapi-api :

```powershell
node app/scripts/graphhopper-docker-smoke-test.js
cd app
node --test scripts/boots-contract.test.js
```

Le test réel vérifie : un seul profil terrestrial et les altitudes ; trois niveaux de difficulté ; calcul sans activité à Lausanne ; Naret → Lago Nero puis Lago Nero → Passo Cristallina ; géométrie 3D et métriques ; refus du point au milieu du lac (404).

Commandes Bash avec curl et jq, pour compléter avec une sauvegarde JWT :

```bash
BASE=http://25.8.96.119:1337
TOKEN='ACCESS_TOKEN'
curl -fsS "$BASE/api/routing/difficulties" | jq .
curl -fsS "$BASE/api/routing" -H 'Content-Type: application/json' -d '{"start":[8.575628,46.479630],"end":[8.5400,46.4513]}' > /tmp/boots-route.json
jq -e '.data.difficulty == "moyen" and .data.hiking_grade == "T3" and .data.distance_km > 0' /tmp/boots-route.json
jq '{data:(.data + {title:"Naret vers Lago Nero",is_public:false})}' /tmp/boots-route.json > /tmp/boots-save.json
curl -fsS "$BASE/api/itineraries" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' --data-binary @/tmp/boots-save.json | jq .
curl -gfsS "$BASE/api/itineraries/mine?populate=*&sort=createdAt:desc" -H "Authorization: Bearer $TOKEN" | jq .
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/api/itineraries/mine" # 401
curl -gfsS "$BASE/api/itineraries?populate=*" | jq -e '.data | all(.[]; .is_public == true)'
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/api/routing" -H 'Content-Type: application/json' -d '{"start":[6.6323,46.5197]}' # 400
```

La sauvegarde réutilise la réponse du calcul sans activity_type ; difficulty et hiking_grade sont acceptés par le schéma itinerary. Les anciens itinéraires ne sont pas recalculés automatiquement. Le frontend utilise les nouvelles propriétés et peut filtrer les ressources sauvegardées par filters[difficulty][$eq]=moyen. La classification porte sur la cotation technique SAC renseignée, pas sur l'effort physique.

Validation automatisée de sauvegarde sans activité (compte temporaire automatiquement supprimé) :

```powershell
docker exec strapi node scripts/terrestrial-save-smoke-test.js
```

Test exécuté avec succès : JWT, sauvegarde 201, grade/difficulté persistés, présence dans /mine, privé 404 et logout 200. Le compte et l'itinéraire de test ont été supprimés.

Analyse des passages et revêtements :

```powershell
cd C:\strapi-api\app
node --test scripts/boots-contract.test.js scripts/route-analysis.test.js
node scripts/route-sections-http-test.js
```

Voir ROUTE_SECTIONS.md et docs/examples/routing-naret-analysis.json pour le contrat et un exemple réel prêt à utiliser côté frontend. Le test de sauvegarde vérifie aussi la persistance exacte de dangerous_sections et path_summary.


Recette Explorer et via : [EXPLORER_API.md](./EXPLORER_API.md). Test complet : docker exec strapi node scripts/explorer-smoke-test.js. Code complet des changements : EXPLORER_IMPLEMENTATION.md.
