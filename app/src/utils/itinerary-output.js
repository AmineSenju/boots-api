'use strict';

// Enrich after sanitization. Batch only public author metadata, never populate private users in API output.
const withPublicAuthor = async (strapi, response) => {
  if (!response?.data) return response;
  const rows = Array.isArray(response.data) ? response.data : [response.data];
  if (!rows.length) return response;
  const ids = rows.map(row => row.documentId).filter(Boolean);
  const metadata = await strapi.db.query('api::itinerary.itinerary').findMany({
    where: { documentId: { $in: ids }, is_public: true },
    select: ['id', 'documentId'], populate: { user: { select: ['username'] } },
  });
  const authors = new Map(metadata.map(row => [row.documentId, row.user ? { username: row.user.username } : null]));
  const counts = new Map();
  if (metadata.length) {
    const join = strapi.db.metadata.get('api::favorite.favorite').attributes.itinerary.joinTable;
    const groups = await strapi.db.connection(join.name)
      .select({ itinerary_id: join.inverseJoinColumn.name })
      .whereIn(join.inverseJoinColumn.name, metadata.map(row => row.id))
      .groupBy(join.inverseJoinColumn.name)
      .count({ count: join.joinColumn.name });
    const byId = new Map(groups.map(group => [Number(group.itinerary_id), Number(group.count)]));
    for (const row of metadata) counts.set(row.documentId, byId.get(row.id) || 0);
  }
  for (const row of rows) {
    delete row.user;
    delete row.author;
    delete row.favorites_count;
    if (authors.has(row.documentId)) {
      row.author = authors.get(row.documentId);
      row.favorites_count = counts.get(row.documentId) || 0;
    }
  }
  return response;
};

module.exports = { withPublicAuthor };
