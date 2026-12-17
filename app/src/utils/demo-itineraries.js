'use strict';

const { randomBytes } = require('node:crypto');
const UID = 'api::itinerary.itinerary';
const DEMO_ROUTES = [
  { key: 'cristallina', title: 'Cristallina — du Naret au Lago Nero', description: 'Exemple de randonnée de montagne dans le Tessin. Analyse calculée sur les chemins OpenStreetMap ; les conditions réelles restent à vérifier.', start: [8.5756, 46.4796], end: [8.54, 46.4513] },
  { key: 'bachalp', title: 'Oberland bernois — vers le Bachalpsee', description: 'Parcours de démonstration au-dessus de Grindelwald, dans la région du lac de Bachalp.', start: [8.0533, 46.6589], end: [8.0270, 46.6700] },
  { key: 'val-roseg', title: 'Engadine — le Val Roseg', description: 'Une découverte de la vallée de Roseg au départ de la région de Pontresina.', start: [9.8835, 46.4916], end: [9.8730, 46.4440] },
  { key: 'pilatus', title: 'Suisse centrale — les chemins du Pilatus', description: 'Un exemple de parcours sur les pentes du Pilatus, avec dénivelé et analyse des passages techniques.', start: [8.2550, 46.9790], end: [8.2532, 46.9967] },
  { key: 'jorat', title: 'Vaud — traversée du Jorat', description: 'Une longue marche à travers la région du Jorat. Les cotations absentes restent indiquées comme inconnues.', start: [6.5764, 46.5937], end: [6.7193, 46.6239] },
  { key: 'zermatt', title: 'Valais — autour de Zermatt', description: 'Parcours de démonstration dans la région de Zermatt avec géométrie et altitudes calculées.', start: [7.7491, 46.0207], end: [7.7100, 45.9950] },
];

const seedDemoItineraries = async (strapi) => {
  if (process.env.BOOTS_DEMO_SEED_ENABLED === 'false') return { created: 0, skipped: 0 };
  const documents = strapi.documents(UID);
  const missing = [];
  for (const route of DEMO_ROUTES) {
    if (!await documents.findFirst({ filters: { demo_key: `boots-demo-v1-${route.key}` } })) missing.push(route);
  }
  if (!missing.length) return { created: 0, skipped: DEMO_ROUTES.length };
  const users = strapi.db.query('plugin::users-permissions.user');
  let owner = await users.findOne({ where: { email: 'boots-demo@example.invalid' } });
  if (!owner) {
    const role = await strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'authenticated' } });
    if (!role) throw new Error('Authenticated role is required for demo owner');
    owner = await strapi.plugin('users-permissions').service('user').add({
      username: 'Boots Démo', email: 'boots-demo@example.invalid', provider: 'local',
      password: randomBytes(48).toString('base64url'), confirmed: true, blocked: true, role: role.id,
    });
  }
  let created = 0;
  for (const route of missing) {
    const demoKey = `boots-demo-v1-${route.key}`;
    try {
      const analysis = await strapi.service('api::routing.routing').calculate({ start: route.start, end: route.end });
      await documents.create({ data: {
        ...analysis, title: route.title, description: route.description, is_public: true,
        user: owner.id, demo_key: demoKey,
      } });
      created++;
    } catch (error) {
      // Another bootstrap can have created the same unique seed key meanwhile.
      if (await documents.findFirst({ filters: { demo_key: demoKey } })) continue;
      strapi.log.warn(`Demo route ${route.key} was not seeded (${error.name}); retry on next bootstrap.`);
      // Do not block startup for six consecutive external-service timeouts.
      if (error.name === 'GraphHopperUpstreamError') break;
    }
  }
  strapi.log.info(`Boots demo: ${created} public itineraries created; existing documents preserved.`);
  return { created, skipped: DEMO_ROUTES.length - missing.length };
};

module.exports = { seedDemoItineraries, DEMO_ROUTES };
