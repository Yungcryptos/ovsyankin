const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const Database = require('better-sqlite3');
const xss = require('xss');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const dataPath = path.join(__dirname, 'data', 'releases.json');
const siteData = JSON.parse(fs.readFileSync(dataPath, 'utf8'));

const db = new Database(path.join(__dirname, 'data', 'comments.db'));
db.exec(`
  CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entityType TEXT NOT NULL CHECK(entityType IN ('track','release')),
    entityId TEXT NOT NULL,
    nickname TEXT NOT NULL,
    message TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    ipHash TEXT NOT NULL
  );
`);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'https:'],
        mediaSrc: ["'self'", 'https:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"]
      }
    }
  })
);
app.use(express.json({ limit: '32kb' }));
app.use(express.static(path.join(__dirname, 'public')));

const commentLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 6,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Слишком много комментариев. Попробуйте позже.' }
});

const captchaStore = new Map();
const CAPTCHA_TTL = 2 * 60 * 1000;

const spamWords = ['http://', 'https://', 'viagra', 'casino', 'crypto giveaway', 'ставки'];

const sanitizeText = (value, maxLength) =>
  xss(String(value || ''), {
    whiteList: {},
    stripIgnoreTag: true,
    stripIgnoreTagBody: ['script']
  })
    .trim()
    .slice(0, maxLength);

const getIpHash = (req) => {
  const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown';
  return crypto.createHash('sha256').update(String(ip)).digest('hex');
};

const isKnownEntity = (entityType, entityId) => {
  if (entityType === 'release') {
    return siteData.releases.some((release) => release.id === entityId);
  }

  if (entityType === 'track') {
    return siteData.releases.some((release) => release.tracks.some((track) => track.id === entityId));
  }

  return false;
};

app.get('/api/site-data', (_req, res) => {
  res.json(siteData);
});

app.get('/api/captcha', (_req, res) => {
  const a = Math.floor(Math.random() * 9) + 1;
  const b = Math.floor(Math.random() * 9) + 1;
  const id = crypto.randomUUID();

  captchaStore.set(id, {
    answer: String(a + b),
    expiresAt: Date.now() + CAPTCHA_TTL
  });

  res.json({ id, question: `${a} + ${b}` });
});

app.get('/api/comments', (req, res) => {
  const entityType = sanitizeText(req.query.entityType, 20);
  const entityId = sanitizeText(req.query.entityId, 80);

  if (!isKnownEntity(entityType, entityId)) {
    return res.status(404).json({ error: 'Сущность не найдена' });
  }

  const stmt = db.prepare(
    'SELECT id, nickname, message, createdAt FROM comments WHERE entityType = ? AND entityId = ? ORDER BY id DESC LIMIT 50'
  );
  const comments = stmt.all(entityType, entityId);
  return res.json(comments);
});

app.post('/api/comments', commentLimiter, (req, res) => {
  const entityType = sanitizeText(req.body.entityType, 20);
  const entityId = sanitizeText(req.body.entityId, 80);
  const nickname = sanitizeText(req.body.nickname || 'Аноним', 24) || 'Аноним';
  const message = sanitizeText(req.body.message, 500);
  const captchaId = sanitizeText(req.body.captchaId, 64);
  const captchaAnswer = sanitizeText(req.body.captchaAnswer, 8);

  if (!isKnownEntity(entityType, entityId)) {
    return res.status(400).json({ error: 'Некорректная сущность' });
  }

  if (message.length < 3) {
    return res.status(400).json({ error: 'Комментарий слишком короткий' });
  }

  const blocked = spamWords.some((word) => message.toLowerCase().includes(word));
  if (blocked) {
    return res.status(400).json({ error: 'Комментарий отклонён фильтром спама' });
  }

  const challenge = captchaStore.get(captchaId);
  captchaStore.delete(captchaId);

  if (!challenge || challenge.expiresAt < Date.now() || challenge.answer !== captchaAnswer) {
    return res.status(400).json({ error: 'Неверный CAPTCHA-ответ' });
  }

  const createdAt = new Date().toISOString();
  const ipHash = getIpHash(req);

  const stmt = db.prepare(
    'INSERT INTO comments (entityType, entityId, nickname, message, createdAt, ipHash) VALUES (?, ?, ?, ?, ?, ?)'
  );
  stmt.run(entityType, entityId, nickname, message, createdAt, ipHash);

  return res.status(201).json({ ok: true });
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Ovsyankin platform running on http://localhost:${PORT}`);
});
