'use strict';

const { createCoreController } = require('@strapi/strapi').factories;

const uid = 'api::activity-type.activity-type';
const publicFields = ['name', 'icon', 'color', 'routing_profile', 'graphhopper_profile'];

module.exports = createCoreController(uid, () => ({
  async find(ctx) {
    await this.validateQuery(ctx);
    const query = await this.sanitizeQuery(ctx);
    query.fields = publicFields;

    const { results, pagination } = await strapi.service(uid).find(query);
    const output = await this.sanitizeOutput(results, ctx);
    return this.transformResponse(output, { pagination });
  },

  async findOne(ctx) {
    await this.validateQuery(ctx);
    const query = await this.sanitizeQuery(ctx);
    query.fields = publicFields;

    const entity = await strapi.service(uid).findOne(ctx.params.id, query);
    if (!entity) return ctx.notFound();

    return this.transformResponse(await this.sanitizeOutput(entity, ctx));
  },
}));
