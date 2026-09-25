# Tamil Movies & Series — Stremio addon

Catalog addon that lists **Tamil-language movies and web series** (TMDB original language = Tamil):

- Tamil Movies – Popular / New Releases / Top Rated
- Tamil Series – Popular / Latest / Top Rated
- Genre filter on every catalog (Discover tab), paging to the end of TMDB's list
- Search (movies + series), with non-Tamil results filtered out

Titles with an IMDb ID are returned with that ID, so Stremio's Cinemeta shows the details and your
existing stream addons can find playback sources. Titles without an IMDb ID (common for smaller Tamil
web series) get full details — seasons, episodes, cast — from this addon itself.

## 1. Get a free TMDB key
themoviedb.org → sign up → Settings → API → copy the **API Key** (or the longer "Read Access Token"; both work).

## 2. Deploy (free, no computer needed beyond a browser)
1. Create a GitHub repo and upload `index.js`, `package.json`, `README.md`.
2. On render.com: New → Web Service → connect the repo.
   - Build command: `npm install`
   - Start command: `npm start`
   - Environment variable: `TMDB_API_KEY` = your key
3. Once live, your manifest is at `https://<your-service>.onrender.com/manifest.json`.

Render's free tier sleeps when idle, so the first load after a break can take ~30–60 s.
Any Node 18+ host works the same way (Railway, Koyeb, a VPS, etc.).

## 3. Install in Stremio
Paste the manifest URL into Stremio's addon search box (or open the service's root URL and tap
**Install**). The catalogs appear on the Board and in Discover.

## Run locally
```
npm install
TMDB_API_KEY=your_key npm start
# → http://127.0.0.1:7000/manifest.json
```

## Notes
- "Tamil" here means the title's original language is Tamil. TMDB doesn't track dubbed audio tracks,
  so Tamil-dubbed versions of other-language films aren't listed.
- Responses are cached in memory (catalogs 6 h, details 12 h) to stay well inside TMDB rate limits.
