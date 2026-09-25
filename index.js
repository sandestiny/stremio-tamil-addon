// Tamil Movies & Series — Stremio catalog addon
// Lists Tamil-language (original language = ta) movies and web series from TMDB.
// Items that have an IMDb ID use it, so Cinemeta + your existing stream addons work.
// Items without one use a "tmdb:" ID and get full details from this addon.

const { addonBuilder, serveHTTP } = require("stremio-addon-sdk");

const TMDB_KEY = (process.env.TMDB_API_KEY || "").trim();
const PORT = Number(process.env.PORT) || 7000;
const LANG = "ta"; // ISO 639-1 code for Tamil
const TMDB = "https://api.themoviedb.org/3";
const IMG = "https://image.tmdb.org/t/p";
const PAGE_SIZE = 20; // TMDB returns 20 results per page
const HOUR = 60 * 60 * 1000;

if (!TMDB_KEY) {
  console.error("Missing TMDB_API_KEY environment variable. Get a free key at themoviedb.org.");
  process.exit(1);
}

// ---------- small in-memory cache ----------
const cache = new Map();
async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  const value = await fn(); // errors are not cached
  cache.set(key, { value, expires: Date.now() + ttlMs });
  if (cache.size > 10000) cache.delete(cache.keys().next().value);
  return value;
}

// ---------- TMDB client (accepts v3 API key or v4 read token) ----------
async function tmdb(path, params = {}) {
  const url = new URL(TMDB + path);
  const headers = { accept: "application/json" };
  if (TMDB_KEY.startsWith("eyJ")) headers.Authorization = `Bearer ${TMDB_KEY}`;
  else url.searchParams.set("api_key", TMDB_KEY);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  }
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`TMDB ${res.status} on ${path}`);
  return res.json();
}

// ---------- genres ----------
const MOVIE_GENRES = {
  Action: 28, Adventure: 12, Animation: 16, Comedy: 35, Crime: 80, Documentary: 99,
  Drama: 18, Family: 10751, Fantasy: 14, History: 36, Horror: 27, Music: 10402,
  Mystery: 9648, Romance: 10749, "Science Fiction": 878, Thriller: 53, War: 10752,
};
const SERIES_GENRES = {
  "Action & Adventure": 10759, Animation: 16, Comedy: 35, Crime: 80, Documentary: 99,
  Drama: 18, Family: 10751, Kids: 10762, Mystery: 9648, Reality: 10764,
  "Sci-Fi & Fantasy": 10765, Soap: 10766, Talk: 10767, "War & Politics": 10768,
};

// ---------- catalogs ----------
const CATALOGS = {
  "tamil-movies-popular": { type: "movie", name: "Tamil Movies – Popular", sort: "popularity.desc" },
  "tamil-movies-new": { type: "movie", name: "Tamil Movies – New Releases", sort: "primary_release_date.desc", upToToday: true },
  "tamil-movies-top": { type: "movie", name: "Tamil Movies – Top Rated", sort: "vote_average.desc", minVotes: 25 },
  "tamil-series-popular": { type: "series", name: "Tamil Series – Popular", sort: "popularity.desc" },
  "tamil-series-new": { type: "series", name: "Tamil Series – Latest", sort: "first_air_date.desc", upToToday: true },
  "tamil-series-top": { type: "series", name: "Tamil Series – Top Rated", sort: "vote_average.desc", minVotes: 10 },
};

const manifest = {
  id: "community.tamil.movies.series",
  version: "1.0.0",
  name: "Tamil Movies & Series",
  description:
    "Browse and search Tamil-language movies and web series (popular, new, top rated, by genre). " +
    "Catalog data from TMDB; playback uses the stream addons you already have installed.",
  resources: ["catalog", "meta"],
  types: ["movie", "series"],
  idPrefixes: ["tmdb:"],
  catalogs: [
    ...Object.entries(CATALOGS).map(([id, c]) => ({
      type: c.type,
      id,
      name: c.name,
      extra: [
        { name: "genre", options: Object.keys(c.type === "movie" ? MOVIE_GENRES : SERIES_GENRES) },
        { name: "skip" },
      ],
    })),
    { type: "movie", id: "tamil-movies-search", name: "Tamil Movies", extra: [{ name: "search", isRequired: true }] },
    { type: "series", id: "tamil-series-search", name: "Tamil Series", extra: [{ name: "search", isRequired: true }] },
  ],
  behaviorHints: { configurable: false },
};

// ---------- helpers ----------
const kindOf = (type) => (type === "movie" ? "movie" : "tv");
const today = () => new Date().toISOString().slice(0, 10);
const toIso = (d) => (d ? new Date(d).toISOString() : undefined);
const img = (size, p) => (p ? `${IMG}/${size}${p}` : undefined);

async function discover(catId, extra) {
  const c = CATALOGS[catId];
  const kind = kindOf(c.type);
  const genres = c.type === "movie" ? MOVIE_GENRES : SERIES_GENRES;
  const page = Math.floor((Number(extra.skip) || 0) / PAGE_SIZE) + 1;
  if (page > 500) return []; // TMDB page limit
  const params = {
    with_original_language: LANG,
    sort_by: c.sort,
    page,
    include_adult: false,
    with_genres: extra.genre ? genres[extra.genre] : undefined,
    "vote_count.gte": c.minVotes,
  };
  if (c.upToToday) params[kind === "movie" ? "primary_release_date.lte" : "first_air_date.lte"] = today();
  const data = await tmdb(`/discover/${kind}`, params);
  return data.results || [];
}

