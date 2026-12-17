'use strict';

const roleActions = {
  public: [
    // Let the controller produce the required 401 through requireUser.
    'api::itinerary.itinerary.mine',
    'api::itinerary.itinerary.find',
    'api::itinerary.itinerary.findOne',
    'api::activity-type.activity-type.find',
    'api::activity-type.activity-type.findOne',
    'api::comment.comment.find',
    'api::comment.comment.findOne',
    'api::itinerary-tag.itinerary-tag.find',
    'api::itinerary-tag.itinerary-tag.findOne',
    'api::tag.tag.find',
    'api::tag.tag.findOne',
    'api::waypoint.waypoint.find',
    'api::waypoint.waypoint.findOne',
  ],
  authenticated: [
    'api::activity-type.activity-type.find',
    'api::activity-type.activity-type.findOne',
    'api::comment.comment.create',
    'api::comment.comment.delete',
    'api::comment.comment.find',
    'api::comment.comment.findOne',
    'api::comment.comment.update',
    'api::favorite.favorite.create',
    'api::favorite.favorite.delete',
    'api::favorite.favorite.find',
    'api::favorite.favorite.findOne',
    'api::itinerary-tag.itinerary-tag.create',
    'api::itinerary-tag.itinerary-tag.delete',
    'api::itinerary-tag.itinerary-tag.find',
    'api::itinerary-tag.itinerary-tag.findOne',
    'api::itinerary.itinerary.create',
    'api::itinerary.itinerary.delete',
    'api::itinerary.itinerary.find',
    'api::itinerary.itinerary.findOne',
    'api::itinerary.itinerary.mine',
    'api::itinerary.itinerary.update',
    'api::tag.tag.find',
    'api::tag.tag.findOne',
    'api::waypoint.waypoint.create',
    'api::waypoint.waypoint.delete',
    'api::waypoint.waypoint.find',
    'api::waypoint.waypoint.findOne',
    'api::waypoint.waypoint.update',
  ],
};

const managedControllers = [
  'activity-type.activity-type',
  'comment.comment',
  'favorite.favorite',
  'itinerary-tag.itinerary-tag',
  'itinerary.itinerary',
  'tag.tag',
  'waypoint.waypoint',
];

const isManagedAction = (action) => managedControllers.some(
  (controller) => action.startsWith(`api::${controller}.`)
);

const syncRolePermissions = async (strapi, roleType, desiredActions) => {
  const role = await strapi.db.query('plugin::users-permissions.role').findOne({
    where: { type: roleType },
    populate: ['permissions'],
  });

  if (!role) return;

  const desired = new Set(desiredActions);
  const existing = new Map(role.permissions.map((permission) => [permission.action, permission]));

  await Promise.all(
    role.permissions
      .filter(({ action }) => isManagedAction(action) && !desired.has(action))
      .map(({ id }) => strapi.db.query('plugin::users-permissions.permission').delete({ where: { id } }))
  );

  await Promise.all(
    desiredActions
      .filter((action) => !existing.has(action))
      .map((action) => strapi.db.query('plugin::users-permissions.permission').create({
        data: { action, role: role.id },
      }))
  );
};

module.exports = {
  /**
   * An asynchronous register function that runs before
   * your application is initialized.
   *
   * This gives you an opportunity to extend code.
   */
  register(/*{ strapi }*/) {},

  /**
   * An asynchronous bootstrap function that runs before
   * your application gets started.
   *
   * This gives you an opportunity to set up your data model,
   * run jobs, or perform some special logic.
   */
  async bootstrap({ strapi }) {
    await require('./utils/seed').seed(strapi);
    await Promise.all(
      Object.entries(roleActions).map(([role, actions]) => syncRolePermissions(strapi, role, actions))
    );
    await require('./utils/demo-itineraries').seedDemoItineraries(strapi);
  },
};
