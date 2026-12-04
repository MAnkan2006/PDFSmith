import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import compressRouter from './routes/compress.js';
import protectRouter from './routes/protect.js';
import unlockRouter from './routes/unlock.js';
import { startTempSweep } from './middleware/cleanup.js';

const app = express();

app.set('trust proxy', 1);
app.use(helmet());
app.use(
  cors({
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    exposedHeaders: [
      'Content-Disposition',
      'X-Target-Met',
      'X-Target-Bytes',
      'X-Original-Bytes',
      'X-Compressed-Bytes',
      'X-Already-Under-Target',
      'X-Applied-Dpi',
      'X-Applied-Quality',
      'X-Compression-Passes',
    ],
  })
);
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
});

app.use('/api', apiLimiter);

app.use('/api/compress', compressRouter);
app.use('/api/protect', protectRouter);
app.use('/api/unlock', unlockRouter);

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'File exceeds the 100 MB limit.' });
    }
    return res.status(400).json({ error: err.message });
  }
  if (err) {
    return res.status(err.status || 400).json({ error: err.message || 'Bad request.' });
  }
  return next();
});

startTempSweep();

const port = process.env.PORT || 5000;
app.listen(port, () => {
  console.log(`PDFForge server listening on port ${port}`);
});
