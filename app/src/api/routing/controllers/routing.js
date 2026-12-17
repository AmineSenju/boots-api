'use strict';
const { difficultyLevels } = require('../../../utils/route-difficulty');

module.exports = ({ strapi }) => ({
  async difficulties(ctx) {
    ctx.body = {
      data: difficultyLevels,
      meta: {
        hiking_grades_describe: 'technical_difficulty',
        difficulty_describes: 'overall_technical_and_physical_difficulty',
        physical_thresholds: { easy_max_duration_min: 120, easy_max_elevation_gain_m: 300, medium_max_duration_min: 300, medium_max_elevation_gain_m: 1000 },
        warning_grades: ['T3', 'T4'], critical_grades: ['T5', 'T6'],
      },
    };
  },
  async calculate(ctx) {
    try {
      ctx.body = { data: await strapi.service('api::routing.routing').calculate(ctx.request.body) };
    } catch (error) {
      if (error.name === 'GraphHopperUpstreamError') {
        strapi.log.error('GraphHopper routing failed');
        ctx.status = 502;
        ctx.body = {
          data: null,
          error: {
            status: 502,
            name: 'BadGatewayError',
            message: error.message,
            details: {},
          },
        };
        return;
      }

      throw error;
    }
  },
});
