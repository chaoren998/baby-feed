// 途途成长日记 · Scriptable 睡眠时间轴
// 在 Scriptable 中运行可预览示例或连接真实记录。建议添加中号小组件。
// 小组件参数：demo 使用示例；live 使用已保存的连接。留空自动选择。
// API Key 只保存在 iPhone 的 Scriptable Keychain 中。

const SLEEP_WIDGET = {
  appName: "途途成长日记",
  baseUrl: "https://154.8.237.238",
  targetMinutes: 14 * 60,
  refreshMinutes: 15,
  cacheMinutes: 60,
  connectionKey: "tutu.sleep-widget.connection.v1",
};

function beijingDay(timestamp) {
  return new Date(timestamp + 8 * 3600000).toISOString().slice(0, 10);
}

function dayStartTimestamp(date) {
  return Date.parse(date + "T00:00:00+08:00");
}

function beijingClock(timestamp) {
  const date = new Date(timestamp + 8 * 3600000);
  return String(date.getUTCHours()).padStart(2, "0") + ":" + String(date.getUTCMinutes()).padStart(2, "0");
}

function sleepDuration(minutes) {
  const total = Math.max(0, Math.floor(minutes));
  const hours = Math.floor(total / 60), remainder = total % 60;
  return hours ? hours + "时" + (remainder ? remainder + "分" : "") : total + "分";
}

function mergeSleepIntervals(intervals) {
  const sorted = intervals.filter(item => Number.isFinite(item.start) && Number.isFinite(item.end) && item.end > item.start)
    .map(item => ({ start: item.start, end: item.end }))
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const merged = [];
  for (const interval of sorted) {
    const last = merged[merged.length - 1];
    if (last && interval.start <= last.end) last.end = Math.max(last.end, interval.end);
    else merged.push(interval);
  }
  return merged;
}

function createSleepModel(snapshot) {
  const start = dayStartTimestamp(snapshot.date), end = start + 24 * 3600000;
  const now = Math.min(Math.max(snapshot.asOf, start), end);
  const clip = (a, b) => ({ start: Math.max(Date.parse(a), start), end: Math.min(Date.parse(b), now, end) });
  const completed = mergeSleepIntervals(snapshot.summary.segments.map(segment => clip(segment.segmentStart, segment.segmentEnd)));
  const active = mergeSleepIntervals(snapshot.ongoing.filter(row => row.sleepStartTime && !row.sleepEndTime)
    .map(row => clip(row.sleepStartTime, new Date(now).toISOString())));
  const intervals = mergeSleepIntervals(completed.concat(active));
  const totalMinutes = Math.floor(intervals.reduce((sum, item) => sum + item.end - item.start, 0) / 60000);
  const activeMinutes = Math.floor(active.reduce((sum, item) => sum + item.end - item.start, 0) / 60000);
  return {
    date: snapshot.date, dayStart: start, asOf: now, completed, active, intervals,
    totalMinutes, activeMinutes, count: intervals.length,
    progress: Math.min(totalMinutes / SLEEP_WIDGET.targetMinutes, 1),
    remainingMinutes: Math.max(SLEEP_WIDGET.targetMinutes - totalMinutes, 0),
    reached: totalMinutes >= SLEEP_WIDGET.targetMinutes,
    babyName: snapshot.babyName || "宝宝", demo: Boolean(snapshot.demo), cached: Boolean(snapshot.cached),
  };
}

function demoSleepSnapshot(date) {
  const start = dayStartTimestamp(date), at = hours => new Date(start + hours * 3600000).toISOString();
  return {
    date, babyName: "途途", demo: true, asOf: start + 16.5 * 3600000,
    summary: { segments: [
      { segmentStart: at(0), segmentEnd: at(7 + 20 / 60) },
      { segmentStart: at(9.5), segmentEnd: at(11) },
    ] },
    ongoing: [{ sleepStartTime: at(14), sleepEndTime: null }],
  };
}

function sleepPalette() {
  const color = (light, dark) => Color.dynamic(new Color(light), new Color(dark));
  return {
    background: color("FDF6EE", "241D18"), ink: color("33261E", "F5ECE4"),
    muted: color("7A6659", "C9B7A7"), soft: color("F0E0D2", "4B3D33"),
    track: color("EADFD5", "54473D"), future: color("F5EDE5", "332A23"),
    sleep: color("8F6F9D", "B79CC4"), active: color("F27457", "F5876B"),
  };
}

