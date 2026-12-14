const EARTH_RADIUS_M = 6_371_000;

// 超过这个精度通常已经退化成基站/网络定位。它可以说明“大概在哪”，但不适合画路线。
export const MAX_ROUTE_ACCURACY_M = 160;
export const MAX_ROUTE_GAP_MS = 3 * 60_000;
export const MAX_ROUTE_SPEED_MPS = 45;
const MIN_STAY_MS = 3 * 60_000;

export function distanceMeters(a, b) {
  const r = Math.PI / 180;
  const dy = (b.lat - a.lat) * r;
  const dx = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r);
  return Math.hypot(dx, dy) * EARTH_RADIUS_M;
}

function validPoint(p) {
  return (
    p?.lat != null && p?.lng != null && p?.ts != null &&
    Number.isFinite(Number(p?.lat)) &&
    Math.abs(Number(p.lat)) <= 90 &&
    Number.isFinite(Number(p?.lng)) &&
    Math.abs(Number(p.lng)) <= 180 &&
    Number.isFinite(Number(p?.ts))
  );
}

function routeAccuracy(p) {
  if (p.acc == null || p.acc === '') return null;
  const acc = Number(p.acc);
  return Number.isFinite(acc) && acc >= 0 ? acc : null;
}

function isRouteGrade(p) {
  const acc = routeAccuracy(p);
  // 未知精度不能当作 0 米的精确点参与连线，原始数据仍保留。
  return acc != null && acc <= MAX_ROUTE_ACCURACY_M;
}

function jumpLimit(prev, cur) {
  const dt = Math.max(0.001, (cur.ts - prev.ts) / 1000);
  // 短周期容许精度噪声，长周期按约 160 km/h 放宽；不能放过一秒内百米的跳点。
  const acc = (routeAccuracy(prev) ?? 30) + (routeAccuracy(cur) ?? 30);
  return Math.max(60, dt * MAX_ROUTE_SPEED_MPS + acc);
}

function removeInaccurateDetours(points) {
  // 较差定位只有在前后都有更精确、相互吻合的位置作证时才舍弃，不能凭“回到原地”删掉真实往返。
  // 比较的是相对精度。室内 30 米的稳定点也能否定夹在中间的 125 米跳点；
  // 较差的一串点不能互相充当“精确”佐证，因此按精度分档寻找前后锚点。
  const grades = [15, 20, 25, 30, 40, 50];
  const nextGood = grades.map((accuracy) => {
    const nextAt = new Array(points.length);
    let next = null;
    for (let i = points.length - 1; i >= 0; i--) {
      nextAt[i] = next;
      if (points[i].acc <= accuracy) next = points[i];
    }
    return nextAt;
  });
  const previous = grades.map(() => null);
  return points.filter((p, i) => {
    const grade = grades.findLastIndex((accuracy) => accuracy <= p.acc / 2);
    const prev = grade >= 0 ? previous[grade] : null;
    const after = grade >= 0 ? nextGood[grade][i] : null;
    const contradicted = prev && after && p.acc >= 30 &&
      p.acc >= Math.max(prev.acc, after.acc) * 2 &&
      p.ts - prev.ts <= 90_000 && after.ts - p.ts <= 90_000 &&
      distanceMeters(prev, after) <= Math.max(40, prev.acc + after.acc) &&
      distanceMeters(prev, p) > Math.max(55, p.acc * 0.75, prev.acc * 3) &&
      distanceMeters(after, p) > Math.max(55, p.acc * 0.75, after.acc * 3);
    grades.forEach((accuracy, index) => { if (p.acc <= accuracy) previous[index] = p; });
    return !contradicted;
  });
}

function weightedCenter(points) {
  let lat = 0, lng = 0, weights = 0;
  points.forEach((p, i) => {
    // 按覆盖时间而非回调次数计权：一串缓存坐标不能压过稀疏的精确定位。
    const before = i ? p.ts - points[i - 1].ts : 0;
    const after = i + 1 < points.length ? points[i + 1].ts - p.ts : 0;
    const support = Math.max(1000, Math.min(60_000, (before + after) / 2));
    const w = support / Math.max(10, p.acc) ** 2;
    lat += p.lat * w;
    lng += p.lng * w;
    weights += w;
  });
  return { lat: lat / weights, lng: lng / weights };
}

function movementEvidence(points) {
  return points.map((p, i) => {
    if (!(p.acc <= 30 && p.spd != null && p.spd >= 1)) return false;
    // 缓存定位可能带着旧速度。至少有两个相隔一段时间、坐标确实变化的精确点才据此打断停留。
    for (let j = i - 1; j >= 0 && p.ts - points[j].ts <= 45_000; j--) {
      const prev = points[j];
      if (p.ts - prev.ts >= 15_000 && prev.acc <= 30 && prev.spd != null && prev.spd >= 1 &&
          distanceMeters(prev, p) > Math.max(15, prev.acc + p.acc)) return true;
    }
    for (let j = i + 1; j < points.length && points[j].ts - p.ts <= 45_000; j++) {
      const next = points[j];
      if (next.ts - p.ts >= 15_000 && next.acc <= 30 && next.spd != null && next.spd >= 1 &&
          distanceMeters(next, p) > Math.max(15, next.acc + p.acc)) return true;
    }
    return false;
  });
}

