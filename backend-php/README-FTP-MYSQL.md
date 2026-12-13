# Vet360 — Nasazení na klasický český webhosting (FTP + MySQL + PHP 8.1+)

Tento návod popisuje jednorázové i opakované nasazení kompletní aplikace **Vet360** (Desktop, Terénní mobil, Tablet, Klientský portál + PHP 8.1+ PDO REST API) na běžný sdílený český hosting (Webglobe, Wedos, Active24, Forpsi apod.).

---

## Požadavky hostingu
- **PHP:** `8.1` nebo novější (s rozšířeními `pdo_mysql`, `curl`, `json`, `mbstring`, `openssl`).
- **Databáze:** `MySQL 8.0+` nebo `MariaDB 10.4+` (`utf8mb4`).
- **Web server:** Apache s povoleným `mod_rewrite` a `.htaccess`.
- **HTTPS certifikát (Let's Encrypt):** nutný pro mikrofon (diktování), kameru (focení/čárové kódy) a GPS na mobilu/tabletu.

---

## Krok 1 — Sestavení FTP balíčku na vašem PC

V kořenové složce projektu spusťte jediný příkaz:

```powershell
npm run build:ftp
```

Tím se sestaví čistá složka **`dist-ftp/`**, připravená 1:1 k nahrání na webhosting:
- `/index.html`, `/assets/`, `/sw.js` — **Desktop** (`https://vase-domena.cz/`)
- `/mobile/` — **Terénní mobilní aplikace** (`https://vase-domena.cz/mobile/`)
- `/tablet/` — **Stájový / ordinační tablet** (`https://vase-domena.cz/tablet/`)
- `/portal/` — **Klientský portál** (`https://vase-domena.cz/portal/`)
- `/.htaccess` — Apache routování pro všechny 4 aplikace i `/api/v1/*`
- `/api/` — PHP 8.1+ PDO backend (`index.php`, `src/`, `config.example.php`, `database/*.sql`, `uploads/`)

---

## Krok 2 — Import MySQL databáze (phpMyAdmin / Adminer)

1. V administraci hostingu vytvořte novou MySQL databázi (např. `vet360_db`) a uživatele s heslem.
2. Otevřete **phpMyAdmin** (nebo Adminer), vyberte tuto databázi a v záložce **Import**:
   - Nejprve naimportujte soubor `dist-ftp/api/database/install.mysql.sql` (vytvoří všechny tabulky Core, M01–M04 a indexy).
   - Následně (pro novou praxi) naimportujte `dist-ftp/api/database/seed.mysql.sql` (založí výchozí praxi, ordinaci/auto, šablony pokynů a počáteční účet administrátora).
3. Výchozí přihlášení administrátora po importu `seed.mysql.sql`:
   - **E-mail:** `admin@vet360-praxe.cz`
   - **Heslo:** `Vet360Admin!2026`
   - **DŮLEŽITÉ:** Ihned po prvním přihlášení si v sekci **Nastavení → Můj účet** změňte heslo!

---

## Krok 3 — Konfigurace `api/config.php`

1. Zkopírujte `dist-ftp/api/config.example.php` jako **`api/config.php`** (buď lokálně před nahráním, nebo po nahrání přes FTP).
2. Vyplňte přihlašovací údaje z kroku 2 (`db_host`, `db_name`, `db_user`, `db_pass`).
3. Vygenerujte silný náhodný `jwt_secret` (min. 32 znaků), např. v PowerShellu:
   ```powershell
   [Convert]::ToHexString((1..32 | ForEach-Object { Get-Random -Maximum 256 }))
   ```
4. *(Volitelné)* Pokud má praxe zapnutý placený AI modul **M11**, doplňte `gemini_api_key`.

> **Bezpečnost:** Root `.htaccess` automaticky zakazuje stažení `config.php`, `.sql` souborů i zdrojových kódů v `api/src/` a `api/database/` přes prohlížeč.

---

## Krok 4 — Nahrání na server přes FTP / FTPS

1. Připojte se přes FileZilla nebo WinSCP (doporučujeme šifrované FTPS / SFTP) do kořenové složky webu domény (obvykle `www/` nebo `public_html/`).
2. Nahrajte **veškerý obsah** složky `dist-ftp/` (včetně skrytých souborů `.htaccess` a `api/uploads/.htaccess`!).
3. Ověřte v hostingu zapnutí **Let's Encrypt HTTPS** a případně v kořenovém `.htaccess` odkomentujte řádky pro automatické přesměrování HTTP → HTTPS.

---

## Krok 5 — Rychlý test po nasazení (Smoke Check)

1. Otevřete `https://vase-domena.cz/api/v1/health` → mělo by vrátit JSON:
   `{"ok":true,"service":"vet360-php-api","version":"0.1.0"}`
2. Otevřete `https://vase-domena.cz/` → zobrazí se přihlašovací obrazovka **bez předvyplněných demo hesel** (předvyplnění funguje jen na `localhost`).
3. Otestujte i `https://vase-domena.cz/mobile/`, `/tablet/` a `/portal/` + přihlášení administrátorským účtem.
