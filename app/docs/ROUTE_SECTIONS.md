# Tronçons signalés et nature des chemins — contrat frontend

POST /api/routing conserve son corps {start:[lng,lat],end:[lng,lat]} et sa réponse {data:{...}}. Les cinq champs historiques (géométrie, distance, durée, D+, D−) restent inchangés. Les nouveaux champs sont également acceptés par POST /api/itineraries dans data, sans transformation. Les itinéraires existants ne sont pas recalculés automatiquement.

## Alerte et affichage rouge

- data.has_dangerous_sections : présence de passages signalés d'après les cotations connues.
- data.warnings : messages structurés avec code, severity, message et section_ids.
- data.dangerous_sections : passages avec géométrie GeoJSON 3D directement affichable, cotation et statistiques.

Règles de signalement : T3–T4 → severity=warning (potentiellement dangereux), T5–T6 → severity=critical (très dangereux). Elles s'inspirent des catégories publiques de Komoot. Un T2 ou une cotation inconnue ne déclenche pas automatiquement une zone rouge. L'absence d'alerte ne signifie pas que le parcours est sans danger : il s'agit d'une analyse des cotations OSM connues, sans météo, état du terrain ni danger en temps réel.

Le bandeau « Cet itinéraire comporte des passages potentiellement dangereux » dépend de has_dangerous_sections, pas de warnings.length : un warning de severity=info indique seulement un manque de données.

Chaque élément de dangerous_sections contient :

| Champ | Description |
| --- | --- |
| id | Identifiant local à cette réponse |
| severity | warning ou critical |
| reason | sac_scale_t3_t4 ou sac_scale_t5_t6 |
| hiking_grade | Cotation maximale connue dans le passage, par exemple T3 |
| message | Message français du passage |
| source | osm_sac_scale |
| route_geometry | LineString GeoJSON [longitude,latitude,altitude] du passage uniquement |
| from_index / to_index | Indices dans data.route_geometry.coordinates ; les deux points sont inclus |
| start_distance_km / end_distance_km | Position sur l'itinéraire, en kilomètres depuis le départ |
| statistics | distance_km, estimated_duration_min, elevation_gain_m, elevation_loss_m, min_elevation_m, max_elevation_m |
| surfaces / way_types | Répartition pondérée par distance du passage |

Les passages T3/T4 contigus sont regroupés ; les zones T5/T6 forment des passages critiques séparés. Un intervalle facile ou inconnu n'est pas incorporé artificiellement dans une zone rouge. Deux zones peuvent partager un point frontière sans partager de segment.

Exemple MapLibre (création initiale de la source et de la couche) :

```js
const redSections = {
  type: 'FeatureCollection',
  features: data.dangerous_sections.map(section => ({
    type: 'Feature',
    id: section.id,
    geometry: section.route_geometry,
    properties: {
      section_id: section.id,
      severity: section.severity,
      hiking_grade: section.hiking_grade,
      message: section.message,
      ...section.statistics,
    },
  })),
};
map.addSource('dangerous-sections', { type: 'geojson', data: redSections });
map.addLayer({
  id: 'dangerous-sections-line',
  type: 'line',
  source: 'dangerous-sections',
  paint: {
    'line-color': ['match', ['get', 'severity'], 'critical', '#991b1b', '#ef4444'],
    'line-width': 6,
  },
});
// Calcul suivant : map.getSource('dangerous-sections').setData(redSections).
```

Afficher cette couche au-dessus du tracé normal. Au clic/survol, les propriétés contiennent les statistiques ; section_id permet de retrouver les répartitions de surface du passage.

## Nature des chemins

Les notions sont séparées :

- surface : matériau (asphalt, gravel, compacted, ground, unpaved, etc.).
- road_class : type de voie (path, track, footway, steps, residential, service, etc.).
- smoothness : état/qualité renseignée du sol.
- track_type : qualité de la piste (grade1 à grade5), sans correspondance automatique avec la cotation SAC.
- road_environment : voie terrestre, pont, tunnel, gué.
- terrain : hiking, mountain, alpine, déduit de la cotation SAC ; « montagne » n'est pas un revêtement.

Ces propriétés et leurs labels français se trouvent dans data.path_segments, avec les indices, la cotation, la sévérité et statistics pour chaque portion homogène. Sa géométrie est data.route_geometry.coordinates.slice(from_index, to_index + 1). Les portions couvrent tout le tracé sans superposition de segments.

