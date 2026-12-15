#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist-ftp');

function copyDirRecursive(src, dst) {
  if (!fs.existsSync(src)) {
    throw new Error(`Zdrojová složka neexistuje: ${src}. Spusťte nejprve npm run build.`);
  }
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function summarizeTree(dir) {
  let files = 0;
  let bytes = 0;
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.isFile()) {
        files++;
        bytes += fs.statSync(p).size;
      }
    }
  };
  walk(dir);
  return { files, bytes };
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

// 1) Statické frontendy (Desktop v kořeni + Mobile/Tablet/Portál v podsložkách)
copyDirRecursive(path.join(rootDir, 'apps', 'desktop', 'dist'), outDir);
copyDirRecursive(path.join(rootDir, 'apps', 'mobile', 'dist'), path.join(outDir, 'mobile'));
copyDirRecursive(path.join(rootDir, 'apps', 'tablet', 'dist'), path.join(outDir, 'tablet'));
copyDirRecursive(path.join(rootDir, 'apps', 'portal', 'dist'), path.join(outDir, 'portal'));

// 2) Apache root .htaccess
fs.copyFileSync(path.join(rootDir, 'backend-php', 'apache-root.htaccess'), path.join(outDir, '.htaccess'));

// 3) PHP 8.1+ REST API do /api/
const apiDir = path.join(outDir, 'api');
fs.mkdirSync(apiDir, { recursive: true });
fs.copyFileSync(path.join(rootDir, 'backend-php', 'public', 'index.php'), path.join(apiDir, 'index.php'));
fs.copyFileSync(path.join(rootDir, 'backend-php', 'config.example.php'), path.join(apiDir, 'config.example.php'));
copyDirRecursive(path.join(rootDir, 'backend-php', 'src'), path.join(apiDir, 'src'));

// 4) SQL instalační a seed soubory do /api/database/
const dbOutDir = path.join(apiDir, 'database');
fs.mkdirSync(dbOutDir, { recursive: true });
fs.copyFileSync(
  path.join(rootDir, 'backend-php', 'database', 'install.mysql.sql'),
  path.join(dbOutDir, 'install.mysql.sql')
);
fs.copyFileSync(
  path.join(rootDir, 'backend-php', 'database', 'seed.mysql.sql'),
  path.join(dbOutDir, 'seed.mysql.sql')
);

// 4b) Taxonomie druhů a plemen zvířat do /api/data/taxonomy/ (aktualizovatelná přehráním JSONů)
const taxSrcDir = path.join(rootDir, 'data', 'taxonomy');
if (fs.existsSync(taxSrcDir)) {
  const taxOutDir = path.join(apiDir, 'data', 'taxonomy');
  fs.mkdirSync(taxOutDir, { recursive: true });
  for (const name of ['species.json', 'breeds.json', 'metadata.json']) {
    const src = path.join(taxSrcDir, name);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(taxOutDir, name));
    }
  }
}

// 5) Bezpečná složka /api/uploads/ se zákazem spouštění PHP skriptů
const uploadsDir = path.join(apiDir, 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });
fs.writeFileSync(
  path.join(uploadsDir, '.htaccess'),
  [
    '# Zákaz spouštění PHP či CGI skriptů v nahraných souborech',
    '<FilesMatch "(?i)\\.(php\\d?|phtml|phar|pl|py|cgi)$">',
    '  <IfModule mod_authz_core.c>',
    '    Require all denied',
    '  </IfModule>',
    '  <IfModule !mod_authz_core.c>',
    '    Order allow,deny',
    '    Deny from all',
    '  </IfModule>',
    '</FilesMatch>',
    '',
  ].join('\n'),
  'utf8'
);

const { files, bytes } = summarizeTree(outDir);
console.log(`Vet360 FTP balíček sestaven v: ${outDir}`);
console.log(`Celkem souborů: ${files} · Celková velikost: ${(bytes / (1024 * 1024)).toFixed(2)} MB`);
