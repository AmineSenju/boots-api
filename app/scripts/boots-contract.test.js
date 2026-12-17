'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const factory = require('../src/api/routing/services/routing');
const config = { graphhopperUrl: 'https://example.invalid', apiKey: 'server-secret', defaultProfile: 'terrestrial', timeoutMs: 40, maxSnapDistanceM: 500 };
const service = factory({ strapi: { config: { get: () => config }, documents: () => ({ findOne: async ({documentId}) => documentId === 'known' ? { routing_profile: 'mtb' } : null }) } });
const body = {start:[6.6323,46.5197],end:[6.65,46.53],activity_type:'known'};
const path = {distance:12400,time:11100000,ascend:640,descend:610,points:{type:'LineString',coordinates:[[6.6323,46.5197,500],[6.65,46.53,600]]}};
const response = (status, payload) => ({ status, ok:status===200, text:async()=>JSON.stringify(payload) });

test('routing validation, contract, no route, failures and body timeout', async () => {
  const original = global.fetch;
  try {
    for (const input of [{}, {...body,end:undefined}, {...body,start:[181,0]}, {...body,activity_type:'missing'}]) {
      await assert.rejects(service.calculate(input), {name:'ValidationError'});
    }
    global.fetch = async (url, options) => {
      assert.equal(url.searchParams.get('key'),'server-secret');
      const input = JSON.parse(options.body);
      assert.equal(input.elevation,true); assert.equal(input.points_encoded,false);
      assert.equal(input.profile,'terrestrial'); assert.deepEqual(input.points,[body.start,body.end]);
      return response(200,{paths:[path]});
    };
    const routed = await service.calculate(body);
    assert.deepEqual(Object.fromEntries(['route_geometry','distance_km','estimated_duration_min','elevation_gain_m','elevation_loss_m'].map(key => [key,routed[key]])),{route_geometry:path.points,distance_km:12.4,estimated_duration_min:185,elevation_gain_m:640,elevation_loss_m:610});
    assert.equal(routed.technical_difficulty,null);
    assert.equal(routed.physical_difficulty,'moyen');
    assert.equal(routed.difficulty,null);
    assert.equal(routed.has_dangerous_sections,false);
    global.fetch = async (url, options) => { assert.equal(JSON.parse(options.body).profile,'terrestrial'); return response(200,{paths:[path]}); };
    await service.calculate({...body,activity_type:undefined});
    for (const payload of [{paths:[]},{message:'Cannot find point 0'}]) {
      global.fetch = async () => response(payload.paths ? 200 : 400,payload);
      await assert.rejects(service.calculate(body), {name:'NotFoundError'});
    }
    global.fetch = async () => response(200,{paths:[{...path,snapped_waypoints:{coordinates:[[6.5,46.4],[6.65,46.53]]}}]});
    await assert.rejects(service.calculate(body), {name:'NotFoundError'});
    global.fetch = async () => response(200,{paths:[{...path,details:{road_environment:[[0,1,'ferry']]}}]});
    await assert.rejects(service.calculate(body), {name:'NotFoundError'});
    global.fetch = async () => response(200,{paths:[{...path,details:{hike_rating:[[0,999,3]]}}]});
    await assert.rejects(service.calculate(body), {name:'GraphHopperUpstreamError'});
    for (const status of [401,429,500,503]) {
      global.fetch = async () => response(status,{message:'secret'});
      await assert.rejects(service.calculate(body), {name:'GraphHopperUpstreamError'});
    }
    global.fetch = async () => ({ok:true,status:200,text:async()=>'<html>'});
    await assert.rejects(service.calculate(body), {name:'GraphHopperUpstreamError'});
    global.fetch = async (url,{signal}) => ({ok:true,status:200,text:()=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('timeout'))))});
    await assert.rejects(service.calculate(body), {name:'GraphHopperUpstreamError'});
    assert.throws(()=>service.normalizeGeometry({type:'LineString',coordinates:[[6,46],[7,47]]}), {name:'GraphHopperUpstreamError'});
  } finally { global.fetch = original; }
});

test('tag seed is idempotent and does not recreate retired activities',async()=>{
  const rows = new Map(); let next=0;
  const strapi = { documents: uid => ({
    findFirst: async ({filters}) => rows.get(uid+filters.name),
    create: async ({data}) => rows.set(uid+data.name,{...data,documentId:String(++next)}),
    update: async () => {throw Error('unexpected update');},
  }) };
  const {seed} = require('../src/utils/seed');
  await seed(strapi); const before=JSON.stringify([...rows]); await seed(strapi);
  assert.equal(rows.size,3); assert.equal(JSON.stringify([...rows]),before);
});

test('difficulty uses the highest recorded SAC grade and preserves unknowns', () => {
  const { routeDifficulty } = require('../src/utils/route-difficulty');
  assert.deepEqual(routeDifficulty({}), {difficulty:null,hiking_grade:null});
  assert.deepEqual(routeDifficulty({hike_rating:[[0,1,0]]}), {difficulty:null,hiking_grade:null});
  for (let grade=1; grade<=6; grade++) {
    assert.deepEqual(routeDifficulty({hike_rating:[[0,1,1],[1,2,grade]]}), {
      difficulty:grade===1?'facile':grade<=3?'moyen':'difficile', hiking_grade:`T${grade}`,
    });
  }
  assert.deepEqual(routeDifficulty({hike_rating:[[0,4,2],[4,5,5],[5,9,1]]}), {difficulty:'difficile',hiking_grade:'T5'});
});

test('access rules for guests and owners',()=>{
  const access = require('../src/utils/content-access');
  assert.deepEqual(access.itineraryAccessFilter(null),{is_public:true});
  assert.deepEqual(access.itineraryAccessFilter({id:7}),{$or:[{is_public:true},{user:{id:7}}]});
  assert.throws(()=>access.requireUser({state:{}}),{name:'UnauthorizedError'});
});
