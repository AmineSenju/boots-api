'use strict';

// Activity selection is retired; existing relations are kept for saved itineraries.
const seed = async (strapi) => {
  const tags = strapi.documents('api::tag.tag');
  for (const name of ['Nature', 'Panorama', 'Famille']) {
    if (!await tags.findFirst({ filters: { name } })) await tags.create({ data: { name } });
  }
};

module.exports = { seed };