async function search(type, query) {
  const kind = kindOf(type);
  const first = await tmdb(`/search/${kind}`, { query, page: 1, include_adult: false });
  const extraPages = Math.min(first.total_pages || 1, 3);
  const rest = await Promise.all(
    Array.from({ length: extraPages - 1 }, (_, i) =>
      tmdb(`/search/${kind}`, { query, page: i + 2, include_adult: false }).catch(() => ({ results: [] }))
    )
  );
  return [first, ...rest].flatMap((p) => p.results || []).filter((r) => r.original_language === LANG);
}

async function imdbId(kind, tmdbId) {
  try {
    return await cached(`ext:${kind}:${tmdbId}`, 24 * 7 * HOUR, async () =>
      (await tmdb(`/${kind}/${tmdbId}/external_ids`)).imdb_id || null
    );
  } catch {
    return null;
  }
}

async function toPreview(item, type) {
  const imdb = await imdbId(kindOf(type), item.id);
  const date = item.release_date || item.first_air_date || "";
  return {
    id: imdb || `tmdb:${item.id}`,
    type,
    name: item.title || item.name || item.original_title || item.original_name,
    poster: img("w500", item.poster_path),
    posterShape: "poster",
    background: img("w1280", item.backdrop_path),
    description: item.overview || undefined,
    releaseInfo: date.slice(0, 4) || undefined,
  };
}

async function movieMeta(id) {
  const m = await tmdb(`/movie/${id}`, { append_to_response: "credits" });
  return {
    id: `tmdb:${m.id}`,
    type: "movie",
    name: m.title || m.original_title,
    poster: img("w500", m.poster_path),
    background: img("original", m.backdrop_path),
    description: m.overview || undefined,
    releaseInfo: (m.release_date || "").slice(0, 4) || undefined,
    released: toIso(m.release_date),
    runtime: m.runtime ? `${m.runtime} min` : undefined,
    genres: (m.genres || []).map((g) => g.name),
    cast: (m.credits?.cast || []).slice(0, 10).map((p) => p.name),
    director: (m.credits?.crew || []).filter((p) => p.job === "Director").map((p) => p.name),
    language: "Tamil",
  };
}

async function seriesMeta(id) {
  const s = await tmdb(`/tv/${id}`, { append_to_response: "credits" });
  const seasonNums = (s.seasons || []).filter((x) => x.episode_count > 0).map((x) => x.season_number);
  const videos = [];
  // TMDB allows up to 20 appended requests per call
  for (let i = 0; i < seasonNums.length; i += 20) {
    const chunk = seasonNums.slice(i, i + 20);
    const d = await tmdb(`/tv/${id}`, { append_to_response: chunk.map((n) => `season/${n}`).join(",") });
    for (const n of chunk) {
      for (const ep of d[`season/${n}`]?.episodes || []) {
        videos.push({
          id: `tmdb:${s.id}:${n}:${ep.episode_number}`,
          title: ep.name || `Episode ${ep.episode_number}`,
          season: n,
          episode: ep.episode_number,
          released: toIso(ep.air_date) || toIso(s.first_air_date) || new Date(0).toISOString(),
          thumbnail: img("w300", ep.still_path),
          overview: ep.overview || undefined,
        });
      }
    }
  }
  const start = (s.first_air_date || "").slice(0, 4);
  const ended = ["Ended", "Canceled"].includes(s.status);
  const end = ended ? (s.last_air_date || "").slice(0, 4) : "";
  return {
    id: `tmdb:${s.id}`,
    type: "series",
    name: s.name || s.original_name,
    poster: img("w500", s.poster_path),
    background: img("original", s.backdrop_path),
    description: s.overview || undefined,
    releaseInfo: start ? (end && end !== start ? `${start}–${end}` : ended ? start : `${start}–`) : undefined,
    genres: (s.genres || []).map((g) => g.name),
    cast: (s.credits?.cast || []).slice(0, 10).map((p) => p.name),
    language: "Tamil",
    videos,
  };
}

// ---------- handlers ----------
const builder = new addonBuilder(manifest);

builder.defineCatalogHandler(async ({ type, id, extra = {} }) => {
  try {
    let items;
    if (id.endsWith("-search")) {
      const q = (extra.search || "").trim();
      if (!q) return { metas: [] };
      items = await cached(`search:${type}:${q.toLowerCase()}`, HOUR, () => search(type, q));
    } else if (CATALOGS[id]) {
      items = await cached(`cat:${id}:${extra.genre || ""}:${extra.skip || 0}`, 6 * HOUR, () => discover(id, extra));
    } else {
      return { metas: [] };
    }
    const metas = await Promise.all(items.map((it) => toPreview(it, type)));
    return { metas, cacheMaxAge: 6 * 3600 };
  } catch (e) {
    console.error("catalog error:", e.message);
    return { metas: [] };
  }
});

builder.defineMetaHandler(async ({ type, id }) => {
  const match = /^tmdb:(\d+)/.exec(id);
  if (!match) return { meta: null };
  try {
    const meta = await cached(`meta:${type}:${match[1]}`, 12 * HOUR, () =>
      type === "movie" ? movieMeta(match[1]) : seriesMeta(match[1])
    );
    return { meta, cacheMaxAge: 12 * 3600 };
  } catch (e) {
    console.error("meta error:", e.message);
    return { meta: null };
  }
});

serveHTTP(builder.getInterface(), { port: PORT });
