'use strict';

const { createCoreController } = require('@strapi/strapi').factories;
const access = require('../../../utils/content-access');

const uid = 'api::waypoint.waypoint';

module.exports = createCoreController(uid, () => ({
  async find(ctx) {
    return access.findManyWithAccess(
      this,
      ctx,
      uid,
      access.relatedItineraryAccessFilter('itinerary', ctx.state.user)
    );
  },

  async findOne(ctx) {
    const waypoint = await access.findDocument(uid, ctx.params.id, ['itinerary']);
    if (!waypoint) return ctx.notFound();
    await access.assertItineraryVisible(waypoint.itinerary.documentId, ctx.state.user);
    return access.findOneResponse(this, ctx, uid);
  },

  async create(ctx) {
    const user = access.requireUser(ctx);
    const input = access.requestData(ctx);
    await access.assertItineraryOwned(access.relationDocumentId(input.itinerary), user);
    await this.validateInput(input, ctx);
    return access.createResponse(this, ctx, uid, await this.sanitizeInput(input, ctx));
  },

  async update(ctx) {
    const user = access.requireUser(ctx);
    const waypoint = await access.findDocument(uid, ctx.params.id, ['itinerary']);
    if (!waypoint) return ctx.notFound();
    await access.assertItineraryOwned(waypoint.itinerary.documentId, user);
    const input = access.withoutFields(access.requestData(ctx), ['itinerary']);
    await this.validateInput(input, ctx);
    return access.updateResponse(this, ctx, uid, await this.sanitizeInput(input, ctx));
  },

  async delete(ctx) {
    const user = access.requireUser(ctx);
    const waypoint = await access.findDocument(uid, ctx.params.id, ['itinerary']);
    if (!waypoint) return ctx.notFound();
    await access.assertItineraryOwned(waypoint.itinerary.documentId, user);
    return access.deleteResponse(ctx, uid);
  },
}));
