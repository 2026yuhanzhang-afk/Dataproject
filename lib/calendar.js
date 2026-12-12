// 日程表与线上会议
import { createTencentMeetingService } from './tencent-meeting.js';

export default function registerCalendar(app, { sql, auth, wrap, ensureMeeting, weekStart, can }) {
  const uid = (req) => req.user && req.user.id;
  const isAdmin = (req) => req.user && req.user.role === 'super_admin';
  const hasPerm = (req, key) => Boolean(req.user && (req.user.role === 'super_admin' || (req.user.permissions && req.user.permissions[key] === true)));
  const tencentMeeting = createTencentMeetingService();

  const deployment = () => (String(process.env.AIVESTOR_ROLE || '').toLowerCase() === 'cloud' ? 'cloud' : 'local');

  // 会议号/会议 ID 是腾讯会议 CLI 的扩展字段；旧库启动时自动补齐。
  const tencentSchemaReady = (async () => {
    await sql`ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS meeting_code text`;
    await sql`ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS meeting_id text`;
    await sql`ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS meeting_password text`;
    await sql`CREATE TABLE IF NOT EXISTS meeting_minutes (
      event_id uuid PRIMARY KEY REFERENCES calendar_events(id) ON DELETE CASCADE,
      meeting_code text,
      meeting_id text,
      status text NOT NULL DEFAULT 'pending',
      record_count integer NOT NULL DEFAULT 0,
      minutes_text text,
      transcript_text text,
      access_url text,
      error text,
      raw jsonb,
      fetched_at timestamptz,
      updated_at timestamptz NOT NULL DEFAULT now()
    )`;
    await sql`CREATE INDEX IF NOT EXISTS idx_meeting_minutes_status ON meeting_minutes (status, fetched_at DESC)`;
  })().catch((error) => {
    console.error('[tencent-meeting] 扩展字段初始化失败', error);
  });

  const meetingAccess = async (req, row) => {
    if (!row) return false;
    if (row.user_id === uid(req) || isAdmin(req)) return true;
    if (!row.project_id) return false;
    return Boolean((await sql`SELECT 1 FROM project_members WHERE project_id = ${row.project_id} AND user_id = ${uid(req)} LIMIT 1`).length);
  };

  const loadMeeting = async (req) => {
    const rows = await sql`SELECT e.*, u.full_name AS owner_name FROM calendar_events e
      JOIN oa_users u ON u.id = e.user_id WHERE e.id = ${req.params.id} LIMIT 1`;
    const row = rows[0];
    if (!row) return { error: '会议不存在', status: 404 };
    if (!(await meetingAccess(req, row))) return { error: '无权操作该会议', status: 403 };
    return { row };
  };

  const meetingCodeOf = (row) => {
    const direct = String(row.meeting_code || '').replace(/\s|-/g, '');
    if (/^\d{9,12}$/.test(direct)) return direct;
    const text = String(row.meeting_url || '');
    const matched = text.match(/(?:meeting_code=|\/dm\/|meeting\/)(\d{9,12})/i) || text.match(/\b(\d{9,12})\b/);
    return matched ? matched[1] : '';
  };

  function deepText(value, depth = 0) {
    if (!value || depth > 8) return '';
    if (typeof value === 'string') return value.trim().length > 20 ? value.trim() : '';
    if (Array.isArray(value)) {
      return value.map((v) => {
        if (v && Array.isArray(v.words)) return v.words.map((w) => w.text || '').join('');
        return deepText(v, depth + 1);
      }).filter(Boolean).join('\n').trim();
    }
    if (typeof value !== 'object') return '';
    if (typeof value.minute === 'string' && value.minute.trim().length > 20) return value.minute.trim();
    if (Array.isArray(value.sentences)) {
      return value.sentences.map((s) => (s.words || []).map((w) => w.text || '').join('')).join('').trim();
    }
    for (const key of ['meeting_minute', 'minutes', 'transcript', 'paragraphs', 'summary', 'content', 'text', 'data', 'result']) {
      if (value[key]) {
        const text = deepText(value[key], depth + 1);
        if (text) return text;
      }
    }
    return '';
  }

  function extractMinutesPayload(payload) {
    const records = Array.isArray(payload && payload.records) ? payload.records : [];
    const minutes = Array.isArray(payload && payload.minutes) ? payload.minutes : [];
    const transcripts = Array.isArray(payload && payload.transcripts) ? payload.transcripts : [];
    const yuanbao = Array.isArray(payload && payload.yuanbao_minutes) ? payload.yuanbao_minutes : [];
    const minutesText = [...minutes, ...yuanbao].map((item) => deepText(item && item.data)).filter(Boolean).join('\n\n').trim();
    const transcriptText = transcripts.map((item) => deepText(item && item.data)).filter(Boolean).join('\n\n').trim();
    const accessUrl = [...minutes, ...yuanbao, ...transcripts, ...records]
      .map((item) => (item && (item.access_url || (item.data && item.data.data && item.data.data.access_url))) || '')
      .find(Boolean) || '';
    return {
      records,
      minutes,
      transcripts,
      yuanbao,
      minutesText,
      transcriptText,
      accessUrl,
      recordCount: records.length,
      status: minutesText || transcriptText ? 'ok' : 'empty',
    };
  }

  async function persistMinutes(row, payload, error = '') {
    const parsed = extractMinutesPayload(payload || {});
    const status = error ? 'error' : parsed.status;
    const code = meetingCodeOf(row);
    const meetingId = String((payload && (payload.meeting_id || payload.meetingId)) || row.meeting_id || '');
    const [saved] = await sql`
      INSERT INTO meeting_minutes (event_id, meeting_code, meeting_id, status, record_count, minutes_text, transcript_text, access_url, error, raw, fetched_at, updated_at)
      VALUES (${row.id}, ${code || null}, ${meetingId || null}, ${status}, ${parsed.recordCount}, ${parsed.minutesText || null},
        ${parsed.transcriptText || null}, ${parsed.accessUrl || null}, ${error || null}, ${JSON.stringify(payload || {})}::jsonb, now(), now())
      ON CONFLICT (event_id) DO UPDATE SET
        meeting_code = EXCLUDED.meeting_code,
        meeting_id = EXCLUDED.meeting_id,
        status = EXCLUDED.status,
        record_count = EXCLUDED.record_count,
        minutes_text = EXCLUDED.minutes_text,
        transcript_text = EXCLUDED.transcript_text,
        access_url = EXCLUDED.access_url,
        error = EXCLUDED.error,
        raw = EXCLUDED.raw,
        fetched_at = now(),
        updated_at = now()
      RETURNING *`;
    return saved;
  }

  async function fetchMinutesForMeeting(row) {
    const code = meetingCodeOf(row);
    if (!code) return { ok: false, error: '该会议没有腾讯会议号' };
    const start = new Date(new Date(row.start_at).getTime() - 60 * 60 * 1000).toISOString();
    const end = new Date(new Date(row.end_at).getTime() + 2 * 60 * 60 * 1000).toISOString();
    const result = await tencentMeeting.minutes(code, start, end);
    if (!result.ok) {
      const message = (result.data && result.data.error) || result.error || '获取会议纪要失败';
      await persistMinutes(row, result.data || {}, message);
      return { ok: false, error: message, detail: result.data || null };
    }
    const saved = await persistMinutes(row, result.data || {}, '');
    return { ok: true, row: saved, payload: result.data || {} };
  }

  // 云端定时归档：会议结束后自动拉一次；没有录制就稍后重试。
  let minutesSyncRunning = false;
  async function syncEndedMeetingMinutes() {
    if (minutesSyncRunning) return;
    minutesSyncRunning = true;
    try {
      await tencentSchemaReady;
      const rows = await sql`
        SELECT e.*
        FROM calendar_events e
        LEFT JOIN meeting_minutes m ON m.event_id = e.id
        WHERE e.event_type = 'meeting'
          AND e.meeting_provider = 'tencent'
          AND e.meeting_code IS NOT NULL
          AND e.end_at < now() - interval '2 minutes'
          AND e.end_at > now() - interval '14 days'
          AND (m.event_id IS NULL OR (m.status IN ('empty', 'error') AND (m.fetched_at IS NULL OR m.fetched_at < now() - interval '30 minutes')))
        ORDER BY e.end_at DESC
        LIMIT 8`;
      for (const row of rows) {
        const result = await fetchMinutesForMeeting(row);
        if (!result.ok) console.warn('[tencent-minutes] 自动拉取失败', row.id, result.error);
      }
    } catch (error) {
      console.error('[tencent-minutes] 自动归档任务失败', error);
    } finally {
      minutesSyncRunning = false;
    }
  }

  // 云端默认开启自动归档；本地默认关闭，避免本机每 3 分钟调用 CLI。可用 TENCENT_MINUTES_AUTO_SYNC 显式覆盖。
  const autoSyncEnv = process.env.TENCENT_MINUTES_AUTO_SYNC;
  const autoSync = autoSyncEnv == null ? deployment() === 'cloud' : String(autoSyncEnv) !== '0';
  if (autoSync) {
    setTimeout(syncEndedMeetingMinutes, 20 * 1000).unref?.();
    setInterval(syncEndedMeetingMinutes, Math.max(60 * 1000, Number(process.env.TENCENT_MINUTES_SYNC_INTERVAL_MS || 180 * 1000))).unref?.();
  }


  const addDaysStr = (dateStr, n) => {
    const d = new Date(`${dateStr}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };

  async function weeklyEventsForRange(req, from, to) {
    if (!ensureMeeting || !weekStart) return [];
    const out = [];
    let ws = weekStart(from);
    const lastWs = weekStart(to);
    for (let i = 0; i < 14; i += 1) {
      const m = await ensureMeeting(ws);
      const start = new Date(m.start_time);
      const end = new Date(m.end_time);
      if (start < to && end >= from) {
        out.push({
          id: `weekly:${m.id}`,
          user_id: uid(req),
          title: '周会',
          event_type: 'meeting',
          start_at: m.start_time,
          end_at: m.end_time,
          all_day: false,
          location: m.location,
          note: m.note,
          reminder_minutes: m.reminder_minutes || 15,
          owner_name: '公司日程',
          source: 'weekly_meeting',
          source_id: m.id,
          read_only: true,
          editable: Boolean(req.user && ['hr_admin', 'super_admin'].includes(req.user.role)),
          weekly_meeting: {
            id: m.id, week_start: m.week_start, start_time: m.start_time, end_time: m.end_time,
            location: m.location, note: m.note, reminder_minutes: m.reminder_minutes || 15,
          },
        });
      }
      if (ws >= lastWs) break;
      ws = addDaysStr(ws, 7);
    }
    return out;
  }

  const withStatus = async (rows) => {
    if (!rows.length) return rows;
    const leaveIds = rows.filter((r) => r.request_type === 'leave' && r.request_id).map((r) => r.request_id);
    const outIds = rows.filter((r) => r.request_type === 'outside' && r.request_id).map((r) => r.request_id);
    const tripIds = rows.filter((r) => r.request_type === 'trip' && r.request_id).map((r) => r.request_id);
    const [leaves, outs, trips] = await Promise.all([
      leaveIds.length ? sql`SELECT id, status FROM leave_requests WHERE id IN ${sql(leaveIds)}` : [],
      outIds.length ? sql`SELECT id, status FROM outside_records WHERE id IN ${sql(outIds)}` : [],
      tripIds.length ? sql`SELECT id, status FROM business_trips WHERE id IN ${sql(tripIds)}` : [],
    ]);
    const map = new Map();
    leaves.forEach((x) => map.set(x.id, x.status));
    outs.forEach((x) => map.set(x.id, x.status));
    trips.forEach((x) => map.set(x.id, x.status));
    return rows.map((r) => ({ ...r, request_status: r.request_id ? (map.get(r.request_id) || null) : null }));
  };

  const listEvents = async (req, res) => {
    const from = req.query.from ? new Date(req.query.from) : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const to = req.query.to ? new Date(req.query.to) : new Date(new Date().getFullYear(), new Date().getMonth() + 2, 0, 23, 59, 59);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return res.status(400).json({ error: '日期范围无效' });
    const scope = req.query.scope === 'company' && isAdmin(req) ? 'company' : 'mine';
    const rows = scope === 'company'
      ? await sql`SELECT e.*, u.full_name AS owner_name FROM calendar_events e JOIN oa_users u ON u.id = e.user_id
          WHERE e.start_at < ${to} AND e.end_at >= ${from} ORDER BY e.start_at`
      : await sql`SELECT e.*, u.full_name AS owner_name FROM calendar_events e JOIN oa_users u ON u.id = e.user_id
          WHERE e.user_id = ${uid(req)} AND e.start_at < ${to} AND e.end_at >= ${from} ORDER BY e.start_at`;
    const weekly = await weeklyEventsForRange(req, from, to);
    const data = [...rows.map((r) => ({ ...r, source: r.source || 'personal' })), ...weekly]
      .sort((a, b) => new Date(a.start_at) - new Date(b.start_at));
    res.json({ data: await withStatus(data), scope });
  };

  app.get('/api/calendar/events', auth, wrap(listEvents));

  app.get('/api/calendar/meetings', auth, wrap(async (req, res) => {
    await tencentSchemaReady;
    const projectId = req.query.project_id || null;
    const scope = req.query.scope === 'history' ? 'history' : 'upcoming';
    const from = req.query.from ? new Date(req.query.from) : new Date();
    const to = req.query.to ? new Date(req.query.to) : new Date(Date.now() + 60 * 86400000);
    let rows;
    if (projectId) {
      const member = isAdmin(req) || (await sql`SELECT 1 FROM project_members WHERE project_id = ${projectId} AND user_id = ${uid(req)}`).length;
      if (!member) return res.status(403).json({ error: '无权查看该项目会议' });
      rows = scope === 'history'
        ? await sql`SELECT e.*, u.full_name AS owner_name, m.status AS minutes_status, m.fetched_at AS minutes_fetched_at,
            (m.minutes_text IS NOT NULL AND length(m.minutes_text) > 0) AS minutes_ready
          FROM calendar_events e JOIN oa_users u ON u.id = e.user_id
          LEFT JOIN meeting_minutes m ON m.event_id = e.id
          WHERE e.event_type = 'meeting' AND e.project_id = ${projectId} AND e.end_at < now()
            AND e.end_at > now() - interval '180 days'
          ORDER BY e.start_at DESC LIMIT 80`
        : await sql`SELECT e.*, u.full_name AS owner_name, m.status AS minutes_status, m.fetched_at AS minutes_fetched_at,
            (m.minutes_text IS NOT NULL AND length(m.minutes_text) > 0) AS minutes_ready
          FROM calendar_events e JOIN oa_users u ON u.id = e.user_id
          LEFT JOIN meeting_minutes m ON m.event_id = e.id
          WHERE e.event_type = 'meeting' AND e.project_id = ${projectId} AND e.end_at >= ${from} AND e.start_at <= ${to}
          ORDER BY e.start_at LIMIT 80`;
    } else {
      rows = scope === 'history'
        ? await sql`SELECT e.*, u.full_name AS owner_name, m.status AS minutes_status, m.fetched_at AS minutes_fetched_at,
            (m.minutes_text IS NOT NULL AND length(m.minutes_text) > 0) AS minutes_ready
          FROM calendar_events e JOIN oa_users u ON u.id = e.user_id
          LEFT JOIN meeting_minutes m ON m.event_id = e.id
          WHERE e.event_type = 'meeting' AND e.user_id = ${uid(req)} AND e.end_at < now()
            AND e.end_at > now() - interval '180 days'
          ORDER BY e.start_at DESC LIMIT 80`
        : await sql`SELECT e.*, u.full_name AS owner_name, m.status AS minutes_status, m.fetched_at AS minutes_fetched_at,
            (m.minutes_text IS NOT NULL AND length(m.minutes_text) > 0) AS minutes_ready
          FROM calendar_events e JOIN oa_users u ON u.id = e.user_id
          LEFT JOIN meeting_minutes m ON m.event_id = e.id
          WHERE e.event_type = 'meeting' AND e.user_id = ${uid(req)} AND e.end_at >= ${from} AND e.start_at <= ${to}
          ORDER BY e.start_at LIMIT 80`;
    }
    res.json({ data: await withStatus(rows), scope });
  }));

  /* ------------------------- 腾讯会议 CLI 集成 ------------------------- */
  app.get('/api/calendar/meetings/tencent/status', auth, wrap(async (req, res) => {
    await tencentSchemaReady;
    const role = deployment();
    const status = await tencentMeeting.status();
    const client = role === 'local' ? await tencentMeeting.clientStatus() : null;
    res.json({
      data: {
        deployment: role,
        ok: Boolean(status.ok && (role !== 'local' || (client && client.ok))),
        authorized: Boolean(status.data && status.data.authorized),
        configured: Boolean(status.data && status.data.configured),
        auth: status.data && status.data.auth,
        client: client ? (client.data || null) : null,
        local_only: role === 'cloud',
        message: status.ok ? '' : (status.error || '腾讯会议 CLI 未就绪'),
      },
    });
  }));

  app.post('/api/calendar/meetings/tencent', auth, wrap(async (req, res) => {
    await tencentSchemaReady;
    if (!hasPerm(req, 'video_meeting.book')) return res.status(403).json({ error: '当前角色没有预约会议权限' });
    const body = req.body || {};
    const title = String(body.title || '').trim();
    const start = new Date(body.start_at);
    const end = new Date(body.end_at);
    if (!title) return res.status(400).json({ error: '请填写会议主题' });
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return res.status(400).json({ error: '起止时间无效' });
    if (end <= start) return res.status(400).json({ error: '结束时间必须晚于开始时间' });
    const projectId = body.project_id || null;
    if (projectId) {
      const member = isAdmin(req) || (await sql`SELECT 1 FROM project_members WHERE project_id = ${projectId} AND user_id = ${uid(req)} LIMIT 1`).length;
      if (!member) return res.status(403).json({ error: '无权在该项目下预约会议' });
    }

    const created = await tencentMeeting.create({
      subject: title,
      start: start.toISOString(),
      end: end.toISOString(),
      password: body.password ? String(body.password) : '',
      waitingRoom: Boolean(body.waiting_room),
      autoRecordType: body.auto_record_type || '',
      timezone: 'Asia/Shanghai',
    });
    if (!created.ok || !created.meeting_code) {
      return res.status(502).json({
        error: (created.data && (created.data.error || created.data.message)) || created.error || '腾讯会议预约失败',
        detail: created.data || null,
      });
    }

    const rows = await sql`INSERT INTO calendar_events
      (user_id, title, event_type, start_at, end_at, all_day, location, project_id,
       meeting_provider, meeting_url, meeting_code, meeting_id, meeting_password, note, reminder_minutes)
      VALUES (${uid(req)}, ${title.slice(0, 200)}, 'meeting', ${start}, ${end}, false, ${body.location || '腾讯会议'},
        ${projectId}, 'tencent', ${created.join_url || null}, ${String(created.meeting_code)}, ${created.meeting_id || null},
        ${body.password ? String(body.password) : null}, ${body.note || null}, ${Number(body.reminder_minutes ?? 15)}) RETURNING *`;
    res.status(201).json({
      data: {
        event: { ...rows[0], owner_name: req.user.full_name || '' },
        meeting: { meeting_code: created.meeting_code, meeting_id: created.meeting_id, join_url: created.join_url, password: created.password || null },
      },
    });
  }));

  app.post('/api/calendar/meetings/:id/tencent/refresh', auth, wrap(async (req, res) => {
    await tencentSchemaReady;
    const loaded = await loadMeeting(req);
    if (loaded.error) return res.status(loaded.status).json({ error: loaded.error });
    const code = meetingCodeOf(loaded.row);
    if (!code) return res.status(400).json({ error: '该会议没有腾讯会议号' });
    const result = await tencentMeeting.get(code);
    if (!result.ok) return res.status(502).json({ error: (result.data && result.data.error) || result.error || '查询腾讯会议失败' });
    const meeting = result.data || {};
    const joinUrl = meeting.join_url || meeting.joinUrl || loaded.row.meeting_url;
    await sql`UPDATE calendar_events SET meeting_url = ${joinUrl || null},
      meeting_code = ${String(meeting.meeting_code || meeting.meetingCode || code)},
      meeting_id = ${meeting.meeting_id || meeting.meetingId || loaded.row.meeting_id || null},
      meeting_password = ${meeting.password || loaded.row.meeting_password || null}, updated_at = now()
      WHERE id = ${loaded.row.id}`;
    res.json({ data: { meeting_code: meeting.meeting_code || code, meeting_id: meeting.meeting_id || null, join_url: joinUrl, raw: meeting } });
  }));

  app.get('/api/calendar/meetings/:id/minutes', auth, wrap(async (req, res) => {
    await tencentSchemaReady;
    const loaded = await loadMeeting(req);
    if (loaded.error) return res.status(loaded.status).json({ error: loaded.error });
    const rows = await sql`SELECT * FROM meeting_minutes WHERE event_id = ${loaded.row.id} LIMIT 1`;
    res.json({ data: rows[0] || null });
  }));

  app.post('/api/calendar/meetings/:id/tencent/minutes', auth, wrap(async (req, res) => {
    await tencentSchemaReady;
    const loaded = await loadMeeting(req);
    if (loaded.error) return res.status(loaded.status).json({ error: loaded.error });
    const code = meetingCodeOf(loaded.row);
    if (!code) return res.status(400).json({ error: '该会议没有腾讯会议号，无法查询纪要' });
    const result = await fetchMinutesForMeeting(loaded.row);
    if (!result.ok) return res.status(502).json({ error: result.error || '获取会议纪要失败', detail: result.detail || null });
    res.json({ data: { ...(result.payload || {}), cached: result.row || null } });
  }));

  app.post('/api/calendar/meetings/:id/tencent/join', auth, wrap(async (req, res) => {
    await tencentSchemaReady;
    if (!hasPerm(req, 'video_meeting.join')) return res.status(403).json({ error: '当前角色没有加入会议权限' });
    if (deployment() === 'cloud') return res.status(409).json({ error: '云端服务不能唤起本地客户端，请使用本地连接器' });
    const loaded = await loadMeeting(req);
    if (loaded.error) return res.status(loaded.status).json({ error: loaded.error });
    const code = meetingCodeOf(loaded.row);
    if (!code) return res.status(400).json({ error: '该会议没有腾讯会议号，无法本地入会' });
    const result = await tencentMeeting.join(code);
    if (!result.ok) return res.status(502).json({ error: (result.data && result.data.error) || result.error || '唤起腾讯会议客户端失败' });
    res.json({ data: { meeting_code: code, ...(result.data || {}) } });
  }));

  app.post('/api/calendar/meetings/:id/tencent/close', auth, wrap(async (req, res) => {
    await tencentSchemaReady;
    if (deployment() === 'cloud') return res.status(409).json({ error: '云端服务不能关闭本地客户端，请使用本地连接器' });
    const loaded = await loadMeeting(req);
    if (loaded.error) return res.status(loaded.status).json({ error: loaded.error });
    if (loaded.row.user_id !== uid(req) && !isAdmin(req)) return res.status(403).json({ error: '只有会议创建者或管理员可以关闭本机客户端' });
    const result = await tencentMeeting.close();
    if (!result.ok) return res.status(502).json({ error: (result.data && result.data.error) || result.error || '关闭腾讯会议客户端失败' });
    res.json({ data: result.data || {} });
  }));

  app.post('/api/calendar/events', auth, wrap(async (req, res) => {
    const body = req.body || {};
    if (!body.title || !body.start_at || !body.end_at) return res.status(400).json({ error: '标题与起止时间必填' });
    const start = new Date(body.start_at);
    const end = new Date(body.end_at);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return res.status(400).json({ error: '起止时间无效' });
    if (end < start) return res.status(400).json({ error: '结束时间不能早于开始时间' });
    const type = ['schedule', 'leave', 'outside', 'trip', 'meeting'].includes(body.event_type) ? body.event_type : 'schedule';
    const rmRaw = body.reminder_minutes;
    const reminder = rmRaw === undefined || rmRaw === null || rmRaw === '' ? 15 : Number(rmRaw);
    if (!Number.isFinite(reminder) || reminder < 0 || reminder > 120) return res.status(400).json({ error: '提醒时间需在 0–120 分钟之间' });
    const rows = await sql`INSERT INTO calendar_events
      (user_id, title, event_type, start_at, end_at, all_day, location, project_id, meeting_provider, meeting_url, request_type, request_id, note, reminder_minutes)
      VALUES (${uid(req)}, ${String(body.title).slice(0, 200)}, ${type}, ${start}, ${end}, ${Boolean(body.all_day)},
        ${body.location || null}, ${body.project_id || null}, ${body.meeting_provider || null}, ${body.meeting_url || null},
        ${body.request_type || null}, ${body.request_id || null}, ${body.note || null}, ${reminder}) RETURNING *`;
    res.status(201).json({ data: rows[0] });
  }));

  app.patch('/api/calendar/events/:id', auth, wrap(async (req, res) => {
    const body = req.body || {};
    const start = body.start_at ? new Date(body.start_at) : null;
    const end = body.end_at ? new Date(body.end_at) : null;
    if ((start && Number.isNaN(start.getTime())) || (end && Number.isNaN(end.getTime()))) return res.status(400).json({ error: '起止时间无效' });
    if (start && end && end < start) return res.status(400).json({ error: '结束时间不能早于开始时间' });
    const rmRaw = body.reminder_minutes;
    const reminder = rmRaw === undefined || rmRaw === null || rmRaw === '' ? null : Number(rmRaw);
    if (reminder !== null && (!Number.isFinite(reminder) || reminder < 0 || reminder > 120)) {
      return res.status(400).json({ error: '提醒时间需在 0–120 分钟之间' });
    }
    const rows = await sql`UPDATE calendar_events SET
      title = COALESCE(${body.title || null}, title),
      start_at = COALESCE(${start}, start_at),
      end_at = COALESCE(${end}, end_at),
      all_day = COALESCE(${body.all_day === undefined ? null : Boolean(body.all_day)}, all_day),
      location = COALESCE(${body.location ?? null}, location),
      project_id = COALESCE(${body.project_id ?? null}, project_id),
      meeting_provider = COALESCE(${body.meeting_provider ?? null}, meeting_provider),
      meeting_url = COALESCE(${body.meeting_url ?? null}, meeting_url),
      note = COALESCE(${body.note ?? null}, note),
      reminder_minutes = COALESCE(${reminder}, reminder_minutes),
      updated_at = now()
      WHERE id = ${req.params.id} AND user_id = ${uid(req)} RETURNING *`;
    if (!rows.length) return res.status(404).json({ error: '日程不存在或无权修改' });
    res.json({ data: rows[0] });
  }));

  app.delete('/api/calendar/events/:id', auth, wrap(async (req, res) => {
    const rows = await sql`DELETE FROM calendar_events WHERE id = ${req.params.id} AND user_id = ${uid(req)} RETURNING id`;
    if (!rows.length) return res.status(404).json({ error: '日程不存在或无权删除' });
    res.json({ ok: true });
  }));

  app.get('/api/calendar/reminders', auth, wrap(async (req, res) => {
    const now = new Date();
    const horizon = new Date(Date.now() + 24 * 3600 * 1000);
    const personal = await sql`
      SELECT id, title, event_type, start_at, end_at, location, note, reminder_minutes
      FROM calendar_events
      WHERE user_id = ${uid(req)} AND start_at > ${now} AND start_at <= ${horizon}
        AND start_at - (COALESCE(reminder_minutes, 15) * interval '1 minute') <= ${now}
      ORDER BY start_at`;
    const out = [];
    const pushIfNew = async (row) => {
      const mins = Number(row.reminder_minutes == null ? 15 : row.reminder_minutes);
      const start = new Date(row.start_at);
      const remindAt = new Date(start.getTime() - mins * 60000);
      if (remindAt > now || start <= now) return;
      const inserted = await sql`INSERT INTO calendar_reminder_logs (user_id, event_key, remind_at)
        VALUES (${uid(req)}, ${row.event_key}, ${remindAt}) ON CONFLICT DO NOTHING RETURNING id`;
      if (!inserted.length) return;
      out.push({ ...row, source: row.source || 'personal', reminder_minutes: mins, remind_at: remindAt });
    };
    for (const e of personal) {
      await pushIfNew({ ...e, event_key: `event:${e.id}`, source: 'personal' });
    }
    if (ensureMeeting && weekStart) {
      let ws = weekStart(now);
      for (let i = 0; i < 3; i += 1) {
        const m = await ensureMeeting(ws);
        await pushIfNew({
          id: `weekly:${m.id}`, event_key: `weekly:${m.id}`, title: '周会', event_type: 'meeting',
          start_at: m.start_time, end_at: m.end_time, location: m.location, note: m.note,
          reminder_minutes: m.reminder_minutes, source: 'weekly_meeting',
        });
        ws = addDaysStr(ws, 7);
      }
    }
    res.json({ data: out.sort((a, b) => new Date(a.start_at) - new Date(b.start_at)).slice(0, 4) });
  }));
}
