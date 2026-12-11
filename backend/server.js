/**
 * 星课 StarClass 后端 — Node.js + Express + SQLite
 * 私有化部署，本地运行
 */

// D3 时区确定性：强制进程级时区为 Asia/Shanghai，无论裸机/容器/云函数，
// Date 行为一致，消除「跨日统计错乱」。Docker 已通过环境变量设过，这里再兜底一次，
// 使非容器部署（裸机 node server.js）同样确定。
process.env.TZ = 'Asia/Shanghai';

const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const zlib = require('zlib');

const { verifyToken, fail } = require('./utils');
const { logAuthFailOpen } = require('./utils/auth-alert');
const { isForcePasswordChange } = require('./utils/security');
const { generateClassReminders, generateLowClassReminders, generateRenewalReminders } = require('./utils/reminders');
const { expireOverdueCards } = require('./utils/card-lifecycle');
const { expirePoints } = require('./utils/points-expiry');
const { startScheduledBackup } = require('./utils/backup');
const queue = require('./utils/queue');
const worker = require('./utils/worker');
const { batchSendFromNotifications, isSubscriptionEnabled } = require('./utils/subscribe-msg');
const db = require('./db');

// students.height / weight / bmi 补列已收编至 migrations/014
// （此前 3 处 try{ALTER}catch 在 require('./db') 之后执行，与迁移账本重复）

// 路由
const authRoutes = require('./routes/auth');
const studentRoutes = require('./routes/students');
const scheduleRoutes = require('./routes/schedules');
const classRoutes = require('./routes/classes');
const checkinRoutes = require('./routes/checkin');
const membershipRoutes = require('./routes/membership');
const pointsRoutes = require('./routes/points');
const orderRoutes = require('./routes/orders');
const messageRoutes = require('./routes/messages');
const adminRoutes = require('./routes/admin');
const settingsRoutes = require('./routes/settings');
const leaveRoutes = require('./routes/leave');
const feedbackRoutes = require('./routes/feedback');
const growthRoutes = require('./routes/growth');
const followupRoutes = require('./routes/followups');
const payrollRoutes = require('./routes/payroll');
const commentRoutes = require('./routes/comments');
const makeupRoutes = require('./routes/makeup');
const financeRoutes = require('./routes/finance');
const attendanceRoutes = require('./routes/attendances');
const trialRoutes = require('./routes/trial');
const wxpayRoutes = require('./routes/wxpay');
const physicalTestRoutes = require('./routes/physical-tests');

const app = express();
const PORT = process.env.PORT || 3001;

// Reverse-proxy support: behind nginx/Caddy, req.ip is always 127.0.0.1 which
// breaks per-IP rate limiting. TRUST_PROXY sets the number of trusted hops
// (usually 1); unset means no proxy headers are trusted.
//
// 仅接受正整数跳数。0 / 负数 / 非数字（`TRUST_PROXY=0` 想显式关闭、或写成 `yes`）
// 一律按「不信任任何代理头」处理 —— 与未设置同义，并打印告警。
// 刻意**不**回退到 `true`（信任全部代理）：那会让 X-Forwarded-For 可被任意伪造，
// 攻击者每请求换一个伪造 IP 即可绕过全局限流，同时污染审计日志的 IP 维度。
if (process.env.TRUST_PROXY) {
  const hops = parseInt(process.env.TRUST_PROXY, 10);
  if (Number.isInteger(hops) && hops > 0) {
    app.set('trust proxy', hops);
  } else {
    console.warn(
      `[trust proxy] TRUST_PROXY="${process.env.TRUST_PROXY}" 不是正整数跳数，` +
      '已按「不信任代理头」处理（req.ip 将取直连地址）。若确实位于反向代理之后，请设为 1。'
    );
  }
}

// MH4：安全响应头。此前响应只有 `X-Powered-By: Express`（技术栈指纹），
// 且没有 X-Frame-Options —— 后台含改密/收款等高危操作，可被 iframe 嵌套点击劫持。
// 不引入 helmet：这里只需要 5 个头，多一个依赖就多一处升级负担。
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  // CSP：
  //  - 移除已废弃的 fonts.googleapis.com，补充 base-uri / form-action / frame-ancestors / object-src 防护。
  //  - script-src 放行 index.html 首屏内联主题引导脚本（暗色无闪烁）。哈希是该脚本**原文**
  //    （含首尾空白）的 sha256 实测值；脚本内容一旦修改必须重算，否则暗色首帧白闪。
  res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline'; font-src 'self' data: https:; script-src 'self' 'sha256-EFh1V6lnDX0WdcT7ooX5AbWpD7rPQpTouXIhdk85eFs='; connect-src 'self'");
  // HSTS 仅在明确走 HTTPS 的部署上开启，避免本地/内网 http 被浏览器强制升级
  if (process.env.ENABLE_HSTS === '1') {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  next();
});