function findStays(points, sampleIntervalMs) {
  const visits = [];
  const moving = movementEvidence(points);
  // 低频定时采样可以证明同地停留，但不据此补画低频采样之间的路线。
  const maxGap = Math.max(MAX_ROUTE_GAP_MS, Math.min(10 * 60_000, sampleIntervalMs * 1.5));
  for (let i = 0; i < points.length;) {
    const anchor = points[i];
    if (moving[i]) { i++; continue; }
    let j = i + 1;
    for (; j < points.length; j++) {
      const p = points[j], prev = points[j - 1];
      const gap = p.ts - prev.ts;
      const radius = Math.min(90, Math.max(40, anchor.acc * 1.25, p.acc * 1.25));
      // 空间范围始终参照固定锚点，避免把缓慢行进或绕圈按相邻点串成“停留”。
      if (gap > maxGap || (p.breakBefore && gap <= MAX_ROUTE_GAP_MS) ||
          moving[j] || distanceMeters(anchor, p) > radius) break;
    }
    if (j - i >= 3 && points[j - 1].ts - anchor.ts >= MIN_STAY_MS) {
      const samples = points.slice(i, j);
      visits.push({ fromIndex: i, toIndex: j - 1, samples, ...weightedCenter(samples),
        start: anchor.ts, end: points[j - 1].ts });
      i = j;
    } else i++;
  }

  const groups = [];
  for (const visit of visits) {
    // 同地多次停留只共用地图标记；每个时间段独立保存，离开和断档不计入合计时长。
    let group = groups.find((g) => distanceMeters(g.anchor, visit) <= 40);
    if (!group) {
      group = { anchor: visit, visits: [] };
      groups.push(group);
    }
    group.visits.push(visit);
  }
  return groups.map((group) => {
    const initialCenter = weightedCenter(group.visits.flatMap((v) => v.samples));
    const merged = [];
    for (const visit of group.visits) {
      const prev = merged[merged.length - 1];
      let stillHere = prev && visit.start - prev.end <= MAX_ROUTE_GAP_MS;
      if (stillHere) {
        for (let i = prev.toIndex + 1; i <= visit.fromIndex; i++) {
          const p = points[i];
          if (p.breakBefore || distanceMeters(initialCenter, p) > Math.min(90, Math.max(40, p.acc * 1.25))) {
            stillHere = false;
            break;
          }
        }
      }
      if (stillHere) {
        // 没有离开或断档证据的短暂抖动不算“又到访一次”；真实离开和长断档仍分开。
        prev.end = visit.end;
        prev.toIndex = visit.toIndex;
        prev.samples = points.slice(prev.fromIndex, prev.toIndex + 1);
      } else merged.push({ ...visit });
    }
    const samples = merged.flatMap((v) => v.samples);
    const center = weightedCenter(samples);
    const distances = samples.map((p) => distanceMeters(center, p)).sort((a, b) => a - b);
    const accuracies = samples.map((p) => p.acc).sort((a, b) => a - b);
    for (const v of merged) {
      for (let i = v.fromIndex; i <= v.toIndex; i++) {
        points[i] = { ...points[i], ...center, _stay: v.start };
      }
    }
    return { ...center,
      radius: Math.min(120, Math.max(35, distances[Math.floor(distances.length * 0.8)] + accuracies[Math.floor(accuracies.length / 2)])),
      durationMs: merged.reduce((n, v) => n + v.end - v.start, 0),
      visits: merged.map(({ start, end }) => ({ start, end })),
    };
  });
}

function splitRuns(points) {
  const runs = [];
  let run = [];
  for (const p of points) {
    if (run.length && p.breakBefore) {
      runs.push(run);
      run = [];
    }
    run.push(p);
  }
  if (run.length) runs.push(run);
  return runs;
}

function thinRun(run) {
  if (run.length <= 2) return run;
  const out = [run[0]];
  for (let i = 1; i < run.length - 1; i++) {
    const p = run[i];
    const last = out[out.length - 1];
    // 行进中约每 25 米留一点；停留时每 90 秒留一点，足够表达停留时长而不画毛线团。
    if (p._stay !== run[i - 1]._stay || p._stay !== run[i + 1]._stay ||
        distanceMeters(last, p) >= 25 || p.ts - last.ts >= 90_000) out.push(p);
  }
  const last = run[run.length - 1];
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}