function createSleepImage(model, family) {
  const small = family === "small", large = family === "large";
  const width = small ? 158 : 340, height = large ? 354 : 158;
  const ctx = new DrawContext();
  ctx.size = new Size(width, height); ctx.opaque = true; ctx.respectScreenScale = true;
  const colors = sleepPalette();
  const fill = (x, y, w, h, color) => { if (w <= 0 || h <= 0) return; ctx.setFillColor(color); ctx.fillRect(new Rect(x, y, w, h)); };
  const label = (text, x, y, w, size, color, bold, right) => {
    ctx.setFont(bold ? Font.boldSystemFont(size) : Font.systemFont(size)); ctx.setTextColor(color);
    if (right) ctx.setTextAlignedRight(); else ctx.setTextAlignedLeft();
    ctx.drawTextInRect(text, new Rect(x, y, w, size * 1.4));
  };
  const timeline = (y, h, labels) => {
    const x = 16, span = width - 32, scale = span / 86400000;
    fill(x, y, span, h, colors.track);
    const futureX = x + (model.asOf - model.dayStart) * scale;
    fill(futureX, y, x + span - futureX, h, colors.future);
    for (const interval of model.completed) fill(x + (interval.start - model.dayStart) * scale, y, (interval.end - interval.start) * scale, h, colors.sleep);
    for (const interval of model.active) fill(x + (interval.start - model.dayStart) * scale, y, Math.max(1, (interval.end - interval.start) * scale), h, colors.active);
    fill(Math.min(x + span - 1, futureX), y - 3, 1, h + 6, colors.ink);
    for (const hour of labels) {
      const position = x + span * hour / 24;
      const labelWidth = hour === 24 ? 19 : 22;
      const labelX = hour === 0 ? position : hour === 24 ? position - labelWidth : position - labelWidth / 2;
      label(String(hour).padStart(2, "0"), labelX, y + h + 4, labelWidth, 9, colors.muted, false, false);
    }
  };
  fill(0, 0, width, height, colors.background);
  const status = model.demo ? "示例 16:30" : (model.cached ? "缓存 " : "更新 ") + beijingClock(model.asOf);
  if (small) {
    label("今日睡眠", 14, 12, 85, 12, colors.ink, true);
    label(model.demo ? "示例" : model.date.slice(5).replace("-", "/"), 99, 13, 45, 9, colors.muted, false, true);
    label(sleepDuration(model.totalMinutes), 14, 35, 134, 26, colors.ink, true);
    label("目标 14小时", 14, 69, 130, 10, colors.muted);
    fill(14, 88, 130, 4, colors.soft); fill(14, 88, 130 * model.progress, 4, colors.sleep);
    label(model.reached ? "已达到目标" : "还差 " + sleepDuration(model.remainingMinutes), 14, 99, 130, 11, colors.sleep, true);
    timeline(126, 8, [0, 12, 24]);
  } else {
    label("途途成长日记 · 睡眠", 16, 11, 210, 11, colors.ink, true);
    label(status, 227, 12, 97, 9, colors.muted, false, true);
    label("今日累计" + (model.active.length ? " · 含进行中" : ""), 16, 35, 205, 10, colors.muted);
    label(sleepDuration(model.totalMinutes), 16, 48, 204, 29, colors.ink, true);
    label("目标 14小时", 215, 41, 109, 10, colors.muted, false, true);
    label(model.reached ? "已达到目标" : "还差 " + sleepDuration(model.remainingMinutes), 202, 59, 122, 12, colors.sleep, true, true);
    fill(16, 87, 308, 4, colors.soft); fill(16, 87, 308 * model.progress, 4, colors.sleep);
    timeline(105, 12, [0, 6, 12, 18, 24]);
    const current = model.active.length ? "正在睡 " + sleepDuration(model.activeMinutes) : model.count ? model.count + "段睡眠" : "今天暂无睡眠记录";
    label(current, 16, 139, 166, 10, model.active.length ? colors.active : colors.muted);
    fill(197, 142, 5, 5, colors.sleep); label("已结束", 205, 138, 40, 9, colors.muted);
    fill(252, 142, 5, 5, colors.active); label("进行中", 260, 138, 45, 9, colors.muted);
    if (large) {
      fill(16, 163, 308, 1, colors.soft);
      label(model.babyName + " · " + Number(model.date.slice(5, 7)) + "月" + Number(model.date.slice(8, 10)) + "日", 16, 178, 260, 12, colors.ink, true);
      const recent = model.intervals.slice(-4).reverse();
      recent.forEach((interval, index) => {
        const ongoing = model.active.some(item => item.end === interval.end && item.start < interval.end);
        label(beijingClock(interval.start) + " — " + (ongoing ? "进行中" : beijingClock(interval.end)), 16, 208 + index * 28, 170, 11, colors.muted);
        label(sleepDuration((interval.end - interval.start) / 60000), 202, 208 + index * 28, 122, 11, colors.ink, false, true);
      });
      label("空白仅代表未记录 · 点击查看时间轴", 16, 330, 300, 9, colors.muted);
    }
  }
  return ctx.getImage();
}

