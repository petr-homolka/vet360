# Vet360 – Nasazení na český webhosting (Webglobe + PHP 8.3 + MySQL/MariaDB)

## Požadavky na hosting
- PHP 8.3 nebo novější (s rozšířeními `pdo_mysql`, `json`, `mbstring`)
- MySQL 8.0+ nebo MariaDB 10.6+ (UTF-8 `utf8mb4_unicode_ci`)
- Apache s `mod_rewrite` (pro `.htaccess`) nebo Nginx

## Postup nasazení
1. Vytvořte v administraci Webglobe prázdnou MySQL/MariaDB databázi `vet360`.
2. Naimportujte `database/schema.mysql.sql` (obsahuje kompletní více-praxovou strukturu Jádra i tabulky pro český registr léčiv ÚSKVBL).
3. Nasměrujte doménu API (např. `api.vet360.cz`) do složky `backend-php/public/`.
4. Nastavte proměnné prostředí (nebo `.env` načtený hostingem):
   - `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS`
5. Sestavte produkční balíčky 4 frontendových PWA aplikací (`npm run build` z kořene) a nahrajte jejich složky `dist/` na subdomény:
   - `app.vet360.cz` ← `apps/desktop/dist`
   - `m.vet360.cz` ← `apps/mobile/dist`
   - `tablet.vet360.cz` ← `apps/tablet/dist`
   - `portal.vet360.cz` ← `apps/portal/dist`
6. Nastavte denní zálohování 3-2-1 (CRON export databáze + nahraných příloh na externí EU úložiště).