// 零依赖 HTTP Gzip 压缩中间件：对 JSON / JS / CSS / HTML / SVG 等文本响应自动压缩（传输体积降约 70%）
const COMPRESSIBLE_RE = /^(text\/|application\/(json|javascript|xml)|image\/svg\+xml)/i;
app.use((req, res, next) => {
  if (req.method === 'HEAD') return next();
  const accept = String(req.headers['accept-encoding'] || '');
  if (!accept.includes('gzip')) return next();

  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  let gzip = null;
  let decided = false;

  const decide = () => {
    if (decided) return;
    decided = true;
    if (res.statusCode < 200 || res.statusCode === 204 || res.statusCode === 304) return;
    if (res.getHeader('Content-Encoding')) return;
    const ct = String(res.getHeader('Content-Type') || '');
    if (!COMPRESSIBLE_RE.test(ct)) return;
    const cl = Number(res.getHeader('Content-Length'));
    if (Number.isFinite(cl) && cl > 0 && cl < 1024) return;
    res.removeHeader('Content-Length');
    res.setHeader('Content-Encoding', 'gzip');
    const vary = String(res.getHeader('Vary') || '');
    if (!/accept-encoding/i.test(vary)) {
      res.setHeader('Vary', vary ? `${vary}, Accept-Encoding` : 'Accept-Encoding');
    }
    gzip = zlib.createGzip({ level: 6 });
    gzip.on('data', (buf) => origWrite(buf));
    gzip.on('end', () => origEnd());
    gzip.on('error', () => { try { origEnd(); } catch (_) {} });
  };

  res.write = (chunk, encoding, cb) => {
    decide();
    if (gzip) return gzip.write(chunk, encoding, cb);
    return origWrite(chunk, encoding, cb);
  };
  res.end = (chunk, encoding, cb) => {
    if (!decided && chunk && Buffer.byteLength(chunk, typeof encoding === 'string' ? encoding : undefined) < 1024) {
      decided = true;
      return origEnd(chunk, encoding, cb);
    }
    decide();
    if (gzip) {
      if (typeof chunk === 'function') return gzip.end(chunk);
      if (typeof encoding === 'function') return gzip.end(chunk, encoding);
      return gzip.end(chunk, encoding, cb);
    }
    return origEnd(chunk, encoding, cb);
  };
  next();
});

// CORS（限制来源）— 必须放在限流与认证之前，确保预检请求带正确响应头
// 生产环境通过 CORS_ORIGINS 环境变量配置允许的来源（逗号分隔），如：
//   export CORS_ORIGINS=https://admin.example.com,https://www.example.com
const prodOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);
const devOrigins = ['http://localhost:3000', 'http://localhost:3001', 'http://localhost:5173'];
const allowedOrigins = process.env.NODE_ENV === 'production'
  ? prodOrigins
  : devOrigins;

app.use(cors({
  origin: allowedOrigins,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-openid'],
}));

// === 全局速率限制 ===
const rateLimitMap = new Map();
const MAX_RATE_MAP_SIZE = 50000; // 防分布式 IP 洪泛导致 Map 无限膨胀 OOM
const RATE_WINDOW = 60 * 1000; // 1 分钟
const RATE_MAX = parseInt(process.env.RATE_MAX) || 600; // per IP per minute; tunable via env
const boundedSet = (map, key, val) => {
  if (!map.has(key) && map.size >= MAX_RATE_MAP_SIZE) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, val);
};
app.use((req, res, next) => {
  // 预检请求不参与限流
  if (req.method === 'OPTIONS') return next();
  // 静态资源（SPA 的 JS/CSS/图片、index.html）不计入限流：单页首屏会并发拉取数十个 chunk，
  // 计入限流会让正常访问在批量刷新/压测时误触发 429，甚至因 CSS chunk 被限而整页白屏。
  // 限流只针对业务接口 /api/*。
  if (!req.path.startsWith('/api/')) return next();
  const ip = req.ip || req.connection.remoteAddress;
  const now = Date.now();
  const entry = rateLimitMap.get(ip) || { count: 0, resetAt: now + RATE_WINDOW };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + RATE_WINDOW;
  }
  entry.count++;
  boundedSet(rateLimitMap, ip, entry);
  if (entry.count > RATE_MAX) {
    return res.status(429).json(fail('请求过于频繁，请稍后重试', 429));
  }
  next();
});

