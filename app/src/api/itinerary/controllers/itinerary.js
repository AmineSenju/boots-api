'use strict';

const { createCoreController } = require('@strapi/strapi').factories;
const access = require('../../../utils/content-access');
const { withPublicAuthor } = require('../../../utils/itinerary-output');
const { DERIVED_FIELDS } = require('../../../utils/itinerary-map');

const uid = 'api::itinerary.itinerary';

const readonlyFields = ['user', 'author', 'favorites_count', 'demo_key', ...DERIVED_FIELDS];

module.exports = createCoreController(uid, ({ strapi }) => ({
  async find(ctx) {
    return withPublicAuthor(strapi, await access.findManyWithAccess(this, ctx, uid, access.itineraryAccessFilter(ctx.state.user)));
  },

  async findOne(ctx) {
    await access.assertItineraryVisible(ctx.params.id, ctx.state.user);
    return withPublicAuthor(strapi, await access.findOneResponse(this, ctx, uid));
  },

  async mine(ctx) {
    const user = access.requireUser(ctx);
    return withPublicAuthor(strapi, await access.findManyWithAccess(this, ctx, uid, { user: { id: user.id } }));
  },

  async create(ctx) {
    const user = access.requireUser(ctx);
    const input = access.withoutFields(access.requestData(ctx), readonlyFields);
    await this.validateInput(input, ctx);
    const data = await this.sanitizeInput(input, ctx);

    return withPublicAuthor(strapi, await access.createResponse(this, ctx, uid, { ...data, user: user.id }));
  },

  async update(ctx) {
    const user = access.requireUser(ctx);
    await access.assertItineraryOwned(ctx.params.id, user);
    const input = access.withoutFields(access.requestData(ctx), readonlyFields);
    await this.validateInput(input, ctx);
    const data = await this.sanitizeInput(input, ctx);

    return withPublicAuthor(strapi, await access.updateResponse(this, ctx, uid, data));
  },

  async delete(ctx) {
    const user = access.requireUser(ctx);
    await access.assertItineraryOwned(ctx.params.id, user);
    return access.deleteResponse(ctx, uid);
  },
}));
