const LEAGUES = [
  { id: "nba", name: "NBA", path: "basketball/nba", badge: "NBA" },
  { id: "nfl", name: "NFL", path: "football/nfl", badge: "NFL" },
];
const REFRESH_MS = 30_000;
const $ = (selector) => document.querySelector(selector);
const esc = (value = "") => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const clockTime = (date = new Date()) => new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" }).format(date);
const dateLabel = (dateString) => new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date(`${dateString}T12:00:00`));
const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const americanProbability = (odds) => { const n = Number(odds); if (!Number.isFinite(n) || !n) return null; return n > 0 ? 100 / (n + 100) : Math.abs(n) / (Math.abs(n) + 100); };

let games = [];
let activeSport = "all";
let activeFilter = "all";
let activeView = "games";
let selectedTeam = "";
let searchQuery = "";
let onlyFavorites = false;
let refreshing = false;
let refreshSeconds = 30;
let favoriteTeams = readJSON("pulse-favorites", []);
let trackedProps = readJSON("pulse-props", []);
let teamsByLeague = { nba: [], nfl: [] };
let lastSuccess = { nba: null, nfl: null };
let latestStats = {};

function readJSON(key, fallback) { try { const value = JSON.parse(localStorage.getItem(key) || "null"); return value ?? fallback; } catch { return fallback; } }
function gameStatus(event) {
  const comp = event.competitions?.[0] || {};
  const status = comp.status || event.status || {};
  return { state: status.type?.state || "pre", detail: status.type?.shortDetail || status.type?.detail || "Scheduled", clock: status.displayClock || "", period: status.period || 0 };
}
function teamFrom(team) {
  const info = team.team || {};
  return { name: info.displayName || info.name || "Team", short: info.abbreviation || info.shortDisplayName || "--", score: team.score ?? "—", record: team.records?.[0]?.summary || "" };
}
function gameFromEvent(event, league) {
  const competition = event.competitions?.[0] || {};
  const competitors = competition.competitors || [];
  const home = competitors.find((team) => team.homeAway === "home") || competitors[0] || {};
  const away = competitors.find((team) => team.homeAway === "away") || competitors[1] || {};
  return { id: `${league.id}-${event.id}`, league: league.id, leagueName: league.name, date: event.date, status: gameStatus(event), home: teamFrom(home), away: teamFrom(away), leaders: competition.leaders || [], eventId: event.id, venue: competition.venue?.fullName || "", broadcast: competition.broadcasts?.[0]?.names?.join(", ") || "" };
}
async function fetchLeague(league, date) {
  const yyyymmdd = date.replaceAll("-", "");
  const route = `/api/scoreboard?league=${league.id}&date=${yyyymmdd}`;
  const upstream = `https://site.api.espn.com/apis/site/v2/sports/${league.path}/scoreboard?dates=${yyyymmdd}`;
  const response = await requestFeed(route, upstream);
  if (!response.ok) throw new Error(`${league.name} feed returned ${response.status}`);
  const data = await response.json();
  const events = data.events || data.leagues?.[0]?.events || [];
  return events.map((event) => gameFromEvent(event, league));
}
async function requestFeed(route, upstream) {
  try {
    const response = await fetch(route, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
    if (response.status !== 404 && response.status !== 405) return response;
  } catch { /* A static local preview has no Vercel function routes. */ }
  return fetch(upstream, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
}
async function loadTeams() {
  await Promise.all(LEAGUES.map(async (league) => {
    try {
      const response = await fetch(`https://site.api.espn.com/apis/site/v2/sports/${league.path}/teams?limit=1000`, { signal: AbortSignal.timeout(12_000) });
      if (!response.ok) throw new Error("Team directory unavailable");
      const data = await response.json();
      const entries = data.sports?.[0]?.leagues?.[0]?.teams || data.teams || [];
      teamsByLeague[league.id] = entries.map((entry) => entry.team || entry).filter((team) => team.displayName).map((team) => ({ name: team.displayName, short: team.abbreviation, league: league.id }));
      renderTeamResults();
    } catch (error) { console.warn(`Could not load ${league.name} teams`, error); }
  }));
}
async function loadGames({ quiet = false } = {}) {
  if (refreshing) return;
  refreshing = true;
  if (!quiet && games.length === 0) showLoading();
  const date = $("#date-picker").value;
  try {
    const results = await Promise.allSettled(LEAGUES.map((league) => fetchLeague(league, date)));
    const loaded = results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
    const failures = results.map((result, i) => result.status === "rejected" ? { league: LEAGUES[i], error: result.reason } : null).filter(Boolean);
    results.forEach((result, i) => { if (result.status === "fulfilled") lastSuccess[LEAGUES[i].id] = new Date(); });
    if (loaded.length || failures.length < LEAGUES.length) {
      games = loaded.sort((a, b) => { const priority = { in: 0, pre: 1, post: 2 }; return (priority[a.status.state] - priority[b.status.state]) || new Date(a.date) - new Date(b.date); });
      render();
      if (failures.length) setDataNotice(`${failures.map(({ league }) => league.name).join(" and ")} feed unavailable. Showing available data; check its last-updated time.` , "warning");
      else setDataNotice("Scores and game status are from the public ESPN score feed. Upstream updates can be delayed.", "info");
    } else {
      updateFeedState();
      setDataNotice("The scoreboard feeds did not respond. Previously loaded scores are kept and marked by their update time.", "error");
      if (!games.length) showFeedError(); else render();
    }
    $("#updated-at").textContent = clockTime();
    $("#intro-date").textContent = dateLabel(date).toUpperCase();
    $("#live-heading").textContent = date === todayLocal() ? "LIVE BOARD" : "GAME DAY";
  } catch (error) {
    console.error("Scoreboard refresh failed", error);
    setDataNotice("Could not refresh the live feed. The last successful data remains visible.", "error");
    if (!games.length) showFeedError();
  } finally { refreshing = false; updateFeedState(); }
}
function setDataNotice(message, kind) { const notice = $("#data-notice"); notice.textContent = message; notice.className = `data-notice ${kind}`; notice.hidden = !message; }
function updateFeedState() {
  const good = Object.values(lastSuccess).filter(Boolean).length;
  const stale = Object.values(lastSuccess).filter((date) => date && Date.now() - date.getTime() > REFRESH_MS * 2).length;
  const label = stale ? "Data may be stale" : good === 2 ? "Feeds connected" : good ? "Partial feed" : "Feeds unavailable";
  $("#connection-label").textContent = label;
  $("#connection-detail").textContent = good ? `Last checked ${clockTime()}` : "Retrying score feeds";
  $("#feed-state").textContent = label.toUpperCase();
  $("#connection-orb").classList.toggle("offline", !good || stale);
}
function showLoading() { $("#games-container").innerHTML = '<div class="loading-state"><span class="loading-spinner"></span><span>Loading games for this date</span></div>'; }
function showFeedError() { $("#games-container").innerHTML = '<div class="empty-state"><strong>Scoreboard unavailable</strong><span>The data feed did not respond. Refresh in a moment; we will not fill this board with sample scores.</span><button class="secondary-button" onclick="document.querySelector(\'#refresh-button\').click()">Try again</button></div>'; $("#live-summary").textContent = "No live feed connection"; }
function playerLeaders(game) {
  return (game.leaders || []).flatMap((category) => {
    const leader = category.leaders?.[0];
    if (!leader) return [];
    return [`<span class="player-chip"><b>${esc(leader.athlete?.shortName || leader.athlete?.displayName || "Player")}</b><span>${esc(category.shortDisplayName || category.displayName || category.name || "Leader")}</span><strong>${esc(leader.displayValue || leader.value || "—")}</strong></span>`];
  }).slice(0, 3);
}
function filteredGames() {
  return games.filter((game) => {
    if (activeSport !== "all" && game.league !== activeSport) return false;
    if (selectedTeam && game.home.short !== selectedTeam && game.away.short !== selectedTeam) return false;
    if (onlyFavorites && !favoriteTeams.includes(game.home.short) && !favoriteTeams.includes(game.away.short)) return false;
    if (searchQuery && !`${game.home.name} ${game.away.name}`.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    if (activeFilter === "live") return game.status.state === "in";
    if (activeFilter === "final") return game.status.state === "post";
    if (activeFilter === "upcoming") return game.status.state === "pre";
    return true;
  });
}
function teamRow(team, game) {
  const score = game.status.state === "pre" ? "—" : esc(team.score);
  return `<div class="team"><span class="team-logo">${esc(team.short)}</span><div class="team-copy"><div class="team-name">${esc(team.name)}</div>${team.record ? `<div class="team-record">${esc(team.record)}</div>` : ""}</div><span class="team-score">${score}</span></div>`;
}
function gameCard(game) {
  const { state, detail, clock, period } = game.status;
  const statusClass = state === "in" ? "live" : state === "post" ? "final" : "soon";
  const statusLabel = state === "in" ? "LIVE" : state === "post" ? "FINAL" : new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(game.date));
  const gameClock = state === "in" ? (game.league === "nba" ? `Q${period || "—"} · ${clock || detail}` : detail) : state === "post" ? detail : "Scheduled";
  const leaders = playerLeaders(game);
  const isFav = favoriteTeams.includes(game.home.short) || favoriteTeams.includes(game.away.short);
  return `<article class="game-card" data-game="${esc(game.id)}" tabindex="0" role="button" aria-label="Open ${esc(game.away.name)} at ${esc(game.home.name)} box score">
    <div class="card-top"><span><b class="league-word ${game.league}">${game.leagueName}</b><span class="card-separator">·</span>${state === "in" ? "IN PROGRESS" : state === "post" ? "COMPLETED" : "UPCOMING"}</span><span class="status ${statusClass}">${state === "in" ? '<i></i>' : ""}${esc(statusLabel)}</span></div>
    <div class="game-main"><div class="teams">${teamRow(game.away, game)}${teamRow(game.home, game)}</div><div class="game-clock">${esc(gameClock)}${game.venue ? `<small>${esc(game.venue)}</small>` : ""}</div></div>
    <div class="card-bottom"><div class="player-row">${leaders.length ? leaders.join("") : `<span class="player-empty">${state === "pre" ? "Box score opens at tipoff / kickoff" : "Open game for player box score"}</span>`}</div><button class="game-star ${isFav ? "on" : ""}" data-star-game="${esc(game.id)}" aria-label="${isFav ? "Unfavorite" : "Favorite"} ${esc(game.home.name)} and ${esc(game.away.name)}">${isFav ? "★" : "☆"}</button></div>
  </article>`;
}
function render() {
  const visible = filteredGames();
  const liveCount = games.filter((g) => g.status.state === "in").length;
  const nbaCount = games.filter((g) => g.league === "nba").length;
  const nflCount = games.filter((g) => g.league === "nfl").length;
  $("#all-count").textContent = games.length; $("#nba-count").textContent = nbaCount; $("#nfl-count").textContent = nflCount;
  $("#tab-all").textContent = games.length; $("#tab-live").textContent = liveCount; $("#watch-count").textContent = trackedProps.length + favoriteTeams.length;
  $("#live-summary").textContent = liveCount ? `${liveCount} game${liveCount === 1 ? "" : "s"} live · ${games.length} on this date` : `No games live right now · ${games.length} scheduled on this date`;
  const favoriteBox = $("#favorites-container");
  favoriteBox.hidden = favoriteTeams.length === 0;
  favoriteBox.innerHTML = favoriteTeams.map((code) => `<button class="favorite-pill" data-favorite="${esc(code)}">★ ${esc(code)} <span aria-label="Remove">×</span></button>`).join("");
  const groups = LEAGUES.map((league) => ({ league, entries: visible.filter((game) => game.league === league.id) })).filter((group) => group.entries.length);
  if (!groups.length) {
    const message = games.length === 0 ? "No games are listed for this date." : "No games match these filters. Try another league, team, or date.";
    $("#games-container").innerHTML = `<div class="empty-state"><strong>Nothing on the board</strong><span>${message}</span></div>`; return;
  }
  $("#games-container").innerHTML = groups.map(({ league, entries }) => `<section class="league-section"><div class="league-title-row"><h2 class="league-heading"><span class="league-badge ${league.id}">${league.badge}</span>${league.name}</h2><span class="league-count">${entries.length} GAME${entries.length === 1 ? "" : "S"}</span></div><div class="games-grid">${entries.map(gameCard).join("")}</div></section>`).join("");
}

async function fetchSummary(game) {
  const league = LEAGUES.find((item) => item.id === game.league);
  const route = `/api/game?league=${league.id}&event=${encodeURIComponent(game.eventId)}`;
  const upstream = `https://site.api.espn.com/apis/site/v2/sports/${league.path}/summary?event=${encodeURIComponent(game.eventId)}`;
  const response = await requestFeed(route, upstream);
  if (!response.ok) throw new Error(`Player box score returned ${response.status}`);
  return response.json();
}
function marketKey(category, header, league) {
  const word = `${category} ${header}`.toLowerCase().replace(/[^a-z]/g, "");
  if (league === "nba") {
    if (/^pts$|points/.test(word)) return "PTS"; if (/^reb$|rebounds/.test(word)) return "REB"; if (/^ast$|assists/.test(word)) return "AST";
    if (/^3pt$|threepointers/.test(word)) return "3PM"; if (/^stl$|steals/.test(word)) return "STL"; if (/^blk$|blocks/.test(word)) return "BLK";
  } else {
    if (/pass.*yds|passingyards|passyds/.test(word)) return "PASS_YDS";
    if (/rush.*yds|rushingyards|rushyds/.test(word)) return "RUSH_YDS";
    if (/receiv.*yds|receivingyards|recyds/.test(word)) return "REC_YDS";
    if (/receptions|^rec$/.test(word)) return "RECEPTIONS";
    if (/touchdowns|^td$/.test(word)) return "TD";
  }
  return "";
}
function parseBox(data, game) {
  const teams = data.boxscore?.players || [];
  const players = [];
  for (const team of teams) for (const group of team.statistics || []) {
    const headers = group.names || [];
    for (const row of group.athletes || []) {
      const stats = {};
      headers.forEach((header, index) => {
        const key = marketKey(group.name || group.displayName || "", header, game.league);
        if (key) stats[key] = Number(String(row.stats?.[index] ?? "").replace(/[^0-9.-]/g, "")) || 0;
      });
      const entry = players.find((p) => p.name === row.athlete?.displayName);
      if (entry) Object.assign(entry.stats, stats);
      else players.push({ name: row.athlete?.displayName || "Player", team: team.team?.abbreviation || "", stats });
    }
  }
  const leaders = data.boxscore?.players || [];
  latestStats[game.id] = players;
  return { players, leaders };
}
function formatStat(key) { return ({ PTS: "Points", REB: "Rebounds", AST: "Assists", "3PM": "3-pointers made", STL: "Steals", BLK: "Blocks", PASS_YDS: "Passing yards", RUSH_YDS: "Rushing yards", REC_YDS: "Receiving yards", RECEPTIONS: "Receptions", TD: "Touchdowns" })[key] || key; }
function boxTables(data) {
  return (data.boxscore?.players || []).map((team) => (team.statistics || []).map((group) => {
    const headers = group.names || [], rows = group.athletes || [];
    if (!rows.length || !headers.length) return "";
    const shown = headers.slice(0, 9);
    return `<section class="player-table-wrap"><div class="table-title"><h3>${esc(team.team?.displayName || "Team")}</h3><span>${esc(group.displayName || group.name || "Player stats")}</span></div><div class="table-scroll"><table class="player-table"><thead><tr><th>PLAYER</th>${shown.map((name) => `<th>${esc(name)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr><td>${esc(row.athlete?.displayName || "Player")}${row.athlete?.jersey ? `<small>#${esc(row.athlete.jersey)}</small>` : ""}</td>${shown.map((_, index) => `<td>${esc(row.stats?.[index] ?? "—")}</td>`).join("")}</tr>`).join("")}</tbody></table></div></section>`;
  }).join("")).join("");
}
async function showGame(game) {
  const content = $("#game-detail-content"), state = game.status;
  content.innerHTML = `<div class="detail-kicker"><span class="league-word ${game.league}">${game.leagueName}</span> · ${state.state === "in" ? "LIVE NOW" : state.state === "post" ? "FINAL" : "UPCOMING"}</div><h2>${esc(game.away.name)} <span>@</span> ${esc(game.home.name)}</h2><div class="detail-score"><div><strong>${esc(game.away.score)}</strong><small>${esc(game.away.short)}</small></div><span>—</span><div><strong>${esc(game.home.score)}</strong><small>${esc(game.home.short)}</small></div></div><p class="detail-clock">${esc(state.state === "in" ? `${game.league === "nba" ? `Q${state.period} · ` : ""}${state.clock || state.detail}` : state.detail)} · Score feed ${esc(clockTime(lastSuccess[game.league] || new Date()))}</p><div class="detail-actions"><button class="primary-button" data-track-game="${esc(game.id)}">＋ Track a prop from this game</button><span>${game.venue ? esc(game.venue) : ""}</span></div><div class="detail-stats"><div class="loading-state"><span class="loading-spinner"></span>Loading player box score…</div></div>`;
  $("#game-dialog").showModal();
  try {
    const data = await fetchSummary(game);
    const parsed = parseBox(data, game);
    const tables = boxTables(data);
    $(".detail-stats").innerHTML = tables || `<div class="empty-state"><strong>Box score not available yet</strong><span>The score feed has not published player stats for this game. This is common before tipoff or kickoff.</span></div>`;
    updateProps();
  } catch (error) {
    console.warn("Player box score unavailable", error);
    $(".detail-stats").innerHTML = `<div class="empty-state"><strong>Player stats could not be loaded</strong><span>The scoreboard is available, but the box score feed did not respond. Try again later.</span><button class="secondary-button" data-retry-game="${esc(game.id)}">Retry box score</button></div>`;
  }
}

function renderTeamResults() {
  const box = $("#team-results"), query = $("#team-search").value.trim().toLowerCase();
  if (!query) { box.hidden = true; box.innerHTML = ""; return; }
  const teams = Object.values(teamsByLeague).flat().filter((team) => `${team.name} ${team.short}`.toLowerCase().includes(query)).slice(0, 8);
  box.innerHTML = teams.length ? teams.map((team) => `<div class="team-result"><button class="team-result-name" data-find-team="${esc(team.short)}"><span class="league-badge ${team.league}">${team.league.toUpperCase()}</span><b>${esc(team.name)}</b><small>${esc(team.short)}</small></button><button class="result-star" data-star-team="${esc(team.short)}" aria-label="${favoriteTeams.includes(team.short) ? "Unstar" : "Star"} ${esc(team.name)}">${favoriteTeams.includes(team.short) ? "★" : "☆"}</button></div>`).join("") : `<div class="search-empty">${Object.values(teamsByLeague).some((items) => items.length) ? "No matching teams" : "Loading team directory…"}</div>`;
  box.hidden = false;
}
function saveFavorites() { localStorage.setItem("pulse-favorites", JSON.stringify(favoriteTeams)); render(); renderTeamResults(); }
function saveProps() { localStorage.setItem("pulse-props", JSON.stringify(trackedProps)); render(); updateProps(); }
function renderProps() {
  const box = $("#props-container");
  if (!trackedProps.length) { box.innerHTML = `<div class="empty-state watch-empty"><div class="empty-star">☆</div><strong>Your tracker is ready</strong><span>Add a player prop line from a game, then Pulse will compare it with the player's live box score. Odds are entered by you; no book prices or projections are invented.</span><button class="primary-button" id="empty-add-prop">＋ Add a prop</button></div>`; return; }
  box.innerHTML = trackedProps.map((prop) => {
    const game = games.find((item) => item.id === prop.gameId);
    const player = latestStats[prop.gameId]?.find((item) => item.name.toLowerCase() === prop.player.toLowerCase());
    const current = player?.stats?.[prop.market];
    const progress = current == null ? "Waiting on player stats" : `${current} of ${prop.line} ${prop.side.toLowerCase()}`;
    const price = prop.odds ? `${Number(prop.odds) > 0 ? "+" : ""}${prop.odds} · ${americanProbability(prop.odds)?.toFixed(1)}% raw implied` : "No price saved";
    return `<article class="prop-card"><div class="prop-head"><span class="league-word ${esc(prop.league)}">${esc(prop.league.toUpperCase())}</span><button class="remove-prop" data-remove-prop="${esc(prop.id)}" aria-label="Remove tracked prop">×</button></div><h3>${esc(prop.player)}</h3><div class="prop-market">${esc(prop.side)} ${esc(prop.line)} ${esc(formatStat(prop.market))}</div><div class="prop-match">${game ? `${esc(game.away.short)} @ ${esc(game.home.short)}` : esc(prop.matchup || "Saved game")}</div><div class="prop-progress"><span>${esc(progress)}</span>${current == null ? "" : `<span>${current === Number(prop.line) ? "ON LINE" : current > Number(prop.line) ? "OVER" : "UNDER"}</span>`}</div><div class="prop-price">${esc(price)}${prop.book ? ` · ${esc(prop.book)}` : ""}</div><button class="text-action" data-prop-game="${esc(prop.gameId)}">Open game box score</button></article>`;
  }).join("");
}
function updateProps() { renderProps(); }
function propForm(game) {
  const league = game?.league || "nba";
  const options = league === "nba" ? [["PTS", "Points"], ["REB", "Rebounds"], ["AST", "Assists"], ["3PM", "3-pointers made"], ["STL", "Steals"], ["BLK", "Blocks"]] : [["PASS_YDS", "Passing yards"], ["RUSH_YDS", "Rushing yards"], ["REC_YDS", "Receiving yards"], ["RECEPTIONS", "Receptions"], ["TD", "Touchdowns"]];
  const gameChoices = games.filter((item) => item.league === league).map((item) => `<option value="${esc(item.id)}" ${item.id === game?.id ? "selected" : ""}>${esc(item.away.short)} @ ${esc(item.home.short)}</option>`).join("");
  $("#prop-form-content").innerHTML = `<div class="detail-kicker">PERSONAL TRACKER</div><h2>Track a player prop</h2><p class="form-intro">Enter a line from your sportsbook. Pulse uses the live box score to show current progress; the price is optional and saved only on this device.</p><form id="prop-form"><label>Game<select name="game" id="prop-game" required>${gameChoices || "<option value=''>No games on this date</option>"}</select></label><label>Player<input name="player" placeholder="e.g. Jayson Tatum" required maxlength="50" /></label><div class="form-row"><label>Stat<select name="market">${options.map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></label><label>Side<select name="side"><option>Over</option><option>Under</option></select></label></div><div class="form-row"><label>Line<input name="line" type="number" step="0.5" placeholder="24.5" required /></label><label>American odds <small>(optional)</small><input name="odds" type="number" step="1" placeholder="-110" /></label></div><label>Sportsbook / note <small>(optional)</small><input name="book" placeholder="Where you found this line" maxlength="40" /></label><div class="form-notice">Pulse does not provide bookmaker odds, betting recommendations, or probability projections. Implied probability is the raw conversion from the odds you entered and includes the book's margin.</div><button class="primary-button" type="submit">Save to my watchlist</button></form>`;
  $("#prop-dialog").showModal();
}

document.querySelectorAll("[data-sport]").forEach((button) => button.addEventListener("click", () => {
  activeSport = button.dataset.sport; selectedTeam = ""; searchQuery = ""; $("#team-search").value = "";
  document.querySelectorAll("[data-sport]").forEach((item) => item.classList.toggle("active", item === button)); render();
}));
document.querySelectorAll("[data-filter]").forEach((button) => button.addEventListener("click", () => { activeFilter = button.dataset.filter; document.querySelectorAll("[data-filter]").forEach((item) => item.classList.toggle("selected", item === button)); render(); }));
document.querySelectorAll("[data-view]").forEach((button) => button.addEventListener("click", () => { activeView = button.dataset.view; document.querySelectorAll("[data-view]").forEach((item) => item.classList.toggle("active", item === button)); $("#scoreboard-view").hidden = activeView !== "games"; $("#watchlist-view").hidden = activeView !== "watchlist"; if (activeView === "watchlist") renderProps(); }));
$("#refresh-button").addEventListener("click", () => { refreshSeconds = 30; loadGames(); }); $("#refresh-link").addEventListener("click", () => { refreshSeconds = 30; loadGames(); });
$("#date-picker").value = todayLocal(); $("#date-picker").addEventListener("change", () => { games = []; loadGames(); });
$("#games-container").addEventListener("click", (event) => {
  const star = event.target.closest("[data-star-game]");
  if (star) { event.stopPropagation(); const game = games.find((item) => item.id === star.dataset.starGame); if (game) { for (const code of [game.home.short, game.away.short]) favoriteTeams = favoriteTeams.includes(code) ? favoriteTeams.filter((item) => item !== code) : [...favoriteTeams, code]; saveFavorites(); } return; }
  const card = event.target.closest("[data-game]"); if (card) { const game = games.find((item) => item.id === card.dataset.game); if (game) showGame(game); }
});
$("#games-container").addEventListener("keydown", (event) => { if ((event.key === "Enter" || event.key === " ") && event.target.matches("[data-game]")) { event.preventDefault(); const game = games.find((item) => item.id === event.target.dataset.game); if (game) showGame(game); } });
$("#dialog-close").addEventListener("click", () => $("#game-dialog").close()); document.querySelectorAll("[data-close-prop]").forEach((button) => button.addEventListener("click", () => $("#prop-dialog").close()));
$("#game-dialog").addEventListener("click", (event) => { if (event.target === $("#game-dialog")) $("#game-dialog").close(); }); $("#prop-dialog").addEventListener("click", (event) => { if (event.target === $("#prop-dialog")) $("#prop-dialog").close(); });
$("#game-dialog").addEventListener("click", (event) => { const add = event.target.closest("[data-track-game]"); if (add) { const game = games.find((item) => item.id === add.dataset.trackGame); propForm(game); } const retry = event.target.closest("[data-retry-game]"); if (retry) { const game = games.find((item) => item.id === retry.dataset.retryGame); if (game) showGame(game); } });
$("#prop-dialog").addEventListener("submit", (event) => { if (event.target.id !== "prop-form") return; event.preventDefault(); const form = new FormData(event.target); const game = games.find((item) => item.id === form.get("game")); const player = String(form.get("player") || "").trim(); const line = Number(form.get("line")); if (!player || !Number.isFinite(line)) return; trackedProps.unshift({ id: crypto.randomUUID(), gameId: game?.id || "", league: game?.league || "nba", matchup: game ? `${game.away.short} @ ${game.home.short}` : "", player, market: form.get("market"), side: form.get("side"), line, odds: form.get("odds"), book: String(form.get("book") || "").trim() }); saveProps(); $("#prop-dialog").close(); });
$("#props-container").addEventListener("click", (event) => { const remove = event.target.closest("[data-remove-prop]"); if (remove) { trackedProps = trackedProps.filter((item) => item.id !== remove.dataset.removeProp); saveProps(); return; } const open = event.target.closest("[data-prop-game]"); if (open) { const game = games.find((item) => item.id === open.dataset.propGame); if (game) showGame(game); } if (event.target.closest("#empty-add-prop")) propForm(); });
$("#team-search").addEventListener("input", () => { searchQuery = $("#team-search").value.trim(); selectedTeam = ""; renderTeamResults(); render(); }); $("#team-search").addEventListener("keydown", (event) => { if (event.key === "Escape") $("#team-results").hidden = true; if (event.key === "Enter") { const first = $("#team-results [data-find-team]"); if (first) first.click(); } });
$("#team-results").addEventListener("click", (event) => { const star = event.target.closest("[data-star-team]"); if (star) { const code = star.dataset.starTeam; favoriteTeams = favoriteTeams.includes(code) ? favoriteTeams.filter((item) => item !== code) : [...favoriteTeams, code]; saveFavorites(); return; } const find = event.target.closest("[data-find-team]"); if (find) { selectedTeam = find.dataset.findTeam; activeSport = "all"; onlyFavorites = false; $("#favorites-filter").classList.remove("active"); $("#team-search").value = ""; searchQuery = ""; $("#team-results").hidden = true; render(); } });
$("#favorites-container").addEventListener("click", (event) => { const pill = event.target.closest("[data-favorite]"); if (!pill) return; favoriteTeams = favoriteTeams.filter((item) => item !== pill.dataset.favorite); saveFavorites(); });
$("#favorites-filter").addEventListener("click", () => { onlyFavorites = !onlyFavorites; $("#favorites-filter").classList.toggle("active", onlyFavorites); activeView = "games"; $("#scoreboard-view").hidden = false; $("#watchlist-view").hidden = true; render(); });
$("#watch-add").addEventListener("click", () => propForm()); document.addEventListener("keydown", (event) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); $("#team-search").focus(); } if (event.key === "Escape") $("#team-results").hidden = true; });
function setZoom(value) { const zoom = Math.max(85, Math.min(120, value)); document.documentElement.style.setProperty("--ui-zoom", zoom / 100); $("#zoom-value").textContent = `${zoom}%`; localStorage.setItem("pulse-zoom", zoom); }
setZoom(Number(localStorage.getItem("pulse-zoom") || 100)); $("#zoom-in").addEventListener("click", () => setZoom(Number(localStorage.getItem("pulse-zoom") || 100) + 5)); $("#zoom-out").addEventListener("click", () => setZoom(Number(localStorage.getItem("pulse-zoom") || 100) - 5));
const setTheme = (theme) => { document.documentElement.dataset.theme = theme; localStorage.setItem("pulse-theme", theme); $("#theme-toggle").textContent = theme === "light" ? "☾" : "☼"; $("#theme-toggle").setAttribute("aria-label", `Switch to ${theme === "light" ? "dark" : "light"} theme`); };
setTheme(localStorage.getItem("pulse-theme") || "dark"); $("#theme-toggle").addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
$("#timezone-name").textContent = new Intl.DateTimeFormat().resolvedOptions().timeZone.split("/").pop()?.replaceAll("_", " ") || "LOCAL";
$("#intro-date").textContent = dateLabel($("#date-picker").value).toUpperCase();
loadGames(); loadTeams(); renderProps();
setInterval(() => { refreshSeconds -= 1; if (refreshSeconds <= 0) { refreshSeconds = 30; loadGames({ quiet: true }); } $("#refresh-countdown").textContent = `· ${refreshSeconds}s`; }, 1000);
setInterval(async () => { const ids = [...new Set(trackedProps.map((prop) => prop.gameId).filter(Boolean))]; for (const id of ids) { const game = games.find((item) => item.id === id); if (!game) continue; try { parseBox(await fetchSummary(game), game); } catch { /* Existing progress remains visible with the last successful box score. */ } } if (ids.length) renderProps(); }, 60_000);
