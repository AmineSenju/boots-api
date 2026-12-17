'use strict';

const { itineraryMapFields } = require('../../../../utils/itinerary-map');
const UID = 'api::itinerary.itinerary';

const cascadeWaypoints = async where => {
  const parents = await strapi.db.query(UID).findMany({ where, select: ['documentId'] });
  const documentIds = [...new Set(parents.map(parent => parent.documentId))];
  if (documentIds.length) await strapi.db.query('api::waypoint.waypoint').deleteMany({
    where: { itinerary: { documentId: { $in: documentIds } } },
  });
};

module.exports = {
  beforeCreate(event) {
    Object.assign(event.params.data, itineraryMapFields(event.params.data.route_geometry));
  },
  async beforeUpdate(event) {
    const { data, where } = event.params;
    const geometry = Object.prototype.hasOwnProperty.call(data, 'route_geometry')
      ? data.route_geometry
      : (await strapi.db.query(UID).findOne({ where, select: ['route_geometry'] }))?.route_geometry;
    Object.assign(data, itineraryMapFields(geometry));
  },
  async beforeDelete(event) { await cascadeWaypoints(event.params.where); },
  async beforeDeleteMany(event) { await cascadeWaypoints(event.params.where); },
};
