'use strict';

module.exports = {
  routes: [
    {
      method: 'GET',
      path: '/itineraries/mine',
      handler: 'api::itinerary.itinerary.mine',
      config: {
        auth: {
          scope: ['api::itinerary.itinerary.mine'],
        },
      },
    },
  ],
};
