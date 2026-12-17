# GraphHopper Docker — réseau terrestre unique

Depuis C:\strapi-api :

```powershell
docker compose -f docker-compose.yaml -f docker-compose.graphhopper.yaml up -d --build
```

Le service GraphHopper 11.1 utilise Java 25 et un profil unique terrestrial. Le modèle local graphhopper/terrestrial.json accepte les routes et chemins accessibles à pied selon OpenStreetMap, y compris les cotations SAC T1 à T6, sans filtre par sport. Les ferries sont exclus sur tout le parcours. Les durées correspondent à la marche, avec ralentissement selon les pentes et la cotation.

Le fichier suisse complet de Geofabrik, les altitudes SRTM et le graphe sont conservés dans le volume graphhopper_data. Le fichier installé le 29 octobre 2026 est identique à la dernière version disponible (MD5 vérifié). Il n'existe pas de niveau de téléchargement supérieur pour cet extrait OSM. Toutes les catégories highway sont considérées à l'import et les petits réseaux ne sont plus supprimés. Les restrictions d'accès OSM restent appliquées ; les via ferrata, routes non pédestres et passages non cartographiés ne deviennent pas des chemins de randonnée.

Le cache actif est /data/graph-cache-terrestrial-v2. Les caches précédents sont conservés pour retour arrière. Ne pas supprimer le volume pour un redémarrage courant. Un changement du modèle, des profils ou des encoded_values nécessite un nouveau cache, alors que la carte et les altitudes peuvent être réutilisées.

Le premier import peut prendre plusieurs minutes. Strapi attend que GraphHopper soit healthy. Les lancements suivants chargent le cache existant.

```powershell
docker compose -f docker-compose.yaml -f docker-compose.graphhopper.yaml logs -f graphhopper
Invoke-RestMethod http://localhost:8989/info | ConvertTo-Json -Depth 10
```

Le port 8989 est publié uniquement sur 127.0.0.1 ; Strapi utilise http://graphhopper:8989 par le réseau Docker. Aucune clé API n'est nécessaire. L'override impose GRAPHHOPPER_DEFAULT_PROFILE=terrestrial.

Test réel, incluant Naret → Lago Nero → Passo Cristallina et le refus d'un point dans le lac :

```powershell
node app/scripts/graphhopper-docker-smoke-test.js
```

Avec MySQL, remplacer le premier fichier Compose par docker-compose.mysql.yaml. Utiliser toujours les deux fichiers pour conserver les réglages du service de routage.

La classification et le contrat frontend sont décrits dans TERRESTRIAL_ROUTING.md.

Sources : [configuration GraphHopper](https://github.com/graphhopper/graphhopper/blob/11.x/config-example.yml), [données Suisse Geofabrik](https://download.geofabrik.de/europe/switzerland.html).

Le cache v2 importe aussi surface, smoothness et track_type. Les endpoints de calcul demandent les détails distance/time pour les statistiques localisées. Les caches antérieurs sont conservés pour retour arrière.
