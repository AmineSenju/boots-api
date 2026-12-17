'use strict';

const createGoogleAuth = require('../../utils/google-auth');

module.exports = (plugin) => {
  const createAuth = plugin.controllers.auth;
  plugin.controllers.auth = ({ strapi }) => {
    const auth = createAuth({ strapi });
    const google = createGoogleAuth(strapi);

    return {
      ...auth,
      async connect(ctx, next) {
        const path = ctx.path.replace(/\/$/, '');
        if (path.endsWith('/connect/google')) return google.start(ctx);
        if (path.endsWith('/connect/google/callback')) return google.complete(ctx);
        return auth.connect(ctx, next);
      },
      async callback(ctx) {
        if (ctx.params.provider === 'google') return google.exchange(ctx);
        if (!ctx.params.provider && ctx.method === 'POST') {
          await google.checkLocalAccount(ctx);
        }
        return auth.callback(ctx);
      },
    };
  };
  return plugin;
};
