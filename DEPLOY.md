# Vet360 – Nasazení na testovací server (Docker & Cloud)

Vet360 běží jako **jeden sjednocený kontejner na jediném portu (`PORT=3001`)**. Backend zároveň servíruje všechny frontendové aplikace pod jednou doménou a jedním HTTPS certifikátem:

| Aplikace | Cesta | Účel |
|---|---|---|
| **Desktop** | `/` | Hlavní webová kancelář pro ordinaci a správu praxe |
| **Mobil (Terén)** | `/mobile/` | Nativně stylovaná terénní PWA pro veterináře v terénu |
| **Tablet** | `/tablet/` | Tabletový přehled s podpisem souhlasu |
| **Klientský portál** | `/portal/` | Portál pro majitele zvířat |
| **Healthcheck & API** | `/api/v1/health` | REST API všech modulů |

---

## Možnost A: Rychlé trvalé nasazení 24/7 na Railway nebo Render (doporučeno)

Obě služby automaticky vytvoří **veřejnou HTTPS URL zdarma na své subdoméně** (nutné pro kameru, GPS a hlasové diktování na mobilu) a udrží aplikaci online nepřetržitě i při vypnutém PC.

### Railway (`railway.json`)
1. Nahrajte repozitář na GitHub a v [Railway](https://railway.app/) vyberte **New Project → Deploy from GitHub repo**.
2. Railway automaticky rozpozná `Dockerfile` a `railway.json`.
3. Přidejte **Volume** připojený na cestu `/data` (aby se při restartech neztrácela SQLite databáze).
4. V **Variables** nastavte `VET360_DB_PATH=/data/vet360.sqlite` (případně `GEMINI_API_KEY`).
5. Vygenerujte veřejnou doménu (**Settings → Networking → Generate Domain**) a odkaz `/mobile/` nebo `/` pošlete klientovi e-mailem.

### Render (`render.yaml`)
1. V [Render Dashboard](https://dashboard.render.com/) zvolte **New → Blueprint** a připojte tento repozitář.
2. Soubor `render.yaml` automaticky nakonfiguruje Docker build, healthcheck `/api/v1/health` i trvalý disk `/data` (`VET360_DB_PATH=/data/vet360.sqlite`).
3. Na bezplatném/startovním tarifu získáte veřejnou HTTPS adresu typu `https://vet360.onrender.com`.

---

## Možnost B: Vlastní VPS server přes Docker Compose

Vyžaduje Linux VPS s nainstalovaným Dockerem a doménu směřující na IP serveru.

```bash
cp .env.example .env
# volitelně doplňte GEMINI_API_KEY a CORS_ORIGIN v .env
docker compose up -d --build
```

Pro automatické HTTPS před kontejner vložte například **Caddy** (`/etc/caddy/Caddyfile`):

```caddy
test.mojedomena.cz {
    reverse_proxy localhost:3001
}
```

---

## Možnost C: Lokální otestování sjednoceného serveru (bez Dockeru)

```bash
npm run build:all
npm start
```

Server poběží na `http://localhost:3001` (Desktop na `/`, Mobil na `/mobile/`).

---

## Výchozí testovací účty (demo databáze)

- **Veterinářka / správce praxe:** `jana@vet360.cz` / `vet360-demo`
- **Asistentka:** `sestra@vet360.cz` / `vet360-demo`
- **Klient (portál majitele):** `klient@vet360.cz` / `vet360-demo`

> **Bezpečnostní upozornění před ostrým pilotem:** Změňte výchozí hesla v Nastavení účtu a omezte `CORS_ORIGIN` na vaši konkrétní testovací doménu.
