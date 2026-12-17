'use strict';

const { createCoreController } = require('@strapi/strapi').factories;
const { errors } = require('@strapi/utils');
const access = require('../../../utils/content-access');

const uid = 'api::favorite.favorite';

module.exports = createCoreController(uid, () => ({
  async find(ctx) {
    const user = access.requireUser(ctx);
    return access.findManyWithAccess(this, ctx, uid, { user: { id: user.id } });
  },

  async findOne(ctx) {
    const user = access.requireUser(ctx);
    await access.assertOwned(uid, ctx.params.id, user);
    return access.findOneResponse(this, ctx, uid);
  },

  async create(ctx) {
    const user = access.requireUser(ctx);
    const input = access.withoutFields(access.requestData(ctx), ['user']);
    const itineraryId = access.relationDocumentId(input.itinerary);
    await access.assertItineraryVisible(itineraryId, user);

    const duplicate = await strapi.db.query(uid).findOne({
      where: { user: { id: user.id }, itinerary: { documentId: itineraryId } },
    });
    if (duplicate) throw new errors.ApplicationError('Itinerary is already in favorites');

    await this.validateInput(input, ctx);
    const data = await this.sanitizeInput(input, ctx);
    return access.createResponse(this, ctx, uid, { ...data, user: user.id });
  },

  async delete(ctx) {
    const user = access.requireUser(ctx);
    await access.assertOwned(uid, ctx.params.id, user);
    return access.deleteResponse(ctx, uid);
  },
}));
