const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');
const CACHE_TTL_MS = 5 * 60 * 1000;
const MOCK_PATH = path.join(__dirname, 'fixtures', 'mock-tournament.json');

let cachedTournament = null;

function createDateRange(year) {
  const start = new Date(Date.UTC(year, 2, 16));
  const end = new Date(Date.UTC(year, 3, 8));
  const dates = [];

  for (let current = new Date(start); current <= end; current.setUTCDate(current.getUTCDate() + 1)) {
    const y = current.getUTCFullYear();
    const m = String(current.getUTCMonth() + 1).padStart(2, '0');
    const d = String(current.getUTCDate()).padStart(2, '0');
    dates.push({
      key: `${y}-${m}-${d}`,
      pathPart: `${y}/${m}/${d}`,
    });
  }

  return dates;
}

function normalizeTeam(rawTeam, fallbackName = 'TBD') {
  if (!rawTeam) {
    return {
      name: fallbackName,
      seed: null,
      score: null,
      outcome: 'pending',
    };
  }

  const name = rawTeam.names?.short || rawTeam.names?.seo || rawTeam.description || rawTeam.school || rawTeam.name || fallbackName;
  const rawSeed = rawTeam.seed ?? rawTeam.rank ?? rawTeam?.names?.seed ?? null;
  const seed = rawSeed === '' || rawSeed === undefined ? null : Number(rawSeed) || String(rawSeed);
  const score = rawTeam.score === undefined || rawTeam.score === null || rawTeam.score === '' ? null : Number(rawTeam.score);

  return {
    name,
    seed,
    score: Number.isNaN(score) ? null : score,
    outcome: 'pending',
  };
}

function isFinalStatus(game) {
  const statusValues = [
    game?.gameState,
    game?.status,
    game?.gameStateString,
    game?.finalMessage,
  ].filter(Boolean).map((value) => String(value).toUpperCase());

  return statusValues.some((value) => value.includes('FINAL'));
}

function inferGameDate(game, fallbackDate) {
  return game?.startTimeEpoch ? new Date(Number(game.startTimeEpoch) * 1000).toISOString() : `${fallbackDate}T00:00:00.000Z`;
}

function normalizeGame(game, fallbackDate) {
  const away = normalizeTeam(game.away, 'Away team');
  const home = normalizeTeam(game.home, 'Home team');
  const isFinal = isFinalStatus(game);

  if (isFinal && away.score !== null && home.score !== null) {
    if (away.score > home.score) {
      away.outcome = 'won';
      home.outcome = 'lost';
    } else if (home.score > away.score) {
      home.outcome = 'won';
      away.outcome = 'lost';
    }
  }

  return {
    id: String(game.gameID || game.contestID || `${fallbackDate}-${away.name}-${home.name}`),
    date: inferGameDate(game, fallbackDate),
    round: game.bracketRound || game.round || 'Tournament',
    region: game.bracketRegion || game.region || '',
    status: isFinal ? 'final' : 'scheduled',
    label: game.title || `${away.name} vs. ${home.name}`,
    away,
    home,
  };
}