function capRuns(runs, maxPoints) {
  const total = runs.reduce((n, r) => n + r.length, 0);
  if (total <= maxPoints) return { runs, decimated: false };
  const stride = Math.ceil(total / maxPoints);
  const out = runs.map((run) => {
    if (run.length <= 2) return run;
    const kept = [run[0]];
    for (let i = 1; i < run.length - 1; i++) {
      if (i % stride === 0 || run[i]._stay !== run[i - 1]._stay || run[i]._stay !== run[i + 1]._stay) kept.push(run[i]);
    }
    kept.push(run[run.length - 1]);
    return kept;
  });
  return { runs: out, decimated: true };
}

/**
 * 把原始定位变成“宁可断开，也不乱连”的可展示轨迹。
 *
 * - 网络/基站级粗定位不参与路线；
 * - 短时跳出去又跳回来的整段视为漂移；
 * - 无法证明连续的远跳保留端点，但在端点前断线；
 * - 最后再按距离/时间抽稀，保留每个真实断点。
 */
export function cleanTrack(rawPoints, maxPoints = 1200, { sampleIntervalMs = 60_000 } = {}) {
  const normalized = rawPoints
    .filter(validPoint)
    .map((p) => ({
      lat: Number(p.lat),
      lng: Number(p.lng),
      acc: routeAccuracy(p),
      ts: Math.round(Number(p.ts)),
      spd: p.spd != null && Number.isFinite(Number(p.spd)) && Number(p.spd) >= 0 ? Number(p.spd) : null,
      breakBefore: false,
    }))
    .sort((a, b) => a.ts - b.ts || (a.acc ?? Infinity) - (b.acc ?? Infinity));

  const routeGrade = removeInaccurateDetours(normalized.filter(isRouteGrade));
  let filtered = rawPoints.length - routeGrade.length;
  const accepted = [];

  for (let i = 0; i < routeGrade.length; i++) {
    const cur = routeGrade[i];
    const prev = accepted[accepted.length - 1];
    if (!prev) {
      accepted.push({ ...cur, breakBefore: true });
      continue;
    }
    if (cur.ts <= prev.ts) {
      filtered++;
      continue;
    }

    const gap = cur.ts - prev.ts;
    const jump = distanceMeters(prev, cur);
    const implausible = gap <= MAX_ROUTE_GAP_MS && jump > jumpLimit(prev, cur);

    if (implausible) {
      // 漂移经常不是一个点，而是十几秒的一小串。向前找两分钟：若很快回到上一可信位置，
      // 整串都丢掉；否则把当前位置当作新段起点，绝不画跨区直线。
      let returnedAt = -1;
      const returnRadius = Math.max(140, (routeAccuracy(prev) ?? 30) * 3);
      for (let j = i + 1; j < routeGrade.length && routeGrade[j].ts - cur.ts <= 120_000; j++) {
        if (distanceMeters(prev, routeGrade[j]) <= returnRadius) {
          returnedAt = j;
          break;
        }
      }
      if (returnedAt >= 0) {
        filtered += returnedAt - i;
        i = returnedAt - 1;
        continue;
      }
    }

    accepted.push({
      ...cur,
      breakBefore: gap > MAX_ROUTE_GAP_MS || implausible,
    });
  }

  // 停留识别必须在抽稀之前完成；否则长停留会因删点产生假断档，移动又会掩盖途中停留。
  const stays = findStays(accepted, sampleIntervalMs);
  const thinnedRuns = splitRuns(accepted).map(thinRun);
  const capped = capRuns(thinnedRuns, maxPoints);
  const points = [];
  for (const run of capped.runs) {
    run.forEach((p, i) => points.push({ lat: p.lat, lng: p.lng, acc: p.acc, ts: p.ts, breakBefore: i === 0 }));
  }

  return {
    points,
    stays,
    total: rawPoints.length,
    filtered,
    segments: capped.runs.length,
    decimated: capped.decimated || points.length < accepted.length,
    quality: points.length >= 2 ? 'route' : points.length === 1 ? 'single' : 'poor',
  };
}

function sourceScore(points) {
  if (!points.length) return -Infinity;
  const reliable = points.filter(isRouteGrade);
  if (!reliable.length) return 0;
  const ratio = reliable.length / points.length;
  const coverageBuckets = new Set(reliable.map((p) => Math.floor(Number(p.ts) / (15 * 60_000)))).size;
  // 覆盖时段优先，点数到 1500 后收益封顶；大量粗定位不能靠数量碾压质量好的来源。
  return coverageBuckets * 100 + Math.min(reliable.length, 1500) * (0.25 + ratio * 0.75);
}

export function selectTrackDevice(byDevice, preferred = null) {
  if (preferred && byDevice.has(preferred) && byDevice.get(preferred).length) return preferred;
  let best = null;
  let bestScore = -Infinity;
  for (const [deviceId, points] of byDevice) {
    const score = sourceScore(points);
    if (score > bestScore) {
      best = deviceId;
      bestScore = score;
    }
  }
  return best;
}
