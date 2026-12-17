'use strict';

const { errors } = require('@strapi/utils');

const { ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } = errors;

const requireUser = (ctx) => {
  if (!ctx.state.user) {
    throw new UnauthorizedError('Authentication required');
  }

  return ctx.state.user;
};

const requestData = (ctx) => {
  const data = ctx.request.body?.data;

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new ValidationError('Missing "data" payload in the request body');
  }

  return data;
};

const withoutFields = (data, fields) => Object.fromEntries(
  Object.entries(data).filter(([key]) => !fields.includes(key))
);

const relationDocumentId = (value) => {
  if (typeof value === 'string' || typeof value === 'number') {
    return String(value);
  }

  if (value && typeof value === 'object') {
    if (value.documentId || value.id) {
      return String(value.documentId || value.id);
    }

    const connected = Array.isArray(value.connect) ? value.connect[0] : value.connect;
    if (connected) {
      return relationDocumentId(connected);
    }
  }

  throw new ValidationError('A related documentId is required');
};

const andFilter = (clientFilter, accessFilter) => {
  if (!clientFilter || Object.keys(clientFilter).length === 0) {
    return accessFilter;
  }

  return { $and: [clientFilter, accessFilter] };
};

const itineraryAccessFilter = (user) => user
  ? { $or: [{ is_public: true }, { user: { id: user.id } }] }
  : { is_public: true };

const relatedItineraryAccessFilter = (relationName, user) => user
  ? {
      $or: [
        { [relationName]: { is_public: true } },
        { [relationName]: { user: { id: user.id } } },
      ],
    }
  : { [relationName]: { is_public: true } };

const findManyWithAccess = async (controller, ctx, uid, accessFilter) => {
  await controller.validateQuery(ctx);
  const query = await controller.sanitizeQuery(ctx);
  query.filters = andFilter(query.filters, accessFilter);

  const { results, pagination } = await strapi.service(uid).find(query);
  const output = await controller.sanitizeOutput(results, ctx);

  return controller.transformResponse(output, { pagination });
};

const findOneResponse = async (controller, ctx, uid) => {
  await controller.validateQuery(ctx);
  const query = await controller.sanitizeQuery(ctx);
  const entity = await strapi.service(uid).findOne(ctx.params.id, query);

  if (!entity) {
    throw new NotFoundError();
  }

  return controller.transformResponse(await controller.sanitizeOutput(entity, ctx));
};

const createResponse = async (controller, ctx, uid, data, queryChanges = {}) => {
  await controller.validateQuery(ctx);
  const query = { ...await controller.sanitizeQuery(ctx), ...queryChanges };
  const entity = await strapi.service(uid).create({ ...query, data });

  ctx.status = 201;
  return controller.transformResponse(await controller.sanitizeOutput(entity, ctx));
};

const updateResponse = async (controller, ctx, uid, data, queryChanges = {}) => {
  await controller.validateQuery(ctx);
  const query = { ...await controller.sanitizeQuery(ctx), ...queryChanges };
  const entity = await strapi.service(uid).update(ctx.params.id, { ...query, data });

  if (!entity) {
    throw new NotFoundError();
  }

  return controller.transformResponse(await controller.sanitizeOutput(entity, ctx));
};

const deleteResponse = async (ctx, uid) => {
  const entity = await strapi.service(uid).delete(ctx.params.id);

  if (!entity) {
    throw new NotFoundError();
  }

  ctx.status = 204;
};

const findDocument = (uid, documentId, populate = []) => strapi.db.query(uid).findOne({
  where: { documentId },
  populate,
});

const assertItineraryVisible = async (documentId, user) => {
  const itinerary = await findDocument('api::itinerary.itinerary', documentId, ['user']);

  if (!itinerary) {
    throw new NotFoundError('Itinerary not found');
  }

  if (!itinerary.is_public && itinerary.user?.id !== user?.id) {
    throw new NotFoundError('Itinerary not found');
  }

  return itinerary;
};

const assertItineraryOwned = async (documentId, user) => {
  const itinerary = await findDocument('api::itinerary.itinerary', documentId, ['user']);

  if (!itinerary) {
    throw new NotFoundError('Itinerary not found');
  }

  if (itinerary.user?.id !== user.id) {
    throw new NotFoundError('Itinerary not found');
  }

  return itinerary;
};

const assertOwned = async (uid, documentId, user, userRelation = 'user') => {
  const entity = await findDocument(uid, documentId, [userRelation]);

  if (!entity) {
    throw new NotFoundError();
  }

  if (entity[userRelation]?.id !== user.id) {
    throw new ForbiddenError('You do not own this resource');
  }

  return entity;
};

module.exports = {
  assertItineraryOwned,
  assertItineraryVisible,
  assertOwned,
  createResponse,
  deleteResponse,
  findDocument,
  findManyWithAccess,
  findOneResponse,
  itineraryAccessFilter,
  relatedItineraryAccessFilter,
  relationDocumentId,
  requestData,
  requireUser,
  updateResponse,
  withoutFields,
};