function summarizeTournament(scoreboards) {
  const tournamentGames = scoreboards
    .flatMap((scoreboard) => scoreboard.games || [])
    .filter((game) => game && game.bracketRound)
    .map((game) => normalizeGame(game, game._scoreboardDate || new Date().toISOString().slice(0, 10)))
    .sort((left, right) => new Date(left.date) - new Date(right.date));

  const teamsByName = new Map();
  const eliminatedTeams = new Set();
  const activeTeams = new Set();

  for (const game of tournamentGames) {
    for (const team of [game.away, game.home]) {
      if (!team.name || team.name === 'TBD') {
        continue;
      }

      const existing = teamsByName.get(team.name) || {
        name: team.name,
        seed: team.seed,
        latestResult: 'pending',
        latestGameDate: game.date,
        latestRound: game.round,
      };

      existing.seed = existing.seed ?? team.seed;
      existing.latestGameDate = game.date;
      existing.latestRound = game.round;

      if (game.status === 'final') {
        existing.latestResult = team.outcome;
      }

      teamsByName.set(team.name, existing);
      activeTeams.add(team.name);
    }

    if (game.status === 'final') {
      if (game.away.outcome === 'lost') {
        eliminatedTeams.add(game.away.name);
      }
      if (game.home.outcome === 'lost') {
        eliminatedTeams.add(game.home.name);
      }
    }
  }

  for (const loser of eliminatedTeams) {
    activeTeams.delete(loser);
  }

  const availableTeams = Array.from(activeTeams)
    .map((name) => teamsByName.get(name))
    .filter(Boolean)
    .sort((left, right) => left.name.localeCompare(right.name));

  const teamStatus = Object.fromEntries(
    Array.from(teamsByName.entries()).map(([name, team]) => [name, {
      seed: team.seed,
      latestResult: eliminatedTeams.has(name) ? 'lost' : team.latestResult,
      latestRound: team.latestRound,
      latestGameDate: team.latestGameDate,
      stillAlive: activeTeams.has(name),
    }])
  );

  return {
    availableTeams,
    teamStatus,
    games: tournamentGames,
    updatedAt: new Date().toISOString(),
  };
}

async function fetchScoreboardForDate(dateInfo) {
  const endpoint = `https://data.ncaa.com/casablanca/scoreboard/basketball-men/d1/${dateInfo.pathPart}/scoreboard.json`;
  const response = await fetch(endpoint, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; MMSurvivorPoolTracker/1.0)',
      'Accept': 'application/json,text/plain,*/*',
    },
  });

  if (response.status === 404) {
    return { games: [], _scoreboardDate: dateInfo.key };
  }

  if (!response.ok) {
    throw new Error(`NCAA request failed for ${dateInfo.key}: ${response.status}`);
  }

  const scoreboard = await response.json();
  return {
    ...scoreboard,
    _scoreboardDate: dateInfo.key,
  };
}

async function loadTournamentData() {
  if (process.env.USE_MOCK_DATA === '1') {
    const mock = JSON.parse(fs.readFileSync(MOCK_PATH, 'utf8'));
    return { ...mock, source: 'mock' };
  }

  if (cachedTournament && (Date.now() - cachedTournament.fetchedAt) < CACHE_TTL_MS) {
    return cachedTournament.payload;
  }

  const year = new Date().getUTCFullYear();
  const dates = createDateRange(year);
  const scoreboards = await Promise.all(dates.map(fetchScoreboardForDate));
  const payload = {
    ...summarizeTournament(scoreboards),
    source: 'ncaa',
    sourceUrl: 'https://data.ncaa.com/casablanca/scoreboard/basketball-men/d1/',
    seasonYear: year,
  };

  cachedTournament = {
    fetchedAt: Date.now(),
    payload,
  };

  return payload;
}

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

function sendFile(res, filePath) {
  const ext = path.extname(filePath);
  const contentTypes = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
  };

  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    res.writeHead(200, { 'Content-Type': contentTypes[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/api/tournament') {
    try {
      const tournament = await loadTournamentData();
      sendJson(res, 200, tournament);
    } catch (error) {
      sendJson(res, 502, {
        message: 'Unable to load live NCAA tournament data right now.',
        details: error.message,
      });
    }
    return;
  }

  const requestedPath = url.pathname === '/' ? '/index.html' : url.pathname;
  const safePath = path.normalize(requestedPath).replace(/^\.+/, '');
  const filePath = path.join(PUBLIC_DIR, safePath);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  sendFile(res, filePath);
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`MMSurvivorPoolTracker running on http://localhost:${PORT}`);
  });
}

module.exports = {
  createDateRange,
  summarizeTournament,
  normalizeGame,
  isFinalStatus,
  loadTournamentData,
  server,
};