function makeSleepWidget(model, family, baseUrl, babyId) {
  const widget = new ListWidget(); widget.setPadding(0, 0, 0, 0);
  widget.backgroundImage = createSleepImage(model, family);
  widget.refreshAfterDate = new Date(Date.now() + SLEEP_WIDGET.refreshMinutes * 60000);
  widget.url = baseUrl + "/timeline?date=" + encodeURIComponent(model.date) + (babyId ? "&babyId=" + encodeURIComponent(babyId) : "");
  return widget;
}

function validBaseUrl(value) {
  const trimmed = String(value || "").trim().replace(/\/+$/, "");
  if (!/^https:\/\/[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(trimmed)) throw new Error("请输入 HTTPS 网址，不包含页面路径");
  return trimmed;
}

async function fetchSleepJson(connection, path) {
  const request = new Request(connection.baseUrl + path);
  request.method = "GET"; request.timeoutInterval = 12;
  request.headers = { Authorization: "Bearer " + connection.apiKey, Accept: "application/json" };
  const data = await request.loadJSON();
  const code = request.response && request.response.statusCode;
  if (!code || code < 200 || code >= 300) {
    const error = new Error(code === 401 ? "API Key 无效或已过期，请重新配置" : code === 403 || code === 404 ? "当前账号无法读取该宝宝，请重新配置" : "记录读取失败，请稍后重试");
    error.statusCode = code; throw error;
  }
  return data;
}

async function configureSleepConnection() {
  const alert = new Alert(); alert.title = "连接途途成长日记";
  alert.message = "先在应用“设置 → API Key 管理”创建专用密钥。密钥只保存在本机。";
  alert.addTextField("HTTPS 网址", SLEEP_WIDGET.baseUrl); alert.addSecureTextField("API Key（bfk_开头）", "");
  alert.addAction("连接"); alert.addCancelAction("取消");
  if (await alert.presentAlert() < 0) return null;
  const connection = { baseUrl: validBaseUrl(alert.textFieldValue(0)), apiKey: alert.textFieldValue(1).trim() };
  if (!/^bfk_[a-zA-Z0-9_-]{16,}$/.test(connection.apiKey)) throw new Error("请填写完整的 API Key");
  const babies = await fetchSleepJson(connection, "/api/babies");
  if (!Array.isArray(babies) || !babies.length) throw new Error("请先在应用中添加宝宝");
  let baby;
  if (babies.length === 1) baby = babies[0];
  else {
    const chooser = new Alert(); chooser.title = "选择宝宝";
    babies.forEach(item => chooser.addAction(item.name)); chooser.addCancelAction("取消");
    const selected = await chooser.presentAlert(); if (selected < 0) return null; baby = babies[selected];
  }
  connection.babyId = baby.id; connection.babyName = baby.name;
  connection.cacheId = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
  Keychain.set(SLEEP_WIDGET.connectionKey, JSON.stringify(connection));
  return connection;
}

function readSleepConnection() {
  if (!Keychain.contains(SLEEP_WIDGET.connectionKey)) return null;
  try { return JSON.parse(Keychain.get(SLEEP_WIDGET.connectionKey)); } catch { return null; }
}

function sleepCachePath(connection) {
  const fm = FileManager.local();
  const directory = fm.joinPath(fm.documentsDirectory(), "tutu-sleep-widget");
  if (!fm.fileExists(directory)) fm.createDirectory(directory, true);
  return { fm, path: fm.joinPath(directory, "snapshot-" + (connection.cacheId || "legacy") + "-" + connection.babyId.replace(/[^a-zA-Z0-9_-]/g, "") + ".json") };
}

async function readSleepSnapshot(connection, now) {
  const date = beijingDay(now), cache = sleepCachePath(connection);
  try {
    const suffix = "?babyId=" + encodeURIComponent(connection.babyId) + "&date=" + date;
    const data = await Promise.all([
      fetchSleepJson(connection, "/api/sleep-summary" + suffix),
      fetchSleepJson(connection, "/api/health" + suffix + "&type=SLEEP"),
    ]);
    if (!data[0] || !Array.isArray(data[0].segments) || !Array.isArray(data[1])) throw new Error("睡眠数据格式不正确");
    const snapshot = {
      date, asOf: now, babyName: connection.babyName,
      summary: { segments: data[0].segments.map(row => ({ segmentStart: row.segmentStart, segmentEnd: row.segmentEnd })) },
      ongoing: data[1].filter(row => row.sleepStartTime && !row.sleepEndTime).map(row => ({ sleepStartTime: row.sleepStartTime, sleepEndTime: null })),
    };
    cache.fm.writeString(cache.path, JSON.stringify(snapshot));
    return snapshot;
  } catch (error) {
    if ([401, 403, 404].includes(error.statusCode)) { if (cache.fm.fileExists(cache.path)) cache.fm.remove(cache.path); throw error; }
    if (cache.fm.fileExists(cache.path)) {
      try {
        const snapshot = JSON.parse(cache.fm.readString(cache.path));
        if (snapshot.date === date && now >= snapshot.asOf && now - snapshot.asOf <= SLEEP_WIDGET.cacheMinutes * 60000) return Object.assign(snapshot, { cached: true });
      } catch {}
    }
    throw error;
  }
}

function sleepErrorWidget(message) {
  const widget = new ListWidget(); widget.backgroundColor = Color.dynamic(new Color("FDF6EE"), new Color("241D18")); widget.setPadding(14, 14, 14, 14);
  const title = widget.addText("途途成长日记 · 睡眠"); title.font = Font.boldSystemFont(12);
  widget.addSpacer(8); const text = widget.addText(message); text.font = Font.systemFont(12);
  widget.addSpacer(6); const hint = widget.addText("在 Scriptable 中运行脚本进行配置"); hint.font = Font.systemFont(10);
  widget.url = "scriptable:///run?scriptName=" + encodeURIComponent(Script.name());
  widget.refreshAfterDate = new Date(Date.now() + 15 * 60000);
  return widget;
}

async function runSleepWidget() {
  let widget;
  try {
    const mode = String(args.widgetParameter || "").trim().toLowerCase();
    let connection = readSleepConnection(), demo = mode === "demo" || (!connection && mode !== "live");
    if (!config.runsInWidget) {
      const menu = new Alert(); menu.title = "途途睡眠时间轴"; menu.message = "中号小组件 · 每日目标 14 小时";
      menu.addAction("预览示例"); menu.addAction("连接真实记录");
      if (connection) menu.addAction("使用已保存的连接"); menu.addCancelAction("取消");
      const selected = await menu.presentAlert(); if (selected < 0) { Script.complete(); return; }
      if (selected === 0) demo = true;
      else if (selected === 1) { connection = await configureSleepConnection(); if (!connection) { Script.complete(); return; } demo = false; }
      else demo = false;
    }
    if (!demo && !connection) throw new Error("尚未连接真实记录");
    const now = Date.now();
    const snapshot = demo ? demoSleepSnapshot(beijingDay(now)) : await readSleepSnapshot(connection, now);
    const family = ["small", "medium", "large"].includes(config.widgetFamily) ? config.widgetFamily : "medium";
    widget = makeSleepWidget(createSleepModel(snapshot), family, connection ? connection.baseUrl : SLEEP_WIDGET.baseUrl, demo ? "" : connection.babyId);
    Script.setWidget(widget);
    if (!config.runsInWidget) { if (family === "small") await widget.presentSmall(); else if (family === "large") await widget.presentLarge(); else await widget.presentMedium(); }
  } catch (error) {
    widget = sleepErrorWidget(error && error.message ? error.message : "暂时无法读取记录"); Script.setWidget(widget);
    if (!config.runsInWidget) await widget.presentMedium();
  }
  Script.complete();
}

await runSleepWidget();