// 普通请求 1mb 上限。数据导入（/api/settings/import）需要 100mb，但那个大解析器
// **不能**挂在这里：本段中间件位于下方 JWT 鉴权之前，未认证客户端即可让进程缓冲
// 100mb 请求体（OOM 风险，T5）。大体积解析器已改为挂在 routes/settings.js 的
// /import 路由上 —— 那里在管理员守卫之后执行，未通过鉴权就不会读取 body。
const jsonParser = bodyParser.json({ limit: '1mb' });
app.use((req, res, next) => {
  // import 路径跳过全局小解析器，交给路由级的大解析器处理（否则会被 1mb 上限 413）
  if (req.path === '/api/settings/import') return next();
  jsonParser(req, res, next);
});
app.use(bodyParser.urlencoded({ extended: true }));

// === JWT 认证中间件（排除公开路由）===
const PUBLIC_PATHS = ['/api/auth/login', '/api/auth/wx-login', '/api/auth/phone-login', '/api/health', '/api/trial/apply', '/api/wxpay/notify', '/api/terms'];
// 命中「默认口令强制改密」时仍可访问的路径（小写，与下方 p 的口径一致）。
// 端点名以 routes/auth.js 实际注册为准：POST /changePassword、GET /getProfile。
// 本项目**不存在** /api/auth/logout 端点（退出登录是纯前端清 token），故不列入。
const FORCE_PWD_ALLOWED_PATHS = [
  '/api/auth/changepassword',
  '/api/auth/getprofile',
];
app.use((req, res, next) => {
  // Express 路由默认大小写不敏感：'/API/schedules/pay' 仍会解析到
  // '/api/schedules/pay' 处理器。鉴权守卫必须用同样的口径，否则大写路径会
  // 跳过鉴权却仍命中受保护路由（P0-1：URL 大小写绕过鉴权）。
  const p = req.path.toLowerCase();
  // 仅保护 API 路由，静态资源与 SPA 页面直接放行
  if (!p.startsWith('/api')) return next();
  // 精确匹配公开路径：用 startsWith 会令 "/api/auth/loginX" 等非预期路径也公开，
  // 一旦未来新增以公开前缀开头的私密路由即被误暴露。下列均为已注册的精确端点。
  if (PUBLIC_PATHS.includes(p)) return next();
  // GET /api/settings is public: org branding (site name / logo / terms) is
  // needed by the login page. Writes still require auth.
  if (req.method === 'GET' && p === '/api/settings') return next();

  // Verify JWT — the only trusted identity source. Client-supplied
  // x-openid / ?openid= / body.openid are never trusted.
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7);
    const payload = verifyToken(token);
    if (payload && payload.openid) {
      // token_version 吊销：在禁用/改密/改角色时 bump，使旧 token 立即失效。
      // 三种情形均 fail-closed：用户行缺失 / 账号停用 / 版本不符 → 401。
      // 唯独「DB 读取异常」时 fail-open：宁可放过单请求也不因一次 DB 抖动全员登出
      // （单机部署可用性优先）。代价是异常窗口内吊销静默失效，但 JWT 仍有效且角色未变，
      // 风险可控；生产环境应保证 DB 可用性并监控下方告警。
      try {
        const u = db.prepare('SELECT token_version, status FROM users WHERE openid = ?').get(payload.openid);
        if (!u) {
          return res.status(401).json(fail('登录状态已失效，请重新登录', 401));
        }
        // 仅对显式非 active 的账号拒绝（历史行可能无 status 值）
        if (u.status && u.status !== 'active') {
          return res.status(401).json(fail('账号已停用，请联系管理员', 401));
        }
        if ((u.token_version || 0) !== (payload.tv || 0)) {
          return res.status(401).json(fail('登录状态已失效，请重新登录', 401));
        }
      } catch (e) {
        // 吊销校验因 DB 异常未能执行（fail-open）：输出结构化告警，便于监控异常窗口。
        // 不改变放行语义——这是已批准的可用性优先决策，风险必须被观测而非静默吞掉。
        logAuthFailOpen({ openid: payload.openid, path: p, error: e });
      }
      req.openid = payload.openid;
      req.userRole = payload.role;
      // 默认口令强制改密：除改密自身与必要的 profile 外一律拒绝。
      // 放在这里是因为这是唯一不可绕过的收口——只在前端跳转会被直接调 API 绕过。
      // mcp 由登录时判定一次后写入 JWT claim（bcrypt 开销大，不能每请求比对）。
      if (payload.mcp === 1 && isForcePasswordChange() && ['admin', 'coach', 'sales'].includes(payload.role)) {
        if (!FORCE_PWD_ALLOWED_PATHS.includes(p)) {
          return res.status(403).json(fail('当前仍是系统默认口令，请先修改密码后再使用系统', 4031));
        }
      }
      return next();
    }
  }

  return res.status(401).json(fail('未登录或登录已过期', 401));
});

