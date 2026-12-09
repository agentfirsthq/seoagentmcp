import { aiAnswersShift } from './ai-answers-shift.ts';
import { aiCrawlerBlocked } from './ai-crawler-blocked.ts';
import { competitorRise } from './competitor-rise.ts';
import { ctrDrop } from './ctr-drop.ts';
import { deindexed } from './deindexed.ts';
import { demandDrop } from './demand-drop.ts';
import { googleUpdate } from './google-update.ts';
import { ownChange } from './own-change.ts';
import { positionLoss } from './position-loss.ts';
import { queryMix } from './query-mix.ts';
import { seasonality } from './seasonality.ts';
import { sitewide } from './sitewide.ts';
import { technical } from './technical.ts';

export const RULES = [
  googleUpdate,
  seasonality,
  positionLoss,
  ctrDrop,
  ownChange,
  deindexed,
  technical,
  demandDrop,
  sitewide,
  queryMix,
  aiAnswersShift,
  aiCrawlerBlocked,
  competitorRise,
];
