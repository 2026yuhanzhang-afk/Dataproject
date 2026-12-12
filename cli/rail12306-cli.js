#!/usr/bin/env node
/**
 * 铁路 12306 CLI（本地差旅适配器）
 * 能力：高铁票查询 / 高铁票预订 / 开票 / 订单查询
 */
import { runTravelCli } from './lib/travel-cli.js';

runTravelCli('rail12306');