// 登录接口限流：默认 100 次失败/15 分钟/IP（可用 LOGIN_RATE_LIMIT 环境变量调整）
// R5：覆盖账号口令登录与两条微信登录路径。此前只挂在 /auth/login 且仅按 HTTP 4xx 统计，
// 而微信登录失败是「HTTP 200 + code != 0」的业务失败，完全不计入，换 IP 即可无限重试。
const loginAttempts = new Map();
const LOGIN_RATE_LIMIT = parseInt(process.env.LOGIN_RATE_LIMIT) || 100;
const LOGIN_RATE_WINDOW = 15 * 60 * 1000;
const LOGIN_RATE_PATHS = ['/api/auth/login', '/api/auth/wx-login', '/api/auth/phone-login'];
const loginThrottle = (req, res, next) => {
  const ip = req.ip || req.connection.remoteAddress;
  const now = Date.now();
  const recent = (loginAttempts.get(ip) || []).filter(t => now - t < LOGIN_RATE_WINDOW);
  if (recent.length >= LOGIN_RATE_LIMIT) {
    return res.status(429).json(fail('登录尝试过于频繁，请15分钟后再试', 429));
  }
  // 只把**失败**计入：办公室/学校共享出口（NAT 同 IP）下正常成功登录不应相互累积，
  // 第 100 个从未输错的用户也不该被 429 封锁 15 分钟。阈值与窗口不变，防暴破能力不降级。
  // 失败判据同时覆盖 HTTP 4xx/5xx 与「HTTP 200 但业务码非 0」两种形态。
  const origJson = res.json.bind(res);
  res.json = (body) => {
    // [必须修复] 只有 POST 登录请求才计入失败。
    // app.use(前缀) 会让 GET /api/auth/login 的 404（body.code=404）等响应也走这里，
    // 旧实现把「任意方法」+「任意非 0 code」都计数，攻击者用 100 次 GET 即可
    // 让共享出口 IP 的全部用户被锁 15 分钟（DoS 放大）。
    // 业务码失败只在 2xx 响应下判定，4xx/5xx 由 HTTP 状态单独覆盖，避免重复计数。
    const isLoginPost = req.method === 'POST';
    const businessFailed = res.statusCode < 400 && body && typeof body === 'object'
      && body.code !== undefined && body.code !== 0;
    if (isLoginPost && (res.statusCode >= 400 || businessFailed)) {
      const list = (loginAttempts.get(ip) || []).filter((t) => Date.now() - t < LOGIN_RATE_WINDOW);
      list.push(now);
      boundedSet(loginAttempts, ip, list);
    }
    return origJson(body);
  };
  next();
};
app.use(LOGIN_RATE_PATHS, loginThrottle);

// 静态文件（管理端构建产物）：content-hash 资源 1 年不可变强缓存，index.html 禁用缓存防发版陈旧
app.use(express.static(path.join(__dirname, '../web-admin/dist'), {
  etag: true,
  lastModified: true,
  setHeaders: (res, filePath) => {
    if (filePath.includes(`${path.sep}assets${path.sep}`)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (filePath.endsWith('index.html')) {
      res.setHeader('Cache-Control', 'no-cache');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=3600');
    }
  },
}));
// 上传文件（头像等）
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), { maxAge: '7d' }));

