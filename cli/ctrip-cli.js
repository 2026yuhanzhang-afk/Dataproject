#!/usr/bin/env node
/**
 * 携程商旅 CLI（本地差旅适配器）
 * 能力：航班查询 / 机票预订 / 宾馆查询 / 宾馆预订 / 开票 / 订单查询
 */
import { runTravelCli } from './lib/travel-cli.js';

runTravelCli('ctrip');
