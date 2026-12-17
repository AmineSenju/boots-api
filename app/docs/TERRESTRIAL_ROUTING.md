# Contrat courant — itinéraires terrestres et difficulté

Le contrat enrichi (avertissements, géométries rouges, statistiques de passages et revêtements) est détaillé dans [ROUTE_SECTIONS.md](./ROUTE_SECTIONS.md).

Un seul profil GraphHopper : terrestrial. Les quatre anciens profils sportifs sont remplacés. Les anciens enregistrements d'activités restent disponibles pour les relations historiques, mais ils ne filtrent plus le calcul. Le seed ne recrée plus les quatre activités. Le champ activity_type est facultatif pour le calcul et la sauvegarde. Les durées sont des estimations de marche.

## Calcul public

POST /api/routing, sans enveloppe dans la requête :

```json
{"start":[8.575628,46.479630],"end":[8.5400,46.4513]}
```

La réponse conserve data.route_geometry, distance_km, estimated_duration_min, elevation_gain_m et elevation_loss_m. Deux champs s'ajoutent à data :

```json
{"difficulty":"moyen","hiking_grade":"T3"}
```

Ces deux champs sont un exemple de format, pas un résultat garanti pour toute route. Coordonnées [longitude, latitude, altitude].

## Classification technique

GET /api/routing/difficulties, public :

```json
{"data":[{"value":"facile","label":"Facile","hiking_grades":["T1"]},{"value":"moyen","label":"Moyen","hiking_grades":["T2","T3"]},{"value":"difficile","label":"Difficile","hiking_grades":["T4","T5","T6"]}]}
```

hiking_grade et technical_difficulty correspondent à la cotation SAC maximale renseignée dans les segments OpenStreetMap parcourus. difficulty combine désormais cette technicité et physical_difficulty (durée/D+). L’état réel du terrain et la météo ne sont pas évalués. T4–T6 couvre du terrain alpin ; le regroupement en trois labels ne remplace pas la cotation détaillée. Si aucune cotation n'est renseignée, hiking_grade et technical_difficulty valent null : le frontend peut afficher « Non renseigné ». Une cotation partielle ne garantit pas que les segments non renseignés soient plus faciles.

## Sauvegarde et listes

POST /api/itineraries avec JWT :

```js
{ data: { ...routingResponse.data, title, description, is_public: false } }
```

activity_type n'est plus requis. Les anciens champs et relations sont conservés pour compatibilité. Les itinéraires déjà enregistrés ne sont pas recalculés ; leurs nouveaux champs restent null tant qu'ils ne sont pas renseignés.

GET /api/itineraries et GET /api/itineraries/mine gardent leurs règles d'accès, pagination et populate. Exemple de filtre sur les itinéraires sauvegardés : /api/itineraries?filters[difficulty][$eq]=moyen. Ce filtre ne demande pas à GraphHopper de trouver un autre trajet du niveau voulu ; il sélectionne les itinéraires déjà classés.

## Frontend

Le code Vue est géré séparément. Retirer le sélecteur des quatre activités, calculer avec start/end, utiliser les trois niveaux ci-dessus pour afficher/filtrer les itinéraires. Afficher le niveau réellement retourné par le backend et prévoir le cas null. Le fond de carte MapLibre dépend de ses propres tuiles/styles et n'est pas modifié par le graphe de routage.

L’API accepte maintenant via: [[lng,lat], ...] (8 étapes maximum). Pour imposer Lago Nero, envoyer start=Naret, via=[Lago Nero], end=Cristallina dans un seul appel. Les deux extrémités seules n’imposent pas le détour.

Sources : [correspondance SAC dans GraphHopper](https://github.com/graphhopper/graphhopper/blob/11.x/core/src/main/java/com/graphhopper/routing/util/parsers/OSMHikeRatingParser.java), [données Suisse](https://download.geofabrik.de/europe/switzerland.html).

## Validation réelle — 29 octobre 2026

- GraphHopper /info : un seul profil terrestrial, elevation=true ; conteneur healthy.
- Lausanne : 2.355025 km, 36 min, +100/-6 m, facile/T1.
- Naret → Lago Nero : 5.351823 km, 157 min, +468/-294 m, moyen/T3.
- Lago Nero → Passo Cristallina : 4.172896 km, 166 min, +425/-346 m, moyen/T3.
- Point au milieu du Léman : 404.
- GET /routing/difficulties : 200, trois niveaux.
- Liste publique avec populate=* : 200 ; /mine sans JWT : 401.
- Sauvegarde HTTP avec JWT sans activity_type : 201, difficulty=moyen et hiking_grade=T3 persistés ; itinéraire présent dans /mine ; détail anonyme 404 ; logout 200 {ok:true}.
- Quatre tests locaux passent, notamment tous les niveaux T1–T6 et l'absence de cotation.

La recette de sauvegarde utilise scripts/terrestrial-save-smoke-test.js dans le conteneur Strapi. Elle crée puis supprime son compte et son itinéraire temporaires. Le test a passé avec nettoyage effectué. Les anciens caches sont conservés ; les conteneurs temporaires de reconstruction ont été retirés.

## Analyse des passages — 30 octobre 2026

Le champ difficulty désigne le niveau global technique/physique. technical_difficulty conserve la classification technique précédente. Les nouvelles propriétés warnings, has_dangerous_sections, dangerous_sections, path_segments, path_summary et analysis_metadata sont sauvegardables telles quelles dans itinerary. Les exemples réels et le code MapLibre figurent dans ROUTE_SECTIONS.md.