// SPA 路由回退：管理端 history 模式刷新 / 直达子页面时不 404
// 加 i 标志，与上面鉴权守卫及 Express 默认的大小写不敏感路由保持一致。
const DIST_INDEX = path.join(__dirname, '../web-admin/dist/index.html');
app.get(/^\/(?!api\/|assets\/|favicon\.ico).*/i, (req, res) => {
  if (!fs.existsSync(DIST_INDEX)) {
    return res.status(503).type('html').send(
      '<!doctype html><meta charset="utf-8"><title>StarClass</title>' +
      '<body style="font-family:system-ui,sans-serif;max-width:520px;margin:64px auto;padding:0 20px;line-height:1.6">' +
      '<h2>管理端页面尚未构建</h2>' +
      '<p>后端 API 已正常启动，但未检测到 <code>web-admin/dist/index.html</code>。</p>' +
      '<p>请在项目根目录执行 <code>npm run build:web</code> 或 <code>bash deploy.sh</code> 后刷新页面。</p>' +
      '</body>'
    );
  }
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(DIST_INDEX);
});

// Health check with DB probe: report 503 when the process is alive but the
// database is unusable, so Docker/pm2 don't route traffic to a dead DB.
app.get('/api/health', (req, res) => {
  try {
    db.prepare('SELECT 1').get();
    res.json({ code: 0, data: { status: 'ok', time: Date.now() }, message: '服务运行正常' });
  } catch (e) {
    console.error('[health] DB 探测失败:', e.message);
    res.status(503).json(fail('数据库不可用', 503, { status: 'db_error', time: Date.now() }));
  }
});

// API 路由
app.use('/api/auth', authRoutes);
app.use('/api/students', studentRoutes);
app.use('/api/schedules', scheduleRoutes);
app.use('/api/classes', classRoutes);
app.use('/api/checkin', checkinRoutes);
app.use('/api/membership', membershipRoutes);
app.use('/api/points', pointsRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/notifications', messageRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/settings', settingsRoutes.router);
app.use('/api/leave', leaveRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/api/growth', growthRoutes);
app.use('/api/followups', followupRoutes);
app.use('/api/payroll', payrollRoutes);
app.use('/api/comments', commentRoutes);
app.use('/api/makeup', makeupRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/attendances', attendanceRoutes);
app.use('/api/trial', trialRoutes);
app.use('/api/wxpay', wxpayRoutes);
app.use('/api/physical-tests', physicalTestRoutes);

// 顶层公开端点：机构称呼方案（小程序端 GET /api/terms，无需登录）
app.get('/api/terms', settingsRoutes.termsHandler);

// 显式 /api 404：所有已注册的 /api/* 路由都未匹配时，返回结构化 404（不影响已注册接口，也不影响 SPA 回退）
app.use('/api', (req, res) => {
  res.status(404).json(fail('接口不存在', 404));
});

// 统一错误处理（不暴露内部细节）
// 框架层 4xx 必须原样透出：body-parser 的非法 JSON（400）、超限（413）、
// 不支持的编码（415）都是**客户端**错误，此前一律被压成 500，导致
//   (a) 客户端格式错误被计入服务端故障，掩盖真实故障；
//   (b) 前端只显示「服务器开小差了」，排查方向被误导。
// 本应用路由从不调用 next(err)，到达此处的错误均来自框架中间件，故 err.status 可信。
const CLIENT_ERR_MSG = {
  400: '请求格式有误，请检查后重试',
  413: '请求内容过大，请缩减后重试',
  415: '不支持的请求编码格式',
};
app.use((err, req, res, next) => {
  const status = Number(err.status || err.statusCode) || 500;
  if (status >= 400 && status < 500) {
    console.warn('[Client Error]', status, err.type || err.message);
    return res.status(status).json(fail(CLIENT_ERR_MSG[status] || '请求有误，请检查后重试', status));
  }
  console.error('[Server Error]', err);
  res.status(500).json(fail('服务器开小差了，请稍后重试', 500));
});

// 启动
const server = app.listen(PORT, () => {
  console.log(`
  ╔═══════════════════════════════════════════════╗
  ║  星课 StarClass 后端服务已启动                     ║
  ║  🚀 http://localhost:${PORT}                    ║
  ║  📋 API 文档: http://localhost:${PORT}/api/health ║
  ╚═══════════════════════════════════════════════╝
  `);
  // 安全基线检查：关键安全配置仍为代码内默认值时给出明确告警（测试环境跳过）
  if (process.env.NODE_ENV !== 'test') {
    if (!process.env.STAFF_DEFAULT_PASSWORD) {
      // 与 utils/security.js 的真实行为对齐：生产模式不回落硬编码口令，
      // 而是生成一次性随机临时口令。旧文案恒定宣称「使用默认 123456」，
      // 会让管理员按日志去试 123456 却始终登录失败。
      if (process.env.NODE_ENV === 'production') {
        console.warn('[安全] 未设置 STAFF_DEFAULT_PASSWORD：新建/重置员工密码将生成 10 位随机临时口令，仅当次响应弹窗展示一次。如需统一初始口令请显式设置 STAFF_DEFAULT_PASSWORD。');
      } else {
        console.warn('[安全] 未设置 STAFF_DEFAULT_PASSWORD：本地/测试环境的员工初始/重置密码仍为 123456。正式部署请设置强随机值（如 openssl rand -hex 16）。');
      }
    }
    if (!process.env.JWT_SECRET) {
      console.warn('[安全] 未显式设置 JWT_SECRET：已使用自动生成的随机密钥（backend/db/.jwt-secret）。多实例部署请显式设置共享值，否则各实例 token 互不兼容。');
    }
  }
});

// 调优 Keep-Alive 超时（大于常见反向代理 60s 默认值，消除 502 Bad Gateway 竞态）
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

// 端口占用等 server 级错误兜底：非测试环境下立即退出，避免无监听端口的僵尸进程存活
server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`[Fatal] 端口 ${PORT} 已被占用，请先停止占用该端口的进程后再启动。`);
  } else {
    console.error('[Fatal] 服务启动失败:', err);
  }
  if (process.env.NODE_ENV !== 'test') {
    process.exit(1);
  }
});

