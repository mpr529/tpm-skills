#!/usr/bin/env node

// bin/initiative.js
import * as fs from "node:fs/promises";
import { homedir } from "node:os";

// src/cache.ts
import { createHash } from "node:crypto";
import { join } from "node:path";
var CACHE_FORMAT = 1;
var DEFAULT_CACHE_TTL_SECONDS = 600;
var LOCK_STALE_MS = 2 * 60 * 1e3;
var LOCK_WAIT_MS = 60 * 1e3;
var LOCK_POLL_MS = 250;
function cacheTtlMs(env) {
  const raw = String(env["INITIATIVE_CACHE_TTL"] ?? "").trim();
  if (raw === "") return DEFAULT_CACHE_TTL_SECONDS * 1e3;
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds < 0) return DEFAULT_CACHE_TTL_SECONDS * 1e3;
  return Math.floor(seconds * 1e3);
}
function cacheDir(env, homeDir) {
  const xdg = String(env["XDG_CACHE_HOME"] || "").trim();
  if (xdg.startsWith("/")) return join(xdg, "initiative-cli");
  return join(homeDir, ".cache", "initiative-cli");
}
function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}
function cacheKey({
  baseUrl,
  authorization,
  op,
  input,
  version
}) {
  return sha256(
    JSON.stringify([CACHE_FORMAT, version, baseUrl, sha256(authorization), op, input ?? null])
  );
}
function parseEntry(text) {
  if (!text) return null;
  let entry;
  try {
    entry = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof entry !== "object" || entry === null || !("format" in entry) || entry.format !== CACHE_FORMAT || !("fetchedAt" in entry) || typeof entry.fetchedAt !== "number" || !Number.isFinite(entry.fetchedAt) || !("value" in entry)) {
    return null;
  }
  return { format: CACHE_FORMAT, fetchedAt: entry.fetchedAt, value: entry.value };
}
function isFresh(entry, now, ttlMs) {
  return entry.fetchedAt <= now && now - entry.fetchedAt < ttlMs;
}
function errorCode(err) {
  return typeof err === "object" && err !== null && "code" in err && err.code != null ? String(err.code) : "";
}
function createFileStore({
  fs: fs2,
  dir,
  now = Date.now,
  pid = 0,
  random = Math.random
}) {
  const entryPath = (key) => join(dir, key + ".json");
  const lockPath = (key) => join(dir, key + ".lock");
  const ensureDir = () => fs2.mkdir(dir, { recursive: true, mode: 448 });
  async function tryLock(key, token) {
    try {
      await fs2.writeFile(lockPath(key), token, { mode: 384, flag: "wx" });
      return true;
    } catch (err) {
      if (errorCode(err) !== "EEXIST") throw err;
      return false;
    }
  }
  return {
    async read(key) {
      try {
        return await fs2.readFile(entryPath(key), "utf8");
      } catch (err) {
        if (errorCode(err) === "ENOENT") return null;
        throw err;
      }
    },
    async write(key, text) {
      await ensureDir();
      const tmp = join(dir, `${key}.${pid}.${now()}.tmp`);
      await fs2.writeFile(tmp, text, { mode: 384 });
      await fs2.rename(tmp, entryPath(key));
    },
    async lock(key) {
      await ensureDir();
      const token = `${pid}-${now()}-${random().toString(36).slice(2)}`;
      let held = await tryLock(key, token);
      if (!held) {
        const stat = await fs2.stat(lockPath(key)).catch(() => null);
        if (stat && now() - stat.mtimeMs < LOCK_STALE_MS) return null;
        await fs2.unlink(lockPath(key)).catch(() => {
        });
        held = await tryLock(key, token);
        if (!held) return null;
      }
      return async () => {
        const current = await fs2.readFile(lockPath(key), "utf8").catch(() => null);
        if (current === token) await fs2.unlink(lockPath(key)).catch(() => {
        });
      };
    }
  };
}
async function quietly(work, fallback) {
  try {
    return await work();
  } catch {
    return fallback;
  }
}
function withCache(client, {
  store,
  ttlMs,
  fresh = false,
  baseUrl,
  authorization,
  version,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
}) {
  const startedAt = now();
  const reads = [];
  async function readFresh(key, after) {
    const entry = parseEntry(await quietly(() => store.read(key), null));
    return entry && isFresh(entry, now(), ttlMs) && entry.fetchedAt >= after ? entry : null;
  }
  function served(hit, fetchedAt, value) {
    reads.push({ hit, fetchedAt });
    return value;
  }
  async function cached(op, input, fetch2) {
    const key = cacheKey({ baseUrl, authorization, op, input, version });
    const after = fresh ? startedAt : -Infinity;
    if (!fresh) {
      const entry = await readFresh(key, after);
      if (entry) return served(true, entry.fetchedAt, entry.value);
    }
    let release = await quietly(() => store.lock(key), null);
    if (!release) {
      const deadline = now() + LOCK_WAIT_MS;
      while (!release && now() < deadline) {
        await sleep(LOCK_POLL_MS);
        const entry = await readFresh(key, after);
        if (entry) return served(true, entry.fetchedAt, entry.value);
        release = await quietly(() => store.lock(key), null);
      }
    }
    try {
      const entry = await readFresh(key, after);
      if (entry) return served(true, entry.fetchedAt, entry.value);
      const value = await fetch2();
      const fetchedAt = now();
      const text = JSON.stringify({ format: CACHE_FORMAT, fetchedAt, value });
      await quietly(() => store.write(key, text), void 0);
      return served(false, fetchedAt, value);
    } finally {
      if (release) await quietly(release, void 0);
    }
  }
  return {
    client: {
      myself: () => cached("myself", null, () => client.myself()),
      searchAll: (input) => cached("searchAll", input, () => client.searchAll(input))
    },
    info() {
      if (!reads.length) return null;
      const oldest = Math.min(...reads.map((r) => r.fetchedAt));
      return { hit: reads.every((r) => r.hit), fetchedAt: new Date(oldest).toISOString() };
    }
  };
}

// src/run.ts
import { readFileSync } from "node:fs";

// ../../packages/jira-parsers/src/pillars.ts
var DEFAULT_PILLARS = [
  { id: "financial-reporting", name: "Financial Reporting", labels: ["fr"] },
  { id: "sustainability", name: "Sustainability", labels: ["sm"] },
  { id: "reports-productivity", name: "Reports & Productivity", labels: ["RP"] },
  { id: "data-foundation", name: "Data Foundation", labels: ["data_foundation"] },
  { id: "ai-automation", name: "AI & Automation", labels: ["ai-automation"] },
  { id: "frameworks", name: "Frameworks", labels: ["frameworks"] },
  { id: "platops", name: "Platform Operations", labels: ["PlatOps"] },
  { id: "pt-operations", name: "P&T Operations", labels: ["ptops"] }
];
var GROWTH_LABELS = ["grc", "growth_solutions"];
function lower(value) {
  return String(value).toLowerCase();
}
function hasAnyLabel(labels, wanted) {
  if (!labels || !labels.length || !wanted || !wanted.length) return false;
  const want = wanted.map(lower);
  return labels.some((label) => want.indexOf(lower(label)) >= 0);
}
function isGrowth(labels) {
  return hasAnyLabel(labels, GROWTH_LABELS);
}
function pillarsByName(definitions) {
  return (definitions || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name), "en", { sensitivity: "base" }));
}
function pillarNamesFor(labels, definitions) {
  return pillarsByName(definitions).filter((pillar) => hasAnyLabel(labels, pillar.labels)).map((pillar) => pillar.name);
}
function findPillar(definitions, value) {
  const want = lower(value || "").trim();
  if (!want) return null;
  return (definitions || []).find(
    (pillar) => lower(pillar.id) === want || lower(pillar.name).trim() === want
  ) || null;
}
function pillarsByKey(initiatives, epics, opts) {
  const definitions = opts && opts.definitions || DEFAULT_PILLARS;
  const map = {};
  const byInitiative = /* @__PURE__ */ new Map();
  (initiatives || []).forEach((issue) => {
    const names = pillarNamesFor(opts.labelsOf(issue), definitions);
    byInitiative.set(issue.key, names);
    map[issue.key] = names;
  });
  (epics || []).forEach((issue) => {
    const inherited = [];
    opts.parentKeysOf(issue).forEach((parentKey) => {
      (byInitiative.get(parentKey) || []).forEach((name) => {
        if (inherited.indexOf(name) === -1) inherited.push(name);
      });
    });
    map[issue.key] = inherited.length ? pillarsByName(inherited.map((name) => ({ name }))).map((p) => p.name) : pillarNamesFor(opts.labelsOf(issue), definitions);
  });
  return map;
}

// ../../packages/cone-math/src/list.ts
function itemAt_(items, index) {
  const item = items[index];
  if (item === void 0)
    throw new Error("No item at index " + index + " (length " + items.length + ").");
  return item;
}
function present_(value, what) {
  if (value === null || value === void 0) throw new Error("Expected " + what + " to be set.");
  return value;
}
function firstOf_(items) {
  return itemAt_(items, 0);
}
function lastOf_(items) {
  return itemAt_(items, items.length - 1);
}

// ../../packages/cone-math/src/api-helpers.ts
function pickStartDate(result2) {
  if (result2.scopeHistory && result2.scopeHistory.length > 0) {
    return firstOf_(result2.scopeHistory).date;
  }
  if (result2.historical && result2.historical.length > 0) {
    return firstOf_(result2.historical).date;
  }
  return null;
}
function shapeConeResponse(result2, input, inputType) {
  const ends = result2.estimatedCompletionDates || {};
  return {
    ok: true,
    input,
    inputType,
    epicKey: inputType === "epic" ? result2.epicId || null : null,
    epicName: result2.epicName || null,
    epicSummary: result2.epicSummary || null,
    rootEpics: result2.rootEpics || null,
    startDate: pickStartDate(result2),
    earliestEnd: ends.optimistic || null,
    averageEnd: ends.average || null,
    latestEnd: ends.pessimistic || null,
    totalPoints: result2.totalPoints,
    completedPoints: result2.completedPoints,
    ticketCount: result2.ticketCount,
    ...result2.unpointedCount !== void 0 && { unpointedCount: result2.unpointedCount },
    ...result2.unpointedAverage !== void 0 && { unpointedAverage: result2.unpointedAverage },
    velocity: result2.velocity || null,
    truncationWarning: result2.truncationWarning || null,
    truncationError: result2.truncationError || null,
    skippedDependencyEpics: result2.skippedDependencyEpics || null
  };
}

// ../../packages/business-days/src/business-days.ts
var DAY_MS = 864e5;
function utcDayNumber(date) {
  return Math.floor(date.getTime() / DAY_MS);
}
function calculateBusinessDays(startDate, endDate) {
  const start = new Date(startDate ?? NaN);
  const end = new Date(endDate ?? NaN);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return 0;
  const first = utcDayNumber(start);
  const last = utcDayNumber(end);
  let count = 0;
  for (let day = first; day <= last; day++) {
    const dayOfWeek = ((day + 4) % 7 + 7) % 7;
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      count++;
    }
  }
  return count;
}
function addBusinessDays(startDate, businessDaysToAdd) {
  const result2 = new Date(startDate);
  let daysAdded = 0;
  while (daysAdded < businessDaysToAdd) {
    result2.setUTCDate(result2.getUTCDate() + 1);
    const dayOfWeek = result2.getUTCDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      daysAdded++;
    }
  }
  return result2;
}

// ../../packages/cone-math/src/burnup-dates.ts
function ticketDateKey(isoOrDate) {
  if (!isoOrDate) return null;
  return new Date(isoOrDate).toISOString().slice(0, 10);
}
function normalizeDayKey(value) {
  const m = String(value || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/);
  if (!m) return null;
  const year = m[0].slice(0, 4);
  const month = m[0].slice(5, 7);
  const day = m[0].slice(8, 10);
  const date = new Date(Date.UTC(+year, +month - 1, +day));
  return date.getUTCFullYear() === +year && date.getUTCMonth() === +month - 1 && date.getUTCDate() === +day ? year + "-" + month + "-" + day : null;
}
function dayStartUtc(value) {
  const key = normalizeDayKey(value);
  return key ? /* @__PURE__ */ new Date(key + "T00:00:00.000Z") : void 0;
}
function todayUtcDay() {
  const now = /* @__PURE__ */ new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}
function parseSnapshotDateKey(asOfDateStr) {
  if (asOfDateStr === null || asOfDateStr === void 0) return null;
  const s = String(asOfDateStr).trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[0].slice(0, 10) : null;
}
function chartEndDateFromSnapshotKey(asOfKey) {
  const m = asOfKey && asOfKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = parseInt(m[0].slice(0, 4), 10);
  const mo = parseInt(m[0].slice(5, 7), 10) - 1;
  const d = parseInt(m[0].slice(8, 10), 10);
  return new Date(Date.UTC(y, mo, d, 12, 0, 0, 0));
}
function applyAsOfSnapshot(tickets, asOfKey) {
  if (!asOfKey) {
    return { tickets: [], totalPoints: 0 };
  }
  const filtered = [];
  let totalPoints = 0;
  const list = tickets || [];
  for (let i = 0; i < list.length; i++) {
    const t = itemAt_(list, i);
    const createdKey = ticketDateKey(t.created);
    if (!createdKey || createdKey > asOfKey) continue;
    const copy = Object.assign({}, t);
    if (copy.isComplete && copy.resolutionDate) {
      const resKey = ticketDateKey(copy.resolutionDate);
      if (resKey !== null && resKey > asOfKey) {
        copy.isComplete = false;
        copy.resolutionDate = null;
      }
    }
    totalPoints += copy.points || 0;
    filtered.push(copy);
  }
  return { tickets: filtered, totalPoints };
}

// ../../packages/cone-math/src/burnup-calculator.ts
function calculateBurnupFromTickets(tickets, totalPoints, startDate, chartEndDate) {
  const completedTickets = [];
  let earliestDate = null;
  let preFilterPoints = 0;
  if (startDate) {
    for (const ticket of tickets) {
      if (ticket.isComplete && ticket.resolutionDate && ticket.points > 0) {
        const resolutionDate = new Date(ticket.resolutionDate);
        if (resolutionDate < startDate) {
          preFilterPoints += ticket.points;
        }
      }
    }
  }
  for (const ticket of tickets) {
    if (ticket.isComplete && ticket.resolutionDate && ticket.points > 0) {
      const resolutionDate = new Date(ticket.resolutionDate);
      if (!earliestDate || resolutionDate < earliestDate) {
        earliestDate = resolutionDate;
      }
      if (!startDate || resolutionDate >= startDate) {
        completedTickets.push({
          key: ticket.key,
          points: ticket.points,
          resolutionDate
        });
      }
    }
  }
  completedTickets.sort((a, b) => a.resolutionDate.getTime() - b.resolutionDate.getTime());
  const ticketsByDate = /* @__PURE__ */ new Map();
  for (const ticket of completedTickets) {
    const dateKey = ticket.resolutionDate.toISOString().slice(0, 10);
    const day = ticketsByDate.get(dateKey);
    if (day) day.push(ticket);
    else ticketsByDate.set(dateKey, [ticket]);
  }
  const historical = [];
  let cumulativePoints = 0;
  const effectiveStartDate = startDate || earliestDate;
  if (effectiveStartDate && (completedTickets.length > 0 || preFilterPoints > 0)) {
    historical.push({
      date: effectiveStartDate.toISOString(),
      cumulativePoints: preFilterPoints
    });
  }
  const sortedDates = [...ticketsByDate.keys()].sort();
  for (const dateKey of sortedDates) {
    const dayTickets = present_(ticketsByDate.get(dateKey), "tickets for " + dateKey);
    const dayPoints = dayTickets.reduce((sum, t) => sum + t.points, 0);
    cumulativePoints += dayPoints;
    historical.push({
      date: dateKey + "T00:00:00.000Z",
      cumulativePoints: preFilterPoints + cumulativePoints
    });
  }
  if (completedTickets.length > 0 && sortedDates.length > 0) {
    const lastDateKey = lastOf_(sortedDates);
    const endDateIso = (chartEndDate ? new Date(chartEndDate) : todayUtcDay()).toISOString();
    const endKey = endDateIso.slice(0, 10);
    if (endKey > lastDateKey) {
      historical.push({
        date: endDateIso,
        cumulativePoints: preFilterPoints + cumulativePoints
      });
    }
  }
  return {
    historical,
    totalPoints,
    completedPoints: cumulativePoints,
    preFilterPoints,
    effectiveStartDate
  };
}
function calculateScopeHistory(tickets, effectiveStartDate, totalPoints, chartEndDate) {
  if (!effectiveStartDate || !tickets || tickets.length === 0) {
    return [];
  }
  const ticketsWithCreated = tickets.filter((t) => t.points > 0 && t.created);
  if (ticketsWithCreated.length === 0) {
    return [];
  }
  const ticketsByCreatedDate = /* @__PURE__ */ new Map();
  let preStartPoints = 0;
  for (const ticket of ticketsWithCreated) {
    const createdDate = new Date(String(ticket.created));
    createdDate.setUTCHours(0, 0, 0, 0);
    if (createdDate < effectiveStartDate) {
      preStartPoints += ticket.points;
    } else {
      const dateKey = createdDate.toISOString().slice(0, 10);
      const sameDay = ticketsByCreatedDate.get(dateKey);
      ticketsByCreatedDate.set(
        dateKey,
        sameDay === void 0 ? ticket.points : sameDay + ticket.points
      );
    }
  }
  const scopeHistory = [];
  scopeHistory.push({
    date: effectiveStartDate.toISOString(),
    cumulativePoints: preStartPoints
  });
  const sortedDates = [...ticketsByCreatedDate.keys()].sort();
  let cumulativeScope = preStartPoints;
  for (const dateKey of sortedDates) {
    cumulativeScope += present_(ticketsByCreatedDate.get(dateKey), "scope for " + dateKey);
    scopeHistory.push({
      date: dateKey + "T00:00:00.000Z",
      cumulativePoints: cumulativeScope
    });
  }
  const endDateIso = (chartEndDate ? new Date(chartEndDate) : todayUtcDay()).toISOString();
  const endKey = endDateIso.slice(0, 10);
  if (sortedDates.length > 0) {
    const lastDateKey = lastOf_(sortedDates);
    if (endKey > lastDateKey) {
      scopeHistory.push({
        date: endDateIso,
        cumulativePoints: cumulativeScope
      });
    }
  } else {
    scopeHistory.push({
      date: endDateIso,
      cumulativePoints: preStartPoints
    });
  }
  return scopeHistory;
}
function calculateVelocityStats(historical, completedPoints) {
  const DEFAULT_VELOCITY = 1;
  const DEFAULT_STD_DEV = 0.5;
  if (historical.length < 2 || completedPoints <= 0) {
    return { mean: DEFAULT_VELOCITY, stdDeviation: DEFAULT_STD_DEV };
  }
  const firstDate = new Date(firstOf_(historical).date);
  const lastDate = new Date(lastOf_(historical).date);
  const totalBusinessDays = calculateBusinessDays(firstDate, lastDate);
  if (totalBusinessDays <= 0) {
    return { mean: DEFAULT_VELOCITY, stdDeviation: DEFAULT_STD_DEV };
  }
  const mean = completedPoints / totalBusinessDays;
  const velocities = [];
  for (let i = 1; i < historical.length; i++) {
    const prevPoint = itemAt_(historical, i - 1);
    const currPoint = itemAt_(historical, i);
    const prevDate = new Date(prevPoint.date);
    const currDate = new Date(currPoint.date);
    const businessDays = calculateBusinessDays(prevDate, currDate);
    const pointsDiff = currPoint.cumulativePoints - prevPoint.cumulativePoints;
    if (businessDays > 0) {
      velocities.push(pointsDiff / businessDays);
    }
  }
  let stdDeviation = DEFAULT_STD_DEV;
  if (velocities.length > 0) {
    const squaredDiffs = velocities.map((v) => Math.pow(v - mean, 2));
    const variance = squaredDiffs.reduce((sum, sq) => sum + sq, 0) / velocities.length;
    stdDeviation = Math.sqrt(variance);
  }
  return { mean, stdDeviation };
}
function generateProjections(currentPoints, totalPoints, baselinePoints, velocityMean, velocityStdDev, sampleSize, lastDate, effectiveStartDate, customStdError, projectionReferenceDate, allowZeroProgress) {
  const projections = {
    optimistic: [],
    average: [],
    pessimistic: [],
    ideal: []
  };
  if (currentPoints === 0 && !allowZeroProgress || velocityMean <= 0) {
    return projections;
  }
  const exactLastDateString = lastDate;
  const lastDateMidnight = new Date(lastDate);
  lastDateMidnight.setUTCHours(0, 0, 0, 0);
  let projectionCalcDate;
  if (projectionReferenceDate) {
    const ref = new Date(projectionReferenceDate);
    ref.setUTCHours(0, 0, 0, 0);
    projectionCalcDate = ref > lastDateMidnight ? ref : lastDateMidnight;
  } else {
    const today = todayUtcDay();
    projectionCalcDate = today > lastDateMidnight ? today : lastDateMidnight;
  }
  const totalCompletedPoints = baselinePoints + currentPoints;
  const remainingPoints = totalPoints - totalCompletedPoints;
  if (remainingPoints <= 0) {
    return projections;
  }
  const stdError = customStdError !== void 0 && customStdError !== null ? customStdError : velocityStdDev / Math.sqrt(sampleSize);
  const optimisticVelocity = velocityMean + stdError;
  const pessimisticVelocity = Math.max(velocityMean * 0.25, velocityMean - stdError);
  const optimisticBusinessDays = Math.ceil(remainingPoints / optimisticVelocity);
  const averageBusinessDays = Math.ceil(remainingPoints / velocityMean);
  const pessimisticBusinessDays = Math.ceil(remainingPoints / pessimisticVelocity);
  function generateLine(businessDays, velocity) {
    const MAX_POINTS = 15;
    const line = [];
    let points = baselinePoints + currentPoints;
    line.push({
      date: exactLastDateString,
      cumulativePoints: points
    });
    const step = businessDays <= MAX_POINTS ? 1 : Math.ceil(businessDays / MAX_POINTS);
    for (let businessDay = step; businessDay <= businessDays; businessDay += step) {
      const projectedPoints = baselinePoints + currentPoints + velocity * businessDay;
      const projectedDate = addBusinessDays(projectionCalcDate, businessDay);
      line.push({
        date: projectedDate.toISOString(),
        cumulativePoints: Math.min(projectedPoints, totalPoints)
      });
    }
    if (businessDays % step !== 0) {
      const finalDate = addBusinessDays(projectionCalcDate, businessDays);
      line.push({
        date: finalDate.toISOString(),
        cumulativePoints: totalPoints
      });
    }
    return line;
  }
  projections.optimistic = generateLine(optimisticBusinessDays, optimisticVelocity);
  projections.average = generateLine(averageBusinessDays, velocityMean);
  projections.pessimistic = generateLine(pessimisticBusinessDays, pessimisticVelocity);
  if (effectiveStartDate) {
    const idealStart = new Date(effectiveStartDate);
    const averageEndDate = addBusinessDays(new Date(exactLastDateString), averageBusinessDays);
    const totalBusinessDays = calculateBusinessDays(idealStart, averageEndDate);
    const idealVelocity = totalPoints / totalBusinessDays;
    projections.ideal = [];
    let currentIdealDate = new Date(idealStart);
    for (let businessDay = 0; businessDay <= totalBusinessDays; businessDay++) {
      projections.ideal.push({
        date: currentIdealDate.toISOString(),
        cumulativePoints: Math.min(businessDay * idealVelocity, totalPoints)
      });
      if (businessDay < totalBusinessDays) {
        currentIdealDate = addBusinessDays(currentIdealDate, 1);
      }
    }
  }
  return projections;
}
function getLatestDoneResolutionIso(tickets) {
  if (!tickets || tickets.length === 0) return null;
  let maxMs = null;
  for (let i = 0; i < tickets.length; i++) {
    const t = itemAt_(tickets, i);
    if (t.isComplete && t.resolutionDate) {
      const ms = new Date(t.resolutionDate).getTime();
      if (!isNaN(ms) && (maxMs === null || ms > maxMs)) maxMs = ms;
    }
  }
  return maxMs === null ? null : new Date(maxMs).toISOString();
}
function completionDateWhenFullyDone(tickets, historical) {
  let iso = getLatestDoneResolutionIso(tickets);
  if (!iso && historical && historical.length > 0) {
    const last = lastOf_(historical).date;
    if (last) {
      const d = new Date(last);
      iso = isNaN(d.getTime()) ? null : d.toISOString();
    }
  }
  return iso;
}
function calculateCompletionDates(projections) {
  function getLastDate(projection) {
    if (!projection || projection.length === 0) return null;
    return lastOf_(projection).date;
  }
  return {
    optimistic: getLastDate(projections.optimistic),
    average: getLastDate(projections.average),
    pessimistic: getLastDate(projections.pessimistic)
  };
}
function epicLabelFields({ epicName, epicSummary }) {
  return {
    ...epicName !== void 0 && { epicName },
    ...epicSummary !== void 0 && { epicSummary }
  };
}
function unpointedFields({ unpointedAverage, unpointedCount }) {
  return {
    ...unpointedAverage !== void 0 && { unpointedAverage },
    ...unpointedCount !== void 0 && { unpointedCount }
  };
}
function buildEmptyResponse(rawData, ctx) {
  return {
    historical: [],
    totalPoints: ctx.effectiveTotalPoints,
    completedPoints: 0,
    preFilterPoints: ctx.preFilterPoints,
    velocity: { mean: 0, stdDeviation: 0 },
    projections: {
      optimistic: [],
      average: [],
      pessimistic: [],
      ideal: []
    },
    estimatedCompletionDates: {
      optimistic: null,
      average: null,
      pessimistic: null
    },
    ...epicLabelFields(rawData),
    rawTotalPoints: rawData.totalPoints,
    ticketCount: ctx.tickets.length,
    ...unpointedFields(rawData),
    truncationWarning: rawData.truncationWarning || null,
    truncationError: rawData.truncationError || null,
    completeNoResolutionDateCount: ctx.completeNoResolutionDateCount,
    statusChangeDateCount: ctx.statusChangeDateCount,
    doneDateLookupSkippedCount: rawData.doneDateLookupSkippedCount || 0,
    scopeHistory: ctx.scopeHistory,
    epicLinkScopeKeys: rawData.epicLinkScopeKeys || null,
    epicId: rawData.epicId || null,
    rootEpics: rawData.rootEpics || null,
    skippedDependencyEpics: rawData.skippedDependencyEpics || null
  };
}
function buildManualForecastResponse(rawData, options, ctx, velocityMean) {
  let startDate;
  if (ctx.projectionReferenceDate) {
    startDate = new Date(ctx.projectionReferenceDate);
    startDate.setUTCHours(0, 0, 0, 0);
  } else {
    startDate = todayUtcDay();
  }
  const startIso = startDate.toISOString();
  const stdError = options.customStdError !== void 0 && options.customStdError !== null ? options.customStdError : 0;
  const projections = generateProjections(
    0,
    ctx.effectiveTotalPoints,
    ctx.preFilterPoints,
    velocityMean,
    0,
    1,
    startIso,
    null,
    stdError,
    ctx.projectionReferenceDate,
    true
  );
  return {
    ...buildEmptyResponse(rawData, ctx),
    historical: [{ date: startIso, cumulativePoints: ctx.preFilterPoints }],
    manualForecast: true,
    velocity: { mean: velocityMean, stdDeviation: 0 },
    calculatedVelocity: { mean: 0, stdDeviation: 0 },
    projections,
    estimatedCompletionDates: calculateCompletionDates(projections)
  };
}
function buildBurnupResponseFromRaw(rawData, options) {
  const startDateStr = options.startDateStr;
  const asOfKey = parseSnapshotDateKey(options.asOfDateStr);
  let tickets = rawData.tickets;
  let snapshotTotalFromTickets = rawData.totalPoints;
  let chartEndDate = null;
  let projectionReferenceDate = null;
  if (asOfKey) {
    const snap = applyAsOfSnapshot(rawData.tickets, asOfKey);
    tickets = snap.tickets;
    snapshotTotalFromTickets = snap.totalPoints;
    chartEndDate = chartEndDateFromSnapshotKey(asOfKey);
    projectionReferenceDate = chartEndDate;
  }
  const completeNoResolutionDateCount = tickets.filter(
    (t) => t.isComplete && !t.resolutionDate
  ).length;
  const statusChangeDateCount = tickets.filter(
    (t) => t.isComplete && t.resolutionDate && t.resolutionDateSource === "statusChange"
  ).length;
  const startDate = dayStartUtc(startDateStr);
  const effectiveTotalPoints = options.customTotalPoints !== void 0 && options.customTotalPoints !== null ? options.customTotalPoints : snapshotTotalFromTickets;
  let { historical, completedPoints, preFilterPoints, effectiveStartDate } = calculateBurnupFromTickets(tickets, snapshotTotalFromTickets, startDate, chartEndDate);
  if (asOfKey) {
    historical = historical.filter((p) => {
      return present_(ticketDateKey(p.date), "point date") <= asOfKey;
    });
    if (historical.length > 0) {
      completedPoints = Math.max(0, lastOf_(historical).cumulativePoints - (preFilterPoints || 0));
    } else {
      completedPoints = 0;
    }
  }
  let scopeHistory = calculateScopeHistory(
    tickets,
    effectiveStartDate,
    effectiveTotalPoints,
    chartEndDate
  );
  if (asOfKey) {
    scopeHistory = scopeHistory.filter((p) => {
      return present_(ticketDateKey(p.date), "point date") <= asOfKey;
    });
  }
  const customVelocity = options.customVelocity;
  const hasCustomVelocity = customVelocity !== void 0 && customVelocity !== null && customVelocity > 0;
  const nothingDoneInRange = historical.length === 0 || completedPoints === 0;
  if (nothingDoneInRange) {
    const ctx = {
      tickets,
      effectiveTotalPoints,
      preFilterPoints: preFilterPoints || 0,
      projectionReferenceDate,
      completeNoResolutionDateCount,
      statusChangeDateCount,
      scopeHistory
    };
    if (hasCustomVelocity && effectiveTotalPoints - ctx.preFilterPoints > 0) {
      return buildManualForecastResponse(rawData, options, ctx, customVelocity);
    }
    if (historical.length === 0) {
      return buildEmptyResponse(rawData, ctx);
    }
  }
  const calculatedVelocity = calculateVelocityStats(historical, completedPoints);
  const velocityMean = options.customVelocity !== void 0 && options.customVelocity !== null ? options.customVelocity : calculatedVelocity.mean;
  const velocityStdDev = calculatedVelocity.stdDeviation;
  const lastDate = lastOf_(historical).date;
  const effectiveStartDateStr = effectiveStartDate ? effectiveStartDate.toISOString() : "";
  const sampleSize = Math.max(1, historical.length - 1);
  const projections = generateProjections(
    completedPoints,
    effectiveTotalPoints,
    preFilterPoints || 0,
    velocityMean,
    velocityStdDev,
    sampleSize,
    lastDate,
    effectiveStartDateStr,
    options.customStdError,
    projectionReferenceDate
  );
  let estimatedCompletionDates = calculateCompletionDates(projections);
  const totalCompleted = (preFilterPoints || 0) + completedPoints;
  const remainingPoints = effectiveTotalPoints - totalCompleted;
  if (remainingPoints <= 0 && effectiveTotalPoints > 0) {
    const doneIso = completionDateWhenFullyDone(tickets, historical);
    estimatedCompletionDates = {
      optimistic: doneIso,
      average: doneIso,
      pessimistic: doneIso
    };
  }
  const displayHistorical = historical.filter((point, index) => {
    return index > 0 || point.cumulativePoints > 0;
  });
  return {
    historical: displayHistorical,
    totalPoints: effectiveTotalPoints,
    completedPoints,
    preFilterPoints: preFilterPoints || 0,
    velocity: {
      mean: velocityMean,
      stdDeviation: velocityStdDev
    },
    calculatedVelocity,
    projections,
    estimatedCompletionDates,
    ...epicLabelFields(rawData),
    rawTotalPoints: rawData.totalPoints,
    ticketCount: tickets.length,
    ...unpointedFields(rawData),
    truncationWarning: rawData.truncationWarning || null,
    truncationError: rawData.truncationError || null,
    completeNoResolutionDateCount,
    statusChangeDateCount,
    doneDateLookupSkippedCount: rawData.doneDateLookupSkippedCount || 0,
    scopeHistory,
    epicLinkScopeKeys: rawData.epicLinkScopeKeys || null,
    epicId: rawData.epicId || null,
    rootEpics: rawData.rootEpics || null,
    skippedDependencyEpics: rawData.skippedDependencyEpics || null
  };
}

// ../../packages/cone-math/src/tree-helpers.ts
var INITIATIVE_PARENT_LINK_JQL_FIELDS = ['"Parent Link"'];
function isJiraIssueKey(issueKey) {
  return /^[A-Z][A-Z0-9]*-\d+$/i.test(String(issueKey || ""));
}
function isEpicIssueTypeName(issueType) {
  const t = (issueType || "").trim();
  if (!t) return false;
  const lower2 = t.toLowerCase();
  if (lower2 === "epic") return true;
  return /\bepic\b/i.test(t);
}
function isHierarchyPortfolioLinkType(linkType) {
  const s = (linkType || "").toLowerCase().trim();
  if (s === "is parent of" || s === "is child of") return true;
  if (s === "parent" || s === "child") return true;
  if (s === "has parent" || s === "has child") return true;
  if (s === "parent issue" || s === "child issue") return true;
  return false;
}
function isCompositionChildLinkDirectionAndType(direction, typePhrase) {
  const d = (direction || "").toLowerCase().trim();
  const t = (typePhrase || "").toLowerCase().trim();
  if (d === "inward" && t === "is made up of") return true;
  if (d === "outward" && t === "is made up of") return true;
  if (d === "inward" && (t === "partly makes up" || t === "partially makes up")) return true;
  return false;
}
function processLink(link) {
  if (!link || !link.type) return null;
  if (link.type === "Related" || link.type === "relates to") {
    return null;
  }
  return {
    direction: link.direction,
    key: link.targetKey,
    type: link.type,
    id: link.id
  };
}
function mergeEpicNodeLists(epicListA, epicListB) {
  const byId = {};
  const merged = [];
  const push = (n) => {
    if (!n || !n.nodeId || byId[n.nodeId]) {
      return;
    }
    byId[n.nodeId] = true;
    merged.push(n);
  };
  for (const n of epicListA || []) {
    push(n);
  }
  for (const n of epicListB || []) {
    push(n);
  }
  return merged;
}
function isDependencyOnlyChild(childKey, dependencyOnlyKeys, epicChildrenSet) {
  return dependencyOnlyKeys.has(childKey) && !epicChildrenSet.has(childKey);
}
function shouldRecordSkippedDependencyEpic({
  childKey,
  issueType,
  dependencyOnlyKeys,
  epicChildrenSet,
  traversedEpicKeys,
  skippedDependencyEpicKeys
}) {
  if (!isDependencyOnlyChild(childKey, dependencyOnlyKeys, epicChildrenSet)) return false;
  if (!isEpicIssueTypeName(issueType)) return false;
  if (traversedEpicKeys.has(childKey)) return false;
  if (skippedDependencyEpicKeys.has(childKey)) return false;
  return true;
}
function filterSkippedDependencyEpics(entries, dependencyOnlyKeys, epicChildrenSet, traversedEpicKeys) {
  return (entries || []).filter(
    (entry) => entry && dependencyOnlyKeys.has(entry.key) && !epicChildrenSet.has(entry.key) && !traversedEpicKeys.has(entry.key)
  );
}

// ../../packages/cone-math/src/initiative-child-epics.ts
function jqlValue(key) {
  if (isJiraIssueKey(key)) {
    return key;
  }
  return `"${String(key).replace(/(["\\])/g, "\\$1")}"`;
}
function initiativeChildEpicJqlCandidates(initiativeKey) {
  const key = String(initiativeKey || "").trim();
  if (!key) {
    return [];
  }
  return INITIATIVE_PARENT_LINK_JQL_FIELDS.map((field) => ({
    field,
    jql: `${field} = ${jqlValue(key)}`,
    label: `Parent field ${field}`
  }));
}
function linkTargetKeys(node, keep) {
  const links = node && node.links || [];
  const seen = /* @__PURE__ */ Object.create(null);
  const keys = [];
  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    if (!link || !link.type || !keep(link)) {
      continue;
    }
    const key = link.targetKey;
    if (!key || seen[key]) {
      continue;
    }
    seen[key] = true;
    keys.push(key);
  }
  return keys;
}
function compositionChildEpicKeys(node) {
  return linkTargetKeys(
    node,
    (link) => isCompositionChildLinkDirectionAndType(link.direction, link.type)
  );
}
function hierarchyChildEpicKeys(node) {
  return linkTargetKeys(node, (link) => isHierarchyPortfolioLinkType(link.type));
}
function dedupeByNodeId(epics) {
  if (!Array.isArray(epics)) {
    return [];
  }
  const seen = /* @__PURE__ */ Object.create(null);
  const out = [];
  for (let i = 0; i < epics.length; i++) {
    const epicNode = epics[i];
    const key = epicNode && epicNode.nodeId;
    if (!key || seen[key]) {
      continue;
    }
    seen[key] = true;
    out.push(epicNode);
  }
  return out;
}
function selectInitiativeChildEpics(sources) {
  const { parentJqlEpics, queryParentLinkEpics, querySubtaskEpics, queryHierarchyLinkEpics } = sources || {};
  const ordered = [
    ["parent-jql", () => parentJqlEpics || []],
    ["parent-link", queryParentLinkEpics],
    ["subtasks", querySubtaskEpics],
    ["hierarchy", queryHierarchyLinkEpics]
  ];
  for (let i = 0; i < ordered.length; i++) {
    const [source, resolve] = itemAt_(ordered, i);
    if (typeof resolve !== "function") {
      continue;
    }
    const epics = dedupeByNodeId(resolve());
    if (epics.length > 0) {
      return { source, epics };
    }
  }
  return { source: "none", epics: [] };
}

// ../../packages/cone-math/src/ticket-status.ts
function isTicketComplete(ticketOrStatus) {
  if (ticketOrStatus && typeof ticketOrStatus === "object") {
    if (ticketOrStatus.isComplete !== void 0) {
      return ticketOrStatus.isComplete;
    }
    if (ticketOrStatus.statusCategory) {
      return ticketOrStatus.statusCategory === "Done";
    }
  }
  const status = typeof ticketOrStatus === "string" ? ticketOrStatus : ticketOrStatus ? ticketOrStatus.status : null;
  if (!status) return false;
  const upperStatus = status.toUpperCase();
  return ["RESOLVED", "VERIFIED", "MERGED", "CLOSED", "DONE", "COMPLETED"].includes(upperStatus);
}

// ../../packages/cone-math/src/ticket-points.ts
function computeTicketPointsSummary(rawTickets, customUnpointedAverage) {
  const allTickets = [];
  const pointedTickets = [];
  for (const ticket of rawTickets || []) {
    if (isEpicIssueTypeName(ticket.issueType) || ticket.issueType === "Initiative") {
      continue;
    }
    const rawPoints = ticket.effortPoints || ticket.points || 0;
    allTickets.push({
      key: ticket.nodeId,
      ticket,
      rawPoints
    });
    if (rawPoints > 0) {
      pointedTickets.push(rawPoints);
    }
  }
  const averagePoints = customUnpointedAverage !== void 0 && customUnpointedAverage !== null ? customUnpointedAverage : pointedTickets.length > 0 ? pointedTickets.reduce((sum, pts) => sum + pts, 0) / pointedTickets.length : 3;
  const ticketsWithDates = [];
  let totalPoints = 0;
  for (const ticketData of allTickets) {
    const ticket = ticketData.ticket;
    const rawPoints = ticketData.rawPoints;
    const points = rawPoints > 0 ? rawPoints : averagePoints;
    totalPoints += points;
    ticketsWithDates.push({
      key: ticket.nodeId,
      points,
      ...ticket.status !== void 0 && { status: ticket.status },
      statusCategory: ticket.statusCategory || null,
      isComplete: isTicketComplete(ticket),
      resolutionDate: ticket.resolutionDate || null,
      created: ticket.created || null
    });
  }
  const unpointedCount = allTickets.length - pointedTickets.length;
  return {
    ticketsWithDates,
    totalPoints,
    unpointedAverage: averagePoints,
    unpointedCount,
    pointedCount: pointedTickets.length
  };
}

// ../../packages/cone-math/src/tree-walk.ts
var DEPENDENCY_LINK_TYPES = ["is a dependency for", "blocks"];
function epicIssuesFromSearch(issues) {
  if (!Array.isArray(issues)) {
    return [];
  }
  return issues.filter((issue) => !!issue && isEpicIssueTypeName(issue.issueType));
}
function dependencyLinksToFollow(issue) {
  const links = issue && issue.links || [];
  if (!Array.isArray(links)) {
    return [];
  }
  return links.map((link) => processLink(link)).filter(
    (link) => link !== null && DEPENDENCY_LINK_TYPES.indexOf(link.type) !== -1
  );
}
function classifyEpicWalkChildren(children) {
  if (!Array.isArray(children)) {
    return { childKeys: [], hasDirectStoryChildren: false };
  }
  const seen = /* @__PURE__ */ Object.create(null);
  const childKeys = [];
  let hasDirectStoryChildren = false;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (!child) {
      continue;
    }
    if (!isEpicIssueTypeName(child.issueType)) {
      hasDirectStoryChildren = true;
    }
    const key = child.nodeId;
    if (!key || seen[key]) {
      continue;
    }
    seen[key] = true;
    childKeys.push(key);
  }
  return { childKeys, hasDirectStoryChildren };
}

// ../../packages/dev-banner/src/cone-urls.ts
var CONE_APP_URLS = {
  exec: "https://script.google.com/a/macros/workiva.com/s/AKfycbwpkXuYbgK2539dkBNJwM1qbqku9ygyBaaqbqbC_MLZ9AK8DM6DiFhEFFcgJkEc0Of6/exec",
  dev: "https://script.google.com/a/macros/workiva.com/s/AKfycbwEZanJ4onUn6Mv-5uQuXzgl6uhnLv3Y9dHBVrTx3w/dev"
};
function coneAppUrl(endpoint, urls = CONE_APP_URLS) {
  const ep = endpoint === "dev" ? "dev" : "exec";
  return (ep === "dev" ? urls.dev : urls.exec) || urls.exec || "";
}

// ../../packages/jira-rest/src/credentials.ts
function normalizeScriptProperty(value) {
  let text = String(value || "").trim();
  if (text.charAt(0) === '"' && text.charAt(text.length - 1) === '"' || text.charAt(0) === "'" && text.charAt(text.length - 1) === "'") {
    return text.substring(1, text.length - 1).trim();
  }
  return text;
}

// ../../packages/jira-rest/src/auth.ts
function resolveAuthMode({
  email = "",
  authTypeRaw = ""
} = {}) {
  const authRaw = String(authTypeRaw || "").toLowerCase();
  if (authRaw === "bearer" || authRaw === "bearer_pat" || authRaw === "pat" || authRaw === "personal_access_token") {
    return "bearer";
  }
  if (authRaw === "basic") {
    return "basic";
  }
  return email ? "basic" : "bearer";
}
function buildAuthorizationHeader({
  token = "",
  authType,
  basicEncoded = ""
} = {}) {
  if (authType === "bearer") {
    return "Bearer " + token;
  }
  if (!basicEncoded) {
    throw new Error("Basic auth requires basicEncoded credential.");
  }
  return "Basic " + basicEncoded;
}

// ../../packages/jira-rest/src/jql.ts
function stripJqlComments(jql) {
  return String(jql || "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s{2,}/g, " ").trim();
}

// ../../packages/jira-rest/src/search.ts
var DEFAULT_REST_SEARCH_VERSION = "2";
var MAX_GET_URL_LENGTH = 7200;
function preferRestV2(searchVersion = DEFAULT_REST_SEARCH_VERSION) {
  return String(searchVersion || DEFAULT_REST_SEARCH_VERSION).toLowerCase() === "2";
}
function normalizeBaseUrl(baseUrl) {
  return String(baseUrl || "").replace(/\/$/, "");
}
function buildSearchGetPath({
  jql,
  fields = [],
  startAt,
  maxResults,
  apiVersion = 3
}) {
  const ver = apiVersion === 2 ? 2 : 3;
  let path = "/rest/api/" + ver + "/search?jql=" + encodeURIComponent(jql) + "&startAt=" + encodeURIComponent(String(startAt)) + "&maxResults=" + encodeURIComponent(String(maxResults));
  if (fields.length) {
    path += "&fields=" + encodeURIComponent(fields.join(","));
  }
  return path;
}
function assertGetUrlLength(url, maxLength = MAX_GET_URL_LENGTH) {
  if (url.length > maxLength) {
    throw new Error(
      "Jira search URL is too long for GET on Data Center (" + url.length + " chars). Shorten JQL or reduce the fields list."
    );
  }
}

// ../../packages/jira-rest/src/response.ts
function looksLikeHtml(text) {
  const trimmed = String(text || "").trim();
  return /<\s*html[\s>]/i.test(trimmed) || /^\s*</.test(trimmed);
}
function safeRedirectTarget(location) {
  if (!location) return "";
  return String(location).trim().split(/[?#]/)[0];
}
function parseJiraJsonBody(text) {
  if (text == null) return {};
  let body = String(text);
  if (body.charCodeAt(0) === 65279) body = body.slice(1);
  body = body.trim();
  if (body === "") return {};
  return JSON.parse(body);
}
function interpretJiraResponse({
  statusCode,
  body = "",
  authType = "",
  location = "",
  unauthorizedHints = ""
} = {}) {
  const code = Number(statusCode);
  const text = String(body || "");
  if (code >= 300 && code < 400) {
    const safeLocation = safeRedirectTarget(location);
    const message2 = "Jira returned HTTP " + code + " redirect" + (safeLocation ? " to " + safeLocation : "") + ". REST v3 is unavailable on some Data Center farms \u2014 use v2 (JIRA_REST_SEARCH_VERSION=2).";
    return { ok: false, error: "REDIRECT", message: message2 };
  }
  if (code >= 200 && code < 300) {
    try {
      return { ok: true, data: parseJiraJsonBody(text) };
    } catch {
      if (looksLikeHtml(text)) {
        const message3 = "Jira returned HTML instead of JSON (HTTP " + code + "). On some Data Center farms /rest/api/3/\u2026 returns a login/proxy page \u2014 try JIRA_REST_SEARCH_VERSION=2 and confirm JIRA_BASE_URL (no trailing slash) matches the origin you use in the browser.";
        return { ok: false, error: "HTML_INSTEAD_OF_JSON", message: message3 };
      }
      const message2 = "Jira response was not valid JSON (HTTP " + code + "). See Executions log for a preview.";
      return { ok: false, error: "INVALID_JSON", message: message2 };
    }
  }
  if (code === 401) {
    const mode = authType ? " This request used auth mode: " + authType + "." : "";
    const hints = unauthorizedHints || "PAT: use Bearer (omit JIRA_EMAIL, or set JIRA_AUTH_TYPE=bearer). Cloud API token: JIRA_EMAIL + Basic.";
    const message2 = "Jira returned 401 Unauthorized \u2014 credentials were rejected." + mode + " " + hints;
    return { ok: false, error: "UNAUTHORIZED", message: message2 };
  }
  if (code === 403) {
    const message2 = "Jira returned 403 Forbidden \u2014 login worked but this account cannot use the REST API or this JQL.";
    return { ok: false, error: "FORBIDDEN", message: message2 };
  }
  if (code === 415) {
    const message2 = "Jira returned 415 Unsupported Media Type. The search helper tries several GET/POST styles; if this persists, set JIRA_REST_SEARCH_VERSION=2 or check whether a proxy blocks JSON POSTs to /rest/api/*/search.";
    return { ok: false, error: "UNSUPPORTED_MEDIA", message: message2 };
  }
  const snippet = text && !looksLikeHtml(text) ? text.substring(0, 300) : "";
  const message = "Jira API returned " + code + (snippet ? ": " + snippet : " (see Executions log).");
  return { ok: false, error: "HTTP_ERROR", message };
}

// ../../packages/jira-rest/src/backoff.ts
var BACKOFF_STATUSES = [429, 500, 503];
var DEFAULT_BACKOFF_POLICY = {
  maxRetries: 3,
  baseDelayMs: 1e3,
  maxDelayMs: 1e4,
  maxRetryAfterMs: 3e4,
  maxTotalSleepMs: 6e4,
  runtimeSafetyMs: 6e4,
  runtimeMaxMs: 6 * 60 * 1e3,
  // Jira DC per-user REST limit: 10 requests/s, burst 25.
  requestsPerSecond: 5,
  burst: 20
};
var JITTER_FRACTION = 0.25;
var HTTP_DATE = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/;
function parseRetryAfter(value, nowMs) {
  if (typeof value === "number") return Number.isFinite(value) ? value * 1e3 : null;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (/^-?\d+$/.test(text)) return Number(text) * 1e3;
  if (!HTTP_DATE.test(text)) return null;
  const when = Date.parse(text);
  return Number.isNaN(when) ? null : when - nowMs;
}
function planBackoff({
  statusCode,
  attempt,
  retryAfter = null,
  sleptMs = 0,
  elapsedMs = 0,
  idempotent = true,
  jitter = 0,
  policy = DEFAULT_BACKOFF_POLICY
}) {
  const stop = (reason) => ({ retry: false, delayMs: 0, reason });
  if (!BACKOFF_STATUSES.includes(statusCode)) return stop("not-backoff-status");
  if (statusCode !== 429 && !idempotent) return stop("not-idempotent");
  if (attempt >= policy.maxRetries) return stop("retries-exhausted");
  let baseMs;
  const honorRetryAfter = statusCode !== 500 && retryAfter != null;
  if (honorRetryAfter && retryAfter > policy.maxRetryAfterMs) return stop("retry-after-too-long");
  if (honorRetryAfter) {
    baseMs = retryAfter > 0 ? retryAfter : policy.baseDelayMs;
  } else {
    baseMs = Math.min(policy.baseDelayMs * 2 ** attempt, policy.maxDelayMs);
  }
  const delayMs = Math.round(baseMs * (1 + JITTER_FRACTION * jitter));
  if (sleptMs + delayMs > policy.maxTotalSleepMs) return stop("sleep-budget");
  if (elapsedMs + delayMs > policy.runtimeMaxMs - policy.runtimeSafetyMs)
    return stop("runtime-budget");
  return { retry: true, delayMs, reason: "" };
}

// ../../packages/jira-parsers/src/dates.ts
var STALE_STATUS_UPDATE_DAYS = 7;
var STATUS_UPDATE_EVERGREEN_LABEL = "evergreen";
function isStatusUpdateEvergreen(text) {
  return parseStatusUpdateEvergreenParts(text) !== null;
}
function parseStatusUpdateEvergreenParts(text) {
  const s = String(text || "").trim();
  const m = s.match(/^\[([^\]]+)\]/);
  if (!m || String(m[1]).trim().toLowerCase() !== STATUS_UPDATE_EVERGREEN_LABEL) return null;
  const rest = s.slice(m[0].length).replace(/^[ \t]+/, "");
  return { label: STATUS_UPDATE_EVERGREEN_LABEL, rest };
}
function pad2(n) {
  return String(n).padStart(2, "0");
}
function isoFromYmd(year, month, day) {
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return `${year}-${pad2(month)}-${pad2(day)}`;
}
var MONTH_INDEX = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12
};
function ymdFromNow(now = Date.now()) {
  if (typeof now === "string" && /^\d{4}-\d{2}-\d{2}$/.test(now)) return now;
  const ms = Number(now);
  if (Number.isFinite(ms) && ms >= 0 && ms % 864e5 === 0) {
    const utc = new Date(ms);
    return `${utc.getUTCFullYear()}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}`;
  }
  const d = new Date(Number.isFinite(ms) ? ms : Date.now());
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function isoWithInferredYear(month, day, todayYmd, rollForward) {
  const year = parseInt(todayYmd.slice(0, 4), 10);
  const todayMonth = parseInt(todayYmd.slice(5, 7), 10);
  const todayDay = parseInt(todayYmd.slice(8, 10), 10);
  const candidate = isoFromYmd(year, month, day);
  if (!candidate) return "";
  if (!rollForward) return candidate;
  const today = dayNumFromDate(new Date(year, todayMonth - 1, todayDay));
  if (dayNumFromDate(new Date(year, month - 1, day)) - today < -180) {
    return isoFromYmd(year + 1, month, day) || candidate;
  }
  return candidate;
}
function fullYear(text) {
  const year = Number(text);
  return year < 100 ? year + 2e3 : year;
}
function collectLooseDateCandidates(s, now, opts) {
  const todayYmd = ymdFromNow(now);
  const rollForward = !opts || opts.rollForward !== false;
  const candidates = [];
  const yearRanges = [];
  for (const match of s.matchAll(/(?<!\d)(\d{4})([-/])(\d{1,2})\2(\d{1,2})(?!\d)/g)) {
    const end = match.index + match[0].length;
    yearRanges.push([match.index, end]);
    const date = isoFromYmd(Number(match[1]), Number(match[3]), Number(match[4]));
    if (date) candidates.push({ index: match.index, end, date });
  }
  for (const match of s.matchAll(/(?<!\d)(\d{1,2})([-/])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/g)) {
    const index = match.index;
    const end = index + match[0].length;
    if (yearRanges.some(([start, stop]) => index < stop && end > start)) continue;
    yearRanges.push([index, end]);
    const date = isoFromYmd(fullYear(match[4]), Number(match[1]), Number(match[3]));
    if (date) candidates.push({ index, end, date });
  }
  const namedPattern = /\b([A-Za-z]{3,9})\.?,?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/g;
  for (const match of s.matchAll(namedPattern)) {
    const month = MONTH_INDEX[String(match[1]).slice(0, 3).toLowerCase()];
    if (!month) continue;
    const day = Number(match[2]);
    const date = match[3] ? isoFromYmd(Number(match[3]), month, day) || "" : isoWithInferredYear(month, day, todayYmd, rollForward);
    if (date) {
      candidates.push({ index: match.index, end: match.index + match[0].length, date });
    }
  }
  for (const match of s.matchAll(/\b(\d{1,2})[/-](\d{1,2})\b/g)) {
    const index = match.index;
    const end = index + match[0].length;
    const insideYearDate = yearRanges.some(([start, stop]) => index >= start && end <= stop);
    if (insideYearDate) continue;
    const date = isoWithInferredYear(Number(match[1]), Number(match[2]), todayYmd, rollForward);
    if (date) candidates.push({ index, end, date });
  }
  const quarterPattern = /\b(?:\d{4}-Q[1-4]|\d{4}\s*Q[1-4]|Q[1-4]\s+\d{4}|Q[1-4](?:\s*'\d{2})?)\b/gi;
  for (const match of s.matchAll(quarterPattern)) {
    const date = quarterEndIso(match[0], now);
    if (date) {
      candidates.push({ index: match.index, end: match.index + match[0].length, date });
    }
  }
  return candidates;
}
function parseQuarter(text, now = Date.now()) {
  const s = String(text || "").trim();
  const todayYmd = ymdFromNow(now);
  const thisYear = parseInt(todayYmd.slice(0, 4), 10);
  const yqDash = s.match(/^(\d{4})-Q([1-4])$/i);
  const yqSpace = s.match(/^(\d{4})\s*Q([1-4])$/i);
  const qYear = s.match(/^Q([1-4])\s+(\d{4})$/i);
  const qOnly = s.match(/^Q([1-4])(?:\s*'(\d{2}))?$/i);
  if (yqDash) return { year: Number(yqDash[1]), q: Number(yqDash[2]), yearExplicit: true };
  if (yqSpace) return { year: Number(yqSpace[1]), q: Number(yqSpace[2]), yearExplicit: true };
  if (qYear) return { q: Number(qYear[1]), year: Number(qYear[2]), yearExplicit: true };
  if (qOnly) {
    return {
      q: Number(qOnly[1]),
      year: qOnly[2] ? 2e3 + Number(qOnly[2]) : thisYear,
      yearExplicit: !!qOnly[2]
    };
  }
  return null;
}
function quarterDisplayLabel(text, now = Date.now()) {
  const parsed = parseQuarter(text, now);
  if (!parsed) return "";
  return parsed.yearExplicit ? `Q${parsed.q} ${parsed.year}` : `Q${parsed.q}`;
}
function quarterStartIso(text, now = Date.now()) {
  const parsed = parseQuarter(text, now);
  if (!parsed) return "";
  return isoFromYmd(parsed.year, (parsed.q - 1) * 3 + 1, 1) || "";
}
function quarterEndIso(text, now = Date.now()) {
  const parsed = parseQuarter(text, now);
  if (!parsed) return "";
  const endMonth = parsed.q * 3;
  const lastDay = new Date(parsed.year, endMonth, 0).getDate();
  return isoFromYmd(parsed.year, endMonth, lastDay) || "";
}
function parseLooseDate(text, now = Date.now(), opts) {
  const s = String(text || "").trim();
  if (!s) return "";
  const candidates = collectLooseDateCandidates(s, now, opts);
  candidates.sort((a, b) => a.index - b.index);
  const last = candidates[candidates.length - 1];
  return last ? last.date : "";
}
function formatDisplayDate(v, now = Date.now()) {
  const s = dateInputText(v);
  if (!s) return "";
  if (/^(TBD|yes)$/i.test(s)) return "TBD";
  if (/^(n\/a|na|no)$/i.test(s)) return "N/A";
  const quarterLabel = quarterDisplayLabel(s, now);
  if (quarterLabel) return quarterLabel;
  const noteSuffix = "(?:\\s*(?:\\([^)]*\\)|\\[[^\\]]*\\]))?\\s*$";
  const isoLead = s.match(new RegExp(`^(\\d{4})([-/])(\\d{1,2})\\2(\\d{1,2})${noteSuffix}`));
  if (isoLead) {
    const d = lenientDateOrNull(Number(isoLead[1]), Number(isoLead[3]), Number(isoLead[4]));
    if (d) return formatIsoDate(d);
  }
  const monthFirstLead = s.match(
    new RegExp(`^(\\d{1,2})([-/])(\\d{1,2})\\2(\\d{2,4})${noteSuffix}`)
  );
  if (monthFirstLead) {
    const out = isoFromYmd(
      fullYear(monthFirstLead[4]),
      Number(monthFirstLead[1]),
      Number(monthFirstLead[3])
    );
    if (out) return out;
  }
  return parseLooseDate(s, now, { rollForward: false });
}
function normalizeJiraDateFieldValue(raw) {
  const s = dateInputText(raw);
  const isoStart = s.match(/^\d{4}-\d{2}-\d{2}(?=T|$|\s)/);
  return isoStart ? isoStart[0] : s;
}
function dateInputText(raw) {
  if (raw == null) return "";
  if (typeof raw !== "object") return String(raw).trim();
  const field = raw;
  return String(field.value || field.date || "").trim();
}
function normalizeMilestoneOrderInputs({
  co,
  beta,
  eap,
  ga,
  eapExcluded,
  now
}) {
  return {
    co: formatDisplayDate(co, now),
    beta: formatDisplayDate(beta, now),
    eap: eapExcluded ? null : normalizeJiraDateFieldValue(eap),
    ga: normalizeJiraDateFieldValue(ga)
  };
}
function formatIsoDate(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function isValidIsoDate(value) {
  if (typeof value !== "string") return false;
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  return !!isoFromYmd(Number(m[1]), Number(m[2]), Number(m[3]));
}
function isMonthEndIsoDate(value) {
  if (!isValidIsoDate(value)) return false;
  const y = parseInt(value.slice(0, 4), 10);
  const mo = parseInt(value.slice(5, 7), 10);
  const d = parseInt(value.slice(8, 10), 10);
  return d === new Date(y, mo, 0).getDate();
}
function validDateOrNull(year, mo, day) {
  if (year < 1900 || year > 3e3) return null;
  const d = new Date(year, mo - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== mo - 1 || d.getDate() !== day) return null;
  return d;
}
function lenientDateOrNull(year, mo, day) {
  const strict = validDateOrNull(year, mo, day);
  if (strict) return strict;
  const lastDay = new Date(year, mo, 0).getDate();
  if (day > lastDay) return validDateOrNull(year, mo, lastDay);
  return null;
}
function parseStatusUpdateLeadingDate(text) {
  const s = String(text || "").trim();
  const m = s.match(/^\[([^\]]+)\]/);
  if (!m) return null;
  const label = String(m[1]).trim();
  const iso = label.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return validDateOrNull(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const us = label.match(/^(\d{1,2})([/-])(\d{1,2})\2(\d{2,4})$/);
  if (!us) return null;
  let year = Number(us[4]);
  if (year < 100) year += 2e3;
  return validDateOrNull(year, Number(us[1]), Number(us[3]));
}
function dayNumFromDate(d) {
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
}
function dayNumFromYmd(y, m, d) {
  if (!y || !m || !d) return NaN;
  return dayNumFromDate(new Date(y, m - 1, d));
}
function epochMsFromDayNum(dayNum) {
  if (dayNum == null || Number.isNaN(Number(dayNum))) return Date.now();
  const utc = new Date(Number(dayNum) * 864e5);
  return new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate()).getTime();
}
function formatStatusUpdateDate(d) {
  return formatIsoDate(d);
}
function isStatusUpdateDateInFuture(date, now = Date.now()) {
  if (!date) return false;
  return dayNumFromDate(date) > dayNumFromDate(new Date(now));
}
function parseMilestoneDate(raw, now = Date.now()) {
  const s = dateInputText(raw);
  if (!s) return null;
  if (/^(TBD|N\/A|NA)$/i.test(s)) return null;
  const quarterIso = quarterEndIso(s, now);
  if (quarterIso) {
    return validDateOrNull(
      Number(quarterIso.slice(0, 4)),
      Number(quarterIso.slice(5, 7)),
      Number(quarterIso.slice(8, 10))
    );
  }
  const isoDatetimeLead = s.match(/^(\d{4})-(\d{2})-(\d{2})T/);
  if (isoDatetimeLead) {
    return lenientDateOrNull(
      Number(isoDatetimeLead[1]),
      Number(isoDatetimeLead[2]),
      Number(isoDatetimeLead[3])
    );
  }
  const noteSuffix = "(?:\\s*(?:\\([^)]*\\)|\\[[^\\]]*\\]))?\\s*$";
  const isoLead = s.match(new RegExp(`^(\\d{4})([-/])(\\d{1,2})\\2(\\d{1,2})${noteSuffix}`));
  if (isoLead) {
    return lenientDateOrNull(Number(isoLead[1]), Number(isoLead[3]), Number(isoLead[4]));
  }
  const monthFirstLead = s.match(
    new RegExp(`^(\\d{1,2})([-/])(\\d{1,2})\\2(\\d{2,4})${noteSuffix}`)
  );
  if (monthFirstLead) {
    return validDateOrNull(
      fullYear(monthFirstLead[4]),
      Number(monthFirstLead[1]),
      Number(monthFirstLead[3])
    );
  }
  const loose = parseLooseDate(s, now, { rollForward: false });
  if (!loose) return null;
  const parts = loose.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!parts) return null;
  return validDateOrNull(Number(parts[1]), Number(parts[2]), Number(parts[3]));
}
function pastGaNeedsDoneOrMoved(gaRaw2, isTerminal, todayDayNum) {
  if (isTerminal) return false;
  const now = todayDayNum != null && !Number.isNaN(Number(todayDayNum)) ? epochMsFromDayNum(todayDayNum) : Date.now();
  const d = parseMilestoneDate(gaRaw2, now);
  if (!d) return false;
  const today = todayDayNum != null && !Number.isNaN(Number(todayDayNum)) ? Number(todayDayNum) : dayNumFromDate(/* @__PURE__ */ new Date());
  return dayNumFromDate(d) < today;
}
var NEXT_MILESTONE_ISO_DATE = /^(\d{4})([-/])(\d{1,2})\2(\d{1,2})$/;
var NEXT_MILESTONE_MONTH_FIRST_DATE = /^(\d{1,2})([-/])(\d{1,2})(?:\2(\d{2}|\d{4}))?$/;
function nextMilestoneNumericDateParts(date) {
  const iso = date.match(NEXT_MILESTONE_ISO_DATE);
  if (iso) return { year: Number(iso[1]), month: Number(iso[3]), day: Number(iso[4]) };
  const md = date.match(NEXT_MILESTONE_MONTH_FIRST_DATE);
  if (!md) return null;
  const year = md[4] ? Number(md[4].length === 2 ? `20${md[4]}` : md[4]) : null;
  return { year, month: Number(md[1]), day: Number(md[3]) };
}
function isNextMilestoneNumericDate(date) {
  const parts = nextMilestoneNumericDateParts(date);
  if (!parts) return false;
  return !!isoFromYmd(parts.year ?? 2024, parts.month, parts.day);
}
var NEXT_MILESTONE_DATE_WITH_YEAR = /(?<![\d/-])(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/](?:\d{4}|\d{2}))(?![\d/-])/g;
function nextMilestoneDatesWithYear(s) {
  const spans = [];
  for (const match of s.matchAll(NEXT_MILESTONE_DATE_WITH_YEAR)) {
    const parts = nextMilestoneNumericDateParts(match[0]);
    if (!parts || parts.year == null) continue;
    const date = isoFromYmd(parts.year, parts.month, parts.day);
    if (date) spans.push({ index: match.index, end: match.index + match[0].length, date });
  }
  return spans;
}
function isCanonicalNextMilestoneText(text) {
  const s = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
  if (!s) return true;
  const m = s.match(/^(.+?):\s*(TBD|\d[\d/-]*\d)(?:\s*:.*)?$/i);
  if (!m || !String(m[1]).trim()) return false;
  const date = String(m[2]);
  if (/^tbd$/i.test(date)) return true;
  return isNextMilestoneNumericDate(date);
}
var STANDARD_NEXT_MILESTONE_LABEL = /^(c0|customer\s*zero|eap|early\s*access|beta|ga|general\s*availability)$/i;
function nextMilestoneLeadingLabel(text) {
  const s = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
  if (!s) return "";
  const cut = s.search(/\s*[:|]/);
  const label = (cut === -1 ? s : s.slice(0, cut)).trim();
  return label.replace(/\s+date$/i, "").trim();
}
function isRedundantStandardNextMilestone(text) {
  return STANDARD_NEXT_MILESTONE_LABEL.test(nextMilestoneLeadingLabel(text));
}
var STANDARD_MILESTONE_REFERENCES = [
  ["C0", /^(?:C0|CUSTOMER ZERO)(?=$|\s+ON\b|\s*[:|,-])/i],
  ["EAP", /^(?:EAP|EARLY ACCESS)(?=$|\s+ON\b|\s*[:|,-])/i],
  ["Beta", /^BETA(?=$|\s+ON\b|\s*[:|,-])/i],
  ["GA", /^(?:GA|GENERAL AVAILABILITY)(?=$|\s+ON\b|\s*[:|,-])/i]
];
function namedMilestones(text) {
  const s = String(text || "").trim();
  return STANDARD_MILESTONE_REFERENCES.filter(([, pattern]) => pattern.test(s)).map(
    ([label]) => label
  );
}
function nextMilestoneDateSpan(text, now = Date.now()) {
  const s = String(text || "").trim();
  const withYear = nextMilestoneDatesWithYear(s);
  const candidates = collectLooseDateCandidates(s, now).filter((c) => !withYear.some((y) => c.index < y.end && c.end > y.index)).concat(withYear);
  candidates.sort((a, b) => a.index - b.index);
  return candidates[candidates.length - 1] ?? null;
}
function todayParts(todayDayNum) {
  const hasToday = todayDayNum != null && !Number.isNaN(Number(todayDayNum));
  return {
    now: hasToday ? epochMsFromDayNum(todayDayNum) : Date.now(),
    today: hasToday ? Number(todayDayNum) : dayNumFromDate(/* @__PURE__ */ new Date())
  };
}
function customNextMilestoneDayNum(text, now) {
  const raw = String(text || "").trim();
  if (!raw || namedMilestones(raw).length || isRedundantStandardNextMilestone(raw)) return null;
  const span = nextMilestoneDateSpan(raw, now);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(span ? span.date : "");
  return m ? dayNumFromYmd(Number(m[1]), Number(m[2]), Number(m[3])) : null;
}
function supersedingNextMilestoneDayNum(gaRaw2, nextMilestoneText, now, today) {
  const ga = parseMilestoneDate(gaRaw2, now);
  if (!ga) return null;
  const gaDay = dayNumFromDate(ga);
  if (gaDay >= today) return null;
  const nextDay = customNextMilestoneDayNum(nextMilestoneText, now);
  return nextDay != null && nextDay > gaDay ? nextDay : null;
}
function gaSupersededByNextMilestone(gaRaw2, nextMilestoneText, todayDayNum) {
  const { now, today } = todayParts(todayDayNum);
  return supersedingNextMilestoneDayNum(gaRaw2, nextMilestoneText, now, today) != null;
}
function supersedingNextMilestoneInPast(gaRaw2, nextMilestoneText, todayDayNum) {
  const { now, today } = todayParts(todayDayNum);
  const nextDay = supersedingNextMilestoneDayNum(gaRaw2, nextMilestoneText, now, today);
  return nextDay != null && nextDay < today;
}
function milestoneDateRange(raw, now = Date.now()) {
  const s = dateInputText(raw);
  if (!s) return null;
  const parsed = parseMilestoneDate(s, now);
  if (!parsed) return null;
  const latest = dayNumFromDate(parsed);
  const startIso = quarterStartIso(s, now);
  if (!startIso) {
    return { earliest: latest, latest, quarter: false, display: formatStatusUpdateDate(parsed) };
  }
  return {
    earliest: dayNumFromYmd(
      parseInt(startIso.slice(0, 4), 10),
      parseInt(startIso.slice(5, 7), 10),
      parseInt(startIso.slice(8, 10), 10)
    ),
    latest,
    quarter: true,
    display: quarterDisplayLabel(s, now)
  };
}
var MILESTONE_DATE_ORDER = [
  { key: "co", label: "C0" },
  { key: "eap", label: "EAP" },
  { key: "beta", label: "Beta" },
  { key: "ga", label: "GA" }
];
function milestoneDatesOutOfOrder(rawDates, now = Date.now()) {
  const dates = rawDates || {};
  const present = [];
  for (const step of MILESTONE_DATE_ORDER) {
    const raw = dates[step.key];
    if (raw == null || String(raw).trim() === "") continue;
    const range = milestoneDateRange(raw, now);
    if (!range) continue;
    present.push({ label: step.label, ...range });
  }
  const [first, ...later] = present;
  if (!first || !later.length) {
    return {
      violation: false,
      applicable: false,
      detail: "Fewer than two parseable milestone dates \u2014 order check not applicable."
    };
  }
  const issues = [];
  let floor = first;
  for (const current of later) {
    if (current.latest < floor.earliest) {
      issues.push(
        `${floor.label} (${floor.display}) is after ${current.label} (${current.display})`
      );
      floor = current;
      continue;
    }
    if (current.earliest > floor.earliest) floor = current;
  }
  if (issues.length) {
    return {
      violation: true,
      applicable: true,
      detail: `Milestone dates out of order: ${issues.join("; ")}. Expected C0 \u2264 EAP \u2264 Beta \u2264 GA.`
    };
  }
  return {
    violation: false,
    applicable: true,
    detail: "Milestone dates are in chronological order."
  };
}
function normalizeEapFlag(text, now = Date.now()) {
  const v = String(text == null ? "" : text).trim().toLowerCase();
  if (!v) return "";
  if (/^(no|n|none|n\/a|na)\.?$/.test(v)) return "no";
  if (v === "tbd") return "tbd";
  if (parseMilestoneDate(v, now)) return "yes";
  if (v === "y" || /^yes(?![a-z])/.test(v)) return "yes";
  return "";
}
function eapSectionUnreadable(text, now = Date.now()) {
  return !!String(text == null ? "" : text).trim() && normalizeEapFlag(text, now) === "";
}

// ../../packages/jira-parsers/src/index.ts
var TERMINAL_STATUS_NAME_RE = /^(done|closed|resolved|complete)$/i;
var JIRA_LINK_TYPE_CONTENTS = "Contents";
var JIRA_LINK_CHILD_TO_PARENT = "partly makes up";
var JIRA_LINK_PARENT_TO_CHILD = "is made up of";
var DEPENDS_UPON_RE = /^depends upon$/i;
function linkPhrase(link, direction) {
  const type = link && link.type || {};
  const raw = direction === "inward" ? type.inward : type.outward;
  return String(raw || type.name || "").trim();
}
function isDependsUponPhrase(phrase) {
  return DEPENDS_UPON_RE.test(String(phrase || ""));
}
var TERMINAL_CATEGORY_COLORS = /* @__PURE__ */ new Set(["green", "success"]);
function isTerminalJiraStatus(status) {
  if (!status) return false;
  const cat = status.statusCategory || {};
  const key = String(cat.key || "").toLowerCase();
  if (key === "done") return true;
  if (!key && TERMINAL_CATEGORY_COLORS.has(String(cat.colorName || "").toLowerCase())) return true;
  return TERMINAL_STATUS_NAME_RE.test(status.name || "");
}
function isTerminalNormalizedStatus(status) {
  if (!status) return false;
  const color = status.color || "";
  const category = String(status.category || status.statusCategory || "").toLowerCase();
  return category === "done" || color === "done" || color === "green" || color === "success" || TERMINAL_STATUS_NAME_RE.test(status.name || "");
}
var RAG_LABELS = {
  green: "On Track",
  yellow: "At Risk",
  red: "Off Track"
};
var TRAILING_COLOR = /\s*\((?:gray|grey|green|yellow|amber|red|blue|orange)\)\s*$/i;
function parseRag(field) {
  const val = ragFieldText(field);
  if (!val) return { label: "", color: "none" };
  const lower2 = val.toLowerCase();
  let color = "gray";
  if (lower2.includes("green") || lower2.includes("on track")) color = "green";
  else if (lower2.includes("yellow") || lower2.includes("at risk")) color = "yellow";
  else if (lower2.includes("red") || lower2.includes("off track")) color = "red";
  const label = RAG_LABELS[color];
  if (label) return { label, color };
  return { label: val.replace(TRAILING_COLOR, "").trim() || val, color };
}
function ragFieldText(field) {
  if (typeof field === "string") return field;
  if (!field || typeof field !== "object") return "";
  const option = field;
  return option.value || "";
}
function isUnsetOrNaRag(ragOrField) {
  if (ragOrField == null || ragOrField === "") return true;
  let label = "";
  if (typeof ragOrField === "string") {
    label = parseRag(ragOrField).label;
  } else if (typeof ragOrField === "object") {
    if (ragOrField.value != null && ragOrField.value !== "") {
      label = parseRag(ragOrField).label;
    } else {
      label = ragOrField.label || "";
      const color = String(ragOrField.color || "").toLowerCase();
      if (!label && (!color || color === "none")) return true;
    }
  }
  const stripped = String(label).replace(TRAILING_COLOR, "").trim();
  return !stripped || /^(n\/a|na)$/i.test(stripped);
}
function statusUpdateMissingPathToGreen(rag, narrative) {
  const color = rag && rag.color;
  if (color !== "yellow" && color !== "red") return false;
  return !/path[\s-]+to[\s-]+green/i.test(String(narrative || ""));
}
function normalizeYesNo(text) {
  const v = String(text || "").trim().toLowerCase();
  if (v.indexOf("yes") === 0 || v === "y") return "yes";
  if (v.indexOf("n/a") === 0 || v === "na" || v.indexOf("no") === 0 || v === "n") return "no";
  if (v === "tbd") return "tbd";
  return "";
}
function humanizeJiraUsername(username) {
  const u = String(username || "").trim();
  if (!u) return "";
  if (/^accountid:/i.test(u)) return "";
  if (/\s/.test(u)) return u;
  return u.split(/[._-]+/).filter(Boolean).map(function(part) {
    return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
  }).join(" ");
}
function formatJiraUserMentions(s) {
  return String(s || "").replace(/(?:\[~([^\]]+)\]\s*)+/g, function(match) {
    const users = match.match(/\[~([^\]]+)\]/g) || [];
    return users.map(function(token) {
      return humanizeJiraUsername(token.slice(2, -1));
    }).filter(Boolean).join(", ");
  });
}
function normalizeJiraLineEndings(s) {
  return String(s || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}
var WIKI_BULLET_LINE_RE = /^[ \t]*[-*#][ \t]+/gm;
var JIRA_MONOSPACE_RE = /\{\{([^{}]+)\}\}/g;
var JIRA_MONO_PLACEHOLDER_RE = /\0MONO(\d+)\0/g;
var JIRA_ESCAPED_EMPHASIS_RE = /\{[*_+]\}/g;
var WIKI_EMPHASIS_UNDERSCORE_RE = /(?<![A-Za-z0-9])_|_(?![A-Za-z0-9])/g;
var JIRA_INLINE_MACRO_RE = /\{(?!panel|noformat|code)[a-zA-Z][a-zA-Z0-9_-]*(?::[^}]*)?\}/gi;
function protectJiraMonospace(s) {
  const placeholders = [];
  const text = String(s || "").replace(JIRA_MONOSPACE_RE, function(_m, inner) {
    const id = placeholders.length;
    placeholders.push(inner);
    return "\0MONO" + id + "\0";
  });
  return { text, placeholders };
}
function restoreJiraMonospace(s, placeholders, unwrap) {
  const list = placeholders || [];
  return String(s || "").replace(JIRA_MONO_PLACEHOLDER_RE, function(match, id) {
    const inner = list[Number(id)];
    if (inner == null) return match;
    return unwrap ? inner : "{{" + inner + "}}";
  });
}
function withProtectedJiraMonospace(s, fn, unwrap) {
  const protectedRun = protectJiraMonospace(s);
  return restoreJiraMonospace(fn(protectedRun.text), protectedRun.placeholders, !!unwrap);
}
function stripInlineMacros(s) {
  return withProtectedJiraMonospace(
    s,
    function(text) {
      return text.replace(JIRA_INLINE_MACRO_RE, "");
    },
    false
  );
}
var WIKI_LINK_RE = /\[([^\]|]+)\|([^\]]+)\]|\[(https?:\/\/[^\]]+)\]|(https?:\/\/[^\s<>"')\]]+)/g;
var WIKI_LINK_PLACEHOLDER_RE = /\0LINK(\d+)\0/g;
function trimBareUrlMarkers(bareUrl, opener) {
  const url = bareUrl.replace(/\*+$/, "");
  return (opener === "_" || opener === "+") && url.endsWith(opener) ? url.slice(0, -1) : url;
}
function protectWikiLinks(text, keepLinks) {
  const links = [];
  const protect = function(value) {
    links.push(value);
    return "\0LINK" + (links.length - 1) + "\0";
  };
  const out = text.replace(
    WIKI_LINK_RE,
    // oxlint-disable-next-line eslint/max-params -- String.replace callback signature
    function(match, title, _target, bracketUrl, bareUrl, offset, whole) {
      if (title !== void 0) return keepLinks ? protect(match) : title;
      if (bracketUrl !== void 0) return protect(match);
      const url = trimBareUrlMarkers(bareUrl, whole.charAt(offset - 1));
      return protect(url) + bareUrl.slice(url.length);
    }
  );
  return { text: out, links };
}
function restoreWikiLinks(text, links) {
  return text.replace(WIKI_LINK_PLACEHOLDER_RE, function(match, id) {
    const link = links[Number(id)];
    return link == null ? match : link;
  });
}
function cleanWiki(s, options) {
  const keepLinks = !!(options && options.keepLinks);
  return withProtectedJiraMonospace(
    String(s || ""),
    function(text) {
      const linked = protectWikiLinks(text, keepLinks);
      const result2 = normalizeJiraLineEndings(
        formatJiraUserMentions(linked.text).replace(JIRA_ESCAPED_EMPHASIS_RE, "").replace(JIRA_INLINE_MACRO_RE, "")
      ).replace(WIKI_BULLET_LINE_RE, "\u2022 ").replace(WIKI_EMPHASIS_UNDERSCORE_RE, "").replace(/[*+]/g, "").trim();
      return restoreWikiLinks(result2, linked.links);
    },
    true
  );
}
function headingLineTitle(line) {
  const m = line.match(/^h[1-6]\.\s*(.+)\s*$/i);
  return m ? String(m[1]).trim() : null;
}
function titlesEqual(a, b) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
function bodyAfterHeading(linesAfter) {
  const body = [];
  for (const line of dropLeadingBlankLines(linesAfter)) {
    if (headingLineTitle(line) !== null || line.startsWith("{panel")) break;
    body.push(line);
  }
  return body.join("\n");
}
function dropLeadingBlankLines(lines) {
  const start = lines.findIndex((line) => line.trim());
  return start < 0 ? [] : lines.slice(start);
}
function panelHeaderTitle(header) {
  const inner = String(header).replace(/^\{panel:/i, "").replace(/\}$/, "");
  const m = inner.match(/(?:^|\|)\s*title\s*=\s*([^|]+)/i);
  return m ? String(m[1]).trim() : null;
}
function parsePanelSection(desc, sectionTitle) {
  let idx = 0;
  while (idx < desc.length) {
    const panelStart = desc.toLowerCase().indexOf("{panel:", idx);
    if (panelStart < 0) break;
    const headerEnd = desc.indexOf("}", panelStart);
    if (headerEnd < 0) break;
    const header = desc.slice(panelStart, headerEnd + 1);
    const headerTitle = panelHeaderTitle(header);
    if (headerTitle !== null && titlesEqual(headerTitle, sectionTitle)) {
      const bodyStart = headerEnd + 1;
      const close = desc.toLowerCase().indexOf("{panel}", bodyStart);
      if (close >= 0) {
        const body = desc.slice(bodyStart, close);
        if (body.trim()) return { raw: body, found: true };
      }
    }
    idx = headerEnd + 1;
  }
  return null;
}
function parseHeadingSection(stripped, sectionTitle) {
  const lines = stripped.split("\n");
  for (const [i, line] of lines.entries()) {
    const headingTitle = headingLineTitle(line);
    if (headingTitle === null || !titlesEqual(headingTitle, sectionTitle)) continue;
    const body = bodyAfterHeading(lines.slice(i + 1));
    if (body.trim()) return { raw: body, found: true };
  }
  return null;
}
function parseBoldSection(stripped, sectionTitle) {
  const lines = stripped.split("\n");
  for (const [i, line] of lines.entries()) {
    const bold = line.trim().match(/^\*\s*(.+?)\s*\*$/);
    if (!bold || !titlesEqual(String(bold[1]), sectionTitle)) continue;
    const bodyLines = [];
    for (const next of dropLeadingBlankLines(lines.slice(i + 1))) {
      if (!next.trim()) break;
      if (/^\*\s*.+\s*\*$/.test(next.trim())) break;
      bodyLines.push(next);
    }
    const body = bodyLines.join("\n");
    if (body.trim()) return { raw: body, found: true };
  }
  return null;
}
function sectionTitles(title) {
  if (Array.isArray(title)) {
    const out = [];
    for (const each of title) {
      const s2 = String(each || "").trim();
      if (s2) out.push(s2);
    }
    return out;
  }
  const s = String(title || "").trim();
  return s ? [s] : [];
}
function findOneSectionRaw(desc, sectionTitle) {
  const panel = parsePanelSection(desc, sectionTitle);
  if (panel) return panel;
  const stripped = stripInlineMacros(desc);
  const heading = parseHeadingSection(stripped, sectionTitle);
  if (heading) return heading;
  const bold = parseBoldSection(stripped, sectionTitle);
  if (bold) return bold;
  return { raw: "", found: false };
}
function findSectionRaw(desc, title) {
  if (!desc) return { raw: "", found: false };
  for (const sectionTitle of sectionTitles(title)) {
    const found = findOneSectionRaw(desc, sectionTitle);
    if (found.found) return found;
  }
  return { raw: "", found: false };
}
function listSectionTitles(desc) {
  if (!desc) return [];
  const text = String(desc);
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  const add = (title) => {
    const key = String(title || "").trim().toLowerCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  };
  const lower2 = text.toLowerCase();
  let idx = 0;
  while (idx < text.length) {
    const panelStart = lower2.indexOf("{panel:", idx);
    if (panelStart < 0) break;
    const headerEnd = text.indexOf("}", panelStart);
    if (headerEnd < 0) break;
    add(panelHeaderTitle(text.slice(panelStart, headerEnd + 1)));
    idx = headerEnd + 1;
  }
  const lines = normalizeJiraLineEndings(stripInlineMacros(text)).split("\n");
  for (const line of lines) {
    add(headingLineTitle(line.trim()));
    const bold = line.trim().match(/^\*\s*(.+?)\s*\*$/);
    if (bold) add(String(bold[1]));
  }
  return out;
}
function parseJiraSection(desc, title, options) {
  const { raw, found } = findSectionRaw(desc, title);
  return found ? { text: cleanWiki(raw, options), found: true } : { text: "", found: false };
}
function parseResources(desc) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  if (!desc) return out;
  for (const m of desc.matchAll(/\[([^\]|]+)\|(https?:\/\/[^\]]+)\]/g)) {
    const url = String(m[2]);
    if (!seen.has(url)) {
      seen.add(url);
      out.push({ label: String(m[1]).trim(), url });
    }
  }
  for (const m of desc.matchAll(/(^|[\s(])(https?:\u002f\u002f[^\s)\]]+)/g)) {
    const u = String(m[2]);
    if (!seen.has(u)) {
      seen.add(u);
      out.push({ label: u.replace(/^https?:\u002f\u002f/, "").slice(0, 40), url: u });
    }
  }
  return out.slice(0, 12);
}
function parseSectionLinks(desc, title) {
  const { raw, found } = findSectionRaw(desc, title);
  return found ? parseResources(raw) : [];
}
var CAPABILITY_GROUP_MAX_LENGTH = 60;
var CAPABILITY_GROUP_SENTINELS = /* @__PURE__ */ new Set([
  "n/a",
  "na",
  "none",
  "not applicable",
  "tbd",
  "tba",
  "unknown",
  "-",
  "\u2013",
  "\u2014",
  "?"
]);
function parseCapabilityGroup(description) {
  const text = parseJiraSection(description || "", "Capability Group").text;
  const line = String(text || "").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).find(Boolean);
  const bare = String(line || "").replace(/^(?:[•*#·-]+|\d+[.)])\s+/, "").replace(/[\s.,;:!]+$/, "");
  if (!bare || CAPABILITY_GROUP_SENTINELS.has(bare.toLowerCase())) return null;
  if (bare.startsWith("[") && !bare.includes("|")) return null;
  const label = bare.slice(0, CAPABILITY_GROUP_MAX_LENGTH).trim();
  return { label, key: bare.toLowerCase() };
}
var EMPTY_JIRA_NARRATIVE = /* @__PURE__ */ new Set(["", "n/a", "na", "none", "\u2014", "-"]);
var EXPLICIT_JIRA_SENTINEL = /* @__PURE__ */ new Set(["n/a", "na", "none", "\u2014"]);
var ROGUE_SET_IN_JIRA_RE = /^\[?\s*set\s+in\s+jira(?:\s*(?:↗|→|&#8599;|&#8594;|&rarr;|&nearr;))?\s*\]?$/i;
function stripWikiBulletPrefix(line) {
  return String(line || "").trim().replace(/^[•\-*#]\s*/, "").trim();
}
function isRogueSetInJiraPlaceholder(text) {
  const s = String(text || "").trim().replace(/\s+/g, " ");
  if (!s) return false;
  return ROGUE_SET_IN_JIRA_RE.test(s);
}
function jiraNarrativeLines(text) {
  return normalizeJiraLineEndings(String(text || "")).split("\n").map((line) => stripWikiBulletPrefix(line)).map((line) => isRogueSetInJiraPlaceholder(line) ? "" : line).filter((line) => line && !EMPTY_JIRA_NARRATIVE.has(line.toLowerCase()));
}
function isEmptyJiraNarrative(text) {
  return jiraNarrativeLines(text).length === 0;
}
function isExplicitEmptyJiraSentinel(text) {
  const raw = String(text || "").trim();
  if (!raw || normalizeJiraLineEndings(raw).includes("\n")) return false;
  const whole = stripWikiBulletPrefix(raw);
  if (!whole || isRogueSetInJiraPlaceholder(whole)) return false;
  return EXPLICIT_JIRA_SENTINEL.has(whole.toLowerCase());
}
function isBlockedStatus(statusName3) {
  return /^blocked$/i.test(String(statusName3 || "").trim());
}
function isEarlyLifecycleEpicStatus(statusName3) {
  return /^(not\s+started|opportunity|discovery|icebox|prioritized\s+to\s+do|stakeholder\s+review|scoping|ready\s+for\s+dev)$/i.test(
    String(statusName3 || "").trim()
  );
}
function isBlockedWithoutBlockers(statusName3, blockersText) {
  return isBlockedStatus(statusName3) && isEmptyJiraNarrative(blockersText);
}
function isBlockedWithoutRiskRag(statusName3, ragOrField) {
  if (!isBlockedStatus(statusName3)) return false;
  if (isUnsetOrNaRag(ragOrField)) return false;
  const color = ragOrField && typeof ragOrField === "object" && "color" in ragOrField ? String(ragOrField.color || "").toLowerCase() : parseRag(ragOrField).color;
  if (!color || color === "none") return false;
  return color !== "yellow" && color !== "red";
}
function adfToText(node) {
  if (node == null) return "";
  if (typeof node === "string") return node;
  let out = "";
  if (node.text) out += node.text;
  const isBlock = node.type === "paragraph" || node.type === "heading" || node.type === "listItem" || node.type === "bulletList" || node.type === "orderedList";
  if (Array.isArray(node.content)) {
    for (let i = 0; i < node.content.length; i++) {
      out += adfToText(node.content[i]);
    }
  }
  if (isBlock) out += "\n";
  return out;
}
function jiraDescriptionText(desc) {
  if (desc == null) return "";
  if (typeof desc === "string") return desc.trim();
  if (typeof desc === "object") return adfToText(desc).trim();
  return String(desc).trim();
}
function getDescriptionText(fields) {
  if (!fields) return "";
  return jiraDescriptionText(fields.description);
}

// ../../packages/jira-parsers/src/template-headings.ts
var NORTH_STAR_THROUGH = "2027-12-31";
var NORTH_STAR_BASE = "North Star Metric";
function northStarThroughLabel(through = NORTH_STAR_THROUGH) {
  const [y, m, d] = through.split("-");
  return `${m}/${d}/${y}`;
}
function northStarHeading(through = NORTH_STAR_THROUGH) {
  return `${NORTH_STAR_BASE} (through ${northStarThroughLabel(through)})`;
}
var L1_HEADINGS = Object.freeze({
  vision: "Vision",
  priorities: "Priorities",
  northStar: northStarHeading(),
  rationale: "Rationale for Initiative",
  partnerStrategy: "Partner Strategy",
  visionDemo: "Vision Demo",
  productLead: "Product Lead",
  engLead: "Engineering Lead",
  uxdLead: "UXD Lead",
  tpmLead: "TPM Lead",
  additionalLinks: "Additional Links",
  /**
   * Opt-in, last, and not part of the copy-and-paste template: the tpm-initiative-review-deck
   * skill (Workiva/tpm-skills) reads it. The dashboard and Hygiene never read or flag it.
   */
  reviewDeckGroups: "Review Deck Groups"
});
var L1_OPT_IN_KEYS = Object.freeze({
  reviewDeckGroups: { skill: "tpm-initiative-review-deck" }
});
var L2_HEADINGS = Object.freeze({
  productBrief: "Product Brief",
  demos: "Demos",
  prototypes: "Prototypes",
  scope: "Scope",
  capabilityGroup: "Capability Group",
  productManager: "Product Manager",
  engLead: "Engineering Lead",
  uxdLead: "UXD Lead",
  uxrLead: "UXR Lead",
  tpmLead: "TPM Lead",
  customerZeroDate: "Customer Zero Date",
  eapDate: "EAP Date",
  betaDate: "Beta Date",
  gaDate: "GA Date",
  demoEvents: "Demo Events",
  showcasePotential: "Showcase Potential (yes/no)",
  launch: "Market Launch",
  launchFlag: "Launch (yes/no)",
  announcementDate: "Announcement Date",
  pmmLead: "PMM Lead",
  cpxLead: "CPX Lead",
  launchDetails: "Launch Details",
  blockers: "Blockers",
  elevatedRisks: "Elevated Risks & Issues",
  additionalLinks: "Additional Links"
});
var L2_OPT_IN_KEYS = Object.freeze(
  {}
);
var YES_NO_SUFFIX = /\s*\(yes\/no\)\s*$/i;
function headingTitles(heading) {
  const bare = heading.replace(YES_NO_SUFFIX, "");
  return bare === heading ? [heading] : [heading, bare];
}
var LAUNCH_HEADING_LINE = /^h([1-6])\.\s*(launch(?:\s*\(yes\/no\))?)\s*$/i;
function withoutLaunchParent(desc) {
  const lines = String(desc).split(/\r?\n/);
  const hidden = /* @__PURE__ */ new Set();
  let hasAnswerAfter = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = (lines[i] ?? "").trim().match(LAUNCH_HEADING_LINE);
    if (!m) continue;
    const depth = Number(m[1]);
    if (depth >= 3) hasAnswerAfter = true;
    else if (hasAnswerAfter && (m[2] ?? "").toLowerCase() === "launch") hidden.add(i);
  }
  if (!hidden.size) return desc;
  return lines.map((line, i) => hidden.has(i) ? "h2. -" : line).join("\n");
}
function readLaunchFlagText(description) {
  const desc = description || "";
  const exact = parseJiraSection(desc, L2_HEADINGS.launchFlag).text;
  if (exact) return exact;
  return parseJiraSection(withoutLaunchParent(desc), headingTitles(L2_HEADINGS.launchFlag)).text;
}
function readShowcasePotential(desc) {
  for (const title of headingTitles(L2_HEADINGS.showcasePotential)) {
    const answer = parseShowcasePotential(parseJiraSection(desc, title).text);
    if (answer) return answer;
  }
  return "";
}
var BOTH = ["L1", "L2"];
var L1_ONLY = ["L1"];
var L2_ONLY = ["L2"];
var L1_DROPPED_LINKS_NOTE = "Retired at L1: move the links under Additional Links.";
var L1_DROPPED_LAUNCH_NOTE = "Retired at L1: remove the Launch block.";
var RETIRED_HEADINGS = Object.freeze([
  { old: "PMO Lead", use: L1_HEADINGS.tpmLead, levels: BOTH },
  { old: "UX Lead", use: L1_HEADINGS.uxdLead, levels: BOTH },
  { old: "Engineering Manager", use: L1_HEADINGS.engLead, levels: BOTH },
  { old: "Product Manager", use: L1_HEADINGS.productLead, levels: L1_ONLY },
  { old: "Demos", use: L1_HEADINGS.visionDemo, levels: L1_ONLY },
  { old: "Product Brief", use: null, levels: L1_ONLY, note: L1_DROPPED_LINKS_NOTE },
  { old: "Prototypes", use: null, levels: L1_ONLY, note: L1_DROPPED_LINKS_NOTE },
  { old: "Launch", use: null, levels: L1_ONLY, note: L1_DROPPED_LAUNCH_NOTE },
  {
    old: "Launch (yes/no)",
    use: null,
    levels: L1_ONLY,
    note: L1_DROPPED_LAUNCH_NOTE,
    parent: "Launch"
  },
  {
    old: "Announcement Date",
    use: null,
    levels: L1_ONLY,
    note: L1_DROPPED_LAUNCH_NOTE,
    parent: "Launch"
  },
  { old: "PMM Lead", use: null, levels: L1_ONLY, note: L1_DROPPED_LAUNCH_NOTE, parent: "Launch" },
  { old: "CPX Lead", use: null, levels: L1_ONLY, note: L1_DROPPED_LAUNCH_NOTE, parent: "Launch" },
  {
    old: "Launch Details",
    use: null,
    levels: L1_ONLY,
    note: L1_DROPPED_LAUNCH_NOTE,
    parent: "Launch"
  },
  { old: "Launch", use: L2_HEADINGS.launch, levels: L2_ONLY, unless: L2_HEADINGS.launch },
  { old: "Beta", use: L2_HEADINGS.betaDate, levels: L2_ONLY },
  { old: "EAP (yes/no)", use: L2_HEADINGS.eapDate, levels: L2_ONLY },
  { old: "EAP", use: L2_HEADINGS.eapDate, levels: L2_ONLY }
]);
function findRetiredHeadings(description, level) {
  const titles = new Set(listSectionTitles(description));
  if (!titles.size) return [];
  const out = [];
  for (const entry of RETIRED_HEADINGS) {
    if (!entry.levels.includes(level)) continue;
    if (!titles.has(entry.old.toLowerCase())) continue;
    if (entry.parent && titles.has(entry.parent.toLowerCase())) continue;
    if (entry.unless && titles.has(entry.unless.toLowerCase())) continue;
    out.push({ found: entry.old, use: entry.use, ...entry.note ? { note: entry.note } : {} });
  }
  return out;
}
function plainHeading(text) {
  return text.replace(/\bh[1-6]\.\s+/g, "");
}
function retiredHeadingsDetail(findings) {
  const parts = findings.map(
    (f) => plainHeading(f.use ? `Rename ${f.found} to ${f.use}.` : f.note || `Remove ${f.found}.`)
  );
  const unique = [];
  for (const part of parts) if (!unique.includes(part)) unique.push(part);
  return unique.join(" ");
}
function retiredHeadingReplaces(findings, heading) {
  const key = heading.toLowerCase();
  return (findings || []).some((f) => !!f.use && f.use.toLowerCase() === key);
}
var DEMO_EVENT_EMPTY = /^(n\/?a|none|tbd|-|—)$/i;
function demoEventLineParts(line) {
  const parts = line.split(/[,;]+/).map((e) => e.trim());
  const words = (e) => e.split(/\s+/).filter(Boolean).length;
  const listy = parts.every((e) => words(e) <= 2) || parts.every((e) => words(e) <= 4 && /\d/.test(e));
  return listy ? parts : [line.trim()];
}
function parseDemoEvents(text) {
  const out = [];
  String(text || "").split("\n").map((line) => line.replace(/^\s*[*•-]\s*/, "")).flatMap(demoEventLineParts).forEach((e) => {
    if (e && !DEMO_EVENT_EMPTY.test(e) && !out.includes(e)) out.push(e);
  });
  return out;
}
function parseShowcasePotential(text) {
  const v = normalizeYesNo(text);
  return v === "yes" || v === "no" ? v : "";
}
function parseLaunchName(text) {
  const first = String(text || "").split("\n").map((l) => l.trim()).find(Boolean) || "";
  if (normalizeYesNo(first) !== "yes") return "";
  if (first.toLowerCase().indexOf("yes") !== 0) return "";
  let rest = first.slice(3);
  if (/^[A-Za-z0-9]/.test(rest)) return "";
  let start = 0;
  while (start < rest.length && " 	,:;.-\u2013\u2014".includes(rest.charAt(start))) start++;
  rest = rest.slice(start).trim();
  if (rest.startsWith("(") && rest.endsWith(")")) rest = rest.slice(1, -1).trim();
  if (rest.startsWith("[") && !rest.includes("|")) return "";
  return rest;
}
var NORTH_STAR_TITLE = /^north star metric(?:\s*\(\s*(?:through|thru)\s+([^)]*)\))?\s*:?$/i;
function pad22(n) {
  return (n < 10 ? "0" : "") + n;
}
function northStarThroughIso(text) {
  const s = String(text || "").trim();
  if (!s) return "";
  if (/^\d{4}$/.test(s)) return s + "-12-31";
  const d = parseMilestoneDate(s);
  return d ? `${d.getFullYear()}-${pad22(d.getMonth() + 1)}-${pad22(d.getDate())}` : "";
}
function findNorthStarSection(description) {
  const desc = description || "";
  for (const title of listSectionTitles(desc)) {
    const m = title.match(NORTH_STAR_TITLE);
    if (!m) continue;
    const through = northStarThroughIso(m[1] || "");
    return {
      found: true,
      title,
      through,
      text: parseJiraSection(desc, title).text,
      linked: parseJiraSection(desc, title, { keepLinks: true }).text,
      outdated: !through || through < NORTH_STAR_THROUGH
    };
  }
  return { found: false, title: "", through: "", text: "", linked: "", outdated: false };
}
function readTemplateSections(description, level) {
  const desc = description || "";
  const text = (heading) => parseJiraSection(desc, headingTitles(heading)).text;
  const links = (heading) => parseSectionLinks(desc, heading);
  const linked = (heading) => parseJiraSection(desc, heading, { keepLinks: true }).text;
  const l1 = level === "L1";
  const scopeSec = l1 ? { found: false, raw: "" } : findSectionRaw(desc, L2_HEADINGS.scope);
  const launchFlagText = l1 ? "" : readLaunchFlagText(desc);
  const northStar = l1 ? findNorthStarSection(desc) : null;
  return {
    vision: l1 ? text(L1_HEADINGS.vision) : "",
    visionLinked: l1 ? parseJiraSection(desc, L1_HEADINGS.vision, { keepLinks: true }).text : "",
    priorities: l1 ? text(L1_HEADINGS.priorities) : "",
    northStarMetric: northStar ? northStar.text : "",
    northStarOutdated: !!(northStar && northStar.outdated),
    rationale: l1 ? text(L1_HEADINGS.rationale) : "",
    partnerStrategy: l1 ? text(L1_HEADINGS.partnerStrategy) : "",
    prioritiesLinked: l1 ? linked(L1_HEADINGS.priorities) : "",
    northStarMetricLinked: northStar ? northStar.linked : "",
    rationaleLinked: l1 ? linked(L1_HEADINGS.rationale) : "",
    partnerStrategyLinked: l1 ? linked(L1_HEADINGS.partnerStrategy) : "",
    scope: scopeSec.found ? cleanWiki(scopeSec.raw) : "",
    scopeRaw: scopeSec.found ? scopeSec.raw : "",
    productLead: text(l1 ? L1_HEADINGS.productLead : L2_HEADINGS.productManager),
    engLead: text(L2_HEADINGS.engLead),
    uxLead: text(L2_HEADINGS.uxdLead),
    uxrLead: l1 ? "" : text(L2_HEADINGS.uxrLead),
    tpmLead: text(L2_HEADINGS.tpmLead),
    customerZeroDate: l1 ? "" : text(L2_HEADINGS.customerZeroDate),
    eapDate: l1 ? "" : text(L2_HEADINGS.eapDate),
    betaDate: l1 ? "" : text(L2_HEADINGS.betaDate),
    gaDate: l1 ? "" : text(L2_HEADINGS.gaDate),
    demoEvents: l1 ? [] : parseDemoEvents(text(L2_HEADINGS.demoEvents)),
    showcasePotential: l1 ? "" : readShowcasePotential(desc),
    launchFlagText,
    launchName: parseLaunchName(launchFlagText),
    announcementDate: l1 ? "" : text(L2_HEADINGS.announcementDate),
    pmmLead: l1 ? "" : text(L2_HEADINGS.pmmLead),
    cpxLead: l1 ? "" : text(L2_HEADINGS.cpxLead),
    launchDetailsLink: l1 ? null : links(L2_HEADINGS.launchDetails)[0] || null,
    blockers: parseJiraSection(desc, L2_HEADINGS.blockers, { keepLinks: true }).text,
    elevatedRisks: parseJiraSection(desc, L2_HEADINGS.elevatedRisks, { keepLinks: true }).text,
    productBrief: l1 ? null : links(L2_HEADINGS.productBrief)[0] || null,
    demos: links(l1 ? L1_HEADINGS.visionDemo : L2_HEADINGS.demos),
    prototypes: l1 ? [] : links(L2_HEADINGS.prototypes),
    additionalLinks: links(L2_HEADINGS.additionalLinks),
    capabilityGroup: l1 ? null : parseCapabilityGroup(desc)
  };
}

// ../initiative-jira-hygiene/src/constants.ts
var RULES = {
  STATUS_UPDATE_MISSING: "status_update_missing",
  PRODUCT_MANAGER_MISSING: "product_manager_missing",
  ENGINEERING_MANAGER_MISSING: "engineering_manager_missing",
  PROGRAM_STATUS_MISSING: "program_status_missing",
  EAP_DATE_MISSING: "eap_date_missing",
  GA_DATE_MISSING: "ga_date_missing",
  DESCRIPTION_MISSING: "description_missing",
  TPMO_MISSING: "tpmo_missing",
  OUTDATED_STATUS: "outdated_status",
  FUTURE_STATUS_UPDATE_DATE: "future_status_update_date",
  VISION_MISSING: "vision_missing",
  PRIORITIES_MISSING: "priorities_missing",
  NORTH_STAR_METRIC_MISSING: "north_star_metric_missing",
  RATIONALE_MISSING: "rationale_missing",
  PARTNER_STRATEGY_MISSING: "partner_strategy_missing",
  UX_LEAD_MISSING: "ux_lead_missing",
  PMO_LEAD_MISSING: "pmo_lead_missing",
  SCOPE_MISSING: "scope_missing",
  CUSTOMER_ZERO_DATE_MISSING: "customer_zero_date_missing",
  BETA_DATE_MISSING: "beta_date_missing",
  TEMPLATE_HEADINGS_OUTDATED: "template_headings_outdated",
  NORTH_STAR_DATE_OUTDATED: "north_star_date_outdated",
  SHOWCASE_POTENTIAL_MISSING: "showcase_potential_missing",
  DEMO_EVENTS_MISSING: "demo_events_missing",
  INITIATIVE_STATUS_MISMATCH: "initiative_status_mismatch",
  L1_DONE_L2_OPEN: "l1_done_l2_open",
  PATH_TO_GREEN_MISSING: "path_to_green_missing",
  PAST_GA_OPEN_STATUS: "past_ga_open_status",
  NEXT_MILESTONE_IN_PAST: "next_milestone_in_past",
  MILESTONE_DATES_OUT_OF_ORDER: "milestone_dates_out_of_order",
  BLOCKED_WITHOUT_BLOCKERS: "blocked_without_blockers",
  BLOCKED_WITHOUT_RISK_RAG: "blocked_without_risk_rag",
  MALFORMED_NEXT_MILESTONE: "malformed_next_milestone",
  REDUNDANT_STANDARD_NEXT_MILESTONE: "redundant_standard_next_milestone",
  MILESTONE_NOT_CONFIRMED: "milestone_not_confirmed",
  ENGINEERING_LEAD_DEPARTED: "engineering_lead_departed",
  PRODUCT_LEAD_DEPARTED: "product_lead_departed",
  UX_LEAD_DEPARTED: "ux_lead_departed",
  PMO_LEAD_DEPARTED: "pmo_lead_departed"
};
var PRODUCT_RULE_IDS = Object.freeze([
  RULES.VISION_MISSING,
  RULES.PRIORITIES_MISSING,
  RULES.NORTH_STAR_METRIC_MISSING,
  RULES.NORTH_STAR_DATE_OUTDATED,
  RULES.RATIONALE_MISSING,
  RULES.PARTNER_STRATEGY_MISSING,
  RULES.SCOPE_MISSING,
  RULES.SHOWCASE_POTENTIAL_MISSING,
  RULES.DEMO_EVENTS_MISSING,
  RULES.UX_LEAD_MISSING,
  RULES.UX_LEAD_DEPARTED
]);
function isProductRule(ruleId) {
  return PRODUCT_RULE_IDS.indexOf(ruleId) >= 0;
}
var SOLUTION_PM_HEADING = "Solution PM";
var OPPORTUNITIES = {
  PRODUCT_BRIEF_LINK: "opp_product_brief_link",
  PROTOTYPE_LINK: "opp_prototype_link",
  DEMO_LINK: "opp_demo_link",
  LAUNCH_METADATA: "opp_launch_metadata",
  EXACT_LAUNCH_DATE: "opp_exact_launch_date",
  DRIVING_SOLUTION: "opp_driving_solution",
  DEPENDENCIES_LINKED: "opp_dependencies_linked",
  CAPABILITY_GROUP: "opp_capability_group",
  DELIVERY_EPICS: "opp_delivery_epics",
  NEXT_CHECKPOINT: "opp_next_checkpoint",
  ELEVATED_RISKS: "opp_elevated_risks",
  PILLAR_LABEL: "opp_pillar_label",
  ADDITIONAL_LINKS: "opp_additional_links"
};
var SECTION_RULES = {
  vision_missing: { label: "Vision Missing", heading: L1_HEADINGS.vision, l1: true, l2: false },
  priorities_missing: {
    label: "Priorities Missing",
    heading: L1_HEADINGS.priorities,
    l1: true,
    l2: false
  },
  north_star_metric_missing: {
    label: "North Star Metric Missing",
    heading: L1_HEADINGS.northStar,
    l1: true,
    l2: false
  },
  rationale_missing: {
    label: "Rationale Missing",
    heading: L1_HEADINGS.rationale,
    l1: true,
    l2: false
  },
  partner_strategy_missing: {
    label: "Partner Strategy Missing",
    heading: L1_HEADINGS.partnerStrategy,
    l1: true,
    l2: false
  },
  ux_lead_missing: {
    label: "UXD Lead Missing",
    heading: L1_HEADINGS.uxdLead,
    l1: true,
    l2: false
  },
  pmo_lead_missing: {
    label: "TPM Lead Missing",
    heading: L1_HEADINGS.tpmLead,
    l1: true,
    l2: false
  },
  scope_missing: { label: "Scope Missing", heading: L2_HEADINGS.scope, l1: false, l2: true },
  customer_zero_date_missing: {
    label: "Customer Zero Date Missing",
    heading: L2_HEADINGS.customerZeroDate,
    l1: false,
    l2: true
  },
  beta_date_missing: {
    label: "Beta Date Missing",
    heading: L2_HEADINGS.betaDate,
    l1: false,
    l2: true
  }
};
var INITIATIVE_CONFIG = {
  PROJECT_NAME: "Tech PMO",
  PROJECT_KEY: "TPMO",
  TYPE_INITIATIVE: "Initiative",
  TYPE_EPIC: "Epic",
  LINK_TYPE_NAME: JIRA_LINK_TYPE_CONTENTS,
  LINK_OUTWARD_DESC: JIRA_LINK_CHILD_TO_PARENT,
  LINK_INWARD_DESC: JIRA_LINK_PARENT_TO_CHILD,
  DEFAULT_FIELDS: {
    statusUpdate: "customfield_24320",
    programStatus: "customfield_37121",
    eapDate: "customfield_39724",
    gaDate: "customfield_39725",
    nextMilestone: "customfield_39821",
    productManager: "customfield_39721",
    engineeringManager: "customfield_39720"
  },
  EXCLUDED_KEYS: ["TPMO-240"],
  STALE_STATUS_DAYS: 7,
  TIME_ZONE: "America/Chicago",
  DIGEST_WEEKDAY: 3,
  DIGEST_HOUR: 8,
  MAX_ISSUES: 1e3,
  PAGE_SIZE: 100,
  PROP_LAST_DIGEST_KEY: "IAT_LAST_DIGEST_RUN_YMD",
  PROP_DIGEST_SENT_KEY: "IAT_DIGEST_SENT",
  CACHE_SLACK_USER_PREFIX: "iat_slack_user_"
};
function isExcludedKey(key) {
  const list = INITIATIVE_CONFIG.EXCLUDED_KEYS || [];
  const k = String(key || "").toUpperCase();
  for (const entry of list) {
    if (String(entry).toUpperCase() === k) return true;
  }
  return false;
}

// src/help.ts
var COMMAND_GUIDE = {
  hygiene: {
    usage: "initiative hygiene [mine | --assignee <user> | --key <ISSUE-KEY>] [filters] [options]",
    example: "initiative hygiene mine --json",
    help: "initiative hygiene --help"
  },
  tickets: {
    usage: "initiative tickets [mine | --assignee <user> | --key <ISSUE-KEY>] [filters] [options]",
    example: "initiative tickets mine --json",
    help: "initiative tickets --help"
  },
  gaps: {
    usage: "initiative gaps [mine | --assignee <user> | --key <ISSUE-KEY>] [--level L1|L2] [options]",
    example: "initiative gaps --level L2 --json",
    help: "initiative gaps --help"
  },
  "l1-suggest": {
    usage: "initiative l1-suggest --all | --key <ISSUE-KEY>",
    example: "initiative l1-suggest --all --json",
    help: "initiative l1-suggest --help"
  },
  cone: {
    usage: "initiative cone <KEY[:YYYY-MM-DD]>... [options]",
    example: "initiative cone ABC-101:2026-11-01 --json",
    help: "initiative cone --help"
  },
  epics: {
    usage: "initiative epics <PROJECT | EPIC-KEY>... [--include-excluded] [options]",
    example: "initiative epics ABC --json",
    help: "initiative epics --help"
  }
};
var GENERAL_GUIDE = {
  usage: "initiative <hygiene|tickets|gaps|l1-suggest|cone|epics> [options]",
  example: "initiative hygiene mine --json",
  help: "initiative --help"
};
function guideFor(command) {
  return COMMAND_GUIDE[command] ?? GENERAL_GUIDE;
}
function renderHelp() {
  return `initiative \u2014 Initiative Jira Hygiene findings on the command line.

Usage:
  initiative hygiene [selector] [options]
  initiative tickets [selector] [options]
  initiative gaps [selector] [options]
  initiative l1-suggest --all | --key <ISSUE-KEY>
  initiative cone <KEY[:YYYY-MM-DD]>... [options]
  initiative epics <PROJECT | EPIC-KEY>... [options]
  initiative <command> --help
  initiative --help
  initiative --version

Commands:
  hygiene                 Hygiene findings only (tickets that failed a rule).
  tickets                 One row per L1/L2, including clean tickets, with
                          Program Status / RAG, dates, and joined finding ids.
  gaps                    Dashboard owner-item gaps that hygiene does not
                          already cover. Overlapping reasons are omitted.
  l1-suggest              Narrative context for L1 Status Update drafts: every
                          active Initiative with its linked L2s (Done ones
                          too), sorted worst first. JSON only. Takes --all, or
                          --key for one Initiative. No RAG is suggested.
  cone                    Cone-of-probability forecast for each ticket named,
                          with the optimistic, average, and pessimistic
                          completion days, and a link to the cone in the web
                          app. Add :YYYY-MM-DD to a key to judge it against a
                          need-by day: ON TRACK when the average day is on or
                          before it, AT RISK when it is not (and whether only
                          the optimistic day reaches it). A need-by day that
                          has passed on an open ticket is AT RISK and overdue,
                          even with nothing to forecast from. Walks the tree
                          as the web app does: an Initiative's child epics,
                          nested epics, and each epic's "Epic Link" tickets.
                          An epic with no child tickets is reported as such.
                          Done tickets and non-epics are reported without a
                          cone.
  epics                   Initiative Gap Finder classification for each epic in
                          the projects (ABC) or epics (ABC-123) named: Initiative,
                          Capability, KTLO, or Unclassified, the parent chain
                          that placed it, and why an Unclassified epic has no
                          chain. Uses the Gap Finder's own rules, so a row
                          matches the dashboard for the same Jira data.

Selectors (mutually exclusive; omit for the whole TPMO population):
  mine                    Issues assigned to you, resolved from your own Jira
                          credentials.
  --assignee <user>       One person. Accepts a username, email address, email
                          local part, Jira user key, Atlassian account id, or
                          display name, case-insensitively.
  --key <ISSUE-KEY>       One issue.

Filters (apply after evaluation; combine freely):
  --group gap|rule        Hygiene group (hygiene and tickets only). On tickets,
                          keeps rows that have at least one matching finding.
  --rule <id>             Hygiene rule id (hygiene and tickets only).
  --level L1|L2           Initiative vs capability.
  --pillar <id|name|none> P&T pillar, by id or name in any case; none keeps
                          tickets with no pillar, including Growth tickets
                          (grc, growth_solutions) that Jira Hygiene shows
                          under Growth. Epics take their parent Initiative's
                          pillars. Pillar ids:
                          financial-reporting, sustainability,
                          reports-productivity, data-foundation,
                          ai-automation, frameworks, platops, pt-operations

Options:
  --all                   Every active Initiative (l1-suggest only).
  --include-excluded      Also list the epics the Gap Finder leaves out, with
                          the reason (epics only).
  --fresh                 Refetch from Jira instead of reusing the disk cache.
  --json                  Force JSON output.
  --table                 Force table output.
  --input <file>          Forecast from Jira issues in a file instead of fetching
                          them: no credentials, no network (cone only). The
                          file must be no older than the cache window.
                          --add-issues, --add-children and
                          --add-parent-children build it from Jira MCP
                          results.
  --base-url <url>        Override JIRA_BASE_URL for this run. Must be https.
  -h, --help              Show this help and exit.
  --version               Show the version and exit.

Output defaults to a table when stdout is a terminal and JSON otherwise.

Environment:
  JIRA_BASE_URL           Required, and must be https:// \u2014 the token is sent on
                          every request. e.g. https://jira.example.com
  JIRA_API_TOKEN          Required. Jira personal access token (Bearer) or
                          Atlassian API token (Basic, with JIRA_EMAIL).
  JIRA_EMAIL              Optional. Set to authenticate with Basic instead of
                          Bearer.
  JIRA_AUTH_TYPE          Optional. bearer | basic, forcing the mode.
  JIRA_REST_SEARCH_VERSION
                          Optional. 2 (default) or 3.
  INITIATIVE_CACHE_TTL    Optional. Seconds to reuse Jira data cached on disk
                          (default 600). 0 turns the cache off.
  JIRA_EPIC_LINK_FIELD    Optional. The "Epic Link" field id epics reads
                          (default customfield_13721).

Exit codes:
  0  hygiene/gaps: nothing matched. tickets: scan succeeded (inventory).
     cone: no ticket is AT RISK, DELIVERED LATE, or not found.
     epics: no epic is Unclassified or Capability, and every key was found.
     Also --help and --version.
  1  hygiene/gaps: at least one row matched.
     l1-suggest never exits 1; 0 means the pull succeeded.
     cone: at least one ticket is AT RISK, DELIVERED LATE, or not found.
     epics: an epic is Unclassified or Capability, or a key was not found.
  2  Usage error, missing credentials, or Jira could not be reached.
     cone --input: an unreadable or stale file.
  3  cone --input: the file lacks tickets the walk needs; "needs" lists them.

Errors:
  Failures print a short message plus a usage line and a copy-pasteable example
  on stderr. With --json they print one JSON object instead:
  {"error":{"code":"usage","message":"...","usage":"...","example":"..."}}
  Codes: usage, missing_credentials, invalid_config, identity_unavailable,
  invalid_input, stale_input, request_failed. Notes about the data ("Note: ...") stay plain text.

Examples:
  initiative hygiene mine --json
  initiative hygiene --assignee jamie.ellis --json
  initiative hygiene --key TPMO-498 --json
  initiative hygiene --group gap --level L1
  initiative tickets mine --json
  initiative tickets --rule status_update_missing
  initiative gaps --level L2
  initiative l1-suggest --all --json > l1-suggest.json
  initiative hygiene --pillar frameworks
  initiative cone ABC-101:2026-11-01 ABC-202:2026-10-31 --json
  initiative epics ABC XYZ --json
  initiative epics ABC-123
  initiative hygiene mine || echo "clean up your tickets"

Every hygiene, tickets, and gaps run scans the whole TPMO population, because
two rules need sibling and parent context. Selectors and filters apply after
evaluation, so --key is not a single-issue fetch there. l1-suggest --key fetches
only that Initiative and its L2s.

Jira reads are cached on disk (~/.cache/initiative-cli, or $XDG_CACHE_HOME) for
10 minutes, so runs on one machine share a fetch; runs that start together wait
for the first one. Requests are paced at 3 per second and back off when Jira
says it is busy.
`;
}
var SELECTORS = `Selectors (mutually exclusive; omit for the whole TPMO population):
  mine                    Issues assigned to you, resolved from your own Jira
                          credentials.
  --assignee <user>       One person: username, email, email local part, Jira
                          user key, Atlassian account id, or display name.
  --key <ISSUE-KEY>       One issue.
`;
var PILLAR_IDS = [...DEFAULT_PILLARS.map((pillar) => pillar.id), "none"].join(", ");
var GAPS_FILTERS = `Filters:
  --level L1|L2           Initiative vs capability.
  --pillar <id|name|none> P&T pillar, by id or name. Ids: ${PILLAR_IDS}
`;
function ruleFilters(groupNote) {
  return `Filters (apply after evaluation; combine freely):
  --group gap|rule        Hygiene group.${groupNote}
  --rule <id>             Hygiene rule id.
  --level L1|L2           Initiative vs capability.
  --pillar <id|name|none> P&T pillar, by id or name. Ids: ${PILLAR_IDS}
`;
}
var HYGIENE_FILTERS = ruleFilters("");
var TICKETS_FILTERS = ruleFilters(`
                          On tickets, keeps rows with at least one matching
                          finding.`);
var OPTIONS = `Options:
  --json                  Force JSON output (the default when piped).
  --table                 Force table output (the default on a terminal).
  --fresh                 Refetch from Jira instead of reusing the disk cache.
  --base-url <url>        Override JIRA_BASE_URL for this run. Must be https.
  -h, --help              Show this help and exit.
`;
var ENVIRONMENT = `Environment:
  JIRA_BASE_URL           Required, https://. e.g. https://jira.example.com
  JIRA_API_TOKEN          Required. Jira personal access token.
  JIRA_EMAIL              Optional. Set it to use an Atlassian API token (Basic).
`;
var MORE = 'Run "initiative --help" for every environment variable and the cache rules.\n';
var ROW_EXIT_CODES = `Exit codes:
  0  Nothing matched.
  1  At least one row matched (the rows are still printed).
  2  Usage error, missing credentials, or Jira could not be reached.
`;
function commandPage(name, summary, body, examples) {
  const { usage } = guideFor(name);
  return [
    `initiative ${name} \u2014 ${summary}

Usage:
  ${usage}
`,
    ...body,
    `Examples:
${examples.map((line) => `  ${line}`).join("\n")}
`,
    MORE
  ].join("\n");
}
function renderCommandHelp(command) {
  switch (command) {
    case "hygiene":
      return commandPage(
        "hygiene",
        "hygiene findings (tickets that failed a rule).",
        [SELECTORS, HYGIENE_FILTERS, OPTIONS, ENVIRONMENT, ROW_EXIT_CODES],
        [
          "initiative hygiene mine --json",
          "initiative hygiene --assignee jamie.ellis --json",
          "initiative hygiene --key TPMO-498 --json",
          "initiative hygiene --group gap --level L1",
          'initiative hygiene mine || echo "clean up your tickets"'
        ]
      );
    case "tickets":
      return commandPage(
        "tickets",
        "one row per L1/L2, including clean tickets.",
        [
          SELECTORS,
          TICKETS_FILTERS,
          OPTIONS,
          ENVIRONMENT,
          `Exit codes:
  0  The scan succeeded, whether or not any row matched.
  2  Usage error, missing credentials, or Jira could not be reached.
`
        ],
        [
          "initiative tickets mine --json",
          "initiative tickets --rule status_update_missing",
          "initiative tickets --level L1 --pillar frameworks --json"
        ]
      );
    case "gaps":
      return commandPage(
        "gaps",
        "dashboard owner-item gaps that hygiene does not already cover.",
        [SELECTORS, GAPS_FILTERS, OPTIONS, ENVIRONMENT, ROW_EXIT_CODES],
        [
          "initiative gaps --level L2 --json",
          "initiative gaps mine --json",
          "initiative gaps --key TPMO-498"
        ]
      );
    case "l1-suggest":
      return commandPage(
        "l1-suggest",
        "context for L1 Status Update drafts, as JSON.",
        [
          `Selectors (pick exactly one):
  --all                   Every active Initiative with its linked L2s.
  --key <ISSUE-KEY>       One Initiative and its L2s.
`,
          `Options:
  --json                  Accepted; output is always JSON.
  --fresh                 Refetch from Jira instead of reusing the disk cache.
  --base-url <url>        Override JIRA_BASE_URL for this run. Must be https.
  -h, --help              Show this help and exit.
`,
          ENVIRONMENT,
          `Exit codes:
  0  The pull succeeded. l1-suggest never exits 1.
  2  Usage error, missing credentials, or Jira could not be reached.
`
        ],
        [
          "initiative l1-suggest --all --json",
          "initiative l1-suggest --all --json > l1-suggest.json",
          "initiative l1-suggest --key TPMO-498"
        ]
      );
    case "cone":
      return commandPage(
        "cone",
        "cone-of-probability forecast for the tickets named.",
        [
          `Arguments:
  <KEY[:YYYY-MM-DD]>...   One or more issue keys. Add :YYYY-MM-DD to judge a
                          ticket against a need-by day (ON TRACK when the
                          average day is on or before it, otherwise AT RISK).
`,
          `Options:
  --json                  Force JSON output.
  --table                 Force table output.
  --fresh                 Refetch from Jira instead of reusing the disk cache.
  --input <file>          Forecast from Jira issues in a JSON file instead of
                          fetching them; no credentials or network needed.
                          Shape: { "fetchedAt": "<ISO time>", "tickets":
                          { "ABC-1": { "issue": {...}, "children": [...] } } },
                          each issue as Jira returns it. Data older than
                          INITIATIVE_CACHE_TTL (600 s) is refused.
  --add-issues <file>     With --input: fold a Jira search result (key in
  --add-children <file>   (...)), ("Epic Link" in (...)), or
                          (parent = KEY OR "Parent Link" = KEY)
  --add-parent-children <file>
                          into the --input file, trimmed. Name the tickets
                          the query covered as KEY arguments. Prints a
                          summary instead of a forecast.
  --base-url <url>        Override JIRA_BASE_URL for this run. Must be https.
  -h, --help              Show this help and exit.
`,
          ENVIRONMENT,
          `Exit codes:
  0  No ticket is AT RISK, DELIVERED LATE, or not found.
  1  At least one ticket is AT RISK, DELIVERED LATE, or not found.
  2  Usage error, missing credentials, or Jira could not be reached.
     With --input: an unreadable, invalid, or stale file.
  3  With --input: the file lacks tickets the walk needs. The JSON \`needs\`
     lists them; add them and run again.
`
        ],
        ["initiative cone ABC-101:2026-11-01 --json", "initiative cone ABC-202 ABC-303:2026-12-15"]
      );
    case "epics":
      return commandPage(
        "epics",
        "Initiative Gap Finder classification, one row per epic.",
        [
          `Arguments:
  <PROJECT | EPIC-KEY>... Project keys (ABC) read every epic the Gap Finder
                          counts in that project this year. Epic keys
                          (ABC-123) read just those epics, and list them even
                          when the Gap Finder leaves them out.
`,
          `Groups:
  initiative              The chain reaches a TPMO Initiative through an L2.
  capability              Linked straight to the Initiative (counts as
                          incorrectly mapped).
  ktlo                    The chain reaches TPMO-817.
  unclassified            No chain, or chains to both KTLO and an initiative.
                          reason says why: no_upward_link,
                          no_initiative_in_chain, depth_exceeded, cycle,
                          lookup_failed, dual_linked. explanation is the
                          sentence the table prints, naming the key where the
                          chain breaks.
`,
          `Options:
  --include-excluded      Also list epics the Gap Finder leaves out (excluded
                          statuses, inactive this year), with the reason.
  --json                  Force JSON output.
  --table                 Force table output.
  --fresh                 Refetch from Jira instead of reusing the disk cache.
  --base-url <url>        Override JIRA_BASE_URL for this run. Must be https.
  -h, --help              Show this help and exit.
`,
          ENVIRONMENT,
          `Exit codes:
  0  No epic is unclassified or capability, and every key was found.
  1  At least one epic is unclassified or capability, or a key was not found.
  2  Usage error, missing credentials, or Jira could not be reached.
`
        ],
        ["initiative epics ABC --json", "initiative epics ABC XYZ-123 --include-excluded"]
      );
    default:
      return renderHelp();
  }
}
function renderVersion(pkgVersion) {
  return `initiative-cli ${pkgVersion}
`;
}

// src/env.ts
var FIELD_ID_VARS = {
  statusUpdate: "CF_STATUS_UPDATE",
  programStatus: "CF_PROGRAM_STATUS",
  eapDate: "CF_EAP_DATE",
  gaDate: "CF_GA_DATE",
  nextMilestone: "CF_NEXT_MILESTONE",
  productManager: "CF_PRODUCT_MANAGER",
  engineeringManager: "CF_ENGINEERING_MANAGER"
};
var MISSING_EXAMPLES = {
  JIRA_BASE_URL: "https://jira.example.com",
  JIRA_API_TOKEN: "'<jira-token>'"
};
var SETUP_HINT = "See apps/initiative-cli/README.md for setup.";
function read(env, name) {
  return normalizeScriptProperty(env[name]);
}
function httpsProblem(baseUrl, source) {
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return `${source} must be an absolute https:// URL, for example https://jira.example.com. ${SETUP_HINT}`;
  }
  if (parsed.protocol.toLowerCase() !== "https:") {
    return `${source} must use https://. The Jira token is sent as an Authorization header on every request, so ${parsed.protocol}// would expose it. ${SETUP_HINT}`;
  }
  return "";
}
function readJiraConfig(env, baseUrlOverride = "", command = "") {
  const override = normalizeScriptProperty(baseUrlOverride);
  const baseUrl = normalizeBaseUrl(override || read(env, "JIRA_BASE_URL"));
  const token = read(env, "JIRA_API_TOKEN");
  const email = read(env, "JIRA_EMAIL");
  const authTypeRaw = read(env, "JIRA_AUTH_TYPE");
  const missing = [];
  if (!baseUrl) missing.push("JIRA_BASE_URL");
  if (!token) missing.push("JIRA_API_TOKEN");
  if (missing.length) {
    const assignments = missing.map((name) => `${name}=${MISSING_EXAMPLES[name]}`).join(" ");
    return {
      ok: false,
      code: "missing_credentials",
      message: `Missing required environment ${missing.length > 1 ? "variables" : "variable"}: ${missing.join(", ")}. ${SETUP_HINT}`,
      example: `export ${assignments}; ${guideFor(command).example}`
    };
  }
  const schemeProblem = httpsProblem(baseUrl, override ? "--base-url" : "JIRA_BASE_URL");
  if (schemeProblem) return { ok: false, code: "invalid_config", message: schemeProblem };
  const authType = resolveAuthMode({ email, authTypeRaw });
  if (authType === "basic" && !email) {
    return {
      ok: false,
      code: "invalid_config",
      message: `JIRA_AUTH_TYPE=basic requires JIRA_EMAIL. Omit JIRA_AUTH_TYPE to use a Bearer token. ${SETUP_HINT}`
    };
  }
  const basicEncoded = authType === "basic" ? Buffer.from(`${email}:${token}`).toString("base64") : "";
  const authorization = buildAuthorizationHeader({ token, authType, basicEncoded });
  const fieldIds = {};
  for (const [name, envVar] of Object.entries(FIELD_ID_VARS)) {
    fieldIds[name] = read(env, envVar) || INITIATIVE_CONFIG.DEFAULT_FIELDS[name];
  }
  return {
    ok: true,
    config: {
      baseUrl,
      token,
      email,
      authType,
      authorization,
      searchVersion: read(env, "JIRA_REST_SEARCH_VERSION") || DEFAULT_REST_SEARCH_VERSION,
      fieldIds,
      // Jira echoes the bare base64 blob without the `Basic ` prefix in some error bodies.
      secrets: [token, authorization, basicEncoded].filter(Boolean)
    }
  };
}
function redactSecrets(text, secrets = []) {
  let out = text == null ? "" : String(text);
  for (const secret of secrets) {
    if (!secret) continue;
    out = out.split(String(secret)).join("***");
  }
  return out;
}

// src/jira-client.ts
var JiraError = class extends Error {
  code;
  constructor(message, code) {
    super(message);
    this.name = "JiraError";
    this.code = code;
  }
};
var CLI_PACING = { requestsPerSecond: 3, burst: 5 };
var CLI_BACKOFF_POLICY = {
  ...DEFAULT_BACKOFF_POLICY,
  runtimeMaxMs: 15 * 60 * 1e3
};
var defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function createJiraClient({
  config,
  fetchImpl = fetch,
  sleep = defaultSleep,
  now = Date.now,
  random = Math.random,
  pacing = CLI_PACING
}) {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const apiVersion = preferRestV2(config.searchVersion) ? 2 : 3;
  const secrets = config.secrets;
  const startedAt = now();
  const paced = pacing.requestsPerSecond > 0 && pacing.burst >= 1;
  let tokens = paced ? Math.floor(pacing.burst) : 0;
  let refilledAt = startedAt;
  let sleptMs = 0;
  function redact(text) {
    return redactSecrets(text, secrets);
  }
  async function pace() {
    if (!paced) return;
    const t = now();
    tokens = Math.min(
      Math.floor(pacing.burst),
      tokens + Math.max(0, t - refilledAt) * pacing.requestsPerSecond / 1e3
    );
    refilledAt = Math.max(refilledAt, t);
    if (tokens < 1) {
      const waitMs = Math.ceil((1 - tokens) * 1e3 / pacing.requestsPerSecond);
      await sleep(waitMs);
      tokens = 1;
      refilledAt += waitMs;
    }
    tokens -= 1;
  }
  async function send(url) {
    await pace();
    try {
      return await fetchImpl(url, {
        method: "GET",
        redirect: "manual",
        headers: {
          Authorization: config.authorization,
          Accept: "application/json"
        }
      });
    } catch (err) {
      const reason = redact(err instanceof Error && err.message ? err.message : err);
      throw new JiraError(`Could not reach Jira at ${baseUrl}: ${reason}`, "NETWORK");
    }
  }
  async function getWithBackoff(url) {
    for (let attempt = 0; ; attempt++) {
      const res = await send(url);
      const retryAfter = parseRetryAfter(res.headers && res.headers.get("retry-after"), now());
      const plan = planBackoff({
        statusCode: res.status,
        attempt,
        retryAfter,
        sleptMs,
        elapsedMs: now() - startedAt,
        idempotent: true,
        jitter: random(),
        policy: CLI_BACKOFF_POLICY
      });
      if (!plan.retry) return res;
      await res.text().catch(() => "");
      sleptMs += plan.delayMs;
      await sleep(plan.delayMs);
    }
  }
  async function getJson(url) {
    const res = await getWithBackoff(url);
    const body = await res.text();
    const interpreted = interpretJiraResponse({
      statusCode: res.status,
      body,
      authType: config.authType,
      location: res.headers && res.headers.get("location") || ""
    });
    if (!interpreted.ok) {
      throw new JiraError(redact(interpreted.message), interpreted.error);
    }
    return interpreted.data;
  }
  return {
    async myself() {
      const data = await getJson(`${baseUrl}/rest/api/${apiVersion}/myself`);
      return {
        key: data.key || data.accountId || "",
        accountId: data.accountId || "",
        name: data.name || "",
        emailAddress: data.emailAddress || "",
        displayName: data.displayName || ""
      };
    },
    async searchAll({
      jql,
      fields = [],
      maxIssues = 1e3,
      pageSize = 100
    }) {
      const cleanJql = stripJqlComments(jql);
      const issues = [];
      let total = 0;
      let startAt = 0;
      let more = false;
      for (; ; ) {
        const maxResults = Math.min(pageSize, maxIssues - issues.length);
        if (maxResults <= 0) break;
        const url = baseUrl + buildSearchGetPath({ jql: cleanJql, fields, startAt, maxResults, apiVersion });
        assertGetUrlLength(url);
        const data = await getJson(url);
        const pageIssues = data.issues || [];
        for (const issue of pageIssues) issues.push(issue);
        startAt += pageIssues.length;
        if (typeof data.total === "number") {
          total = data.total;
          more = startAt < total;
        } else {
          total = issues.length;
          more = pageIssues.length > 0;
        }
        if (!pageIssues.length || !more) break;
      }
      return { issues, total: total || issues.length, capped: total > issues.length || more };
    }
  };
}

// src/cone-tree.ts
var STORY_POINTS_FIELD = "customfield_10214";
var WALK_FIELDS = [
  "assignee",
  "created",
  STORY_POINTS_FIELD,
  "description",
  "issuelinks",
  "issuetype",
  "status",
  "subtasks",
  "summary",
  "labels",
  "resolutiondate",
  "resolution",
  "duedate"
];
var SEARCH_LIMIT = 1e3;
function isInitiativeIssueType(issueType) {
  return /initiative/i.test(issueType || "");
}
function isMissing(err) {
  return err instanceof JiraError && err.code === "HTTP_ERROR" && /does not exist/i.test(err.message);
}
function createJiraTreeSource(client) {
  return {
    async getIssue(key) {
      try {
        const found = await client.searchAll({
          jql: `key = ${key}`,
          fields: WALK_FIELDS,
          maxIssues: 1
        });
        return found.issues[0];
      } catch (err) {
        if (!isMissing(err)) throw err;
        return void 0;
      }
    },
    async query(jql, maxResults, kind) {
      try {
        const found = await client.searchAll({ jql, fields: WALK_FIELDS, maxIssues: maxResults });
        return { issues: found.issues, capped: found.capped };
      } catch (err) {
        if (kind.type === "parent-link" && err instanceof JiraError && err.code === "HTTP_ERROR") {
          return { issues: [], capped: false };
        }
        throw err;
      }
    }
  };
}
function parseIssue(issue) {
  const fields = issue.fields || {};
  const points = fields[STORY_POINTS_FIELD];
  const links = [];
  for (const link of Array.isArray(fields["issuelinks"]) ? fields["issuelinks"] : []) {
    if (!link || !link.type) continue;
    if (link.inwardIssue) {
      links.push({
        ...link.id !== void 0 && { id: link.id },
        type: link.type.inward,
        targetKey: link.inwardIssue.key,
        direction: "inward"
      });
    } else if (link.outwardIssue) {
      links.push({
        ...link.id !== void 0 && { id: link.id },
        type: link.type.outward,
        targetKey: link.outwardIssue.key,
        direction: "outward"
      });
    }
  }
  const category = fields["status"] && fields["status"].statusCategory;
  const node = {
    nodeId: issue.key ?? "",
    summary: fields["summary"] || "",
    description: fields["description"] || "",
    status: fields["status"] ? fields["status"].name : "Unknown",
    statusCategory: category ? category.name : null,
    isComplete: category ? category.name === "Done" || category.key === "done" : false,
    issueType: fields["issuetype"] ? fields["issuetype"].name : "Unknown",
    ...points !== void 0 && { points },
    effortPoints: points || 0,
    created: fields["created"] || null,
    resolutionDate: fields["resolutiondate"] || null,
    labels: fields["labels"] || [],
    children: [],
    parents: [],
    links,
    subtaskKeys: (fields["subtasks"] || []).map((sub) => sub.key)
  };
  return node;
}
var MissingIssue = class extends Error {
  key;
  constructor(key) {
    super(`Issue ${key} could not be loaded.`);
    this.key = key;
  }
};
var TreeWalk = class {
  source;
  nodes = /* @__PURE__ */ new Map();
  raw = /* @__PURE__ */ new Map();
  epicChildrenSet = /* @__PURE__ */ new Set();
  traversedEpicKeys = /* @__PURE__ */ new Set();
  dependencyOnlyKeys = /* @__PURE__ */ new Set();
  skippedDependencyEpicKeys = /* @__PURE__ */ new Set();
  skippedDependencyEpics = [];
  warnings = [];
  /** The last query's answer was absent from a file-backed source. */
  lastQueryMissing = false;
  constructor(source) {
    this.source = source;
  }
  /** Start from an issue already fetched, so the walk does not fetch it again. */
  seed(issue) {
    this.cache([issue]);
  }
  /**
   * Walk from `key` and return what its forecast covers: an epic's own tickets
   * and its nested epics', or every child epic's under an Initiative.
   */
  async scope(key) {
    const rootNode = await this.populateNode(key);
    let rootEpicIds;
    let initiativeEpicKeys = [];
    if (isInitiativeIssueType(rootNode.issueType)) {
      const epics = await this.loadInitiativeChildEpics(rootNode.nodeId);
      rootEpicIds = epics.map((epic) => epic.nodeId);
      initiativeEpicKeys = rootEpicIds;
      for (const id of rootEpicIds) await this.walk(id);
    } else {
      await this.walk(rootNode.nodeId);
      rootEpicIds = [rootNode.nodeId];
    }
    const issues = [];
    for (const [nodeId, issue] of this.raw) {
      const type = issue.fields?.issuetype?.name;
      if (this.epicChildrenSet.has(nodeId) && !isEpicIssueTypeName(type) && !isInitiativeIssueType(type)) {
        issues.push(issue);
      }
    }
    return {
      issues,
      warnings: this.warnings,
      initiativeEpicKeys,
      skippedDependencyEpics: filterSkippedDependencyEpics(
        this.skippedDependencyEpics,
        this.dependencyOnlyKeys,
        this.epicChildrenSet,
        this.traversedEpicKeys
      )
    };
  }
  cache(issues) {
    return issues.map((issue) => {
      const id = String(issue.key ?? "").toUpperCase();
      const known = this.nodes.get(id);
      if (known) return known;
      const node = parseIssue(issue);
      node.nodeId = id;
      this.nodes.set(id, node);
      this.raw.set(id, issue);
      return node;
    });
  }
  async populateNode(rawKey) {
    const key = rawKey.toUpperCase();
    const cached = this.nodes.get(key);
    if (cached) return cached;
    const issue = await this.source.getIssue(key);
    if (!issue) throw new MissingIssue(key);
    return this.cache([issue])[0];
  }
  async query(jql, kind, context) {
    const result2 = await this.source.query(jql, SEARCH_LIMIT, kind);
    this.lastQueryMissing = !!result2.missing;
    if (result2.capped) {
      this.warnings.push(
        `${context} has more tickets than the fetch limit (${SEARCH_LIMIT}), so the forecast is partial.`
      );
    }
    return this.cache(result2.issues);
  }
  /** Fetch each key and keep the epics; one key that cannot be loaded does not fail the walk. */
  async loadEpicsForKeys(keys) {
    const out = [];
    for (const key of keys) {
      try {
        const other = await this.populateNode(key);
        if (isEpicIssueTypeName(other.issueType)) out.push(other);
      } catch (err) {
        if (!(err instanceof MissingIssue)) throw err;
        this.warnings.push(`${key} is linked but could not be loaded, so it is not counted.`);
      }
    }
    return out;
  }
  async loadInitiativeChildEpics(initiativeKey) {
    const initiative = await this.populateNode(initiativeKey);
    const parentNodes = await this.query(
      `parent = ${jqlValue(initiativeKey)}`,
      { type: "parent-children", key: initiativeKey },
      `The child issues of ${initiativeKey}`
    );
    if (this.lastQueryMissing) return [];
    let selection = selectInitiativeChildEpics({
      parentJqlEpics: epicIssuesFromSearch(parentNodes)
    });
    if (selection.source === "none") {
      let found = [];
      for (const candidate of initiativeChildEpicJqlCandidates(initiativeKey)) {
        found = epicIssuesFromSearch(
          await this.query(
            candidate.jql,
            { type: "parent-link", key: initiativeKey },
            candidate.label
          )
        );
        if (found.length > 0) break;
      }
      selection = selectInitiativeChildEpics({ queryParentLinkEpics: () => found });
    }
    if (selection.source === "none") {
      const subtasks = [];
      for (const key of initiative.subtaskKeys || []) {
        try {
          const sub = await this.populateNode(key);
          if (isEpicIssueTypeName(sub.issueType)) subtasks.push(sub);
        } catch (err) {
          if (!(err instanceof MissingIssue)) throw err;
          this.warnings.push(`Subtask ${key} could not be loaded, so it is not counted.`);
        }
      }
      selection = selectInitiativeChildEpics({ querySubtaskEpics: () => subtasks });
    }
    if (selection.source === "none") {
      const linked = await this.loadEpicsForKeys(hierarchyChildEpicKeys(initiative));
      selection = selectInitiativeChildEpics({ queryHierarchyLinkEpics: () => linked });
    }
    const composition = await this.loadEpicsForKeys(compositionChildEpicKeys(initiative));
    return mergeEpicNodeLists(selection.epics, composition);
  }
  addParent(child, parent) {
    if (!child.parents) child.parents = [];
    if (!parent.children) parent.children = [];
    if (!child.parents.includes(parent.nodeId)) child.parents.push(parent.nodeId);
    if (!parent.children.includes(child.nodeId)) parent.children.push(child.nodeId);
  }
  clearDependencyOnly(key) {
    this.dependencyOnlyKeys.delete(key);
    this.skippedDependencyEpicKeys.delete(key);
  }
  async walk(key) {
    const node = await this.populateNode(key);
    if (node.populated) return;
    node.populated = true;
    if (isEpicIssueTypeName(node.issueType)) {
      this.traversedEpicKeys.add(node.nodeId);
      this.clearDependencyOnly(node.nodeId);
      const epicChildren = await this.query(
        `"Epic Link" = ${jqlValue(node.nodeId)}`,
        { type: "epic-children", key: node.nodeId },
        `Epic ${node.nodeId}`
      );
      for (const childKey of classifyEpicWalkChildren(epicChildren).childKeys) {
        this.epicChildrenSet.add(childKey);
      }
      for (const child of epicChildren) {
        this.clearDependencyOnly(child.nodeId);
        this.addParent(child, node);
      }
      const composition = await this.loadEpicsForKeys(compositionChildEpicKeys(node));
      for (const epic of composition) {
        this.addParent(this.nodes.get(epic.nodeId) || epic, node);
        await this.walk(epic.nodeId);
      }
    }
    if (isInitiativeIssueType(node.issueType)) {
      const epics = await this.loadInitiativeChildEpics(node.nodeId);
      for (const epic of epics) {
        this.addParent(this.nodes.get(epic.nodeId) || epic, node);
        await this.walk(epic.nodeId);
      }
    }
    for (const link of dependencyLinksToFollow(node)) {
      if (!link.key) continue;
      let child;
      try {
        child = await this.populateNode(link.key);
      } catch (err) {
        if (!(err instanceof MissingIssue)) throw err;
        this.warnings.push(`${link.key} is a linked dependency but could not be loaded.`);
        continue;
      }
      this.addParent(child, node);
      if (!this.epicChildrenSet.has(child.nodeId)) this.dependencyOnlyKeys.add(child.nodeId);
    }
    for (const childKey of node.children || []) {
      if (isDependencyOnlyChild(childKey, this.dependencyOnlyKeys, this.epicChildrenSet)) {
        const dependency = this.nodes.get(childKey);
        if (dependency && shouldRecordSkippedDependencyEpic({
          childKey,
          issueType: dependency.issueType || "",
          dependencyOnlyKeys: this.dependencyOnlyKeys,
          epicChildrenSet: this.epicChildrenSet,
          traversedEpicKeys: this.traversedEpicKeys,
          skippedDependencyEpicKeys: this.skippedDependencyEpicKeys
        })) {
          this.skippedDependencyEpicKeys.add(childKey);
          this.skippedDependencyEpics.push({ key: childKey, summary: dependency.summary || "" });
        }
        continue;
      }
      await this.walk(childKey);
    }
  }
};

// src/cone.ts
var CONE_SCHEMA_VERSION = 1;
var KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;
var DATE_PATTERN = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
function normalizeDate(text) {
  const match = DATE_PATTERN.exec(String(text).trim());
  if (!match) return "";
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  const real = check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
  if (!real) return "";
  return `${match[1]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
function parseConeTarget(arg) {
  const split = arg.indexOf(":");
  const key = (split === -1 ? arg : arg.slice(0, split)).trim();
  const dateText = split === -1 ? "" : arg.slice(split + 1).trim();
  if (!KEY_PATTERN.test(key)) {
    return { ok: false, message: `${arg} is not an issue key. Use KEY or KEY:YYYY-MM-DD.` };
  }
  if (split === -1)
    return { ok: true, target: { key: key.toUpperCase(), needBy: "", needByAsEntered: "" } };
  const needBy = normalizeDate(dateText);
  if (!needBy) {
    return {
      ok: false,
      message: `Need-by "${dateText}" for ${key} is not a date. Use YYYY-MM-DD.`
    };
  }
  return {
    ok: true,
    target: {
      key: key.toUpperCase(),
      needBy,
      // Kept only when normalizing changed it, so the report can say so.
      needByAsEntered: needBy === dateText ? "" : dateText
    }
  };
}
function dayOf(iso) {
  if (!iso) return "";
  const text = String(iso);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const parsed = new Date(text.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString().slice(0, 10);
}
function resolutionDayOf(iso) {
  const text = iso ? String(iso) : "";
  return /^\d{4}-\d{2}-\d{2}T/.test(text) ? text.slice(0, 10) : dayOf(text);
}
var NOT_DELIVERED_RESOLUTION = /won'?t|will not|duplicate|cannot reproduce|can'?t reproduce|rejected|declined|invalid|obsolete|abandon|cancel/i;
function undeliveredResolution(issue) {
  const resolution = issue.fields && issue.fields["resolution"];
  const name = resolution && resolution.name || "";
  return NOT_DELIVERED_RESOLUTION.test(name) ? name : "";
}
function isDone(issue) {
  const category = issue.fields && issue.fields.status && issue.fields.status.statusCategory;
  return !!category && (category.key === "done" || category.name === "Done");
}
function judge({
  state,
  needBy,
  deliveredOn,
  dueDate,
  forecast,
  today
}) {
  const none = {
    verdict: "",
    needsOptimistic: false,
    beyondCone: false,
    overdue: false
  };
  if (!needBy) return none;
  const unknown = { ...none, verdict: "unknown" };
  const open = state === "no_children" || state === "no_history" || state === "not_epic";
  if (open && needBy < today) {
    return { verdict: "at_risk", needsOptimistic: false, beyondCone: true, overdue: true };
  }
  if (state === "delivered") {
    if (!deliveredOn) return unknown;
    return { ...none, verdict: deliveredOn > needBy ? "delivered_late" : "delivered" };
  }
  if (state === "forecast" && forecast) {
    if (forecast.averageEnd <= needBy) return { ...none, verdict: "on_track" };
    const passed = needBy < today;
    return {
      verdict: "at_risk",
      needsOptimistic: !passed && !!forecast.earliestEnd && forecast.earliestEnd <= needBy,
      beyondCone: passed || !!forecast.earliestEnd && forecast.earliestEnd > needBy,
      overdue: passed
    };
  }
  if (state === "not_epic" && dueDate) {
    if (dueDate < today) return unknown;
    return { ...none, verdict: dueDate <= needBy ? "on_track" : "at_risk" };
  }
  return unknown;
}
var FETCH_CONCURRENCY = 4;
var REASONS = {
  not_found: "Jira did not return this ticket.",
  no_children: `No child tickets yet. Create the epic's tickets (an "Epic Link" to this epic) before a forecast is possible.`,
  no_history: "Child tickets exist but none is done, so there is no velocity to project from. Open the cone to enter one.",
  not_epic: "Not an epic, so there is no cone. A due date is used when one is set."
};
var INITIATIVE_NO_EPICS_REASON = "No child epics were found for this Initiative.";
var UNDATED_DELIVERY_REASON = "Done, but Jira has no resolution date, so on time or late cannot be judged.";
function buildConeResult({
  target,
  root,
  children,
  scope,
  config,
  today
}) {
  const fields = root && root.fields || {};
  const issueType = fields.issuetype && fields.issuetype.name || "";
  const warnings = [];
  const dueDate = dayOf(fields["duedate"]);
  let state = "not_found";
  let deliveredOn = "";
  let forecast = null;
  let reasonOverride = "";
  if (root && isDone(root) && undeliveredResolution(root)) {
    state = "cancelled";
    reasonOverride = `Closed as ${undeliveredResolution(root)}, so it was not delivered.`;
  } else if (root && isDone(root)) {
    state = "delivered";
    deliveredOn = resolutionDayOf(fields.resolutiondate);
    if (!deliveredOn) reasonOverride = UNDATED_DELIVERY_REASON;
  } else if (root && !isEpicIssueTypeName(issueType) && !isInitiativeIssueType(issueType)) {
    state = "not_epic";
  } else if (root) {
    for (const note of scope && scope.warnings || []) warnings.push(note);
    const skipped = scope && scope.skippedDependencyEpics || [];
    if (skipped.length) {
      const shown = skipped.slice(0, 5).map((entry) => entry.key).join(", ");
      const more = skipped.length > 5 ? ` and ${skipped.length - 5} more` : "";
      warnings.push(
        `${skipped.length} epic(s) linked only as a dependency (${shown}${more}) are not counted, as in the web app.`
      );
    }
    const summary = computeTicketPointsSummary(children.map(parseIssue));
    if (!summary.ticketsWithDates.length) {
      state = "no_children";
      if (isInitiativeIssueType(issueType) && !(scope && scope.initiativeEpicKeys.length)) {
        reasonOverride = INITIATIVE_NO_EPICS_REASON;
      }
    } else {
      const response = buildBurnupResponseFromRaw(
        {
          epicId: target.key,
          epicName: fields.summary || target.key,
          epicSummary: fields.summary || "",
          tickets: summary.ticketsWithDates,
          totalPoints: summary.totalPoints,
          unpointedAverage: summary.unpointedAverage,
          unpointedCount: summary.unpointedCount
        },
        {}
      );
      const cone = shapeConeResponse(response, target.key, "epic");
      if (response.completeNoResolutionDateCount > 0) {
        warnings.push(
          `${response.completeNoResolutionDateCount} done ticket(s) have no resolution date, so they are not counted in velocity. The web app dates them from their history; open the cone for that.`
        );
      }
      if (cone.averageEnd) {
        state = "forecast";
        forecast = {
          earliestEnd: dayOf(cone.earliestEnd),
          averageEnd: dayOf(cone.averageEnd),
          latestEnd: dayOf(cone.latestEnd),
          totalPoints: cone.totalPoints ?? 0,
          completedPoints: cone.completedPoints ?? 0,
          ticketCount: cone.ticketCount ?? 0,
          unpointedCount: cone.unpointedCount ?? 0,
          velocityMean: cone.velocity ? cone.velocity.mean : 0
        };
      } else {
        state = "no_history";
        if (response.completeNoResolutionDateCount > 0) {
          reasonOverride = "Child tickets are done, but none has a resolution date, so there is no velocity to project from. Open the cone to date them.";
        }
      }
    }
  }
  const judgement = judge({
    state,
    needBy: target.needBy,
    deliveredOn,
    dueDate,
    forecast,
    today
  });
  return {
    key: target.key,
    summary: fields.summary || "",
    issueType,
    status: fields.status && fields.status.name || "",
    browseUrl: config.baseUrl ? `${config.baseUrl}/browse/${target.key}` : "",
    coneUrl: `${coneAppUrl("exec", CONE_APP_URLS)}#forecast/${target.key}`,
    state,
    reason: reasonOverride || REASONS[state] || "",
    deliveredOn,
    dueDate,
    needBy: target.needBy,
    needByAsEntered: target.needByAsEntered,
    verdict: judgement.verdict,
    needsOptimistic: judgement.needsOptimistic,
    beyondCone: judgement.beyondCone,
    overdue: judgement.overdue,
    forecast,
    warnings
  };
}
async function coneResultsFromSource(source, targets, config, today) {
  const fetched = /* @__PURE__ */ new Map();
  const keys = [...new Set(targets.map((target) => target.key))];
  async function fetchOne(key) {
    const root = await source.getIssue(key);
    let scope;
    if (root && !isDone(root)) {
      const issueType = root.fields && root.fields.issuetype && root.fields.issuetype.name || "";
      if (isEpicIssueTypeName(issueType) || isInitiativeIssueType(issueType)) {
        const walk = new TreeWalk(source);
        walk.seed(root);
        scope = await walk.scope(key);
      }
    }
    fetched.set(key, { root, scope });
  }
  const queue = keys.values();
  const workers = Array.from({ length: Math.min(FETCH_CONCURRENCY, keys.length) }, async () => {
    for (const key of queue) await fetchOne(key);
  });
  await Promise.all(workers);
  return targets.map((target) => {
    const data = fetched.get(target.key) ?? { root: void 0, scope: void 0 };
    return buildConeResult({
      target,
      root: data.root,
      children: data.scope ? data.scope.issues : [],
      ...data.scope && { scope: data.scope },
      config,
      today
    });
  });
}
function fetchConeResults(client, targets, config, today) {
  return coneResultsFromSource(createJiraTreeSource(client), targets, config, today);
}
function buildConeReport({
  results,
  config,
  now,
  cache = null,
  needs = []
}) {
  const byState = {};
  const byVerdict = {};
  for (const result2 of results) {
    byState[result2.state] = (byState[result2.state] || 0) + 1;
    if (result2.verdict) byVerdict[result2.verdict] = (byVerdict[result2.verdict] || 0) + 1;
  }
  return {
    schemaVersion: CONE_SCHEMA_VERSION,
    generatedAt: now.toISOString(),
    source: {
      tool: "initiative-cli",
      command: "cone",
      jiraBaseUrl: config.baseUrl,
      cache: cache || { hit: false, fetchedAt: now.toISOString() }
    },
    counts: { total: results.length, byState, byVerdict },
    cone: results,
    ...needs.length && { needs }
  };
}
function hasMisses(results) {
  return results.some(
    (r) => r.verdict === "at_risk" || r.verdict === "delivered_late" || r.state === "not_found"
  );
}

// ../initiative-gap-finder/src/constants.ts
var INITIATIVE_PROJECT = "TPMO";
var INITIATIVE_TYPE = "Initiative";
var LINK_UP = JIRA_LINK_CHILD_TO_PARENT;
var KTLO_INITIATIVE_KEY = "TPMO-817";
var INCORRECTLY_MAPPED_GOAL_PCT = 2;
var EXCLUDED_RESOLUTIONS_LOWER = [
  "won't do",
  "wont do",
  "no action",
  "duplicate",
  "inactive",
  "stale",
  "rejected",
  "declined",
  "won't fix",
  "wont fix",
  "avoided",
  "transferred"
];
var INITIATIVE_LABELS = [
  "2025-accelerate-public-apis",
  "2025-automating-content-entry",
  "2025-carbon",
  "2025-classic-grc",
  "2025-contractual-security-compliance",
  "2025-data-platform",
  "2025-data-platform-intelligent-experiences",
  "2025-document-platform-scalability",
  "2025-edgar-next",
  "2025-enhanced-reporting-collaboration",
  "2025-esg-differentiation",
  "2025-esg-ease-of-use",
  "2025-grc-migration",
  "2025-grc-audit-mgmt-phoenix",
  "2025-grc-cme-phoenix",
  "2025-grc-controls-mgmt-phoenix",
  "2025-grc-phoenix-platform-support",
  "2025-growth",
  "2025-integrated-process-management",
  "2025-intelligent-compliance",
  "2025-intelligent-disclosure",
  "2025-intelligent-sustainability",
  "2025-investments-phase-2",
  "2025-management",
  "2025-messaging-services",
  "2025-multi-entity-management",
  "2025-parseport",
  "2025-platform-administration",
  "2025-quality-assurance-framework",
  "2025-regulatory-compliance",
  "2025-reliability-and-performance",
  "2025-sec-differentiation",
  "2025-typescript-adoption",
  "2025-ux-content-design",
  "2025-ux-shell-navigation-panels-toolbars"
];

// ../initiative-gap-finder/src/filters.ts
function isExcludedEpic(resName, statusName3) {
  return !!resName && EXCLUDED_RESOLUTIONS_LOWER.indexOf(resName) !== -1 || !!statusName3 && EXCLUDED_RESOLUTIONS_LOWER.indexOf(statusName3) !== -1;
}
function isActiveEpic(created, resName, startOfYear, hasActivity) {
  const isNewAndOpen = !!created && created >= startOfYear && !resName;
  return isNewAndOpen || !!hasActivity;
}
function findInitiativeLabel(labels) {
  for (const label of labels) {
    if (INITIATIVE_LABELS.indexOf(label) !== -1) return label;
  }
  return null;
}

// ../initiative-gap-finder/src/epic-pipeline.ts
function parseEpicIssue(issue) {
  if (!issue || !issue.key) return null;
  const fields = issue.fields || {};
  const key = issue.key.toUpperCase();
  const labels = (fields.labels || []).map((l) => String(l).toLowerCase());
  const createdStr = fields.created || "";
  return {
    key,
    labels,
    initiativeLabel: findInitiativeLabel(labels),
    resName: ((fields.resolution || {}).name || "").toLowerCase(),
    statusName: ((fields.status || {}).name || "").toLowerCase(),
    created: createdStr ? new Date(createdStr) : null,
    summary: fields.summary || "",
    status: fields.status && fields.status.name ? fields.status.name : ""
  };
}
function isEpicIncluded(record, startOfYear, hasActivity) {
  if (isExcludedEpic(record.resName, record.statusName)) return false;
  return isActiveEpic(record.created, record.resName, startOfYear, hasActivity);
}
function extractEpicKeyFromChildFields(fields, epicLinkFieldId) {
  const val = (fields || {})[epicLinkFieldId];
  if (!val) return null;
  return typeof val === "string" ? val.trim().toUpperCase() : val.key ? val.key.trim().toUpperCase() : null;
}

// ../initiative-gap-finder/src/jql.ts
function escapeJqlLiteral(s) {
  return String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}
function buildIssueKeyInJql(issueKeys) {
  if (!issueKeys || !issueKeys.length) return "";
  const escaped = issueKeys.map(
    (k) => '"' + escapeJqlLiteral(String(k).trim().toUpperCase()) + '"'
  );
  return "key in (" + escaped.join(",") + ")";
}
function buildEpicSearchJql({
  projectKey,
  startDate,
  orderByKey
}) {
  let jql = 'project = "' + escapeJqlLiteral(projectKey) + '" AND issuetype = Epic AND (statusCategory != Done  OR resolutiondate >= "' + startDate + '")';
  if (orderByKey) jql += " ORDER BY key ASC";
  return jql;
}
function buildCompletedChildJql({
  projectKey,
  projectInClause,
  startDate,
  epicKeyInClause,
  resolvedWithinMinutes
}) {
  let prefix = "";
  if (projectKey) {
    prefix = 'project = "' + escapeJqlLiteral(projectKey) + '" AND ';
  } else if (projectInClause) {
    prefix = projectInClause + " AND ";
  }
  let clause = prefix + 'issuetype != Epic AND statusCategory = Done AND resolutiondate >= "' + startDate + '"';
  const withinMinutes = Math.ceil(Number(resolvedWithinMinutes));
  if (isFinite(withinMinutes) && withinMinutes > 0)
    clause += " AND resolutiondate >= -" + withinMinutes + "m";
  clause += epicKeyInClause ? ' AND "Epic Link" in (' + epicKeyInClause + ")" : ' AND "Epic Link" is not EMPTY';
  return clause;
}

// ../initiative-gap-finder/src/classify.ts
function classifyEpic(resolved, epicKey, isKtlo, initiativeLabel) {
  if (resolved.found) {
    return resolved.capabilityKey === epicKey ? "g4" : "g1";
  }
  if (isKtlo) return "g3";
  if (initiativeLabel) return "g1";
  return "g2";
}

// ../initiative-gap-finder/src/memo.ts
function memoized(memo, key) {
  return Object.prototype.hasOwnProperty.call(memo, key) ? memo[key] : void 0;
}

// ../initiative-gap-finder/src/ktlo.ts
function resolvesToKtloInitiative(key, parentLinks, ktloInitiativeKey, memo) {
  const target = String(ktloInitiativeKey || "").toUpperCase();
  if (!target) return { linked: false, viaKey: null };
  return ktloWalk(String(key).toUpperCase(), parentLinks, target, memo || {}, /* @__PURE__ */ new Set());
}
function ktloWalk(key, parentLinks, target, memo, visiting) {
  if (key === target) return { linked: true, viaKey: null };
  const known = memoized(memo, key);
  if (known) return known;
  const parents = parentLinks[key];
  if (!parents || !parents.length) {
    memo[key] = { linked: false, viaKey: null };
    return memo[key];
  }
  visiting.add(key);
  let abandonedBranch = false;
  for (const parent of parents) {
    const parentKey = String(parent.key).toUpperCase();
    if (parentKey === target) {
      visiting.delete(key);
      memo[key] = { linked: true, viaKey: key };
      return memo[key];
    }
    if (visiting.has(parentKey)) {
      abandonedBranch = true;
      continue;
    }
    const up = ktloWalk(parentKey, parentLinks, target, memo, visiting);
    if (up.linked) {
      visiting.delete(key);
      memo[key] = { linked: true, viaKey: up.viaKey };
      return memo[key];
    }
  }
  visiting.delete(key);
  if (abandonedBranch) return { linked: false, viaKey: null };
  memo[key] = { linked: false, viaKey: null };
  return memo[key];
}
function classifyEpicRecord({
  resolved,
  epicKey,
  ktlo,
  initiativeLabel
}) {
  const ktloResult = ktlo || { linked: false, viaKey: null };
  const dualLinked = !!resolved.found && ktloResult.linked;
  return {
    group: dualLinked ? "g2" : classifyEpic(resolved, epicKey, ktloResult.linked, initiativeLabel),
    ktloViaKey: ktloResult.linked ? ktloResult.viaKey : null,
    dualLinked
  };
}

// ../initiative-gap-finder/src/pagination.ts
var PAGE_SIZES = {
  EPIC_SEARCH: 100,
  CHILD_SWEEP: 500,
  PARENT_LINKS: 100,
  SEQUENTIAL: 100
};
var MAX_PAGES = 40;

// ../initiative-gap-finder/src/parent-links.ts
var PARENT_LINK_CHUNK_SIZE = 50;
function chunkKeys(keys, size) {
  const step = Math.max(1, Math.floor(Number(size) || 0));
  const out = [];
  const list = keys || [];
  for (let i = 0; i < list.length; i += step) out.push(list.slice(i, i + step));
  return out;
}
function extractParentLinks(issue, linkName) {
  const want = String(linkName || "").trim().toLowerCase();
  if (!want) return [];
  const links = (issue && issue.fields || {}).issuelinks || [];
  const seen = {};
  const out = [];
  for (const link of links) {
    const type = link && link.type || {};
    let other = null;
    if (link.outwardIssue && sameName(type.outward, want)) other = link.outwardIssue;
    else if (link.inwardIssue && sameName(type.inward, want)) other = link.inwardIssue;
    if (!other || !other.key) continue;
    const key = String(other.key).toUpperCase();
    if (seen[key]) continue;
    seen[key] = true;
    out.push({ key, typeName: ((other.fields || {}).issuetype || {}).name || "" });
  }
  return out;
}
function isIssueLinksMissing(issue) {
  const fields = issue && issue.fields || {};
  return !Array.isArray(fields.issuelinks);
}
function applyOwnIssueTypes(parentLinks, nodeType, ownTypes) {
  for (const [key, ownType] of Object.entries(ownTypes)) {
    if (ownType) nodeType[key] = ownType;
  }
  for (const parents of Object.values(parentLinks)) {
    for (const parent of parents) {
      const ownType = ownTypes[parent.key];
      if (ownType) parent.typeName = ownType;
    }
  }
}
function sameName(description, want) {
  return String(description || "").trim().toLowerCase() === want;
}

// ../initiative-gap-finder/src/parent-graph.ts
var PARENT_WALK_MAX_ROUNDS = 8;
var PARENT_LOOKUP_FIELDS = ["issuelinks", "issuetype"];
function createParentWalk(seedKeys) {
  const parentLinks = {};
  const nodeType = {};
  const ownTypes = {};
  const failed = /* @__PURE__ */ new Set();
  const missing = [];
  const read2 = {};
  let frontier = seedKeys.slice();
  let next = {};
  let readThisRound = {};
  let round = 0;
  let started = false;
  let done = false;
  return {
    nextRound() {
      if (done) return null;
      if (started) {
        frontier = Object.keys(next);
        next = {};
        readThisRound = {};
        round++;
      }
      started = true;
      if (round >= PARENT_WALK_MAX_ROUNDS || frontier.length === 0) {
        done = true;
        return null;
      }
      const roundKeys = [];
      for (const key of frontier) {
        if (Object.hasOwn(parentLinks, key)) continue;
        parentLinks[key] = [];
        roundKeys.push(key);
      }
      return chunkKeys(roundKeys, PARENT_LINK_CHUNK_SIZE).map((chunk2, index) => ({
        id: "round" + round + "-chunk" + index,
        keys: chunk2,
        jql: buildIssueKeyInJql(chunk2),
        fields: PARENT_LOOKUP_FIELDS
      }));
    },
    readIssues(issues) {
      for (const issue of issues) {
        const key = String(issue.key || "").toUpperCase();
        const links = parentLinks[key];
        if (!links || readThisRound[key]) continue;
        readThisRound[key] = true;
        read2[key] = true;
        ownTypes[key] = String(issue.fields?.issuetype?.name || "").trim();
        if (isIssueLinksMissing(issue)) {
          missing.push(key);
          failed.add(key);
          continue;
        }
        for (const parent of extractParentLinks(issue, LINK_UP)) {
          nodeType[parent.key] = parent.typeName;
          links.push(parent);
          if (!Object.hasOwn(parentLinks, parent.key)) next[parent.key] = true;
        }
      }
    },
    failLookup(keys) {
      for (const key of keys) failed.add(key);
    },
    missingLinkKeys: () => missing.slice(),
    finish() {
      for (const key of Object.keys(parentLinks)) if (!read2[key]) failed.add(key);
      applyOwnIssueTypes(parentLinks, nodeType, ownTypes);
      return { parentLinks, nodeType, failed };
    }
  };
}

// ../initiative-gap-finder/src/percent.ts
function percentOfTotal(value, total) {
  if (!total || total <= 0) return 0;
  return Math.round((value || 0) / total * 1e4) / 100;
}

// ../initiative-gap-finder/src/resolve.ts
function resolveEpic(key, parentLinks, nodeType, memo, initiativeProject, initiativeType, ignoreInitiativeKey, visiting) {
  const known = memoized(memo, key);
  if (known) return known;
  const ignored = ignoreInitiativeKey ? String(ignoreInitiativeKey).toUpperCase() : "";
  const isInitiativeNode2 = (candidate) => candidate.split("-")[0] === initiativeProject && candidate.toUpperCase() !== ignored;
  const stack = visiting || /* @__PURE__ */ new Set();
  if (stack.has(key)) return { found: false };
  stack.add(key);
  const parents = parentLinks[key];
  if (!parents) {
    stack.delete(key);
    memo[key] = { found: false };
    return memo[key];
  }
  if (!parents.length) {
    stack.delete(key);
    if (isInitiativeNode2(key) && (nodeType[key] || "").toLowerCase() === initiativeType.toLowerCase()) {
      memo[key] = { found: true, isInitiative: true, initiativeKey: key, capabilityKey: null };
    } else {
      memo[key] = { found: false };
    }
    return memo[key];
  }
  for (const p of parents) {
    if (stack.has(p.key)) continue;
    if (isInitiativeNode2(p.key) && p.typeName.toLowerCase() === initiativeType.toLowerCase()) {
      stack.delete(key);
      memo[key] = { found: true, isInitiative: false, initiativeKey: p.key, capabilityKey: key };
      if (!Object.prototype.hasOwnProperty.call(memo, p.key)) {
        memo[p.key] = {
          found: true,
          isInitiative: true,
          initiativeKey: p.key,
          capabilityKey: null
        };
      }
      return memo[key];
    }
  }
  let triedDefinitive = false;
  for (const p of parents) {
    if (stack.has(p.key)) continue;
    triedDefinitive = true;
    const pr = resolveEpic(
      p.key,
      parentLinks,
      nodeType,
      memo,
      initiativeProject,
      initiativeType,
      ignoreInitiativeKey,
      stack
    );
    if (pr.found) {
      stack.delete(key);
      const capabilityKey = pr.isInitiative ? key : pr.capabilityKey;
      const resolved = {
        found: true,
        isInitiative: false,
        ...pr.initiativeKey !== void 0 && { initiativeKey: pr.initiativeKey },
        ...capabilityKey !== void 0 && { capabilityKey }
      };
      memo[key] = resolved;
      return resolved;
    }
  }
  stack.delete(key);
  if (triedDefinitive) memo[key] = { found: false };
  return memo[key] || { found: false };
}

// ../initiative-gap-finder/src/unclassified.ts
var REASON_ORDER = [
  "lookup_failed",
  "depth_exceeded",
  "cycle",
  "no_initiative_in_chain"
];
function parentsOf(graph, key) {
  return graph.parentLinks[key] ?? [];
}
function isInitiativeParent(parent) {
  return parent.key.split("-")[0] === INITIATIVE_PROJECT && parent.key !== KTLO_INITIATIVE_KEY && parent.typeName.toLowerCase() === INITIATIVE_TYPE.toLowerCase();
}
function findChain(path, graph, rule) {
  const node = path[path.length - 1] ?? "";
  const parents = parentsOf(graph, node).filter((p) => !path.includes(p.key));
  const direct = rule.direct ? parents.find(rule.direct) : void 0;
  if (direct) return [...path, direct.key];
  for (const parent of parents) {
    if (rule.terminal(parent)) return [...path, parent.key];
    if (!rule.climbs(parent)) continue;
    const found = findChain([...path, parent.key], graph, rule);
    if (found) return found;
  }
  return null;
}
function initiativeChain(key, graph, memo) {
  return findChain([key], graph, {
    direct: isInitiativeParent,
    terminal: (p) => Object.hasOwn(memo, p.key) && !!memo[p.key]?.found && !!memo[p.key]?.isInitiative,
    climbs: (p) => Object.hasOwn(memo, p.key) && !!memo[p.key]?.found
  }) ?? [key];
}
function ktloChain(key, graph, memo) {
  return findChain([key], graph, {
    terminal: (p) => p.key === KTLO_INITIATIVE_KEY,
    climbs: (p) => Object.hasOwn(memo, p.key) && !!memo[p.key]?.linked
  }) ?? [key];
}
var L2_CAPABILITY_TYPE = "epic";
function deadEndText(key, hops, graph) {
  const type = graph.nodeType[key] || "issue";
  if (key.split("-")[0] === INITIATIVE_PROJECT && type.toLowerCase() === L2_CAPABILITY_TYPE) {
    return hops === 1 ? `L2 ${key} has no L1` : `ends at L2 ${key} (no L1)`;
  }
  return hops === 1 ? `parent ${type} ${key} has no L2` : `ends at ${type} ${key} (no L2)`;
}
function hopsFrom(key, graph) {
  const hops = /* @__PURE__ */ new Map([[key, 0]]);
  const queue = [key];
  for (const node of queue) {
    for (const parent of parentsOf(graph, node)) {
      if (hops.has(parent.key)) continue;
      hops.set(parent.key, (hops.get(node) ?? 0) + 1);
      queue.push(parent.key);
    }
  }
  return hops;
}
function explainUnclassified(key, graph) {
  if (graph.failed.has(key)) {
    return {
      reason: "lookup_failed",
      text: "Jira lookup failed (will retry)"
    };
  }
  if (!graph.parentLinks[key]?.length) {
    return {
      reason: "no_upward_link",
      text: "no initiative or KTLO link"
    };
  }
  const hopsTo = hopsFrom(key, graph);
  const found = /* @__PURE__ */ new Map();
  const note = (finding) => {
    const earlier = found.get(finding.reason);
    const farthest = finding.reason === "no_initiative_in_chain";
    const better = !earlier || (finding.hops !== earlier.hops ? farthest === finding.hops > earlier.hops : finding.text < earlier.text);
    if (better) found.set(finding.reason, finding);
  };
  const visited = /* @__PURE__ */ new Set();
  const path = /* @__PURE__ */ new Set([key]);
  const walk = (node) => {
    for (const parent of parentsOf(graph, node)) {
      const hops = hopsTo.get(parent.key) ?? 1;
      if (path.has(parent.key)) {
        note({
          reason: "cycle",
          text: `link loop: ${node} \u2192 ${parent.key}`,
          hops: hopsTo.get(node) ?? 0
        });
        continue;
      }
      if (visited.has(parent.key)) continue;
      visited.add(parent.key);
      const up = graph.parentLinks[parent.key];
      if (graph.failed.has(parent.key)) {
        note({
          reason: "lookup_failed",
          text: `Jira lookup failed on ${parent.key}`,
          hops
        });
      } else if (!up) {
        note({
          reason: "depth_exceeded",
          text: `chain > ${PARENT_WALK_MAX_ROUNDS} hops (stopped at ${parent.key})`,
          hops
        });
      } else if (up.length) {
        path.add(parent.key);
        walk(parent.key);
        path.delete(parent.key);
      } else {
        note({
          reason: "no_initiative_in_chain",
          text: deadEndText(parent.key, hops, graph),
          hops
        });
      }
    }
  };
  walk(key);
  const top = REASON_ORDER.map((reason) => found.get(reason)).find((f) => f);
  if (!top) return { reason: "no_initiative_in_chain", text: "chain doesn't reach an L1" };
  return { reason: top.reason, text: top.text };
}
function unclassifiedReason(key, graph, dual) {
  if (!dual) return explainUnclassified(key, graph);
  const ktlo = dual.ktloViaKey ? `KTLO (${dual.ktloViaKey})` : "KTLO";
  return {
    reason: "dual_linked",
    text: `double-linked to ${dual.initiativeKey} and ${ktlo}`
  };
}

// ../../packages/jira-parsers/src/employee-roster.ts
var LEAD_NAME_PLACEHOLDER_RE = /^\[?\s*(tbd|n\/a|na|none|vacant|unassigned|various|—|-)\s*\]?$/i;
function isLeadNamePlaceholder(name) {
  const s = String(name == null ? "" : name).trim();
  if (!s) return true;
  return LEAD_NAME_PLACEHOLDER_RE.test(s);
}
function cleanLeadName(name) {
  return String(name == null ? "" : name).replace(/[?!.:]+$/, "").replace(/^[A-Z][A-Za-z0-9 ]*:\s*/, "").trim();
}
function normalizeLeadName(name) {
  return String(name == null ? "" : name).replace(/[-'\u2019]/g, "").trim().replace(/\s+/g, " ").toLowerCase();
}
var LEAD_NAME_SEPARATOR_RE = /[,/&;+\n]+/;
var LEAD_NAME_SPACED_DASH_RE = /\s+[-–—]+\s+/;
function splitLeadNames(text) {
  const whole = String(text == null ? "" : text);
  if (isLeadNamePlaceholder(whole)) return [];
  const stripped = whole.replace(/\s*\([^)]*\)/g, "");
  return stripped.split(LEAD_NAME_SEPARATOR_RE).flatMap((piece) => piece.split(LEAD_NAME_SPACED_DASH_RE)).flatMap((piece) => piece.split(/\s{2,}/)).map((piece) => cleanLeadName(piece)).filter((piece) => piece && !isLeadNamePlaceholder(piece));
}
function matchEmployeeName(name, index) {
  if (isLeadNamePlaceholder(name)) {
    return { matched: true, employee: null, matchType: null };
  }
  if (index instanceof Set) {
    const normalized2 = normalizeLeadName(name);
    if (index.has(hashLeadMatchKey(normalized2))) {
      return { matched: true, employee: null, matchType: "key" };
    }
    const parts2 = initialAndLastName(normalized2);
    if (parts2 && index.has(hashLeadMatchKey(`${parts2.initial} ${parts2.last}`))) {
      return { matched: true, employee: null, matchType: "last-initial" };
    }
    return { matched: false, employee: null, matchType: null };
  }
  const normalized = normalizeLeadName(name);
  const byNameHit = index && index.byName.get(normalized);
  if (byNameHit) {
    return { matched: true, employee: byNameHit, matchType: "name" };
  }
  const byFirstLastHit = index && index.byFirstLast.get(normalized);
  if (byFirstLastHit) {
    return { matched: true, employee: byFirstLastHit, matchType: "first-last" };
  }
  const parts = initialAndLastName(normalized);
  if (index && parts) {
    const candidates = index.byLastName.get(parts.last) || [];
    const candidate = candidates.find((employee) => {
      if (normalizeLeadName(employee.first_name).charAt(0) === parts.initial) return true;
      if (employee.name && normalizeLeadName(employee.name).charAt(0) === parts.initial)
        return true;
      return false;
    });
    if (candidate) {
      return { matched: true, employee: candidate, matchType: "last-initial" };
    }
  }
  return { matched: false, employee: null, matchType: null };
}
function initialAndLastName(normalized) {
  const [first, ...rest] = normalized.split(" ").filter(Boolean);
  const last = rest[rest.length - 1];
  return first && last ? { initial: first.charAt(0), last } : null;
}
function unmatchedLeadNames(fieldText2, index) {
  return splitLeadNames(fieldText2).filter((name) => !matchEmployeeName(name, index).matched);
}
function isEmployeeIndexReady(index) {
  if (!index) return false;
  if (index instanceof Set) return index.size > 0;
  if (index.byName && index.byName.size > 0) return true;
  if (index.byFirstLast && index.byFirstLast.size > 0) return true;
  if (index.byLastName && index.byLastName.size > 0) return true;
  return false;
}
function hashLeadMatchKey(normalizedName) {
  const s = String(normalizedName == null ? "" : normalizedName);
  let h0 = 2166136261;
  let h1 = 3597295597;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h0 ^= c;
    h0 = Math.imul(h0, 16777619);
    h1 ^= c;
    h1 = Math.imul(h1, 2246822519);
  }
  return (h0 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

// ../../packages/jira-parsers/src/gap-rules.ts
function pad23(n) {
  return String(n).padStart(2, "0");
}
function localTodayIso() {
  const n = /* @__PURE__ */ new Date();
  return `${n.getFullYear()}-${pad23(n.getMonth() + 1)}-${pad23(n.getDate())}`;
}
function isNaDateSentinel(value) {
  return /^(n\/a|na|no)$/i.test(String(value == null ? "" : value).trim());
}
function isTbdDateSentinel(value) {
  return /^(TBD|yes)$/i.test(String(value == null ? "" : value).trim());
}
function isTerminalStatus(node) {
  return isTerminalNormalizedStatus(node && node.status);
}
function isOnHoldStatus(node) {
  return /^on\s*hold$/i.test(String(node && node.status && node.status.name || "").trim());
}
function isOnHoldOrEarlyLifecycleStatus(node) {
  return isEarlyLifecycleEpicStatus(node && node.status && node.status.name) || isOnHoldStatus(node);
}
function isEmptyDeliveryStatusGap(node) {
  if (!node || isTerminalStatus(node) || isOnHoldStatus(node)) return false;
  if (isEarlyLifecycleEpicStatus(node.status && node.status.name)) return false;
  return isUnsetOrNaRag(node.rag);
}
function isInitiativeNode(node) {
  return !!(node && node.type === "Initiative");
}
function milestoneDatesNotRequired(node) {
  return !isInitiativeNode(node) && isOnHoldOrEarlyLifecycleStatus(node);
}
function normalizeMilestoneValue(raw, now) {
  return formatDisplayDate(raw, now) || "";
}
function normalizeJiraMilestoneField(raw, now) {
  if (raw == null) return "";
  const s = String(typeof raw === "object" ? raw.value || raw.date || "" : raw).trim();
  if (!s) return "";
  const isoStart = s.match(/^\d{4}-\d{2}-\d{2}(?=T|$|\s)/);
  if (isoStart) return isoStart[0];
  return formatDisplayDate(raw, now) || "";
}
function isAcceptableMilestoneValue(raw, now) {
  const s = String(raw == null ? "" : raw).trim();
  if (!s) return false;
  if (isNaDateSentinel(s) || isTbdDateSentinel(s)) return true;
  if (normalizeJiraMilestoneField(s, now)) return true;
  return !!formatDisplayDate(raw, now);
}
function isDescriptionMilestoneGap(rawSectionText, now) {
  return !isAcceptableMilestoneValue(rawSectionText, now);
}
function milestoneDateDisplay(value, today) {
  const todayStr = typeof today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : localTodayIso();
  const label = formatDisplayDate(value, todayStr);
  if (!label || !isMonthEndIsoDate(label)) {
    return { label, approximate: false };
  }
  const y = parseInt(label.slice(0, 4), 10);
  const mo = parseInt(label.slice(5, 7), 10);
  const d = parseInt(label.slice(8, 10), 10);
  const threshold = new Date(y, mo - 1, d - 30);
  const t0 = `${threshold.getFullYear()}-${pad23(threshold.getMonth() + 1)}-${pad23(threshold.getDate())}`;
  return { label, approximate: todayStr < t0 };
}
function eapDisplayState(node, today) {
  if (node.eap) {
    if (isNaDateSentinel(node.eap)) return { kind: "na", noGap: true };
    if (isTbdDateSentinel(node.eap)) return { kind: "tbd", noGap: true };
    const d = milestoneDateDisplay(node.eap, today);
    if (d.label) return { kind: "date", value: d.label, approximate: d.approximate };
  }
  if (node.type === "Initiative") return { kind: "initiative-empty", noGap: true };
  const flag = node.eapFlag || "";
  if (flag === "no") return { kind: "na", noGap: true };
  if (milestoneDatesNotRequired(node)) {
    if (flag === "yes" || flag === "tbd") return { kind: "tbd", noGap: true };
    return { kind: "empty", noGap: true };
  }
  if (flag === "yes" || flag === "tbd") return { kind: "tbd", noGap: true };
  return { kind: "empty", noGap: false };
}
var EAP_UNREADABLE_DETAIL = "EAP Date is filled in but is not a date. Write a full date (2026-09-30), a quarter (2026-Q3), or No.";
function eapMissingDetail(node) {
  return node && node.eapUnreadable ? EAP_UNREADABLE_DETAIL : "EAP Date is empty.";
}
function eapMilestoneGapReasons(node, today) {
  const eap = eapDisplayState(node, today);
  return eap.kind === "empty" && !eap.noGap ? ["EAP"] : [];
}
function plainMilestoneGapReason(node, normalizedValue, label) {
  if (isInitiativeNode(node)) return null;
  if (milestoneDatesNotRequired(node)) return null;
  const val = String(normalizedValue || "").trim();
  if (val && !isNaDateSentinel(val)) return null;
  if (isNaDateSentinel(val)) return null;
  return label;
}
function jiraTextDisplayKind(text) {
  const s = String(text || "").trim();
  if (!s) return "missing";
  if (!isEmptyJiraNarrative(s)) return "content";
  return isExplicitEmptyJiraSentinel(s) ? "sentinel" : "missing";
}
function isDescriptionTextFieldGap(text) {
  return jiraTextDisplayKind(text) === "missing";
}
function hasAssignee(node) {
  if (!node || !node.assignee) return false;
  return !!(node.assignee.name || node.assignee.email || node.assignee.key);
}
function hasPmoLeadSection(node) {
  return !isDescriptionTextFieldGap(node && node.pmoLead || "");
}
function isDescriptionEmpty(node) {
  return !!(node && node.descriptionEmpty === true);
}
function hasPmoLeadForGap(node) {
  return hasAssignee(node) || hasPmoLeadSection(node);
}
function statusUpdateNotRequired(node) {
  return isOnHoldOrEarlyLifecycleStatus(node);
}
function isStatusUpdateDateStale(date, now = Date.now()) {
  if (!date) return false;
  const ageDays = dayNumFromDate(new Date(now)) - dayNumFromDate(date);
  return ageDays > STALE_STATUS_UPDATE_DAYS;
}
function statusUpdateGapKind({
  narrative,
  isOwner,
  type,
  now = Date.now()
}) {
  if (!isOwner || type !== "Epic" && type !== "Initiative") return null;
  if (!narrative || !String(narrative).trim()) return null;
  if (isStatusUpdateEvergreen(narrative)) return null;
  const leadingDate = parseStatusUpdateLeadingDate(narrative);
  if (!leadingDate) return "missing-date";
  if (isStatusUpdateDateInFuture(leadingDate, now)) return "future";
  if (isStatusUpdateDateStale(leadingDate, now)) return "stale";
  return null;
}
function ragChipState(rag) {
  if (!rag || !rag.label) return { color: "none", label: "", isEmpty: true };
  return { color: rag.color, label: rag.label, isEmpty: false };
}
function uxLeadIsGapField(node) {
  return isInitiativeNode(node);
}
function isNotStartedRag(rag) {
  if (!rag || !rag.label) return false;
  return /not\s*started/i.test(rag.label);
}
function childEpicsAtRiskOrOffTrack(childEpics) {
  return (childEpics || []).filter((e) => {
    if (isTerminalStatus(e)) return false;
    const color = e.rag && e.rag.color;
    return color === "yellow" || color === "red";
  });
}
function isEpicStatusInProgress(node) {
  if (!node || isTerminalStatus(node)) return false;
  const color = String(node.status && node.status.color || "").toLowerCase();
  if (color === "yellow" || color === "inprogress") return true;
  return /^in\s*progress$/i.test(String(node.status && node.status.name || ""));
}
function childEpicsInProgress(childEpics) {
  return (childEpics || []).filter((e) => isEpicStatusInProgress(e));
}
var L1_DONE_L2_OPEN_GAP = "Initiative is Done but this capability is still open";
var TEMPLATE_HEADINGS_OUTDATED_GAP = "Template headings outdated";
var NORTH_STAR_DATE_OUTDATED_GAP = "North Star date outdated";
var SHOWCASE_POTENTIAL_GAP = "Showcase Potential";
var DEMO_EVENTS_GAP = "Demo Events";
var EARLY_LIFECYCLE_EXEMPT_GAP_REASONS = /* @__PURE__ */ new Set([
  SHOWCASE_POTENTIAL_GAP,
  DEMO_EVENTS_GAP,
  "Priorities",
  "North Star Metric",
  "Rationale",
  "Partner Strategy",
  NORTH_STAR_DATE_OUTDATED_GAP
]);
function l1DoneL2OpenGapReason(node, parentInitiative) {
  if (!node || node.type === "Initiative" || isTerminalStatus(node)) return null;
  const parents = Array.isArray(parentInitiative) ? parentInitiative : parentInitiative ? [parentInitiative] : [];
  if (!parents.some((p) => isTerminalStatus(p))) return null;
  return L1_DONE_L2_OPEN_GAP;
}
function initiativeStatusMismatchReasons(node, childEpics) {
  if (!node || node.type !== "Initiative" || isTerminalStatus(node)) return [];
  const reasons = [];
  if (ragChipState(node.rag).color === "green" && !isStatusUpdateEvergreen(node.narrative) && childEpicsAtRiskOrOffTrack(childEpics).length) {
    reasons.push("Initiative On Track, but At Risk or Off Track capabilities");
  }
  if (isNotStartedRag(node.rag) && childEpicsInProgress(childEpics).length) {
    reasons.push("In Progress capability, but Initiative status is Not Started");
  }
  return reasons;
}
var TEXT_FIELD_LABELS = {
  productManager: "Product Lead",
  engLead: "Eng Lead",
  uxLead: "UXD Lead",
  pmoLead: "TPM Lead",
  vision: "Vision",
  priorities: "Priorities",
  northStarMetric: "North Star Metric",
  rationale: "Rationale",
  partnerStrategy: "Partner Strategy"
};
var L1_PRODUCT_SECTION_FIELDS = [
  "vision",
  "priorities",
  "northStarMetric",
  "rationale",
  "partnerStrategy"
];
var REASON_HEADING = Object.freeze({
  "Product Lead": "Product Lead",
  "Eng Lead": "Engineering Lead",
  "UXD Lead": "UXD Lead",
  "TPM Lead": "TPM Lead",
  EAP: "EAP Date",
  Beta: "Beta Date"
});
function missingSuppressedByRetiredHeading(node, reason) {
  const heading = REASON_HEADING[reason];
  return !!heading && retiredHeadingReplaces(node && node.retiredHeadings, heading);
}
function unmatchedOtherLeadNames(node, employeeIndex) {
  const names = [];
  for (const field of ["productManager", "engLead", "uxLead"]) {
    names.push(...unmatchedLeadNames(node[field], employeeIndex));
  }
  return names;
}
function leadNameAlreadyListed(name, names) {
  const key = normalizeLeadName(name);
  if (!key) return false;
  return names.some((n) => normalizeLeadName(n) === key);
}
var LEAD_ROSTER_FIELDS = ["productManager", "engLead", "uxLead", "pmoLead"];
function pmoLeadEmployeeNotFoundNames(node, employeeIndex) {
  if (!isEmployeeIndexReady(employeeIndex)) return [];
  const covered = unmatchedOtherLeadNames(node, employeeIndex);
  const assigneeName3 = String(node.assignee && node.assignee.name || "").trim();
  if (assigneeName3) {
    if (leadNameAlreadyListed(assigneeName3, covered)) return [];
    return matchEmployeeName(assigneeName3, employeeIndex).matched ? [] : [assigneeName3];
  }
  if (isDescriptionTextFieldGap(node.pmoLead)) return [];
  return unmatchedLeadNames(node.pmoLead, employeeIndex).filter(
    (n) => !leadNameAlreadyListed(n, covered)
  );
}
function leadEmployeeNotFoundFindings(node, employeeIndex) {
  if (!isEmployeeIndexReady(employeeIndex)) return [];
  const findings = [];
  for (const field of LEAD_ROSTER_FIELDS) {
    const names = field === "pmoLead" ? pmoLeadEmployeeNotFoundNames(node, employeeIndex) : unmatchedLeadNames(node[field], employeeIndex);
    if (names.length) {
      const label = TEXT_FIELD_LABELS[field];
      findings.push({ reason: `${label} employee not found`, field, label, names });
    }
  }
  return findings;
}
function leadEmployeeNotFoundGapReasons(node, employeeIndex) {
  return leadEmployeeNotFoundFindings(node, employeeIndex).map((f) => f.reason);
}
function leadEmployeeNotFoundStaticDetail(fieldLabel) {
  return `${fieldLabel} is not in the active employee roster.`;
}
function leadEmployeeNotFoundDetail(fieldLabel, names) {
  const list = [];
  for (const raw of names || []) {
    const name = String(raw == null ? "" : raw).trim();
    if (name && !leadNameAlreadyListed(name, list)) list.push(name);
  }
  if (!list.length) return leadEmployeeNotFoundStaticDetail(fieldLabel);
  const last = list[list.length - 1];
  let joined = last;
  if (list.length === 2) joined = `${list[0]} and ${last}`;
  else if (list.length > 2) joined = `${list.slice(0, -1).join(", ")}, and ${last}`;
  return `${fieldLabel}: ${joined} ${list.length === 1 ? "is" : "are"} not in the active employee roster.`;
}
function mergeUniqueGapReasons(...reasonLists) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const list of reasonLists) {
    for (const reason of list) {
      if (!seen.has(reason)) {
        seen.add(reason);
        out.push(reason);
      }
    }
  }
  return out;
}
function ownerItemGapReasons(node, opts = {}) {
  if (node.level === "L3") return [];
  if (opts.unionLenses) {
    const rest = { ...opts };
    delete rest.unionLenses;
    delete rest.tab;
    return mergeUniqueGapReasons(
      ownerItemGapReasons(node, { ...rest, tab: "marketing" }),
      ownerItemGapReasons(node, { ...rest, tab: "pt" })
    );
  }
  const tab = opts.tab === "pt" ? "pt" : "marketing";
  const now = opts.now != null ? opts.now : Date.now();
  const todayDayNum = dayNumFromDate(new Date(now));
  if (isTerminalStatus(node)) {
    return [];
  }
  const type = node.type || "";
  const isInit = type === "Initiative";
  const reasons = [];
  const onHold = isOnHoldStatus(node);
  const early = isEarlyLifecycleEpicStatus(node.status && node.status.name);
  const earlySkips = (reason) => early && EARLY_LIFECYCLE_EXEMPT_GAP_REASONS.has(reason);
  if (!onHold && isDescriptionEmpty(node)) reasons.push("Description");
  if (isInit && opts.childEpics) {
    reasons.push(...initiativeStatusMismatchReasons(node, opts.childEpics));
  }
  if (!isInit && opts.parentInitiative) {
    const l1DoneGap = l1DoneL2OpenGapReason(node, opts.parentInitiative);
    if (l1DoneGap) reasons.push(l1DoneGap);
  }
  if (isEmptyDeliveryStatusGap(node)) reasons.push("Delivery Status");
  if (!isInit) {
    const statusName3 = node.status && node.status.name || "";
    if (isBlockedWithoutRiskRag(statusName3, node.rag)) {
      reasons.push("Blocked but Delivery Status not At Risk/Off Track");
    }
  }
  if (tab === "pt") {
    if (!onHold && !isInit && isDescriptionTextFieldGap(node.scope)) reasons.push("Scope");
    const statusUpdateExempt = statusUpdateNotRequired(node);
    const narrativeEmpty = !node.narrative || !String(node.narrative).trim();
    if (!statusUpdateExempt) {
      if (narrativeEmpty) {
        reasons.push("Status Update");
      } else {
        const suGap = statusUpdateGapKind({
          narrative: node.narrative,
          isOwner: true,
          type,
          now
        });
        if (suGap === "missing-date") reasons.push("Status Update date prefix");
        else if (suGap === "future") reasons.push("Status Update date is in the future");
        else if (suGap === "stale") reasons.push("Status Update is stale");
      }
    }
    if (!onHold && !(statusUpdateExempt && narrativeEmpty) && statusUpdateMissingPathToGreen(node.rag, node.narrative)) {
      reasons.push("Status Update missing path to green");
    }
    if (!isInit && !onHold && isBlockedWithoutBlockers(node.status && node.status.name || "", node.blockers)) {
      reasons.push("Blockers");
    }
  }
  const textFields = ["productManager", "engLead"];
  if (uxLeadIsGapField(node)) textFields.push("uxLead");
  if (tab === "pt" && isInit) textFields.push(...L1_PRODUCT_SECTION_FIELDS);
  for (const field of textFields) {
    const reason = TEXT_FIELD_LABELS[field];
    if (!onHold && !earlySkips(reason) && isDescriptionTextFieldGap(node[field]) && !missingSuppressedByRetiredHeading(node, reason)) {
      reasons.push(reason);
    }
  }
  if (isInit && !onHold && !hasPmoLeadForGap(node) && !missingSuppressedByRetiredHeading(node, "TPM Lead")) {
    reasons.push("TPM Lead");
  }
  if (!onHold && node.retiredHeadings && node.retiredHeadings.length) {
    reasons.push(TEMPLATE_HEADINGS_OUTDATED_GAP);
  }
  if (tab === "pt" && isInit && !onHold && !earlySkips(NORTH_STAR_DATE_OUTDATED_GAP) && node.northStarOutdated) {
    reasons.push(NORTH_STAR_DATE_OUTDATED_GAP);
  }
  if (tab === "pt" && !isInit && !onHold) {
    if (!node.showcasePotential) {
      if (!earlySkips(SHOWCASE_POTENTIAL_GAP)) reasons.push(SHOWCASE_POTENTIAL_GAP);
    } else if (node.showcasePotential === "yes" && !(node.demoEvents || []).length && !earlySkips(DEMO_EVENTS_GAP)) {
      reasons.push(DEMO_EVENTS_GAP);
    }
  }
  reasons.push(...leadEmployeeNotFoundGapReasons(node, opts.employeeIndex));
  if (!isInit && !milestoneDatesNotRequired(node)) {
    reasons.push(
      ...eapMilestoneGapReasons(node).filter((r) => !missingSuppressedByRetiredHeading(node, r))
    );
    const gaGap = plainMilestoneGapReason(node, node.ga, "GA");
    if (gaGap) reasons.push(gaGap);
    if (tab === "pt") {
      const c0Gap = plainMilestoneGapReason(node, node.customerZeroDate, "C0");
      if (c0Gap) reasons.push(c0Gap);
      const betaGap = plainMilestoneGapReason(node, node.betaDate, "Beta");
      if (betaGap && !missingSuppressedByRetiredHeading(node, betaGap)) reasons.push(betaGap);
      const orderCheck = milestoneDatesOutOfOrder(
        {
          co: node.customerZeroDate,
          eap: node.eapFlag === "no" ? null : node.eap,
          beta: node.betaDate,
          ga: node.ga
        },
        now
      );
      if (orderCheck.violation) reasons.push("Milestone dates out of order");
    }
  }
  if (pastGaNeedsDoneOrMoved(node.ga, false, todayDayNum)) {
    if (!gaSupersededByNextMilestone(node.ga, node.nextMilestoneText, todayDayNum)) {
      reasons.push("Past GA date");
    } else if (supersedingNextMilestoneInPast(node.ga, node.nextMilestoneText, todayDayNum)) {
      reasons.push("Next Milestone in past");
    }
  }
  if (tab === "pt" && !isInit) {
    if (isRedundantStandardNextMilestone(node.nextMilestoneText)) {
      reasons.push("Next Milestone restates a standard date");
    } else if (!milestoneDatesNotRequired(node) && !isCanonicalNextMilestoneText(node.nextMilestoneText)) {
      reasons.push("Next Milestone format");
    }
  }
  return reasons;
}
var GAP_REASON_DISPLAY = Object.freeze({
  Description: { label: "Description Missing", detail: "Description is empty." },
  "Delivery Status": {
    label: "Program Status Missing",
    detail: "Active work is missing Delivery Status (Jira Program Status). N/A counts as missing. Planning statuses such as Not Started do not need it yet."
  },
  "Status Update": { label: "Status Update Missing", detail: "Status Update is empty." },
  "Status Update date prefix": {
    label: "Outdated Status",
    detail: "Status Update has no leading [YYYY-MM-DD] date."
  },
  "Status Update date is in the future": {
    label: "Future Status Update Date",
    detail: "Status Update date prefix is after today."
  },
  "Status Update is stale": {
    label: "Outdated Status",
    detail: "Status Update is older than 7 days."
  },
  "Status Update missing path to green": {
    label: "Path to Green Missing",
    detail: "At Risk / Off Track needs a path to green in the Status Update."
  },
  Blockers: {
    label: "Blocked Without Blockers",
    detail: "Status is Blocked but the Blockers section has no items."
  },
  "Blocked but Delivery Status not At Risk/Off Track": {
    label: "Blocked Without At Risk/Off Track",
    detail: "Status is Blocked but Delivery Status is not At Risk or Off Track."
  },
  "Product Lead": { label: "Product Manager Missing", detail: "Product Lead is empty." },
  "Eng Lead": { label: "Engineering Manager Missing", detail: "Eng Lead is empty." },
  "UXD Lead": { label: "UXD Lead Missing", detail: "No UXD Lead in the Description." },
  "TPM Lead": { label: "TPM Lead Missing", detail: "No Jira assignee and no TPM Lead section." },
  Priorities: { label: "Priorities Missing", detail: "No Priorities section in the Description." },
  "North Star Metric": {
    label: "North Star Metric Missing",
    detail: "No North Star Metric section in the Description."
  },
  Rationale: {
    label: "Rationale Missing",
    detail: "No Rationale for Initiative section in the Description."
  },
  "Partner Strategy": {
    label: "Partner Strategy Missing",
    detail: "No Partner Strategy section in the Description."
  },
  [SHOWCASE_POTENTIAL_GAP]: {
    label: "Showcase Potential Missing",
    detail: "Answer Yes or No under Showcase Potential (yes/no)."
  },
  [DEMO_EVENTS_GAP]: {
    label: "Demo Events Missing",
    detail: "Showcase Potential is Yes: name the events under Demo Events, such as FUZE-27."
  },
  [NORTH_STAR_DATE_OUTDATED_GAP]: {
    label: "North Star Date Outdated",
    detail: `Rename the heading to ${northStarHeading()} and update the metric for that date.`
  },
  [TEMPLATE_HEADINGS_OUTDATED_GAP]: {
    label: "Template Headings Outdated",
    detail: "The Description uses a retired template heading. Rename it to the current heading."
  },
  "Eng Lead employee not found": {
    label: "Eng Lead Employee Not Found",
    detail: leadEmployeeNotFoundStaticDetail("Eng Lead")
  },
  "Product Lead employee not found": {
    label: "Product Lead Employee Not Found",
    detail: leadEmployeeNotFoundStaticDetail("Product Lead")
  },
  "UXD Lead employee not found": {
    label: "UXD Lead Employee Not Found",
    detail: leadEmployeeNotFoundStaticDetail("UXD Lead")
  },
  "TPM Lead employee not found": {
    label: "TPM Lead Employee Not Found",
    detail: leadEmployeeNotFoundStaticDetail("TPM Lead")
  },
  Vision: { label: "Vision Missing", detail: "No Vision section in the Description." },
  Scope: { label: "Scope Missing", detail: "No Scope section in the Description." },
  EAP: { label: "EAP Date Missing", detail: "EAP Date is empty." },
  GA: { label: "GA Date Missing", detail: "GA Date is empty." },
  C0: { label: "Customer Zero Date Missing", detail: "Customer Zero Date is empty." },
  Beta: { label: "Beta Date Missing", detail: "Beta Date is empty." },
  "Milestone dates out of order": {
    label: "Milestone Dates Out of Order",
    detail: "C0 / EAP / Beta / GA are not in chronological order."
  },
  "Past GA date": {
    label: "Past GA Date",
    detail: "GA Date is in the past but the ticket is not Done."
  },
  "Next Milestone in past": {
    label: "Next Milestone in Past",
    detail: "GA has passed, and the Next Milestone that replaced it is in the past too. Move Next Milestone to the next checkpoint, or set Status to Done/Closed."
  },
  "Next Milestone format": {
    label: "Next Milestone Format",
    detail: 'Use "Label: YYYY-MM-DD", "Label: YYYY-MM-DD: notes", or "Label: TBD".'
  },
  "Next Milestone restates a standard date": {
    label: "Next Milestone Restates a Standard Date",
    detail: "Remove Next Milestone and use the C0, EAP, Beta, or GA date field already available."
  },
  [L1_DONE_L2_OPEN_GAP]: {
    label: "Capability Open Under Done Initiative",
    detail: "Parent Initiative is Done while this capability is open."
  },
  "Initiative On Track, but At Risk or Off Track capabilities": {
    label: "Initiative Status Mismatch",
    detail: "Initiative is On Track but a capability is At Risk or Off Track."
  },
  "In Progress capability, but Initiative status is Not Started": {
    label: "Initiative Status Mismatch",
    detail: "A capability is In Progress but the Initiative is Not Started."
  }
});
var HYGIENE_RULE_GAP_REASONS = Object.freeze({
  status_update_missing: ["Status Update"],
  product_manager_missing: ["Product Lead"],
  engineering_manager_missing: ["Eng Lead"],
  program_status_missing: ["Delivery Status"],
  eap_date_missing: ["EAP"],
  ga_date_missing: ["GA"],
  description_missing: ["Description"],
  tpmo_missing: [],
  outdated_status: ["Status Update date prefix", "Status Update is stale"],
  future_status_update_date: ["Status Update date is in the future"],
  vision_missing: ["Vision"],
  ux_lead_missing: ["UXD Lead"],
  pmo_lead_missing: ["TPM Lead"],
  priorities_missing: ["Priorities"],
  north_star_metric_missing: ["North Star Metric"],
  rationale_missing: ["Rationale"],
  partner_strategy_missing: ["Partner Strategy"],
  template_headings_outdated: [TEMPLATE_HEADINGS_OUTDATED_GAP],
  north_star_date_outdated: [NORTH_STAR_DATE_OUTDATED_GAP],
  showcase_potential_missing: [SHOWCASE_POTENTIAL_GAP],
  demo_events_missing: [DEMO_EVENTS_GAP],
  scope_missing: ["Scope"],
  customer_zero_date_missing: ["C0"],
  beta_date_missing: ["Beta"],
  initiative_status_mismatch: [
    "Initiative On Track, but At Risk or Off Track capabilities",
    "In Progress capability, but Initiative status is Not Started"
  ],
  l1_done_l2_open: [L1_DONE_L2_OPEN_GAP],
  path_to_green_missing: ["Status Update missing path to green"],
  past_ga_open_status: ["Past GA date"],
  next_milestone_in_past: ["Next Milestone in past"],
  milestone_dates_out_of_order: ["Milestone dates out of order"],
  blocked_without_blockers: ["Blockers"],
  blocked_without_risk_rag: ["Blocked but Delivery Status not At Risk/Off Track"],
  malformed_next_milestone: ["Next Milestone format"],
  redundant_standard_next_milestone: ["Next Milestone restates a standard date"],
  milestone_not_confirmed: [],
  engineering_lead_departed: ["Eng Lead employee not found"],
  product_lead_departed: ["Product Lead employee not found"],
  ux_lead_departed: ["UXD Lead employee not found"],
  pmo_lead_departed: ["TPM Lead employee not found"]
});
function gapReasonDisplay(reason) {
  const key = String(reason == null ? "" : reason);
  const found = GAP_REASON_DISPLAY[key];
  return found ? { ...found } : { label: key, detail: "" };
}

// ../../packages/jira-parsers/src/milestone-confirmation.ts
var CONFIRMABLE_MILESTONES = Object.freeze(["c0", "eap", "beta", "ga"]);
var MILESTONE_CONFIRMATION_SINCE_YMD = "2026-10-17";
var LABELS = {
  c0: "C0",
  eap: "EAP",
  beta: "Beta",
  ga: "GA"
};
var ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
var LABEL_RE = /^confirmed-(c0|eap|beta|ga)-(\d{4}-\d{2}-\d{2})$/i;
function pad24(n) {
  return String(n).padStart(2, "0");
}
function isRealIsoDay(iso) {
  const m = ISO_RE.exec(String(iso || ""));
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}
function localTodayIso2() {
  const n = /* @__PURE__ */ new Date();
  return `${n.getFullYear()}-${pad24(n.getMonth() + 1)}-${pad24(n.getDate())}`;
}
function todayOr(today) {
  return isRealIsoDay(today) ? today : localTodayIso2();
}
function normalizedMilestone(milestone) {
  const m = String(milestone || "").trim().toLowerCase();
  return CONFIRMABLE_MILESTONES.find((c) => c === m) ?? "";
}
function milestoneLabel(milestone) {
  const m = normalizedMilestone(milestone);
  return m ? LABELS[m] : "";
}
function parseConfirmationLabel(label) {
  const m = LABEL_RE.exec(String(label == null ? "" : label).trim());
  const milestone = normalizedMilestone(m?.[1]);
  const iso = m?.[2];
  if (!milestone || !iso || !isRealIsoDay(iso)) return null;
  return { milestone, iso };
}
function confirmationsFromLabels(labels) {
  const out = { c0: [], eap: [], beta: [], ga: [] };
  (labels || []).forEach((label) => {
    const parsed = parseConfirmationLabel(label);
    if (parsed && !out[parsed.milestone].includes(parsed.iso))
      out[parsed.milestone].push(parsed.iso);
  });
  CONFIRMABLE_MILESTONES.forEach((m) => out[m].sort());
  return out;
}
function confirmableMilestoneIso(raw, today) {
  const fromField = normalizeJiraDateFieldValue(raw);
  if (isRealIsoDay(fromField)) return fromField;
  if (isYearlessMilestoneDate(raw, today)) return "";
  const display = formatDisplayDate(raw, todayOr(today));
  return isRealIsoDay(display) ? display : "";
}
function isYearlessMilestoneDate(text, today) {
  const s = String(
    text != null && typeof text === "object" ? text.value || text.date || "" : text || ""
  ).trim();
  if (!s || isRealIsoDay(normalizeJiraDateFieldValue(s))) return false;
  if (/\b(?:19|20)\d{2}\b/.test(s) || /\b\d{1,2}\/\d{1,2}\/\d{2}\b/.test(s)) return false;
  return isRealIsoDay(formatDisplayDate(s, todayOr(today)));
}
function milestoneConfirmationState(input) {
  const { raw, labels, closedNotReleased, eapExcluded } = input || {};
  const milestone = normalizedMilestone(input && input.milestone);
  if (!milestone || closedNotReleased) return "not-confirmable";
  if (milestone === "eap" && eapExcluded) return "not-confirmable";
  const today = todayOr(input.today);
  const iso = confirmableMilestoneIso(raw, today);
  if (!iso) return "not-confirmable";
  if (iso > today) return "upcoming";
  return confirmationsFromLabels(labels)[milestone].includes(iso) ? "confirmed" : "not-confirmed";
}
function daysSinceIso(iso, today) {
  if (!isRealIsoDay(iso)) return NaN;
  const t = todayOr(today);
  const ms = (s) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.round((ms(t) - ms(iso)) / 864e5);
}

// ../initiative-jira-hygiene/src/dates.ts
function statusUpdateOutdated(raw, todayDayNum, staleDays) {
  if (isStatusUpdateEvergreen(raw)) {
    return {
      violation: false,
      detail: "Status Update uses [evergreen] \u2014 freshness check not applicable."
    };
  }
  const parsed = parseStatusUpdateLeadingDate(raw);
  if (!parsed) {
    return {
      violation: true,
      detail: "Status Update is missing a bracketed date prefix, e.g. [2026-07-14]."
    };
  }
  const dnum = dayNumFromDate(parsed);
  const ymd = formatStatusUpdateDate(parsed);
  const ageDays = todayDayNum - dnum;
  if (ageDays > staleDays) {
    return {
      violation: true,
      detail: `Status Update date ${ymd} is more than ${staleDays} days old (${ageDays} days).`
    };
  }
  return { violation: false, detail: `Status Update date ${ymd} (${ageDays} days ago).` };
}
function statusUpdateFutureDated(raw, todayDayNum) {
  if (isStatusUpdateEvergreen(raw)) {
    return {
      violation: false,
      applicable: false,
      detail: "Status Update uses [evergreen] \u2014 future-date check not applicable."
    };
  }
  const parsed = parseStatusUpdateLeadingDate(raw);
  if (!parsed) {
    return {
      violation: false,
      applicable: false,
      detail: "Status Update has no bracketed date prefix \u2014 future-date check not applicable."
    };
  }
  const ymd = formatStatusUpdateDate(parsed);
  if (todayDayNum == null || Number.isNaN(Number(todayDayNum))) {
    return { violation: false, detail: `Status Update date ${ymd} is not in the future.` };
  }
  const dnum = dayNumFromDate(parsed);
  const daysAhead = dnum - Number(todayDayNum);
  if (daysAhead <= 0) {
    return { violation: false, detail: `Status Update date ${ymd} is not in the future.` };
  }
  return {
    violation: true,
    detail: `Status Update date ${ymd} is in the future (${daysAhead} day${daysAhead === 1 ? "" : "s"} ahead). Correct the leading [YYYY-MM-DD] date.`
  };
}

// ../initiative-jira-hygiene/src/context.ts
var MILESTONE_CONFIRMATION_FLAG_SINCE_YMD = MILESTONE_CONFIRMATION_SINCE_YMD;
function makeComplianceContext(fieldIds, todayYmd, tz, staleDays) {
  const [year = "", month = "", day = ""] = todayYmd.split("-");
  return {
    fieldIds,
    tz,
    todayYmd,
    todayYear: parseInt(year, 10),
    todayDayNum: dayNumFromYmd(parseInt(year, 10), parseInt(month, 10), parseInt(day, 10)),
    staleDays,
    milestoneConfirmSinceYmd: MILESTONE_CONFIRMATION_FLAG_SINCE_YMD
  };
}

// ../../packages/jira-parsers/src/solution-pm.ts
var TITLE_SUFFIX_RE = /\b(director|manager|lead|vp|head|chief|president|product|of)\b/i;
function prepareLeadSectionText(sectionText) {
  return String(sectionText || "").replace(/\[[^\]|]*\]/g, "").split("\n").map((line) => line.trim()).filter(Boolean).join("\n");
}
function firstLeadSectionToken(text) {
  const [first = ""] = text.replace(/\s*\([^)]*\)/g, "").split(/[,;\n]|\s+[-–—]+\s+/);
  return first.trim();
}
function stripJobTitleSuffix(names, text) {
  if (names.length !== 2) return names;
  if (/[,;\n]/.test(text)) return names;
  if (!/\s+[-–—]+\s+/.test(text)) return names;
  const [first, second] = names;
  if (first === void 0 || !second || !TITLE_SUFFIX_RE.test(second)) return names;
  return [first];
}
function parseFreeTextLeadNames(sectionText) {
  const text = prepareLeadSectionText(sectionText);
  if (!text) return [];
  const first = firstLeadSectionToken(text);
  if (isLeadNamePlaceholder(first)) return [];
  const names = splitLeadNames(text);
  return stripJobTitleSuffix(names, text);
}
function parseSolutionPmSectionText(sectionText) {
  const text = prepareLeadSectionText(sectionText);
  if (!text) return "";
  const first = firstLeadSectionToken(text);
  if (isLeadNamePlaceholder(first)) return "";
  return splitLeadNames(text).length ? text : "";
}

// ../initiative-jira-hygiene/src/jira-fields.ts
function isFieldObject(v) {
  return typeof v === "object" && v !== null;
}
function jiraGetAssigneeDisplayName(fields) {
  if (!fields || fields.assignee == null) return "";
  const a = fields.assignee;
  if (typeof a === "string") return a;
  if (typeof a === "object") {
    return String(a.displayName || a.name || a.emailAddress || "");
  }
  return String(a || "");
}
function jiraGetAssigneeEmail(fields) {
  if (!fields || fields.assignee == null) return "";
  const a = fields.assignee;
  if (typeof a === "object" && a.emailAddress) return String(a.emailAddress);
  return "";
}
function jiraGetAssigneeKey(fields) {
  if (!fields || fields.assignee == null) return "";
  const a = fields.assignee;
  if (typeof a === "object") {
    return String(a.accountId || a.key || a.name || a.emailAddress || "");
  }
  return String(a || "");
}
function jiraGetIssueTypeName(fields) {
  if (!fields || !fields.issuetype) return "";
  return String(fields.issuetype.name || "");
}
function jiraGetUserFieldName(fields, fieldId) {
  if (!fields || !fieldId) return "";
  const v = fields[fieldId];
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (isFieldObject(v)) {
    return String(v.displayName || v.name || v.emailAddress || "");
  }
  return "";
}
function jiraGetUserFieldEmail(fields, fieldId) {
  if (!fields || !fieldId) return "";
  const v = fields[fieldId];
  if (isFieldObject(v) && typeof v.emailAddress === "string") return v.emailAddress.trim();
  return "";
}
function jiraGetStringFieldValue(fields, fieldId) {
  if (!fields || !fieldId) return "";
  const v = fields[fieldId];
  if (v == null) return "";
  if (typeof v === "string") return v.trim();
  if (isFieldObject(v)) {
    if (typeof v.value === "string") return v.value.trim();
    if (typeof v.name === "string") return v.name.trim();
    return "";
  }
  return String(v).trim();
}
function buildJiraBrowseUrl(jiraBaseUrl, key) {
  const base = String(jiraBaseUrl || "").replace(/\/$/, "");
  if (!base || !key) return "";
  return `${base}/browse/${encodeURIComponent(key)}`;
}

// ../initiative-jira-hygiene/src/parsers.ts
function eapFlagValue(fields, now) {
  const sec = parseJiraSection(getDescriptionText(fields), L2_HEADINGS.eapDate);
  return normalizeEapFlag(sec.text, now);
}

// ../initiative-jira-hygiene/src/product-managers.ts
function sectionNames(desc, heading) {
  return parseFreeTextLeadNames(parseJiraSection(desc, heading).text);
}
function solutionPmNames(desc) {
  const text = parseSolutionPmSectionText(parseJiraSection(desc, SOLUTION_PM_HEADING).text);
  return text ? splitLeadNames(text) : [];
}
function ticketProductManagers(issue, level, ctx) {
  const fields = issue && issue.fields || {};
  const desc = getDescriptionText(fields);
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  const add = (name, email) => {
    const key = normalizeLeadName(name);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ name: name.trim(), email: email.trim().toLowerCase() });
  };
  if (level === "L1") {
    for (const name of sectionNames(desc, L1_HEADINGS.productLead)) add(name, "");
    return out;
  }
  const fieldId = ctx.fieldIds.productManager;
  const fieldName = jiraGetUserFieldName(fields, fieldId);
  if (fieldName) add(fieldName, jiraGetUserFieldEmail(fields, fieldId));
  else for (const name of sectionNames(desc, L2_HEADINGS.productManager)) add(name, "");
  for (const name of solutionPmNames(desc)) add(name, "");
  return out;
}

// ../initiative-jira-hygiene/src/classify.ts
function issueLabels(issue) {
  const f = issue && issue.fields || {};
  return f.labels || [];
}
function getParentInitiativeKeys(issue) {
  return getLinkedParentInitiatives(issue).map((parent) => parent.key);
}
function getLinkedParentInitiatives(issue) {
  const fields = issue && issue.fields || {};
  const links = fields.issuelinks || [];
  const parents = [];
  for (const lk of links) {
    if (!lk || !lk.type || String(lk.type.name || "") !== INITIATIVE_CONFIG.LINK_TYPE_NAME)
      continue;
    const target = lk.outwardIssue;
    if (!target || !target.key) continue;
    const t = target.fields && target.fields.issuetype ? String(target.fields.issuetype.name || "") : "";
    if (t === INITIATIVE_CONFIG.TYPE_INITIATIVE) {
      if (!parents.some((p) => p.key === target.key)) {
        parents.push({ key: target.key, fields: target.fields || {} });
      }
    }
  }
  return parents;
}
function classifyIssue(issue) {
  const fields = issue && issue.fields || {};
  const type = jiraGetIssueTypeName(fields);
  if (type === INITIATIVE_CONFIG.TYPE_INITIATIVE) return "L1";
  if (type === INITIATIVE_CONFIG.TYPE_EPIC) {
    return getParentInitiativeKeys(issue).length ? "L2" : "EXCLUDED";
  }
  return "OTHER";
}
function classifyPopulation(issues) {
  const buckets = { L1: [], L2: [], EXCLUDED: [], OTHER: [] };
  for (const issue of issues) {
    buckets[classifyIssue(issue)].push(issue);
  }
  return buckets;
}
function ticketPillarsByKey(buckets) {
  return pillarsByKey(buckets.L1, buckets.L2, {
    labelsOf: issueLabels,
    // A call, not a bare reference: GAS codegen renames call sites only.
    parentKeysOf: (issue) => getParentInitiativeKeys(issue),
    definitions: DEFAULT_PILLARS
  });
}
var GROWTH_SECTION = "Growth";
var NO_PILLAR_SECTION = "";
function ticketIsGrowth(issue, level, initiativeByKey) {
  if (isGrowth(issueLabels(issue))) return true;
  if (level !== "L2") return false;
  const byKey2 = initiativeByKey || {};
  return getLinkedParentInitiatives(issue).some(
    (parent) => isGrowth(issueLabels(byKey2[parent.key] || parent))
  );
}

// ../initiative-jira-hygiene/src/rules.ts
var RULE_GROUP = { GAP: "gap", RULE: "rule" };
var RULE_GROUP_RULE_IDS = /* @__PURE__ */ new Set([
  RULES.OUTDATED_STATUS,
  RULES.FUTURE_STATUS_UPDATE_DATE,
  RULES.INITIATIVE_STATUS_MISMATCH,
  RULES.L1_DONE_L2_OPEN,
  RULES.PATH_TO_GREEN_MISSING,
  RULES.PAST_GA_OPEN_STATUS,
  RULES.NEXT_MILESTONE_IN_PAST,
  RULES.MILESTONE_DATES_OUT_OF_ORDER,
  RULES.BLOCKED_WITHOUT_BLOCKERS,
  RULES.BLOCKED_WITHOUT_RISK_RAG,
  RULES.MILESTONE_NOT_CONFIRMED
]);
var L1_DONE_L2_OPEN_DETAIL = "Initiative is Done but this capability is still open";
function getRuleGroup(ruleId) {
  return RULE_GROUP_RULE_IDS.has(ruleId) ? RULE_GROUP.RULE : RULE_GROUP.GAP;
}
function getSectionRuleCatalog() {
  const out = [];
  for (const [id, sr] of Object.entries(SECTION_RULES)) {
    out.push({
      id,
      label: sr.label,
      l1: sr.l1,
      l2: sr.l2
    });
  }
  return out;
}
function getRuleCatalog() {
  return [
    {
      id: RULES.STATUS_UPDATE_MISSING,
      label: "Status Update Missing",
      l1: true,
      l2: true
    },
    {
      id: RULES.PRODUCT_MANAGER_MISSING,
      label: "Product Manager Missing",
      l1: true,
      l2: true
    },
    {
      id: RULES.ENGINEERING_MANAGER_MISSING,
      label: "Engineering Manager Missing",
      l1: true,
      l2: true
    },
    {
      id: RULES.PROGRAM_STATUS_MISSING,
      label: "Program Status Missing",
      l1: true,
      l2: true
    },
    {
      id: RULES.EAP_DATE_MISSING,
      label: "EAP Date Missing",
      l1: false,
      l2: true
    },
    {
      id: RULES.GA_DATE_MISSING,
      label: "GA Date Missing",
      l1: false,
      l2: true
    },
    {
      id: RULES.DESCRIPTION_MISSING,
      label: "Description Missing",
      l1: true,
      l2: true
    },
    {
      id: RULES.TPMO_MISSING,
      label: "TPMO Missing",
      l1: true,
      l2: true
    },
    {
      id: RULES.OUTDATED_STATUS,
      label: "Outdated Status",
      l1: true,
      l2: true
    },
    {
      id: RULES.FUTURE_STATUS_UPDATE_DATE,
      label: "Future Status Update Date",
      l1: true,
      l2: true
    },
    {
      id: RULES.INITIATIVE_STATUS_MISMATCH,
      label: "Initiative Status Mismatch",
      l1: true,
      l2: false
    },
    {
      id: RULES.L1_DONE_L2_OPEN,
      label: "Capability Open Under Done Initiative",
      l1: false,
      l2: true
    },
    {
      id: RULES.PATH_TO_GREEN_MISSING,
      label: "Path to Green Missing",
      l1: true,
      l2: true
    },
    {
      id: RULES.PAST_GA_OPEN_STATUS,
      label: "Past GA Date",
      l1: true,
      l2: true
    },
    {
      id: RULES.NEXT_MILESTONE_IN_PAST,
      label: "Next Milestone in Past",
      l1: true,
      l2: true
    },
    {
      id: RULES.MILESTONE_DATES_OUT_OF_ORDER,
      label: "Milestone Dates Out of Order",
      l1: false,
      l2: true
    },
    {
      id: RULES.BLOCKED_WITHOUT_BLOCKERS,
      label: "Blocked Without Blockers",
      l1: false,
      l2: true
    },
    {
      id: RULES.BLOCKED_WITHOUT_RISK_RAG,
      label: "Blocked Without At Risk/Off Track",
      l1: false,
      l2: true
    },
    {
      id: RULES.MALFORMED_NEXT_MILESTONE,
      label: "Next Milestone Format",
      l1: false,
      l2: true
    },
    {
      id: RULES.REDUNDANT_STANDARD_NEXT_MILESTONE,
      label: "Next Milestone Restates a Standard Date",
      l1: false,
      l2: true
    },
    {
      id: RULES.MILESTONE_NOT_CONFIRMED,
      label: "Milestone Not Confirmed",
      l1: true,
      l2: true
    },
    {
      id: RULES.ENGINEERING_LEAD_DEPARTED,
      label: "Eng Lead Employee Not Found",
      l1: true,
      l2: true
    },
    {
      id: RULES.PRODUCT_LEAD_DEPARTED,
      label: "Product Lead Employee Not Found",
      l1: true,
      l2: true
    },
    {
      id: RULES.UX_LEAD_DEPARTED,
      label: "UXD Lead Employee Not Found",
      l1: true,
      l2: true
    },
    {
      id: RULES.PMO_LEAD_DEPARTED,
      label: "TPM Lead Employee Not Found",
      l1: true,
      l2: true
    },
    {
      id: RULES.TEMPLATE_HEADINGS_OUTDATED,
      label: "Template Headings Outdated",
      l1: true,
      l2: true
    },
    {
      id: RULES.NORTH_STAR_DATE_OUTDATED,
      label: "North Star Date Outdated",
      l1: true,
      l2: false
    },
    {
      id: RULES.SHOWCASE_POTENTIAL_MISSING,
      label: "Showcase Potential Missing",
      l1: false,
      l2: true
    },
    {
      id: RULES.DEMO_EVENTS_MISSING,
      label: "Demo Events Missing",
      l1: false,
      l2: true
    }
  ].concat(getSectionRuleCatalog()).map(function(entry) {
    return {
      id: entry.id,
      label: entry.label,
      l1: entry.l1,
      l2: entry.l2,
      group: getRuleGroup(entry.id),
      parityL1: false,
      parityL2: false
    };
  });
}
function getRuleJql(ruleId, level) {
  const typeName = level === "L1" ? INITIATIVE_CONFIG.TYPE_INITIATIVE : INITIATIVE_CONFIG.TYPE_EPIC;
  const base = `project = ${INITIATIVE_CONFIG.PROJECT_KEY} AND issuetype = ${typeName} AND resolution is EMPTY`;
  if (SECTION_RULES[ruleId]) {
    const heading = SECTION_RULES[ruleId].heading;
    const earlyHint = ruleId === RULES.CUSTOMER_ZERO_DATE_MISSING || ruleId === RULES.BETA_DATE_MISSING ? " or Epic Status is still in planning (parser)" : "";
    return `${base}  /* + Description parser: "${heading}" section present?${earlyHint} */`;
  }
  switch (ruleId) {
    case RULES.STATUS_UPDATE_MISSING:
      return `${base} AND "Status Update" is EMPTY  /* hint only \u2014 planning statuses skip */`;
    case RULES.PROGRAM_STATUS_MISSING:
      return `${base} AND "Program Status" is EMPTY  /* hint only \u2014 planning statuses skip */`;
    case RULES.EAP_DATE_MISSING:
      return `${base} AND "EAP Date" is EMPTY  /* hint only \u2014 parser: h2. EAP Date No/N/A \u2192 skip; Yes/TBD \u2192 TBD; planning statuses skip */`;
    case RULES.GA_DATE_MISSING:
      return `${base} AND "GA Date" is EMPTY  /* hint only \u2014 Jira GA date field, else h2. GA Date; sentinels TBD/Yes/N/A/No; planning statuses skip */`;
    case RULES.DESCRIPTION_MISSING:
      return `${base} AND description is EMPTY`;
    case RULES.TPMO_MISSING:
      return `${base} AND assignee is EMPTY`;
    case RULES.PRODUCT_MANAGER_MISSING:
      if (level === "L2") {
        return `${base} AND "Product Manager" is EMPTY  /* AND no "Product Manager" section in Description (parser) */`;
      }
      return `${base}  /* + Description parser: blank line under "Product Lead" */`;
    case RULES.ENGINEERING_MANAGER_MISSING:
      if (level === "L2") {
        return `${base} AND "Engineering Manager" is EMPTY  /* AND no "Engineering Lead" section in Description (parser) */`;
      }
      return `${base}  /* + Description parser: no "Engineering Lead" section */`;
    case RULES.OUTDATED_STATUS:
      return `${base} AND "Status Update" is not EMPTY  /* + parser: leading [YYYY-MM-DD] (or [M/D/YY]) date missing or older than ${INITIATIVE_CONFIG.STALE_STATUS_DAYS} days; [evergreen] skips freshness; planning statuses skip */`;
    case RULES.FUTURE_STATUS_UPDATE_DATE:
      return `${base} AND "Status Update" is not EMPTY  /* + parser: leading [YYYY-MM-DD] (or [M/D/YY]) date after today; [evergreen] skips; planning statuses skip */`;
    case RULES.INITIATIVE_STATUS_MISMATCH:
      return `${base}  /* + parser: parent RAG vs child capability RAG/status; [evergreen] Status Update skips On Track vs At Risk/Off Track */`;
    case RULES.L1_DONE_L2_OPEN:
      return `${base}  /* + parser: linked parent Initiative is Done/Closed while this capability is open */`;
    case RULES.PATH_TO_GREEN_MISSING:
      return `${base}  /* + parser: Program Status At Risk/Critical and Status Update lacks "path to green" */`;
    case RULES.PAST_GA_OPEN_STATUS:
      return `${base}  /* + parser: GA date before today while status is not Done/Closed, unless a later custom Next Milestone supersedes it */`;
    case RULES.NEXT_MILESTONE_IN_PAST:
      return `${base}  /* + parser: GA before today, superseded by a later custom Next Milestone that is also before today */`;
    case RULES.MILESTONE_DATES_OUT_OF_ORDER:
      return `${base}  /* + parser: C0/EAP/Beta/GA parseable dates not in chronological order */`;
    case RULES.BLOCKED_WITHOUT_BLOCKERS:
      return `${base}  /* + parser: Status = Blocked and Blockers section empty/sentinel */`;
    case RULES.BLOCKED_WITHOUT_RISK_RAG:
      return `${base}  /* + parser: Status = Blocked and Program Status not At Risk/Off Track */`;
    case RULES.MALFORMED_NEXT_MILESTONE:
      return `${base}  /* + parser: Next Milestone is not empty and not Label: YYYY-MM-DD (or M/D, M/D/YY, MM-DD)[: notes] or Label: TBD */`;
    case RULES.REDUNDANT_STANDARD_NEXT_MILESTONE:
      return `${base}  /* + parser: Next Milestone label is C0, EAP, Beta, or GA (including EAP Date:) */`;
    case RULES.MILESTONE_NOT_CONFIRMED:
      return `${base}  /* + parser: C0/EAP/Beta/GA day on or before today (and on or after ${MILESTONE_CONFIRMATION_FLAG_SINCE_YMD}) with no matching confirmed-<milestone>-<date> label */`;
    case RULES.ENGINEERING_LEAD_DEPARTED:
      return `${base}  /* + Workday roster: Eng Lead name not found among active employees */`;
    case RULES.PRODUCT_LEAD_DEPARTED:
      return `${base}  /* + Workday roster: Product Lead name not found among active employees */`;
    case RULES.UX_LEAD_DEPARTED:
      return `${base}  /* + Workday roster: UXD Lead name not found among active employees */`;
    case RULES.PMO_LEAD_DEPARTED:
      return `${base}  /* + Workday roster: TPM Lead name not found among active employees */`;
    case RULES.TEMPLATE_HEADINGS_OUTDATED:
      return `${base}  /* + Description parser: a retired template heading is present (see Template Headings Outdated) */`;
    case RULES.SHOWCASE_POTENTIAL_MISSING:
      return `${base}  /* + Description parser: "${L2_HEADINGS.showcasePotential}" answered Yes or No? */`;
    case RULES.DEMO_EVENTS_MISSING:
      return `${base}  /* + Description parser: Showcase Potential is Yes and "${L2_HEADINGS.demoEvents}" names no event */`;
    case RULES.NORTH_STAR_DATE_OUTDATED:
      return `${base}  /* + Description parser: North Star heading has no (through \u2026) date, or one before ${NORTH_STAR_THROUGH} */`;
    default:
      return base;
  }
}
function isFieldEmptyString(fields, fieldId) {
  return jiraGetStringFieldValue(fields, fieldId) === "";
}
var MILESTONE_DATE_SECTION_RULES = /* @__PURE__ */ new Set([
  RULES.CUSTOMER_ZERO_DATE_MISSING,
  RULES.BETA_DATE_MISSING
]);
var EARLY_LIFECYCLE_STATUS_LIST = "Not Started, Opportunity, Discovery, Icebox, Prioritized To Do, Stakeholder Review, Scoping, or Ready for Dev";
function earlyLifecycleExemption(fields, detail) {
  const statusName3 = fields.status && fields.status.name || "";
  if (!isEarlyLifecycleEpicStatus(statusName3)) return null;
  return { violation: false, applicable: false, detail };
}
var earlyLifecycleMilestoneExemption = (fields) => earlyLifecycleExemption(
  fields,
  `Milestone dates not required (Epic Status is ${EARLY_LIFECYCLE_STATUS_LIST}).`
);
var earlyLifecycleProgramStatusExemption = (fields) => earlyLifecycleExemption(
  fields,
  `Program Status not required (Epic Status is ${EARLY_LIFECYCLE_STATUS_LIST}).`
);
var earlyLifecycleStatusUpdateExemption = (fields) => earlyLifecycleExemption(
  fields,
  `Status Update not required (Epic Status is ${EARLY_LIFECYCLE_STATUS_LIST}).`
);
var ON_HOLD_EXEMPT_RULES = /* @__PURE__ */ new Set([
  RULES.STATUS_UPDATE_MISSING,
  RULES.PATH_TO_GREEN_MISSING,
  RULES.PRODUCT_MANAGER_MISSING,
  RULES.ENGINEERING_MANAGER_MISSING,
  RULES.PROGRAM_STATUS_MISSING,
  RULES.EAP_DATE_MISSING,
  RULES.GA_DATE_MISSING,
  RULES.DESCRIPTION_MISSING,
  RULES.OUTDATED_STATUS,
  RULES.FUTURE_STATUS_UPDATE_DATE,
  RULES.VISION_MISSING,
  RULES.PRIORITIES_MISSING,
  RULES.NORTH_STAR_METRIC_MISSING,
  RULES.RATIONALE_MISSING,
  RULES.PARTNER_STRATEGY_MISSING,
  RULES.UX_LEAD_MISSING,
  RULES.PMO_LEAD_MISSING,
  RULES.TEMPLATE_HEADINGS_OUTDATED,
  RULES.NORTH_STAR_DATE_OUTDATED,
  RULES.SHOWCASE_POTENTIAL_MISSING,
  RULES.DEMO_EVENTS_MISSING,
  RULES.SCOPE_MISSING,
  RULES.CUSTOMER_ZERO_DATE_MISSING,
  RULES.BETA_DATE_MISSING,
  RULES.MILESTONE_DATES_OUT_OF_ORDER,
  RULES.BLOCKED_WITHOUT_BLOCKERS,
  RULES.MALFORMED_NEXT_MILESTONE
]);
var ON_HOLD_DETAIL = "Not required while the ticket is On Hold.";
function onHoldExemption(ruleId, level, fields) {
  if (!isOnHoldStatus({
    status: fields.status?.name === void 0 ? {} : { name: fields.status.name }
  }))
    return null;
  if (!ON_HOLD_EXEMPT_RULES.has(ruleId) && !(ruleId === RULES.TPMO_MISSING && level === "L1")) {
    return null;
  }
  return { violation: false, applicable: false, detail: ON_HOLD_DETAIL };
}
var EARLY_LIFECYCLE_EXEMPT_RULES = new Set(
  Object.entries(HYGIENE_RULE_GAP_REASONS).filter(
    ([, reasons]) => reasons.length > 0 && reasons.every((r) => EARLY_LIFECYCLE_EXEMPT_GAP_REASONS.has(r))
  ).map(([ruleId]) => ruleId)
);
function earlyLifecycleTemplateExemption(ruleId, fields) {
  if (!EARLY_LIFECYCLE_EXEMPT_RULES.has(ruleId)) return null;
  return earlyLifecycleExemption(
    fields,
    `Not required while the ticket is in an early-lifecycle status (${EARLY_LIFECYCLE_STATUS_LIST}).`
  );
}
function buildGapNodeFromIssue(issue, level, ctx) {
  const fields = issue && issue.fields || {};
  const f = ctx.fieldIds;
  const type = level === "L1" ? "Initiative" : "Epic";
  const desc = getDescriptionText(fields);
  const status = fields.status || {};
  const cat = status.statusCategory || {};
  const sections = readTemplateSections(desc, level);
  const engLead = level === "L2" ? jiraGetUserFieldName(fields, f.engineeringManager) || sections.engLead : sections.engLead;
  const productManager = level === "L2" ? jiraGetUserFieldName(fields, f.productManager) || sections.productLead : sections.productLead;
  const retired = findRetiredHeadings(desc, level);
  return {
    type,
    status: {
      name: status.name || "",
      color: cat && cat.colorName || "default"
    },
    rag: parseRag(jiraGetStringFieldValue(fields, f.programStatus)),
    labels: fields.labels || [],
    descriptionEmpty: desc === "",
    assignee: fields.assignee ? {
      name: fields.assignee.displayName || fields.assignee.name || "",
      email: fields.assignee.emailAddress || "",
      key: jiraGetAssigneeKey(fields)
    } : null,
    scope: sections.scope,
    vision: sections.vision,
    priorities: sections.priorities,
    northStarMetric: sections.northStarMetric,
    rationale: sections.rationale,
    partnerStrategy: sections.partnerStrategy,
    uxLead: sections.uxLead,
    pmoLead: sections.tpmLead,
    productManager,
    engLead,
    narrative: jiraGetStringFieldValue(fields, f.statusUpdate),
    eap: normalizeJiraMilestoneField(jiraGetStringFieldValue(fields, f.eapDate), ctx.todayYmd) || normalizeMilestoneValue(sections.eapDate, ctx.todayYmd),
    eapFlag: normalizeEapFlag(sections.eapDate, ctx.todayYmd),
    eapUnreadable: eapSectionUnreadable(sections.eapDate, ctx.todayYmd),
    ga: normalizeJiraMilestoneField(jiraGetStringFieldValue(fields, f.gaDate), ctx.todayYmd) || normalizeMilestoneValue(sections.gaDate, ctx.todayYmd),
    customerZeroDate: normalizeMilestoneValue(sections.customerZeroDate, ctx.todayYmd),
    betaDate: normalizeMilestoneValue(sections.betaDate, ctx.todayYmd),
    nextMilestoneText: jiraGetStringFieldValue(fields, f.nextMilestone),
    blockers: sections.blockers,
    retiredHeadings: retired
  };
}
function reachedMilestones(issue, level, ctx) {
  const node = buildGapNodeFromIssue(issue, level, ctx);
  const since = ctx.milestoneConfirmSinceYmd || MILESTONE_CONFIRMATION_FLAG_SINCE_YMD;
  const fields = issue.fields || {};
  const desc = getDescriptionText(fields);
  const yearless = (titles) => isYearlessMilestoneDate(parseJiraSection(desc, titles).text, ctx.todayYmd);
  const eapFromField = normalizeJiraMilestoneField(
    jiraGetStringFieldValue(fields, ctx.fieldIds.eapDate),
    ctx.todayYmd
  );
  const raw = {
    c0: yearless(L2_HEADINGS.customerZeroDate) ? "" : node.customerZeroDate || "",
    eap: !eapFromField && yearless(L2_HEADINGS.eapDate) ? "" : node.eap || "",
    beta: yearless(L2_HEADINGS.betaDate) ? "" : node.betaDate || "",
    ga: node.ga || ""
  };
  const out = [];
  CONFIRMABLE_MILESTONES.forEach((milestone) => {
    const state = milestoneConfirmationState({
      milestone,
      raw: raw[milestone],
      labels: node.labels,
      today: ctx.todayYmd,
      eapExcluded: node.eapFlag === "no"
    });
    if (state !== "not-confirmed" && state !== "confirmed") return;
    const iso = confirmableMilestoneIso(raw[milestone], ctx.todayYmd);
    if (iso < since) return;
    out.push({
      milestone,
      label: milestoneLabel(milestone),
      iso,
      daysSince: daysSinceIso(iso, ctx.todayYmd),
      confirmed: state === "confirmed"
    });
  });
  return out.sort((a, b) => a.iso < b.iso ? -1 : a.iso > b.iso ? 1 : 0);
}
function unconfirmedMilestones(issue, level, ctx) {
  return reachedMilestones(issue, level, ctx).filter((m) => !m.confirmed).map(({ milestone, label, iso, daysSince }) => ({ milestone, label, iso, daysSince }));
}
function milestoneNotConfirmedDetail(pending) {
  const parts = pending.map((m) => {
    const when = m.daysSince === 0 ? "was reached today" : `passed ${m.daysSince} ${m.daysSince === 1 ? "day" : "days"} ago`;
    return `${m.label} ${m.iso} ${when}`;
  });
  const fix = parts.length === 1 ? "Confirm it in the dashboard, or move the date in Jira." : "Confirm them in the dashboard, or move the dates in Jira.";
  return `${parts.join("; ")}. ${fix}`;
}
function gaDateRaw(fields, gaFieldId) {
  return jiraGetStringFieldValue(fields, gaFieldId) || parseJiraSection(getDescriptionText(fields), L2_HEADINGS.gaDate).text;
}
var TEXT_SECTION_RULES = /* @__PURE__ */ new Set([
  RULES.SCOPE_MISSING,
  RULES.VISION_MISSING,
  RULES.PRIORITIES_MISSING,
  RULES.NORTH_STAR_METRIC_MISSING,
  RULES.RATIONALE_MISSING,
  RULES.PARTNER_STRATEGY_MISSING,
  RULES.UX_LEAD_MISSING
]);
var RETIRED_HEADING_DETAIL = "Section found under a retired heading; see Template Headings Outdated.";
var RULE_HEADING = {
  [RULES.PRODUCT_MANAGER_MISSING]: { L1: L1_HEADINGS.productLead, L2: L2_HEADINGS.productManager },
  [RULES.ENGINEERING_MANAGER_MISSING]: { L1: L1_HEADINGS.engLead, L2: L2_HEADINGS.engLead },
  [RULES.EAP_DATE_MISSING]: { L1: "", L2: L2_HEADINGS.eapDate },
  [RULES.TPMO_MISSING]: { L1: L1_HEADINGS.tpmLead, L2: "" }
};
function suppressRetiredHeadingGap(ruleId, result2, fields, level) {
  if (!result2.violation) return result2;
  const heading = SECTION_RULES[ruleId] ? SECTION_RULES[ruleId].heading : RULE_HEADING[ruleId] && RULE_HEADING[ruleId][level];
  if (!heading) return result2;
  const retired = findRetiredHeadings(getDescriptionText(fields), level);
  if (!retiredHeadingReplaces(retired, heading)) return result2;
  return { violation: false, applicable: false, detail: RETIRED_HEADING_DETAIL };
}
function evaluateRule(ruleId, issue, level, ctx, opts) {
  return suppressRetiredHeadingGap(
    ruleId,
    evaluateRuleUnsuppressed(ruleId, issue, level, ctx, opts),
    issue && issue.fields || {},
    level
  );
}
function evaluateRuleUnsuppressed(ruleId, issue, level, ctx, opts) {
  const fields = issue && issue.fields || {};
  const f = ctx.fieldIds;
  if (isTerminalJiraStatus(fields.status)) {
    return {
      violation: false,
      applicable: false,
      detail: "Status is Done/Closed."
    };
  }
  const onHold = onHoldExemption(ruleId, level, fields);
  if (onHold) return onHold;
  const earlyTemplate = earlyLifecycleTemplateExemption(ruleId, fields);
  if (earlyTemplate) return earlyTemplate;
  if (SECTION_RULES[ruleId]) {
    const sr = SECTION_RULES[ruleId];
    if (sr.requiresLabel && (fields.labels || []).indexOf(sr.requiresLabel) < 0) {
      return {
        violation: false,
        applicable: false,
        detail: `Not labeled "${sr.requiresLabel}" \u2014 ${sr.heading} not required.`
      };
    }
    if (MILESTONE_DATE_SECTION_RULES.has(ruleId)) {
      const exempt = earlyLifecycleMilestoneExemption(fields);
      if (exempt) return exempt;
      const sec2 = parseJiraSection(getDescriptionText(fields), sr.heading);
      const gap = isDescriptionMilestoneGap(sec2.found ? sec2.text : "", ctx.todayYmd);
      return {
        violation: gap,
        detail: gap ? `No acceptable "${sr.heading}" date in Description.` : `${sr.heading}: ${sec2.text}`
      };
    }
    if (ruleId === RULES.PMO_LEAD_MISSING) {
      const node = buildGapNodeFromIssue(issue, level, ctx);
      const gap = !hasPmoLeadForGap(node);
      return {
        violation: gap,
        detail: gap ? "No assignee and no acceptable TPM Lead in Description." : node.assignee && node.assignee.name ? `Assignee: ${node.assignee.name}` : `TPM Lead: ${node.pmoLead}`
      };
    }
    if (TEXT_SECTION_RULES.has(ruleId)) {
      const sec2 = ruleId === RULES.NORTH_STAR_METRIC_MISSING ? findNorthStarSection(getDescriptionText(fields)) : parseJiraSection(getDescriptionText(fields), sr.heading);
      const gap = !sec2.found || isDescriptionTextFieldGap(sec2.text);
      return {
        violation: gap,
        detail: gap ? `No "${sr.heading}" section in Description.` : `${sr.heading}: ${sec2.text}`
      };
    }
    const sec = parseJiraSection(getDescriptionText(fields), sr.heading);
    const present = sec.found && sec.text.trim() !== "";
    return {
      violation: !present,
      detail: present ? `${sr.heading}: ${sec.text}` : `No "${sr.heading}" section in Description.`
    };
  }
  switch (ruleId) {
    case RULES.STATUS_UPDATE_MISSING: {
      const earlyExempt = earlyLifecycleStatusUpdateExemption(fields);
      if (earlyExempt) return earlyExempt;
      return {
        violation: isFieldEmptyString(fields, f.statusUpdate),
        detail: "Status Update is empty."
      };
    }
    case RULES.PROGRAM_STATUS_MISSING: {
      const earlyExempt = earlyLifecycleProgramStatusExemption(fields);
      if (earlyExempt) return earlyExempt;
      const node = buildGapNodeFromIssue(issue, level, ctx);
      const missing = isEmptyDeliveryStatusGap(node);
      return {
        violation: missing,
        detail: gapReasonDisplay("Delivery Status").detail
      };
    }
    case RULES.EAP_DATE_MISSING: {
      const earlyExempt = earlyLifecycleMilestoneExemption(fields);
      if (earlyExempt) return earlyExempt;
      const node = buildGapNodeFromIssue(issue, level, ctx);
      if (node.eapFlag === "no") {
        return {
          violation: false,
          applicable: false,
          detail: 'EAP not required (Description "EAP Date" = No).'
        };
      }
      const reasons = eapMilestoneGapReasons(node, ctx.todayYmd);
      if (!reasons.length) {
        return {
          violation: false,
          detail: node.eap ? `EAP Date: ${node.eap}` : "EAP not required."
        };
      }
      return {
        violation: true,
        detail: eapMissingDetail(node)
      };
    }
    case RULES.GA_DATE_MISSING: {
      const earlyExempt = earlyLifecycleMilestoneExemption(fields);
      if (earlyExempt) return earlyExempt;
      const node = buildGapNodeFromIssue(issue, level, ctx);
      const gap = plainMilestoneGapReason(node, node.ga || "", "GA");
      return {
        violation: !!gap,
        detail: gap ? "GA Date is empty." : `GA Date: ${node.ga}`
      };
    }
    case RULES.DESCRIPTION_MISSING:
      return { violation: getDescriptionText(fields) === "", detail: "Description is empty." };
    case RULES.TPMO_MISSING: {
      const node = buildGapNodeFromIssue(issue, level, ctx);
      const gap = level === "L1" ? !hasPmoLeadForGap(node) : jiraGetAssigneeKey(fields) === "";
      return {
        violation: gap,
        detail: level === "L1" && gap ? "No assignee and no acceptable TPM Lead in Description." : gap ? "No assignee (TPMO owner) set." : "Assignee is set."
      };
    }
    case RULES.PRODUCT_MANAGER_MISSING: {
      const node = buildGapNodeFromIssue(issue, level, ctx);
      const gap = isDescriptionTextFieldGap(node.productManager);
      if (!gap) {
        const field = level === "L2" ? jiraGetUserFieldName(fields, f.productManager) : "";
        return {
          violation: false,
          detail: field && node.productManager === field ? "Product Manager field is set." : `Product ${level === "L2" ? "Manager" : "Lead"}: ${node.productManager}`
        };
      }
      return {
        violation: true,
        detail: level === "L2" ? 'Product Manager field is empty and there is no "Product Manager" section in Description.' : 'No "Product Lead" section in Description.'
      };
    }
    case RULES.ENGINEERING_MANAGER_MISSING: {
      const node = buildGapNodeFromIssue(issue, level, ctx);
      const gap = isDescriptionTextFieldGap(node.engLead);
      if (!gap) {
        const emField = jiraGetUserFieldName(fields, f.engineeringManager);
        return {
          violation: false,
          detail: level === "L2" && emField && node.engLead === emField ? "Engineering Manager field is set." : `Engineering Lead: ${node.engLead}`
        };
      }
      if (level === "L2") {
        return {
          violation: true,
          detail: 'Engineering Manager field is empty and there is no "Engineering Lead" section.'
        };
      }
      return {
        violation: true,
        detail: 'No "Engineering Lead" section in Description.'
      };
    }
    case RULES.SHOWCASE_POTENTIAL_MISSING:
    case RULES.DEMO_EVENTS_MISSING: {
      if (level !== "L2") {
        return { violation: false, applicable: false, detail: "Checked on L2 Capabilities only." };
      }
      const desc = getDescriptionText(fields);
      const sections = readTemplateSections(desc, "L2");
      if (ruleId === RULES.SHOWCASE_POTENTIAL_MISSING) {
        if (sections.showcasePotential) {
          return {
            violation: false,
            detail: `Showcase Potential: ${sections.showcasePotential === "yes" ? "Yes" : "No"}.`
          };
        }
        const sec = parseJiraSection(desc, headingTitles(L2_HEADINGS.showcasePotential));
        return {
          violation: true,
          detail: sec.found && sec.text ? `Showcase Potential reads "${sec.text}". Answer Yes or No.` : `No "${L2_HEADINGS.showcasePotential}" answer in Description.`
        };
      }
      if (sections.showcasePotential !== "yes") {
        return {
          violation: false,
          applicable: false,
          detail: "Demo Events are needed only when Showcase Potential is Yes."
        };
      }
      return sections.demoEvents.length ? { violation: false, detail: `Demo Events: ${sections.demoEvents.join(", ")}.` } : { violation: true, detail: "Showcase Potential is Yes, but Demo Events names no event." };
    }
    case RULES.NORTH_STAR_DATE_OUTDATED: {
      const northStar = level === "L1" ? findNorthStarSection(getDescriptionText(fields)) : null;
      if (!northStar || !northStar.found) {
        return {
          violation: false,
          applicable: false,
          detail: "No North Star Metric section; see North Star Metric Missing."
        };
      }
      if (!northStar.outdated) {
        return { violation: false, detail: `North Star Metric runs through ${northStar.through}.` };
      }
      return {
        violation: true,
        detail: (northStar.through ? `The North Star heading runs through ${northStar.through}.` : 'The North Star heading has no "through" date.') + ` Rename it to ${L1_HEADINGS.northStar} and update the metric for that date.`
      };
    }
    case RULES.TEMPLATE_HEADINGS_OUTDATED: {
      const retired = findRetiredHeadings(getDescriptionText(fields), level);
      if (!retired.length) {
        return { violation: false, detail: "No retired template headings." };
      }
      return { violation: true, detail: retiredHeadingsDetail(retired) };
    }
    case RULES.OUTDATED_STATUS: {
      const earlyExempt = earlyLifecycleStatusUpdateExemption(fields);
      if (earlyExempt) return earlyExempt;
      const raw = jiraGetStringFieldValue(fields, f.statusUpdate);
      if (raw === "") return { violation: false, detail: "" };
      return statusUpdateOutdated(raw, ctx.todayDayNum, ctx.staleDays);
    }
    case RULES.FUTURE_STATUS_UPDATE_DATE: {
      const earlyExempt = earlyLifecycleStatusUpdateExemption(fields);
      if (earlyExempt) return earlyExempt;
      const raw = jiraGetStringFieldValue(fields, f.statusUpdate);
      if (raw === "") {
        return {
          violation: false,
          applicable: false,
          detail: "Status Update is empty \u2014 future-date check not applicable."
        };
      }
      return statusUpdateFutureDated(raw, ctx.todayDayNum);
    }
    case RULES.INITIATIVE_STATUS_MISMATCH: {
      const childIssues = (opts && opts.childIssuesByInitiative || {})[issue.key] || [];
      if (!childIssues.length) return { violation: false, detail: "No linked capabilities." };
      const parentRag = parseRag(jiraGetStringFieldValue(fields, f.programStatus));
      const statusUpdate = jiraGetStringFieldValue(fields, f.statusUpdate);
      const reasons = [];
      let waivedOnTrackMismatch = false;
      if (parentRag.color === "green") {
        const atRisk = childIssues.filter(function(c) {
          const cr = parseRag(jiraGetStringFieldValue(c && c.fields || {}, f.programStatus));
          return cr.color === "yellow" || cr.color === "red";
        });
        if (atRisk.length && isStatusUpdateEvergreen(statusUpdate)) {
          waivedOnTrackMismatch = true;
        } else if (atRisk.length) {
          reasons.push(
            "Initiative On Track, but " + atRisk.length + " capabilit" + (atRisk.length === 1 ? "y is" : "ies are") + " At Risk or Off Track."
          );
        }
      }
      if (/not\s*started/i.test(parentRag.label)) {
        const inProgress = childIssues.filter(function(c) {
          const cf = c && c.fields || {};
          const sc = cf.status && cf.status.statusCategory;
          const catKey = sc && (sc.key || sc.colorName || "");
          return catKey === "indeterminate" || /in\s*progress/i.test(cf.status && cf.status.name || "");
        });
        if (inProgress.length) {
          reasons.push(
            "Initiative is Not Started, but " + inProgress.length + " capabilit" + (inProgress.length === 1 ? "y is" : "ies are") + " In Progress."
          );
        }
      }
      if (reasons.length) return { violation: true, detail: reasons.join(" ") };
      if (waivedOnTrackMismatch) {
        return {
          violation: false,
          detail: "Evergreen Status Update; On Track vs At Risk/Off Track check skipped."
        };
      }
      return { violation: false, detail: "Parent/child statuses are consistent." };
    }
    case RULES.L1_DONE_L2_OPEN: {
      const initiativeByKey = opts && opts.initiativeByKey || {};
      const linkedParents = getLinkedParentInitiatives(issue);
      if (!linkedParents.length) {
        return { violation: false, detail: "No linked parent Initiative." };
      }
      const terminalParents = [];
      for (const parent of linkedParents) {
        const parentIssue = initiativeByKey[parent.key];
        const parentFields = parentIssue ? parentIssue.fields : parent.fields;
        if (isTerminalJiraStatus(parentFields && parentFields.status))
          terminalParents.push(parent.key);
      }
      if (terminalParents.length) {
        return { violation: true, detail: L1_DONE_L2_OPEN_DETAIL };
      }
      return { violation: false, detail: "No linked parent Initiative is Done/Closed." };
    }
    case RULES.PATH_TO_GREEN_MISSING: {
      const rag = parseRag(jiraGetStringFieldValue(fields, f.programStatus));
      if (rag.color !== "yellow" && rag.color !== "red") {
        return {
          violation: false,
          applicable: false,
          detail: "Path to green not required (Program Status is not At Risk or Critical)."
        };
      }
      const raw = jiraGetStringFieldValue(fields, f.statusUpdate);
      const statusName3 = fields.status && fields.status.name || "";
      if (isEarlyLifecycleEpicStatus(statusName3) && isFieldEmptyString(fields, f.statusUpdate)) {
        return {
          violation: false,
          applicable: false,
          detail: "Path to green not required until Status Update is set (planning statuses skip empty Status Update)."
        };
      }
      if (statusUpdateMissingPathToGreen(rag, raw)) {
        return {
          violation: true,
          detail: 'Program Status is At Risk or Critical, but Status Update does not contain "path to green".'
        };
      }
      return { violation: false, detail: "Status Update includes path to green." };
    }
    case RULES.PAST_GA_OPEN_STATUS: {
      const raw = gaDateRaw(fields, f.gaDate);
      if (!raw) {
        return {
          violation: false,
          applicable: false,
          detail: "GA Date is empty \u2014 past-GA check not applicable."
        };
      }
      if (!parseMilestoneDate(raw, ctx.todayYmd)) {
        return {
          violation: false,
          applicable: false,
          detail: "GA Date is not a parseable calendar date."
        };
      }
      if (pastGaNeedsDoneOrMoved(raw, false, ctx.todayDayNum)) {
        if (gaSupersededByNextMilestone(
          raw,
          jiraGetStringFieldValue(fields, f.nextMilestone),
          ctx.todayDayNum
        )) {
          return {
            violation: false,
            applicable: false,
            detail: "GA date has passed, but a later Next Milestone supersedes it."
          };
        }
        const node = buildGapNodeFromIssue(issue, level, ctx);
        const gaState = milestoneConfirmationState({
          milestone: "ga",
          raw: node.ga,
          labels: node.labels,
          today: ctx.todayYmd
        });
        if (gaState === "confirmed") {
          return {
            violation: true,
            detail: `GA confirmed. Close the ${level === "L1" ? "initiative" : "capability"} or add a Next Milestone.`
          };
        }
        if (unconfirmedMilestones(issue, level, ctx).some((m) => m.milestone === "ga")) {
          return {
            violation: false,
            applicable: false,
            detail: "GA date has passed and is not confirmed; Milestone Not Confirmed reports it."
          };
        }
        return {
          violation: true,
          detail: "GA date is in the past while status is not Done/Closed. Update status to Done/Closed, or move the GA date."
        };
      }
      return { violation: false, detail: "GA date is not in the past." };
    }
    case RULES.NEXT_MILESTONE_IN_PAST: {
      const ga = gaDateRaw(fields, f.gaDate);
      const next = jiraGetStringFieldValue(fields, f.nextMilestone);
      if (!gaSupersededByNextMilestone(ga, next, ctx.todayDayNum)) {
        return {
          violation: false,
          applicable: false,
          detail: "No later Next Milestone has replaced a passed GA date."
        };
      }
      if (supersedingNextMilestoneInPast(ga, next, ctx.todayDayNum)) {
        return { violation: true, detail: gapReasonDisplay("Next Milestone in past").detail };
      }
      return { violation: false, detail: "Next Milestone is not in the past." };
    }
    case RULES.MILESTONE_DATES_OUT_OF_ORDER: {
      const earlyExempt = earlyLifecycleMilestoneExemption(fields);
      if (earlyExempt) return earlyExempt;
      const node = buildGapNodeFromIssue(issue, level, ctx);
      const eapExcluded = node.eapFlag === "no";
      const now = ctx.todayYmd;
      const result2 = milestoneDatesOutOfOrder(
        normalizeMilestoneOrderInputs({
          co: parseJiraSection(getDescriptionText(fields), L2_HEADINGS.customerZeroDate).text,
          beta: parseJiraSection(getDescriptionText(fields), L2_HEADINGS.betaDate).text,
          eap: jiraGetStringFieldValue(fields, f.eapDate),
          ga: gaDateRaw(fields, f.gaDate),
          eapExcluded,
          now
        }),
        now
      );
      return {
        violation: result2.violation,
        applicable: result2.applicable,
        detail: result2.detail
      };
    }
    case RULES.BLOCKED_WITHOUT_BLOCKERS: {
      const statusName3 = fields.status && fields.status.name || "";
      const blockersText = parseJiraSection(getDescriptionText(fields), L2_HEADINGS.blockers).text;
      if (isBlockedWithoutBlockers(statusName3, blockersText)) {
        return {
          violation: true,
          detail: "Status is Blocked but Blockers section has no items."
        };
      }
      if (!isBlockedStatus(statusName3)) {
        return {
          violation: false,
          applicable: false,
          detail: "Status is not Blocked \u2014 Blockers check not applicable."
        };
      }
      return { violation: false, detail: "Blockers section has content." };
    }
    case RULES.BLOCKED_WITHOUT_RISK_RAG: {
      const statusName3 = fields.status && fields.status.name || "";
      const programStatus = jiraGetStringFieldValue(fields, f.programStatus);
      if (isBlockedWithoutRiskRag(statusName3, programStatus)) {
        return {
          violation: true,
          detail: "Status is Blocked but Program Status is not At Risk or Off Track."
        };
      }
      if (!isBlockedStatus(statusName3)) {
        return {
          violation: false,
          applicable: false,
          detail: "Status is not Blocked \u2014 Program Status risk check not applicable."
        };
      }
      return { violation: false, detail: "Program Status is At Risk or Off Track." };
    }
    case RULES.MALFORMED_NEXT_MILESTONE: {
      if (level === "L1") {
        return {
          violation: false,
          applicable: false,
          detail: "Next Milestone is an L2 field."
        };
      }
      const earlyExempt = earlyLifecycleMilestoneExemption(fields);
      if (earlyExempt) return earlyExempt;
      const raw = jiraGetStringFieldValue(fields, f.nextMilestone);
      if (!raw) {
        return {
          violation: false,
          applicable: false,
          detail: "Next Milestone is empty."
        };
      }
      if (isRedundantStandardNextMilestone(raw)) {
        return {
          violation: false,
          applicable: false,
          detail: "Next Milestone restates a standard date \u2014 format check skipped."
        };
      }
      if (isCanonicalNextMilestoneText(raw)) {
        return {
          violation: false,
          detail: "Next Milestone matches Label: <date>[: notes] or Label: TBD."
        };
      }
      return {
        violation: true,
        detail: "Next Milestone must be Label: YYYY-MM-DD, Label: YYYY-MM-DD: notes, or Label: TBD."
      };
    }
    case RULES.REDUNDANT_STANDARD_NEXT_MILESTONE: {
      if (level === "L1") {
        return {
          violation: false,
          applicable: false,
          detail: "Next Milestone is an L2 field."
        };
      }
      const raw = jiraGetStringFieldValue(fields, f.nextMilestone);
      if (!raw) {
        return {
          violation: false,
          applicable: false,
          detail: "Next Milestone is empty."
        };
      }
      if (isRedundantStandardNextMilestone(raw)) {
        return {
          violation: true,
          detail: gapReasonDisplay("Next Milestone restates a standard date").detail
        };
      }
      return {
        violation: false,
        detail: "Next Milestone is not a restated C0 / EAP / Beta / GA label."
      };
    }
    case RULES.MILESTONE_NOT_CONFIRMED: {
      const reached = reachedMilestones(issue, level, ctx);
      if (!reached.length) {
        return {
          violation: false,
          applicable: false,
          detail: "No milestone day has been reached."
        };
      }
      const pending = reached.filter((m) => !m.confirmed);
      if (!pending.length) {
        return { violation: false, detail: "Every reached milestone is confirmed." };
      }
      return { violation: true, detail: milestoneNotConfirmedDetail(pending) };
    }
    case RULES.ENGINEERING_LEAD_DEPARTED:
      return leadEmployeeNotFoundRuleResult_(issue, level, ctx, opts, "engLead", "Eng Lead");
    case RULES.PRODUCT_LEAD_DEPARTED:
      return leadEmployeeNotFoundRuleResult_(
        issue,
        level,
        ctx,
        opts,
        "productManager",
        "Product Lead"
      );
    case RULES.UX_LEAD_DEPARTED:
      return leadEmployeeNotFoundRuleResult_(issue, level, ctx, opts, "uxLead", "UXD Lead");
    case RULES.PMO_LEAD_DEPARTED:
      return leadEmployeeNotFoundRuleResult_(issue, level, ctx, opts, "pmoLead", "TPM Lead");
    default:
      return { violation: false, detail: "" };
  }
}
function leadEmployeeNotFoundRuleResult_(issue, level, ctx, opts, field, fieldLabel) {
  const employeeIndex = opts && opts.employeeIndex;
  if (!employeeIndex || !isEmployeeIndexReady(employeeIndex)) {
    return { violation: false, applicable: false, detail: "Employee roster unavailable." };
  }
  const node = buildGapNodeFromIssue(issue, level, ctx);
  const notApplicable2 = {
    violation: false,
    applicable: false,
    detail: `${fieldLabel} is empty \u2014 employee check not applicable.`
  };
  if (field === "pmoLead") {
    const pmoNames = pmoLeadEmployeeNotFoundNames(node, employeeIndex);
    if (pmoNames.length) {
      return { violation: true, detail: leadEmployeeNotFoundDetail(fieldLabel, pmoNames) };
    }
    if (!hasPmoLeadForGap(node)) return notApplicable2;
    const detail = node.assignee && node.assignee.name ? `Assignee: ${node.assignee.name}` : `${fieldLabel}: ${node.pmoLead}`;
    return { violation: false, detail };
  }
  const fieldText2 = node[field] || "";
  if (isDescriptionTextFieldGap(fieldText2)) return notApplicable2;
  const names = unmatchedLeadNames(fieldText2, employeeIndex);
  return names.length ? { violation: true, detail: leadEmployeeNotFoundDetail(fieldLabel, names) } : { violation: false, detail: `${fieldLabel}: ${fieldText2}` };
}
function evaluateIssue(issue, level, ctx, opts) {
  const catalog = getRuleCatalog();
  const fields = issue && issue.fields || {};
  const key = issue.key || "";
  const summary = fields.summary || "";
  const assigneeKey = jiraGetAssigneeKey(fields);
  const assigneeName3 = jiraGetAssigneeDisplayName(fields) || "Unassigned";
  const assigneeEmail = jiraGetAssigneeEmail(fields);
  const jiraBaseUrl = opts && opts.jiraBaseUrl || "";
  const url = buildJiraBrowseUrl(jiraBaseUrl, key);
  const pillars = (opts && opts.pillarsByKey && opts.pillarsByKey[key] || []).slice();
  const growth = ticketIsGrowth(issue, level, opts && opts.initiativeByKey);
  const fieldTotals = opts && opts.fieldTotals;
  let applied = 0;
  let appliedProduct = 0;
  let productManagers = null;
  const findings = [];
  for (const rule of catalog) {
    const applies = level === "L1" ? rule.l1 : rule.l2;
    if (!applies) continue;
    const res = evaluateRule(rule.id, issue, level, ctx, opts);
    const violation = res.violation;
    const detail = res.detail;
    const applicable = res.applicable !== false;
    const product = isProductRule(rule.id);
    if (applicable) {
      applied++;
      if (product) appliedProduct++;
    }
    if (violation) {
      if (product && !productManagers) productManagers = ticketProductManagers(issue, level, ctx);
      findings.push({
        issueKey: key,
        url,
        summary,
        level,
        assigneeKey,
        assigneeName: assigneeName3,
        assigneeEmail,
        pillars: pillars.slice(),
        growth,
        ruleId: rule.id,
        ruleLabel: rule.label,
        detail,
        jql: getRuleJql(rule.id, level),
        ...product && productManagers ? { productManagers: productManagers.slice() } : {}
      });
    }
  }
  if (applied && fieldTotals) {
    addToLevel(fieldTotals.all, level, applied);
    if (growth) addToLevel(fieldTotals.growth, level, applied);
  }
  if (appliedProduct && fieldTotals) {
    addToLevel(fieldTotals.productAll, level, appliedProduct);
    if (growth) addToLevel(fieldTotals.productGrowth, level, appliedProduct);
  }
  return findings;
}
function addToLevel(byLevel, level, n) {
  if (byLevel && byLevel[level] != null) byLevel[level] += n;
}

// src/filter.ts
function jiraUserIdentity(user) {
  if (!user || typeof user !== "object") return null;
  const identity = {
    key: String(user.key || "").trim(),
    accountId: String(user.accountId || "").trim(),
    username: String(user.name || "").trim(),
    name: String(user.displayName || "").trim(),
    email: String(user.emailAddress || "").trim()
  };
  if (!identity.key && !identity.accountId && !identity.username && !identity.name && !identity.email) {
    return null;
  }
  return identity;
}
function identityTokens(assignee) {
  const tokens = /* @__PURE__ */ new Set();
  if (!assignee) return tokens;
  const add = (value) => {
    const text = String(value || "").trim().toLowerCase();
    if (text) tokens.add(text);
  };
  add(assignee.key);
  add(assignee.accountId);
  add(assignee.username);
  add(assignee.name);
  add(assignee.email);
  if (assignee.email && String(assignee.email).includes("@")) {
    add(String(assignee.email).split("@")[0]);
  }
  return tokens;
}
function matchesAssignee(assignee, requested) {
  const wanted = String(requested || "").trim().toLowerCase();
  if (!wanted) return false;
  return identityTokens(assignee).has(wanted);
}
function sharesIdentity(assignee, other) {
  const have = identityTokens(assignee);
  if (!have.size) return false;
  for (const token of identityTokens(other)) {
    if (have.has(token)) return true;
  }
  return false;
}
function matchesSelector(assignee, selector) {
  if (selector && selector.me) return sharesIdentity(assignee, selector.me);
  return matchesAssignee(assignee, selector && selector.value);
}
function matchesPillar(pillars, wanted) {
  if (!wanted) return true;
  const names = pillars || [];
  if (wanted === "none") return names.length === 0;
  const pillar = findPillar(DEFAULT_PILLARS, wanted);
  return Boolean(pillar && names.includes(pillar.name));
}
function findingPillars(finding, pillarsByKey2 = {}) {
  if (Array.isArray(finding.pillars)) return finding.pillars;
  return pillarsByKey2[finding.issueKey] || [];
}
function filterFindings(findings, selector, {
  assigneeByKey = {},
  pillarsByKey: pillarsByKey2 = {},
  facets = {}
} = {}) {
  const mode = selector.mode;
  let selected;
  if (mode === "all") {
    selected = [...findings];
  } else if (mode === "key") {
    const wanted = selector.value.toUpperCase();
    selected = findings.filter((finding) => finding.issueKey.toUpperCase() === wanted);
  } else {
    selected = findings.filter(
      (finding) => matchesSelector(assigneeByKey[finding.issueKey], selector)
    );
  }
  return selected.filter((finding) => {
    if (facets.level && finding.level !== facets.level) return false;
    if (facets.rule && finding.ruleId !== facets.rule) return false;
    if (facets.group && getRuleGroup(finding.ruleId) !== facets.group) return false;
    if (facets.pillar && !matchesPillar(findingPillars(finding, pillarsByKey2), facets.pillar)) {
      return false;
    }
    return true;
  });
}

// src/epics.ts
var EPICS_SCHEMA_VERSION = 1;
var DEFAULT_EPIC_LINK_FIELD = "customfield_13721";
var EPIC_LINK_FIELD_PATTERN = /^customfield_\d+$/;
var EPIC_FIELDS = [
  "summary",
  "labels",
  "resolution",
  "resolutiondate",
  "status",
  "created",
  "assignee",
  "issuetype"
];
var GROUP_NAMES = {
  g1: "initiative",
  g2: "unclassified",
  g3: "ktlo",
  g4: "capability"
};
var GROUP_ORDER = ["unclassified", "capability", "ktlo", "initiative"];
var PROJECT_PATTERN = /^[A-Z][A-Z0-9_]*$/;
var KEY_PATTERN2 = /^[A-Z][A-Z0-9_]*-\d+$/;
function parseEpicsTarget(arg) {
  const value = String(arg).trim().toUpperCase();
  if (KEY_PATTERN2.test(value)) return { ok: true, target: { kind: "key", value } };
  if (PROJECT_PATTERN.test(value)) return { ok: true, target: { kind: "project", value } };
  return {
    ok: false,
    message: `${arg} is not a project key (ABC) or an epic key (ABC-123).`
  };
}
async function buildParentGraph(client, seedKeys) {
  const walk = createParentWalk(seedKeys);
  for (let lookups = walk.nextRound(); lookups; lookups = walk.nextRound()) {
    for (const lookup of lookups) {
      try {
        const found = await client.searchAll({
          jql: lookup.jql,
          fields: lookup.fields,
          maxIssues: lookup.keys.length,
          pageSize: PAGE_SIZES.PARENT_LINKS
        });
        walk.readIssues(found.issues);
      } catch (err) {
        if (!isQueryError(err)) throw err;
        walk.failLookup(lookup.keys);
      }
    }
  }
  return walk.finish();
}
function isQueryError(err) {
  return err instanceof JiraError && err.code === "HTTP_ERROR";
}
function isMissingKeyError(err) {
  return err instanceof JiraError && isQueryError(err) && /does not exist/i.test(err.message);
}
function exclusionOf(record, issue, startOfYear, activeKeys) {
  if (isExcludedEpic(record.resName, record.statusName)) {
    return { reason: "excluded_status", value: record.resName || record.statusName };
  }
  const resolvedOn = String(issue.fields?.["resolutiondate"] ?? "");
  const done = issue.fields?.status?.statusCategory?.key === "done";
  if (done && resolvedOn && new Date(resolvedOn) < startOfYear) {
    return { reason: "resolved_before_year", value: resolvedOn.slice(0, 10) };
  }
  if (!isEpicIncluded(record, startOfYear, activeKeys.has(record.key))) {
    return { reason: "inactive_this_year", value: "" };
  }
  return null;
}
function needsActivity(record, startOfYear) {
  if (isExcludedEpic(record.resName, record.statusName)) return false;
  return !(record.created && record.created >= startOfYear && !record.resName);
}
async function searchNamedKeys(client, keys) {
  const search = (chunk2) => client.searchAll({
    jql: buildIssueKeyInJql(chunk2),
    fields: EPIC_FIELDS,
    maxIssues: chunk2.length
  });
  try {
    return (await search(keys)).issues;
  } catch (err) {
    if (!isMissingKeyError(err)) throw err;
    if (keys.length === 1) return [];
  }
  const issues = [];
  for (const key of keys) {
    try {
      issues.push(...(await search([key])).issues);
    } catch (err) {
      if (!isMissingKeyError(err)) throw err;
    }
  }
  return issues;
}
async function fetchEpics(client, targets, { startDate, epicLinkField }) {
  const warnings = [];
  const byKey2 = /* @__PURE__ */ new Map();
  const maxPerProject = PAGE_SIZES.EPIC_SEARCH * MAX_PAGES;
  for (const target of targets.filter((t) => t.kind === "project")) {
    const found = await client.searchAll({
      jql: buildEpicSearchJql({ projectKey: target.value, startDate }),
      fields: EPIC_FIELDS,
      maxIssues: maxPerProject,
      pageSize: PAGE_SIZES.EPIC_SEARCH
    });
    if (found.capped) {
      warnings.push(
        `${target.value} has more than ${maxPerProject} epics in scope; only the first ${maxPerProject} were read.`
      );
    }
    for (const issue of found.issues) byKey2.set(String(issue.key).toUpperCase(), issue);
  }
  const namedKeys = targets.filter((t) => t.kind === "key").map((t) => t.value);
  const notFound = [];
  if (namedKeys.length) {
    const returned = /* @__PURE__ */ new Map();
    for (const chunk2 of chunkKeys(namedKeys, PARENT_LINK_CHUNK_SIZE)) {
      for (const issue of await searchNamedKeys(client, chunk2)) {
        returned.set(String(issue.key).toUpperCase(), issue);
      }
    }
    for (const key of namedKeys) {
      const issue = returned.get(key);
      if (!issue) {
        notFound.push(key);
        continue;
      }
      const type = String(issue.fields?.issuetype?.name || "");
      if (type.toLowerCase() !== "epic") {
        warnings.push(`${key} is a ${type || "non-epic"}, not an Epic, so it is not classified.`);
        continue;
      }
      byKey2.set(key, issue);
    }
  }
  const startOfYear = /* @__PURE__ */ new Date(`${startDate}T00:00:00Z`);
  const candidates = [...byKey2.values()].map(parseEpicIssue).filter((record) => !!record && needsActivity(record, startOfYear)).map((record) => record.key);
  const activeKeys = /* @__PURE__ */ new Set();
  let children = 0;
  let withField = 0;
  let cappedChunks = 0;
  for (const chunk2 of chunkKeys(candidates, PARENT_LINK_CHUNK_SIZE)) {
    const found = await client.searchAll({
      jql: buildCompletedChildJql({
        startDate,
        epicKeyInClause: chunk2.map((key) => `"${escapeJqlLiteral(key)}"`).join(",")
      }),
      fields: [epicLinkField],
      maxIssues: PAGE_SIZES.CHILD_SWEEP * MAX_PAGES,
      pageSize: PAGE_SIZES.CHILD_SWEEP
    });
    if (found.capped) cappedChunks++;
    for (const child of found.issues) {
      children++;
      const fields = child.fields ?? {};
      if (Object.hasOwn(fields, epicLinkField)) withField++;
      const epicKey = extractEpicKeyFromChildFields(fields, epicLinkField);
      if (epicKey) activeKeys.add(epicKey);
    }
  }
  if (cappedChunks > 0) {
    warnings.push(
      `The completed-child search stopped at ${PAGE_SIZES.CHILD_SWEEP * MAX_PAGES} tickets for ${cappedChunks} group(s) of epics, so some epics may show as inactive_this_year when they are active.`
    );
  }
  if (children > 0 && withField === 0) {
    warnings.push(
      `Jira returned no ${epicLinkField} on completed child tickets, so no epic counted as active through its children. Set JIRA_EPIC_LINK_FIELD to this site's "Epic Link" field id.`
    );
  }
  return { issues: [...byKey2.values()], activeKeys, notFound, warnings };
}
function walkSeeds(fetched, startDate) {
  const startOfYear = /* @__PURE__ */ new Date(`${startDate}T00:00:00Z`);
  const seeds = [];
  for (const issue of fetched.issues) {
    const record = parseEpicIssue(issue);
    if (record && !exclusionOf(record, issue, startOfYear, fetched.activeKeys)) {
      seeds.push(record.key);
    }
  }
  return seeds;
}
function browseUrl(baseUrl, key) {
  return `${baseUrl.replace(/\/+$/, "")}/browse/${key}`;
}
function classifyEpics({
  fetched,
  graph,
  startDate,
  config,
  includeExcluded,
  namedKeys
}) {
  const startOfYear = /* @__PURE__ */ new Date(`${startDate}T00:00:00Z`);
  const memo = {};
  const ktloMemo = {};
  const rows = [];
  for (const issue of fetched.issues) {
    const record = parseEpicIssue(issue);
    if (!record) continue;
    const fields = issue.fields ?? {};
    const exclusion = exclusionOf(record, issue, startOfYear, fetched.activeKeys);
    const base = {
      key: record.key,
      project: record.key.split("-")[0] ?? "",
      summary: record.summary,
      status: record.status,
      assignee: jiraUserIdentity(fields.assignee),
      browseUrl: browseUrl(config.baseUrl, record.key),
      initiativeLabel: record.initiativeLabel
    };
    if (exclusion) {
      if (!includeExcluded && !namedKeys.has(record.key)) continue;
      rows.push({
        ...base,
        included: false,
        exclusion,
        group: null,
        gapFinderGroup: null,
        incorrectlyMapped: false,
        initiativeKey: null,
        capabilityKey: null,
        ktloViaKey: null,
        dualLinked: false,
        chain: [],
        reason: null,
        explanation: null
      });
      continue;
    }
    const resolved = resolveEpic(
      record.key,
      graph.parentLinks,
      graph.nodeType,
      memo,
      INITIATIVE_PROJECT,
      INITIATIVE_TYPE,
      KTLO_INITIATIVE_KEY
    );
    const ktlo = resolvesToKtloInitiative(
      record.key,
      graph.parentLinks,
      KTLO_INITIATIVE_KEY,
      ktloMemo
    );
    const verdict = classifyEpicRecord({
      resolved,
      epicKey: record.key,
      ktlo,
      initiativeLabel: record.initiativeLabel
    });
    const group = GROUP_NAMES[verdict.group];
    const unclassified = verdict.group === "g2" ? unclassifiedReason(
      record.key,
      graph,
      verdict.dualLinked ? {
        initiativeKey: resolved.initiativeKey || "",
        ktloViaKey: verdict.ktloViaKey || ""
      } : null
    ) : null;
    const chain = resolved.found ? initiativeChain(record.key, graph, memo) : ktlo.linked ? ktloChain(record.key, graph, ktloMemo) : [];
    rows.push({
      ...base,
      included: true,
      exclusion: null,
      group,
      gapFinderGroup: verdict.group,
      incorrectlyMapped: verdict.group === "g2" || verdict.group === "g4",
      initiativeKey: resolved.initiativeKey || null,
      capabilityKey: resolved.capabilityKey || null,
      ktloViaKey: verdict.ktloViaKey,
      dualLinked: verdict.dualLinked,
      chain,
      reason: unclassified?.reason ?? null,
      explanation: unclassified?.text ?? null
    });
  }
  const rank = (row) => row.group ? GROUP_ORDER.indexOf(row.group) : GROUP_ORDER.length;
  return rows.sort((a, b) => rank(a) - rank(b) || a.key.localeCompare(b.key));
}
function buildEpicsReport({
  rows,
  targets,
  includeExcluded,
  notFound,
  warnings,
  config,
  now,
  startDate,
  cache = null
}) {
  const included = rows.filter((row) => row.included);
  const byGroup = {
    initiative: 0,
    capability: 0,
    ktlo: 0,
    unclassified: 0
  };
  for (const row of included) if (row.group) byGroup[row.group]++;
  const incorrectlyMapped = byGroup.unclassified + byGroup.capability;
  return {
    schemaVersion: EPICS_SCHEMA_VERSION,
    generatedAt: now.toISOString(),
    source: {
      tool: "initiative-cli",
      command: "epics",
      jiraBaseUrl: config.baseUrl,
      startDate,
      ktloInitiativeKey: KTLO_INITIATIVE_KEY,
      cache: cache || { hit: false, fetchedAt: now.toISOString() }
    },
    query: {
      projects: targets.filter((t) => t.kind === "project").map((t) => t.value),
      keys: targets.filter((t) => t.kind === "key").map((t) => t.value),
      includeExcluded
    },
    counts: {
      total: included.length,
      byGroup,
      incorrectlyMapped,
      incorrectlyMappedPct: percentOfTotal(incorrectlyMapped, included.length),
      goalPct: INCORRECTLY_MAPPED_GOAL_PCT,
      excluded: rows.length - included.length
    },
    notFound,
    warnings,
    epics: rows
  };
}
function hasEpicGaps(report) {
  return report.counts.incorrectlyMapped > 0 || report.notFound.length > 0;
}
function scanStartDate(now) {
  return `${now.getFullYear()}-01-01`;
}

// src/args.ts
var COMMANDS = /* @__PURE__ */ new Set(["hygiene", "tickets", "gaps", "l1-suggest", "cone", "epics"]);
var COMMAND_LIST = "hygiene, tickets, gaps, l1-suggest, cone, epics";
var VALUE_FLAGS = /* @__PURE__ */ new Set([
  "--assignee",
  "--key",
  "--base-url",
  "--input",
  "--add-issues",
  "--add-children",
  "--add-parent-children",
  "--group",
  "--rule",
  "--level",
  "--pillar"
]);
var FACET_FLAGS = /* @__PURE__ */ new Map([
  ["--group", "group"],
  ["--rule", "rule"],
  ["--level", "level"],
  ["--pillar", "pillar"]
]);
var FACET_NAMES = ["group", "rule", "level", "pillar"];
function beforeTerminator(argv) {
  const terminator = argv.indexOf("--");
  return terminator === -1 ? argv : argv.slice(0, terminator);
}
function findCommand(argv) {
  const args = beforeTerminator(argv);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    if (arg.charAt(0) === "-") {
      if (VALUE_FLAGS.has(arg)) i++;
    } else if (COMMANDS.has(arg)) {
      return arg;
    }
  }
  return "";
}
function hasJsonFlag(argv) {
  return beforeTerminator(argv).includes("--json");
}
function usageError(message) {
  return { ok: false, message };
}
function emptyOptions() {
  return {
    command: "",
    selector: { mode: "all", value: "" },
    format: "auto",
    baseUrlOverride: "",
    group: "",
    rule: "",
    level: "",
    pillar: "",
    all: false,
    coneTargets: [],
    coneInput: "",
    coneAdd: null,
    epicsTargets: [],
    includeExcluded: false,
    fresh: false,
    help: false,
    version: false
  };
}
function parseArgs(argv) {
  const args = argv;
  const options = emptyOptions();
  const flagArgs = beforeTerminator(args);
  if (flagArgs.includes("--help") || flagArgs.includes("-h")) {
    options.help = true;
    options.command = findCommand(flagArgs);
    return { ok: true, options };
  }
  if (flagArgs.includes("--version")) {
    options.version = true;
    return { ok: true, options };
  }
  const positionals = [];
  let selector = null;
  let flagsEnded = false;
  const tokens = args.values();
  for (const arg of tokens) {
    if (!flagsEnded && arg === "--") {
      flagsEnded = true;
      continue;
    }
    if (flagsEnded || arg.charAt(0) !== "-") {
      positionals.push(arg);
      continue;
    }
    const eq = arg.indexOf("=");
    const name = eq === -1 ? arg : arg.slice(0, eq);
    if (VALUE_FLAGS.has(name)) {
      let value;
      if (eq === -1) {
        value = tokens.next().value;
      } else {
        value = arg.slice(eq + 1);
      }
      if (value === void 0 || value === "" || String(value).charAt(0) === "-") {
        return usageError(`${name} needs a value.`);
      }
      if (name === "--base-url") {
        options.baseUrlOverride = value;
        continue;
      }
      if (name === "--add-issues" || name === "--add-children" || name === "--add-parent-children") {
        if (options.coneAdd) return usageError("Give one --add-* option per run.");
        options.coneAdd = {
          kind: name === "--add-issues" ? "issues" : name === "--add-children" ? "children" : "parentChildren",
          path: value
        };
        continue;
      }
      if (name === "--input") {
        options.coneInput = value;
        continue;
      }
      const facet = FACET_FLAGS.get(name);
      if (facet) {
        options[facet] = value;
        continue;
      }
      const mode = name === "--assignee" ? "assignee" : "key";
      if (selector) return usageError(selectorConflict(selector.mode, mode));
      selector = { mode, value };
      continue;
    }
    if (name === "--all") {
      if (eq !== -1) return usageError("--all does not take a value.");
      options.all = true;
      continue;
    }
    if (name === "--fresh") {
      if (eq !== -1) return usageError("--fresh does not take a value.");
      options.fresh = true;
      continue;
    }
    if (name === "--include-excluded") {
      if (eq !== -1) return usageError("--include-excluded does not take a value.");
      options.includeExcluded = true;
      continue;
    }
    if (name === "--json" || name === "--table") {
      if (eq !== -1) return usageError(`${name} does not take a value.`);
      options.format = name === "--json" ? "json" : "table";
      continue;
    }
    return usageError(`Unknown option: ${arg}`);
  }
  const [command, ...rest] = positionals;
  if (!command) {
    return usageError(`Missing command. Commands: ${COMMAND_LIST}`);
  }
  if (!COMMANDS.has(command)) {
    return usageError(`Unknown command: ${command}. Commands: ${COMMAND_LIST}`);
  }
  options.command = command;
  if (options.coneInput && command !== "cone") return usageError("--input applies to cone only.");
  if (options.coneAdd && command !== "cone") return usageError("--add-* applies to cone only.");
  if (options.coneAdd && !options.coneInput)
    return usageError("--add-* needs --input FILE, the file to add to.");
  if (command === "l1-suggest") return l1SuggestOptions(options, selector, rest);
  if (command === "cone") return coneOptions(options, selector, rest);
  if (command === "epics") return epicsOptions(options, selector, rest);
  if (options.all) return usageError("--all applies to l1-suggest only.");
  if (options.includeExcluded) return usageError("--include-excluded applies to epics only.");
  if (options.group) {
    const group = options.group.toLowerCase();
    if (group !== "gap" && group !== "rule") {
      return usageError("--group needs a value of gap|rule.");
    }
    options.group = group;
  }
  if (options.level) {
    const level = options.level.toUpperCase();
    if (level !== "L1" && level !== "L2") {
      return usageError("--level needs a value of L1|L2.");
    }
    options.level = level;
  }
  if (options.pillar) {
    const pillar = resolvePillar(options.pillar);
    if (!pillar) {
      const ids = [...DEFAULT_PILLARS.map((p) => p.id), "none"].join(", ");
      return usageError(`Unknown --pillar: ${options.pillar}. Use a pillar id or name: ${ids}.`);
    }
    options.pillar = pillar;
  }
  if (command === "gaps" && (options.group || options.rule)) {
    return usageError(
      "--group and --rule apply to hygiene and tickets, not gaps. Use --level to narrow gaps."
    );
  }
  for (const positional of rest) {
    if (positional !== "mine") {
      return usageError(`Unknown argument: ${positional}`);
    }
    if (selector) return usageError(selectorConflict(selector.mode, "mine"));
    selector = { mode: "mine", value: "" };
  }
  if (selector) options.selector = selector;
  return { ok: true, options };
}
function resolvePillar(value) {
  if (String(value).trim().toLowerCase() === "none") return "none";
  const pillar = findPillar(DEFAULT_PILLARS, value);
  return pillar ? pillar.id : "";
}
function l1SuggestOptions(options, selector, rest) {
  if (rest.length) {
    return usageError(`l1-suggest does not take ${rest[0]}. Use --all or --key <ISSUE-KEY>.`);
  }
  if (selector && selector.mode !== "key") {
    return usageError("l1-suggest does not take --assignee. Use --all or --key <ISSUE-KEY>.");
  }
  const facet = FACET_NAMES.find((name) => options[name]);
  if (facet) return usageError(`l1-suggest does not take --${facet}.`);
  if (options.includeExcluded) return usageError("--include-excluded applies to epics only.");
  if (options.format === "table") return usageError("l1-suggest prints JSON only.");
  if (options.all && selector) return usageError("--all and --key are mutually exclusive.");
  if (!options.all && !selector) {
    return usageError("l1-suggest needs --all, or --key <ISSUE-KEY> for one Initiative.");
  }
  options.format = "json";
  if (selector) options.selector = selector;
  return { ok: true, options };
}
function coneOptions(options, selector, rest) {
  if (selector) {
    return usageError(
      `cone does not take --${selector.mode}. Name tickets as KEY or KEY:YYYY-MM-DD.`
    );
  }
  const facet = FACET_NAMES.find((name) => options[name]);
  if (facet) return usageError(`cone does not take --${facet}.`);
  if (options.all) return usageError("--all applies to l1-suggest only.");
  if (options.includeExcluded) return usageError("--include-excluded applies to epics only.");
  if (!rest.length && !(options.coneAdd && options.coneAdd.kind === "issues")) {
    return usageError("cone needs at least one ticket, as KEY or KEY:YYYY-MM-DD.");
  }
  for (const arg of rest) {
    const parsed = parseConeTarget(arg);
    if (parsed.ok === false) return usageError(parsed.message);
    options.coneTargets.push(parsed.target);
  }
  return { ok: true, options };
}
function epicsOptions(options, selector, rest) {
  if (selector) {
    return usageError(
      `epics does not take --${selector.mode}. Name projects (ABC) or epics (ABC-123).`
    );
  }
  const facet = FACET_NAMES.find((name) => options[name]);
  if (facet) return usageError(`epics does not take --${facet}.`);
  if (options.all) return usageError("--all applies to l1-suggest only.");
  if (!rest.length)
    return usageError("epics needs at least one project key (ABC) or epic key (ABC-123).");
  const seen = /* @__PURE__ */ new Set();
  for (const arg of rest) {
    const parsed = parseEpicsTarget(arg);
    if (parsed.ok === false) return usageError(parsed.message);
    if (seen.has(parsed.target.value)) continue;
    seen.add(parsed.target.value);
    options.epicsTargets.push(parsed.target);
  }
  return { ok: true, options };
}
function selectorConflict(first, second) {
  const label = (mode) => mode === "mine" ? "mine" : `--${mode}`;
  return `${label(first)} and ${label(second)} are mutually exclusive \u2014 pick one selector.`;
}

// src/cone-input.ts
var SHAPE = '{ "fetchedAt": "<ISO time>", "tickets": { "ABC-1": { "issue": {...}, "children": [...] } } }';
function invalid(message) {
  return { ok: false, code: "invalid_input", message };
}
function parseConeInput(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return invalid("The --input file is not valid JSON.");
  }
  const record = data && typeof data === "object" ? data : null;
  const tickets = record && record["tickets"];
  if (!tickets || typeof tickets !== "object" || Array.isArray(tickets)) {
    return invalid(`The --input file must be ${SHAPE}.`);
  }
  const fetchedAt = record && record["fetchedAt"];
  const fetchedAtMs = typeof fetchedAt === "string" ? Date.parse(fetchedAt) : NaN;
  if (Number.isNaN(fetchedAtMs)) {
    return invalid(
      `The --input file needs "fetchedAt", the time the issues were read from Jira (ISO 8601): ${SHAPE}.`
    );
  }
  const isObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
  for (const [key, entry] of Object.entries(tickets)) {
    const ticket = entry;
    if (!isObject(ticket)) {
      return invalid(`--input ticket ${key} must be an object.`);
    }
    const { issue, children, parentChildren } = ticket;
    if (issue !== void 0 && issue !== null && !isObject(issue)) {
      return invalid(`--input ticket ${key}: "issue" must be an issue object or null.`);
    }
    for (const list of [children, parentChildren]) {
      if (list !== void 0 && (!Array.isArray(list) || !list.every(isObject))) {
        return invalid(
          `--input ticket ${key}: "children" and "parentChildren" must be arrays of issue objects.`
        );
      }
    }
  }
  const input = { fetchedAt: String(fetchedAt), tickets };
  return { ok: true, input, fetchedAtMs, baseUrl: baseUrlOf(input) };
}
function baseUrlOf(input) {
  for (const entry of Object.values(input.tickets)) {
    const issues = [entry.issue, ...entry.children ?? [], ...entry.parentChildren ?? []];
    for (const issue of issues) {
      const self = issue && issue.self;
      const match = typeof self === "string" ? /^(https?:\/\/[^/]+(?:\/[^/]+)*?)\/rest\/api\//.exec(self) : null;
      if (match) return match[1];
    }
  }
  return "";
}
var FUTURE_SLACK_MS = 5 * 60 * 1e3;
function staleInputProblem(fetchedAtMs, nowMs, windowMs) {
  if (windowMs <= 0) return "";
  const ageMs = nowMs - fetchedAtMs;
  if (ageMs < -FUTURE_SLACK_MS) {
    return `The --input "fetchedAt" (${new Date(fetchedAtMs).toISOString()}) is in the future. Set it to the time the issues were read from Jira.`;
  }
  if (ageMs <= windowMs) return "";
  const minutes = (ms) => String(Math.round(ms / 6e4 * 10) / 10);
  return `The --input data was read from Jira ${minutes(ageMs)} min ago, past the ${minutes(windowMs)} min window. Read the issues again into a new file (delete this one first, since adding keeps the oldest time), and rerun.`;
}
function createInputTreeSource(input, needs) {
  const byKey2 = new Map(
    Object.entries(input.tickets).map(([key, entry]) => [key.toUpperCase(), entry])
  );
  const need = (key, kind) => {
    if (!needs.some((n) => n.key === key && n.kind === kind)) needs.push({ key, kind });
  };
  return {
    async getIssue(key) {
      const entry = byKey2.get(key.toUpperCase());
      if (!entry || entry.issue === void 0) need(key, "issue");
      return entry && entry.issue || void 0;
    },
    async query(_jql, _max, kind) {
      const entry = byKey2.get(kind.key.toUpperCase());
      if (kind.type === "epic-children") {
        if (!entry || entry.children === void 0) need(kind.key, "epicChildren");
        return {
          issues: entry && entry.children || [],
          capped: !!(entry && entry.childrenCapped)
        };
      }
      if (kind.type === "parent-children") {
        if (!entry || entry.parentChildren === void 0) need(kind.key, "parentChildren");
        return {
          issues: entry && entry.parentChildren || [],
          capped: !!(entry && entry.parentChildrenCapped),
          missing: !entry || entry.parentChildren === void 0
        };
      }
      return { issues: [], capped: false };
    }
  };
}

// src/errors.ts
function usageFailure(command, message) {
  const { usage, example, help } = guideFor(command);
  return { code: "usage", message, usage, example, help };
}
function renderFailure(failure, json) {
  if (json) {
    const error = { code: failure.code, message: failure.message };
    if (failure.usage) error["usage"] = failure.usage;
    if (failure.example) error["example"] = failure.example;
    if (failure.help) error["help"] = failure.help;
    return `${JSON.stringify({ error })}
`;
  }
  const lines = [failure.message];
  if (failure.usage) lines.push(`  Usage: ${failure.usage}`);
  if (failure.example) lines.push(`  Example: ${failure.example}`);
  if (failure.help) lines.push(`  Help: ${failure.help}`);
  return `${lines.join("\n")}
`;
}

// ../initiative-jira-hygiene/src/opportunities.ts
var LAUNCH_WINDOW_DAYS = 60;
var APPROX_DATE_DAYS = 30;
var CAPABILITY_GROUP_MIN_SIBLINGS = 4;
var LAUNCH_FIELDS = [
  L2_HEADINGS.announcementDate,
  L2_HEADINGS.pmmLead,
  L2_HEADINGS.cpxLead
];
var ELEVATED_RISKS_HEADING = L2_HEADINGS.elevatedRisks;
var JIRA_KEY_RE = /\b[A-Z][A-Z0-9]{1,9}-\d+\b/g;
var BROWSE_KEY_RE = /\/browse\/([A-Z][A-Z0-9]{1,9}-\d+)\b/gi;
var NON_TICKET_PREFIX_RE = /^(?:Q[1-4]|H[12]|FY\d*|CY\d*|UTF|SOC|COVID|ISO|IEC|SHA|AES|RSA|RFC|CVE|PCI|GPT|TLS|SSL|HTTP|IPV|MP|WCAG|NIST|SOX)$/;
var SOLUTION_LABEL_PREFIX = "solution-";
var PILLAR_LABELS = DEFAULT_PILLARS.reduce((all, p) => all.concat(p.labels), []);
var OPPORTUNITY_GROUPS = [
  { key: "product", title: "Product links" },
  { key: "launch", title: "Launch" },
  { key: "planning", title: "Planning & delivery" }
];
var CATALOG = [
  {
    id: OPPORTUNITIES.PRODUCT_BRIEF_LINK,
    label: "Add a Product Brief link",
    group: "product",
    l1: false,
    l2: true,
    feature: "Turns on the Product pill and the Product Links section in the dashboard drawer.",
    howTo: "h2. Product Brief\n[Product brief|https://docs.google.com/...]"
  },
  {
    id: OPPORTUNITIES.PROTOTYPE_LINK,
    label: "Add a Prototype link",
    group: "product",
    l1: false,
    l2: true,
    feature: "Lists the prototype under Product Links, so reviewers can click through.",
    howTo: "h2. Prototypes\n[Figma prototype|https://www.figma.com/...]"
  },
  {
    id: OPPORTUNITIES.DEMO_LINK,
    label: "Add a Demo link",
    group: "product",
    l1: true,
    l2: true,
    feature: "Lists the demo under Product Links, so reviewers can watch it.",
    howTo: "Capability: h2. Demos\n[Demo \u2014 EAP|https://...]\nInitiative: h2. Vision Demo\n[Vision demo|https://...]"
  },
  {
    id: OPPORTUNITIES.ADDITIONAL_LINKS,
    label: "Add Additional Links",
    group: "product",
    l1: true,
    l2: true,
    feature: "Lists the product brief, prototypes, and other references under Product Links in the dashboard drawer.",
    howTo: "h2. Additional Links\n[Product brief|https://docs.google.com/...]"
  },
  {
    id: OPPORTUNITIES.LAUNCH_METADATA,
    label: "Complete the Launch details",
    group: "launch",
    l1: false,
    l2: true,
    feature: "Launch (yes/no) Yes, followed by the launch name, adds the rocket icon, the name, and the Launch section for Marketing and CPX; No says it was considered.",
    howTo: "h2. Launch\n\nh3. Launch (yes/no)\nYes, Amplify 2026\n\nh3. Announcement Date\n2026-10-15\n\nh3. PMM Lead\nJane Smith\n\nh3. CPX Lead\nJohn Doe\n\nh3. Launch Details\n[Launch wiki|https://...]\n\n(Not launching? Launch (yes/no) No is enough.)"
  },
  {
    id: OPPORTUNITIES.EXACT_LAUNCH_DATE,
    label: "Pin an exact launch date",
    group: "launch",
    l1: false,
    l2: true,
    feature: "An exact day draws a marker on the Timeline and in Launches & Releases instead of a quarter band or \u2248 estimate.",
    howTo: "Set the EAP or GA date field to a calendar day, for example 2026-11-18."
  },
  {
    id: OPPORTUNITIES.DRIVING_SOLUTION,
    label: "Tag the Solutions it drives toward",
    group: "planning",
    l1: false,
    l2: true,
    feature: "Adds the Solutions pill, the row-2 Solutions filter, and the roll-up on the parent Initiative.",
    howTo: "In the Initiative Dashboard, open the Details drawer and pick Solutions (or Platform)."
  },
  {
    id: OPPORTUNITIES.DEPENDENCIES_LINKED,
    label: "Link what it depends on",
    group: "planning",
    l1: false,
    l2: true,
    feature: "Shows the ticket under Dependencies and in Pillar Cross-Pillar Dependencies.",
    howTo: 'In Jira: Link \u2192 "depends upon" \u2192 the ticket named in Blockers or Elevated Risks.'
  },
  {
    id: OPPORTUNITIES.CAPABILITY_GROUP,
    label: "Group related Capabilities",
    group: "planning",
    l1: true,
    l2: true,
    feature: 'Capabilities that share a group sit together in one color, with an "Also in" list in the drawer.',
    howTo: "On each related Capability (L2), not the Initiative:\nh2. Capability Group\nAgentic Filings"
  },
  {
    id: OPPORTUNITIES.DELIVERY_EPICS,
    label: "Link the delivery Epics",
    group: "planning",
    l1: false,
    l2: true,
    feature: "Feeds Pillar % Complete and the team shown in the drawer, which comes from the delivery Epic\u2019s project.",
    howTo: 'In Jira: Link \u2192 "is made up of" \u2192 each team delivery Epic.'
  },
  {
    id: OPPORTUNITIES.NEXT_CHECKPOINT,
    label: "Date the next checkpoint",
    group: "planning",
    l1: false,
    l2: true,
    feature: "A dated Next Milestone adds the Timeline star and the highlighted next date.",
    howTo: "Next Milestone field: Design review: 11-20"
  },
  {
    id: OPPORTUNITIES.ELEVATED_RISKS,
    label: "Document the elevated risks",
    group: "planning",
    l1: true,
    l2: true,
    feature: "Counts in the Escalated Risks KPI and Review Now, with the risk button on the row.",
    howTo: "h2. Elevated Risks & Issues\n* Vendor API slips past EAP \u2014 mitigation: ..."
  },
  {
    id: OPPORTUNITIES.PILLAR_LABEL,
    label: "Add a pillar label",
    group: "planning",
    l1: true,
    l2: false,
    feature: "Places the Initiative under its pillar in every view, including the Pillar lens.",
    howTo: `Add one Jira label: ${PILLAR_LABELS.join(", ")}.`
  }
];
function getOpportunityCatalog() {
  return CATALOG.map((entry) => ({
    id: entry.id,
    label: entry.label,
    group: entry.group,
    levels: [entry.l1 && "L1", entry.l2 && "L2"].filter(Boolean).join("/"),
    feature: entry.feature,
    howTo: entry.howTo
  }));
}
function notApplicable(detail) {
  return { applicable: false, opportunity: false, detail: detail || "" };
}
function result(opportunity, detail) {
  return { applicable: true, opportunity: !!opportunity, detail: opportunity ? detail : "" };
}
function statusName(fields) {
  return fields.status && fields.status.name || "";
}
function isPlanning(fields) {
  return isEarlyLifecycleEpicStatus(statusName(fields));
}
function dateDayNum(raw, ctx) {
  const d = parseMilestoneDate(raw, ctx.todayYmd);
  return d ? dayNumFromDate(d) : null;
}
function eapRaw(fields, ctx) {
  if (eapFlagValue(fields, ctx.todayYmd) === "no") return "";
  return jiraGetStringFieldValue(fields, ctx.fieldIds.eapDate) || parseJiraSection(getDescriptionText(fields), L2_HEADINGS.eapDate).text;
}
function gaRaw(fields, ctx) {
  return jiraGetStringFieldValue(fields, ctx.fieldIds.gaDate) || parseJiraSection(getDescriptionText(fields), L2_HEADINGS.gaDate).text;
}
function upcomingLaunchDates(fields, ctx) {
  const out = [];
  const candidates = [
    { label: "EAP", raw: eapRaw(fields, ctx) },
    { label: "GA", raw: gaRaw(fields, ctx) }
  ];
  for (const candidate of candidates) {
    const dayNum = dateDayNum(candidate.raw, ctx);
    if (dayNum == null) continue;
    const days = dayNum - ctx.todayDayNum;
    if (days >= 0 && days <= LAUNCH_WINDOW_DAYS) out.push({ ...candidate, dayNum });
  }
  return out;
}
function isoFromDayNum(dayNum) {
  return new Date(dayNum * 864e5).toISOString().slice(0, 10);
}
function isImpreciseDate(raw, dayNum, ctx) {
  if (quarterEndIso(String(raw || "").trim(), ctx.todayYmd)) return true;
  return isMonthEndIsoDate(isoFromDayNum(dayNum)) && dayNum - ctx.todayDayNum > APPROX_DATE_DAYS;
}
function launchFlag(desc) {
  const flag = normalizeYesNo(readLaunchFlagText(desc));
  return flag === "yes" || flag === "no" ? flag : "";
}
function dependsUponKeys(fields) {
  const keys = /* @__PURE__ */ new Set();
  const links = fields.issuelinks || [];
  for (const link of links) {
    if (link.outwardIssue && isDependsUponPhrase(linkPhrase(link, "outward"))) {
      keys.add(String(link.outwardIssue.key || "").toUpperCase());
    }
    if (link.inwardIssue && isDependsUponPhrase(linkPhrase(link, "inward"))) {
      keys.add(String(link.inwardIssue.key || "").toUpperCase());
    }
  }
  return keys;
}
function projectOf(key) {
  return String(key || "").toUpperCase().replace(/-\d+$/, "");
}
function keysMentioned(desc, heading, ownKey, knownProjects) {
  const { raw, found } = findSectionRaw(desc, heading);
  if (!found) return [];
  const text = String(raw);
  const out = [];
  const add = (key) => {
    if (key !== ownKey && out.indexOf(key) < 0) out.push(key);
  };
  let m;
  BROWSE_KEY_RE.lastIndex = 0;
  while ((m = BROWSE_KEY_RE.exec(text)) !== null) {
    if (m[1]) add(m[1].toUpperCase());
  }
  const matches = text.match(JIRA_KEY_RE) || [];
  for (const matche of matches) {
    const key = matche.toUpperCase();
    const project = projectOf(key);
    if (knownProjects.has(project) || !NON_TICKET_PREFIX_RE.test(project)) add(key);
  }
  return out;
}
function hasDeliveryEpic(fields) {
  const links = fields.issuelinks || [];
  for (const link of links) {
    if (!link || !link.type || link.type.name !== INITIATIVE_CONFIG.LINK_TYPE_NAME) continue;
    const child = link.inwardIssue;
    const type = child && child.fields && child.fields.issuetype;
    if (child && type && type.name === INITIATIVE_CONFIG.TYPE_EPIC) return true;
  }
  return false;
}
function openIssues(issues) {
  return (issues || []).filter((issue) => !isTerminalJiraStatus((issue.fields || {}).status));
}
function parseIssueCapabilityGroup(issue) {
  return parseCapabilityGroup(getDescriptionText(issue && issue.fields || {}));
}
function capabilityGroupOf(issue, opts) {
  const byKey2 = opts && opts.capabilityGroupByKey;
  if (byKey2 && issue && Object.prototype.hasOwnProperty.call(byKey2, issue.key)) {
    const group = byKey2[issue.key];
    if (group !== void 0) return group;
  }
  return parseIssueCapabilityGroup(issue);
}
function buildOpportunityLookups(issuesWithLevel) {
  const capabilityGroupByKey = {};
  const knownProjects = /* @__PURE__ */ new Set([INITIATIVE_CONFIG.PROJECT_KEY]);
  const list = issuesWithLevel || [];
  for (const entry of list) {
    const issue = entry.issue;
    if (!issue || !issue.key) continue;
    knownProjects.add(projectOf(issue.key));
    if (entry.level === "L2") capabilityGroupByKey[issue.key] = parseIssueCapabilityGroup(issue);
    linkedKeys(issue.fields).forEach((key) => knownProjects.add(projectOf(key)));
  }
  return { capabilityGroupByKey, knownProjects };
}
function linkedKeys(fields) {
  const links = fields && fields.issuelinks || [];
  const keys = [];
  for (const link of links) {
    const other = link && (link.inwardIssue || link.outwardIssue);
    if (other && other.key) keys.push(other.key);
  }
  return keys;
}
function listWithAnd(items) {
  if (items.length <= 1) return items.join("");
  return items.slice(0, -1).join(", ") + " and " + items[items.length - 1];
}
function evaluateCapabilityGroup(issue, level, opts) {
  const childMap = opts && opts.childIssuesByInitiative || {};
  if (level === "L1") {
    const open = openIssues(childMap[issue.key]);
    if (open.length < CAPABILITY_GROUP_MIN_SIBLINGS) {
      return notApplicable(`Fewer than ${CAPABILITY_GROUP_MIN_SIBLINGS} open Capabilities.`);
    }
    const grouped = open.some((child) => capabilityGroupOf(child, opts));
    return result(
      !grouped,
      `${open.length} open Capabilities, none in a Capability Group. Add one on the Capabilities that build toward the same feature.`
    );
  }
  const parents = getParentInitiativeKeys(issue);
  for (const parent of parents) {
    const siblings = openIssues(childMap[parent]).filter((s) => s.key !== issue.key);
    const names = [];
    for (const sibling of siblings) {
      const g = capabilityGroupOf(sibling, opts);
      if (g && names.indexOf(g.label) < 0) names.push(g.label);
    }
    if (names.length) {
      const own = capabilityGroupOf(issue, opts);
      return result(
        !own,
        `Other Capabilities under ${parent} use ${listWithAnd(
          names.map((n) => `"${n}"`)
        )}. Add one if this builds toward the same feature.`
      );
    }
  }
  return notApplicable("No sibling Capability is in a group.");
}
function evaluateOpportunity(oppId, issue, level, ctx, opts) {
  const fields = issue && issue.fields || {};
  if (isTerminalJiraStatus(fields.status)) return notApplicable("Status is Done/Closed.");
  if (isOnHoldStatus({
    status: fields.status?.name === void 0 ? {} : { name: fields.status.name }
  }))
    return notApplicable("Ticket is On Hold.");
  const desc = getDescriptionText(fields);
  const f = ctx.fieldIds;
  switch (oppId) {
    case OPPORTUNITIES.PRODUCT_BRIEF_LINK:
      return result(
        parseSectionLinks(desc, L2_HEADINGS.productBrief).length === 0,
        'No link under a "Product Brief" heading.'
      );
    case OPPORTUNITIES.PROTOTYPE_LINK:
      return result(
        parseSectionLinks(desc, L2_HEADINGS.prototypes).length === 0,
        'No link under a "Prototypes" heading.'
      );
    case OPPORTUNITIES.DEMO_LINK: {
      const heading = level === "L1" ? L1_HEADINGS.visionDemo : L2_HEADINGS.demos;
      return result(
        parseSectionLinks(desc, heading).length === 0,
        `No link under a "${heading}" heading.`
      );
    }
    case OPPORTUNITIES.ADDITIONAL_LINKS:
      return result(
        parseSectionLinks(desc, L2_HEADINGS.additionalLinks).length === 0,
        'No link under an "Additional Links" heading.'
      );
    case OPPORTUNITIES.LAUNCH_METADATA: {
      const flag = launchFlag(desc);
      if (flag === "no") return result(false, "");
      if (flag !== "yes") {
        return result(true, "Launch (yes/no) is blank. Set it to Yes or No.");
      }
      const missing = LAUNCH_FIELDS.filter(
        (heading) => isDescriptionTextFieldGap(parseJiraSection(desc, heading).text)
      );
      if (!parseSectionLinks(desc, L2_HEADINGS.launchDetails).length)
        missing.push("Launch Details link");
      return result(
        missing.length > 0,
        `Launch is Yes, but ${listWithAnd(missing)} ${missing.length === 1 ? "is" : "are"} blank.`
      );
    }
    case OPPORTUNITIES.EXACT_LAUNCH_DATE: {
      const upcoming = upcomingLaunchDates(fields, ctx);
      if (!upcoming.length) {
        return notApplicable(`No EAP or GA in the next ${LAUNCH_WINDOW_DAYS} days.`);
      }
      const vague = upcoming.filter((d) => isImpreciseDate(d.raw, d.dayNum, ctx));
      const [firstVague] = vague;
      return result(
        firstVague !== void 0,
        firstVague ? `${firstVague.label} "${String(firstVague.raw).trim()}" is a quarter or month-end estimate.` : ""
      );
    }
    case OPPORTUNITIES.DRIVING_SOLUTION: {
      const tagged = (fields.labels || []).some(
        (l) => String(l).toLowerCase().startsWith(SOLUTION_LABEL_PREFIX)
      );
      return result(!tagged, "No solution-* label.");
    }
    case OPPORTUNITIES.DEPENDENCIES_LINKED: {
      const own = String(issue.key || "").toUpperCase();
      const known = new Set(opts && opts.knownProjects || [INITIATIVE_CONFIG.PROJECT_KEY]);
      [own].concat(linkedKeys(fields)).forEach((key) => known.add(projectOf(key)));
      const mentioned = keysMentioned(desc, L2_HEADINGS.blockers, own, known).concat(
        keysMentioned(desc, ELEVATED_RISKS_HEADING, own, known)
      );
      if (!mentioned.length) return notApplicable("Blockers and Elevated Risks name no tickets.");
      const linked = dependsUponKeys(fields);
      const unlinked = mentioned.filter((k, i) => !linked.has(k) && mentioned.indexOf(k) === i);
      return result(
        unlinked.length > 0,
        `${listWithAnd(unlinked)} ${unlinked.length === 1 ? "is" : "are"} named in Blockers or Elevated Risks but not linked as "depends upon".`
      );
    }
    case OPPORTUNITIES.CAPABILITY_GROUP:
      return evaluateCapabilityGroup(issue, level, opts);
    case OPPORTUNITIES.DELIVERY_EPICS:
      if (isPlanning(fields)) return notApplicable("Still in planning.");
      return result(!hasDeliveryEpic(fields), 'No delivery Epic linked with "is made up of".');
    case OPPORTUNITIES.NEXT_CHECKPOINT: {
      if (isPlanning(fields)) return notApplicable("Still in planning.");
      const ga = gaRaw(fields, ctx);
      if (!ga || dateDayNum(ga, ctx) != null) {
        return notApplicable("GA is dated or empty; the GA rules cover it.");
      }
      const future = [
        parseJiraSection(desc, L2_HEADINGS.customerZeroDate).text,
        eapRaw(fields, ctx),
        parseJiraSection(desc, L2_HEADINGS.betaDate).text
      ].some((raw) => {
        const dayNum = dateDayNum(raw, ctx);
        return dayNum != null && dayNum >= ctx.todayDayNum;
      });
      const span = nextMilestoneDateSpan(
        jiraGetStringFieldValue(fields, f.nextMilestone),
        ctx.todayYmd
      );
      const nextDay = span && span.date ? dateDayNum(span.date, ctx) : null;
      const dated = future || nextDay != null && nextDay >= ctx.todayDayNum;
      return result(!dated, `GA is "${ga}" and no upcoming checkpoint has a date.`);
    }
    case OPPORTUNITIES.ELEVATED_RISKS: {
      const rag = parseRag(jiraGetStringFieldValue(fields, f.programStatus));
      if (rag.color !== "yellow" && rag.color !== "red") {
        return notApplicable("Program Status is not At Risk or Off Track.");
      }
      const risks = parseJiraSection(desc, ELEVATED_RISKS_HEADING, { keepLinks: true }).text;
      return result(
        jiraNarrativeLines(risks).length === 0,
        `Program Status is ${rag.label}, but "${ELEVATED_RISKS_HEADING}" is empty.`
      );
    }
    case OPPORTUNITIES.PILLAR_LABEL:
      if (ticketIsGrowth(issue, level, opts && opts.initiativeByKey)) {
        return notApplicable("Growth work groups under Growth.");
      }
      return result(!hasAnyLabel(fields.labels, PILLAR_LABELS), "No pillar label.");
    default:
      return notApplicable("");
  }
}
function emptyAdoption() {
  const out = {};
  for (const entry of CATALOG) {
    out[entry.id] = {
      L1: { applicable: 0, present: 0 },
      L2: { applicable: 0, present: 0 }
    };
  }
  return out;
}
function emptyAdoptionTotals() {
  return { all: emptyAdoption(), growth: emptyAdoption() };
}
function tally(byId, id, level, opportunity) {
  const slot = byId[id] && byId[id][level];
  if (!slot) return;
  slot.applicable += 1;
  if (!opportunity) slot.present += 1;
}
function opportunityTicket(issue, level, opts, ctx) {
  const fields = issue && issue.fields || {};
  const key = issue && issue.key || "";
  return {
    url: buildJiraBrowseUrl(opts && opts.jiraBaseUrl || "", key),
    summary: fields.summary || "",
    level,
    assigneeKey: jiraGetAssigneeKey(fields),
    assigneeName: jiraGetAssigneeDisplayName(fields) || "Unassigned",
    assigneeEmail: jiraGetAssigneeEmail(fields),
    pillars: (opts && opts.pillarsByKey && opts.pillarsByKey[key] || []).slice(),
    growth: ticketIsGrowth(issue, level, opts && opts.initiativeByKey),
    productManagers: ctx ? ticketProductManagers(issue, level, ctx) : []
  };
}
function evaluateIssueOpportunities(issue, level, ctx, opts) {
  const key = issue && issue.key || "";
  const growth = ticketIsGrowth(issue, level, opts && opts.initiativeByKey);
  const adoption = opts && opts.adoption;
  const out = [];
  for (const entry of CATALOG) {
    if (!(level === "L1" ? entry.l1 : entry.l2)) continue;
    const res = evaluateOpportunity(entry.id, issue, level, ctx, opts);
    if (!res.applicable) continue;
    if (adoption) {
      tally(adoption.all, entry.id, level, res.opportunity);
      if (growth) tally(adoption.growth, entry.id, level, res.opportunity);
    }
    if (res.opportunity) out.push({ issueKey: key, ruleId: entry.id, detail: res.detail });
  }
  return out;
}

// ../initiative-jira-hygiene/src/compliance.ts
function countLevel(issuesWithLevel, level) {
  let n = 0;
  for (const entry of issuesWithLevel) {
    if (entry.level === level) n++;
  }
  return n;
}
function buildOwnerEmails(issuesWithLevel) {
  const seen = /* @__PURE__ */ new Set();
  for (const entry of issuesWithLevel) {
    const issue = entry.issue;
    const email = jiraGetAssigneeEmail(issue && issue.fields).trim().toLowerCase();
    if (email) seen.add(email);
  }
  return [...seen].sort();
}
function buildInitiativeByKey(issuesWithLevel) {
  const map = {};
  for (const item of issuesWithLevel) {
    if (item.level !== "L1" || !item.issue || !item.issue.key) continue;
    map[item.issue.key] = item.issue;
  }
  return map;
}
function buildChildIssueMap(issuesWithLevel) {
  const map = {};
  for (const item of issuesWithLevel) {
    if (item.level !== "L2") continue;
    const parents = getParentInitiativeKeys(item.issue);
    for (const parent of parents) {
      if (!map[parent]) map[parent] = [];
      map[parent].push(item.issue);
    }
  }
  return map;
}
function buildPillarOrder() {
  const order = pillarsByName(DEFAULT_PILLARS).map((pillar) => ({
    key: pillar.name,
    label: pillar.name,
    id: pillar.id,
    hint: pillar.labels.join(", ")
  }));
  order.push({
    key: GROWTH_SECTION,
    label: "Growth",
    id: "growth",
    hint: GROWTH_LABELS.join(", ")
  });
  order.push({
    key: NO_PILLAR_SECTION,
    label: "No pillar label",
    id: "none",
    hint: "add a pillar label"
  });
  return order;
}
function buildComplianceData(issuesWithLevel, ctx, opts) {
  const options = opts || {};
  options.childIssuesByInitiative = buildChildIssueMap(issuesWithLevel);
  options.initiativeByKey = buildInitiativeByKey(issuesWithLevel);
  const fieldTotals = {
    all: { L1: 0, L2: 0 },
    growth: { L1: 0, L2: 0 },
    productAll: { L1: 0, L2: 0 },
    productGrowth: { L1: 0, L2: 0 }
  };
  options.fieldTotals = fieldTotals;
  const findings = [];
  for (const item of issuesWithLevel) {
    const f = evaluateIssue(item.issue, item.level, ctx, options);
    for (const entry of f) findings.push(entry);
  }
  const adoption = emptyAdoptionTotals();
  const opportunityOpts = { ...options, ...buildOpportunityLookups(issuesWithLevel), adoption };
  const opportunities = [];
  const opportunityTickets = {};
  for (const item of issuesWithLevel) {
    const o = evaluateIssueOpportunities(item.issue, item.level, ctx, opportunityOpts);
    const [first] = o;
    if (!first) continue;
    opportunityTickets[first.issueKey] = opportunityTicket(item.issue, item.level, options, ctx);
    for (const entry of o) opportunities.push(entry);
  }
  const byRule = {};
  const catalog = getRuleCatalog();
  for (const entry of catalog) byRule[entry.id] = 0;
  const byLevel = { L1: 0, L2: 0 };
  const assigneeMap = {};
  const evaluatedGrowth = { L1: 0, L2: 0 };
  for (const iw of issuesWithLevel) {
    if (evaluatedGrowth[iw.level] == null) continue;
    if (ticketIsGrowth(iw.issue, iw.level, options.initiativeByKey)) evaluatedGrowth[iw.level] += 1;
  }
  for (const fd of findings) {
    byRule[fd.ruleId] = (byRule[fd.ruleId] || 0) + 1;
    if (byLevel[fd.level] != null) byLevel[fd.level] += 1;
    const aKey = fd.assigneeKey || "__UNASSIGNED__";
    let summary = assigneeMap[aKey];
    if (!summary) {
      summary = {
        key: fd.assigneeKey || "",
        filterKey: aKey,
        name: fd.assigneeKey ? fd.assigneeName : "Unassigned (TPMO Missing)",
        email: fd.assigneeEmail || "",
        count: 0
      };
      assigneeMap[aKey] = summary;
    }
    summary.count += 1;
  }
  const assignees = [];
  for (const summary of Object.values(assigneeMap)) assignees.push(summary);
  assignees.sort((a, b) => {
    if (a.filterKey === "__UNASSIGNED__") return 1;
    if (b.filterKey === "__UNASSIGNED__") return -1;
    const an = a.name.toLowerCase();
    const bn = b.name.toLowerCase();
    return an < bn ? -1 : an > bn ? 1 : 0;
  });
  findings.sort(byAssigneeThenTicket);
  opportunities.sort((a, b) => {
    const an = (opportunityTickets[a.issueKey]?.assigneeName || "").toLowerCase();
    const bn = (opportunityTickets[b.issueKey]?.assigneeName || "").toLowerCase();
    if (an !== bn) return an < bn ? -1 : 1;
    return a.issueKey < b.issueKey ? -1 : a.issueKey > b.issueKey ? 1 : 0;
  });
  const pillarOrder = buildPillarOrder();
  const ruleCatalogOut = [];
  for (const entry of catalog) {
    ruleCatalogOut.push({
      id: entry.id,
      label: entry.label,
      group: entry.group,
      levels: (entry.l1 ? "L1" : "") + (entry.l1 && entry.l2 ? "/" : "") + (entry.l2 ? "L2" : ""),
      jqlL1: entry.l1 ? getRuleJql(entry.id, "L1") : "",
      jqlL2: entry.l2 ? getRuleJql(entry.id, "L2") : ""
    });
  }
  return {
    generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    generatedAtDisplay: options.generatedAtDisplay || "",
    timeZone: ctx.tz,
    todayYmd: ctx.todayYmd,
    jiraBaseUrl: options.jiraBaseUrl || "",
    fieldIds: { ...ctx.fieldIds },
    staleStatusDays: ctx.staleDays,
    counts: {
      total: findings.length,
      byLevel,
      byRule,
      l1Issues: countLevel(issuesWithLevel, "L1"),
      l2Issues: countLevel(issuesWithLevel, "L2"),
      fieldChecks: fieldTotals.all,
      ...fieldTotals.productAll && { productFieldChecks: fieldTotals.productAll },
      growth: {
        evaluated: evaluatedGrowth,
        fieldChecks: fieldTotals.growth,
        ...fieldTotals.productGrowth && { productFieldChecks: fieldTotals.productGrowth }
      }
    },
    assignees,
    ownerEmails: buildOwnerEmails(issuesWithLevel),
    pillarOrder,
    findings,
    ruleCatalog: ruleCatalogOut,
    opportunities,
    opportunityTickets,
    opportunityCatalog: getOpportunityCatalog(),
    opportunityGroups: OPPORTUNITY_GROUPS,
    adoption
  };
}
function byAssigneeThenTicket(a, b) {
  const an = (a.assigneeName || "").toLowerCase();
  const bn = (b.assigneeName || "").toLowerCase();
  if (an !== bn) return an < bn ? -1 : 1;
  if (a.issueKey !== b.issueKey) return a.issueKey < b.issueKey ? -1 : 1;
  return a.ruleLabel < b.ruleLabel ? -1 : a.ruleLabel > b.ruleLabel ? 1 : 0;
}

// src/population.ts
function issueFields(issue) {
  return issue.fields ?? {};
}
var REQUIRED_FIELDS_BASE = [
  "summary",
  "issuetype",
  "status",
  "assignee",
  "description",
  "issuelinks",
  "labels"
];
function requiredFields(fieldIds) {
  return [
    ...REQUIRED_FIELDS_BASE,
    fieldIds.statusUpdate,
    fieldIds.programStatus,
    fieldIds.eapDate,
    fieldIds.gaDate,
    fieldIds.nextMilestone,
    fieldIds.productManager,
    fieldIds.engineeringManager
  ].filter(Boolean);
}
function openPopulationJql() {
  return `project = ${INITIATIVE_CONFIG.PROJECT_KEY} AND resolution is EMPTY AND issuetype in (${INITIATIVE_CONFIG.TYPE_INITIATIVE}, ${INITIATIVE_CONFIG.TYPE_EPIC}) ORDER BY key ASC`;
}
async function fetchPopulation(client, ctx) {
  const fields = requiredFields(ctx.fieldIds);
  const paging = {
    fields,
    maxIssues: INITIATIVE_CONFIG.MAX_ISSUES,
    pageSize: INITIATIVE_CONFIG.PAGE_SIZE
  };
  const open = await client.searchAll({ jql: openPopulationJql(), ...paging });
  const issues = open.issues.filter((candidate) => !isExcludedKey(candidate.key));
  const matched = Number(open.total) || 0;
  return {
    issues,
    total: issues.length,
    evaluated: issues.length,
    matched,
    capped: Boolean(open.capped)
  };
}

// src/hygiene.ts
function todayYmdIn(now, timeZone) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
}
function buildContext(fieldIds, now) {
  const tz = INITIATIVE_CONFIG.TIME_ZONE;
  return makeComplianceContext(
    fieldIds,
    todayYmdIn(now, tz),
    tz,
    INITIATIVE_CONFIG.STALE_STATUS_DAYS
  );
}
function assigneeIdentity(fields) {
  return jiraUserIdentity(fields.assignee);
}
function evaluatePopulation(issues, ctx, { jiraBaseUrl = "" } = {}) {
  const buckets = classifyPopulation(issues);
  const pillarsByKey2 = ticketPillarsByKey(buckets);
  const issuesWithLevel = [
    ...buckets.L1.map((issue) => ({ issue, level: "L1" })),
    ...buckets.L2.map((issue) => ({ issue, level: "L2" }))
  ];
  const data = buildComplianceData(issuesWithLevel, ctx, { pillarsByKey: pillarsByKey2, jiraBaseUrl });
  const statusByKey = {};
  const assigneeByKey = {};
  for (const { issue } of issuesWithLevel) {
    const fields = issueFields(issue);
    statusByKey[issue.key] = fields.status && fields.status.name || "";
    assigneeByKey[issue.key] = assigneeIdentity(fields);
  }
  return {
    findings: data.findings,
    counts: data.counts,
    classification: {
      l1: buckets.L1.length,
      l2: buckets.L2.length,
      excludedEpics: buckets.EXCLUDED.length
    },
    statusByKey,
    assigneeByKey,
    pillarsByKey: pillarsByKey2,
    issuesWithLevel
  };
}

// src/cone-input-add.ts
var ADD_QUERIES = {
  issues: "key in (KEY, ...)",
  children: '"Epic Link" in (KEY, ...)',
  parentChildren: 'parent = KEY OR "Parent Link" = KEY'
};
var MAX_ISSUES = 1e3;
function parseSearchResult(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, message: "The result file is not valid JSON." };
  }
  const record = data && typeof data === "object" ? data : null;
  const list = Array.isArray(data) ? data : record && record["issues"];
  if (!Array.isArray(list)) {
    return {
      ok: false,
      message: 'The result file must be a Jira search result with an "issues" array.'
    };
  }
  if (list.some((issue) => !issue || typeof issue.key !== "string")) {
    return { ok: false, message: 'Every issue in the result file needs a "key".' };
  }
  const total = record && typeof record["total"] === "number" ? record["total"] : list.length;
  return { ok: true, issues: list, total };
}
var KEPT = ["summary", "created", "customfield_10214", "labels", "resolutiondate", "duedate"];
function slimIssue(issue) {
  const fields = issue.fields || {};
  const out = {};
  for (const name of KEPT) if (fields[name] !== void 0) out[name] = fields[name];
  const named = (value) => {
    const v = value;
    if (!v || typeof v !== "object") return v;
    return {
      name: v.name,
      ...v.statusCategory && {
        statusCategory: {
          name: v.statusCategory.name,
          ...v.statusCategory.key !== void 0 && { key: v.statusCategory.key }
        }
      }
    };
  };
  for (const name of ["issuetype", "status", "resolution"]) {
    if (fields[name] !== void 0) out[name] = named(fields[name]);
  }
  if (Array.isArray(fields["subtasks"])) {
    out["subtasks"] = fields["subtasks"].map((s) => ({ key: s.key }));
  }
  if (Array.isArray(fields["issuelinks"])) {
    out["issuelinks"] = fields["issuelinks"].map((link) => ({
      ...link.id !== void 0 && { id: link.id },
      type: link.type && {
        name: link.type.name,
        inward: link.type.inward,
        outward: link.type.outward
      },
      ...link.inwardIssue && { inwardIssue: { key: link.inwardIssue.key } },
      ...link.outwardIssue && { outwardIssue: { key: link.outwardIssue.key } }
    }));
  }
  return {
    key: issue.key,
    ...typeof issue.self === "string" && {
      self: issue.self
    },
    fields: out
  };
}
function mergeByKey(earlier, later) {
  const byKey2 = /* @__PURE__ */ new Map();
  for (const issue of [...earlier ?? [], ...later]) {
    byKey2.set(String(issue.key).toUpperCase(), issue);
  }
  return [...byKey2.values()];
}
function epicLinkOf(issue, field) {
  const value = issue.fields?.[field];
  return typeof value === "string" ? value.toUpperCase() : "";
}
function addToInput({
  existing,
  kind,
  result: result2,
  keys,
  epicLinkField = DEFAULT_EPIC_LINK_FIELD,
  now
}) {
  const wanted = [...new Set(keys.map((k) => k.toUpperCase()))];
  if (kind !== "issues" && !wanted.length) {
    return {
      ok: false,
      message: `Name the ticket(s) the query covered, as KEY arguments: ${ADD_QUERIES[kind]}.`
    };
  }
  if (kind === "parentChildren" && wanted.length !== 1) {
    return {
      ok: false,
      message: `${ADD_QUERIES.parentChildren} covers one Initiative: name exactly one KEY.`
    };
  }
  const input = existing ? { fetchedAt: existing.fetchedAt, tickets: { ...existing.tickets } } : { fetchedAt: now.toISOString(), tickets: {} };
  const slim = result2.issues.map(slimIssue);
  if (kind === "issues" && result2.total > slim.length) {
    return {
      ok: false,
      message: `The result holds ${slim.length} of ${result2.total} matching issues, so a key it lacks may only be on a later page. Search again with max results 1000 or fewer keys, and add every page.`
    };
  }
  const lookup = new Map(Object.keys(input.tickets).map((k) => [k.toUpperCase(), k]));
  const entry = (key) => {
    const at = lookup.get(key.toUpperCase()) ?? key;
    lookup.set(key.toUpperCase(), at);
    const found = { ...input.tickets[at] ?? {} };
    input.tickets[at] = found;
    return found;
  };
  let summary = "";
  if (kind === "issues") {
    const seen = /* @__PURE__ */ new Set();
    for (const issue of slim) {
      entry(issue.key).issue = issue;
      seen.add(issue.key.toUpperCase());
    }
    const absent = wanted.filter((key) => !seen.has(key));
    for (const key of absent) entry(key).issue = null;
    summary = `${slim.length} issue(s)${absent.length ? `; ${absent.join(", ")} not in Jira` : ""}`;
  } else if (kind === "parentChildren") {
    const target = entry(wanted[0]);
    target.parentChildren = mergeByKey(target.parentChildren, slim);
    if (result2.total > target.parentChildren.length || slim.length >= MAX_ISSUES) {
      target.parentChildrenCapped = true;
    } else delete target.parentChildrenCapped;
    summary = `${slim.length} child issue(s) of ${wanted[0]}`;
  } else {
    const grouped = new Map(wanted.map((key) => [key, []]));
    let unassigned = 0;
    result2.issues.forEach((raw, index) => {
      const link = epicLinkOf(raw, epicLinkField);
      const owner = link || (wanted.length === 1 ? wanted[0] : "");
      const bucket = owner ? grouped.get(owner) : void 0;
      if (bucket) bucket.push(slim[index]);
      else unassigned++;
    });
    if (unassigned) {
      return {
        ok: false,
        message: `${unassigned} issue(s) name no epic among ${wanted.join(", ")}. Ask for the Epic Link field (${epicLinkField}) with the result, or name only the epics the query covered.`
      };
    }
    const held = [...grouped.keys()].reduce(
      (sum, key) => sum + mergeByKey(entry(key).children, grouped.get(key) ?? []).length,
      0
    );
    const capped = result2.total > held || slim.length >= MAX_ISSUES;
    for (const [key, list] of grouped) {
      const target = entry(key);
      target.children = mergeByKey(target.children, list);
      if (capped) target.childrenCapped = true;
      else delete target.childrenCapped;
    }
    summary = [...grouped].map(([key, list]) => `${key}: ${list.length}`).join(", ") + " child issue(s)";
  }
  if (kind === "parentChildren" && input.tickets[wanted[0]]?.parentChildrenCapped) {
    summary += " (more matched than the result holds; add the next page)";
  }
  return { ok: true, input, summary };
}
function readExisting(text) {
  if (text === null) return { ok: true, input: null };
  const parsed = parseConeInput(text);
  return parsed.ok ? { ok: true, input: parsed.input } : { ok: false, message: parsed.message };
}

// ../../packages/jira-parsers/src/l1-context.ts
var L1_CONTEXT_GROUPS = Object.freeze(["Red", "Yellow", "Green", "Not started", "Done"]);
var NORMALIZED_RAGS = Object.freeze(["Green", "Yellow", "Red", "Not Started", "Unset"]);
var L1_CONTEXT_REASON_MAX = 200;
var SUMMARY_KEYS_SHOWN = 4;
function normalizedRagName(rag) {
  const color = rag && rag.color;
  if (color === "green") return "Green";
  if (color === "yellow") return "Yellow";
  if (color === "red") return "Red";
  if (isNotStartedRag(rag)) return "Not Started";
  return "Unset";
}
function statusUpdateFacts(narrative, now) {
  const text = String(narrative == null ? "" : narrative);
  const evergreen = isStatusUpdateEvergreen(text);
  const parsed = evergreen ? null : parseStatusUpdateLeadingDate(text);
  if (!parsed) {
    return { date: null, ageDays: null, stale: false, future: false, evergreen, fresh: evergreen };
  }
  const ageDays = dayNumFromDate(new Date(now)) - dayNumFromDate(parsed);
  const future = isStatusUpdateDateInFuture(parsed, now);
  const stale = !future && ageDays > STALE_STATUS_UPDATE_DAYS;
  return {
    date: formatStatusUpdateDate(parsed),
    ageDays,
    stale,
    future,
    evergreen: false,
    fresh: !future && !stale
  };
}
function l2DraftGroup(node) {
  if (isTerminalStatus(node)) return "Done";
  const rag = normalizedRagName(node && node.rag);
  if (rag === "Red" || rag === "Yellow" || rag === "Green") return rag;
  if (rag === "Not Started") return "Not started";
  return isEarlyLifecycleEpicStatus(node && node.status && node.status.name) ? "Not started" : "Green";
}
function keyNumber(key) {
  const match = /-(\d+)$/.exec(String(key || ""));
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}
function byKey(a, b) {
  const diff = keyNumber(a.key) - keyNumber(b.key);
  if (diff) return diff;
  return String(a.key).localeCompare(String(b.key));
}
function plural(count, one, many) {
  return count === 1 ? one : many;
}
function keyList(keys) {
  if (keys.length <= SUMMARY_KEYS_SHOWN) return keys.join(", ");
  return `${keys.slice(0, SUMMARY_KEYS_SHOWN).join(", ")}, and ${keys.length - SUMMARY_KEYS_SHOWN} more`;
}
function clip(text) {
  return text.length <= L1_CONTEXT_REASON_MAX ? text : `${text.slice(0, L1_CONTEXT_REASON_MAX - 3)}...`;
}
function summaryReason(total, open, red, yellow) {
  if (!total) return "No linked L2 Capabilities";
  if (!open) return `All ${total} ${plural(total, "Capability is", "Capabilities are")} Done`;
  const parts = [];
  if (red.length) {
    parts.push(
      `${red.length} of ${open} open ${plural(open, "Capability", "Capabilities")} ${plural(red.length, "is", "are")} Red (${keyList(red)})`
    );
  }
  if (yellow.length) {
    const lead = parts.length ? `${yellow.length} ${plural(yellow.length, "is", "are")}` : `${yellow.length} of ${open} open ${plural(open, "Capability", "Capabilities")} ${plural(yellow.length, "is", "are")}`;
    parts.push(`${lead} Yellow (${keyList(yellow)})`);
  }
  if (!parts.length) {
    return open === 1 ? "The 1 open Capability is not Red or Yellow" : `None of the ${open} open Capabilities is Red or Yellow`;
  }
  return parts.join(" and ");
}
function ragReason(entry) {
  const when = entry.update.date ? `Status Update ${entry.update.date}` : "no dated Status Update";
  return `${entry.key} is ${entry.rag} (${when})`;
}
function buildL1NarrativeContext(l1, l2Nodes, { now }) {
  const entries = (l2Nodes || []).map((node) => ({
    key: node.key,
    node,
    group: l2DraftGroup(node),
    rag: normalizedRagName(node.rag),
    update: statusUpdateFacts(node.narrative, now)
  }));
  entries.sort(
    (a, b) => L1_CONTEXT_GROUPS.indexOf(a.group) - L1_CONTEXT_GROUPS.indexOf(b.group) || byKey(a, b)
  );
  const open = entries.filter((entry) => entry.group !== "Done");
  const keysWhere = (list, test) => list.filter(test).map((entry) => entry.key);
  const red = keysWhere(open, (entry) => entry.group === "Red");
  const yellow = keysWhere(open, (entry) => entry.group === "Yellow");
  const staleL2s = keysWhere(open, (entry) => entry.update.stale);
  const noUpdateL2s = keysWhere(open, (entry) => !entry.update.date && !entry.update.evergreen);
  const inFlightL2s = keysWhere(open, (entry) => entry.group !== "Not started");
  let lifecycle = "in-flight";
  if (!entries.length) lifecycle = "none";
  else if (!open.length) lifecycle = "all-done";
  else if (!inFlightL2s.length) lifecycle = "not-started";
  const confident = open.filter((entry) => entry.update.fresh).length;
  const confidence = open.length ? Math.round(confident / open.length * 100) / 100 : null;
  const reasons = [summaryReason(entries.length, open.length, red, yellow)];
  for (const entry of open) {
    if (entry.group === "Red" || entry.group === "Yellow") reasons.push(ragReason(entry));
  }
  for (const entry of open) {
    if (entry.update.stale) {
      reasons.push(`${entry.key} Status Update is ${entry.update.ageDays} days old`);
    }
  }
  for (const key of noUpdateL2s) reasons.push(`${key} has no dated Status Update`);
  const groups = L1_CONTEXT_GROUPS.map((group) => ({
    group,
    keys: keysWhere(entries, (entry) => entry.group === group)
  })).filter((group) => group.keys.length);
  return {
    l1Key: l1 && l1.key || "",
    l2s: entries.map((entry) => ({
      key: entry.key,
      group: entry.group,
      rag: entry.rag,
      statusUpdate: entry.update
    })),
    groups,
    reasons: reasons.map(clip),
    drivers: [...red, ...yellow],
    staleL2s,
    noUpdateL2s,
    lifecycle,
    inFlightL2s,
    confidence
  };
}

// src/l1-suggest.ts
var L1_SUGGEST_SCHEMA_VERSION = 1;
var L2_KEY_BATCH_SIZE = 50;
function activeInitiativesJql() {
  return `project = ${INITIATIVE_CONFIG.PROJECT_KEY} AND issuetype = ${INITIATIVE_CONFIG.TYPE_INITIATIVE} AND resolution is EMPTY ORDER BY key ASC`;
}
function issueKeysJql(keys) {
  return `key in (${keys.join(", ")}) ORDER BY key ASC`;
}
function linkedChildKeys(initiative) {
  const ownKey = initiative && initiative.key;
  const links = initiative && initiative.fields && initiative.fields.issuelinks || [];
  const keys = [];
  for (const link of links) {
    if (!link || !link.type || link.type.name !== JIRA_LINK_TYPE_CONTENTS) continue;
    for (const target of [link.inwardIssue, link.outwardIssue]) {
      if (!target || !target.key || target.key === ownKey) continue;
      const type = target.fields && target.fields.issuetype ? target.fields.issuetype.name : "";
      if (type === INITIATIVE_CONFIG.TYPE_INITIATIVE) continue;
      if (!keys.includes(target.key)) keys.push(target.key);
    }
  }
  return keys;
}
function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
function issueTypeName(issue) {
  return issueFields(issue).issuetype?.name ?? "";
}
function storedFor(map, key) {
  const value = map.get(key);
  if (value === void 0) throw new Error(`l1-suggest has no L2 ${key} to describe.`);
  return value;
}
async function fetchL1SuggestPopulation(client, ctx, { onlyKey = "" } = {}) {
  const fields = requiredFields(ctx.fieldIds);
  const found = await client.searchAll({
    jql: activeInitiativesJql(),
    fields,
    maxIssues: INITIATIVE_CONFIG.MAX_ISSUES,
    pageSize: INITIATIVE_CONFIG.PAGE_SIZE
  });
  if (found.capped) {
    throw new Error(
      `The Initiative search stopped at ${found.issues.length} of ${found.total} issues; l1-suggest needs every active Initiative.`
    );
  }
  const wantedL1 = String(onlyKey || "").toUpperCase();
  const initiatives = found.issues.filter(
    (issue) => !isExcludedKey(issue.key) && (!wantedL1 || issue.key.toUpperCase() === wantedL1)
  );
  const wanted = [];
  for (const initiative of initiatives) {
    for (const key of linkedChildKeys(initiative)) {
      if (!isExcludedKey(key) && !wanted.includes(key)) wanted.push(key);
    }
  }
  const epicsByKey = /* @__PURE__ */ new Map();
  const returned = /* @__PURE__ */ new Set();
  for (const keys of chunk(wanted, L2_KEY_BATCH_SIZE)) {
    const page = await client.searchAll({
      jql: issueKeysJql(keys),
      fields,
      maxIssues: keys.length,
      pageSize: keys.length
    });
    for (const issue of page.issues) {
      returned.add(issue.key);
      if (issueTypeName(issue) === INITIATIVE_CONFIG.TYPE_EPIC) epicsByKey.set(issue.key, issue);
    }
  }
  const missingL2Keys = wanted.filter((key) => !returned.has(key));
  return { initiatives, epicsByKey, missingL2Keys };
}
function rawFieldText(value) {
  if (value == null || value === "") return null;
  if (typeof value === "string") return value;
  if (typeof value === "object") {
    const object = value;
    return object["value"] || object["name"] || null;
  }
  return String(value);
}
function textOrNull(value) {
  return typeof value === "string" && value.trim() ? value : null;
}
function assigneeName(fields) {
  const assignee = fields.assignee;
  if (!assignee) return null;
  return assignee.displayName || assignee.name || null;
}
function statusName2(node) {
  return node.status?.name ?? "";
}
function updateFields(facts) {
  return {
    statusUpdateDate: facts.date,
    statusUpdateAgeDays: facts.ageDays,
    stale: facts.stale
  };
}
function buildL1Entry(initiative, epics, { ctx, now, jiraBaseUrl }) {
  const fieldIds = ctx.fieldIds;
  const l1Fields = issueFields(initiative);
  const l1Node = { key: initiative.key, ...buildGapNodeFromIssue(initiative, "L1", ctx) };
  const linked = epics.map((epic) => {
    const fields = issueFields(epic);
    const node = {
      key: epic.key,
      summary: fields.summary || "",
      ...buildGapNodeFromIssue(epic, "L2", ctx)
    };
    return { key: epic.key, fields, node };
  });
  const l2Nodes = linked.map(({ node }) => node);
  const l2ByKey = new Map(linked.map((l2) => [l2.key, l2]));
  const context = buildL1NarrativeContext(l1Node, l2Nodes, { now });
  const l2s = context.l2s.map((entry) => {
    const { fields, node } = storedFor(l2ByKey, String(entry.key));
    return {
      key: entry.key,
      summary: fields.summary || "",
      status: statusName2(node),
      open: entry.group !== "Done",
      rag: rawFieldText(fields[fieldIds.programStatus]),
      normalizedRag: entry.rag,
      group: entry.group,
      narrative: textOrNull(node.narrative),
      ...updateFields(entry.statusUpdate),
      assignee: assigneeName(fields),
      ga: textOrNull(node.ga),
      nextMilestone: textOrNull(node.nextMilestoneText),
      gaps: ownerItemGapReasons(node, { unionLenses: true, now, parentInitiative: l1Node })
    };
  });
  const { l1Key: _l1Key, l2s: _l2s, ...contextFields } = context;
  return {
    key: initiative.key,
    summary: l1Fields.summary || "",
    status: statusName2(l1Node),
    browseUrl: `${jiraBaseUrl.replace(/\/$/, "")}/browse/${initiative.key}`,
    rag: rawFieldText(l1Fields[fieldIds.programStatus]),
    normalizedRag: normalizedRagName(l1Node.rag),
    narrative: textOrNull(l1Node.narrative),
    ...updateFields(statusUpdateFacts(l1Node.narrative, now)),
    assignee: assigneeName(l1Fields),
    gaps: ownerItemGapReasons(l1Node, { unionLenses: true, now, childEpics: l2Nodes }),
    context: contextFields,
    l2s
  };
}
function buildL1SuggestReport({
  initiatives,
  epicsByKey,
  missingL2Keys = [],
  ctx,
  config,
  now
}) {
  const nowMs = now.getTime();
  const l1s = initiatives.map((initiative) => {
    const epics = linkedChildKeys(initiative).map((key) => epicsByKey.get(key)).filter((epic) => epic !== void 0);
    return buildL1Entry(initiative, epics, { ctx, now: nowMs, jiraBaseUrl: config.baseUrl });
  });
  return {
    schemaVersion: L1_SUGGEST_SCHEMA_VERSION,
    generatedAt: now.toISOString(),
    source: {
      tool: "initiative-cli",
      command: "l1-suggest",
      jiraBaseUrl: config.baseUrl,
      project: INITIATIVE_CONFIG.PROJECT_KEY,
      timeZone: ctx.tz,
      staleStatusDays: ctx.staleDays
    },
    counts: {
      l1s: l1s.length,
      l2s: l1s.reduce((sum, l1) => sum + l1.l2s.length, 0),
      missingL2s: missingL2Keys.length
    },
    missingL2Keys,
    l1s
  };
}

// src/tickets.ts
function fieldText(value) {
  if (value == null || value === "") return "";
  if (Array.isArray(value)) {
    return value.map(fieldText).filter(Boolean).join(" / ");
  }
  if (typeof value === "string") return value;
  if (typeof value === "object") {
    const object = value;
    return String(
      object["value"] || object["displayName"] || object["name"] || object["date"] || ""
    );
  }
  return String(value);
}
function orBlank(value) {
  return value ?? "";
}
function parentKeyFor(issue, level) {
  if (level !== "L2") return "";
  return orBlank(getParentInitiativeKeys(issue)[0]);
}
function fieldDate(value) {
  const text = fieldText(value).trim();
  if (!text) return "";
  const iso = text.match(/^\d{4}-\d{2}-\d{2}/);
  return iso ? iso[0] : text;
}
function browseUrl2(baseUrl, key) {
  return `${baseUrl.replace(/\/$/, "")}/browse/${key}`;
}
function buildTickets({
  issuesWithLevel,
  findings,
  statusByKey,
  assigneeByKey,
  fieldIds,
  pillarsByKey: pillarsByKey2 = {},
  ctx,
  jiraBaseUrl
}) {
  const byKey2 = /* @__PURE__ */ new Map();
  for (const finding of findings) {
    const list = byKey2.get(finding.issueKey);
    if (list) list.push(finding);
    else byKey2.set(finding.issueKey, [finding]);
  }
  return issuesWithLevel.map(({ issue, level }) => {
    const fields = issueFields(issue);
    const node = buildGapNodeFromIssue(issue, level, ctx);
    const issueFindings = byKey2.get(issue.key) || [];
    const rag = parseRag(fields[fieldIds.programStatus]);
    const groups = [
      ...new Set(issueFindings.map((finding) => getRuleGroup(finding.ruleId)))
    ];
    return {
      key: issue.key,
      level,
      parentKey: parentKeyFor(issue, level),
      summary: fields.summary || "",
      status: statusByKey[issue.key] || "",
      browseUrl: browseUrl2(jiraBaseUrl, issue.key),
      programStatus: { label: rag.label, color: rag.color },
      dates: {
        eap: fieldDate(fields[fieldIds.eapDate]),
        ga: fieldDate(fields[fieldIds.gaDate]),
        nextMilestone: fieldText(fields[fieldIds.nextMilestone])
      },
      pillars: pillarsByKey2[issue.key] || [],
      productManager: orBlank(node.productManager),
      engineeringManager: orBlank(node.engLead),
      statusUpdate: orBlank(node.narrative),
      findingCount: issueFindings.length,
      ruleIds: issueFindings.map((finding) => finding.ruleId),
      findingGroups: groups,
      assignee: assigneeByKey[issue.key] || null
    };
  });
}
function filterTickets(tickets, selector, {
  assigneeByKey = {},
  facets = {}
} = {}) {
  const mode = selector.mode;
  let list = [...tickets];
  if (mode === "key") {
    const wanted = selector.value.toUpperCase();
    list = list.filter((ticket) => ticket.key.toUpperCase() === wanted);
  } else if (mode === "mine" || mode === "assignee") {
    list = list.filter((ticket) => matchesSelector(assigneeByKey[ticket.key], selector));
  }
  if (facets.level) list = list.filter((ticket) => ticket.level === facets.level);
  const rule = facets.rule;
  if (rule) list = list.filter((ticket) => ticket.ruleIds.includes(rule));
  const group = facets.group;
  if (group) list = list.filter((ticket) => ticket.findingGroups.some((g) => g === group));
  const pillar = facets.pillar;
  if (pillar) list = list.filter((ticket) => matchesPillar(ticket.pillars, pillar));
  return list;
}

// src/gaps.ts
var HYGIENE_OWNED_GAP_REASONS = new Set(Object.values(HYGIENE_RULE_GAP_REASONS).flat());
function dashboardOnlyReasons(reasons) {
  return reasons.filter((reason) => !HYGIENE_OWNED_GAP_REASONS.has(reason));
}
function browseUrl3(baseUrl, key) {
  return `${baseUrl.replace(/\/$/, "")}/browse/${key}`;
}
function buildGaps({
  issuesWithLevel,
  statusByKey,
  assigneeByKey,
  pillarsByKey: pillarsByKey2 = {},
  ctx,
  jiraBaseUrl,
  now
}) {
  const gaps = [];
  for (const { issue, level } of issuesWithLevel) {
    const node = buildGapNodeFromIssue(issue, level, ctx);
    const reasons = dashboardOnlyReasons(
      ownerItemGapReasons(node, { unionLenses: true, now: now && now.getTime() })
    );
    for (const reason of reasons) {
      gaps.push({
        key: issue.key,
        level,
        summary: issue.fields && issue.fields.summary || "",
        status: statusByKey[issue.key] || "",
        browseUrl: browseUrl3(jiraBaseUrl, issue.key),
        reason,
        pillars: pillarsByKey2[issue.key] || [],
        assignee: assigneeByKey[issue.key] || null
      });
    }
  }
  return gaps;
}
function filterGaps(gaps, selector, {
  assigneeByKey = {},
  facets = {}
} = {}) {
  const mode = selector.mode;
  let list = [...gaps];
  if (mode === "key") {
    const wanted = selector.value.toUpperCase();
    list = list.filter((gap) => gap.key.toUpperCase() === wanted);
  } else if (mode === "mine" || mode === "assignee") {
    list = list.filter((gap) => matchesSelector(assigneeByKey[gap.key], selector));
  }
  if (facets.level) list = list.filter((gap) => gap.level === facets.level);
  const pillar = facets.pillar;
  if (pillar) list = list.filter((gap) => matchesPillar(gap.pillars, pillar));
  return list;
}

// src/report.ts
var SCHEMA_VERSION = 2;
function toFinding(finding, {
  statusByKey,
  assigneeByKey,
  pillarsByKey: pillarsByKey2 = {}
}) {
  const key = finding.issueKey;
  return {
    key,
    level: finding.level,
    summary: finding.summary,
    status: statusByKey[key] || "",
    browseUrl: finding.url,
    ruleId: finding.ruleId,
    label: finding.ruleLabel,
    detail: finding.detail,
    group: getRuleGroup(finding.ruleId),
    pillars: findingPillars(finding, pillarsByKey2),
    assignee: assigneeByKey[key] || null
  };
}
function tally2(findings) {
  const byLevel = {};
  const byGroup = {};
  for (const finding of findings) {
    byLevel[finding.level] = (byLevel[finding.level] || 0) + 1;
    byGroup[finding.group] = (byGroup[finding.group] || 0) + 1;
  }
  return { total: findings.length, byLevel, byGroup };
}
function tallyTickets(tickets) {
  const byLevel = {};
  for (const ticket of tickets) {
    byLevel[ticket.level] = (byLevel[ticket.level] || 0) + 1;
  }
  return { total: tickets.length, byLevel, byGroup: {} };
}
function buildReport({
  command = "hygiene",
  findings = [],
  tickets = [],
  gaps = [],
  evaluated,
  population,
  selector,
  facets = {},
  config,
  now,
  cache = null
}) {
  const mapped = findings.map((finding) => toFinding(finding, evaluated));
  const mode = selector.mode;
  const rows = command === "tickets" ? tickets : command === "gaps" ? gaps : mapped;
  const counts = command === "tickets" || command === "gaps" ? tallyTickets(rows) : tally2(mapped);
  const report = {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: now.toISOString(),
    source: {
      tool: "initiative-cli",
      command,
      jiraBaseUrl: config.baseUrl,
      project: INITIATIVE_CONFIG.PROJECT_KEY,
      timeZone: INITIATIVE_CONFIG.TIME_ZONE,
      staleStatusDays: INITIATIVE_CONFIG.STALE_STATUS_DAYS,
      cache: cache || { hit: false, fetchedAt: now.toISOString() }
    },
    query: {
      mode,
      assignee: mode === "mine" || mode === "assignee" ? selector.value : null,
      key: mode === "key" ? selector.value : null,
      group: facets.group || null,
      rule: facets.rule || null,
      level: facets.level || null,
      pillar: facets.pillar || null
    },
    scanned: {
      issues: population.total,
      l1: evaluated.classification.l1,
      l2: evaluated.classification.l2,
      excludedEpics: evaluated.classification.excludedEpics,
      capped: population.capped
    },
    counts
  };
  if (command === "tickets") report.tickets = tickets;
  else if (command === "gaps") report.gaps = gaps;
  else report.findings = mapped;
  return report;
}

// src/table.ts
var INDENT = "  ";
function plural2(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}
function groupByIssue(findings) {
  const groups = /* @__PURE__ */ new Map();
  for (const finding of findings) {
    const group = groups.get(finding.key);
    if (group) group.push(finding);
    else groups.set(finding.key, [finding]);
  }
  return groups;
}
function assigneeName2(row) {
  return row.assignee && (row.assignee.name || row.assignee.username) || "Unassigned";
}
function pillarLine(row) {
  const names = row.pillars.length ? row.pillars.join(", ") : "\u2014";
  return `${INDENT}Pillar  ${names}`;
}
function renderHygiene(report) {
  const findings = report.findings ?? [];
  if (!findings.length) return "No hygiene findings.\n";
  const groups = groupByIssue(findings);
  const labelWidth = Math.max(...findings.map((finding) => finding.label.length));
  const lines = [];
  for (const [key, issueFindings] of groups) {
    const first = issueFindings[0];
    lines.push(`${first.level}  ${key}  [${first.status}]  ${first.summary}`);
    lines.push(`${INDENT}${assigneeName2(first)}  ${first.browseUrl}`);
    lines.push(pillarLine(first));
    for (const finding of issueFindings) {
      lines.push(`${INDENT}${finding.label.padEnd(labelWidth)}  ${finding.detail}`);
    }
    lines.push("");
  }
  lines.push(`${plural2(findings.length, "finding")} across ${plural2(groups.size, "issue")}`);
  return `${lines.join("\n")}
`;
}
function renderTickets(report) {
  const tickets = report.tickets ?? [];
  if (!tickets.length) return "No tickets matched.\n";
  const lines = [];
  for (const ticket of tickets) {
    const rag = ticket.programStatus;
    const ragText = rag.label ? `${rag.label} (${rag.color})` : "blank";
    lines.push(`${ticket.level}  ${ticket.key}  [${ticket.status}]  ${ticket.summary}`);
    lines.push(`${INDENT}${assigneeName2(ticket)}  ${ticket.browseUrl}`);
    lines.push(pillarLine(ticket));
    lines.push(`${INDENT}Program Status  ${ragText}`);
    const dates = ticket.dates;
    lines.push(
      `${INDENT}Dates  EAP ${dates.eap || "\u2014"}  GA ${dates.ga || "\u2014"}  Next ${dates.nextMilestone || "\u2014"}`
    );
    lines.push(
      `${INDENT}${plural2(ticket.findingCount, "finding")}${ticket.ruleIds.length ? `  ${ticket.ruleIds.join(", ")}` : ""}`
    );
    lines.push("");
  }
  lines.push(`${plural2(tickets.length, "ticket")}`);
  return `${lines.join("\n")}
`;
}
function renderGaps(report) {
  const gaps = report.gaps ?? [];
  if (!gaps.length) return "No dashboard-only gaps.\n";
  const lines = [];
  for (const gap of gaps) {
    lines.push(`${gap.level}  ${gap.key}  [${gap.status}]  ${gap.summary}`);
    lines.push(`${INDENT}${assigneeName2(gap)}  ${gap.browseUrl}`);
    lines.push(`${INDENT}${gap.reason}`);
    lines.push("");
  }
  lines.push(
    `${plural2(gaps.length, "gap")} across ${plural2(new Set(gaps.map((g) => g.key)).size, "issue")}`
  );
  return `${lines.join("\n")}
`;
}
var VERDICT_LABELS = {
  delivered: "DELIVERED",
  delivered_late: "DELIVERED LATE",
  on_track: "ON TRACK",
  at_risk: "AT RISK",
  unknown: "UNKNOWN"
};
function coneVerdictLine(row) {
  if (!row.verdict) return "No need-by given";
  const label = VERDICT_LABELS[row.verdict];
  const entered = row.needByAsEntered ? ` (entered as ${row.needByAsEntered})` : "";
  const need = `need-by ${row.needBy}${entered}`;
  if (row.verdict !== "at_risk") return `${label}  ${need}`;
  if (row.overdue) return `${label}  ${need}  overdue`;
  if (row.beyondCone) return `${label}  ${need}  beyond the optimistic date`;
  if (row.needsOptimistic) return `${label}  ${need}  needs the optimistic date`;
  return `${label}  ${need}`;
}
function renderCone(report) {
  const rows = report.cone ?? [];
  const lines = [];
  for (const row of rows) {
    lines.push(`${row.key}  [${row.status || "not found"}]  ${row.summary}`);
    lines.push(`${INDENT}${coneVerdictLine(row)}`);
    const fc = row.forecast;
    if (fc) {
      lines.push(
        `${INDENT}Cone  earliest ${fc.earliestEnd || "\u2014"}  average ${fc.averageEnd}  latest ${fc.latestEnd || "\u2014"}`
      );
      lines.push(
        `${INDENT}${fc.completedPoints} of ${fc.totalPoints} points done, ${plural2(fc.ticketCount, "ticket")}`
      );
    } else if (row.state === "delivered") {
      lines.push(`${INDENT}Delivered ${row.deliveredOn || "(no resolution date)"}`);
    } else {
      const due = row.dueDate ? ` Due ${row.dueDate}.` : "";
      lines.push(`${INDENT}${row.reason}${due}`);
    }
    for (const warning of row.warnings) lines.push(`${INDENT}Note  ${warning}`);
    lines.push(`${INDENT}${row.coneUrl}`);
    lines.push("");
  }
  lines.push(plural2(rows.length, "ticket"));
  return `${lines.join("\n")}
`;
}
function renderTable(report) {
  const command = report.source && report.source.command;
  if (command === "tickets") return renderTickets(report);
  if (command === "gaps") return renderGaps(report);
  if (command === "cone") return renderCone(report);
  return renderHygiene(report);
}
var GROUP_LABELS = {
  initiative: "INITIATIVE",
  capability: "CAPABILITY",
  ktlo: "KTLO",
  unclassified: "UNCLASSIFIED"
};
function epicVerdictLine(row) {
  if (!row.group) {
    const detail = row.exclusion?.value ? ` (${row.exclusion.value})` : "";
    return `LEFT OUT  ${row.exclusion?.reason ?? ""}${detail}`;
  }
  const label = GROUP_LABELS[row.group];
  if (row.explanation) return `${label}  ${row.explanation}`;
  if (row.group === "initiative" && !row.chain.length && row.initiativeLabel) {
    return `${label}  label ${row.initiativeLabel}`;
  }
  return label;
}
function renderEpicsTable(report) {
  const lines = [];
  for (const row of report.epics) {
    lines.push(`${row.key}  [${row.status}]  ${row.summary}`);
    lines.push(`${INDENT}${epicVerdictLine(row)}`);
    if (row.chain.length > 1) lines.push(`${INDENT}Chain  ${row.chain.join(" \u2192 ")}`);
    if (row.ktloViaKey && row.dualLinked) lines.push(`${INDENT}KTLO via  ${row.ktloViaKey}`);
    lines.push(`${INDENT}Assignee  ${assigneeName2(row)}`);
    lines.push("");
  }
  const { counts } = report;
  const groups = `${counts.byGroup.initiative} initiative, ${counts.byGroup.capability} capability, ${counts.byGroup.ktlo} KTLO, ${counts.byGroup.unclassified} unclassified`;
  lines.push(
    `${plural2(counts.total, "epic")}: ${groups}. ${counts.incorrectlyMappedPct}% incorrectly mapped (goal ${counts.goalPct}%).`
  );
  if (counts.excluded) lines.push(`${plural2(counts.excluded, "epic")} left out.`);
  return `${lines.join("\n")}
`;
}

// src/run.ts
var EXIT_CLEAN = 0;
var EXIT_FINDINGS = 1;
var EXIT_FAILURE = 2;
var EXIT_INCOMPLETE = 3;
function readPackageVersion() {
  if (true) return "1.0.0";
  const url = new URL("../package.json", import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")).version;
}
function identityFor(me) {
  return me.name || me.emailAddress || me.key || me.accountId || me.displayName || "";
}
function resolveFormat(format, isTty) {
  if (format === "auto") return isTty ? "table" : "json";
  return format;
}
function cacheNote(fresh, fetchedAt) {
  return fresh ? `Note: --fresh reused a result another run fetched at ${fetchedAt}.
` : `Note: Jira data cached at ${fetchedAt}. Pass --fresh to refetch.
`;
}
function errorText(err) {
  const message = typeof err === "object" && err !== null && "message" in err ? err.message : void 0;
  return message || err;
}
async function runL1Suggest({
  client,
  ctx,
  config,
  now,
  selector,
  stdout,
  stderr
}) {
  const onlyKey = selector.mode === "key" ? selector.value : "";
  const population = await fetchL1SuggestPopulation(client, ctx, { onlyKey });
  const report = buildL1SuggestReport({ ...population, ctx, config, now });
  if (onlyKey && !report.l1s.length) {
    stderr(`Note: ${onlyKey} is not an active TPMO Initiative, so the output has no L1s.
`);
  }
  if (population.missingL2Keys.length) {
    stderr(
      `Note: Jira did not return ${population.missingL2Keys.length} linked issue(s): ${population.missingL2Keys.join(", ")}.
`
    );
  }
  stdout(`${JSON.stringify(report, null, 2)}
`);
  return EXIT_CLEAN;
}
async function runEpics({
  client,
  options,
  config,
  env,
  now,
  isTty,
  cache,
  stdout,
  stderr
}) {
  const startDate = scanStartDate(now);
  const targets = options.epicsTargets;
  const fetched = await fetchEpics(client, targets, {
    startDate,
    epicLinkField: env["JIRA_EPIC_LINK_FIELD"] || DEFAULT_EPIC_LINK_FIELD
  });
  const graph = await buildParentGraph(client, walkSeeds(fetched, startDate));
  const namedKeys = new Set(targets.filter((t) => t.kind === "key").map((t) => t.value));
  const rows = classifyEpics({
    fetched,
    graph,
    startDate,
    config,
    includeExcluded: options.includeExcluded,
    namedKeys
  });
  const report = buildEpicsReport({
    rows,
    targets,
    includeExcluded: options.includeExcluded,
    notFound: fetched.notFound,
    warnings: fetched.warnings,
    config,
    now,
    startDate,
    cache: cache()
  });
  for (const warning of report.warnings) stderr(`Note: ${warning}
`);
  if (report.notFound.length) {
    stderr(`Note: Jira did not return ${report.notFound.join(", ")}.
`);
  }
  const format = resolveFormat(options.format, isTty);
  if (format === "table" && report.source.cache.hit) {
    stderr(cacheNote(options.fresh, report.source.cache.fetchedAt));
  }
  stdout(format === "table" ? renderEpicsTable(report) : `${JSON.stringify(report, null, 2)}
`);
  return hasEpicGaps(report) ? EXIT_FINDINGS : EXIT_CLEAN;
}
function localDay(now) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
async function runConeAdd({
  options,
  env,
  readFile: readFile2,
  writeFile: writeFile2,
  now,
  json,
  stdout,
  stderr
}) {
  const add = options.coneAdd;
  const fail = (message) => {
    stderr(renderFailure({ code: "invalid_input", message }, json));
    return EXIT_FAILURE;
  };
  if (!readFile2 || !writeFile2) return fail("--add-* needs a way to read and write files.");
  let existingText = null;
  try {
    existingText = await readFile2(options.coneInput);
  } catch (err) {
    if (err?.code !== "ENOENT") {
      return fail(`Could not read ${options.coneInput}.`);
    }
    existingText = null;
  }
  const existing = readExisting(existingText);
  if (existing.ok === false) return fail(`${options.coneInput}: ${existing.message}`);
  let resultText;
  try {
    resultText = await readFile2(add.path);
  } catch {
    return fail(`Could not read the result file ${add.path}.`);
  }
  const result2 = parseSearchResult(resultText);
  if (result2.ok === false) return fail(`${add.path}: ${result2.message}`);
  const outcome = addToInput({
    existing: existing.input,
    kind: add.kind,
    result: result2,
    keys: options.coneTargets.map((target) => target.key),
    ...env["JIRA_EPIC_LINK_FIELD"] && { epicLinkField: env["JIRA_EPIC_LINK_FIELD"] },
    now
  });
  if (outcome.ok === false) return fail(outcome.message);
  try {
    await writeFile2(options.coneInput, `${JSON.stringify(outcome.input)}
`);
  } catch {
    return fail(`Could not write ${options.coneInput}.`);
  }
  const problem = staleInputProblem(
    Date.parse(outcome.input.fetchedAt),
    now.getTime(),
    cacheTtlMs(env)
  );
  stdout(
    `Added ${outcome.summary} to ${options.coneInput}.${problem ? ` Note: the file is already stale (read ${outcome.input.fetchedAt}); delete the file and read everything again before the forecast (adding keeps the oldest time).` : ""}
`
  );
  return EXIT_CLEAN;
}
async function runConeFromInput({
  options,
  env,
  readFile: readFile2,
  now,
  isTty,
  json,
  stdout,
  stderr
}) {
  const fail = (code, message) => {
    stderr(renderFailure({ code, message }, json));
    return EXIT_FAILURE;
  };
  if (!readFile2) return fail("invalid_input", "--input needs a way to read files.");
  let text;
  try {
    text = await readFile2(options.coneInput);
  } catch {
    return fail("invalid_input", `Could not read the --input file ${options.coneInput}.`);
  }
  const parsed = parseConeInput(text);
  if (parsed.ok === false) return fail(parsed.code, parsed.message);
  const stale = staleInputProblem(parsed.fetchedAtMs, now.getTime(), cacheTtlMs(env));
  if (stale) return fail("stale_input", stale);
  const baseUrl = (options.baseUrlOverride || env["JIRA_BASE_URL"] || parsed.baseUrl).replace(
    /\/+$/,
    ""
  );
  const config = {
    baseUrl,
    token: "",
    email: "",
    authType: "bearer",
    authorization: "",
    searchVersion: "2",
    fieldIds: {},
    secrets: []
  };
  const needs = [];
  const results = await coneResultsFromSource(
    createInputTreeSource(parsed.input, needs),
    options.coneTargets,
    config,
    localDay(now)
  );
  const report = buildConeReport({ results, config, now, needs });
  const asTable = resolveFormat(options.format, isTty) === "table";
  stdout(
    asTable ? renderTable({ source: report.source, cone: report.cone }) : `${JSON.stringify(report, null, 2)}
`
  );
  if (needs.length) {
    if (asTable) {
      stderr(
        `Incomplete: the --input file lacks ${needs.map((n) => `${n.kind} ${n.key}`).join(", ")}. Run again with --json for the list to add.
`
      );
    }
    return EXIT_INCOMPLETE;
  }
  return hasMisses(results) ? EXIT_FINDINGS : EXIT_CLEAN;
}
async function run({
  argv,
  env = {},
  fetchImpl,
  sleep,
  cacheStore,
  readFile: readFile2,
  writeFile: writeFile2,
  stdout,
  stderr,
  now = /* @__PURE__ */ new Date(),
  isTty = false
}) {
  const parsed = parseArgs(argv);
  if (parsed.ok === false) {
    stderr(renderFailure(usageFailure(findCommand(argv), parsed.message), hasJsonFlag(argv)));
    return EXIT_FAILURE;
  }
  const { options } = parsed;
  if (options.help) {
    stdout(renderCommandHelp(options.command));
    return EXIT_CLEAN;
  }
  if (options.version) {
    stdout(renderVersion(readPackageVersion()));
    return EXIT_CLEAN;
  }
  const json = hasJsonFlag(argv);
  if (options.command === "cone" && options.coneAdd) {
    return await runConeAdd({ options, env, readFile: readFile2, writeFile: writeFile2, now, json, stdout, stderr });
  }
  if (options.command === "cone" && options.coneInput) {
    return await runConeFromInput({ options, env, readFile: readFile2, now, isTty, json, stdout, stderr });
  }
  const configResult = readJiraConfig(env, options.baseUrlOverride, options.command);
  if (configResult.ok === false) {
    stderr(renderFailure(configResult, json));
    return EXIT_FAILURE;
  }
  const config = configResult.config;
  const epicLinkField = env["JIRA_EPIC_LINK_FIELD"];
  if (options.command === "epics" && epicLinkField && !EPIC_LINK_FIELD_PATTERN.test(epicLinkField)) {
    stderr(
      renderFailure(
        usageFailure(
          "epics",
          `JIRA_EPIC_LINK_FIELD must be a custom field id like customfield_13721, got ${epicLinkField}.`
        ),
        json
      )
    );
    return EXIT_FAILURE;
  }
  try {
    const jira = createJiraClient({
      config,
      ...fetchImpl && { fetchImpl },
      ...sleep && { sleep }
    });
    const ttlMs = cacheTtlMs(env);
    const wrapped = cacheStore && ttlMs > 0 ? withCache(jira, {
      store: cacheStore,
      ttlMs,
      fresh: options.fresh,
      baseUrl: config.baseUrl,
      authorization: config.authorization,
      version: readPackageVersion(),
      now: () => Date.now(),
      ...sleep && { sleep }
    }) : null;
    const client = wrapped ? wrapped.client : jira;
    const cacheInfo = () => wrapped ? wrapped.info() : null;
    if (options.command === "cone") {
      const results = await fetchConeResults(client, options.coneTargets, config, localDay(now));
      const report2 = buildConeReport({ results, config, now, cache: cacheInfo() });
      const coneFormat = resolveFormat(options.format, isTty);
      if (coneFormat === "table" && report2.source.cache.hit) {
        stderr(cacheNote(options.fresh, report2.source.cache.fetchedAt));
      }
      stdout(
        coneFormat === "table" ? renderTable({ source: report2.source, cone: report2.cone }) : `${JSON.stringify(report2, null, 2)}
`
      );
      return hasMisses(results) ? EXIT_FINDINGS : EXIT_CLEAN;
    }
    if (options.command === "epics") {
      return await runEpics({
        client,
        options,
        config,
        env,
        now,
        isTty,
        cache: cacheInfo,
        stdout,
        stderr
      });
    }
    const selector = { ...options.selector };
    if (selector.mode === "mine") {
      const me = await client.myself();
      selector.me = jiraUserIdentity(me);
      selector.value = identityFor(me);
      if (!selector.me) {
        stderr(
          renderFailure(
            {
              code: "identity_unavailable",
              message: "Jira did not return an identity for these credentials."
            },
            json
          )
        );
        return EXIT_FAILURE;
      }
    }
    const ctx = buildContext(config.fieldIds, now);
    if (options.command === "l1-suggest") {
      return await runL1Suggest({ client, ctx, config, now, selector, stdout, stderr });
    }
    const population = await fetchPopulation(client, ctx);
    const evaluated = evaluatePopulation(population.issues, ctx, { jiraBaseUrl: config.baseUrl });
    const facets = {
      group: options.group,
      rule: options.rule,
      level: options.level,
      pillar: options.pillar
    };
    const command = options.command;
    let findings = [];
    let tickets = [];
    let gaps = [];
    if (command === "tickets") {
      tickets = filterTickets(
        buildTickets({
          issuesWithLevel: evaluated.issuesWithLevel,
          findings: evaluated.findings,
          statusByKey: evaluated.statusByKey,
          assigneeByKey: evaluated.assigneeByKey,
          fieldIds: config.fieldIds,
          pillarsByKey: evaluated.pillarsByKey,
          ctx,
          jiraBaseUrl: config.baseUrl
        }),
        selector,
        { assigneeByKey: evaluated.assigneeByKey, facets }
      );
    } else if (command === "gaps") {
      gaps = filterGaps(
        buildGaps({
          issuesWithLevel: evaluated.issuesWithLevel,
          statusByKey: evaluated.statusByKey,
          assigneeByKey: evaluated.assigneeByKey,
          pillarsByKey: evaluated.pillarsByKey,
          ctx,
          jiraBaseUrl: config.baseUrl,
          now
        }),
        selector,
        { assigneeByKey: evaluated.assigneeByKey, facets }
      );
    } else {
      findings = filterFindings(evaluated.findings, selector, {
        assigneeByKey: evaluated.assigneeByKey,
        pillarsByKey: evaluated.pillarsByKey,
        facets
      });
    }
    const report = buildReport({
      command,
      findings,
      tickets,
      gaps,
      evaluated,
      population,
      selector,
      facets,
      config,
      now,
      cache: cacheInfo()
    });
    if (population.capped) {
      stderr(
        `Note: the scan stopped at ${population.matched} issues, so some of TPMO was not evaluated.
`
      );
    }
    if (selector.mode === "key" && !Object.hasOwn(evaluated.statusByKey, selector.value.toUpperCase())) {
      stderr(
        `Note: ${selector.value} was not in the scanned population, so "no findings" does not mean it is clean.
`
      );
    }
    const format = resolveFormat(options.format, isTty);
    if (format === "table" && report.source.cache.hit) {
      stderr(cacheNote(options.fresh, report.source.cache.fetchedAt));
    }
    stdout(format === "table" ? renderTable(report) : `${JSON.stringify(report, null, 2)}
`);
    return command === "tickets" ? EXIT_CLEAN : report.counts.total > 0 ? EXIT_FINDINGS : EXIT_CLEAN;
  } catch (err) {
    const message = redactSecrets(errorText(err), config.secrets);
    stderr(renderFailure({ code: "request_failed", message }, json));
    return EXIT_FAILURE;
  }
}

// bin/initiative.js
process.exitCode = await run({
  argv: process.argv.slice(2),
  env: process.env,
  cacheStore: createFileStore({ fs, dir: cacheDir(process.env, homedir()), pid: process.pid }),
  readFile: (path) => fs.readFile(path, "utf8"),
  writeFile: (path, text) => fs.writeFile(path, text),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  isTty: Boolean(process.stdout.isTTY)
});
