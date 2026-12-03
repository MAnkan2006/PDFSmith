import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { TOOLS } from '../src/tools.config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const siteOrigin = (process.env.SITE_URL || 'https://pdfforge.app').replace(/\/$/, '');

const urls = ['/', ...TOOLS.map((t) => t.path)];
const xml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...urls.map((u) => `  <url><loc>${siteOrigin}${u}</loc></url>`),
  '</urlset>',
  '',
].join('\n');

fs.writeFileSync(path.join(__dirname, '../public/sitemap.xml'), xml, 'utf8');
console.log(`Generated sitemap.xml with ${urls.length} URLs.`);