// Process-level error fallback:
// - tests (NODE_ENV=test): log only, keep the process alive for require()-based suites;
// - production: an uncaught exception leaves the process in an unknown state, so
//   log and exit — pm2 / docker restart will bring up a clean instance.
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err && err.stack ? err.stack : err);
  if (process.env.NODE_ENV !== 'test') {
    process.exitCode = 1;
    setTimeout(() => process.exit(1), 500).unref();
  }
});
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});

// 限流 Map 周期性清理：避免 rateLimitMap / loginAttempts 长期运行无限增长导致内存泄漏
const MAP_CLEANUP_INTERVAL = 5 * 60 * 1000; // 每 5 分钟
setInterval(() => {
  try {
    const nowMs = Date.now();
    // 清理已过期的限流窗口
    for (const [ip, entry] of rateLimitMap) {
      if (!entry || nowMs > entry.resetAt) rateLimitMap.delete(ip);
    }
    // 清理过期的登录尝试记录
    for (const [ip, attempts] of loginAttempts) {
      const recent = (attempts || []).filter((t) => nowMs - t < LOGIN_RATE_WINDOW);
      if (recent.length === 0) loginAttempts.delete(ip);
      else loginAttempts.set(ip, recent);
    }
    // 清理过期的体验课预约频控记录（trial.js 内部 Map，无自清理）
    if (typeof trialRoutes.cleanupTrialPhoneLimits === 'function') {
      trialRoutes.cleanupTrialPhoneLimits();
    }
  } catch (e) {
    console.error('[MapCleanup] 清理失败:', e && e.stack ? e.stack : e);
  }
}, MAP_CLEANUP_INTERVAL);