Répartition globale dans data.path_summary :

- surfaces, way_types, terrains : tableaux {value,label,distance_km,percent} ; pourcentages par longueur parcourue, pas par nombre de points.
- dangerous_section_count, dangerous_distance_km, dangerous_duration_min, dangerous_elevation_gain_m, dangerous_elevation_loss_m, dangerous_percent.
- hiking_grade_coverage_percent : part de distance avec une cotation SAC renseignée.

Une valeur absente reste value=null / label="Non renseigné". Une voie connue peut avoir un revêtement inconnu. L'état d'un chemin n'est pas présumé à partir de sa seule catégorie.

## Statistiques et difficulté globale

La distance et le temps de chaque portion proviennent des détails GraphHopper distance/time. Les intervalles d'arête sont répartis entre leurs points intermédiaires selon la longueur. S'ils manquent, l'estimation de secours est explicitement identifiée dans analysis_metadata.distance_method / duration_method. Les D+/D− des portions sont calculés par différences des altitudes de la géométrie : ils peuvent différer du dénivelé global GraphHopper, dont le traitement est différent. Les durées sont arrondies à 0,01 minute et les dénivelés de portion à 0,1 m.

- technical_difficulty et hiking_grade : technicité maximale connue, T1=facile, T2/T3=moyen, T4–T6=difficile.
- physical_difficulty : facile si durée <=120 min ET D+ <=300 m ; difficile si durée >300 min OU D+ >1000 m ; moyen sinon.
- difficulty : niveau le plus élevé entre technique et physique. Si la technique est inconnue, il reste null sauf si l'effort suffit déjà à classer le parcours difficile.

Ces seuils sont le modèle Boots, inspiré des repères publics de randonnée ; ils ne reproduisent pas l'algorithme privé de Komoot. Un parcours T1 très long peut être globalement difficile sans zones rouges. Une zone T3 peut être signalée en rouge même si la difficulté globale reste moyen.

analysis_metadata décrit la version du modèle (boots_hiking_v2), la source OSM/GraphHopper, les méthodes de métriques et la portée known_sac_tags_only.

## Étapes intermédiaires

Préférer un seul appel POST /api/routing avec start, via: [[lng,lat], ...] (8 étapes maximum) et end. Les indices, distances, géométries signalées et difficultés portent alors sur tout le parcours : aucune fusion n’est nécessaire. Voir [EXPLORER_API.md](./EXPLORER_API.md).

Pour les anciens clients qui fusionnent encore plusieurs réponses, préfixer les identifiants par tronçon, décaler les indices et positions, et recalculer l’effort sur la durée et le D+ cumulés.

## Références

- [Détails de parcours GraphHopper](https://github.com/graphhopper/graphhopper/blob/11.x/docs/web/api-doc.md)
- [Types de détails disponibles](https://github.com/graphhopper/graphhopper/blob/11.x/core/src/main/java/com/graphhopper/util/details/PathDetailsBuilderFactory.java)
- [Avertissements Komoot](https://www.komoot.com/help/warnings)

Le frontend Vue/MapLibre est dans un projet séparé ; ces données et exemples permettent son branchement sans calculer les passages dangereux côté navigateur.

## Exemples réels et validation du 30 octobre 2026

- [Réponse complète Naret → Lago Nero](./examples/routing-naret-analysis.json).
- [Réponse complète Lausanne](./examples/routing-lausanne-analysis.json).
- Naret → Lago Nero : 1 passage T3 signalé, 1.784979 km, 68 min, +128.3/-223.6 m ; revêtement non renseigné sur 92.13 % du parcours.
- Lago Nero → Cristallina : 2 passages T3 signalés, 3.509555 km au total, 147.39 min ; 84.34 % du parcours en sol naturel renseigné.
- Lausanne : aucun passage T3+ signalé ; notamment asphalte 54.86 %, pavés irréguliers 26.97 %, gravier fin 9.46 %.
- 11 tests locaux passent : indices, fusion/séparation des passages, statistiques, sens de parcours, données absentes, seuils physiques et erreurs upstream.
- Tests HTTP : métriques de portions cohérentes, distributions pondérées, géométries exactement issues du tracé parent et alertes liées aux bons identifiants.
- Sauvegarde JWT des nouveaux champs JSON et lecture dans /mine : vérifiées ; compte/itinéraire temporaires supprimés ; GraphHopper healthy.
