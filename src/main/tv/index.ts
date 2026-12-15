/** Télévision : service choisi, chaînes lues par les sources des plugins (P5-06), portail web d'un service. */
export { createTv, type Tv } from './service.ts';
export { createTvGuide, GUIDE_CACHE, type GuideSource, type TvGuide, type TvGuideDeps } from './guide.ts';
export { activeTvService, tvLocationKey, tvLocations } from './locations.ts';
export type * from './types.ts';
