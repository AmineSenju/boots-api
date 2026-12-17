'use strict';

module.exports = {
  routes: [
    {
      method: 'GET',
      path: '/routing/difficulties',
      handler: 'api::routing.routing.difficulties',
      config: { auth: false },
    },
    {
      method: 'POST',
      path: '/routing',
      handler: 'api::routing.routing.calculate',
      config: {
        // Route calculation is available to guests. Saving the result still
        // requires POST /api/itineraries with an authenticated user.
        auth: false,
      },
    },
  ],
};