// ============================================
// 续费提醒定时任务
// 每日 09:00 检查即将到期（15/7/1 天）的会员卡，向绑定家长推送站内通知
// ============================================
function formatDateMs(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function runRenewalReminders() {
  try {
    // 定期收缩 WAL（防止长时间运行后 WAL 过大导致读快照异常）
    try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch (e) { /* 忽略 */ }
    const result = generateRenewalReminders(Date.now());
    console.log(`[Reminder] 续费提醒检查完成（发送 ${result.sent} 条）`);
  } catch (err) {
    console.error('[Reminder] 续费提醒失败:', err.message);
  }
}

// ============================================
// 提醒任务统一调度（异步任务队列）
// 队列启用（ENABLE_JOB_WORKER=true）时，定时器只负责"投递任务"到 jobs 表，
// 由 worker 统一认领处理（SQLite 租约模式，等价于 SKIP LOCKED，杜绝多实例重复发送）；
// 未启用时降级为内联执行，保持原有行为不变。
// ============================================
function runInlineReminder(type) {
  try {
    if (type === 'renewal_reminder') runRenewalReminders();
    else if (type === 'low_class_reminder') runLowClassReminders();
    else if (type === 'class_reminder') runClassReminders();
  } catch (e) { console.error(`[Reminder:${type}] 失败:`, e.message); }
}

function scheduleReminder(type, initialDelayMs, intervalMs) {
  const fire = () => {
    try {
      if (process.env.ENABLE_JOB_WORKER === 'true') {
        queue.enqueue(db, { type, dueAt: Date.now() });
      } else {
        runInlineReminder(type);
      }
    } catch (e) { console.error(`[Reminder:${type}] 触发失败:`, e.message); }
  };
  setTimeout(fire, initialDelayMs);
  setInterval(fire, intervalMs);
}

// ============================================
// 会员卡过期状态流转
// status 的语义是「该卡当前是否有效」，但此前只有 leave.js 一处会写 'expired'，
// 已过期的卡长期停留在 'active'，使只按 status 过滤的查询（学员会员状态、
// 低课时提醒、取消订单回收卡、线索续费建议）把过期卡当作有效卡。
// 启动时先跑一次，保证首次提醒看到的 status 即为真值；此后每日一次。
// 该流转是幂等 UPDATE（第二次 WHERE 已无匹配行），不经任务队列也不会重复处理，
// 多实例并存同样安全。
// ============================================
function runCardExpirySweep() {
  try {
    const { expired } = expireOverdueCards(Date.now());
    if (expired > 0) console.log(`[CardExpiry] ${expired} 张会员卡已置为过期`);
  } catch (err) {
    console.error('[CardExpiry] 过期流转失败:', err.message);
  }
}
runCardExpirySweep();
// P1-37：24h 一次会让「已到期但 status 仍 active」的窗口长达一天，期间只按 status
// 过滤的查询会把过期卡当有效卡（可继续上课/扣课）。改为每小时一次，窗口缩到 1h；
// 该流转是幂等 UPDATE，多跑无副作用。
setInterval(runCardExpirySweep, 60 * 60 * 1000);

// ============================================
// 时效卡收入摊销结转（P1-A3）
// 时效卡学员到课不产生 deduction_logs，扣课路径的「扣课即结转」够不到它们；
// 若不在日任务里摊销，recognizedRevenue 永远缺时效卡部分、合同负债被系统性高估。
// 本任务按「已过有效期比例 × 实付价」摊销结转收入（utils/revenue.js），与次数卡的
// 到课结转（utils/attendance-revert.js / checkin.js）是两个独立台账、互不干扰 ——
// 时间卡行的 schedule_id 固定为 `timecard:<cardId>`，不会被排期回滚误删。
// 幂等：同卡只保留一行、delta ≤ 0 不写，重复调度与多实例安全。
// 注意：ENABLE_JOB_WORKER=true 时 worker 启动流程也会调一次 —— 属冗余但幂等，可接受。
// 该任务必须独立于 worker 调度：默认部署（不设 ENABLE_JOB_WORKER）下 worker 不启动，
// 若不在此处挂日任务，时效卡收入将永远不摊销，P1-A3 的修复等于没生效。
// ============================================
function runRevenueRecognitionSweep() {
  try {
    const { recognized, amount } = worker.runDailyMaintenance();
    if (recognized > 0) console.log(`[Revenue] 时效卡摊销结转 ${recognized} 张，本次新增确认收入 ${amount} 元`);
  } catch (err) {
    console.error('[Revenue] 时效卡摊销结转失败:', err.message);
  }
}
runRevenueRecognitionSweep();                                   // 启动时先跑一次
setInterval(runRevenueRecognitionSweep, 24 * 3600 * 1000);      // 此后每日一次

// ============================================
// 积分滚动过期（D1）
// 获赠积分约 24 个月后到期，日调度将到期流水从余额扣减。幂等、多实例安全。
// ============================================
function runPointsExpirySweep() {
  try {
    const expired = expirePoints(db, Date.now());
    if (expired > 0) console.log(`[PointsExpiry] 已过期回收积分 ${expired}`);
  } catch (err) {
    console.error('[PointsExpiry] 过期回收失败:', err.message);
  }
}
runPointsExpirySweep();
setInterval(runPointsExpirySweep, 24 * 3600 * 1000);

scheduleReminder('renewal_reminder', 30 * 1000, 24 * 3600 * 1000);
scheduleReminder('low_class_reminder', 45 * 1000, 24 * 3600 * 1000);
scheduleReminder('class_reminder', 10 * 1000, 30 * 60 * 1000);

// 启动异步任务队列 worker（默认关闭，需 ENABLE_JOB_WORKER=true 启用；启用后提醒走队列）
if (process.env.ENABLE_JOB_WORKER === 'true') {
  try {
    worker.startWorker(db, { intervalMs: 5000, batchSize: 5, leaseMs: 60000, backoffMs: 60000 });
    console.log('[worker] 异步任务队列已启动');
  } catch (e) {
    console.error('[worker] 启动失败（提醒将走内联降级）:', e.message);
  }
}

// ============================================
// 低课时预警定时任务
// 每日检查剩余课时 ≤ 阈值（默认 3）的会员卡，提醒家长续费
// ============================================
function runLowClassReminders() {
  try {
    const result = generateLowClassReminders(Date.now());
    console.log(`[Reminder] 低课时提醒检查完成（发送 ${result.sent} 条）`);
  } catch (err) {
    console.error('[Reminder] 低课时提醒失败:', err.message);
  }
}

// 低课时提醒已统一由 scheduleReminder('low_class_reminder') 调度（见上方）

// ============================================
// 训练开始前提醒定时任务
// 每 30 分钟扫描一次：在活动开始前 N 小时（推送规则可配），
// 向已报名该活动的绑定家长发送站内通知
// ============================================
function runClassReminders() {
  try {
    const result = generateClassReminders(Date.now());
    console.log(`[Reminder] 训练提醒检查完成（发送 ${result.sent} 条）`);
  } catch (err) {
    console.error('[Reminder] 训练提醒失败:', err.message);
  }
}

// 训练提醒已统一由 scheduleReminder('class_reminder') 调度（见上方）

// ============================================
// 每日 23:30 自动标记缺席
// 将已结束活动且未签到的登记成员标记为缺席
// ============================================
function runAutoAbsentDaily() {
  try {
    const result = checkinRoutes.runAutoAbsent();
    console.log(`[AutoAbsent] ${result.date} 标记缺席 ${result.markedCount} 人`);
  } catch (err) {
    console.error('[AutoAbsent] 失败:', err.message);
  }
}

function scheduleAutoAbsent() {
  const now = new Date();
  const next = new Date(now);
  next.setHours(23, 30, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  setTimeout(() => {
    runAutoAbsentDaily();
    scheduleAutoAbsent();
  }, next.getTime() - now.getTime());
}

scheduleAutoAbsent();
// 开机补跑：该任务 23:30 已过时顺延次日、targetDate 恒为当天；若服务在 23:30 宕机或重启，
// 当天缺席将永久漏标（其余定时任务都有「启动即跑」兜底，仅此一处例外）。
// runAutoAbsent 幂等（attendances 唯一索引兜底），重复执行安全；只标记「已结束且未签到」的场次。
runAutoAbsentDaily();

// ============================================
// 自动定时数据库备份
// 默认每天凌晨 2:00 执行，保留最近 30 份备份
// 可在系统设置中配置频率与保留数量
// ============================================
startScheduledBackup();

// ============================================
// 微信订阅消息定时推送
// 每 10 分钟扫描一次站内信，向已授权的微信用户推送订阅消息
// 需配置 WX_APPID / WX_SECRET 并在小程序端引导用户授权
// ============================================
function runSubscribeMsgPush() {
  if (!isSubscriptionEnabled()) return;
  batchSendFromNotifications()
    .then(result => {
      if (result.sent > 0) {
        console.log(`[SubscribeMsg] 推送完成：发送 ${result.sent}/${result.total} 条`);
      }
    })
    .catch(err => console.error('[SubscribeMsg] 推送失败:', err.message));
}

setTimeout(runSubscribeMsgPush, 60 * 1000);
setInterval(runSubscribeMsgPush, 10 * 60 * 1000);

// 优雅关闭（SIGTERM / SIGINT）。Docker exec-form CMD 下 node 是 PID 1，不注册处理器则
// `docker stop` 的 SIGTERM 不被处理，10s 后被 SIGKILL；注册后才会优雅关闭。
// 顺序：停止接受新连接 → 等在途请求 → WAL checkpoint → db.close()。
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('[shutdown] 收到 ' + signal + '，开始优雅关闭...');
  const forceTimer = setTimeout(function () {
    console.error('[shutdown] 超时，强制退出');
    try { db.close(); } catch (e) { console.error('[shutdown] db.close 失败:', e.message); }
    process.exit(1);
  }, 8000);
  forceTimer.unref();
  server.close(function () {
    clearTimeout(forceTimer);
    try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch (e) { console.error('[shutdown] wal_checkpoint 失败:', e.message); }
    try { db.close(); console.log('[shutdown] 数据库已关闭，退出'); } catch (e) { console.error('[shutdown] db.close 失败:', e.message); }
    process.exit(0);
  });
}
process.on('SIGTERM', function () { shutdown('SIGTERM'); });
process.on('SIGINT', function () { shutdown('SIGINT'); });

module.exports = app;
