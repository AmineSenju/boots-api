'use strict';

/**
 * comment controller
 */

const { createCoreController } = require('@strapi/strapi').factories;
const access = require('../../../utils/content-access');

const uid = 'api::comment.comment';

module.exports = createCoreController(uid, () => ({
  async find(ctx) {
    return access.findManyWithAccess(
      this,
      ctx,
      uid,
      access.relatedItineraryAccessFilter('itineraire', ctx.state.user)
    );
  },

  async findOne(ctx) {
    const comment = await access.findDocument(uid, ctx.params.id, ['itineraire']);
    if (!comment) return ctx.notFound();
    await access.assertItineraryVisible(comment.itineraire.documentId, ctx.state.user);
    return access.findOneResponse(this, ctx, uid);
  },

  async create(ctx) {
    const user = access.requireUser(ctx);
    const input = access.withoutFields(access.requestData(ctx), ['user']);
    await access.assertItineraryVisible(access.relationDocumentId(input.itineraire), user);
    await this.validateInput(input, ctx);
    const data = await this.sanitizeInput(input, ctx);
    return access.createResponse(this, ctx, uid, { ...data, user: user.id });
  },

  async update(ctx) {
    const user = access.requireUser(ctx);
    await access.assertOwned(uid, ctx.params.id, user);
    const input = access.withoutFields(access.requestData(ctx), ['user', 'itineraire']);
    await this.validateInput(input, ctx);
    return access.updateResponse(this, ctx, uid, await this.sanitizeInput(input, ctx));
  },

  async delete(ctx) {
    const user = access.requireUser(ctx);
    await access.assertOwned(uid, ctx.params.id, user);
    return access.deleteResponse(ctx, uid);
  },
}));
